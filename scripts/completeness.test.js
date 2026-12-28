// Lancer : npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkCompleteness, computeCompleteness, lengthJumps } from '../src/completeness.js';

const chapter = (number, extra = {}) => ({ number, status: 'done', originalText: 'x'.repeat(10000), translatedText: 'texte', ...extra });
const chapters = (from, to, extra) => Array.from({ length: to - from + 1 }, (_, i) => chapter(from + i, extra));
const range = (a, b, c, d, count = b - a + 1) => ({ chapters: [a, b], official: [c, d], count, evidence: 'test' });
const toc = (last, coverage, extra = {}) => ({
  source: 's', url: 'u', checkedAt: '2026-12-28', episodeCount: last, episodeCountSource: 't',
  entries: Array.from({ length: last }, (_, i) => ({ n: i + 1, title: `T${i + 1}` })), coverage, ...extra,
});

test('roman complet', () => {
  const c = chapters(1, 30), t = toc(30, [range(1, 30, 1, 30)]);
  assert.deepEqual(checkCompleteness(c, t), { errors: [], warnings: [] });
  assert.equal(computeCompleteness(c, t).state, 'complete');
});

test('sans sommaire : bloqué, et jamais « complet »', () => {
  assert.equal(checkCompleteness(chapters(1, 5), null).errors.length, 1);
  assert.equal(computeCompleteness(chapters(1, 5), null).state, 'unverified');
});

test('trou non signalé : bloqué et localisé ; signalé : affiché au lecteur', () => {
  const c = chapters(1, 20), cover = [range(1, 10, 1, 10), range(11, 20, 16, 25)];
  assert.match(checkCompleteness(c, toc(25, cover)).errors.join(), /TROU : 5 .*\(11-15\) entre le ch\. 10 et le ch\. 11/);
  const declared = toc(25, cover, { gaps: [{ official: [11, 15], reason: 'r' }] });
  assert.deepEqual(checkCompleteness(c, declared).errors, []);
  const s = computeCompleteness(c, declared);
  assert.deepEqual([s.state, s.gaps[0].count, s.gaps[0].after, s.gaps[0].before], ['gaps', 5, 10, 11]);
});

test('trou comblé mais encore déclaré : à nettoyer', () => {
  const t = toc(20, [range(1, 20, 1, 20)], { gaps: [{ official: [5, 6], reason: 'r' }] });
  assert.match(checkCompleteness(chapters(1, 20), t).errors.join(), /n'en est plus un/);
});

test('chapitre effacé dans une plage', () => {
  const c = chapters(1, 20).filter(x => x.number !== 7), t = toc(20, [range(1, 20, 1, 20)]);
  assert.match(checkCompleteness(c, t).errors.join(), /19 chapitre\(s\) dans la liseuse au lieu de 20/);
  assert.notEqual(computeCompleteness(c, t).state, 'complete');
});

test('chapitre extrait mais pas traduit : toujours un trou pour le lecteur', () => {
  const c = chapters(1, 20);
  c[6].status = 'pending';
  const s = computeCompleteness(c, toc(20, [range(1, 20, 1, 20)]));
  assert.deepEqual([s.state, s.gaps[0].official, s.gaps[0].after, s.gaps[0].before], ['gaps', [7, 7], 6, 8]);
});

test('traduction en cours : fin pas encore traduite = partiel, pas un trou', () => {
  const c = [...chapters(1, 12), ...chapters(13, 20, { status: 'pending' })];
  const t = toc(20, [range(1, 20, 1, 20)]);
  assert.deepEqual(checkCompleteness(c, t).errors, []);
  assert.deepEqual([computeCompleteness(c, t).state, computeCompleteness(c, t).lastOfficial], ['partial', 12]);
});

test('nouveau chapitre non rattaché : bloqué, « non vérifié »', () => {
  const t = toc(20, [range(1, 20, 1, 20)]);
  assert.match(checkCompleteness(chapters(1, 21), t).errors.join(), /ch\. 21 : non rattaché/);
  assert.equal(computeCompleteness(chapters(1, 21), t).state, 'unverified');
});

test('un résumé ne comble pas un trou', () => {
  const c = [...chapters(1, 10), chapter(10.1, { translatedText: '[Résumé] …' }), ...chapters(11, 20)];
  const s = computeCompleteness(c, toc(21, [range(1, 10, 1, 10), range(11, 20, 12, 21)]));
  assert.deepEqual([s.state, s.gaps[0].official, s.gaps[0].after, s.summaries], ['gaps', [11, 11], 10.1, [10.1]]);
});

test('rattachement trop large pour le texte présent', () => {
  const t = toc(30, [range(1, 10, 1, 10), range(11, 20, 11, 30)]);
  assert.match(checkCompleteness(chapters(1, 20), t).errors.join(), /plage 11-20 : trop peu de texte/);
});

test('sommaire tronqué par rapport à la seconde source', () => {
  assert.match(checkCompleteness(chapters(1, 20), toc(20, [range(1, 20, 1, 20)], { episodeCount: 25 })).errors.join(), /annonce 25 épisodes/);
});

test('saut de longueur : signalé, sauf si le changement de découpage est rattaché', () => {
  const c = [...chapters(1, 20, { originalText: 'x'.repeat(5000) }), ...chapters(21, 40)];
  assert.equal(lengthJumps(c).length, 1);
  assert.match(checkCompleteness(c, toc(40, [range(1, 40, 1, 40)])).errors.join(), /deux traductions collées/);
  assert.deepEqual(checkCompleteness(c, toc(30, [range(1, 20, 1, 10), range(21, 40, 11, 30)])).errors, []);
});

test('cas réel : Descent of the Demon God, trou non signalé', () => {
  const p = JSON.parse(fs.readFileSync('data/projects.json', 'utf-8')).find(x => x.id === 'descent-of-the-demon-god');
  const t = JSON.parse(fs.readFileSync('public/data/toc/descent-of-the-demon-god.json', 'utf-8'));
  assert.deepEqual(checkCompleteness(p.chapters, t).errors, []);
  // Une traduction terminée (ch. 30) redevient en attente sans être annoncée au lecteur
  const lost = p.chapters.map(c => (c.number === 30 ? { ...c, status: 'pending', translatedText: '' } : c));
  assert.match(checkCompleteness(lost, t).errors.join('\n'), /30/);
});
