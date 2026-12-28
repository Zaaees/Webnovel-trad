# Instructions pour l'Agent de Codage Antigravity (Traducteur de Webnovels)

Vous êtes l'agent d'IA d'Antigravity IDE. Ce projet est un traducteur haut de gamme de Webnovels (chinois / anglais / coréen vers français) basé sur un pipeline de traduction en 3 étapes (Draft, Alignement/Validation anti-hallucination, Polissage Littéraire final) qui applique rigoureusement un glossaire spécifique de Lore.

L'utilisateur peut interagir avec vous de deux manières dans ce chat : la traduction et la gestion du glossaire.## COMMANDE 1 : Traduction de chapitre
### Syntaxe : 
- `/translate <id-chapitre>` (ex: `/translate lotm-ch1`)
- `/translate <id1>,<id2>` (ex: `/translate lotm-ch1,lotm-ch2`)
- `/translate <count> <project-id-or-name>` (ex: `/translate 10 descent-of-the-demon-god`)
- `/translate all` (ou `/translate all <project-id>`)

Vous devez suivre scrupuleusement la procédure ci-dessous :

### 1. Outil obligatoire : un chapitre à la fois
**N'ouvrez pas et ne réécrivez jamais `data/projects.json` à la main pour traduire** : c'est ainsi que des traductions terminées ont été effacées. Tout passe par `npm run chapitre` :
1. `npm run chapitre -- prochains <projet> [nombre]` liste les prochains chapitres à traduire, dans l'ordre.
2. `npm run chapitre -- preparer <projet> <numéro>` écrit `data/travail/<projet>/<numéro>.md` (VO avec paragraphes numérotés, fin du chapitre précédent, début du suivant, seuls termes du glossaire présents dans le chapitre) et un modèle `<numéro>.fr.txt`.
3. Remplissez `<numéro>.fr.txt` : `TITRE`, `RACCORD`, la traduction de chaque paragraphe derrière son numéro `[n]`, puis les nouveaux termes sous `GLOSSAIRE` (`terme VO => traduction | note`). **Un paragraphe VO = un paragraphe VF** : ne fusionnez, ne coupez et ne renumérotez rien. Ne touchez pas à la ligne `SOURCE`.
4. Faites relire par un **second agent** (voir « Étape D ») : `npm run relire -- preparer <projet> <numéro>`, puis `npm run relire -- depouiller <projet> <numéro>`.
5. `npm run chapitre -- enregistrer <projet> <numéro>` contrôle le fichier, copie l'ancien état du chapitre dans `data/backups/chapitres/`, puis n'écrit que ce chapitre. Il refuse d'enregistrer si un paragraphe est vide, manquant, amputé ou resté en anglais, si la VO a changé, si le chapitre est déjà traduit, si un paragraphe n'a pas été relu dans son état final ou si un nouveau terme contredit le glossaire.
- Un paragraphe signalé « phrase manquante ? » se compare à la VO : complétez-le s'il manque quelque chose. Ces alertes sont transmises au relecteur comme points à vérifier en priorité.
- **Lots de 10 chapitres au plus par conversation** : au-delà, la qualité baisse. Continuez le lot suivant dans une nouvelle conversation.
- `--remplacer` écrase une traduction terminée : **seulement si l'utilisateur l'a demandé** pour ce chapitre.

### 2. Analyse des cibles
- Identifiez quel(s) chapitre(s) traduire :
  - S'il s'agit d'un nombre et d'un projet (ex: `/translate 10 descent-of-the-demon-god`), identifiez le projet correspondant par son `id` ou son `name`. Sélectionnez les **`count` (ex. 10) prochains chapitres non traduits** (statut `"pending"` ou `"failed"`), triés dans l'**ordre exact de leur apparition dans le roman** (chapitre N, N+1, N+2...).
  - S'il s'agit d'une liste séparée par des virgules (ex: `/translate lotm-ch1,lotm-ch2`), extrayez tous les chapitres correspondants.
  - S'il s'agit de `all`, sélectionnez TOUS les chapitres dont le statut est `"pending"` ou `"failed"` dans le projet ciblé (ou actif).
  - S'il y a un ID unique, sélectionnez-le.
- Si le projet ou un ID recherché n'est pas trouvé, expliquez l'erreur en affichant la liste des ID/projets valides disponibles.
- **Avant de traduire quoi que ce soit**, vérifiez que le roman a son sommaire officiel (voir « Complétude ») et lancez `npm run check:chapters`. S'il signale une anomalie (lignes `ERR`), réglez-la d'abord (voir « Ordre des chapitres ») : un chapitre mal placé se corrige avant d'être traduit.

### 2.1 Exécution Séquentielle Obligatoire (Anti-Raccourci)
- Pour garantir la **qualité et la fidélité littéraire maximales du 1er au dernier chapitre** :
  - Vous devez traiter les chapitres **STRICTEMENT UN PAR UN, D'AFFILÉE**.
  - **INTERDICTION ABSOLUE** de créer un script de raccourci qui ne traduit que les titres ou qui génère du texte factice !
  - Pour CHAQUE chapitre individuel du lot, vous devez dérouler l'intégralité du pipeline ci-dessous (Extraction Lore -> Étape -1 -> Étape A -> Étape B -> Étape C -> Étape D -> Sauvegarde) avant de passer physiquement au chapitre suivant.
- Pour chaque chapitre, extrayez :
  - `originalText` (le texte complet à traduire)
  - `title` (le titre d'origine)
  - `sourceLang` (CN, EN ou KR)
  - `glossary` (le tableau des concepts de lore).

### 3. Exécution du Pipeline de Traduction avec intégration stricte du Glossaire et traduction du titre
Exécutez ce pipeline pour chaque chapitre de manière extrêmement méticuleuse dans votre propre prompt :

#### Étape Préliminaire -2 : Raccord avec le chapitre précédent (OBLIGATOIRE)
- Lisez les derniers paragraphes du chapitre précédent (dans l'ordre de `number`) et les premiers paragraphes du chapitre à traduire.
- Le début doit enchaîner sur la fin : même scène, ou transition explicable (« Pendant ce temps… », ellipse, changement de point de vue annoncé).
- Si le début semble plutôt enchaîner sur un **autre** chapitre (ex. le suivant), les chapitres sont inversés ou mal placés : **arrêtez-vous**, n'en traduisez aucun, et corrigez l'ordre (voir « Ordre des chapitres ») ou signalez-le à l'utilisateur. Cas réel : dans l'ancienne VO de Descent of the Demon God, les épisodes 49 et 50 étaient publiés inversés.
- Résumez ce raccord en une phrase, à écrire sur la ligne `RACCORD` (ex. « Le 48 finit quand Yum Gisub salue Hojung ; le 49 reprend sur ce salut, doublé d'un message télépathique. »).

#### Étape Préliminaire -1 : Traduction Littéraire du Titre
- Prenez le titre de chapitre original et traduisez-le en français de la façon la plus naturelle et fluide possible, en veillant à respecter le glossaire s'il contient des termes appropriés.

#### Étape Préliminaire 0 : Détection et Extraction automatique du Glossaire de Lore (World-building & Auto-Enrichment)
- Examinez le texte original du chapitre pour repérer s'il contient des termes propres au LORE, au WORLD-BUILDING ou à l'esprit du roman (ex: noms de personnages récurrents, objets mystiques, techniques martiales ou mystiques, sectes, grades de puissance, lieux singuliers) qui ne figurent PAS déjà dans le glossaire du projet.
- S'il y a des termes pertinents (ne prenez pas de vocabulaire générique), proposez pour chacun :
  - Sa traduction française la plus élégante et contextualisée.
  - Sa définition/note de lore courte.
- Écrivez ces nouveaux termes sous `GLOSSAIRE` dans le `.fr.txt` : l'enregistrement les ajoute au projet, sans jamais modifier un terme existant. Une autre traduction pour un terme déjà connu est refusée : reprenez celle du glossaire, ou soumettez le changement à l'utilisateur.
- Le dossier du chapitre donne aussi les personnages présents (`data/personnages/<projet>.json` : genre, rôle, façon de parler). Complétez ce fichier quand un personnage récurrent apparaît, sans rien inventer.

#### Étape Préliminaire : Cartographie du Glossaire (Sourcing & Matching)
- Avant d'entamer la traduction physique du texte, examinez attentivement le texte original et le glossaire enrichi (anciens termes + nouveaux termes détectés).
- Repérez et listez explicitement TOUS les termes du glossaire de lore qui apparaissent dans le chapitre original.
- Créez une table d'association claire des termes repérés : `[Terme original dans le texte] -> [Traduction officielle / Note]`.
- Cette liste d'alignement sert de filtre de validation préalable et impératif pour les étapes suivantes.

#### Étape A : Premier jet (Draft Exhaustif)
- Traduisez le texte original en vous basant sur la table de cartographie et en respectant le glossaire à la lettre.
- **INTERDICTION ABSOLUE DE RÉSUMER** : Le premier jet doit traduire l'intégralité du texte, paragraphe par paragraphe.
- Gardez la mise en page, les sémantiques et la ponctuation d'origine.

#### Étape B : Alignement, Contrôle d'Intégrité & Anti-Troncature OBLIGATOIRE
- **Contrôle paragraphe par paragraphe (fait par `enregistrer`, bloquant)** : chaque `[n]` est comparé au paragraphe VO de même numéro. C'est ce contrôle qui fait foi ; les points suivants restent à relire vous-même, car un script ne voit pas une demi-phrase oubliée.
- **Contrôle du Ratio de Longueur (Strict >= 85%)** :
  - Calculez la longueur en caractères du texte original (`len(originalText)`) et du texte traduit (`len(translatedText)`).
  - La version traduite en français doit obligatoirement représenter **au moins 85% du volume de caractères d'origine**. Si le ratio est inférieur à 0,85 (ex: 50% ou 30%), **LE CHAPITRE EST TRONQUÉ ET CONSIDÉRÉ COMME ÉCHOUÉ**.
- **Contrôle de la Fin de Chapitre** :
  - Comparez la toute dernière phrase du texte original et la dernière phrase de la traduction. Assurez-vous que la scène finale du chapitre n'a pas été omise ou coupée en cours de route.
- **Contrôle de la Langue (Anti-Anglais Brut)** :
  - Vérifiez que le texte traduit est à 100% en français et qu'aucun paragraphe ou bloc n'est resté en anglais brut.
- **Interdiction des Fausses Notes de Validation** :
  - Ne rédigez JAMAIS de note du type "Aucun paragraphe omis" si le ratio de longueur est inférieur à 85%.
  - Si une troncature est détectée, vous devez immédiatement compléter et traduire la seconde moitié du chapitre manquante avant de passer à l'Étape C.

#### Étape C : Polissage Littéraire & Validation Finale
- Retravaillez le style stylistique de la traduction en s'assurant que le français est fluide, élégant et digne d'une publication littéraire officielle de roman fantastique (Xianxia/Wuxia/SciFi/Victorien).
- Assurez-vous d'incorporer les expressions de dialogue naturelles en français.
- Vérifiez une dernière fois que le texte poli final respecte toujours la règle d'intégrité de volume (>= 85%).

#### Étape D : Relecture par un second agent (OBLIGATOIRE)
- `npm run relire -- preparer <projet> <n>` écrit `<n>.relire.md`, une copie VO/VF dans laquelle 6 erreurs volontaires sont cachées (phrase retirée, négation, nombre ou nom changé). Votre `.fr.txt` n'est pas touché.
- Lancez un **nouvel agent, sans le contexte de la traduction**. Il ne lit que `<n>.relire.md` et écrit `<n>.avis.txt` : `12 ok` ou `13 pb : explication et correction`, une ligne par numéro. Ne lui montrez jamais `data/travail/.cles/`, et ne lui dites pas où sont les erreurs. Ne rédigez jamais l'avis vous-même.
- `npm run relire -- depouiller <projet> <n>` : si une seule erreur volontaire a été manquée, la relecture est annulée ; recommencez avec un nouveau relecteur.
- Corrigez les vrais problèmes dans `<n>.fr.txt`, puis relancez `preparer`, un relecteur et `depouiller` jusqu'à « Tout est relu ». Seuls les paragraphes corrigés ou piégés repassent.
- Un paragraphe encore contesté après deux corrections : n'enregistrez pas le chapitre, arrêtez le lot et signalez-le à l'utilisateur.
- L'enregistrement écrit la preuve dans `data/relectures/<projet>/<n>.json`. `npm run check:chapters` bloque la publication sans elle, ou si le texte a changé depuis. N'écrivez ni ne modifiez jamais une preuve, ni la liste `scripts/chaine/sans-relecture.json` (chapitres traduits avant cette règle).

### 4. Sauvegarde
- Lancez `npm run chapitre -- enregistrer <projet> <numéro>` après chaque chapitre, avant de commencer le suivant. Il met à jour le statut, le titre, `translatedText`, `raccord`, `validationNotes`, le glossaire, les deux copies de `projects.json`, `scripts/translated-chapters.json` et les trous annoncés dans le sommaire.
- S'il refuse, corrigez le `.fr.txt` et relancez. Ne contournez jamais un refus en modifiant le JSON.
- `scripts/translated-chapters.json` liste les traductions terminées : `npm run check:chapters` bloque la publication si l'une d'elles disparaît. N'en retirez un numéro que si l'utilisateur demande de supprimer cette traduction.

### 4.1 Synchronisation et Push Automatique sur GitHub OBLIGATOIRE
- Dès que la sauvegarde locale des fichiers JSON est terminée avec succès :
  - Exécutez `npm run check:chapters` (vérification de l'ordre des chapitres, voir « Ordre des chapitres » ci-dessous). **S'il signale une anomalie, ne poussez pas** : corrigez l'ordre ou signalez-la à l'utilisateur.
  - Exécutez `git add data/projects.json public/data/projects.json public/data/toc scripts/translated-chapters.json data/relectures data/personnages`
  - Effectuez un commit Git avec un message descriptif (ex: `feat: translate chapters <ids> and update lore glossary`)
  - Exécutez `git push origin main` pour publier immédiatement et automatiquement les modifications sur le dépôt distant GitHub.

### 5. Notification utilisateur
- Confirmez à l'utilisateur en français que la traduction conjointe du/des chapitre(s) (en mentionnant leurs nouveaux titres polis en français ainsi que le taux de complétude 100%) a été effectuée avec succès, enregistrée sur le disque, et automatiquement poussée sur le dépôt GitHub.
- Invitez-le à **rafraîchir** ou **cliquer sur le chapitre** dans l'application web pour voir immédiatement le résultat s'afficher côte à côte !

### 6. Complétude (OBLIGATOIRE, priorité absolue de l'utilisateur)
**Règle définitive : ne jamais laisser manquer un chapitre ou un passage sans que l'utilisateur en soit averti.** Comparer les chapitres entre eux ne suffit pas. Cas réel : wuxiaworld.eu a collé deux traductions de Descent of the Demon God au découpage différent ; sa numérotation continue (1 à 242, contre 244 épisodes officiels) a masqué 113 chapitres officiels absents entre le 178 et le 179.
- **Avant d'extraire ou de traduire un roman**, créez `public/data/toc/<id-du-projet>.json` à partir du sommaire de l'éditeur officiel, jamais d'un autre site qui republie la même traduction :
  - `source`, `url`, `checkedAt` (date de consultation) ;
  - `episodeCount` et `episodeCountSource` : nombre d'épisodes selon une **seconde source indépendante** (ex. MangaUpdates) ;
  - `entries` : tous les chapitres officiels `{ "n", "title" }`, sans trou ;
  - `coverage` : quels chapitres locaux couvrent quels numéros officiels, `{ "chapters": [de, à], "official": [de, à], "count": nombre de chapitres locaux hors résumés, "evidence": "comment vous l'avez vérifié" }`. **Ouvrez réellement** le début et la fin de chaque plage pour les comparer ; ne déduisez jamais un rattachement de la seule numérotation ;
  - `gaps` : trous connus et signalés, `{ "official": [de, à], "reason", "url" (où lire la suite) }`.
- **Aucun sommaire fiable ?** Mettez seulement `"unverified": "raison"` (avec `source`, `url`, `checkedAt`). La liseuse affiche alors « Non vérifié ». N'écrivez jamais « complet » sans preuve.
- **Un trou se comble ou se signale**, avant toute publication. Un trou déclaré dans `gaps` est annoncé au lecteur à l'endroit exact, et la lecture continue s'y arrête. Un résumé ne comble pas un trou, un chapitre extrait mais non traduit non plus.
- **À chaque lot ajouté**, mettez à jour `coverage` (et `gaps`). `npm run check:chapters` refuse : un roman sans sommaire, un numéro officiel manquant non signalé, un chapitre non rattaché, une plage qui contient trop peu de texte, un nombre de chapitres qui change, et un saut durable de longueur (deux traductions collées).
- **Interdit** : assouplir ces contrôles, inventer une preuve ou déclarer un trou pour faire passer la vérification sans prévenir l'utilisateur. Signalez-lui tout nouveau trou dans votre réponse.
- Le calcul est dans `src/completeness.js` (partagé avec la liseuse), ses tests se lancent avec `npm test`.

### 7. Ordre des chapitres (OBLIGATOIRE, à chaque extraction et à chaque lot traduit)
Le traducteur de la VO publie parfois un chapitre en retard. Exemple réel : dans l'ancienne VO de Descent of the Demon God (remplacée depuis par la numérotation officielle), les épisodes « Turn over (1) à (3) » avaient été oubliés après le chapitre 41 et ont été mis en ligne au chapitre 128 (« uploading missing chapters »). Traduits à leur numéro VO, ils sont restés plus de 80 chapitres trop loin.
- **Continuité des arcs** : un titre « Arc (n) » doit suivre directement « Arc (n-1) ». Si « Revirement (4) » suit « Offre de recrutement (13) », il manque des épisodes : cherchez-les plus loin dans la VO avant de traduire.
- **Mentions de la VO** : tout titre ou début de chapitre VO contenant « missing chapters », « uploading missing », « forgot to upload », « out of order »… signale un chapitre hors de sa place.
- **Raccord des scènes** : la dernière scène d'un chapitre doit se raccorder au début du suivant. Un saut de scène inexpliqué est un signal d'alerte. Exemple réel : la VO de Descent of the Demon God a publié les épisodes 49 et 50 inversés (le 48 finit quand Yum Gisub salue Hojung, et c'est le 50 de la VO qui reprend ce salut). `npm run check:chapters` compare automatiquement chaque fin de chapitre au début du suivant (mots rares communs, VO et VF) et signale deux chapitres voisins qui se raccordent mieux dans l'ordre inverse. Si, après relecture, l'ordre est bon (faux positif), documentez-le dans `scripts/chapter-checks-allow.json` avec la clé `"raccord <n>-<m>"` et ce que vous avez vérifié.
- **Chapitres inversés** : échangez seulement leur `number` et leur `title` ; chacun garde son `id`, reçoit `sourceNumber` (numéro VO) et un `orderNote` qui explique l'échange.
- **Placement** : un chapitre publié en retard garde son `id` et son numéro VO dans `sourceNumber`, prend un `number` décimal qui le range à sa vraie place (ex. VO 128 → `41.1`, 129 → `41.2`), un titre « Chapitre 41.1 : … » et un `orderNote` expliquant le déplacement. Le tableau `chapters` reste trié par `number`. Ne renumérotez jamais les autres chapitres.
- **Titre VO** : ne supprimez jamais `sourceTitle` (titre VO d'origine) lors de la traduction ; seul `title` est traduit.
- **Vraie lacune de la VO** (épisode réellement sauté, texte continu) : gardez le numéro VO, ajoutez une note au chapitre et documentez l'exception dans `scripts/chapter-checks-allow.json` avec sa raison.
- **Épisode absent de la source mais trouvé ailleurs** : s'il n'est pas possible d'en importer le texte, insérez un chapitre de résumé à sa place (`number` décimal, ex. `158.1`), avec `sourceNumber` = numéro de l'épisode, `sourceTitle`, un `orderNote` et un `translatedText` qui commence par « [Résumé] » et indique où lire le texte complet.
- Descent of the Demon God suit maintenant les numéros officiels de Webnovel (0 à 244). N'utilisez plus `scripts/extract-descent.js`, qui suit l'ancienne numérotation. Le déploiement sur GitHub Pages est bloqué si elle échoue : un chapitre mal ordonné n'est jamais mis en ligne.
- Lancez `npm run check:chapters` : il doit se terminer sans anomalie (lignes `ERR`) avant tout commit des données. Il bloque aussi tout paragraphe manquant, amputé ou resté en anglais, et toute traduction terminée qui a disparu ; `node scripts/check-chapters.js --suspects` liste en plus les paragraphes où une phrase manque peut-être. Les lignes `ATT` (traduction anormalement courte, VO en doublon, VF qui déborde sur le chapitre suivant) ne bloquent pas mais doivent être vérifiées pour tout chapitre que vous venez de traduire.

---

## COMMANDE 2 : Ajout de Lore / Rempissage automatique du glossaire par IA
### Syntaxe : `/add-lore <project-id> <original-term>` (ex. `/add-lore lotm-chinese Beyonder` ou `/add-lore coiling-dragon Coiling Dragon`)

Lorsqu'un utilisateur vous demande d'ajouter un terme ou d'en générer un, executez cette instruction :

### 0. Règles du glossaire
- Cherchez d'abord le terme et ses variantes d'écriture (`original` et `variants`). S'il existe, ne créez pas de seconde entrée : ajoutez l'autre écriture à `variants`.
- Un même terme n'a qu'une traduction. Changer une traduction existante demande l'accord de l'utilisateur, surtout si l'entrée est `locked`.
- `npm run check:chapters` bloque les doublons et les contradictions.

### 1. Chargement du fichier
- Appelez `view_file` sur `/data/projects.json`.

### 2. Traduction et Définition du terme par IA (En coulisse)
- En tant qu'expert ès sciences de traduction et Littérature fantastique (Xianxia/Wuxia/Sci-Fi/Victorienne/Fantasy Coréenne), déduisez :
  - La meilleure **traduction française** naturelle du terme (ex: pour "Beyonder" -> "Extraordinaire" ou "Transcendant" ; pour "Coiling Dragon" -> "Dragon Enroulé", etc.)
  - Une **note d'explication bilingue** contextualisant le concept de Lore pour les futures traductions.

### 3. Mise à jour du JSON
- Trouvez le projet associé à `<project-id>` dans le JSON.
- Générez un identifiant unique aléatoire `id` (ex: `g-${Date.now()}`)
- Ajoutez la nouvelle entrée d'objet au tableau `glossary` de ce projet :
  ```json
  {
    "id": "g-17180000000",
    "original": "<original-term>",
    "translation": "<La traduction déduite par votre IA>",
    "notes": "<La définition et note rédigée en français>"
  }
  ```
- Remplissez fidèlement et sauvegardez les fichiers `/data/projects.json` et `/public/data/projects.json` avec `create_file` et `Overwrite: true` afin d'assurer l'affichage immédiat dans l'application.

### 4. Notification
- Affichez au lecteur un récapitulatif chaleureux du terme ajouté (Original, Traduction conseillée, Explication).
- Confirmez l'enregistrement sur le disque et son application automatique immédiate aux futures traductions !

