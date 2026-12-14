// Raccord des scènes entre chapitres consécutifs : repère deux chapitres inversés.
//
// Principe : la fin d'un chapitre et le début du suivant parlent des mêmes personnages,
// lieux et objets. Pour chaque paire de chapitres voisins B, C (entourés de A et D),
// on compare les raccords de l'ordre actuel A→B→C→D à ceux de l'ordre inversé A→C→B→D.
// Si l'ordre inversé se raccorde nettement mieux, la paire est suspecte.
//
// Le raccord entre deux textes = somme des poids (IDF) des mots rares communs à la fin
// du premier et au début du second. Calculé sur la VO (et la VF quand elle existe),
// avec deux tailles de fenêtre ; le score final est la moyenne géométrique des rapports.
//
// Calibrage (Descent of the Demon God, déc. 2026) : la vraie inversion 49/50 obtient 1,25 (et 1,21 pour la paire 48/49) ;
// en inversant artificiellement chaque paire du roman, environ 9 inversions sur 10
// dépassent le seuil. Les quelques paires saines qui le dépassent se vérifient à la main
// puis se documentent dans scripts/chapter-checks-allow.json (clé « raccord <n> »).

const WINDOWS = [800, 1500];
const FIELDS = ['originalText', 'translatedText'];
export const SWAP_THRESHOLD = 1.15;

const tokens = t => (t || '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .match(/[a-z][a-z'’-]{2,}/g) || [];

// Un chapitre de résumé ou sans vraie VO ne permet pas de juger un raccord.
export const hasRealText = c =>
  (c.originalText || '').length > 1500 && !/^\s*\[R[ée]sum[ée]\]/.test(c.translatedText || '');

export function continuityScores(chapters) {
  const ch = chapters.filter(hasRealText);
  const idf = {};
  const cache = new Map();
  for (const f of FIELDS) {
    const df = new Map();
    let n = 0;
    for (const c of ch) {
      if (!c[f]) continue;
      n++;
      for (const w of new Set(tokens(c[f]))) df.set(w, (df.get(w) || 0) + 1);
    }
    idf[f] = w => Math.log(n / (df.get(w) || 1));
  }
  const sets = (c, f, W) => {
    const key = `${c.id}|${f}|${W}`;
    if (!cache.has(key)) {
      const t = c[f] || '';
      cache.set(key, { start: new Set(tokens(t.slice(0, W))), end: new Set(tokens(t.slice(-W))) });
    }
    return cache.get(key);
  };
  const link = (a, b, f, W) => {
    const e = sets(a, f, W).end, s = sets(b, f, W).start;
    let x = 0;
    for (const w of e) if (s.has(w)) x += idf[f](w);
    return x;
  };

  const results = [];
  for (let i = 0; i + 1 < ch.length; i++) {
    const A = ch[i - 1], B = ch[i], C = ch[i + 1], D = ch[i + 2];
    const ratios = [];
    for (const f of FIELDS) {
      if (![A, B, C, D].every(x => !x || x[f])) continue;
      for (const W of WINDOWS) {
        const cur = (A ? link(A, B, f, W) : 0) + link(B, C, f, W) + (D ? link(C, D, f, W) : 0);
        const swp = (A ? link(A, C, f, W) : 0) + link(C, B, f, W) + (D ? link(B, D, f, W) : 0);
        ratios.push(swp / Math.max(cur, 1));
      }
    }
    if (!ratios.length) continue;
    const score = Math.exp(ratios.reduce((s, r) => s + Math.log(r), 0) / ratios.length);
    results.push({ first: B, second: C, score });
  }
  return results;
}
