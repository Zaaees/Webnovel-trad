// Nettoie les données d'un projet, une fois : glossaire (décisions de data/glossaire/<projet>.decisions.json) et
// notes d'équipe dans l'anglais des chapitres PAS ENCORE traduits. Ne touche à aucune traduction.
// Usage : node scripts/chaine/nettoyer.js <projet> [--appliquer]     (sans --appliquer : simple bilan)
import fs from 'node:fs';
import path from 'node:path';
import { nettoyer } from './nettoyer-glossaire.js';
import { nettoyerVo } from './texte.js';

const id = process.argv[2];
const brut = fs.readFileSync('data/projects.json', 'utf8');
const projets = JSON.parse(brut);
const p = projets.find(x => x.id === id);
if (!p) { console.error(`Projet inconnu : ${id}`); process.exit(1); }
const { glossary, bilan } = nettoyer(p.glossary, JSON.parse(fs.readFileSync(`data/glossaire/${id}.decisions.json`, 'utf8')), p.chapters.map(c => c.originalText || '').join('\n'));
console.log(JSON.stringify(bilan, null, 2));
for (const c of p.chapters.filter(x => x.status === 'pending')) {
  const { texte, exclus } = nettoyerVo(c.originalText || '');
  if (!exclus.length) continue;
  exclus.forEach(x => console.log(`ch. ${c.number}, écarté (${x.reason}) : ${x.text}`));
  c.originalText = texte;
  c.excluded = [...(c.excluded || []), ...exclus];
}
if (process.argv.includes('--appliquer')) {
  if (bilan.erreurs.length || bilan.introuvables.length) { console.error("Rien n'est écrit : régler d'abord les erreurs ci-dessus."); process.exit(1); }
  p.glossary = glossary;
  const dossier = path.join('data', 'backups', `avant-nettoyage-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, 'projects.json'), brut);
  const out = `${JSON.stringify(projets, null, 2)}\n`;
  for (const f of ['data/projects.json', 'public/data/projects.json']) { fs.writeFileSync(`${f}.tmp`, out); fs.renameSync(`${f}.tmp`, f); }
  console.log(`Écrit. Copie de secours : ${dossier}`);
}
