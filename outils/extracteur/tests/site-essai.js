// Faux sites de chapitres, au texte inventé, avec les pièges rencontrés en vrai.
import http from 'node:http';

const MOTS = 'la lanterne du port éclairait une barque vide tandis que Mira comptait les marches vers le phare où son frère gardait un secret depuis trois hivers sans jamais oser en parler aux anciens de la baie'.split(' ');
function phrase(g, n) { let s = ''; for (let i = 0; i < n; i++) s += (i ? ' ' : '') + MOTS[(g = (g * 48271) % 2147483647) % MOTS.length]; return [g, s[0].toUpperCase() + s.slice(1) + '.']; }
export function recit(n, paragraphes = 22) {
  let g = n * 7919 + 13; const liste = [];
  for (let i = 0; i < paragraphes; i++) { let p = ''; for (let k = 0; k < 3; k++) { let s; [g, s] = phrase(g, 12 + (g % 9)); p += (p ? ' ' : '') + s; } liste.push(p); }
  liste[0] = `Début du chapitre ${n}. ` + liste[0]; liste.push(`Ainsi finit la scène ${n}.`);
  return liste;
}
const commentaires = n => `<div class="comments-area"><h3>Comments</h3>${Array.from({ length: 6 }, (_, i) => `<div class="comment"><p>Lecteur ${i} : ${recit(n * 100 + i, 2).join(' ')}</p></div>`).join('')}</div>`;

// Chaque gabarit : (n, dernier, texte, titre) -> HTML
export const gabarits = {
  // Classique : classes lisibles, pub au milieu, phrase du site répétée, commentaires longs.
  classique: ({ n, dernier, p, titre, suite }) => `<!doctype html><html><head><meta charset="utf-8"><title>${titre} - Le Phare - Lecture</title></head><body>
<header><nav class="menu"><a href="/">Accueil</a><a href="/livres">Livres</a><a href="/conditions">Conditions d'utilisation</a></nav></header>
<div class="wrap"><h1 class="novel-title">Le Phare</h1><h2 class="chapter-title">${titre}</h2>
<div class="nav-links"><a class="btn" href="/roman/chapitre-${n - 1}">Previous</a><a class="btn" href="/roman">Index</a>${suite ? `<a class="btn" href="${suite}">Next</a>` : ''}</div>
<div id="chapter-body" class="reading">${p.slice(0, 5).map(x => `<p>${x}</p>`).join('')}<div class="ad-box"><a href="https://pub.invalid">Achetez nos bougies</a></div>${p.slice(5).map(x => `<p>${x}</p>`).join('')}<p>Lisez les derniers chapitres sur Phare Lecture !</p></div>
</div>${commentaires(n)}<footer>Mentions légales</footer></body></html>`,
  // Hostile aux règles écrites à la main : classes générées, <br> au lieu de <p>, lien en icône.
  genere: ({ n, p, titre, suite }) => `<!doctype html><html><head><meta charset="utf-8"><title>${titre}</title></head><body>
<div class="css-${n}ab9x1"><div class="css-9x${n}kq2"><h1>${titre}</h1></div><main><article id="post-${88000 + n}"><div class="sc-bZ${n}kAa">${p.join('<br><br>')}</div></article></main>
<div class="css-${n}zz123"><a aria-label="Previous chapter" href="/roman/chapitre-${n - 1}"><svg></svg></a>${suite ? `<a aria-label="Next chapter" rel="next" href="${suite}"><svg></svg></a>` : ''}</div></div>
<aside><h3>Also read</h3><ul><li><a href="/autre/chapitre-1">Another story, chapter 1</a></li><li><a href="/autre/chapitre-2">Next big hit</a></li></ul></aside></body></html>`,
};

export async function siteEssai({ gabarit = 'classique', dernier = 8, robots = '', page = null, sauts = {}, longueur = () => 22, sommaire = null } = {}) {
  const demandes = [];
  const reglages = { gabarit, page };
  const s = http.createServer((q, r) => {
    demandes.push(q.url);
    const html = (t, code = 200, h = {}) => { r.writeHead(code, { 'Content-Type': 'text/html', ...h }); r.end(t); };
    if (q.url === '/robots.txt') { r.writeHead(robots ? 200 : 404, { 'Content-Type': 'text/plain' }); return r.end(robots); }
    if (q.url === '/roman') return html(`<html><body><h1>Le Phare</h1><a href="/roman/chapitre-1">Lire</a><ul>${(sommaire || Array.from({ length: dernier }, (_, i) => i + 1)).map(i => `<li><a href="/roman/chapitre-${i}">Chapitre ${i}</a></li>`).reverse().join('')}</ul></body></html>`);
    const m = q.url.match(/^\/(roman|autre)\/chapitre-(\d+)$/);
    const n = Number(m?.[2]);
    if (!m || n < 1 || n > dernier) return html('introuvable', 404);
    const special = reglages.page?.(n);
    if (special) return html(special.html ?? '', special.code, special.entetes);
    const s2 = sauts[n] ?? n + 1;
    html(gabarits[reglages.gabarit]({ n, dernier, p: recit(m[1] === 'autre' ? n + 5000 : n, longueur(n)), titre: `Chapitre ${n} : La marée ${n * 3}`, suite: s2 <= dernier ? `/roman/chapitre-${s2}` : null }));
  });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${s.address().port}`;
  return { base, premier: `${base}/roman/chapitre-1`, demandes, reglages, fermer: () => { s.closeAllConnections(); s.close(); } };
}
