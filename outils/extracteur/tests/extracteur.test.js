import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.EXTRACTEUR_PAUSE_MS = '0';
const { Navigateur, lireRobots, verifierSite } = await import('../lib/reseau.js');
const { ouvrir, appliquer, numeroDuTitre, texteDe } = await import('../lib/page.js');
const { apprendre } = await import('../lib/regle.js');
const { Roman, extraire } = await import('../lib/extraction.js');
const { controler } = await import('../lib/controles.js');
const { Liseuse } = await import('../lib/liseuse.js');
const { siteEssai, recit } = await import('./site-essai.js');

const dossier = () => fs.mkdtempSync(path.join(os.tmpdir(), 'extracteur-'));
const page = (html, url = 'https://exemple.test/c/1') => ouvrir({ octets: Buffer.from(html), url });
async function parcours(site, { sommaire = true, maximum = Infinity, interroger, modele = null } = {}) {
  const nav = new Navigateur();
  const naviguer = async u => ouvrir(await nav.page(u));
  const apprendreIci = p => apprendre({ depart: p, navigateur: naviguer, modele, interroger, dire() {} });
  const { regle, apercus } = await apprendreIci(await naviguer(site.premier));
  const roman = Roman.creer(dossier(), { nom: 'Le Phare', depart: site.premier, sommaire: sommaire ? `${site.base}/roman` : null, langue: 'EN' });
  const r = await extraire({ roman, regle, maximum, naviguer, dire() {}, reapprendre: async p => (await apprendreIci(p)).regle });
  return { roman, regle, apercus, naviguer, r, bloquants: roman.etat.controles.filter(c => c.niveau === 'bloquant').map(c => c.message) };
}

for (const gabarit of ['classique', 'genere']) {
  test(`site ${gabarit} : tout le récit, rien que le récit`, async t => {
    const site = await siteEssai({ gabarit }); t.after(site.fermer);
    const { roman, bloquants } = await parcours(site);
    assert.deepEqual(bloquants, []);
    const c = roman.complets();
    assert.deepEqual(c.map(x => x.numero), [1, 2, 3, 4, 5, 6, 7, 8]);
    c.forEach((x, i) => { for (const p of recit(i + 1)) assert.ok(x.texte.includes(p), `paragraphe perdu au ${i + 1}`); assert.ok(!/Lecteur|Accueil|Also read/.test(x.texte)); });
  });
}

test('un chapitre sauté par le lien suivant est repris depuis le sommaire, à sa place', async t => {
  const site = await siteEssai({ sauts: { 4: 6 } }); t.after(site.fermer);
  const { roman, bloquants } = await parcours(site);
  assert.deepEqual(roman.etat.chapitres.map(c => c.numero), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(bloquants, []);
});
test('sans sommaire, le même saut est signalé comme un trou', async t => {
  const site = await siteEssai({ sauts: { 4: 6 } }); t.after(site.fermer);
  assert.match((await parcours(site, { sommaire: false })).bloquants.join(), /Il manque le chapitre 5/);
});
test('chapitre du sommaire introuvable : bloquant', async t => {
  const site = await siteEssai({ sauts: { 4: 6 }, page: n => n === 5 && { code: 404 } }); t.after(site.fermer);
  assert.match((await parcours(site)).bloquants.join(), /pas extrait : « Chapitre 5/);
});
test('le site change de mise en page en cours de route : règle réapprise', async t => {
  const site = await siteEssai(); t.after(site.fermer);
  let vus = 0;
  site.reglages.page = n => { if (n === 6 && ++vus) site.reglages.gabarit = 'genere'; return null; };
  const { roman, bloquants } = await parcours(site);
  assert.equal(roman.etat.chapitres.length, 8);
  assert.deepEqual(bloquants, []);
});
test('refus, anti-robot et chapitre payant : arrêt sans insister', async t => {
  for (const [cas, attendu] of [
    [{ code: 403 }, /refuse l'accès \(code 403\)/],
    [{ code: 403, html: '<title>Just a moment...</title>', entetes: { 'cf-mitigated': 'challenge' } }, /anti-robot/],
    [{ code: 200, html: '<h2 class="chapter-title">Chapitre 5</h2><div id="chapter-body"><p>Unlock this chapter with 5 coins.</p></div>' }, /payant/],
  ]) {
    const site = await siteEssai({ page: n => n === 5 && cas }); t.after(site.fermer);
    const { roman, bloquants } = await parcours(site, { sommaire: false });
    assert.equal(roman.etat.chapitres.length, 4);
    assert.match(bloquants[0], attendu);
    assert.equal(site.demandes.filter(u => u.endsWith('chapitre-5')).length, 1);
    assert.match(roman.etat.suite, /chapitre-5$/);
  }
});
test('reprise après un nombre limité, puis quand de nouveaux chapitres sortent', async t => {
  const site = await siteEssai(); t.after(site.fermer);
  const { roman, regle, naviguer } = await parcours(site, { maximum: 3 });
  assert.equal(roman.etat.chapitres.length, 3);
  await extraire({ roman, regle, maximum: Infinity, naviguer, dire() {} });
  assert.equal(roman.etat.chapitres.length, 8);
  const { ajoutes } = await extraire({ roman, regle, maximum: Infinity, naviguer, dire() {} });
  assert.equal(ajoutes, 0);
});
test('robots.txt', async t => {
  const r = lireRobots('User-agent: autre\nDisallow: /\n\nUser-agent: *\nCrawl-delay: 4\nDisallow: /prive\nAllow: /prive/ok\nDisallow: /*.pdf$');
  assert.equal(r.delaiMs, 4000);
  assert.deepEqual(['/a', '/prive/x', '/prive/ok/1', '/x.pdf', '/x.pdfs'].map(c => r.autorise(c)), [true, false, true, false, true]);
  const site = await siteEssai({ robots: 'User-agent: *\nDisallow: /roman/' }); t.after(site.fermer);
  await assert.rejects(new Navigateur().page(site.premier), /robots\.txt/);
  assert.deepEqual(site.demandes, ['/robots.txt']);
});
test('Webnovel est refusé', () => { assert.throws(() => verifierSite('https://www.webnovel.com/book/1/2'), /interdisent/); assert.doesNotThrow(() => verifierSite('https://notwebnovel.com/')); });

test('une IA qui se trompe est corrigée par les vérifications', async t => {
  const site = await siteEssai(); t.after(site.fermer);
  let essais = 0;
  const interroger = async ({ question, schema }) => {
    const cle = Object.keys(schema.properties)[0];
    const num = re => Number(question.split('\n').find(l => re.test(l))?.match(/^\[(\d+)\]/)?.[1] ?? 0);
    if (cle === 'suivant') return { suivant: essais++ ? num(/« Next »/) : num(/« Index »/) };
    if (cle === 'texte') return { texte: /est fausse/.test(question) ? num(/chapter-body/) : num(/comments-area|class="comment"/) };
    if (cle === 'titre') return { titre: num(/novel-title/) };
    return { retirer: [num(/ad-box/), num(/« Lisez/)] };
  };
  const { roman, regle, bloquants } = await parcours(site, { interroger, modele: 'faux' });
  assert.match(regle.contenu, /chapter-body/);
  assert.equal(regle.titre, null);
  assert.deepEqual(bloquants, []);
  assert.ok(!/bougies|derniers chapitres/.test(roman.complets()[0].texte));
  assert.equal(roman.etat.chapitres[0].retire.length, 2);
});

test('texte : <br>, entités, encodage, phrase coupée par une balise', () => {
  const p = page('<body><div id="t">Un &amp; deux<br>trois<p>qua<i>tre</i> <b>cinq</b></p><hr><p>six</p></div>');
  assert.equal(texteDe(p.$('#t')[0]), 'Un & deux\ntrois\n\nquatre cinq\n\n***\n\nsix');
  const latin = ouvrir({ octets: Buffer.from('<p>\xe9t\xe9</p>', 'latin1'), charset: 'iso-8859-1', url: 'https://x.test/' });
  assert.equal(latin.$('p').text(), 'été');
  assert.equal(appliquer(page('<div id="t"><p>a</p><p style="display:none">piège</p></div>'), { contenu: '#t' }).retire[0], 'piège');
});
test('numéros de chapitre', () => {
  for (const [t, n] of [['Chapter 12: X', 12], ['Ch. 7.5', 7.5], ['12. Titre', 12], ['제 5화', 5], ['第33章 夜', 33], ['The 3 Kings', null], ['Book 2 Chapter 9', 9]]) assert.equal(numeroDuTitre(t), n, t);
});

const faux = (n, taille = 5000, numero = n) => ({ titre: `Chapter ${numero}`, numero, url: `https://x.test/${n}`, texte: `${n} `.repeat(taille / 4) + 'fin.', retire: [], images: 0 });
const bloque = (...a) => controler(...a).filter(c => c.niveau === 'bloquant').map(c => c.message).join('\n');
test('contrôles : trous, doublons, tronqués, traductions collées', () => {
  const serie = Array.from({ length: 24 }, (_, i) => faux(i + 1));
  assert.equal(bloque(serie), '');
  assert.match(bloque(serie.filter((_, i) => i < 5 || i > 7)), /manque les chapitres 6 à 8/);
  assert.match(bloque([...serie, { ...faux(25), texte: serie[3].texte }]), /même texte/);
  assert.match(bloque(serie.map((c, i) => i === 9 ? { ...c, texte: 'Court.' } : c)), /anormalement court/);
  // Le cas réel de Descent of the Demon God : numéros continus, longueur qui double.
  assert.match(bloque(serie.map((c, i) => i >= 12 ? faux(i + 1, 9400) : c)), /deux traductions collées/);
  assert.match(bloque(serie, { sommaire: { reconnus: 24, manquants: [], apres: 3 }, fini: true }), /encore 3 chapitre/);
});

function depot(chapitres = []) {
  const d = dossier();
  const t = JSON.stringify([{ id: 'dg', name: 'DG', glossary: [], chapters: chapitres }], null, 2);
  for (const p of ['data', 'public/data', 'public/data/toc', 'scripts']) fs.mkdirSync(path.join(d, p), { recursive: true });
  for (const p of ['data', 'public/data']) fs.writeFileSync(path.join(d, p, 'projects.json'), t);
  fs.writeFileSync(path.join(d, 'scripts/check-chapters.js'), 'console.log("ERR essai");process.exit(1)');
  return { d, lire: () => JSON.parse(fs.readFileSync(path.join(d, 'data/projects.json')))[0].chapters, brut: t };
}
const romanFaux = nums => { const c = nums.map((n, i) => ({ ...faux(i + 1), numero: n })); return { etat: { langue: 'EN', depart: 'https://x.test/1', chapitres: c }, complets: () => c }; };
const ancien = (number, extra) => ({ id: `dg-ch-${number}`, number, title: 'x', originalText: `ancien ${number}`, ...extra });

test('ajout : combler un trou sans renuméroter, puis annuler', async () => {
  const { d, lire, brut } = depot([ancien(178), ancien(179)]);
  const l = new Liseuse(d);
  const toc = path.join(d, 'public/data/toc/dg.json');
  const tocBrut = JSON.stringify({ entries: [{ n: 67 }, { n: 68 }, { n: 69 }, { n: 70 }], coverage: [{ chapters: [178, 178], official: [67, 67], count: 1, evidence: 'x' }] });
  fs.writeFileSync(toc, tocBrut);
  const r = l.ajouter(romanFaux([68, 69]), { projetId: 'dg', apres: 178 });
  assert.deepEqual(lire().map(c => c.number), [178, 178.001, 178.002, 179]);
  assert.equal(lire()[1].sourceNumber, 68); assert.ok(lire()[1].orderNote); assert.equal(lire()[1].status, 'pending');
  assert.equal(r.aRattacher, true);
  assert.throws(() => l.rattacher({ projetId: 'dg', de: r.de, a: r.a, officielDe: 68, officielA: 69, preuve: 'ok' }), /phrase/);
  assert.throws(() => l.rattacher({ projetId: 'dg', de: r.de, a: r.a, officielDe: 67, officielA: 69, preuve: 'même première scène' }), /Déjà pris/);
  l.rattacher({ projetId: 'dg', de: r.de, a: r.a, officielDe: 68, officielA: 69, preuve: 'même première scène' });
  assert.equal(JSON.parse(fs.readFileSync(toc)).coverage[1].count, 2);
  assert.equal((await l.controler()).reussi, false);
  l.annuler();
  assert.equal(fs.readFileSync(path.join(d, 'public/data/projects.json'), 'utf8'), brut);
  assert.equal(fs.readFileSync(toc, 'utf8'), tocBrut);
});
test('ajout : un numéro déjà pris bloque tout, un chapitre déjà présent est ignoré', () => {
  const { d, lire } = depot([ancien(1), ancien(41.1, { sourceNumber: 128 })]);
  const l = new Liseuse(d);
  assert.throws(() => l.ajouter(romanFaux([1, 2]), { projetId: 'dg' }), /Conflit/);
  assert.throws(() => l.ajouter(romanFaux([127, 128]), { projetId: 'dg' }), /Conflit/);
  assert.equal(lire().length, 2);
  l.ajouter(romanFaux([2, 3]), { projetId: 'dg' });
  assert.throws(() => l.ajouter(romanFaux([2, 3]), { projetId: 'dg' }), /déjà dans la liseuse/);
});
test('ajout : l\'annulation refuse d\'effacer un travail fait depuis', () => {
  const { d } = depot([ancien(1)]);
  const l = new Liseuse(d);
  l.ajouter(romanFaux([2]), { projetId: 'dg' });
  fs.appendFileSync(path.join(d, 'data/projects.json'), '\n');
  assert.throws(() => l.annuler(), /ont changé/);
});
test('ajout : nouveau roman « non vérifié », prologue rangé avant le 1', () => {
  const { d } = depot();
  const l = new Liseuse(d);
  const r = l.ajouter(romanFaux([null, 1, 2, null, 3]), { nouveauNom: 'Le Phare' });
  const p = JSON.parse(fs.readFileSync(path.join(d, 'data/projects.json')))[1];
  assert.deepEqual(p.chapters.map(c => c.number), [0, 1, 2, 2.01, 3]);
  assert.ok(JSON.parse(fs.readFileSync(path.join(d, 'public/data/toc/le-phare.json'))).unverified);
  assert.equal(r.aRattacher, false);
});
