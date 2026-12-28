// Extracteur de chapitres : petite page web servie sur ce PC uniquement (127.0.0.1).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Arret, Navigateur, verifierSite } from './lib/reseau.js';
import { ouvrir, liensConditions } from './lib/page.js';
import { apprendre } from './lib/regle.js';
import { etatIA, telechargerModele } from './lib/ia.js';
import { Roman, extraire } from './lib/extraction.js';
import { Liseuse } from './lib/liseuse.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const DONNEES = process.env.EXTRACTEUR_DONNEES || ICI;
const SORTIES = path.join(DONNEES, 'sorties'), SITES = path.join(DONNEES, 'sites');
const DEPOT = process.env.EXTRACTEUR_DEPOT || path.resolve(ICI, '..', '..');
const PORT = Number(process.env.EXTRACTEUR_PORT || 4848);
const liseuse = new Liseuse(DEPOT);

const fichierSite = hote => path.join(SITES, `${hote.replace(/^www\./, '').replace(/[^\w.-]/g, '_')}.json`);
const lireRegle = hote => { try { return JSON.parse(fs.readFileSync(fichierSite(hote), 'utf8')); } catch { return null; } };
const garderRegle = r => { fs.mkdirSync(SITES, { recursive: true }); fs.writeFileSync(fichierSite(r.hote), JSON.stringify(r, null, 2)); };

// Une seule tâche à la fois ; la page interroge son état chaque seconde.
let tache = { nom: null, encours: false, message: '', erreur: null, resultat: null };
let interrupteur = null;
let etude = null; // règle proposée, en attente de validation par l'utilisateur
function lancer(nom, travail) {
  if (tache.encours) throw new Arret('Une tâche est déjà en cours.', 'occupe');
  interrupteur = new AbortController();
  const signal = interrupteur.signal;
  tache = { nom, encours: true, message: 'Démarrage…', erreur: null, resultat: null, depuis: Date.now() };
  const cette = tache;
  travail({ signal, dire: m => { cette.message = m; } })
    .then(r => { cette.resultat = r ?? true; })
    .catch(e => { cette.erreur = e instanceof Arret ? e.message : `Erreur inattendue : ${e.message}`; if (!(e instanceof Arret)) console.error(e); })
    .finally(() => { cette.encours = false; });
}

const romans = () => (fs.existsSync(SORTIES) ? fs.readdirSync(SORTIES) : []).filter(d => fs.existsSync(path.join(SORTIES, d, 'etat.json'))).map(d => {
  const { etat } = new Roman(path.join(SORTIES, d));
  return { id: d, nom: etat.nom, depart: etat.depart, chapitres: etat.chapitres.length, fini: etat.fini, controles: etat.controles, dernier: etat.chapitres.at(-1)?.titre || null, premierTitre: etat.chapitres[0]?.titre || null };
});
const ouvrirRoman = id => { if (!/^[a-z0-9-]+$/.test(id || '')) throw new Arret('Roman inconnu.'); try { return new Roman(path.join(SORTIES, id)); } catch { throw new Arret('Roman inconnu.'); } };
const maximumDe = v => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : Infinity; };

function lancerExtraction(roman, maximum, modele) {
  lancer('extraction', async ({ signal, dire }) => {
    const nav = new Navigateur({ signal });
    const naviguer = async u => ouvrir(await nav.page(u));
    const regle = lireRegle(new URL(roman.etat.depart).host);
    if (!regle) throw new Arret('La règle de ce site a été effacée : étudie-le de nouveau.', 'regle');
    const avant = roman.etat.chapitres.length;
    const { ajoutes } = await extraire({
      roman, regle, maximum, naviguer, dire,
      reapprendre: async page => { const r = await apprendre({ depart: page, navigateur: naviguer, modele, signal, dire }); garderRegle(r.regle); return r.regle; },
    });
    return { type: 'extraction', roman: path.basename(roman.dossier), ajoutes, repris: avant > 0 };
  });
}

const actions = {
  'POST /api/etudier': ({ depart, modele }) => {
    const u = verifierSite(depart);
    etude = null;
    lancer('etude', async ({ signal, dire }) => {
      const nav = new Navigateur({ signal });
      dire('Ouverture de la page…');
      const cache = new Map();
      const naviguer = async x => { if (!cache.has(x)) cache.set(x, ouvrir(await nav.page(x))); return cache.get(x); };
      const page = await naviguer(u.href);
      const r = await apprendre({ depart: page, navigateur: naviguer, modele: modele || null, signal, dire });
      etude = { depart: page.url, regle: r.regle };
      return { type: 'etude', depart: page.url, hote: r.regle.hote, apercus: r.apercus, suivant: !!r.regle.suivant, conditions: liensConditions(page) };
    });
  },
  'POST /api/extraire': ({ nom, sommaire, langue, maximum, autorisation, modele }) => {
    if (!etude) throw new Arret('Étudie d\'abord le site.');
    if (!nom?.trim()) throw new Arret('Donne un nom au roman.');
    if (!['libre', 'accord', 'auteur'].includes(autorisation)) throw new Arret('Indique pourquoi tu as le droit d\'extraire ce texte.');
    if (sommaire) {
      const s = new URL(verifierSite(sommaire)), d = new URL(etude.depart);
      if (s.host.replace(/^www\./, '') !== d.host.replace(/^www\./, '')) throw new Arret('Le sommaire doit être celui du même site que les chapitres.');
    }
    if (tache.encours) throw new Arret('Une tâche est déjà en cours.');
    const roman = Roman.creer(SORTIES, { nom: nom.trim(), depart: etude.depart, sommaire, langue: ['EN', 'KR', 'CN'].includes(langue) ? langue : 'EN', autorisation: { motif: autorisation, date: new Date().toISOString() } });
    garderRegle(etude.regle);
    etude = null;
    lancerExtraction(roman, maximumDe(maximum), modele || null);
  },
  'POST /api/reprendre': ({ roman, maximum, modele }) => lancerExtraction(ouvrirRoman(roman), maximumDe(maximum), modele || null),
  'POST /api/arreter': () => { interrupteur?.abort(); },
  'POST /api/modele': ({ nom }) => {
    if (!/^[\w.:/-]+$/.test(nom || '')) throw new Arret('Nom de modèle invalide.');
    lancer('modele', ({ signal, dire }) => telechargerModele(nom, { signal, surProgres: p => dire(`Téléchargement de ${nom} : ${p}`) }).then(() => ({ type: 'modele' })));
  },
  'POST /api/ajouter': ({ roman, projetId, nouveauNom, apres, accepte }) => {
    const r = ouvrirRoman(roman);
    if (r.etat.controles.some(c => c.niveau === 'bloquant') && !accepte) throw new Arret('Des contrôles ont échoué. Coche « J\'ai vérifié » pour ajouter quand même.');
    const position = apres === '' || apres == null ? null : Number(String(apres).replace(',', '.'));
    if (Number.isNaN(position)) throw new Arret('Le numéro du chapitre après lequel ranger n\'est pas valide.');
    lancer('ajout', async ({ dire }) => {
      dire('Ajout à la liseuse…');
      const ajout = liseuse.ajouter(r, { projetId: projetId || null, nouveauNom, apres: position });
      dire('Contrôle de la liseuse…');
      return { type: 'ajout', ...ajout, controle: await liseuse.controler() };
    });
  },
  'POST /api/rattacher': d => lancer('rattachement', async () => {
    liseuse.rattacher({ ...d, de: Number(d.de), a: Number(d.a), officielDe: parseInt(d.officielDe, 10), officielA: parseInt(d.officielA, 10) });
    return { type: 'rattachement', controle: await liseuse.controler() };
  }),
  'POST /api/annuler': () => lancer('annulation', async () => { liseuse.annuler(); return { type: 'annulation', controle: await liseuse.controler() }; }),
};

const lireCorps = req => new Promise((ok, non) => {
  let t = '';
  req.on('data', d => { t += d; if (t.length > 1e6) { non(new Arret('Requête trop longue.')); req.destroy(); } });
  req.on('end', () => { try { ok(JSON.parse(t || '{}')); } catch { non(new Arret('Requête illisible.')); } });
});

const HOTES = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const serveur = http.createServer(async (req, res) => {
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    // Un site ouvert dans le navigateur ne doit pas pouvoir piloter l'outil à distance.
    if (!HOTES.has(req.headers.host)) return json(403, { erreur: 'Adresse refusée.' });
    if (req.method === 'POST' && (!(req.headers['content-type'] || '').startsWith('application/json') || (req.headers.origin && !HOTES.has(new URL(req.headers.origin).host)))) return json(403, { erreur: 'Origine refusée.' });
    const { pathname, searchParams } = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:" });
      return res.end(fs.readFileSync(path.join(ICI, 'interface.html')));
    }
    if (req.method === 'GET' && pathname === '/api/tache') return json(200, tache);
    if (req.method === 'GET' && pathname === '/api/etat') return json(200, { ia: await etatIA(), romans: romans(), projets: liseuse.projets(), annulable: liseuse.annulable(), dossier: SORTIES });
    if (req.method === 'GET' && pathname === '/api/roman') {
      const r = ouvrirRoman(searchParams.get('id'));
      return json(200, { ...r.etat, chapitres: r.etat.chapitres.map(c => { const t = r.texte(c); return { titre: c.titre, numero: c.numero, url: c.url, caracteres: c.caracteres, retire: c.retire, debut: t.slice(0, 220), fin: t.slice(-220) }; }) });
    }
    const action = actions[`${req.method} ${pathname}`];
    if (!action) return json(404, { erreur: 'Introuvable.' });
    action(await lireCorps(req));
    json(200, { ok: true });
  } catch (e) {
    if (!(e instanceof Arret)) console.error(e);
    if (!res.headersSent) json(e instanceof Arret ? 400 : 500, { erreur: e.message });
  }
});

const adresse = `http://127.0.0.1:${PORT}`;
const montrer = () => { if (process.platform === 'win32' && !process.env.EXTRACTEUR_SANS_NAVIGATEUR) spawn('cmd', ['/c', 'start', '', adresse], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); };
serveur.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`L'extracteur est déjà ouvert : ${adresse}`); montrer(); setTimeout(() => process.exit(0), 1500); } else throw e;
});
serveur.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Extracteur de chapitres : ${adresse}\n\n  Garde cette fenêtre ouverte pendant l'utilisation. Ferme-la pour tout arrêter.\n`);
  montrer();
});
