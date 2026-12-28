// @ts-check
// Contrôle anti-perte : chaque paragraphe de la VO doit avoir sa traduction.
// Module partagé par scripts/chapitre.js (refus d'enregistrer), scripts/check-chapters.js
// (blocage de la publication) et server.ts (protection des traductions terminées).
//
// Règle : le paragraphe n de la VF traduit le paragraphe n de la VO. Les anciennes traductions ont parfois
// fusionné ou coupé un paragraphe ; `alignment` liste alors ces seules exceptions :
// [[index du 1er paragraphe VO (depuis 0), nombre de paragraphes VO, nombre de paragraphes VF], ...].
// Les nouvelles traductions n'en ont pas besoin.

/**
 * @typedef {{ number: number, id?: string, status?: string, originalText?: string, translatedText?: string,
 *   alignment?: [number, number, number][] }} ChapterLike
 * @typedef {{ vo: number, message: string }} Finding `vo` : numéro (depuis 1) du paragraphe VO concerné, 0 pour le chapitre
 */

/** Une fusion plus large ne permet plus de voir s'il manque un paragraphe. */
export const MAX_MERGE = 3;
/** Sous cette part de la longueur VO, un paragraphe est forcément amputé. Calibrage : 0,37 au minimum sur les 132 chapitres existants. */
export const MIN_RATIO = 0.35;
/** Paragraphe long, court en français et avec moins de phrases : à relire. */
export const SUSPECT_RATIO = 0.7;
const LONG = 80;

/** @param {string | undefined} text */
export const paragraphs = text => (text || '').split(/\n+/).map(p => p.trim()).filter(Boolean);

// « Ahhhhhhhh ! » : la longueur d'un cri ne dit rien de la traduction
/** @param {string} s */
const measured = s => s.replace(/(.{1,3}?)\1{5,}/g, '$1$1$1');
/** @param {string} s */
const sentences = s => (s.match(/[^.!?…]+[.!?…]+/g) || [s]).filter(x => /\p{L}/u.test(x)).length;
/** @param {string} s @param {RegExp} re */
const count = (s, re) => (s.match(re) || []).length;
const EN = /\b(the|and|was|were|of|to|his|her|he|she|that|with|you|this|had|have|is|are|not|they|from|for|it|my|your)\b/gi;
const FR = /(?<![\p{L}])(le|la|les|de|des|du|et|un|une|que|qui|il|elle|dans|ne|pas|en|au|aux|ce|se|sa|son|ses|vous|je|tu|est|était|pour|sur|avec|par|plus)(?![\p{L}])|\b[ldnscjmt]['’]/giu;
/** @param {string} s */
const isEnglish = s => { const en = count(s, EN); return en >= 3 && en > count(s, FR); };
/** @param {string} s */
const excerpt = s => (s.length > 70 ? `${s.slice(0, 70)}…` : s);

/**
 * @param {ChapterLike} c
 * @returns {{ errors: Finding[], suspects: Finding[] }}
 */
export function checkTranslation(c) {
  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const suspects = [];
  const vo = paragraphs(c.originalText);
  const vf = paragraphs(c.translatedText);
  if (!vo.length) return { errors: [{ vo: 0, message: 'texte anglais absent : traduction invérifiable' }], suspects };
  if (!vf.length) return { errors: [{ vo: 0, message: 'traduction vide' }], suspects };

  const special = new Map();
  let end = 0;
  for (const [at, nVo, nVf] of c.alignment || []) {
    if (at < end || at + nVo > vo.length || nVo < 1 || nVf < 1 || nVo > MAX_MERGE || nVf > MAX_MERGE) {
      errors.push({ vo: at + 1, message: `rattachement invalide (${nVo} paragraphe(s) VO pour ${nVf} VF, maximum ${MAX_MERGE})` });
    }
    special.set(at, [nVo, nVf]);
    end = at + nVo;
  }
  if (errors.length) return { errors, suspects };

  let j = 0;
  for (let i = 0; i < vo.length;) {
    const [nVo, nVf] = special.get(i) || [1, 1];
    const source = measured(vo.slice(i, i + nVo).join(' '));
    const parts = vf.slice(j, j + nVf);
    const text = measured(parts.join(' '));
    if (parts.length === nVf) {
      const ratio = text.length / source.length;
      if (isEnglish(text) || (source.length >= LONG && text === source)) errors.push({ vo: i + 1, message: `resté en anglais (« ${excerpt(text)} »)` });
      else if (source.length >= LONG && ratio < MIN_RATIO) errors.push({ vo: i + 1, message: `traduction amputée (${Math.round(ratio * 100)} % de la longueur : « ${excerpt(source)} »)` });
      else if (source.length >= LONG && ratio < SUSPECT_RATIO && sentences(text) < sentences(source)) suspects.push({ vo: i + 1, message: `phrase manquante ? (${sentences(source)} phrases en VO, ${sentences(text)} en VF : « ${excerpt(source)} »)` });
    }
    i += nVo;
    j += nVf;
  }
  if (j !== vf.length) {
    // Un décalage rend les comparaisons ci-dessus trompeuses : seul le compte est fiable
    return { errors: [{ vo: 0, message: `${vf.length} paragraphes en VF au lieu de ${j} pour ${vo.length} en VO : ${vf.length < j ? `il en manque ${j - vf.length}` : `il y en a ${vf.length - j} de trop`}` }], suspects: [] };
  }
  return { errors, suspects };
}

/** Numéros `n` couverts par des plages [[de, à], ...]. @param {[number, number][]} ranges @param {number} n */
export const inRanges = (ranges, n) => (ranges || []).some(([a, b]) => n >= a && n <= b);

/** Ajoute un numéro à des plages triées. @param {[number, number][]} ranges @param {number} n @returns {[number, number][]} */
export function addToRanges(ranges, n) {
  if (inRanges(ranges, n)) return ranges;
  const all = [...(ranges || []), /** @type {[number, number]} */ ([n, n])].sort((x, y) => x[0] - y[0]);
  /** @type {[number, number][]} */
  const out = [];
  for (const [a, b] of all) {
    const last = out[out.length - 1];
    if (last && a === last[1] + 1) last[1] = b;
    else out.push([a, b]);
  }
  return out;
}

/**
 * Traductions terminées qu'un nouvel état ferait disparaître (chapitre supprimé, remis en attente ou vidé).
 * @param {{ id: string, name?: string, chapters?: ChapterLike[] }[]} before
 * @param {{ id: string, chapters?: ChapterLike[] }[]} after
 * @returns {string[]}
 */
export function lostTranslations(before, after) {
  if (!Array.isArray(after)) return ['données invalides'];
  /** @type {string[]} */
  const lost = [];
  for (const p of before) {
    const next = new Map((after.find(q => q.id === p.id)?.chapters || []).map(c => [c.id, c]));
    for (const c of p.chapters || []) {
      if (c.status !== 'done' || !c.translatedText?.trim()) continue;
      const n = next.get(c.id);
      if (!n || n.status !== 'done' || !n.translatedText?.trim()) lost.push(`${p.name || p.id}, ch. ${c.number}`);
    }
  }
  return lost;
}
