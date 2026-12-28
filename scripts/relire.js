// Relecture d'un chapitre traduit par un second agent, avant l'enregistrement.
//
//   npm run relire -- preparer <projet> <numéro>     écrit data/travail/<projet>/<numéro>.relire.md et <numéro>.avis.txt
//   npm run relire -- depouiller <projet> <numéro>   lit les avis, dit quoi corriger ou relire encore
//
// Au premier tour, des erreurs volontaires sont glissées dans la copie. Leur liste est dans data/travail/.cles/ :
// ne jamais la montrer au relecteur. Une erreur manquée ou un avis absent annule tout le tour.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTranslation } from './chapitre.js';
import { checkTranslation, paragraphs } from '../src/translation-check.js';
import { empreinte } from './chaine/texte.js';
import { alertes } from './chaine/controle.js';
import { termesPresents } from './chaine/glossaire.js';
import { pieger, depouiller, aRelire } from './chaine/relecture.js';
import { piegesRequis } from './chaine/preuve.js';

const lire = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const lots = (projet, n) => {
  const d = path.join(process.cwd(), 'data', 'travail', projet);
  return { fr: path.join(d, `${n}.fr.txt`), relire: path.join(d, `${n}.relire.md`), avis: path.join(d, `${n}.avis.txt`), etat: path.join(d, `${n}.relecture.json`), cle: path.join(process.cwd(), 'data', 'travail', '.cles', `${projet}-${n}.json`) };
};

export function charger(projet, n) {
  const f = lots(projet, n);
  const p = lire(path.join(process.cwd(), 'data', 'projects.json')).find(x => x.id === projet);
  const chapitre = p?.chapters.find(c => c.number === n);
  if (!chapitre) throw new Error(`Chapitre ${n} introuvable dans ${projet}.`);
  const t = parseTranslation(fs.readFileSync(f.fr, 'utf8'));
  const vo = paragraphs(chapitre.originalText);
  const vf = vo.map((_, i) => t.parts.filter(x => x.n === i + 1).map(x => x.text).join(' '));
  const vides = vf.map((x, i) => x ? 0 : i + 1).filter(Boolean);
  if (vides.length || t.parts.length !== vo.length) throw new Error(`Traduction incomplète, relecture inutile : paragraphe(s) ${vides.join(', ') || 'en double ou inconnus'}.`);
  const { errors } = checkTranslation({ number: n, originalText: chapitre.originalText, translatedText: vf.join('\n\n') });
  if (errors.length) throw new Error(errors.map(e => `paragraphe ${e.vo} : ${e.message}`).join('\n'));
  const source = empreinte(chapitre.originalText);
  const ancien = fs.existsSync(f.etat) ? lire(f.etat) : null;
  const etat = ancien?.source === source ? ancien : { source, approuves: {}, pieges: null, tours: 0 };
  return { f, projet: p, vo, vf, fr: Object.fromEntries(vf.map((x, i) => [i + 1, x])), segments: vo.map((en, i) => ({ n: i + 1, en })), etat };
}

function preparer(projet, n) {
  const { f, projet: p, vo, vf, fr, segments, etat } = charger(projet, n);
  const premier = !etat.pieges;
  const numeros = premier ? segments.map(s => s.n) : aRelire(segments, fr, etat.approuves);
  if (!numeros.length) return console.log('Tout est relu : lancer « npm run chapitre -- enregistrer ».');
  const termes = termesPresents(p.glossary, vo.join('\n'));
  // Noms de personnages seulement : échanger un nom contre un lieu ou un objet se verrait trop facilement
  const fiches = path.join(process.cwd(), 'data', 'personnages', `${projet}.json`);
  const noms = fs.existsSync(fiches) ? lire(fiches).map(c => c.nom).filter(x => vf.some(t => t.includes(x))) : [];
  const { textes, cle } = premier ? pieger(numeros, fr, noms) : { textes: fr, cle: [] };
  if (premier && cle.length < piegesRequis(vo.length)) throw new Error(`Seulement ${cle.length} erreur(s) volontaire(s) possible(s) : relancer.`);
  const pieges = new Set(cle.map(c => c.n));
  const signales = alertes(vo, vf, p.glossary).filter(a => numeros.includes(a.n) && !pieges.has(a.n));
  fs.mkdirSync(path.dirname(f.cle), { recursive: true });
  fs.writeFileSync(f.cle, JSON.stringify({ numeros, cle, textes: Object.fromEntries(numeros.map(k => [k, textes[k]])) }));
  fs.writeFileSync(f.avis, '');
  fs.writeFileSync(f.relire, [
    `# Relecture du chapitre ${n}, tour ${etat.tours + 1}`, '',
    'Compare chaque paragraphe français à son anglais. Le texte contient des erreurs : phrases retirées, sens inversés, noms ou nombres changés, ajouts, mauvais locuteur, ton faux. Certaines ne sont pas signalées.',
    `Réponds dans \`${path.basename(f.avis)}\`, une ligne par numéro, sans en omettre :`,
    '`12 ok` si tout le sens y est, `13 pb : ce qui ne va pas, avec la correction proposée` sinon.',
    "N'ouvre aucun autre fichier du projet.", '',
    '## Glossaire', '', ...termes.map(e => `- ${e.original} => ${[e.translation, ...(e.accepted || [])].join(' / ')}`), '',
    ...(signales.length ? ['## Points à trancher en priorité', '', ...signales.map(a => `- [${a.n}] ${a.msg}`), ''] : []),
    '## Texte', '', ...numeros.flatMap(k => [`[${k}] EN ${vo[k - 1]}`, `[${k}] FR ${textes[k]}`, '']),
  ].join('\n'));
  fs.writeFileSync(f.etat, JSON.stringify(etat));
  console.log(`À relire : ${path.relative(process.cwd(), f.relire)} (${numeros.length} paragraphes, ${signales.length} alerte(s)).\nAvis à écrire dans : ${path.relative(process.cwd(), f.avis)}`);
}

export const lireAvis = texte => texte.split('\n').map(l => l.trim().match(/^\[?(\d+)\]?\s+(ok|pb)\b\s*:?\s*(.*)$/i)).filter(Boolean)
  .map(m => ({ n: Number(m[1]), v: m[2].toLowerCase(), note: m[3] }));

function depouille(projet, n) {
  const { f, fr, segments, etat } = charger(projet, n);
  if (!fs.existsSync(f.cle)) throw new Error('Aucune relecture en cours : lancer « preparer ».');
  const { numeros, cle, textes } = lire(f.cle);
  const r = depouiller(numeros, textes, cle, lireAvis(fs.readFileSync(f.avis, 'utf8')));
  if (r.sansAvis.length) throw new Error(`Avis manquant pour : ${r.sansAvis.join(', ')}. Le relecteur doit compléter.`);
  fs.unlinkSync(f.cle);
  etat.tours++;
  if (!r.acceptee) {
    fs.writeFileSync(f.etat, JSON.stringify({ ...etat, approuves: {}, pieges: null }));
    throw new Error(`Relecture annulée : ${r.rates.length} erreur(s) volontaire(s) sur ${cle.length} non vue(s) (${r.rates.map(x => x.type).join(', ')}). Relancer « preparer » avec un nouveau relecteur.`);
  }
  if (cle.length) etat.pieges = { poses: cle.length, trouves: cle.length };
  Object.assign(etat.approuves, r.ok);
  for (const x of r.problemes) delete etat.approuves[x.n];
  fs.writeFileSync(f.etat, JSON.stringify(etat));
  if (cle.length) console.log(`Relecteur validé : ${cle.length} erreur(s) volontaire(s) sur ${cle.length} trouvée(s).`);
  if (r.problemes.length) console.log(`À corriger dans le .fr.txt :\n${r.problemes.map(x => `  [${x.n}] ${x.note}`).join('\n')}`);
  const reste = aRelire(segments, fr, etat.approuves);
  console.log(reste.length ? `${reste.length} paragraphe(s) à (re)lire : relancer « preparer » après correction.` : 'Tout est relu : enregistrer le chapitre.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [commande, projet, n] = process.argv.slice(2);
  try {
    if (!projet || !Number.isFinite(Number(n)) || !['preparer', 'depouiller'].includes(commande)) throw new Error('Usage : npm run relire -- preparer | depouiller <projet> <numéro>');
    (commande === 'preparer' ? preparer : depouille)(projet, Number(n));
  } catch (e) { console.error(`Erreur : ${e.message}`); process.exitCode = 1; }
}
