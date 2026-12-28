// Outils de texte de la chaîne de traduction : nettoyage de l'anglais, empreintes, comptages.
import { createHash } from 'node:crypto';

export const empreinte = t => createHash('sha256').update(t.normalize('NFC').replace(/\r\n?/g, '\n').trim()).digest('hex').slice(0, 16);

/** Forme de comparaison : sans accents, casse, ponctuation. */
export const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[’'](s\b)?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Lignes étrangères au récit. Chaque règle doit viser une LIGNE ENTIÈRE : dans le doute, on garde la ligne.
const EXCLUSIONS = [
  [/^\[?\s*(editor|translator|proofreader|rynoh|angel)\s*[:–—-].*\]$/i, "note de l'équipe anglaise"],
  [/^(editor|translator|proofreader|previous chapter|next chapter|table of contents|A\+\s*A-)$/i, "élément d'interface du site"],
  [/^.*(read latest chapters at|wuxiaworld\.eu|visit .{0,40} for (the )?(latest|best)|please read this chapter at).*$/i, 'publicité du site'],
  [/^\d+ min read.*$/i, "élément d'interface du site"],
  [/^<[^>]+>$/, 'balise'],
];

/** Sépare le récit des lignes étrangères. @returns {{ texte: string, exclus: {text:string,reason:string}[] }} */
export function nettoyerVo(source) {
  const garde = [], exclus = [];
  for (const brut of source.split(/\n+/)) {
    const l = brut.trim();
    if (!l) continue;
    const regle = EXCLUSIONS.find(([re]) => re.test(l));
    if (regle) exclus.push({ text: l, reason: regle[1] });
    else garde.push(l);
  }
  return { texte: garde.join('\n\n'), exclus };
}

export function phrases(t) {
  const p = t.replace(/\b(Mr|Mrs|Ms|Dr|M|St)\./g, '$1').match(/[^.!?…]+[.!?…]*/g) || [];
  return p.map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
}

const NB = { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, cents: 100, mille: 1000, million: 1e6, millions: 1e6, milliard: 1e9, milliards: 1e9 };
const DERIVES = { premier: 1, premiere: 1, second: 2, seconde: 2, cinquieme: 5, neuvieme: 9, dizaine: 10, dizaines: 10, douzaine: 12, quinzaine: 15, vingtaine: 20, trentaine: 30, quarantaine: 40, cinquantaine: 50, soixantaine: 60, centaine: 100, centaines: 100, millier: 1000, milliers: 1000 };
const valeur = m => {
  if (/^\d+$/.test(m)) return Number(m);
  if (NB[m] !== undefined) return NB[m];
  if (DERIVES[m] !== undefined) return DERIVES[m];
  if (m.endsWith('ieme')) { const r = m.slice(0, -4); return NB[r] ?? NB[r + 'e']; }
  return undefined;
};

/** Tous les nombres qu'un texte français peut exprimer, en chiffres ou en lettres. */
export function nombresFr(t) {
  const s = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/(\d)[ \u00a0\u202f.](?=\d{3}(?!\d))/g, '$1').replace(/(\d)(e|er|ere|eme|h)\b/g, '$1 ');
  const out = new Set((s.match(/\d+(?:,\d+)?/g) || []).map(x => Number(x.replace(',', '.'))));
  let total = 0, cur = 0, actif = false;
  for (const m of [...s.split(/[^a-z0-9]+/), '']) {
    const v = valeur(m);
    if (v === undefined) {
      if (m === 'et' && actif) continue;
      if (actif) out.add(total + cur);
      total = cur = 0; actif = false;
      continue;
    }
    actif = true; out.add(v);
    if (v >= 1000) { total += (cur || 1) * v; cur = 0; }
    else if (v === 100) cur = (cur || 1) * 100;
    else if (v === 20 && cur % 100 === 4) cur += 76;
    else cur += v;
    out.add(cur); out.add(total + cur);
  }
  return out;
}

export const nombresEn = t => (t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map(Number);
