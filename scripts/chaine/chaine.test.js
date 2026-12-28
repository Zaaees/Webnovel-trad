import test from 'node:test';
import assert from 'node:assert/strict';
import { nettoyerVo, nombresFr, empreinte } from './texte.js';
import { alertes } from './controle.js';
import { verifierGlossaire, termesPresents, termeRespecte, proposerTerme } from './glossaire.js';
import { pieger, depouiller, aRelire } from './relecture.js';
import { verifierPreuve } from './preuve.js';

const msgs = (en, fr, g) => alertes([en], [fr], g).map(a => a.msg).join(' | ');
const G = [
  { id: 'a', original: 'Sky Demon', translation: 'Démon Céleste', variants: ['Chun Ma'] },
  { id: 'b', original: 'Sky Demon Order', translation: 'Culte du Démon Céleste', accepted: ['Culte'] },
  { id: 'c', original: 'Shakena', translation: 'Shakayna' },
];

test("nettoyage : notes d'équipe écartées et listées, récit gardé", () => {
  const r = nettoyerVo('"Hi."\n\n[Editor – Angel has dropped some of her tears.]\n\n[System locked.]\n\nThe editor: a man.');
  assert.deepEqual(r.exclus.map(x => x.text), ['[Editor – Angel has dropped some of her tears.]']);
  assert.equal(r.texte.split('\n\n').length, 3);
});

test('nombres en toutes lettres', () => {
  for (const [t, n] of [['vingt-huit ans', 28], ['quatre-vingt-dix-neuf', 99], ['cent quatorze personnes', 114], ['3,5 milliards', 3.5], ['cent mille', 100000], ['la 2e Rue', 2], ['deuxième', 2]]) assert.ok(nombresFr(t).has(n), t);
});

test("alertes : le cas réel « 2nd street » rendu par « 5e Rue », phrase et nom perdus", () => {
  assert.match(msgs('I am near 2nd street, and am on my way.', 'Je suis sur la 5e Rue, je prends la direction du point.'), /nombre absent : 2/);
  assert.match(msgs('He left. She stayed there alone.', 'Il partit et elle resta là, toute seule.'), /2 phrases en anglais, 1/);
  assert.match(msgs('Shakena smiled at him.', 'La femme lui sourit.', G), /Shakayna/);
  assert.equal(msgs('Shakena smiled at him.', 'Shakayna lui sourit.', G), '');
});

test('glossaire : terme le plus long, variantes, contradiction refusée', () => {
  assert.deepEqual(termesPresents(G, 'The Sky Demon Order came.').map(e => e.id), ['b']);
  assert.deepEqual(termesPresents(G, 'Lord Chun Ma came.').map(e => e.id), ['a']);
  assert.ok(termeRespecte(G[1], 'les fidèles du Culte'));
  assert.equal(verifierGlossaire(G).length, 0);
  assert.throws(() => proposerTerme(G, { original: 'Chun Ma', translation: 'Chun Ma' }), /deux fiches/);
  assert.equal(proposerTerme(G, { original: 'Blade', translation: 'Lame' }).length, 4);
});

const fr = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, `Hu Bong ne regarda pas la porte numéro ${i}. Il attendit ensuite deux longues heures.`]));
const nums = Object.keys(fr).map(Number);
const noms = ['Hu Bong', 'Shakayna'];

test('relecture : relecteur complaisant ou incomplet refusé, attentif accepté', () => {
  const { textes, cle } = pieger(nums, fr, noms);
  assert.equal(cle.length, 6);
  assert.ok(new Set(cle.map(c => c.type)).size >= 4);
  assert.ok(cle.every(c => textes[c.n] !== fr[c.n]));
  const tousOk = nums.map(n => ({ n, v: 'ok' }));
  assert.equal(depouiller(nums, textes, cle, tousOk).rates.length, 6);
  const attentif = nums.map(n => cle.some(c => c.n === n) ? { n, v: 'pb', note: 'faux' } : { n, v: 'ok' });
  assert.deepEqual(depouiller(nums, textes, cle, attentif.slice(1)).sansAvis, [1]);
  const r = depouiller(nums, textes, cle, attentif);
  assert.ok(r.acceptee);
  // Les paragraphes piégés n'ont pas été vus dans leur vrai état : ils restent à relire
  assert.deepEqual(aRelire(nums.map(n => ({ n })), fr, r.ok), cle.map(c => c.n).sort((a, b) => a - b));
});

test('preuve : toute modification après relecture bloque la publication', () => {
  const c = { originalText: 'One.\n\nTwo.', translatedText: 'Un.\n\nDeux.' };
  const p = { source: empreinte(c.originalText), paragraphes: ['Un.', 'Deux.'].map(empreinte), pieges: { poses: 4, trouves: 4 } };
  assert.deepEqual(verifierPreuve(c, p), []);
  assert.match(verifierPreuve({ ...c, translatedText: 'Un.\n\nTrois.' }, p).join(), /paragraphe\(s\) 2/);
  assert.match(verifierPreuve({ ...c, originalText: 'One.' }, p).join(), /anglais a changé/);
  assert.match(verifierPreuve(c, { ...p, pieges: { poses: 4, trouves: 3 } }).join(), /insuffisant/);
  assert.equal(verifierPreuve(c, null).length, 1);
});
