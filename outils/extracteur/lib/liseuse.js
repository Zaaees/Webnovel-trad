// Ajout des chapitres extraits à la liseuse, puis contrôle du dépôt (npm run check:chapters).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Arret } from './reseau.js';
import { normaliser } from './page.js';
import { slug } from './extraction.js';

const lire = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const ecrire = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', t); fs.renameSync(f + '.tmp', f); };
const arrondi = n => Math.round(n * 1000) / 1000;

export class Liseuse {
  constructor(depot) {
    this.depot = depot;
    this.fichiers = [path.join(depot, 'data', 'projects.json'), path.join(depot, 'public', 'data', 'projects.json')];
    this.sauvegarde = path.join(depot, 'outils', 'extracteur', 'sorties', '_avant-dernier-ajout');
  }
  projets() { return lire(this.fichiers[0]).map(p => ({ id: p.id, nom: p.name, chapitres: p.chapters.length, dernier: p.chapters.reduce((m, c) => Math.max(m, c.number), 0) })); }
  cheminSommaire(id) { return path.join(this.depot, 'public', 'data', 'toc', `${id}.json`); }

  // Numéros de rangement. `apres` : comble un trou après ce chapitre avec des décimales, sans rien renuméroter.
  static numeroter(chapitres, { apres = null, prochain = null } = {}) {
    if (apres != null) {
      if (chapitres.length > 999) throw new Arret('Pas plus de 999 chapitres à la fois dans un trou.', 'import');
      const fin = prochain ?? Math.floor(apres) + 1;
      const base = Math.round(apres * 1000);
      if (base + chapitres.length >= Math.round(fin * 1000)) throw new Arret(`Pas assez de place entre les chapitres ${apres} et ${fin}.`, 'import');
      return chapitres.map((_, i) => (base + i + 1) / 1000);
    }
    const nums = chapitres.map(c => c.numero);
    if (!nums.some(n => n != null)) return nums.map((_, i) => i + 1);
    // Prologue, interlude… sans numéro : rangé juste après le chapitre précédent.
    const premier = nums.findIndex(n => n != null);
    const resultat = [];
    nums.forEach((n, i) => {
      if (n != null) resultat.push(n);
      else if (i < premier) resultat.push(arrondi(nums[premier] - 1 + (i + (premier === 1 ? 0 : 1)) / (premier === 1 ? 1 : premier + 1)));
      else resultat.push(arrondi(resultat[i - 1] + 0.01));
    });
    return resultat;
  }

  ajouter(roman, { projetId, nouveauNom, apres = null }) {
    const brut = fs.readFileSync(this.fichiers[0], 'utf8');
    if (fs.readFileSync(this.fichiers[1], 'utf8') !== brut) throw new Arret('Les deux fichiers projects.json du dépôt ne sont pas identiques. Rien n\'a été ajouté.', 'import');
    const projets = JSON.parse(brut);
    let projet = projets.find(p => p.id === projetId), nouveau = false;
    if (!projet) {
      if (projetId || !nouveauNom?.trim()) throw new Arret('Choisis un roman de la liseuse, ou donne un nom au nouveau.', 'import');
      const id = slug(nouveauNom);
      if (projets.some(p => p.id === id)) throw new Arret(`Le roman « ${nouveauNom} » existe déjà dans la liseuse : choisis-le dans la liste.`, 'import');
      projet = { id, name: nouveauNom.trim(), sourceLang: roman.etat.langue, targetLang: 'FR', glossary: [], chapters: [] };
      projets.push(projet); nouveau = true;
    }
    const existants = projet.chapters;
    if (apres != null && !existants.some(c => c.number === apres)) throw new Arret(`Le chapitre ${apres} n'existe pas dans « ${projet.name} ».`, 'import');
    const memeTexte = t => normaliser(t).slice(0, 1500);
    const textes = new Set(existants.map(c => memeTexte(c.originalText)));
    const urls = new Set(existants.map(c => c.sourceUrl).filter(Boolean));
    const complets = roman.complets();
    const aAjouter = complets.filter(c => !urls.has(c.url) && !textes.has(memeTexte(c.texte)));
    const deja = complets.length - aAjouter.length;
    if (!aAjouter.length) throw new Arret('Tous ces chapitres sont déjà dans la liseuse.', 'import');

    const prochain = apres != null ? existants.map(c => c.number).filter(n => n > apres).sort((a, b) => a - b)[0] : null;
    // La numérotation se calcule sur l'ensemble, pour qu'un ajout en deux fois donne les mêmes numéros.
    const numeros = apres != null ? Liseuse.numeroter(aAjouter, { apres, prochain }) : Liseuse.numeroter(complets).filter((_, i) => aAjouter.includes(complets[i]));
    const occupes = new Map(existants.map(c => [c.number, c]));
    // Un chapitre rangé ailleurs (ex. VO 128 en 41.1) occupe toujours son numéro d'origine.
    if (apres == null) for (const c of existants) if (c.sourceNumber != null && !occupes.has(c.sourceNumber)) occupes.set(c.sourceNumber, c);
    const conflits = numeros.filter(n => occupes.has(n));
    if (conflits.length) throw new Arret(`Conflit : la liseuse a déjà un autre texte aux numéros ${conflits.slice(0, 8).join(', ')}${conflits.length > 8 ? '…' : ''}. Rien n'a été ajouté. Pour combler un trou, indique après quel chapitre les ranger.`, 'conflit');
    if (new Set(numeros).size !== numeros.length) throw new Arret('Deux chapitres extraits portent le même numéro. Rien n\'a été ajouté.', 'conflit');

    const prefixe = existants.map(c => c.id.match(/^(.*-)\d+$/)?.[1]).find(Boolean) || `${projet.id}-ch-`;
    const ids = new Set(existants.map(c => c.id));
    const date = new Date().toISOString();
    aAjouter.forEach((c, i) => {
      const number = numeros[i];
      let id = `${prefixe}${String(number).replace('.', '-')}`;
      while (ids.has(id)) id += 'b';
      ids.add(id);
      projet.chapters.push({
        id, number, title: c.titre || `Chapter ${number}`, sourceTitle: c.titre || '', originalText: c.texte,
        sourceLang: roman.etat.langue, targetLang: 'FR', status: 'pending', createdAt: date, sourceUrl: c.url,
        ...(c.numero != null ? { sourceNumber: c.numero } : {}),
        ...(c.numero != null && c.numero !== number ? { orderNote: `Chapitre ${c.numero} de la source (${new URL(c.url).host}), rangé après le ${apres} pour combler un trou.` } : {}),
      });
    });
    projet.chapters.sort((a, b) => a.number - b.number);

    fs.mkdirSync(this.sauvegarde, { recursive: true });
    fs.writeFileSync(path.join(this.sauvegarde, 'projects.json'), brut);
    const toc = this.cheminSommaire(projet.id);
    const avant = fs.existsSync(toc) ? fs.readFileSync(toc, 'utf8') : null;
    fs.writeFileSync(path.join(this.sauvegarde, 'infos.json'), JSON.stringify({ projetId: projet.id, sommaire: avant }));
    const texte = JSON.stringify(projets, null, 2);
    for (const f of this.fichiers) ecrire(f, texte);
    // Nouveau roman : « non vérifié » tant que le sommaire officiel n'a pas été comparé, jamais « complet ».
    if (nouveau && avant == null) {
      ecrire(toc, JSON.stringify({ source: new URL(roman.etat.depart).host, url: roman.etat.sommaire || roman.etat.depart, checkedAt: date.slice(0, 10), unverified: 'chapitres pas encore comparés au sommaire de l\'éditeur officiel' }, null, 1) + '\n');
    }
    this.#empreinte();
    return { projetId: projet.id, ajoutes: aAjouter.length, deja, de: Math.min(...numeros), a: Math.max(...numeros), aRattacher: !nouveau && this.rattachable(projet.id) };
  }

  rattachable(id) { const f = this.cheminSommaire(id); return fs.existsSync(f) && !lire(f).unverified; }

  // Rattache les chapitres ajoutés aux numéros officiels. Zaès compare lui-même et écrit sa preuve : rien n'est déduit.
  rattacher({ projetId, de, a, officielDe, officielA, preuve }) {
    const f = this.cheminSommaire(projetId);
    if (!this.rattachable(projetId)) throw new Arret('Ce roman n\'a pas de sommaire officiel enregistré.', 'import');
    if (![officielDe, officielA].every(Number.isInteger) || officielDe > officielA) throw new Arret('Indique le premier et le dernier numéro officiels.', 'import');
    if ((preuve || '').trim().length < 15) throw new Arret('Écris en une phrase ce que tu as comparé pour en être sûr.', 'import');
    const toc = lire(f);
    const connus = new Set(toc.entries.map(e => e.n));
    if (!connus.has(officielDe) || !connus.has(officielA)) throw new Arret(`Ces numéros ne sont pas dans le sommaire officiel (${toc.entries[0].n} à ${toc.entries.at(-1).n}).`, 'import');
    const chevauche = toc.coverage.find(r => (de <= r.chapters[1] && a >= r.chapters[0]) || (officielDe <= r.official[1] && officielA >= r.official[0]));
    if (chevauche) throw new Arret(`Déjà pris : les chapitres ${chevauche.chapters.join(' à ')} couvrent les numéros officiels ${chevauche.official.join(' à ')}.`, 'import');
    const projet = lire(this.fichiers[0]).find(p => p.id === projetId);
    const count = projet.chapters.filter(c => c.number >= de && c.number <= a && !/^\s*\[R[ée]sum[ée]\]/.test(c.translatedText || '')).length;
    toc.coverage.push({ chapters: [de, a], official: [officielDe, officielA], count, evidence: preuve.trim() });
    toc.coverage.sort((x, y) => x.chapters[0] - y.chapters[0]);
    ecrire(f, JSON.stringify(toc, null, 1) + '\n');
    this.#empreinte();
  }

  // Empreinte de l'état laissé par l'outil : l'annulation refuse d'écraser un travail fait depuis.
  #empreinte() {
    const f = path.join(this.sauvegarde, 'infos.json');
    if (!fs.existsSync(f)) return;
    const infos = lire(f);
    const toc = this.cheminSommaire(infos.projetId);
    fs.writeFileSync(f, JSON.stringify({ ...infos, apres: fs.readFileSync(this.fichiers[0], 'utf8').length + ':' + fs.statSync(this.fichiers[0]).mtimeMs, sommaireApres: fs.existsSync(toc) ? fs.readFileSync(toc, 'utf8') : null }));
  }
  annulable() { return fs.existsSync(path.join(this.sauvegarde, 'infos.json')); }
  annuler() {
    if (!this.annulable()) throw new Arret('Rien à annuler.', 'import');
    const infos = lire(path.join(this.sauvegarde, 'infos.json'));
    const toc = this.cheminSommaire(infos.projetId);
    const actuel = fs.readFileSync(this.fichiers[0], 'utf8').length + ':' + fs.statSync(this.fichiers[0]).mtimeMs;
    if (actuel !== infos.apres || (fs.existsSync(toc) ? fs.readFileSync(toc, 'utf8') : null) !== infos.sommaireApres) throw new Arret('Les données ont changé depuis cet ajout (traduction, mise à jour…). L\'annulation effacerait ce travail : rien n\'a été touché.', 'import');
    const brut = fs.readFileSync(path.join(this.sauvegarde, 'projects.json'), 'utf8');
    for (const f of this.fichiers) ecrire(f, brut);
    if (infos.sommaire != null) ecrire(toc, infos.sommaire); else fs.rmSync(toc, { force: true });
    fs.rmSync(this.sauvegarde, { recursive: true, force: true });
  }

  controler() {
    return new Promise(ok => execFile(process.execPath, [path.join(this.depot, 'scripts', 'check-chapters.js')], { cwd: this.depot, maxBuffer: 20 * 2 ** 20, windowsHide: true },
      (e, sortie, err) => ok({ reussi: !e, lignes: (sortie + err).split(/\r?\n/).filter(l => l.trim() && !l.startsWith('ok  ')) })));
  }
}
