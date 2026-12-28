// Extraction d'un roman : applique la règle du site page après page, enregistre au fur et à mesure.
import fs from 'node:fs';
import path from 'node:path';
import { Arret } from './reseau.js';
import { adresseLien, appliquer, cleUrl, compact, formeUrl, lienSuivant, numeroDuTitre, numeroDeUrl, MOT_SUIVANT } from './page.js';
import { PAYANT, regleCassee } from './regle.js';
import { controler } from './controles.js';

export const slug = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'roman';
const ecrire = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', t); fs.renameSync(f + '.tmp', f); };

export class Roman {
  constructor(dossier) { this.dossier = dossier; this.fichier = path.join(dossier, 'etat.json'); this.etat = JSON.parse(fs.readFileSync(this.fichier, 'utf8')); }
  static creer(racine, { nom, depart, sommaire, langue, autorisation }) {
    const dossier = path.join(racine, slug(nom));
    if (fs.existsSync(path.join(dossier, 'etat.json'))) throw new Arret(`Un roman nommé « ${nom} » existe déjà. Utilise « Reprendre », ou donne un autre nom.`, 'existe');
    ecrire(path.join(dossier, 'etat.json'), JSON.stringify({ nom, depart, sommaire: sommaire || null, langue, autorisation, suite: depart, prochainId: 1, chapitres: [], arret: null, controles: [] }, null, 2));
    return new Roman(dossier);
  }
  sauver() { ecrire(this.fichier, JSON.stringify(this.etat, null, 2)); }
  texte(c) { return fs.readFileSync(path.join(this.dossier, 'chapitres', c.fichier), 'utf8'); }
  complets() { return this.etat.chapitres.map(c => ({ ...c, texte: this.texte(c) })); }
  ajouter(page, r, position = this.etat.chapitres.length) {
    const fichier = `${String(this.etat.prochainId++).padStart(4, '0')}.txt`;
    ecrire(path.join(this.dossier, 'chapitres', fichier), r.texte);
    const c = { url: page.url, titre: r.titre, numero: numeroDuTitre(r.titre) ?? numeroDeUrl(page.url), fichier, caracteres: r.texte.length, retire: r.retire, images: r.images, extrait: new Date().toISOString() };
    this.etat.chapitres.splice(position, 0, c);
    return c;
  }
}

// Liste les chapitres du sommaire du site (pages suivantes comprises), dans l'ordre de lecture.
export async function lireSommaire(adresse, chapitres, naviguer) {
  const formes = new Set(chapitres.map(c => formeUrl(c.url)));
  const connus = new Map(chapitres.map((c, i) => [cleUrl(c.url), i]));
  const entrees = new Map(), pages = new Set();
  for (let url = adresse; url && !pages.has(cleUrl(url)) && pages.size < 100;) {
    const page = await naviguer(url);
    pages.add(cleUrl(url)); pages.add(cleUrl(page.url));
    let suite = null;
    page.$('a[href]').each((_, el) => {
      const u = adresseLien(page, el);
      if (!u) return;
      const texte = compact(page.$(el).text());
      if (formes.has(formeUrl(u)) || connus.has(cleUrl(u))) { if (!entrees.has(cleUrl(u))) entrees.set(cleUrl(u), { url: u, texte }); }
      else if ((/\bnext\b/i.test(el.attribs.rel || '') || MOT_SUIVANT.test(texte)) && !pages.has(cleUrl(u)) && new URL(u).host === new URL(page.url).host) suite ??= u;
    });
    url = suite;
  }
  let liste = [...entrees.values()];
  // « Premier chapitre / Dernier chapitre » en tête de page, puis liste souvent du plus récent au plus ancien.
  const num = e => numeroDuTitre(e.texte) ?? numeroDeUrl(e.url);
  if (liste.length && liste.every(e => num(e) != null)) liste.sort((a, b) => num(a) - num(b));
  else {
    const rangs = liste.map(e => connus.get(cleUrl(e.url))).filter(i => i !== undefined);
    if (rangs.filter((r, i) => i && r < rangs[i - 1]).length > rangs.length / 2) liste.reverse();
  }
  return liste;
}

export async function extraire({ roman, regle, maximum, naviguer, reapprendre, dire }) {
  const { etat } = roman;
  const vues = new Set(etat.chapitres.map(c => cleUrl(c.url)));
  let reparations = 0, ajoutes = 0;
  etat.arret = null;

  // Prend une page ; si le site a changé, la règle est réapprise une fois, puis l'extraction s'arrête.
  const prendre = async url => {
    const page = await naviguer(url);
    let casse = regleCassee(page, regle);
    if (casse) {
      const brut = compact(page.$('body').text());
      if (PAYANT.test(brut) && appliquer(page, regle).texte.length < 1500) throw new Arret(`Chapitre payant ou réservé aux membres : ${url}. L'outil ne le contourne pas.`, 'payant');
      if (reparations++ < 1 && reapprendre) {
        dire(`La règle du site ne marche plus (${casse}). Nouvel apprentissage…`);
        regle = await reapprendre(page);
        casse = regleCassee(page, regle);
      }
      if (casse) throw new Arret(`Page non extraite, ${casse} : ${url}`, 'regle');
    }
    const r = appliquer(page, regle);
    if (r.texte.length < 1500 && PAYANT.test(compact(page.$('body').text())) && etat.chapitres.length && r.texte.length < 0.4 * etat.chapitres.reduce((n, c) => n + c.caracteres, 0) / etat.chapitres.length) {
      throw new Arret(`Chapitre payant ou réservé aux membres : ${url}. L'outil ne le contourne pas.`, 'payant');
    }
    return { page, r };
  };

  let fini = false;
  try {
    // Reprise d'un roman allé jusqu'au bout : le dernier chapitre a peut-être une suite, maintenant.
    if (!etat.suite && etat.chapitres.length) etat.suite = lienSuivant(await naviguer(etat.chapitres.at(-1).url), regle.suivant);
    while (etat.suite && ajoutes < maximum) {
      const url = etat.suite;
      dire(`Chapitre ${ajoutes + 1}${Number.isFinite(maximum) ? ` sur ${maximum}` : ''}…`);
      const { page, r } = await prendre(url);
      if (vues.has(cleUrl(page.url))) throw new Arret(`Le lien « suivant » revient à un chapitre déjà extrait : ${page.url}`, 'boucle');
      vues.add(cleUrl(url)); vues.add(cleUrl(page.url));
      const c = roman.ajouter(page, r);
      const suite = lienSuivant(page, regle.suivant);
      // Beaucoup de sites renvoient le dernier chapitre vers le sommaire.
      etat.suite = suite && !(etat.sommaire && cleUrl(suite) === cleUrl(etat.sommaire)) ? suite : null;
      ajoutes++;
      roman.sauver();
      dire(`Extrait : ${c.titre || c.url}`);
    }
    fini = !etat.suite;
  } catch (e) {
    if (!(e instanceof Arret)) throw e;
    etat.arret = { code: e.code, message: e.message };
  }

  let sommaire = null;
  if (etat.sommaire && etat.chapitres.length && etat.arret?.code !== 'annule') {
    try {
      dire('Comparaison avec le sommaire du site…');
      const liste = await lireSommaire(etat.sommaire, etat.chapitres, naviguer);
      const rang = new Map(liste.map((e, i) => [cleUrl(e.url), i]));
      const rangs = etat.chapitres.map(c => rang.get(cleUrl(c.url))).filter(x => x !== undefined);
      const [min, max] = [Math.min(...rangs), Math.max(...rangs)];
      const manquants = [];
      for (const e of liste.slice(min, max + 1)) {
        if (vues.has(cleUrl(e.url))) continue;
        // Sauté par les liens « suivant » mais présent au sommaire : on va le chercher et on le range à sa place.
        try {
          dire(`Chapitre sauté, repris depuis le sommaire : ${e.texte}`);
          const { page, r } = await prendre(e.url);
          const ici = rang.get(cleUrl(e.url));
          const position = etat.chapitres.findLastIndex(c => (rang.get(cleUrl(c.url)) ?? Infinity) < ici) + 1;
          roman.ajouter(page, r, position);
          vues.add(cleUrl(e.url)); vues.add(cleUrl(page.url));
          roman.sauver();
        } catch (err) { if (!(err instanceof Arret) || err.code === 'annule') throw err; manquants.push(e); }
      }
      sommaire = { reconnus: rangs.length, manquants, apres: rangs.length ? liste.length - 1 - max : 0 };
    } catch (e) {
      if (!(e instanceof Arret)) throw e;
      etat.arret ??= { code: e.code, message: `Sommaire non vérifié : ${e.message}` };
    }
  }
  etat.controles = controler(roman.complets(), { sommaire, demande: Number.isFinite(maximum) && !fini ? null : Number.isFinite(maximum) ? maximum : null, fini });
  if (etat.sommaire && !sommaire) etat.controles.push({ niveau: 'bloquant', message: 'La comparaison avec le sommaire du site n\'a pas pu être faite.' });
  if (etat.arret) etat.controles.unshift({ niveau: 'bloquant', message: `Arrêt avant la fin : ${etat.arret.message}` });
  etat.fini = fini;
  roman.sauver();
  return { ajoutes, regle };
}
