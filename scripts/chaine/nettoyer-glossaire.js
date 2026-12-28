// Applique data/glossaire/<projet>.decisions.json au glossaire d'un projet. Ne touche à aucun chapitre.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { norm } from './texte.js';
import { verifierGlossaire, formesEn } from './glossaire.js';

/** @returns {{ glossary: any[], bilan: Record<string, any> }} */
export function nettoyer(glossary, decisions, corpusEn) {
  const reste = glossary.map(e => ({ ...e }));
  const prendre = o => {
    const i = reste.findIndex(e => e.original === o && !e.fait);
    return i < 0 ? null : reste.splice(i, 1)[0];
  };
  const absents = [], faites = [];
  for (const d of decisions.fiches) {
    const base = prendre(d.keep);
    if (!base) { absents.push(d.keep); continue; }
    const absorbes = [];
    for (const o of [d.keep, ...(d.merge || [])]) for (let e = prendre(o); e; e = prendre(o)) absorbes.push(e);
    const cle = s => norm(s).replace(/^the /, '');
    const variants = [...new Map([...absorbes.map(e => e.original), ...(d.variants || [])].map(v => [cle(v), v])).values()]
      .filter(v => cle(v) !== cle(d.keep));
    faites.push({
      ...base, translation: d.translation, locked: true,
      notes: d.notes || [base.notes, ...absorbes.map(e => e.notes)].filter((n, i, a) => n && a.indexOf(n) === i).join(' / '),
      ...(variants.length ? { variants } : {}), ...(d.accepted ? { accepted: d.accepted } : {}),
    });
  }
  for (const a of decisions.ajouts || []) faites.push({ id: `g-chaine-${norm(a.original).replace(/ /g, '-')}`, ...a, locked: true });

  // Doublons restants de même traduction : fusion sans décision à prendre
  const parCle = new Map();
  let doublons = 0;
  for (const e of [...faites, ...reste]) {
    const k = norm(e.original).replace(/^the /, '');
    const autre = parCle.get(k);
    if (autre && norm(autre.translation) === norm(e.translation)) { doublons++; continue; }
    if (autre) { parCle.set(`${k}#${e.id}`, e); continue; }
    parCle.set(k, e);
  }
  const corpus = ` ${norm(corpusEn)} `;
  const ids = new Set();
  let horsTexte = 0;
  const propre = [...parCle.values()].map(e => {
    const present = formesEn(e).some(f => corpus.includes(` ${norm(f)} `) || corpus.includes(` ${norm(f)}s `));
    const unused = !present || (decisions.generiques || []).includes(e.original);
    if (!present) horsTexte++;
    let id = e.id;
    for (let i = 2; ids.has(id); i++) id = `${e.id}-${i}`;
    ids.add(id);
    return { ...e, id, ...(unused ? { unused: true } : {}) };
  });
  return { glossary: propre, bilan: { avant: glossary.length, apres: propre.length, doublons, horsTexte, actifs: propre.filter(e => !e.unused).length, introuvables: absents, erreurs: verifierGlossaire(propre) } };
}

