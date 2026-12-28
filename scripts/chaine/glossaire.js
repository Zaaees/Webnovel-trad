// Glossaire : une fiche par terme, avec ses variantes anglaises et ses formes françaises admises.
// Fiche : { id, original, translation, notes, variants?: string[], accepted?: string[], locked?: true, unused?: true }
import { norm } from './texte.js';

const cle = s => norm(s).replace(/^(the|a|an) /, '');
export const formesEn = e => [e.original, ...(e.variants || [])];
/** « Lance de l'Est (Dongchang) » admet « Lance de l'Est ». */
export const formesFr = e => [e.translation, ...(e.accepted || [])].flatMap(t => [t, t.replace(/\s*\(.*?\)/g, '')]).filter(Boolean);

/** Doublons et contradictions : deux fiches ne peuvent pas revendiquer la même forme anglaise. */
export function verifierGlossaire(glossary) {
  const vus = new Map(), erreurs = [];
  for (const e of glossary) {
    if (!e.original?.trim() || !e.translation?.trim()) { erreurs.push(`fiche ${e.id} : terme ou traduction vide`); continue; }
    for (const k of new Set(formesEn(e).map(cle))) {
      const autre = vus.get(k);
      if (autre && autre !== e) erreurs.push(`« ${k} » a deux fiches : « ${autre.translation} » et « ${e.translation} »`);
      vus.set(k, e);
    }
  }
  return erreurs;
}

/** Cherche les termes en gardant les plus longs : « Sky Demon Order » ne déclenche pas « Sky Demon ». */
export function termesPresents(glossary, texte) {
  let reste = ` ${norm(texte)} `;
  const formes = glossary.filter(e => !e.unused).flatMap(e => formesEn(e).map(f => ({ e, k: norm(f) })))
    .filter(x => x.k.length > 2).sort((a, b) => b.k.length - a.k.length);
  const trouves = new Set();
  for (const { e, k } of formes) {
    for (const forme of [k, `${k}s`]) {
      if (!reste.includes(` ${forme} `)) continue;
      trouves.add(e);
      reste = reste.split(` ${forme} `).join(' | ');
    }
  }
  return [...trouves];
}

const racines = s => norm(s).split(' ').filter(m => m.length > 2).map(m => m.length > 5 ? m.slice(0, -2) : m.replace(/s$/, ''));
/** Le français emploie-t-il une forme admise ? Tolère pluriels et accords. */
export function termeRespecte(e, fr) {
  const t = ` ${norm(fr)} `;
  return formesFr(e).some(f => t.includes(` ${norm(f)} `) || (racines(f).length > 0 && racines(f).every(r => t.includes(` ${r}`))));
}

/** Ajoute un terme proposé par le traducteur, ou explique le refus. */
export function proposerTerme(glossary, { original, translation, notes = '' }) {
  const fiche = { id: `g-auto-${cle(original).replace(/ /g, '-')}`, original, translation, notes };
  const erreurs = verifierGlossaire([...glossary, fiche]).filter(x => !verifierGlossaire(glossary).includes(x));
  if (erreurs.length) throw new Error(`Terme refusé : ${erreurs.join(' ; ')}`);
  return [...glossary, fiche];
}
