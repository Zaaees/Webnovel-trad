// @ts-check
// Complétude d'un roman : compare les chapitres de la liseuse au sommaire officiel.
// Module partagé par la liseuse (affichage) et scripts/check-chapters.js (blocage de la publication),
// pour que les deux disent toujours la même chose.
//
// Sommaire : public/data/toc/<id-du-projet>.json (format décrit dans AGENTS.md, « Complétude »).
// Principe : `coverage` rattache des plages de chapitres locaux à des plages de numéros officiels.
// Un numéro officiel sans chapitre traduit, avant le dernier traduit, est un trou. Comparer les chapitres
// entre eux ne suffit pas : une source peut coller deux traductions et masquer le trou par sa numérotation.

/**
 * @typedef {{ n: number, title: string }} TocEntry
 * @typedef {{ chapters: [number, number], official: [number, number], count: number, evidence: string }} CoverageRange
 * @typedef {{ official: [number, number], reason: string, url?: string }} DeclaredGap
 * @typedef {{ source: string, url: string, checkedAt: string, episodeCount: number, episodeCountSource: string,
 *   entries: TocEntry[], coverage: CoverageRange[], gaps?: DeclaredGap[], unverified?: string }} Toc
 * @typedef {{ number: number, status?: string, originalText?: string, translatedText?: string }} ChapterLike
 * @typedef {{ official: [number, number], count: number, after: number | null, before: number | null, declared: DeclaredGap | null }} Gap
 * @typedef {{ state: 'complete' | 'gaps' | 'partial' | 'unverified', gaps: Gap[], officialCount: number,
 *   lastOfficial: number | null, summaries: number[], reason?: string }} Completeness
 */

/** Longueur minimale (en part de la médiane du roman) du texte par chapitre officiel dans une plage. */
export const MIN_VOLUME = 0.6;
/** Changement durable de la longueur des chapitres (8 avant / 8 après) qui trahit un collage de deux traductions.
 *  Calibrage (Descent of the Demon God) : 1,89 au trou 178-179, 1,37 au plus ailleurs. */
export const LENGTH_JUMP = 1.5;
const LENGTH_WINDOW = 8;

/** Un chapitre de résumé signale un passage absent : il ne compte jamais comme du texte. @param {ChapterLike} c */
export const isSummary = c => /^\s*\[R[ée]sum[ée]\]/.test(c.translatedText || '');

/** @param {number[]} values */
const median = values => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** @param {ChapterLike[]} chapters */
const byNumber = chapters => [...chapters].sort((a, b) => a.number - b.number);
/** @param {CoverageRange} r @param {number} n */
const inRange = (r, n) => n >= r.chapters[0] && n <= r.chapters[1];
/** @param {CoverageRange} r */
const span = r => r.official[1] - r.official[0] + 1;

/**
 * Numéros officiels réellement lisibles (chapitres traduits) dans une plage. Plage au même découpage que
 * l'officiel : chapitre par chapitre. Sinon on ne sait pas quel chapitre couvre quoi : tout ou rien.
 * @param {CoverageRange} r @param {ChapterLike[]} real chapitres hors résumés, triés
 */
function readableOfficials(r, real) {
  const inside = real.filter(c => inRange(r, c.number));
  const all = Array.from({ length: span(r) }, (_, i) => r.official[0] + i);
  if (inside.length !== r.count) return [];
  if (r.count === span(r)) return all.filter((_, i) => inside[i].status === 'done');
  return inside.every(c => c.status === 'done') ? all : [];
}

/**
 * État de complétude, tel qu'affiché au lecteur.
 * @param {ChapterLike[]} chapters
 * @param {Toc | null | undefined} toc
 * @returns {Completeness}
 */
export function computeCompleteness(chapters, toc) {
  const sorted = byNumber(chapters);
  const summaries = sorted.filter(isSummary).map(c => c.number);
  const nothing = { gaps: [], officialCount: 0, lastOfficial: null, summaries };
  if (!toc) return { ...nothing, state: 'unverified', reason: 'aucun sommaire officiel enregistré' };
  if (toc.unverified) return { ...nothing, state: 'unverified', reason: toc.unverified };

  const real = sorted.filter(c => !isSummary(c));
  const ranges = toc.coverage || [];
  const covered = new Set(ranges.flatMap(r => readableOfficials(r, real)));
  const lastOfficial = covered.size ? Math.max(...covered) : null;

  // Un chapitre sans rattachement : on ne sait pas ce qu'il couvre, donc on ne conclut pas
  const orphan = real.find(c => !ranges.some(r => inRange(r, c.number)));
  if (orphan || lastOfficial === null) {
    return { ...nothing, state: 'unverified', reason: orphan ? `chapitre ${orphan.number} non rattaché au sommaire officiel` : 'aucun chapitre traduit rattaché au sommaire officiel' };
  }

  const entries = [...toc.entries].sort((a, b) => a.n - b.n);
  /** @type {Gap[]} */
  const gaps = [];
  for (const { n } of entries) {
    if (covered.has(n) || n > lastOfficial) continue;
    const last = gaps[gaps.length - 1];
    if (last && last.official[1] === n - 1) {
      last.official[1] = n;
      last.count++;
    } else {
      gaps.push({ official: [n, n], count: 1, after: null, before: null, declared: null });
    }
  }
  for (const g of gaps) {
    // Premier chapitre lisible après le trou, et le chapitre lisible qui le précède
    const next = ranges.flatMap(r => {
      const readable = readableOfficials(r, real).filter(n => n > g.official[1]);
      if (!readable.length) return [];
      const inside = real.filter(c => inRange(r, c.number));
      return [r.count === span(r) ? inside[readable[0] - r.official[0]].number : inside[0].number];
    });
    g.before = next.length ? Math.min(...next) : null;
    const before = sorted.filter(c => c.status === 'done' && (g.before === null || c.number < g.before));
    g.after = before.length ? before[before.length - 1].number : null;
    g.declared = (toc.gaps || []).find(d => d.official[0] <= g.official[0] && d.official[1] >= g.official[1]) || null;
  }
  const lastEntry = entries.length ? entries[entries.length - 1].n : lastOfficial;
  return {
    state: gaps.length ? 'gaps' : lastOfficial < lastEntry ? 'partial' : 'complete',
    gaps, officialCount: entries.length, lastOfficial, summaries,
  };
}

/**
 * Contrôles bloquants (errors) et à relire (warnings).
 * @param {ChapterLike[]} chapters
 * @param {Toc | null | undefined} toc
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkCompleteness(chapters, toc) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  if (!toc) {
    errors.push('aucun sommaire officiel (public/data/toc/<id>.json) : impossible de savoir s\'il manque des chapitres');
    return { errors, warnings };
  }
  const jumps = lengthJumps(chapters);
  if (toc.unverified) {
    warnings.push(`complétude non vérifiée (${toc.unverified}) : la liseuse l'affiche au lecteur`);
    for (const j of jumps) errors.push(jumpMessage(j));
    return { errors, warnings };
  }

  // Le sommaire lui-même
  for (const f of /** @type {const} */ (['source', 'url', 'checkedAt', 'episodeCountSource'])) {
    if (!toc[f]) errors.push(`sommaire : champ « ${f} » absent`);
  }
  const entries = toc.entries || [];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].n !== entries[i - 1].n + 1) errors.push(`sommaire : le numéro ${entries[i].n} suit le ${entries[i - 1].n}, sommaire incomplet ou mal recopié`);
  }
  const lastEntry = entries.length ? entries[entries.length - 1].n : 0;
  if (lastEntry !== toc.episodeCount) {
    errors.push(`sommaire : il s'arrête au ${lastEntry} alors que la seconde source (${toc.episodeCountSource}) annonce ${toc.episodeCount} épisodes`);
  }

  // Les rattachements
  const real = byNumber(chapters).filter(c => !isSummary(c));
  const known = new Set(entries.map(e => e.n));
  const coverage = [...(toc.coverage || [])].sort((a, b) => a.chapters[0] - b.chapters[0]);
  const lengths = [];
  for (let i = 0; i < coverage.length; i++) {
    const r = coverage[i];
    const name = `plage ${r.chapters.join('-')}`;
    if (!r.evidence?.trim()) errors.push(`${name} : preuve du rattachement (« evidence ») absente`);
    if (r.chapters[0] > r.chapters[1] || r.official[0] > r.official[1]) errors.push(`${name} : bornes inversées`);
    if (!known.has(r.official[0]) || !known.has(r.official[1])) errors.push(`${name} : numéros officiels ${r.official.join('-')} absents du sommaire`);
    const previous = coverage[i - 1];
    if (previous && r.chapters[0] <= previous.chapters[1]) errors.push(`${name} : chevauche la plage ${previous.chapters.join('-')}`);
    if (previous && r.official[0] <= previous.official[1]) errors.push(`${name} : l'ordre officiel recule ou se répète (${previous.official.join('-')} puis ${r.official.join('-')})`);
    const inside = real.filter(c => inRange(r, c.number));
    if (inside.length !== r.count) errors.push(`${name} : ${inside.length} chapitre(s) dans la liseuse au lieu de ${r.count}`);
    lengths.push({ name, r, perOfficial: inside.reduce((s, c) => s + (c.originalText || '').length, 0) / span(r) });
  }
  for (const c of real) {
    if (!coverage.some(r => inRange(r, c.number))) errors.push(`ch. ${c.number} : non rattaché au sommaire officiel`);
  }

  // Volume : une plage qui prétend couvrir plus de chapitres officiels qu'elle n'a de texte cache un trou
  // (médiane pondérée par les chapitres présents : une plage trop large ne doit pas peser sur sa propre référence)
  const reference = median(lengths.flatMap(l => Array(Math.max(1, l.r.count)).fill(l.perOfficial)));
  for (const l of lengths) {
    if (l.perOfficial < MIN_VOLUME * reference) {
      errors.push(`${l.name} : trop peu de texte pour les chapitres officiels ${l.r.official.join('-')} (${Math.round(l.perOfficial)} caractères par chapitre officiel, ${Math.round(reference)} d'habitude), il en manque sans doute une partie`);
    }
  }

  // Les trous : chacun doit être comblé ou signalé
  const { gaps } = computeCompleteness(chapters, toc);
  for (const g of gaps) {
    if (!g.declared) errors.push(`TROU : ${g.count} chapitre(s) officiel(s) manquant(s) (${g.official.join('-')}) entre le ch. ${g.after} et le ch. ${g.before}`);
    else if (!g.declared.reason?.trim()) errors.push(`trou ${g.official.join('-')} signalé sans raison`);
    else warnings.push(`trou signalé au lecteur : ${g.count} chapitre(s) officiel(s) (${g.official.join('-')}) après le ch. ${g.after}`);
  }
  for (const d of toc.gaps || []) {
    if (!gaps.some(g => g.declared === d)) errors.push(`trou signalé ${d.official.join('-')} qui n'en est plus un : retirer la déclaration ou corriger le rattachement`);
  }

  // Filet : un saut de longueur doit s'expliquer par un trou signalé, ou par un changement de découpage
  // que les rattachements décrivent (numéros officiels qui se suivent, preuve à l'appui)
  for (const j of jumps) {
    const atGap = gaps.some(g => g.declared && g.after !== null && g.after >= j.from && g.after <= j.to);
    const atNewSplit = coverage.some((r, i) => {
      const p = coverage[i - 1];
      if (!p || p.chapters[1] < j.from || p.chapters[1] > j.to || r.official[0] !== p.official[1] + 1) return false;
      const change = (span(r) / r.count) / (span(p) / p.count);
      return j.ratio > 1 ? change >= LENGTH_JUMP : 1 / change >= LENGTH_JUMP;
    });
    if (!atGap && !atNewSplit) errors.push(jumpMessage(j));
  }
  return { errors, warnings };
}

/** @param {{ from: number, to: number, ratio: number }} j */
const jumpMessage = j =>
  `ch. ${j.from} à ${j.to} : la longueur des chapitres change durablement (×${j.ratio.toFixed(2)}), signe de deux traductions collées : vérifier s'il manque des chapitres`;

/**
 * Endroits où la longueur habituelle des chapitres change durablement.
 * @param {ChapterLike[]} chapters
 */
export function lengthJumps(chapters) {
  const c = byNumber(chapters).filter(x => !isSummary(x) && x.originalText);
  /** @type {{ from: number, to: number, ratio: number, lastIndex: number }[]} */
  const jumps = [];
  for (let i = LENGTH_WINDOW; i + LENGTH_WINDOW <= c.length; i++) {
    const size = (/** @type {ChapterLike[]} */ list) => median(list.map(x => (x.originalText || '').length));
    const ratio = size(c.slice(i, i + LENGTH_WINDOW)) / size(c.slice(i - LENGTH_WINDOW, i));
    if (Math.max(ratio, 1 / ratio) < LENGTH_JUMP) continue;
    const last = jumps[jumps.length - 1];
    if (last && i - last.lastIndex <= LENGTH_WINDOW) {
      last.to = c[i - 1].number;
      last.lastIndex = i;
      if (Math.abs(Math.log(ratio)) > Math.abs(Math.log(last.ratio))) last.ratio = ratio;
    } else {
      jumps.push({ from: c[i - 1].number, to: c[i - 1].number, ratio, lastIndex: i });
    }
  }
  return jumps;
}
