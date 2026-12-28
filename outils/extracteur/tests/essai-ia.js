// Essai avec la vraie IA locale : node tests/essai-ia.js [modèle]   (Ollama doit être lancé)
process.env.EXTRACTEUR_PAUSE_MS = '0';
const { Navigateur } = await import('../lib/reseau.js');
const { ouvrir, appliquer } = await import('../lib/page.js');
const { apprendre } = await import('../lib/regle.js');
const { demander } = await import('../lib/ia.js');
const { siteEssai, recit, gabarits } = await import('./site-essai.js');
const modele = process.argv[2] || 'qwen3.5:9b';
for (const gabarit of Object.keys(gabarits)) {
  const site = await siteEssai({ gabarit });
  const nav = new Navigateur(), naviguer = async u => ouvrir(await nav.page(u));
  const debut = Date.now();
  const reponses = [];
  try {
    const { regle } = await apprendre({
      depart: await naviguer(`${site.base}/roman/chapitre-2`), navigateur: naviguer, modele, dire() {},
      interroger: async o => { const r = await demander(o); reponses.push(JSON.stringify(r)); return r; },
    });
    const { texte, titre } = appliquer(await naviguer(`${site.base}/roman/chapitre-6`), regle);
    const perdus = recit(6).filter(p => !texte.includes(p)).length, parasites = /Lecteur|bougies|derniers chapitres|Also read/.test(texte);
    console.log(`${perdus || parasites ? 'ÉCHEC' : 'RÉUSSI'} ${gabarit} avec ${modele} en ${Math.round((Date.now() - debut) / 1000)} s ; perdus ${perdus}, parasites ${parasites}, titre « ${titre} »\n  réponses ${reponses.join(' ')}\n  règle ${JSON.stringify(regle)}`);
  } catch (e) { console.log(`ÉCHEC ${gabarit} avec ${modele} : ${e.message}\n  réponses ${reponses.join(' ')}`); process.exitCode = 1; }
  site.fermer();
}
