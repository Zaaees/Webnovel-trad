// Contrôles faits après chaque extraction. « bloquant » empêche l'ajout à la liseuse.
import { normaliser } from './page.js';
const mediane = t => { const s = [...t].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const nom = c => c.numero != null ? `chapitre ${c.numero}` : `« ${c.titre || c.url} »`;

export function controler(chapitres, { sommaire = null, demande = null, fini = false } = {}) {
  const a = [];
  const dire = (niveau, message) => a.push({ niveau, message });
  if (!chapitres.length) return [{ niveau: 'bloquant', message: 'Aucun chapitre extrait.' }];

  // Trous, retours en arrière et doublons de numéros.
  let precedent = null, sans = 0;
  for (const c of chapitres) {
    if (c.numero == null) { sans++; continue; }
    if (precedent) {
      const ecart = c.numero - precedent.numero;
      if (ecart === 0) dire('bloquant', `Le numéro ${c.numero} apparaît deux fois.`);
      else if (ecart < 0) dire('bloquant', `Le ${nom(c)} vient après le ${precedent.numero} : ordre faux ou numérotation qui recommence.`);
      else if (Math.ceil(c.numero) - Math.floor(precedent.numero) > 1) {
        const de = Math.floor(precedent.numero) + 1, a2 = Math.ceil(c.numero) - 1;
        dire('bloquant', de === a2 ? `Il manque le chapitre ${de}.` : `Il manque les chapitres ${de} à ${a2}.`);
      }
    }
    precedent = c;
  }
  if (sans) dire('attention', `${sans} chapitre(s) sans numéro dans le titre : les trous ne peuvent pas y être repérés par la numérotation.`);
  const premier = chapitres.find(c => c.numero != null);
  if (premier && premier.numero > 1) dire('attention', `L'extraction commence au chapitre ${premier.numero}.`);

  // Même texte deux fois.
  const vus = new Map();
  for (const c of chapitres) {
    const cle = normaliser(c.texte).slice(0, 2000);
    if (cle && vus.has(cle)) dire('bloquant', `Le ${nom(c)} a le même texte que le ${nom(vus.get(cle))}.`);
    else vus.set(cle, c);
  }

  // Longueurs : chapitre tronqué, ou deux découpages différents collés bout à bout.
  const longueurs = chapitres.map(c => c.texte.length);
  const m = mediane(longueurs);
  chapitres.forEach((c, i) => {
    if (chapitres.length >= 5 && longueurs[i] < m * 0.4) dire('bloquant', `Le ${nom(c)} est anormalement court (${longueurs[i]} caractères, d'habitude ${m}) : texte coupé ou chapitre réservé ?`);
    if (c.texte && !/[.!?…。！？"”'’»)\]*~—–-]\s*$/.test(c.texte)) dire('attention', `Le ${nom(c)} ne finit pas par une fin de phrase : « …${c.texte.slice(-60)} »`);
    if (c.images > 0 && longueurs[i] < m * 0.7) dire('attention', `Le ${nom(c)} contient ${c.images} image(s) et peu de texte : une partie est peut-être en image.`);
    const perdu = (c.retire || []).join('').length;
    if (perdu > longueurs[i] * 0.1) dire('attention', `Dans le ${nom(c)}, ${perdu} caractères ont été retirés comme publicité : à relire.`);
  });
  let pire = null;
  for (let i = 8; i + 8 <= chapitres.length; i++) {
    const r = mediane(longueurs.slice(i, i + 8)) / (mediane(longueurs.slice(i - 8, i)) || 1);
    const force = Math.max(r, 1 / r);
    if (force >= 1.6 && (!pire || force > pire.force)) pire = { i, r, force };
  }
  if (pire) dire('bloquant', `La longueur des chapitres change d'un coup au ${nom(chapitres[pire.i])} (×${pire.r.toFixed(2)}). C'est le signe de deux traductions collées, qui peuvent cacher un trou malgré des numéros qui se suivent.`);

  // Sommaire du site : tout ce qu'il liste entre le premier et le dernier chapitre doit être là.
  if (sommaire) {
    for (const x of sommaire.manquants) dire('bloquant', `Présent au sommaire du site mais pas extrait : « ${x.texte || x.url} »`);
    if (!sommaire.reconnus) dire('bloquant', 'Le sommaire donné ne contient aucun des chapitres extraits : vérifie son adresse.');
    if (fini && sommaire.apres) dire('bloquant', `Le sommaire liste encore ${sommaire.apres} chapitre(s) après le dernier extrait.`);
  } else dire('attention', 'Aucun sommaire donné : seule la numérotation a servi à chercher les trous.');
  if (demande && chapitres.length < demande) dire('attention', `${chapitres.length} chapitre(s) extrait(s) sur ${demande} demandé(s).`);
  return a;
}
