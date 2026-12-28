// Alertes numéro par numéro, à trancher par le relecteur. Les pertes certaines (paragraphe absent, amputé,
// resté en anglais) sont bloquées avant, par src/translation-check.js.
import { phrases, nombresEn, nombresFr } from './texte.js';
import { termesPresents, termeRespecte } from './glossaire.js';

const dialogue = x => /^["“«]/.test(x.trim());

/** @param {string[]} vo @param {string[]} vf même nombre de paragraphes @returns {{n:number,msg:string}[]} */
export function alertes(vo, vf, glossary = []) {
  const out = [];
  vo.forEach((en, i) => {
    const t = vf[i], alerte = msg => out.push({ n: i + 1, msg });
    const mots = en.split(/\s+/).length, ratio = t.length / en.length;
    if (mots >= 6 && ratio < (mots > 15 ? 0.7 : 0.55)) alerte(`court (${Math.round(ratio * 100)} % de l'anglais)`);
    if (mots >= 6 && ratio > (mots > 15 ? 1.6 : 2.1)) alerte(`long (${Math.round(ratio * 100)} % de l'anglais) : ajout ?`);
    const pe = phrases(en).length, pf = phrases(t).length;
    if (pe > 1 && pf < pe) alerte(`${pe} phrases en anglais, ${pf} en français`);
    const nf = nombresFr(t);
    const manque = nombresEn(en).filter(v => !nf.has(v) && !(v >= 1 && v <= 12 && nf.has(v + 12)));
    if (manque.length) alerte(`nombre absent : ${manque.join(', ')}`);
    if (dialogue(en) !== dialogue(t)) alerte("dialogue devenu récit, ou l'inverse");
    for (const e of termesPresents(glossary, en)) if (!termeRespecte(e, t)) alerte(`« ${e.original} » attendu « ${e.translation} »`);
  });
  return out;
}
