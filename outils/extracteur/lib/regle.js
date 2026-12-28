// Apprentissage d'un site : l'IA désigne des éléments par leur numéro, le code en tire des
// sélecteurs CSS et les vérifie sur trois chapitres avant de les enregistrer.
import { Arret } from './reseau.js';
import { demander } from './ia.js';
import {
  appliquer, blocGenerique, blocsDeTexte, cleUrl, compact, inventaireIntrus, inventaireLiens, inventaireTexte, inventaireTitres,
  lienSuivant, normaliser, normaliserLien, numeroDeUrl, numeroDuTitre, selecteursDe, texteDe, MOT_SUIVANT,
} from './page.js';

const entier = max => ({ type: 'integer', minimum: 0, maximum: max });
export const PAYANT = /\b(unlock|locked chapter|premium chapter|buy (this )?chapter|coins?|log ?in to (read|continue)|subscribe to (read|continue)|members only|patreon[- ]only)\b|chapitre (payant|verrouillé)|connecte[- ]toi pour lire/i;

// Première règle de sélecteur qui désigne exactement un élément sur chaque page témoin.
function selecteurCommun(page, el, autres) {
  const options = selecteursDe(page.$, el);
  return options.find(s => autres.every(p => { try { return p.$(s).length === 1; } catch { return false; } })) || null;
}

// L'IA choisit souvent un bloc trop large (menu et titre compris). On descend au plus petit bloc qui garde
// tous les vrais paragraphes, sur chaque page témoin ; les lignes courtes laissées dehors sont montrées dans l'aperçu.
const lignes = (p, s) => texteDe(p.$(s)[0]).split(/\n+/).filter(Boolean);
export function lignesDehors(page, large, serre) {
  const dedans = new Set(lignes(page, serre));
  return lignes(page, large).filter(l => !dedans.has(l));
}
function resserrer(temoins, large) {
  const [page, ...autres] = temoins;
  const parent = page.$(large)[0];
  const candidats = blocsDeTexte(page).filter(b => b.el !== parent && page.$(b.el).closest(parent).length).sort((a, b) => a.texte.length - b.texte.length);
  for (const b of candidats) {
    const s = selecteurCommun(page, b.el, autres);
    if (s && !/nth-of-type/.test(s) && temoins.every(p => lignesDehors(p, large, s).every(l => l.length < 60))) return s;
  }
  return large;
}

export function reglesDeLien(page, lien) {
  const regles = selecteursDe(page.$, lien.el).map(selecteur => ({ selecteur }));
  const texte = normaliserLien(page.$(lien.el).text());
  // Précédent et Suivant ont souvent la même classe : le texte du lien les départage.
  if (texte && texte.length <= 30 && !/\d/.test(texte)) {
    const c = (lien.el.attribs.class || '').split(/\s+/).filter(x => /^[a-z][\w-]*$/i.test(x) && !/\d{3,}/.test(x))[0];
    if (c) regles.push({ selecteur: `a.${c}`, texte });
    regles.splice(MOT_SUIVANT.test(texte) ? 0 : regles.length, 0, { selecteur: 'a', texte });
  }
  // Les chemins par position passent en dernier.
  const position = r => (/nth-of-type/.test(r.selecteur) ? 1 : 0);
  return regles.filter(r => lienSuivant(page, r) === lien.url).sort((a, b) => position(a) - position(b));
}

const numero = p => numeroDuTitre(compact(p.$('h1').first().text())) ?? numeroDuTitre(compact(p.$('title').text())) ?? numeroDeUrl(p.url);

function examiner(pages, regle) {
  const problemes = [], textes = [];
  for (const p of pages) {
    const r = appliquer(p, regle);
    const reference = blocGenerique(p);
    if (r.trouve !== 1) problemes.push(`bloc de texte trouvé ${r.trouve} fois sur ${p.url}`);
    else if (r.texte.length < 400) problemes.push(`seulement ${r.texte.length} caractères sur ${p.url}`);
    else if (reference && r.texte.length + r.retire.join('').length < reference.texte.length * 0.8 && !reference.el.attribs?.class?.match(/comment/i)) problemes.push(`le bloc choisi ne contient que ${r.texte.length} caractères, un autre en contient ${reference.texte.length}`);
    textes.push(normaliser(r.texte));
  }
  if (new Set(textes).size !== textes.length) problemes.push('deux chapitres différents donnent le même texte');
  return problemes;
}

export async function apprendre({ depart, navigateur, modele, signal, dire, interroger = demander }) {
  const premiere = depart;
  const demanderIA = async (question, schema) => {
    for (let essai = 1; ; essai++) {
      try { return await interroger({ modele, question, schema, signal }); } catch (e) { if (e.code !== 'reponse' || essai === 2) throw e; }
    }
  };

  const blocs = inventaireTexte(premiere);
  if (!blocs.length) {
    throw new Arret(premiere.scripts > 0
      ? 'Aucun texte de chapitre dans cette page. Le site l\'affiche sans doute avec du JavaScript ou le réserve à ses membres, ce que l\'outil ne gère pas.'
      : 'Aucun texte de chapitre dans cette page. Vérifie que l\'adresse est celle d\'un chapitre et non du sommaire.', 'vide');
  }

  // 1. Lien « chapitre suivant », vérifié en l'ouvrant : il donne aussi les pages témoins.
  const liens = inventaireLiens(premiere);
  let suivantRegles = [], deuxieme = null;
  const refuses = [];
  for (let essai = 1; essai <= 3 && liens.length && !deuxieme; essai++) {
    let choix;
    if (modele) {
      dire('L\'IA cherche le lien vers le chapitre suivant…');
      choix = (await demanderIA(`Page actuelle : ${premiere.url}\nTitre : ${compact(premiere.$('title').text()).slice(0, 150)}\n\nLiens de la page :\n${liens.map(l => l.ligne).join('\n')}\n\nQuel numéro mène au chapitre SUIVANT du même roman ? Ni le précédent, ni le sommaire, ni un autre roman. Réponds 0 si aucun.${refuses.length ? `\nDéjà essayés et faux : ${refuses.join(', ')}.` : ''}`,
        { type: 'object', properties: { suivant: entier(liens.length) }, required: ['suivant'] })).suivant;
    } else choix = liens.findIndex((l, i) => l.note >= 4 && !refuses.includes(i + 1)) + 1;
    const lien = liens[choix - 1];
    if (!lien || refuses.includes(choix)) break;
    dire('Vérification du lien suivant…');
    const page = await navigateur(lien.url);
    const [a, b] = [numero(premiere), numero(page)];
    if (blocsDeTexte(page).length && !(a != null && b != null && b <= a)) { deuxieme = page; suivantRegles = reglesDeLien(premiere, lien); } else refuses.push(choix);
  }
  const temoins = [premiere];
  let suivant = null;
  if (deuxieme) {
    temoins.push(deuxieme);
    const vues = new Set(temoins.map(p => cleUrl(p.url)));
    for (const r of suivantRegles) {
      const url = lienSuivant(deuxieme, r);
      if (!url || vues.has(cleUrl(url))) continue;
      const troisieme = await navigateur(url);
      const [b, c] = [numero(deuxieme), numero(troisieme)];
      if (blocsDeTexte(troisieme).length && !(b != null && c != null && c <= b)) { suivant = r; temoins.push(troisieme); break; }
    }
    // Deuxième chapitre sans suite : la règle n'a pu être vérifiée que sur le premier.
    suivant ??= suivantRegles[0] || null;
  }

  // 2. Bloc du texte.
  let contenu = null, detail = '';
  let problemes = [];
  for (let essai = 1; essai <= 3 && !contenu; essai++) {
    let choix;
    if (modele) {
      dire('L\'IA repère le texte du chapitre…');
      choix = (await demanderIA(`Blocs de texte de la page ${premiere.url} :\n${blocs.map(b => b.ligne).join('\n')}\n\nQuel numéro contient TOUT le récit du chapitre, du premier au dernier paragraphe, avec le moins possible de menus et sans les commentaires des lecteurs ? Réponds 0 si aucun.${detail}`,
        { type: 'object', properties: { texte: entier(blocs.length) }, required: ['texte'] })).texte;
    } else { const g = blocGenerique(premiere); choix = blocs.findIndex(b => b.el === g?.el) + 1; }
    const bloc = blocs[choix - 1];
    if (!bloc) { problemes = ['aucun bloc désigné']; break; }
    const s = selecteurCommun(premiere, bloc.el, temoins.slice(1));
    problemes = s ? examiner(temoins, { contenu: s }) : ['ce bloc ne se retrouve pas sur les chapitres suivants'];
    if (!problemes.length) contenu = s;
    else detail += `\nLa réponse ${choix} est fausse : ${problemes[0]}.`;
    if (!modele) break;
  }
  if (!contenu) throw new Arret(`Règle introuvable pour ce site : ${problemes.join(' ; ')}. Rien n'a été extrait.`, 'regle');

  const large = contenu;
  contenu = resserrer(temoins, large);

  // 3. Titre.
  const titres = inventaireTitres(premiere);
  let titre = null;
  if (titres.length) {
    let choix;
    if (modele) {
      dire('L\'IA repère le titre…');
      choix = (await demanderIA(`Titres possibles sur la page ${premiere.url} :\n${titres.map(t => t.ligne).join('\n')}\n\nQuel numéro est le titre du CHAPITRE (de préférence avec son numéro), et non celui du roman ou du site ? Réponds 0 si aucun.`,
        { type: 'object', properties: { titre: entier(titres.length) }, required: ['titre'] })).titre;
    } else choix = titres.findIndex(t => numeroDuTitre(t.texte) != null) + 1;
    if (titres[choix - 1]) titre = selecteurCommun(premiere, titres[choix - 1].el, temoins.slice(1));
    // Le même « titre » partout est celui du roman, pas du chapitre.
    if (titre && temoins.length > 1 && new Set(temoins.map(p => compact(p.$(titre).text()))).size === 1) titre = null;
  }

  // 4. Ce qui, dans le bloc, n'est pas du récit. Tout ce qui est retiré reste consultable.
  const intrus = inventaireIntrus(premiere, contenu, temoins.slice(1));
  const retirer = [], phrases = [];
  if (intrus.length) {
    let choix;
    if (modele) {
      dire('L\'IA trie les publicités et les menus…');
      choix = (await demanderIA(`Ces morceaux se trouvent au milieu du texte d'un chapitre :\n${intrus.map(i => i.ligne).join('\n')}\n\nDonne les numéros de ceux qui ne font PAS partie du récit : publicité, menu, partage, annonce du site ou du traducteur. Dans le doute, garde le morceau (ne donne pas son numéro).`,
        { type: 'object', properties: { retirer: { type: 'array', items: entier(intrus.length), maxItems: intrus.length } }, required: ['retirer'] })).retirer;
    } else choix = intrus.flatMap((x, i) => x.repete ? [i + 1] : []);
    for (const i of new Set(choix)) {
      const x = intrus[i - 1];
      if (!x) continue;
      if (x.repete) { phrases.push(normaliser(x.texte)); continue; }
      const c = (x.el.attribs.class || '').split(/\s+/).find(k => /^[a-z][\w-]*$/i.test(k) && !/\d{3,}/.test(k));
      const s = c ? `${x.el.name}.${c}` : x.el.attribs.id && /^[a-z][\w-]*$/i.test(x.el.attribs.id) ? `#${x.el.attribs.id}` : null;
      if (s) retirer.push(s);
    }
  }
  let regle = { contenu, titre, suivant, retirer: [...new Set(retirer)], phrases };
  // Un nettoyage qui mange plus de 10 % du texte est une erreur : on garde tout.
  if (temoins.some(p => appliquer(p, regle).texte.length < appliquer(p, { ...regle, retirer: [], phrases: [] }).texte.length * 0.9)) regle = { ...regle, retirer: [], phrases: [] };
  return {
    regle: { ...regle, version: 1, hote: new URL(premiere.url).host, apprise: new Date().toISOString(), modele: modele || 'sans IA' },
    apercus: temoins.map(p => { const r = appliquer(p, regle); return { url: p.url, titre: r.titre, caracteres: r.texte.length, debut: r.texte.slice(0, 500), fin: r.texte.slice(-350), retire: r.retire, dehors: contenu === large ? [] : lignesDehors(p, large, contenu) }; }),
  };
}

// Vérifie qu'une règle fonctionne encore sur une page. Rend null, ou la raison de l'échec.
export function regleCassee(page, regle) {
  const r = appliquer(page, regle);
  if (r.trouve !== 1) return 'le bloc de texte est introuvable';
  if (r.texte.length < 200) return `il ne reste que ${r.texte.length} caractères de texte`;
  const g = blocGenerique(page);
  if (g && r.texte.length + r.retire.join('').length < g.texte.length * 0.6) return `la règle ne prend que ${r.texte.length} caractères alors qu'un bloc de ${g.texte.length} existe`;
  return null;
}
