// Téléchargement poli : robots.txt respecté, une page à la fois, arrêt net au premier refus du site.
// Rien ici ne contourne un paywall, une connexion ou un anti-robot, et c'est voulu.
const AGENT = 'ExtracteurChapitres/1.0';
const PAUSE_MIN_MS = Number(process.env.EXTRACTEUR_PAUSE_MS ?? 2000);
const PAUSE_MAX_MS = 60_000;

// Sites dont les conditions d'utilisation interdisent de reproduire les chapitres.
const INTERDITS = [
  { domaine: 'webnovel.com', raison: 'les conditions de Webnovel interdisent de reproduire ses chapitres. Son sommaire reste utile pour vérifier qu\'il ne manque rien.' },
];

export class Arret extends Error {
  constructor(message, code = 'refus') { super(message); this.name = 'Arret'; this.code = code; }
}

export function verifierSite(url) {
  let u;
  try { u = new URL(url); } catch { throw new Arret('Cette adresse n\'est pas valide. Copie-la en entier depuis la barre du navigateur.', 'adresse'); }
  if (!/^https?:$/.test(u.protocol)) throw new Arret('L\'adresse doit commencer par http:// ou https://.', 'adresse');
  const interdit = INTERDITS.find(i => u.hostname === i.domaine || u.hostname.endsWith('.' + i.domaine));
  if (interdit) throw new Arret(`Extraction refusée : ${interdit.raison}`, 'interdit');
  return u;
}

// robots.txt (RFC 9309) : le groupe qui nomme l'outil, sinon « * » ; la règle la plus longue gagne.
export function lireRobots(texte) {
  const groupes = [];
  let courant = null, enTete = false;
  for (const brut of texte.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = brut.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const cle = m[1].toLowerCase(), valeur = m[2];
    if (cle === 'user-agent') {
      if (!enTete) { courant = { agents: [], regles: [], delai: 0 }; groupes.push(courant); enTete = true; }
      courant.agents.push(valeur.toLowerCase());
    } else if (courant && (cle === 'allow' || cle === 'disallow')) {
      enTete = false;
      if (valeur) courant.regles.push({ autorise: cle === 'allow', chemin: valeur });
    } else if (courant && cle === 'crawl-delay') {
      enTete = false;
      courant.delai = Number(valeur) || 0;
    }
  }
  const nom = AGENT.split('/')[0].toLowerCase();
  const nommes = groupes.filter(g => g.agents.includes(nom));
  const retenus = nommes.length ? nommes : groupes.filter(g => g.agents.includes('*'));
  const regles = retenus.flatMap(g => g.regles);
  const motif = c => new RegExp('^' + c.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$(?!$)/g, '\\$'));
  return {
    delaiMs: Math.max(0, ...retenus.map(g => g.delai)) * 1000,
    autorise(chemin) {
      const meilleures = regles.filter(r => motif(r.chemin).test(chemin))
        .sort((a, b) => b.chemin.length - a.chemin.length || Number(b.autorise) - Number(a.autorise));
      return meilleures.length ? meilleures[0].autorise : true;
    },
  };
}

const dormir = (ms, signal) => new Promise((ok, non) => {
  if (signal?.aborted) return non(new Arret('Extraction arrêtée à ta demande.', 'annule'));
  const fin = () => { clearTimeout(t); non(new Arret('Extraction arrêtée à ta demande.', 'annule')); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', fin); ok(); }, ms);
  signal?.addEventListener('abort', fin, { once: true });
});

const DEFI = /<title>\s*(just a moment|attention required|un instant|checking your browser|access denied|ddos-guard)/i;

export class Navigateur {
  constructor({ signal } = {}) { this.signal = signal; this.robots = new Map(); this.dernier = new Map(); }

  async #requete(url) {
    const signaux = [AbortSignal.timeout(45_000)];
    if (this.signal) signaux.push(this.signal);
    return fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.any(signaux),
      headers: { 'User-Agent': AGENT, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' },
    });
  }

  async #robotsDe(u) {
    if (this.robots.has(u.origin)) return this.robots.get(u.origin);
    let r;
    try {
      let cible = new URL('/robots.txt', u), rep;
      for (let i = 0; i < 5; i++) {
        rep = await this.#requete(cible);
        const suite = rep.status >= 300 && rep.status < 400 && rep.headers.get('location');
        if (!suite) break;
        cible = new URL(suite, cible);
      }
      if (rep.ok) r = lireRobots(await rep.text());
      else if (rep.status >= 500 || rep.status === 429) throw new Error(`code ${rep.status}`);
      else r = lireRobots('');
    } catch (e) {
      if (this.signal?.aborted) throw new Arret('Extraction arrêtée à ta demande.', 'annule');
      throw new Arret(`Impossible de lire les règles du site pour les robots (${u.host}/robots.txt : ${e.cause?.code || e.message}). Vérifie l'adresse et ta connexion, puis réessaie.`, 'reseau');
    }
    this.robots.set(u.origin, r);
    return r;
  }

  async page(adresse) {
    let u = verifierSite(adresse);
    for (let saut = 0; saut < 6; saut++) {
      const robots = await this.#robotsDe(u);
      if (!robots.autorise(u.pathname + u.search)) {
        throw new Arret(`Le site interdit cette page aux robots (robots.txt) : ${u.href}`, 'robots');
      }
      const pause = Math.min(PAUSE_MAX_MS, Math.max(PAUSE_MIN_MS, robots.delaiMs));
      const attente = (this.dernier.get(u.origin) ?? 0) + pause - Date.now();
      if (attente > 0) await dormir(attente, this.signal);

      let rep, octets;
      for (let essai = 1; ; essai++) {
        this.dernier.set(u.origin, Date.now());
        try {
          rep = await this.#requete(u);
          octets = Buffer.from(await rep.arrayBuffer());
          if (![500, 502, 504].includes(rep.status) || essai === 3) break;
        } catch (e) {
          if (this.signal?.aborted) throw new Arret('Extraction arrêtée à ta demande.', 'annule');
          if (essai === 3) throw new Arret(`Page injoignable après 3 essais : ${u.href} (${e.cause?.code || e.message}).`, 'reseau');
        }
        await dormir(pause * 2 * essai, this.signal);
      }

      const lieu = rep.status >= 300 && rep.status < 400 && rep.headers.get('location');
      if (lieu) { u = verifierSite(new URL(lieu, u).href); continue; }
      const type = rep.headers.get('content-type') || '';
      const charset = type.match(/charset\s*=\s*"?([\w-]+)/i)?.[1];
      if (rep.headers.get('cf-mitigated') || DEFI.test(octets.subarray(0, 5000).toString('latin1'))) {
        throw new Arret(`Le site demande une vérification anti-robot (${u.href}). L'outil ne la contourne pas : cherche une autre source autorisée.`, 'antirobot');
      }
      if ([401, 402, 403, 429, 451, 503].includes(rep.status)) {
        throw new Arret(`Le site refuse l'accès (code ${rep.status}) : ${u.href}. L'outil s'arrête et n'insiste pas.`, 'refus');
      }
      if (!rep.ok) throw new Arret(`Page introuvable (code ${rep.status}) : ${u.href}`, 'introuvable');
      if (type && !/html|xml|text\/plain/i.test(type)) throw new Arret(`Ce n'est pas une page de texte (${type}) : ${u.href}`, 'type');
      return { url: u.href, octets, charset };
    }
    throw new Arret(`Trop de redirections depuis ${adresse}`, 'reseau');
  }
}
