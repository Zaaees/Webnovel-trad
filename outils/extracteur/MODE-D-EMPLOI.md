# Extracteur de chapitres

Cet outil tourne sur ton PC, sans Claude et sans abonnement. Une IA locale apprend une fois comment un site range ses chapitres, puis un programme simple les copie et vérifie qu'il n'en manque aucun.

## Installation (une seule fois)

1. Récupère la dernière version du dépôt sur ton PC (`git pull` dans le dossier `Traduction Webnovel`).
2. Installe [Node.js](https://nodejs.org) en version LTS, s'il n'y est pas déjà.
3. Installe [Ollama](https://ollama.com/download/windows), le programme gratuit qui fait tourner l'IA.
4. Double-clique sur `outils\extracteur\Lancer-extracteur.bat`. Une page s'ouvre dans ton navigateur.
5. Dans « L'IA locale », clique sur « Télécharger ». L'outil lit la mémoire de ton PC et propose le modèle qui convient : 6,6 Go ou 3,4 Go à télécharger.

L'IA ne sert qu'une fois par site. Sans carte graphique puissante, elle marche aussi, en prenant quelques minutes.

## Extraire un roman

1. Colle l'adresse du **premier chapitre**, puis clique sur « Étudier le site ».
2. Compare le début et la fin des chapitres affichés avec la page d'origine. L'outil montre aussi ce qu'il a retiré ou laissé de côté.
3. Donne un nom au roman et l'adresse du **sommaire** du site. Avec elle, l'outil retrouve les chapitres que le bouton « suivant » saute.
4. Lis les conditions du site, indique pourquoi tu as le droit de copier le texte, puis clique sur « Extraire les chapitres ».

L'outil attend au moins 2 secondes entre deux pages : compte environ 4 minutes pour 100 chapitres. Tu peux arrêter et reprendre quand tu veux. Les textes sont dans `outils\extracteur\sorties`.

## Lire les contrôles

Chaque barre du graphique est un chapitre. Un message **rouge** veut dire qu'il manque sans doute quelque chose :

- un numéro sauté, en double ou dans le désordre ;
- un chapitre du sommaire qui n'a pas été extrait ;
- deux chapitres au même texte, ou un chapitre bien trop court ;
- des chapitres qui deviennent soudain bien plus longs ou plus courts. C'est ce qui trahissait le trou entre le 178 et le 179 de Descent of the Demon God.

Un message **jaune** est à relire, mais ne bloque pas. Aucun contrôle n'est infaillible : si le site a lui-même un trou bien caché, seul le sommaire de l'éditeur officiel le montre.

## Ajouter à la liseuse

1. Ouvre le roman dans « Romans extraits », choisis où l'ajouter, puis clique sur « Ajouter à la liseuse ».
2. Pour combler un trou, indique après quel chapitre ranger les nouveaux. Ils prennent des numéros comme 178.001, et rien n'est renuméroté.
3. L'outil lance le contrôle de la liseuse. Pour un roman qui a un sommaire officiel, il te demande à quels numéros officiels correspondent les chapitres et comment tu l'as vérifié.
4. « Annuler cet ajout » remet la liseuse comme avant, tant que rien d'autre n'a changé.

Les chapitres arrivent en attente de traduction. La traduction et la mise en ligne se font ensuite comme d'habitude.

## Ce que l'outil ne fait pas

- Il ne contourne ni les chapitres payants, ni les connexions, ni les protections anti-robot. Il s'arrête et te le dit.
- Il respecte le fichier `robots.txt` des sites.
- Il refuse Webnovel, dont les conditions interdisent de reproduire les chapitres.
- Il ne lit pas les sites qui affichent leur texte uniquement avec du JavaScript, ni les chapitres en images.

## En cas de problème

- **« Ollama n'est pas lancé »** : ouvre Ollama depuis le menu Démarrer, puis clique sur « Vérifier de nouveau ».
- **L'IA a échoué** : ferme quelques programmes, choisis un modèle plus petit, ou « Sans IA ».
- **Le site a changé** : l'outil refait sa règle tout seul, une fois. Si cela ne suffit pas, il s'arrête sans rien inventer.
- **Repartir de zéro** : supprime le dossier du roman dans `sorties`, ou le fichier du site dans `sites`.

Pour vérifier l'outil lui-même : `npm test` dans `outils\extracteur`, et `node tests/essai-ia.js` pour essayer ton modèle.
