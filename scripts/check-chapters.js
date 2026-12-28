// Vérifie l'ordre, la cohérence et la complétude des chapitres de chaque projet.
// Complétude : comparaison au sommaire officiel public/data/toc/<id>.json (src/completeness.js) ; ces
// anomalies-là n'ont pas d'exception dans chapter-checks-allow.json, un trou se comble ou se signale au lecteur.
// Usage : node scripts/check-chapters.js   (ou npm run check:chapters)
// Code de sortie 1 si une anomalie non documentée est trouvée.
//
// Une anomalie acceptée (ex. la VO saute réellement un épisode) se documente
// dans scripts/chapter-checks-allow.json : { "<project-id>": { "<numéro>": "raison" } }.
// Un raccord suspect vérifié à la main se documente avec la clé "raccord <n>-<m>".
//
// Chapitres créés à partir de RACCORD_SINCE : une fois traduits (status "done"), ils doivent
// porter un champ "raccord" (une phrase : comment leur début enchaîne sur la fin du précédent).
import fs from 'fs';
import path from 'path';
import { continuityScores, SWAP_THRESHOLD } from './chapter-continuity.js';
import { checkCompleteness, isSummary } from '../src/completeness.js';
import { checkTranslation, inRanges } from '../src/translation-check.js';
import { lirePreuve, verifierPreuve } from './chaine/preuve.js';
import { verifierGlossaire } from './chaine/glossaire.js';

const root = process.cwd();
const DATA = path.join(root, 'data', 'projects.json');
const PUBLIC = path.join(root, 'public', 'data', 'projects.json');
const TOC_DIR = path.join(root, 'public', 'data', 'toc');
const ALLOW = path.join(root, 'scripts', 'chapter-checks-allow.json');
const TRANSLATED = path.join(root, 'scripts', 'translated-chapters.json');

// Mentions typiques d'un chapitre publié hors de sa place par le traducteur de la VO.
const OUT_OF_ORDER = /missing chapter|uploading missing|forgot(ten)? to (upload|post)|out of order|should have been (posted|uploaded)|skipped chapter|chapitre (oublié|manquant)/i;

const RACCORD_SINCE = '2026-12-14';
const errors = [];
const allowed = [];
const warnings = []; // signalés mais non bloquants (qualité de traduction, à vérifier à la main)

const raw = fs.readFileSync(DATA, 'utf-8');
if (fs.existsSync(PUBLIC) && fs.readFileSync(PUBLIC, 'utf-8') !== raw) {
  errors.push('data/projects.json et public/data/projects.json ne sont pas identiques.');
}
const allow = fs.existsSync(ALLOW) ? JSON.parse(fs.readFileSync(ALLOW, 'utf-8')) : {};
const projects = JSON.parse(raw);
// Traductions antérieures à la relecture obligatoire : liste figée, ne rien y ajouter
const sansRelecture = JSON.parse(fs.readFileSync(new URL('./chaine/sans-relecture.json', import.meta.url), 'utf-8'));
const translated = fs.existsSync(TRANSLATED) ? JSON.parse(fs.readFileSync(TRANSLATED, 'utf-8')) : {};
for (const id of Object.keys(translated)) {
  if (!projects.some(p => p.id === id)) errors.push(`le roman « ${id} », déjà traduit, a disparu de data/projects.json`);
}

const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// "Chapitre 42 : Revirement (4)" -> { arc: "revirement", ep: 4 } ; sans "(n)" -> ep null
function parseTitle(title) {
  const t = title.replace(/^\s*chapitre\s+[\d.]+\s*[:\-–]?\s*/i, '');
  const m = t.match(/^(.*?)\s*\((\d+)\)\s*$/);
  return m ? { arc: norm(m[1]), ep: Number(m[2]) } : { arc: norm(t), ep: null };
}

// Deux noms d'arc sont « le même » s'ils partagent au moins la moitié de leurs mots
// (tolère les variantes de traduction d'un même titre : « Recruter onze individus » / « Réunir onze personnes »).
function similarArc(a, b) {
  if (a === b) return true;
  const wa = new Set(a.split(' ').filter(w => w.length > 2));
  const wb = new Set(b.split(' ').filter(w => w.length > 2));
  const common = [...wa].filter(w => wb.has(w)).length;
  return common > 0 && common >= Math.min(wa.size, wb.size) / 2;
}

for (const p of projects) {
  const chapters = p.chapters || [];
  const report = (num, msg) => {
    const reason = allow[p.id]?.[String(num)];
    (reason ? allowed : errors).push(`[${p.name}] ch. ${num} : ${msg}${reason ? ` (accepté : ${reason})` : ''}`);
  };

  // Chapitres manquants : comparaison au sommaire officiel, jamais aux seuls chapitres voisins
  const tocFile = path.join(TOC_DIR, `${p.id}.json`);
  const toc = fs.existsSync(tocFile) ? JSON.parse(fs.readFileSync(tocFile, 'utf-8')) : null;
  const completeness = checkCompleteness(chapters, toc);
  errors.push(...completeness.errors.map(m => `[${p.name}] ${m}`));
  warnings.push(...completeness.warnings.map(m => `[${p.name}] ${m}`));

  // Identifiants et numéros uniques
  const seenId = new Set(), seenNum = new Set();
  for (const c of chapters) {
    if (seenId.has(c.id)) report(c.number, `identifiant en double (${c.id})`);
    if (seenNum.has(c.number)) report(c.number, 'numéro en double');
    seenId.add(c.id); seenNum.add(c.number);
  }

  // Le tableau doit être trié par numéro (ordre de lecture)
  for (let i = 1; i < chapters.length; i++) {
    if (chapters[i].number < chapters[i - 1].number) {
      report(chapters[i].number, `le tableau n'est pas trié (après le ch. ${chapters[i - 1].number})`);
      break;
    }
  }

  const sorted = [...chapters].sort((a, b) => a.number - b.number);
  let prev = null;
  for (const c of sorted) {
    // Le titre affiché doit porter le bon numéro
    const m = c.title.match(/^\s*chapitre\s+([\d.]+)/i);
    if (m && Number(m[1]) !== c.number) report(c.number, `le titre annonce le chapitre ${m[1]} (« ${c.title} »)`);

    // Un chapitre déplacé doit dire d'où il vient
    if (c.sourceNumber !== undefined && c.sourceNumber !== c.number && !c.orderNote) {
      report(c.number, `numéro VO ${c.sourceNumber} différent sans orderNote`);
    }

    // Titre VO signalant un chapitre publié en retard / hors ordre
    const src = [c.sourceTitle, (c.originalText || '').slice(0, 300)].filter(Boolean).join(' ');
    if (OUT_OF_ORDER.test(src) && !c.orderNote) {
      report(c.number, `la VO signale un chapitre publié hors ordre (« ${src.match(OUT_OF_ORDER)[0]} ») : trouver sa vraie place`);
    }

    // Continuité des épisodes d'arc : "Arc (n)" doit suivre "Arc (n-1)"
    const cur = parseTitle(c.title);
    if (cur.ep && cur.ep > 1) {
      const sameArc = prev && similarArc(prev.arc, cur.arc);
      const ok = prev && sameArc && (prev.ep === cur.ep - 1 || (cur.ep === 2 && prev.ep === null));
      if (!ok) {
        const before = prev ? `ch. ${prev.number} « ${prev.title} »` : 'aucun chapitre';
        const why = prev && !sameArc && (prev.ep === cur.ep - 1)
          ? "le numéro d'épisode suit mais le nom d'arc change : titre traduit de façon incohérente, ou chapitre mal placé"
          : "épisode(s) d'arc manquant(s) ou chapitre mal placé";
        report(c.number, `« ${c.title} » suit ${before} : ${why}`);
      }
    }
    prev = { ...cur, number: c.number, title: c.title };
  }

  // Raccord des scènes : deux chapitres voisins qui se raccordent mieux dans l'ordre inverse
  // sont probablement inversés (cas réel : DG 49/50, publiés inversés par la VO).
  for (const { first, second, score } of continuityScores(sorted)) {
    if (score < SWAP_THRESHOLD) continue;
    const key = `raccord ${first.number}-${second.number}`;
    const reason = allow[p.id]?.[key];
    const msg = `[${p.name}] ch. ${first.number} et ${second.number} : la fin et le début des chapitres voisins se raccordent mieux dans l'ordre inverse (score ${score.toFixed(2)}, seuil ${SWAP_THRESHOLD}). Relire la fin et le début des chapitres autour : sont-ils inversés ?`;
    (reason ? allowed : errors).push(reason ? `${msg} (vérifié : ${reason})` : `${msg} Si l'ordre est bon, l'indiquer dans scripts/chapter-checks-allow.json (clé « ${key} »).`);
  }

  // Raccord vérifié par le traducteur pour chaque nouveau chapitre traduit
  for (const c of sorted) {
    if (c.status === 'done' && (c.createdAt || '') >= RACCORD_SINCE && !(c.raccord || '').trim()) {
      report(c.number, 'champ « raccord » absent : décrire en une phrase comment le début de ce chapitre enchaîne sur la fin du précédent (AGENTS.md, « Ordre des chapitres »)');
    }
  }

  errors.push(...verifierGlossaire(p.glossary || []).map(d => `[${p.name}] glossaire : ${d}`));

  // Perte de texte : chaque paragraphe VO a sa traduction (sans exception possible dans chapter-checks-allow.json)
  for (const c of sorted) {
    if (c.status !== 'done' || isSummary(c)) continue;
    const { errors: lost, suspects } = checkTranslation(c);
    const where = f => `[${p.name}] ch. ${c.number}${f.vo ? `, paragraphe ${f.vo}` : ''} : ${f.message}`;
    errors.push(...lost.slice(0, 5).map(where));
    if (lost.length > 5) errors.push(`[${p.name}] ch. ${c.number} : et ${lost.length - 5} autre(s) paragraphe(s) en défaut`);
    if (!inRanges(translated[p.id], c.number)) errors.push(`[${p.name}] ch. ${c.number} : traduit mais absent de scripts/translated-chapters.json (enregistrer avec « npm run chapitre »)`);
    if (!inRanges(sansRelecture[p.id], c.number)) errors.push(...verifierPreuve(c, lirePreuve(p.id, c.number, root)).map(d => `[${p.name}] ch. ${c.number} : ${d}`));
    if (process.argv.includes('--suspects')) warnings.push(...suspects.map(where));
  }
  // Traductions terminées qui auraient disparu (chapitre supprimé, vidé ou remis en attente)
  for (const [from, to] of translated[p.id] || []) {
    for (let n = from; n <= to; n++) {
      if (!sorted.some(c => c.number === n && c.status === 'done')) errors.push(`[${p.name}] ch. ${n} : sa traduction terminée a disparu, la restaurer depuis git ou data/backups`);
    }
  }

  // Avertissements de contenu (non bloquants)
  const ratios = sorted
    .filter(c => c.status === 'done' && c.originalText && c.translatedText)
    .map(c => c.translatedText.length / c.originalText.length)
    .sort((a, b) => a - b);
  const median = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0;
  const head = t => norm((t || '').slice(0, 200)).slice(0, 80);
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i], next = sorted[i + 1];
    const warn = msg => { if (!allow[p.id]?.[String(c.number)]) warnings.push(`[${p.name}] ch. ${c.number} : ${msg}`); };
    if (c.status === 'done' && c.originalText && c.translatedText && median) {
      const r = c.translatedText.length / c.originalText.length;
      if (r < 0.6 * median) warn(`traduction courte (ratio VF/VO ${r.toFixed(2)}, médiane du roman ${median.toFixed(2)}) : tronquée ou résumée ?`);
    }
    if (next && c.originalText && next.originalText && head(c.originalText) === head(next.originalText)) {
      warn(`VO quasi identique au ch. ${next.number} (doublon de la source ?)`);
    }
    if (next && next.translatedText && c.translatedText) {
      const nextStart = next.translatedText.slice(0, 120).trim();
      if (nextStart.length > 60 && c.translatedText.includes(nextStart)) warn(`la VF contient déjà le début du ch. ${next.number}`);
    }
  }
}

for (const a of allowed) console.log('ok  ' + a);
for (const w of warnings) console.log('ATT ' + w);
for (const e of errors) console.log('ERR ' + e);
if (errors.length) {
  console.log(`\n${errors.length} anomalie(s). Voir AGENTS.md : « Complétude » pour un chapitre manquant ou non rattaché, « Ordre des chapitres » pour le reste (vraie exception d'ordre : scripts/chapter-checks-allow.json).`);
  process.exit(1);
}
console.log(`\nOrdre et complétude des chapitres vérifiés : aucune anomalie non signalée (${projects.reduce((n, p) => n + p.chapters.length, 0)} chapitres).`);
