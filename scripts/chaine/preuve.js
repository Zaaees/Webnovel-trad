// Preuve de relecture : data/relectures/<projet>/<numéro>.json, écrite à l'enregistrement et revérifiée à la publication.
// Elle protège contre l'oubli et la modification après contrôle, pas contre quelqu'un qui la falsifierait.
import fs from 'node:fs';
import path from 'node:path';
import { empreinte } from './texte.js';
import { PIEGES_MIN } from './relecture.js';
import { paragraphs } from '../../src/translation-check.js';

export const cheminPreuve = (projet, numero, racine = process.cwd()) => path.join(racine, 'data', 'relectures', projet, `${numero}.json`);

/** Chapitre court : on ne peut pas toujours poser quatre erreurs. */
export const piegesRequis = nb => Math.min(PIEGES_MIN, Math.max(1, Math.floor(nb / 15)));

/** @returns {string[]} défauts, vide si la preuve correspond exactement au chapitre */
export function verifierPreuve(chapitre, preuve) {
  if (!preuve) return ['aucune relecture enregistrée (npm run relire)'];
  const vf = paragraphs(chapitre.translatedText), defauts = [];
  if (preuve.source !== empreinte(chapitre.originalText || '')) defauts.push("l'anglais a changé depuis la relecture");
  const change = vf.map((t, i) => [i + 1, empreinte(t) === preuve.paragraphes?.[i]]).filter(([, ok]) => !ok).map(([n]) => n);
  if (change.length || preuve.paragraphes?.length !== vf.length) defauts.push(`texte modifié ou non relu : paragraphe(s) ${change.slice(0, 8).join(', ') || 'retirés'}`);
  const { poses = 0, trouves = 0 } = preuve.pieges || {};
  if (poses < piegesRequis(vf.length) || trouves !== poses) defauts.push(`test du relecteur insuffisant (${trouves} erreur(s) trouvée(s) sur ${poses})`);
  return defauts;
}

export const lirePreuve = (projet, numero, racine) => {
  const f = cheminPreuve(projet, numero, racine);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};
