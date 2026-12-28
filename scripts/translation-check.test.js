import test from 'node:test';
import assert from 'node:assert/strict';
import { addToRanges, checkTranslation, lostTranslations } from '../src/translation-check.js';

const EN = 'The old man walked slowly to the door and looked at the empty street. He was afraid of what he had seen that night.';
const FR = "Le vieil homme marcha lentement jusqu'à la porte et regarda la rue déserte. Il avait peur de ce qu'il avait vu cette nuit-là.";
const make = (vf, extra = {}) => ({ number: 1, originalText: Array(10).fill(EN).join('\n\n'), translatedText: vf.join('\n\n'), ...extra });
const full = () => Array(10).fill(FR);

test('une traduction complète passe', () => {
  assert.deepEqual(checkTranslation(make(full())), { errors: [], suspects: [] });
});
test('un seul paragraphe retiré est refusé, au milieu comme à la fin', () => {
  assert.match(checkTranslation(make(full().toSpliced(4, 1))).errors[0].message, /il en manque 1/);
  assert.match(checkTranslation(make(full().slice(0, -1))).errors[0].message, /il en manque 1/);
});
test('traduction vide, restée en anglais ou amputée : refusée avec le numéro du paragraphe', () => {
  assert.match(checkTranslation(make([])).errors[0].message, /vide/);
  assert.equal(checkTranslation(make(full().with(2, EN))).errors[0].vo, 3);
  assert.equal(checkTranslation(make(full().with(6, 'Le vieil homme.'))).errors[0].vo, 7);
});
test('une phrase retirée est signalée', () => {
  assert.equal(checkTranslation(make(full().with(3, FR.split('. ')[0] + '.'))).suspects[0].vo, 4);
});
test('les fusions déclarées sont acceptées, pas les fusions trop larges', () => {
  const merged = [FR + ' ' + FR, ...full().slice(2)];
  assert.equal(checkTranslation(make(merged, { alignment: [[0, 2, 1]] })).errors.length, 0);
  assert.match(checkTranslation(make([FR, ...full().slice(5)], { alignment: [[0, 5, 1]] })).errors[0].message, /rattachement invalide/);
});
test('un cri allongé ne compte pas comme du texte manquant', () => {
  assert.equal(checkTranslation({ number: 1, originalText: `“A${'h'.repeat(150)}!”`, translatedText: '« Aaaah ! »' }).errors.length, 0);
});
test('traductions perdues entre deux états', () => {
  const p = (status, text) => [{ id: 'a', chapters: [{ id: 'c', number: 3, status, translatedText: text }] }];
  assert.equal(lostTranslations(p('done', 'x'), p('done', 'y')).length, 0);
  assert.equal(lostTranslations(p('done', 'x'), p('pending', 'x')).length, 1);
  assert.equal(lostTranslations(p('done', 'x'), p('done', '')).length, 1);
  assert.equal(lostTranslations(p('done', 'x'), []).length, 1);
  assert.equal(lostTranslations(p('pending', ''), []).length, 0);
});
test('plages de numéros', () => {
  assert.deepEqual(addToRanges([[0, 67], [181, 244]], 68), [[0, 68], [181, 244]]);
  assert.deepEqual(addToRanges([[0, 67], [69, 80]], 68), [[0, 80]]);
  assert.deepEqual(addToRanges(undefined, 5), [[5, 5]]);
});
