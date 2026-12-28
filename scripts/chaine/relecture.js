// Relecture par un second agent, avec erreurs volontaires.
// Un verdict ne vaut que pour l'empreinte du texte relu : toute correction, et tout paragraphe piégé,
// repasse donc en relecture dans son vrai état.
import { empreinte, phrases } from './texte.js';

export const PIEGES_MIN = 4;
const melange = (a, rnd) => a.map(x => [rnd(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);

const FABRIQUES = {
  'phrase retirée': t => {
    const p = phrases(t);
    if (p.length < 2 || !/^\p{Lu}/u.test(t)) return null;
    const morceaux = t.match(/[^.!?…]+[.!?…]+\s*/g) || [];
    return morceaux.length >= 2 && morceaux.join('') === t && morceaux.at(-1).trim().length > 20 ? morceaux.slice(0, -1).join('').trim() : null;
  },
  'négation inversée': t => {
    const r = t.replace(/\b(n['’]|ne )([\p{L}'’]+(?: [\p{L}]+)?) (pas|jamais|plus) /u, (_, ne, v) => `${v} `);
    return r !== t && t.length > 25 ? r : null;
  },
  'nom changé': (t, noms) => {
    const a = noms.find(x => t.includes(x));
    const b = a && noms.find(x => x !== a && !t.includes(x));
    return b && t.length > 25 ? t.replace(a, b) : null;
  },
  'nombre changé': t => {
    const r = t.replace(/\b(deux|trois|quatre|cinq|six|sept|huit|dix|vingt|trente|cent|mille)\b/, m => ({ deux: 'cinq', trois: 'sept', quatre: 'huit', cinq: 'deux', six: 'neuf', sept: 'trois', huit: 'quatre', dix: 'vingt', vingt: 'quarante', trente: 'soixante', cent: 'dix', mille: 'cent' }[m]));
    return r !== t ? r : null;
  },
};

/** Copie piégée : { textes, cle: [{n,type}] }. La clé ne doit jamais être montrée au relecteur. */
export function pieger(numeros, fr, noms, rnd = Math.random, nombre = 6) {
  const textes = Object.fromEntries(numeros.map(n => [n, fr[n]])), cle = [];
  for (let tour = 0; cle.length < nombre && tour < 3; tour++) {
    for (const [type, fabrique] of melange(Object.entries(FABRIQUES), rnd)) {
      if (cle.length >= nombre) break;
      const n = melange(numeros, rnd).find(k => !cle.some(c => c.n === k) && fabrique(fr[k], melange(noms, rnd)));
      if (n === undefined) continue;
      textes[n] = fabrique(fr[n], melange(noms, rnd)) ?? fr[n];
      if (textes[n] !== fr[n]) cle.push({ n, type });
    }
  }
  return { textes, cle };
}

/**
 * Dépouille la réponse. Refusée si un numéro n'a pas d'avis ou si une erreur volontaire est passée.
 * @param {number[]} numeros @param {Record<string,string>} textes textes montrés
 */
export function depouiller(numeros, textes, cle, verdicts) {
  const parN = new Map(verdicts.map(v => [Number(v.n), v]));
  const valide = v => v && (v.v === 'ok' || (v.v === 'pb' && v.note?.trim()));
  const sansAvis = numeros.filter(n => !valide(parN.get(n)));
  const rates = cle.filter(c => parN.get(c.n)?.v !== 'pb');
  const pieges = new Set(cle.map(c => c.n));
  const acceptee = !sansAvis.length && !rates.length;
  return {
    acceptee, sansAvis, rates,
    ok: acceptee ? Object.fromEntries(numeros.filter(n => parN.get(n).v === 'ok').map(n => [n, empreinte(textes[n])])) : {},
    problemes: numeros.filter(n => !pieges.has(n) && parN.get(n)?.v === 'pb').map(n => parN.get(n)),
  };
}

/** Numéros dont le texte actuel n'a pas encore été approuvé tel quel. */
export const aRelire = (segments, fr, approuves) => segments.map(s => s.n).filter(n => approuves[n] !== empreinte(fr[n]));
