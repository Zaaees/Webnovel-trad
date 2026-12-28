// Traduire un chapitre à la fois, sans jamais réécrire projects.json à la main.
//
//   npm run chapitre -- prochains <projet> [nombre]       chapitres à traduire, dans l'ordre
//   npm run chapitre -- preparer <projet> <numéro>        écrit data/travail/<projet>/<numéro>.md (VO numérotée,
//                                                         fin du chapitre précédent, glossaire utile) et le modèle .fr.txt
//   npm run chapitre -- enregistrer <projet> <numéro>     contrôle le .fr.txt et n'enregistre que ce chapitre
//        --relu 12,45     paragraphes suspects relus et confirmés complets
//        --remplacer      remplacer une traduction terminée (seulement à la demande de l'utilisateur)
//        --fichier <f>    lire un autre fichier que le .fr.txt par défaut
//
// L'enregistrement est refusé s'il manque un paragraphe, si l'un d'eux est amputé ou resté en anglais, si la VO a
// changé depuis la préparation, ou si le chapitre est déjà traduit. L'ancien état du chapitre est copié dans
// data/backups/chapitres/ avant toute écriture.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { addToRanges, checkTranslation, paragraphs } from '../src/translation-check.js';

const ROOT = process.cwd();
const at = (...p) => path.join(ROOT, ...p);
const DATA = at('data', 'projects.json');
const PUBLIC = at('public', 'data', 'projects.json');
const TRANSLATED = at('scripts', 'translated-chapters.json');
const LOCK = at('data', '.chapitre.lock');
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 12);
const norm = s => s.toLowerCase().replace(/[’‘]/g, "'");

/** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
const json = v => `${JSON.stringify(v, null, 2)}\n`;

function locate(projects, projectId, number) {
  const project = projects.find(p => p.id === projectId);
  if (!project) throw new Error(`Projet « ${projectId} » introuvable. Projets : ${projects.map(p => p.id).join(', ')}`);
  const sorted = [...project.chapters].sort((a, b) => a.number - b.number);
  const index = sorted.findIndex(c => c.number === number);
  if (index < 0) throw new Error(`Chapitre ${number} introuvable dans ${projectId}.`);
  return { project, chapter: sorted[index], previous: sorted[index - 1], next: sorted[index + 1] };
}

function next(projectId, count = 10) {
  const project = read(DATA).find(p => p.id === projectId);
  if (!project) throw new Error(`Projet « ${projectId} » introuvable.`);
  const todo = [...project.chapters].sort((a, b) => a.number - b.number).filter(c => c.status !== 'done');
  console.log(`${todo.length} chapitre(s) à traduire. Prochains :`);
  for (const c of todo.slice(0, count)) console.log(`  ${c.number}  ${c.sourceTitle || c.title}`);
}

function glossaryFor(project, text) {
  const t = norm(text);
  return project.glossary.filter(g => {
    const term = norm(g.original).trim();
    if (term.length < 2) return false;
    if (!/[a-z]/.test(term)) return t.includes(term);
    return new RegExp(`(^|[^a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|'s)?($|[^a-z])`).test(t);
  });
}

function prepare(projectId, number) {
  const { project, chapter, previous, next: following } = locate(read(DATA), projectId, number);
  const vo = paragraphs(chapter.originalText);
  if (!vo.length) throw new Error(`Chapitre ${number} : texte VO absent.`);
  const dir = at('data', 'travail', projectId);
  fs.mkdirSync(dir, { recursive: true });
  const tail = previous ? paragraphs(previous.translatedText || previous.originalText).slice(-8) : [];
  const terms = glossaryFor(project, `${chapter.sourceTitle || chapter.title}\n${chapter.originalText}`);
  const brief = [
    `# ${project.name}, chapitre ${number}`, '',
    `Titre VO : ${chapter.sourceTitle || chapter.title}`, `Titre actuel : ${chapter.title}`,
    ...(chapter.status === 'done' ? ['', '**Déjà traduit** : ne le retraduire qu\'à la demande explicite de l\'utilisateur.'] : []), '',
    `## Fin du chapitre précédent${previous ? ` (${previous.number}${previous.translatedText ? '' : ', pas encore traduit'})` : ''}`, '', ...tail.flatMap(p => [p, '']),
    `## Glossaire présent dans ce chapitre (${terms.length})`, '',
    ...terms.map(g => `- ${g.original} => ${g.translation}${g.notes ? ` (${g.notes})` : ''}`), '',
    `## Texte VO (${vo.length} paragraphes)`, '', ...vo.flatMap((p, i) => [`[${i + 1}] ${p}`, '']),
    ...(following ? [`## Début du chapitre suivant (${following.number}), pour le raccord seulement`, '', ...paragraphs(following.originalText).slice(0, 4).flatMap(p => [p, ''])] : []),
  ].join('\n');
  fs.writeFileSync(path.join(dir, `${number}.md`), brief, 'utf8');
  const target = path.join(dir, `${number}.fr.txt`);
  const created = !fs.existsSync(target);
  if (created) {
    fs.writeFileSync(target, [`SOURCE: ${hash(chapter.originalText)}`, 'TITRE: ', 'RACCORD: ', '', ...vo.map((_, i) => `[${i + 1}] `), '',
      'GLOSSAIRE', '# nouveaux termes, un par ligne : terme VO => traduction | note', ''].join('\n'), 'utf8');
  }
  console.log(`À lire      : ${path.relative(ROOT, path.join(dir, `${number}.md`))}`);
  console.log(`À remplir   : ${path.relative(ROOT, target)}${created ? '' : ' (existe déjà, conservé tel quel)'}`);
  console.log(`${vo.length} paragraphes, ${terms.length} terme(s) de glossaire.`);
}

/** Lit un .fr.txt. Un paragraphe [n] va jusqu'au [n] suivant ; il ne peut contenir de saut de paragraphe. */
export function parseTranslation(text) {
  const [body, glossary = ''] = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/^GLOSSAIRE[ \t]*$/m);
  const field = name => (body.match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'm'))?.[1] || '').trim();
  const parts = [...body.matchAll(/^\[(\d+)\]([^]*?)(?=^\[\d+\]|$(?![^]))/gm)].map(m => ({ n: Number(m[1]), text: m[2].trim().replace(/\s*\n+\s*/g, ' ') }));
  const terms = glossary.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
    const m = l.match(/^(.+?)\s*=>\s*([^|]+?)\s*(?:\|\s*(.*))?$/);
    if (!m) throw new Error(`Glossaire illisible : « ${l} » (attendu : terme VO => traduction | note)`);
    return { original: m[1].trim(), translation: m[2].trim(), notes: (m[3] || '').trim() };
  });
  return { source: field('SOURCE'), title: field('TITRE'), raccord: field('RACCORD'), parts, terms };
}

/** Retire un numéro officiel désormais traduit des trous annoncés au lecteur. */
export function closeGap(toc, chapterNumber) {
  const range = (toc.coverage || []).find(r => chapterNumber >= r.chapters[0] && chapterNumber <= r.chapters[1]);
  if (!range || range.count !== range.official[1] - range.official[0] + 1 || range.count !== range.chapters[1] - range.chapters[0] + 1) return toc;
  const n = range.official[0] + chapterNumber - range.chapters[0];
  const gaps = (toc.gaps || []).flatMap(g => {
    const [a, b] = g.official;
    if (n < a || n > b) return [g];
    return [[a, n - 1], [n + 1, b]].filter(([x, y]) => x <= y).map(official => ({ ...g, official }));
  });
  return { ...toc, gaps };
}

function save(projectId, number, { file, replace, reviewed }) {
  const source = file ? path.resolve(file) : at('data', 'travail', projectId, `${number}.fr.txt`);
  const t = parseTranslation(fs.readFileSync(source, 'utf8'));
  let lock;
  try { lock = fs.openSync(LOCK, 'wx'); }
  catch { throw new Error('Un autre enregistrement est en cours. Si ce n\'est pas le cas, supprimer data/.chapitre.lock.'); }
  try {
    const projects = read(DATA);
    const { project, chapter } = locate(projects, projectId, number);
    if (chapter.status === 'done' && !replace) throw new Error(`Chapitre ${number} déjà traduit : refus d'écraser. Ajouter --remplacer seulement si l'utilisateur l'a demandé.`);
    if (t.source !== hash(chapter.originalText)) throw new Error('Le texte VO a changé depuis la préparation (ou la ligne SOURCE manque) : relancer « preparer ».');

    const vo = paragraphs(chapter.originalText);
    const problems = [];
    if (!t.title) problems.push('TITRE vide');
    if (!t.raccord) problems.push('RACCORD vide');
    const seen = new Set();
    for (const p of t.parts) {
      if (seen.has(p.n)) problems.push(`paragraphe ${p.n} : présent deux fois`);
      if (p.n < 1 || p.n > vo.length) problems.push(`paragraphe ${p.n} : inconnu dans la VO`);
      if (!p.text && !seen.has(p.n)) problems.push(`paragraphe ${p.n} : vide`);
      seen.add(p.n);
    }
    for (let n = 1; n <= vo.length; n++) if (!seen.has(n)) problems.push(`paragraphe ${n} : manquant`);
    const translatedText = [...t.parts].sort((a, b) => a.n - b.n).map(p => p.text).join('\n\n');
    let suspects = [];
    if (!problems.length) {
      const r = checkTranslation({ ...chapter, alignment: undefined, translatedText });
      problems.push(...r.errors.map(e => (e.vo ? `paragraphe ${e.vo} : ${e.message}` : e.message)));
      suspects = r.suspects;
      problems.push(...suspects.filter(s => !reviewed.includes(s.vo)).map(s => `paragraphe ${s.vo} : ${s.message} Compléter, ou confirmer avec --relu ${s.vo}`));
    }
    if (problems.length) throw new Error(`Rien n'a été enregistré.\n  - ${problems.join('\n  - ')}`);

    const stamp = new Date().toISOString();
    const backup = at('data', 'backups', 'chapitres', projectId);
    fs.mkdirSync(backup, { recursive: true });
    fs.writeFileSync(path.join(backup, `${number}-${stamp.replace(/[:.]/g, '-')}.json`), json(chapter), 'utf8');

    const known = new Set(project.glossary.map(g => norm(g.original).trim()));
    const added = t.terms.filter(g => !known.has(norm(g.original)) && known.add(norm(g.original)));
    project.glossary.push(...added.map((g, i) => ({ id: `g-auto-${Date.now()}-${i}`, ...g })));
    const label = t.title.replace(/^\s*chapitre\s+[\d.]+\s*[:\-–]?\s*/i, '');
    Object.assign(chapter, {
      title: `Chapitre ${number} : ${label}`, status: 'done', translatedText, raccord: t.raccord, translatedAt: stamp,
      validationNotes: `${vo.length} paragraphes VO sur ${vo.length} traduits ; ratio VF/VO ${Math.round((translatedText.length / chapter.originalText.length) * 100)} %${suspects.length ? ` ; paragraphes relus : ${suspects.map(s => s.vo).join(', ')}` : ''}. Contrôlé par scripts/chapitre.js.`,
    });
    delete chapter.alignment;
    delete chapter.error;

    const out = json(projects);
    writeAtomic(DATA, out);
    writeAtomic(PUBLIC, out);
    const translated = fs.existsSync(TRANSLATED) ? read(TRANSLATED) : {};
    translated[projectId] = addToRanges(translated[projectId], number);
    writeAtomic(TRANSLATED, json(translated));
    const tocFile = at('public', 'data', 'toc', `${projectId}.json`);
    if (fs.existsSync(tocFile)) writeAtomic(tocFile, json(closeGap(read(tocFile), number)));
    console.log(`Chapitre ${number} enregistré : ${vo.length} paragraphes sur ${vo.length}, ${added.length} terme(s) ajouté(s) au glossaire.`);
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(LOCK);
  }
}

function main([command, projectId, number, ...rest]) {
  if (command === 'prochains' && projectId) return next(projectId, Number(number) || 10);
  const n = Number(number);
  if (projectId && number !== undefined && Number.isFinite(n)) {
    if (command === 'preparer') return prepare(projectId, n);
    if (command === 'enregistrer') {
      const options = { file: null, replace: false, reviewed: [] };
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--remplacer') options.replace = true;
        else if (rest[i] === '--relu') options.reviewed = (rest[++i] || '').split(',').map(Number);
        else if (rest[i] === '--fichier') options.file = rest[++i];
        else throw new Error(`Option inconnue : ${rest[i]}`);
      }
      return save(projectId, n, options);
    }
  }
  console.log('Usage : npm run chapitre -- prochains <projet> [nombre] | preparer <projet> <numéro> | enregistrer <projet> <numéro> [--relu 12,45] [--remplacer]');
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error(`Erreur : ${e.message}`); process.exitCode = 1; }
}
