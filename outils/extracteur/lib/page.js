// Lecture d'une page HTML : texte propre, inventaire numéroté pour l'IA, sélecteurs CSS stables.
import * as cheerio from 'cheerio';

const BLOCS = new Set('address article aside blockquote body center dd details div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul'.split(' '));
const MUETS = 'script, style, noscript, template, svg, iframe, canvas, object, link, meta, input, select, option, textarea';

export const normaliser = s => (s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const compact = s => (s || '').replace(/\s+/g, ' ').trim();

export function ouvrir({ octets, charset, url }) {
  const $ = cheerio.loadBuffer(octets, { encoding: { transportLayerEncodingLabel: charset, defaultEncoding: 'utf8' } });
  // Pages vides sans JavaScript : à repérer avant d'enlever les scripts.
  const scripts = $('script').length;
  const base = $('base[href]').attr('href');
  $(MUETS).remove();
  let racine = url;
  try { if (base) racine = new URL(base, url).href; } catch { /* base illisible : on garde l'adresse de la page */ }
  return { $, url, base: racine, scripts };
}

// Texte d'un élément : un paragraphe par bloc, <br> = retour à la ligne, <hr> = séparateur.
export function texteDe(noeud) {
  let t = '';
  const visiter = n => {
    if (n.type === 'text') { t += n.data.replace(/[\s\u200b\ufeff]+/g, ' '); return; }
    if (n.type !== 'tag' && n.type !== 'root') return;
    if (n.name === 'br') { t += '\n'; return; }
    if (n.name === 'hr') { t += '\n\n***\n\n'; return; }
    const bloc = BLOCS.has(n.name);
    if (bloc) t += '\n\n';
    for (const e of n.children || []) visiter(e);
    if (bloc) t += '\n\n';
  };
  visiter(noeud);
  return t.split('\n').map(l => l.trim()).join('\n').replace(/\n{2,}/g, '\n\n').trim();
}

export function adresseLien(page, el) {
  const href = page.$(el).attr('href');
  if (!href || /^(#|javascript:|mailto:)/i.test(href.trim())) return null;
  try {
    const u = new URL(href.trim(), page.base);
    u.hash = '';
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
}
export const cleUrl = url => { const u = new URL(url); return u.host.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + u.search; };

// ---------- Sélecteurs ----------
const echapper = s => s.replace(/[^\w-]|^(?=\d)/g, c => c ? '\\' + c : '\\3' ).replace(/^\\3(\d)/, '\\3$1 ');
// Écarte les noms générés (css-1x9fk2, sc-bdVaJa, post-88123…) qui changent d'une page à l'autre.
const nomStable = n => n.length <= 50 && !/\d{3,}/.test(n) && !/^(css|sc|jsx|svelte)-/i.test(n) && !/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[\w-]{6,}$/.test(n) && !/^(active|current|show|open|selected|lazy.*)$/i.test(n);

// Sélecteurs possibles d'un élément, du plus solide au plus fragile. Tous le désignent lui seul sur cette page.
export function selecteursDe($, el) {
  const propres = noeud => {
    const liste = [];
    const { id, class: classe } = noeud.attribs || {};
    if (id && nomStable(id)) liste.push(`#${echapper(id)}`);
    const prefixe = id?.match(/^([a-z][a-z_-]{3,}[-_])\d+$/i)?.[1];
    if (prefixe) liste.push(`${noeud.name}[id^="${prefixe}"]`);
    if (noeud.name === 'a' && /\bnext\b/i.test(noeud.attribs.rel || '')) liste.push('a[rel~="next"]');
    const itemprop = noeud.attribs?.itemprop;
    if (itemprop && /^[\w-]+$/.test(itemprop)) liste.push(`[itemprop="${itemprop}"]`);
    const classes = (classe || '').split(/\s+/).filter(c => c && nomStable(c));
    for (const c of classes) liste.push(`${noeud.name}.${echapper(c)}`);
    if (classes.length > 1) liste.push(noeud.name + classes.map(c => '.' + echapper(c)).join(''));
    return liste;
  };
  const seul = s => { const r = $(s); return r.length === 1 && r[0] === el; };
  const resultat = [];
  const ajouter = s => { try { if (!resultat.includes(s) && seul(s)) resultat.push(s); } catch { /* sélecteur invalide */ } };
  propres(el).forEach(ajouter);
  ajouter(el.name);
  for (let p = el.parent, n = 0; p && p.type === 'tag' && n < 5; p = p.parent, n++) {
    for (const sp of propres(p)) for (const se of [...propres(el), el.name]) ajouter(`${sp} ${se}`);
  }
  const chemin = [];
  for (let n = el; n && n.type === 'tag' && n.name !== 'html'; n = n.parent) {
    const freres = n.parent.children.filter(f => f.type === 'tag' && f.name === n.name);
    chemin.unshift(freres.length > 1 ? `${n.name}:nth-of-type(${freres.indexOf(n) + 1})` : n.name);
  }
  ajouter(chemin.join(' > '));
  return resultat;
}

const etiquette = el => {
  const { id, class: c } = el.attribs || {};
  return `<${el.name}${id ? ` id="${id.slice(0, 50)}"` : ''}${c ? ` class="${c.slice(0, 80)}"` : ''}>`;
};
const partLiens = ($, el, total) => total ? $(el).find('a').toArray().reduce((n, a) => n + compact($(a).text()).length, 0) / total : 0;

// ---------- Inventaires numérotés ----------
const estFeuille = n => n.type === 'tag' && BLOCS.has(n.name) && !(function contient(x) {
  return (x.children || []).some(e => e.type === 'tag' && (BLOCS.has(e.name) || contient(e)));
})(n);

// Texte porté directement par un élément : ses paragraphes et son texte nu, pas celui de ses sous-parties.
function mesurer($, el) {
  let direct = 0, paragraphes = 0;
  for (const e of el.children) {
    const texte = e.type === 'text' ? compact(e.data) : (e.type === 'tag' && (estFeuille(e) || !BLOCS.has(e.name))) ? compact($(e).text()) : '';
    if (!texte) continue;
    if (e.type === 'tag' && partLiens($, e, texte.length) > 0.5) continue;
    direct += texte.length; paragraphes++;
  }
  return { direct, paragraphes };
}

export function blocsDeTexte(page) {
  const { $ } = page;
  const mesures = new Map();
  $('body, body *').each((_, el) => {
    if (!BLOCS.has(el.name)) return;
    const m = mesurer($, el);
    if (m.direct >= 150) mesures.set(el, m);
  });
  const vus = new Set();
  for (const el of mesures.keys()) {
    for (let p = el, n = 0; p && p.type === 'tag' && p.name !== 'html' && n < 4; p = p.parent, n++) if (!estFeuille(p) || mesures.size === 1 || p.name !== 'p') vus.add(p);
  }
  return [...vus].map(el => {
    const texte = texteDe(el);
    return { el, texte, direct: mesures.get(el)?.direct ?? 0, paragraphes: texte.split(/\n+/).filter(Boolean).length, liens: partLiens($, el, compact(texte).length) };
  }).filter(b => b.texte.length >= 150)
    // Un simple emballage (même texte que son unique enfant) n'apporte rien de plus.
    .filter((b, _, tous) => !tous.some(a => a !== b && a.el.parent === b.el && a.texte.length === b.texte.length))
    .sort((a, b) => b.direct - a.direct || b.texte.length - a.texte.length);
}

// Meilleur bloc sans IA : le plus de texte direct, hors zones de commentaires et de menus.
const HORS_TEXTE = /comment|disqus|sidebar|footer|menu|navbar|related|review|widget/i;
export function blocGenerique(page, blocs = blocsDeTexte(page)) {
  const note = b => {
    let n = b.direct * (1 - Math.min(1, b.liens));
    for (let p = b.el; p && p.type === 'tag'; p = p.parent) {
      if (p.name !== 'body' && (HORS_TEXTE.test(`${p.attribs?.id || ''} ${p.attribs?.class || ''}`) || ['nav', 'footer', 'aside'].includes(p.name))) { n *= 0.1; break; }
    }
    return n;
  };
  return [...blocs].sort((a, b) => note(b) - note(a))[0] || null;
}

export function inventaireTexte(page) {
  const blocs = blocsDeTexte(page).slice(0, 12);
  return blocs.map((b, i) => {
    const t = compact(b.texte);
    return { ...b, ligne: `[${i + 1}] ${etiquette(b.el)} : ${t.length} caractères, ${b.paragraphes} paragraphes, ${Math.round(b.liens * 100)} % de liens. Début : « ${t.slice(0, 110)} » Fin : « ${t.slice(-90)} »` };
  });
}

export function inventaireTitres(page) {
  const { $ } = page;
  const vus = new Set(), liste = [];
  $('h1, h2, h3, h4, [class*="title"], [id*="title"], [class*="chapter"], [class*="heading"]').each((_, el) => {
    const t = compact($(el).text());
    if (!t || t.length > 160 || el.name === 'a' || vus.has(t + el.name) || liste.length >= 15) return;
    vus.add(t + el.name);
    liste.push({ el, texte: t, ligne: `[${liste.length + 1}] ${etiquette(el)} « ${t} »` });
  });
  return liste;
}

export const MOT_SUIVANT = /\b(next|suivant|suivante|siguiente|weiter|prossimo)\b|下一|다음|次[のへ話]|^\s*(›|»|→|>|>>)\s*$/i;
export const MOT_PRECEDENT = /\b(prev|previous|precedent|précédent|anterior)\b|上一|이전|前[のへ話]|^\s*(‹|«|←|<|<<)\s*$/i;
const forme = url => cleUrl(url).replace(/\d+/g, '#');
const dossier = url => cleUrl(url).replace(/[^/]*$/, '');

export function inventaireLiens(page) {
  const { $ } = page;
  const ici = cleUrl(page.url);
  const liste = [];
  $('a[href]').each((_, el) => {
    const url = adresseLien(page, el);
    if (!url || cleUrl(url) === ici || new URL(url).host.replace(/^www\./, '') !== new URL(page.url).host.replace(/^www\./, '')) return;
    const texte = compact($(el).text()) || compact($(el).attr('aria-label') || $(el).attr('title') || $(el).find('img').attr('alt') || '');
    const indices = `${texte} ${el.attribs.rel || ''} ${el.attribs.class || ''} ${el.attribs.id || ''} ${el.attribs['aria-label'] || ''}`;
    const note = (/\bnext\b/i.test(el.attribs.rel || '') ? 8 : 0) + (MOT_SUIVANT.test(texte) ? 6 : MOT_SUIVANT.test(indices.replace(/[-_]/g, ' ')) ? 4 : 0)
      + (forme(url) === forme(page.url) ? 2 : dossier(url) === dossier(page.url) ? 1 : 0) - (MOT_PRECEDENT.test(indices.replace(/[-_]/g, ' ')) ? 6 : 0);
    liste.push({ el, url, texte, note });
  });
  return liste.sort((a, b) => b.note - a.note).slice(0, 20)
    .map((l, i) => ({ ...l, ligne: `[${i + 1}] ${etiquette(l.el)}${l.el.attribs.rel ? ` rel="${l.el.attribs.rel}"` : ''} « ${l.texte.slice(0, 60)} » vers ${new URL(l.url).pathname}${new URL(l.url).search}` }));
}

// Morceaux du bloc de texte qui pourraient ne pas être du récit : pubs, menus, phrases répétées sur chaque page.
export function inventaireIntrus(page, selecteur, autresPages) {
  const { $ } = page;
  const bloc = $(selecteur)[0];
  if (!bloc) return [];
  const ailleurs = autresPages.map(p => {
    const b = p.$(selecteur)[0];
    return new Set(b ? texteDe(b).split(/\n+/).map(normaliser) : []);
  });
  const total = compact($(bloc).text()).length;
  const liste = [];
  const retenu = new Set();
  $(bloc).find('*').each((_, el) => {
    if (liste.length >= 25) return;
    for (let p = el.parent; p && p !== bloc; p = p.parent) if (retenu.has(p)) return;
    const t = compact($(el).text());
    if (!t || t.length > total * 0.2) return;
    const repete = t.length > 3 && ailleurs.length > 0 && ailleurs.every(s => s.has(normaliser(t)));
    const zone = BLOCS.has(el.name) && el.name !== 'p' && !/^h\d$/.test(el.name) && (el.attribs.class || el.attribs.id) && (partLiens($, el, t.length) > 0.3 || /\b(ad|ads|advert|promo|nav|share|social|sponsor|banner|author-?note|note)/i.test(`${el.attribs.class || ''} ${el.attribs.id || ''}`));
    if (!repete && !zone) return;
    retenu.add(el);
    liste.push({ el, texte: t, repete, ligne: `[${liste.length + 1}] ${etiquette(el)}${repete ? ' (phrase identique sur chaque page)' : ''} « ${t.slice(0, 160)} »` });
  });
  return liste;
}

// ---------- Application d'une règle ----------
export function lienSuivant(page, regle) {
  if (!regle) return null;
  const { $ } = page;
  let candidats;
  try { candidats = $(regle.selecteur).toArray(); } catch { return null; }
  if (regle.texte) candidats = candidats.filter(a => normaliserLien($(a).text()) === regle.texte);
  const urls = [...new Set(candidats.map(a => adresseLien(page, a)).filter(u => u && cleUrl(u) !== cleUrl(page.url)))];
  return urls.length === 1 ? urls[0] : null;
}
export const normaliserLien = s => compact(s).toLowerCase();

export function appliquer(page, regle) {
  const { $ } = page;
  const elements = $(regle.contenu).toArray();
  const titre = regle.titre ? compact($(regle.titre).first().text()) : '';
  const retire = [];
  const morceaux = elements.map(el => {
    const copie = $(el).clone();
    copie.find('[hidden], [style*="display:none"], [style*="display: none"]').each((_, x) => { const t = compact($(x).text()); if (t) retire.push(t); $(x).remove(); });
    for (const s of regle.retirer || []) copie.find(s).each((_, x) => { const t = compact($(x).text()); if (t) retire.push(t); $(x).remove(); });
    const phrases = new Set(regle.phrases || []);
    // Une phrase répétée n'est enlevée que si elle forme un paragraphe à elle seule.
    return texteDe(copie[0]).split('\n').filter(l => { if (l && phrases.has(normaliser(l))) { retire.push(l); return false; } return true; }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  });
  let texte = morceaux.filter(Boolean).join('\n\n');
  const [premiere] = texte.split('\n');
  let titreFinal = titre || compact($('title').text());
  if (titre && normaliser(premiere) === normaliser(titre)) texte = texte.slice(premiere.length).trim();
  else if (/^\s*(chapter|chapitre|episode)\s*\d+/i.test(premiere) && premiere.length < 160 && numeroDuTitre(titreFinal) == null) { titreFinal = compact(premiere); texte = texte.slice(premiere.length).trim(); }
  return { titre: titreFinal, texte, retire, images: elements.reduce((n, el) => n + $(el).find('img').length, 0), trouve: elements.length };
}

export function numeroDuTitre(titre) {
  const m = (titre || '').match(/(?:\b(?:chapter|chapitre|chap|ch|episode|épisode|ep)\b\.?|第)\s*[:#-]?\s*(\d+(?:\.\d+)?)/i) || (titre || '').match(/^\s*#?(\d+(?:\.\d+)?)\s*(?:[.:)–—-]|화|話|章|$)/) || (titre || '').match(/(\d+)\s*(?:화|話|章)/);
  return m ? Number(m[1]) : null;
}
export function numeroDeUrl(url) {
  const chemin = decodeURIComponent(new URL(url).pathname);
  const m = chemin.match(/(?:chapter|chapitre|chap|ch|episode|ep)[-_/]?(\d+)/i);
  return m ? Number(m[1]) : null;
}

// Lien vers les conditions d'utilisation, montré avant toute extraction.
export function liensConditions(page) {
  const vus = new Map();
  page.$('a[href]').each((_, el) => {
    const t = compact(page.$(el).text()), url = adresseLien(page, el);
    if (url && t.length < 60 && /terms|conditions|mentions légales|legal|copyright|licen[sc]e|cgu|이용약관|利用規約/i.test(`${t} ${new URL(url).pathname}`)) vus.set(url, t || url);
  });
  return [...vus].slice(0, 5).map(([url, texte]) => ({ url, texte }));
}
export { forme as formeUrl };
