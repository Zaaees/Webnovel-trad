import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'chapitre.js');
const EN = 'The Sky Demon Order gathered in front of the old gate and waited for the Lord. Nobody dared to speak.';
const FR = "Le Culte se rassembla devant la vieille porte et attendit le Seigneur. Personne n'osait parler.";

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chapitre-'));
  for (const d of ['data', 'public/data/toc', 'scripts']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const chapters = [
    { id: 'c1', number: 1, title: 'Chapitre 1 : Un', originalText: EN, translatedText: FR, status: 'done' },
    { id: 'c2', number: 2, title: 'Chapter 2: Two', sourceTitle: 'Chapter 2: Two', originalText: `${EN}\n\n${EN}\n\n${EN}`, status: 'pending' },
    { id: 'c3', number: 3, title: 'Chapter 3', originalText: EN, status: 'pending' },
  ];
  const data = JSON.stringify([{ id: 'r', name: 'R', glossary: [{ id: 'g', original: 'Sky Demon Order', translation: 'Culte' }, { id: 'h', original: 'Blade', translation: 'Lame' }], chapters }]);
  fs.writeFileSync(path.join(dir, 'data/projects.json'), data);
  fs.writeFileSync(path.join(dir, 'public/data/projects.json'), data);
  fs.writeFileSync(path.join(dir, 'public/data/toc/r.json'), JSON.stringify({ coverage: [{ chapters: [1, 3], official: [1, 3], count: 3 }], gaps: [{ official: [2, 3], reason: 'x' }] }));
  const run = (...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
  const load = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const fill = parts => {
    const f = path.join(dir, 'data/travail/r/2.fr.txt');
    const source = fs.readFileSync(f, 'utf8').split('\n')[0];
    fs.writeFileSync(f, `${source}\nTITRE: Deux\nRACCORD: Suite directe.\n\n${parts.map((p, i) => `[${i + 1}] ${p}`).join('\n')}\n\nGLOSSAIRE\nold gate => vieille porte | lieu\n`);
  };
  // Un relecteur attentif : il voit les erreurs volontaires et approuve le reste
  const relire = () => {
    const outil = path.join(path.dirname(SCRIPT), 'relire.js');
    const go = c => { const r = spawnSync(process.execPath, [outil, c, 'r', '2'], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
    for (let tour = 0; tour < 2; tour++) {
      go('preparer');
      const { numeros, cle } = load('data/travail/.cles/r-2.json');
      fs.writeFileSync(path.join(dir, 'data/travail/r/2.avis.txt'), numeros.map(n => cle.some(c => c.n === n) ? `${n} pb : faux` : `${n} ok`).join('\n'));
      go('depouiller');
    }
  };
  return { dir, run, load, fill, relire };
}

test('préparer puis enregistrer un chapitre complet', () => {
  const { dir, run, load, fill, relire } = setup();
  assert.equal(run('preparer', 'r', '2').code, 0);
  const brief = fs.readFileSync(path.join(dir, 'data/travail/r/2.md'), 'utf8');
  assert.match(brief, /\[3\] The Sky/);
  assert.match(brief, /Sky Demon Order => Culte/);
  assert.doesNotMatch(brief, /Blade/);
  fill([FR, FR, FR]);
  assert.match(run('enregistrer', 'r', '2').out, /aucune relecture/);
  relire();
  const r = run('enregistrer', 'r', '2');
  assert.equal(r.code, 0, r.out);
  const [p] = load('data/projects.json');
  assert.equal(p.chapters[1].status, 'done');
  assert.equal(p.chapters[1].title, 'Chapitre 2 : Deux');
  assert.equal(p.chapters[0].translatedText, FR);
  assert.equal(p.glossary.length, 3);
  assert.deepEqual(load('public/data/projects.json'), [p]);
  assert.deepEqual(load('scripts/translated-chapters.json'), { r: [[2, 2]] });
  assert.deepEqual(load('public/data/toc/r.json').gaps.map(g => g.official), [[3, 3]]);
  assert.equal(fs.readdirSync(path.join(dir, 'data/backups/chapitres/r')).length, 1);
});
test('paragraphe vide, manquant ou en anglais : rien n\'est écrit', () => {
  for (const parts of [[FR, '', FR], [FR, FR], [FR, EN, FR]]) {
    const { dir, run, fill } = setup();
    run('preparer', 'r', '2');
    const before = fs.readFileSync(path.join(dir, 'data/projects.json'), 'utf8');
    fill(parts);
    const r = run('enregistrer', 'r', '2');
    assert.equal(r.code, 1);
    assert.match(r.out, /Rien n'a été enregistré/);
    assert.equal(fs.readFileSync(path.join(dir, 'data/projects.json'), 'utf8'), before);
    assert.equal(fs.existsSync(path.join(dir, 'data/.chapitre.lock')), false);
  }
});
test('un chapitre terminé n\'est pas écrasé sans --remplacer', () => {
  const { dir, run, load, fill, relire } = setup();
  run('preparer', 'r', '2');
  fill([FR, FR, FR]);
  relire();
  run('enregistrer', 'r', '2');
  assert.match(run('enregistrer', 'r', '2').out, /refus d'écraser/);
  assert.equal(run('enregistrer', 'r', '2', '--remplacer').code, 0);
  assert.equal(load('data/projects.json')[0].chapters[1].status, 'done');
  assert.equal(fs.readdirSync(path.join(dir, 'data/backups/chapitres/r')).length, 2);
});
test('texte modifié après la relecture : refus', () => {
  const { run, fill, relire } = setup();
  run('preparer', 'r', '2');
  fill([FR, FR, FR]);
  relire();
  fill([FR, FR, 'Le Culte se rassembla devant la vieille porte et attendit.']);
  assert.match(run('enregistrer', 'r', '2').out, /non relu : paragraphe\(s\) 3/);
});
test('VO modifiée depuis la préparation : refus', () => {
  const { dir, run, load, fill } = setup();
  run('preparer', 'r', '2');
  fill([FR, FR, FR]);
  const p = load('data/projects.json');
  p[0].chapters[1].originalText += ' More.';
  fs.writeFileSync(path.join(dir, 'data/projects.json'), JSON.stringify(p));
  assert.match(run('enregistrer', 'r', '2').out, /a changé depuis la préparation/);
});
