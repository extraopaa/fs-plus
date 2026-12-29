<p align="center">
  <img src="docs/banner.svg" alt="FS Plus, un addon pour FranceStudent IA" width="100%">
</p>

<p align="center">
  <b><a href="../../releases/download/v1.0.0-rc.7/FS-Plus-Setup.exe">⬇️ Télécharger la release candidate pour Windows</a></b>
  &nbsp;·&nbsp; <b><a href="../../releases/download/v1.0.0-rc.7/FS-Plus-macOS.dmg">🍎 Télécharger la release candidate pour macOS</a></b>
  &nbsp;·&nbsp; <a href="../../releases">Nouveautés</a>
  &nbsp;·&nbsp; <a href="../../issues/new/choose">Signaler un problème</a>
</p>

**FS Plus** ajoute des fonctions à l'application **FranceStudent IA** déjà installée sur ton PC
(Windows et macOS). Il ne modifie pas le fichier de l'application, ne contient pas son code et se
retire quand tu veux.

> [!WARNING]
> **Version 1.0 release candidate (pré-version).** Des bugs sont possibles et tout peut encore
> changer. Projet indépendant, testé avec FranceStudent IA 0.3.2 sur Windows 11 ; la version macOS
> reste une alpha.

### Version 1.0 release candidate

Cette version est une **release candidate** (`1.0.0-rc.7`) : c'est toujours une **pré-version**, en
phase de test. Les fonctions peuvent encore changer avant la version finale `1.0.0`. Les retours et
les corrections sont bienvenus avant cette finale.

## Ce qu'il ajoute

| | |
|---|---|
| 🫧 **Liquid Glass** | L'interface devient du verre et déforme en direct ce qui se trouve derrière. Six styles (Regular, Frosted, Dome, Clair, Océan, Discret), 11 réglages et une apparence automatique (suivre Windows ou la nuit). Sur Windows, le verre en direct reprend aussi un fond d'écran animé (Wallpaper Engine, Lively...) à la place du fond fixe ; sans fond animé, rien ne change. Sur Mac, le verre en direct réfracte aussi ce qui se trouve derrière la fenêtre ; sans l'autorisation d'enregistrement de l'écran, il utilise une photo du fond d'écran. Les onglets **Colocs** et **Planifier** suivent aussi le verre : leurs panneaux et leurs fenêtres deviennent du verre dépoli teinté (bleu pour Colocs, ambré pour Planifier). |
| 🖱️ **Contrôle du PC** | Demande à l'IA d'agir sur ton PC : elle voit l'écran, a son propre pointeur (une flèche bleue qui ne déplace jamais ta souris) et tape au clavier. Ta souris reste libre pendant qu'elle travaille. Elle peut cliquer par nom, zoomer sur une zone, coller du texte par le presse-papiers, survoler, attendre un élément ou que l'écran soit stable, lire le texte d'une fenêtre, lister les fenêtres ou n'en voir qu'une seule, choisir l'écran et consulter le journal de ses actions. Un bandeau avec **Arrêter** suit le travail, et une option demande ton accord avant chaque clic. Pendant qu'elle travaille, ses étapes sont réunies dans une seule carte « N actions sur ton ordinateur » dans la conversation. Désactivé par défaut. Sur Mac, autorise FS Plus dans **Réglages Système > Confidentialité et sécurité** (Accessibilité et Enregistrement de l'écran). |
| 🧩 **MCP locaux** | L'IA utilise les serveurs MCP installés sur ton PC (Blender, Roblox Studio...) avec ses outils habituels, sans serveur public ni tunnel. FS Plus a son propre fichier de serveurs, `mcp.json` dans son dossier : il est créé au premier lancement avec Blender et Roblox Studio s'ils sont détectés sur le PC. Dans **Paramètres > MCP**, le bloc **Serveurs locaux** les présente en cartes compactes (nom lisible et type **Commande** ou **URL**) et permet d'en ajouter ou d'en retirer un à la main (commande ou URL locale). La section **Apps** est une grille compacte de cartes avec une barre **Rechercher une app…**, des filtres (**Toutes**, **Connectées**, **Travail**, **Développement**, **Création**, **Finance & web**) et les apps connectées en premier. La ligne **GitHub** de la section Apps a un bouton **Connecter** propre à FS Plus : il installe le serveur MCP GitHub officiel et branche ton compte GitHub dans tes conversations par une autorisation dans le navigateur, sans jeton à créer. Les lignes **Canva, Notion, Figma, Sentry, Stripe, Atlassian, GitLab, Cloudflare...** (32 apps, liste ci-dessous) de la section Apps ont aussi leur bouton **Connecter** : une autorisation dans le navigateur et l'IA utilise l'app avec `fsmcp`, sans jeton à créer. La carte **Roblox Studio** est simplifiée : elle n'apparaît que si Roblox Studio est installé ou configuré, un bouton **Connecter** enregistre le serveur, et la carte affiche l'état en direct (**Connecté · nom du projet**, **Studio ouvert · aucun projet**, **En attente de Roblox Studio**, **Roblox Studio introuvable**) avec les étapes à faire dans Studio si besoin. Chaque autre serveur local a un bouton **Tester** et un journal des 30 derniers appels. |
| 🎓 **Marketplace de skills** | Dans **Skills**, un bloc **Marketplace** (badge FS PLUS) propose 15 skills prêts à l'emploi : fiche de révision, quiz d'entraînement, tuteur maths, plan de devoirs, dissertation, explication simple, correction de devoir, vocabulaire de langue, Grand oral, résumé de livre, recherche fiable, prise de notes. Le bouton **Ajouter** enregistre vraiment le skill dans ton compte FranceStudent : il arrive dans **Mes skills**, devient actif dans le chat et s'appelle avec `$Nom-du-skill`. Filtres par catégorie, bouton **Masquer** et mention **Ajouté** pour les skills déjà dans ton compte. Des pastilles donnent aussi accès aux marketplaces Anthropic (**Anthropic Skills**, **Anthropic Travail**, **Anthropic Plugins**) et **+ Ajouter** accepte un marketplace personnalisé par son dépôt GitHub : **Ajouter** installe le skill avec ses fichiers annexes. |
| 🐾 **Compagnon** | Un compagnon de bureau (Windows) : une petite fenêtre transparente, toujours au-dessus des autres fenêtres, affiche le personnage de ton choix parmi les 60 pets de FranceStudent IA (Ours, Lapin, Chat, Dinosaure, Renard, Pingouin, Chevalier, Robot facteur...). Il suit l'activité réelle de l'IA : au repos il cligne des yeux et regarde vers la souris, quand l'IA réfléchit puis travaille il s'anime avec une bulle « Réfléchit… » puis « Au travail… », à la fin d'une réponse il rebondit avec « Prêt », en cas d'erreur il secoue la tête avec « Bloqué ». Clique dessus pour une petite réaction, glisse-le où tu veux (sa place est retenue), clic droit pour le menu (choisir un personnage, masquer, projet d'origine). Le bouton patte dans la barre du haut règle tout : personnage, taille, bulles. Adapté du projet open source [Compagnon France Student IA (non officiel)](https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel) de **leo51500**. |
| 🧪 **Mode Work (ultra expérimental)** | Un espace de travail intégré à l'application : agents (Plan, Build, Équipe, Codeur, Reviewer, Testeur), fil d'activité en direct avec chrono et sous-agents, fichiers modifiés avec Git (**Commit**, **Push**, **Créer une PR**), fichiers du projet, actions de l'IA avec annulation (**Tout annuler**), terminal et sessions. La barre supérieure et le panneau de droite prennent leur place sans rien recouvrir. Détails ci-dessous. |
| 🫂 **Colocs** | L'onglet Colocs : un portage réel et adapté d'[OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache 2.0). **Colocs**, Chief of Staff intégré, et 25 modèles prêts à l'emploi : les 18 bots OpenMausBot (Assistant, Inbox, Scout, Dev, Quill, Vera, Sigma, Atlas, Sage...), 3 modèles FS Plus (Révisions, Emploi, Budget) et 4 modèles Roblox (Luau, Brick, Pixel, Playtest) avec leur modèle d'équipe **Équipe Roblox**. Choisis le modèle FranceStudent IA de chaque Coloc (14 modèles, ou modèle de l'application), garde plusieurs conversations par Coloc, crée des **groupes** où plusieurs Colocs répondent ensemble, joins des **pièces jointes**, édite sa mémoire, réponds **Autoriser / Refuser / Toujours autoriser** ou donne-lui l'accès complet, **délègue** une question, épingle ou archive une conversation et exporte-la en Markdown. Détails ci-dessous. |
| 🗓️ **Planifier** | Un onglet séparé des conversations des Colocs pour planifier des tâches que **Colocs** fait tout seul : veille d'info hebdomadaire, points du matin, bilan du vendredi, quiz de révision... 13 modèles prêts à l'emploi rangés par catégories, ou tes propres consignes, avec **choix du modèle d'IA pour chaque tâche** (modèle de l'application ou l'un des 14 modèles FranceStudent IA), une fréquence (une fois, chaque jour, chaque semaine sur un ou plusieurs jours choisis, chaque mois) et une heure. Chaque exécution garde sa réponse dans l'historique de la tâche. Une tâche se duplique, s'arrête en cours d'exécution, se met en pause avec toutes les autres en un clic et s'exporte en Markdown. L'application doit être ouverte à l'heure prévue (une tâche manquée démarre au prochain lancement). Tout reste sur ton PC. Détails ci-dessous. |
| ⌨️ **Palette et aide** | La loupe de la barre du haut (ou `Ctrl+K`) ouvre une palette de commandes : Chat, Work, Colocs, Planifier, export en Markdown, effet hiver, mode économie, Compagnon, sauvegarde, restauration et aide. `F1` ou le bouton **?** ouvre le centre d'aide : verre, contrôle du PC, MCP, Work, Colocs, Planifier, Compagnon, sauvegarde et raccourcis. |
| 💾 **Sauvegarde et restauration** | Un fichier JSON `fs-plus` garde tes données FS Plus (Colocs et groupes, tâches Planifier, Compagnon, photo de profil, réglages de l'interface). La restauration demande confirmation, remet les données puis recharge la page. Tout reste sur ton PC. |
| 🌿 **Mode économie** | Dans la palette (`Ctrl+K` > Mode économie), coupe la neige et réduit les animations, transitions et flous pour un PC moins puissant. Il ne change pas la cadence de capture native de Liquid Glass. |
| ❄️ **Effet hiver** | Sur une nouvelle conversation, la neige tombe doucement dans le fond du chat : des flocons ronds et doux, de tailles différentes, qui passent derrière le texte d'accueil, la barre latérale, l'en-tête et le champ de saisie, qui restent nets et lisibles. Une congère arrondie avec quatre bonshommes de neige se pose sur le bord du champ de saisie. C'est un petit bac à neige : cliquer un bonhomme le fait s'effondrer en morceaux et laisse un monticule ; on attrape la boule libre à la souris, on la lève, on la lâche (elle retombe et s'écrase) ou on la fait rouler sur la congère, où elle creuse un sillon, ramollit les monticules et grossit en renversant les bonhommes qu'elle percute. Cliquer la congère fait apparaître une nouvelle petite boule. Quand les quatre bonshommes sont tombés, la scène se reconstruit toute seule après un instant. La congère est posée au ras du champ de saisie. Le calque laisse passer la souris partout ailleurs : l'accueil classique (logo, message, champ) et le reste de l'interface ne changent pas. Le flocon dans la barre du haut active ou coupe l'effet (gardé en mémoire). Les bonshommes restent immobiles au repos (ils s'animent au clic et au survol) et la neige tourne à 24 images par seconde, avec moins de flocons, pour ménager le processeur et la carte graphique. |
| 🖼️ **Photo de profil** | Change la photo affichée en bas à gauche : clique sur l'avatar, puis sur « Modifier la photo de profil » dans le menu du compte et choisis une image (recadrée en carré). Elle remplace l'avatar généré partout dans l'application et reste sur ton PC. « Retirer la photo de profil », dans le même menu, remet l'avatar d'origine. Le menu du compte reste entièrement visible : il se remonte si besoin. |
| ⬇️ **Export en Markdown** | Enregistre la conversation affichée dans un fichier `.md` : clique sur la flèche de téléchargement dans la barre du haut (elle apparaît dès qu'une conversation est ouverte). Le fichier `conversation-AAAA-MM-JJ_HHmm.md` arrive dans Téléchargements avec les titres, les listes, les cases à cocher, les citations, les tableaux, les blocs de code et les formules, et garde qui parle (`Vous`, `Assistant`). Tout est fabriqué dans l'application : rien n'est envoyé sur le réseau. |
| 📎 **Dépôt de fichiers** | Glisse-dépose des documents (PDF, Word, texte...) et des photos depuis l'Explorateur (ou le Finder sur Mac) directement sur le chat : un repère s'affiche pendant le glisser, puis les fichiers s'ajoutent au message en pièces jointes comme si tu les avais choisis avec le bouton « + ». Un dossier, un fichier de plus de 64 Mo ou plus de 20 fichiers à la fois sont refusés avec un message. |
| 🔗 **Styles à partager** | Ton réglage et ton thème tiennent dans un code : envoie-le, l'autre le colle. |
| 📌 **Premier plan** | Une épingle garde l'application au-dessus des autres fenêtres. |
| ⌨️ **Raccourci global** | `Ctrl+Alt+F` (`Ctrl+Option+F` sur Mac) montre ou cache l'application depuis n'importe où (à activer dans les réglages). |
| 🔔 **Mises à jour au choix** | FS Plus te prévient, tu décides. Rien n'est téléchargé sans ton accord. Les nouveautés s'affichent dans l'app, et tu peux ne recevoir que les versions finales. |
| 📊 **Quota d'usage** | Une pastille dans la barre du haut, visible sur toutes les pages (Chat, Work, Colocs, Planifier), montre le quota d'usage du jour : un anneau de progression et le pourcentage utilisé du budget chat quotidien, en orange à partir de 70 % et en rouge à partir de 90 %. Un clic ouvre le détail : budget chat (24 h), autres limites (transcription audio, invitations, appels API, génération d'images...), boosts de limites et heure de mise à jour. Lecture seule : FS Plus affiche le quota, il ne l'augmente pas. |
| 📡 **Suivi en arrière-plan** | Quand tu quittes une conversation dont la tâche tourne encore (réponse, outil, mode Work), FS Plus la garde vivante : les outils et leurs résultats continuent, et la conversation n'est pas interrompue. Loin d'elle, une pastille en bas à droite montre l'avancement (titre, chrono, étape, texte en direct) ; un clic rouvre la conversation. Au retour, une carte au-dessus du champ de saisie montre la même chose en direct ; à la fin, la conversation se recharge avec la réponse finale sans que tu aies rien à faire. Le bouton **Arrêter** arrête la tâche normalement. |

## Installer

1. Installe d'abord **FranceStudent IA**. Si tu as encore **FranceStudent GPT**, son ancien nom, mets-la à jour.
2. Télécharge [**FS-Plus-Setup.exe**](../../releases/download/v1.0.0-rc.7/FS-Plus-Setup.exe) et lance-le.
3. Ferme l'application, puis rouvre-la.

Les réglages sont dans **Paramètres > Apparence**.

**Désinstaller ou réinstaller :** relance `FS-Plus-Setup.exe`.

### Sur macOS (alpha)

1. Installe d'abord **FranceStudent IA**, puis ferme-la.
2. Télécharge [**FS-Plus-macOS.dmg**](../../releases/download/v1.0.0-rc.7/FS-Plus-macOS.dmg), ouvre-le et glisse **FS Plus** dans Applications.
3. Au premier lancement, fais un clic droit sur **FS Plus** puis **Ouvrir** (l'application n'est pas notariée). Si macOS refuse : **Réglages Système > Confidentialité et sécurité > Ouvrir quand même**.
4. Ouvre ensuite **FS Plus** : il lance une copie de FranceStudent IA avec l'addon, sans modifier l'application installée.

Sur Mac, FS Plus ajoute Liquid Glass (avec le verre en direct), le contrôle du PC, les MCP locaux, le mode Work (sans
l'onglet Browse), le premier plan, le suivi des générations, le raccourci `Ctrl+Option+F` et les mises à
jour au choix.

Pour le verre en direct et le contrôle du PC, macOS demande des autorisations, à accorder une fois
dans **Réglages Système > Confidentialité et sécurité** : **Enregistrement de l'écran** (captures,
verre en direct) et **Accessibilité** (souris, clavier, Échap deux fois). Sur Mac, le contrôle du PC
déplace encore la souris réelle (pas de pointeur propre à l'IA) : le bandeau **Arrêter** s'affiche en
haut de la fenêtre. Pour désinstaller :
supprime **FS Plus** et le dossier `~/Library/Application Support/FS Plus`.

## Laisser l'IA contrôler le PC

FS Plus suffit, il n'y a rien d'autre à installer.

1. Dans **Paramètres > Ordinateur**, active les outils, choisis un dossier de travail et ne désactive
   pas les commandes.
2. Dans **Paramètres > Contrôle du PC**, allume l'interrupteur et accepte.
3. Ouvre une nouvelle conversation avec un modèle **Claude ou GPT**, puis demande par exemple
   « Ouvre Paint et dessine une maison ».

L'IA a son propre pointeur : une flèche bleue entourée d'un anneau fin, visible à l'écran et dans ses captures. Elle ne déplace jamais ta souris : tu peux continuer à utiliser la tienne en même temps. Une pilule sombre « L'IA contrôle ton PC » (rappelant qu'Échap deux fois arrête tout) s'affiche en haut de l'écran pendant que l'IA travaille ; son bouton **Arrêter** coupe tout de suite le contrôle.
**Échap deux fois de suite arrête tout**, tant que le contrôle est activé, même entre deux actions.

Dans les applications Windows modernes (Calculatrice, Paramètres...), les clics et le défilement passent par l'accessibilité ; le glisser n'y est pas disponible (utilise les touches à la place).

Dans **Paramètres > Contrôle du PC**, l'option « Demander avant chaque clic et chaque frappe » fait valider chaque action par l'IA dans une fenêtre du système. Sans elle, l'IA agit sans demander d'accord à chaque étape, même si l'application demande d'habitude de valider les commandes. Elle peut se tromper ou se laisser influencer par un texte affiché à l'écran.
> Reste devant ton PC et ferme ce qui est privé : elle voit tout l'écran.

- Les captures sont envoyées à France Student et au fournisseur du modèle. Elles sont enregistrées dans
  tes fichiers France Student, avec un effacement prévu après un jour.
- Chaque commande compte comme un message dans ta limite du jour, et une réponse en contient 25 au plus.
- FS Plus refuse d'écrire ou de cliquer dans les terminaux, la fenêtre Exécuter et l'éditeur du registre. Il refuse aussi de taper ou coller dans un champ de mot de passe : demande-le à l'utilisateur.
- Commandes utiles : `zoom x y w h` (voir une zone en plus grand), `paste "texte"` (coller un texte long ou accentué), `move x y` (survoler), `wait stable` (attendre que l'écran ne change plus), `windows` (lister les fenêtres ouvertes), `screens` (lister les écrans numérotés : taille, position, principal, sélectionné) et `journal [n]` (les 20 dernières actions de l'IA, 50 au plus, avec le nom de l'action et `done` ou `refused`, sans le texte tapé ni le titre des fenêtres). `screenshot N` choisit un écran et le garde pour les actions suivantes (coordonnées et clics). `fsplus help` donne la liste complète et `fsplus help <commande>` le détail d'une commande. `fsplus version` donne la version, `fsplus info` résume la fenêtre active, le pointeur de l'IA et les écrans, `fsplus elements [mot]` filtre les boutons et champs par nom, `fsplus windows [n] [mot]` choisit le nombre de fenêtres et filtre par titre, `fsplus zoom reset` annule le zoom et `fsplus journal clear` vide le journal.
- **Les commandes de l'IA tournent en arrière-plan** : quand FS Plus est actif, les commandes lancées par `run_command` s'exécutent sans fenêtre de terminal, donc sans bascule de fenêtre (plus d'alt+tab). Les commandes `fsplus …` du contrôle du PC et `fsmcp …` des MCP locaux fonctionnent comme avant. Une commande qui attend une saisie clavier ou qui reste ouverte (par exemple un serveur) n'est pas adaptée : elle tourne jusqu'au délai (120 s par défaut, 600 s au plus) puis elle est arrêtée.

## Le mode Work (ultra expérimental)

> [!WARNING]
> Le mode Work est **ultra expérimental**. Son interface vient d'être refaite et n'a pas encore été
> beaucoup utilisée : des bugs d'affichage ou de comportement sont possibles, et les fonctions
> peuvent changer ou disparaître. Garde une copie de ton travail avant de laisser l'IA modifier des
> fichiers. Le reste de FS Plus (verre, contrôle du PC, etc.) fonctionne sans lui.

Le bouton **Work** de la barre du haut (**Chat | Work | Colocs | Planifier**, une pastille arrondie façon OpenAI) ouvre un espace de travail intégré. Sur une nouvelle conversation, la zone de saisie est placée au milieu de l'écran, sous le message d'accueil, sans rien retirer à ses fonctions (pièces jointes, modèle, dictée). La barre est posée dans l'en-tête de l'application, sans bande ni fond séparé, et le panneau de droite reprend le style de la barre latérale. Tous deux réservent leur place : ils ne recouvrent ni le texte ni les boutons de l'application.

- **Agents** : **Plan** lit seulement, **Build** peut tout faire, **Équipe** lance un orchestrateur qui
distribue le travail (`fswork role codeur`, `testeur` ou `reviewer`) et peut lancer jusqu'à 6
sous-agents en parallèle (`fswork agent codeur <tâche>`, `testeur`, `reviewer`, `plan`), chacun avec
sa propre conversation et les droits de son rôle, **Codeur** modifie les fichiers,
**Reviewer** lit, **Testeur** lance les commandes. L'IA reste dans le dossier de travail choisi dans
**Paramètres > Ordinateur**.
- **Activity** : le fil d'activité en direct, premier onglet du panneau. Un chrono indique depuis
  combien de temps l'IA travaille (« Travaille depuis 1 min 5 s », puis « A travaillé pendant … » à la
  fin). Les actions de l'IA sont regroupées par genre (« Lecture de fichiers, commandes exécutées »,
  « Commande : npm test ») et se déplient pour voir la sortie ou annuler une modification. En mode
  Équipe, chaque sous-agent a sa couleur : « Codeur 1 et Testeur 2 ont commencé à travailler », son
  activité en cours (« Codeur 1 · Lecture de app.js »), puis « Codeur 1 a terminé · 2 min 5 s ».
  La barre du haut affiche le même chrono avec le nombre de sous-agents en cours, et l'onglet porte
  une pastille quand l'IA travaille. **Copier le résumé** copie le fil (chrono, actions, sous-agents,
  résultat).
- **Changes** : les fichiers modifiés du projet (avec Git : ajouts et retraits, diff coloré ; sinon
  les modifications faites par l'IA). Avec Git, un champ de message et les boutons **Commit**
  (`git add -A` puis `git commit -m`), **Push** (`git push`) et **Créer une PR** (lit `origin` et la
  branche, puis ouvre la page de comparaison GitHub) ; la sortie des commandes s'affiche et un
  toast confirme le résultat. Un filtre par nom, **Tout déplier** / **Tout replier**, **Copier le
diff** et **Copier la liste des fichiers modifiés** complètent l'onglet.
- **Files** : l'arborescence du projet, un filtre, l'aperçu d'un fichier avec ses numéros de ligne,
  le bouton **Afficher dans l'explorateur** et **Copier le chemin** (sur chaque fichier et chaque dossier). La recherche accepte plusieurs mots, sans tenir compte des accents.
- **Actions** : chaque outil utilisé par l'IA, avec son résultat et le bouton **Annuler** pour remettre
  le fichier dans son état d'avant. L'annulation est refusée si le fichier a changé depuis.
  **Tout annuler** remet d'un coup tous les fichiers encore annulables dans leur état d'avant et
  affiche le bilan des réussites et des échecs. Les filtres **Toutes / Réussies / Échouées** et **Copier la sortie** sont sur chaque action.
- **Agents** (mode Équipe) : les sous-agents lancés par l'orchestrateur, leur état, leur tâche, leur
  activité en cours, un bouton **Arrêter** par sous-agent et leur rapport. Leur nom prend la couleur
  du sous-agent reprise de l'onglet **Activity**. Leur conversation temporaire est supprimée dès
  qu'ils ont fini.
- **Terminal** : un lanceur de commandes dans le dossier du projet, avec **Stop**, le code de sortie et
  la durée. L'IA n'écrit jamais dans ce terminal. Les commandes que l'IA lance elle-même avec
  `run_command` (dans le dossier du projet) tournent aussi en arrière-plan, sans fenêtre de terminal.
  **Copier la sortie** copie le texte du terminal et **Relancer** rejoue une commande.
- **Browse** (Windows seulement) : un navigateur intégré que l'IA peut lire, cliquer et remplir.
- **Sessions** : des onglets pour passer d'une conversation Work à l'autre sans les fermer.
- **Importer une conversation (ChatGPT, Codex, Claude)** : dans la fenêtre **Importer une
  conversation** de l'application (barre latérale **Importer**), un sélecteur **ChatGPT | Codex |
  Claude** choisit le type de conversation. **ChatGPT** garde l'import habituel et ouvre la
  conversation dans **Chat** ; **Codex** accepte un lien de partage `https://chatgpt.com/s/cx_…`
  et **Claude** accepte un lien `https://claude.ai/share/…`. Les messages de l'utilisateur et les
  réponses de l'assistant sont gardés (sans le raisonnement ni les appels d'outils), et la
  conversation est enregistrée sur ce PC (`imports/*.json` dans le dossier FS Plus). Elle s'ouvre
  dans **Work** pour Codex et dans **Chat** pour Claude, et s'affiche comme une conversation
  normale ; au premier message, l'historique importé devient le contexte de la conversation, qui
  continue ensuite côté France Student. La supprimer l'efface aussi de ce PC.
- **Notifications** : en bas de la conversation, avec une icône (succès, erreur, information), une croix
  pour fermer et une barre de temps restant. Une erreur reste plus longtemps, une notification attend
  quand la souris est dessus, les doublons sont évités et une notification ne couvre jamais la zone de
  saisie.
- **Barre du haut et raccourcis** : un indicateur Git (branche et nombre de fichiers modifiés,
  cliquable pour ouvrir Changes) ; `Alt+1` à `Alt+6` passent d'un onglet visible du panneau à
  l'autre (les infobulles rappellent le raccourci).

**Stop** refuse les actions suivantes de l'IA jusqu'à ton prochain message. Tape `/` dans la zone de
saisie pour voir les commandes, `@` pour citer un fichier, `Alt+W` pour passer de Chat à Work.

Limites de la release candidate : sur Mac, l'onglet **Browse** n'existe pas encore ; le **Terminal** et les
commandes de l'IA lancées avec `run_command` ne sont pas des terminaux interactifs (pas de programme
qui attend une saisie ; une commande qui reste ouverte est arrêtée au bout du délai, 120 s par
defaut et 600 s au plus) ; une modification de fichier par l'IA s'applique sans aperçu du diff
avant d'accepter (elle s'annule ensuite dans **Actions**) ; le mode
Work ne s'applique qu'aux nouveaux messages et qu'aux conversations où les outils de l'ordinateur
sont activés. Les sous-agents du mode Équipe : 6 au plus à la fois, 24 étapes au plus chacun, rapport
limité à 5000 caractères ; **Stop** ou un nouveau message les arrête.

## Colocs (agents IA, portage d'OpenMausBot)

Le bouton **Colocs** de la barre du haut (**Chat | Work | Colocs | Planifier**) ouvre les Colocs :
un portage réel et adapté d'[OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache 2.0)
dans FS Plus. Une liste de Colocs à gauche, leur conversation à droite. Chaque Coloc est un agent
FranceStudent IA avec son prénom, son rôle, son emoji, sa couleur, ses instructions, sa mémoire,
son modèle et ses outils. Aucun serveur ni logiciel OpenMausBot n'est lancé : tout est réécrit
dans la page et branché sur l'API FranceStudent IA. En Liquid Glass, le panneau Colocs et ses
fenêtres deviennent du verre dépoli teinté bleu translucide.

- **Colocs, Chief of Staff** : un Coloc intégré (couronne, en tête de liste, non supprimable)
  créé automatiquement au premier lancement. Il connaît l'équipe et t'oriente vers le bon Coloc.
- **21 modèles prêts à l'emploi** : les 18 bots repris d'OpenMausBot (`ready-bots.ts`) et adaptés
  en français, rangés en 6 catégories (Quotidien, Travail, Rédaction, Design, Vente, Perso) :
  Assistant, Inbox, Scout (recherche), Dev (code), Watch (veille), Buzz (réseaux sociaux), Ops,
  Quill (rédaction), Nib (édition), Vera (vérification), Sigma (analyse), Minutes (compte rendu),
  Atlas (voyage), Sage (études), Echo (humanisation), Lens (critique design), Coach (appels),
  Fern (plantes). S'y ajoutent 3 modèles propres à FS Plus : **Révisions** (révisions et quiz
  d'entraînement), **Emploi** (candidatures et recherche d'emploi) et **Budget** (dépenses et
  économies), puis 4 modèles Roblox (catégorie **Roblox**) : **Luau** (scripteur Luau), **Brick**
  (builder), **Pixel** (designer UI) et **Playtest** (testeur de jeu). Dans **Nouveau**, filtre ces
  modèles par catégorie, choisis-en un puis règle ce que tu veux (prénom, rôle, emoji, couleur,
  instructions, mémoire, modèle, accès, outils) ; un dé tire un prénom. **Importer un profil
  (.json)** crée un Coloc depuis un profil exporté. **Créer l'équipe complète** ajoute Scout,
  Quill, Vera, Dev et Ops en un clic ; **Équipe Roblox** ajoute Luau, Brick, Pixel et Playtest en
  un clic (modèle d'équipe de base pour développeur Roblox).
- **Choix du modèle** : chaque Coloc a son propre modèle FranceStudent IA. Le bouton du modèle dans
  l'en-tête ouvre un menu groupé (OpenAI, Anthropic, Autres) avec les 14 modèles de l'application
  (dont GPT 6 Luna, GPT 6.3 Astra, Claude Sonnet 5.6, Claude Opus 5.6, Ministral 3 14B) et
  **Modèle de l'application** (suit le modèle choisi dans FranceStudent IA). Le changement
  s'applique au message suivant, même en pleine conversation, et se règle aussi dans la modale
  **Modifier**. Ministral 3 14B n'utilise pas d'outils (comme dans l'app officielle) et répond en
  texte seul.
- **Conversations multiples** : chaque Coloc garde plusieurs conversations séparées. **Nouvelle
  conversation** en ouvre une sans effacer les précédentes ; **Conversations** dans l'en-tête
  permet de basculer, épingler (**Épingler** : la conversation passe en tête), archiver
  (**Archiver** : elle se range derrière **Afficher les archives**), ou supprimer une conversation
  (titre tiré du premier message). Tout est gardé sur ce PC.
- **Groupes** : **Nouveau groupe** dans la barre latérale crée un groupe (nom, emoji, 2 à 12
  membres), rangé dans la section **Groupes**. Un message envoyé au groupe part en même temps à
  chaque membre ; chaque réponse arrive dans sa propre carte au nom et à l'emoji du membre, avec
  **Stop** pour tout arrêter et les erreurs signalées membre par membre. Les membres Colocs
  répondent en texte seul, avec leur propre modèle, mémoire et instructions, sans outils. Un
  groupe garde plusieurs conversations, se modifie et se supprime.
  Tu peux aussi ajouter une **conversation classique** du compte comme membre (bouton
  **Ajouter une conversation classique** dans la modale du groupe, liste des conversations du
  compte avec recherche). Quand le groupe reçoit un message, la question continue cette
  conversation (`POST /chats/{id}`) avec son historique et son modèle ; la réponse s'affiche
  dans le fil du groupe et la suite s'ajoute dans la conversation. La conversation n'est jamais
  supprimée. Une conversation supprimée entre-temps s'affiche en erreur dans sa carte.
- **Pièces jointes** : le trombone de la zone de saisie ajoute des fichiers (10 au plus, 25 Mo
  chacun) à un message de Coloc ou de groupe. Les fichiers sont envoyés avec ta session à
  FranceStudent IA et joints à la conversation ; leurs noms s'affichent dans le message et le
  Coloc peut les lire (images, PDF...).
- **Exporter et importer** : le bouton de téléchargement de l'en-tête enregistre la conversation
  (Coloc ou groupe) en Markdown (`.md`). **Exporter le profil** produit un fichier JSON
  `fsplus-coloc` v1 ; **Importer un profil (.json)** dans **Nouveau** crée un nouveau Coloc à
  partir de ce fichier, sans ses autorisations mémorisées.
- **Modifier et régénérer** : sur un message envoyé, **Modifier** remet son texte dans la zone de
  saisie et renvoie le message en supprimant la suite (Coloc ou groupe). Sur la dernière réponse
  d'un Coloc, **Régénérer** l'efface et relance la question.
- **Recherche** : la barre de recherche de la barre latérale cherche dans les noms, rôles,
  mémoires, titres et messages de toutes les conversations et de tous les groupes ; clique sur un
  résultat pour ouvrir la bonne conversation.
- **Mémoires** : le bouton cerveau de l'en-tête ouvre la liste des mémoires de tous les Colocs
  pour les modifier ou les vider (**Enregistrer** / **Vider** par Coloc) ; un champ filtre les
  souvenirs par mot-clé (nom, rôle, texte).
- **Dans une conversation** : la loupe (ou `Ctrl+F`) cherche un mot dans les messages (« 2 sur 5 »,
  ↑ ↓, Échap pour fermer, message surligné) ; une épingle garde jusqu'à 3 messages en haut du fil ;
  chaque réponse a **Copier** et des réactions rapides (👍 ❤️ 😂 🤔) ; les brouillons sont gardés par
  conversation et le compteur affiche les mots et caractères.
- **File d'attente** : pendant qu'un Coloc (ou un groupe) répond, écris tes demandes suivantes :
  Entrée les empile au-dessus du champ de saisie (20 au plus) et chacune part dès que la réponse
  précédente est finie. Chaque ligne a une poignée pour glisser et réordonner, **↵** pour envoyer
  tout de suite (la réponse en cours est coupée), un crayon pour modifier et une corbeille pour
  retirer. **Arrêter** coupe la réponse en cours et met la file en pause ; **↵** ou une nouvelle
  demande la relance. La file reste en mémoire pendant que tu changes de conversation.
  La file marche aussi dans **Chat** et **Work** : pendant qu'une réponse de l'application s'écrit
  (ou qu'un outil Work tourne), Entrée dans sa zone de saisie empile la demande au-dessus du
  champ, sans l'envoyer tout de suite. Chaque demande part seule quand la réponse précédente est
  finie, dans la même conversation ; **Arrêter** met la file en pause et **↵** sur une demande
  coupe la réponse en cours pour l'envoyer tout de suite. Texte seul (les fichiers restent dans
  la zone de saisie), une file par conversation.
- **Liste des Colocs** : une étoile met un Coloc en favori et le sélecteur trie la liste (Récents,
  Nom, Favoris). Quand une conversation est vide, des suggestions remplissent la zone de saisie
  sans envoyer le message.
- **Réponse en arrière-plan** : si un Coloc ou un groupe répond alors que sa conversation n'est
  pas affichée, une notification système prévient (nom du Coloc et début de la réponse) et le
  point bleu reste sur le Coloc.
- **Mémoire** : chaque Coloc a une mémoire modifiable dans **Modifier**, rappelée à chaque message.
  Il peut aussi y ajouter un fait durable (préférence, contexte, règle) en finissant sa réponse par
  une ligne `[memoire] ...`, retirée de l'affichage avant d'être enregistrée.
- **Outils et accords** : un Coloc peut lire les fichiers du projet ; si tu lui donnes ce droit, il
  peut modifier des fichiers et lancer des commandes. Avant chaque action, une carte propose
  **Refuser**, **Autoriser** ou **Toujours autoriser** : « Toujours autoriser » mémorise l'accord
  pour ce Coloc (toutes les modifications de fichiers, et chaque commande exacte séparément).
  Dans **Modifier**, le réglage d'accès passe de « Demander avant d'agir » à « Accès complet »
  (aucune demande) et un bouton réinitialise les autorisations.
- **Déléguer** : dans la barre de saisie, **Déléguer** confie ta question à un autre Coloc ; sa
  réponse, écrite avec son propre modèle et sa mémoire, arrive dans la conversation sous forme de
  carte (Colocs → Scout) et reste dans l'historique. Comme l'API FranceStudent IA n'accepte que
  ses 6 outils fixes, la délégation passe par ce bouton visible, pas par un appel caché du modèle.
- **Plusieurs à la fois** : envoie un message à plusieurs Colocs ou plusieurs conversations, ils
  travaillent en parallèle (un rond tourne sur leur nom) ; **Stop** arrête celui qui est ouvert.
- **Gérer** : **Modifier** le profil, **Nouvelle conversation**, **Supprimer** le Coloc (sauf
  Colocs). Un point bleu signale une réponse arrivée pendant que tu regardais ailleurs.

Limites : les réponses, les outils et les délégations utilisent les modèles FranceStudent IA et
comptent donc dans ta limite de messages ; chaque conversation fait 12 tours d'outils au plus par
message ; les modifications faites par un Coloc ne sont pas annulables depuis l'onglet **Actions**
du mode Work. Par rapport à OpenMausBot, les groupes de FS Plus sont un ajout propre (plusieurs Colocs dans un
même fil, en texte seul, sans vocal) ; il n'y a ni vocal, ni appels, ni navigateur intégré, ni
connecteurs externes (Gmail, Notion, réseaux sociaux) : voir `vendor/openmausbot/PORT.md`. Les
pièces jointes, les réponses et les tâches passent par FranceStudent IA, avec ta session ; rien
n'est envoyé ailleurs.

## Planifier : des tâches planifiées pour Colocs

Le bouton **Planifier** de la barre du haut (**Chat | Work | Colocs | Planifier**) ouvre un
planificateur de **tâches que Colocs fait tout seul**. Tu écris une consigne, tu
choisis quand et avec quel modèle, et Colocs s'en occupe : par exemple « Fais une veille d'info
sur l'IA toutes les semaines » (une veille d'info, c'est chercher les nouvelles importantes de
la semaine et les résumer). Cet onglet reste **séparé des conversations des bots** : tu ne
choisis pas de bot, et rien n'est ajouté dans les conversations de Colocs. En Liquid Glass, le
panneau Planifier et ses fenêtres deviennent du verre dépoli teinté ambré translucide.

- **16 modèles prêts à planifier**, rangés en 5 catégories :
  - **Veille & info** : Veille d'info IA (chaque lundi à 08:00), Veille sur un sujet (chaque
    mercredi à 09:00, avec ton sujet à compléter), Veille bourses & concours (chaque mardi à
    12:30).
  - **Quotidien** : Points du matin (tous les jours à 07:30), Plan du lendemain (tous les jours à
    21:30), Rappels d'échéances (tous les jours à 08:00).
  - **Études** : Quiz de révision (tous les jours à 18:00), Révisions espacées (lundi et jeudi à
    18:00), Suivi de mes notes (vendredi à 17:30), Plan de révisions examen (samedi à 10:00).
  - **Travail & projets** : Bilan du vendredi (vendredi à 17:30), Suivi de projet (lundi à
    09:00), Idées de contenu (dimanche à 18:00).
  - **Perso & bien-être** : Message de motivation (tous les jours à 08:00), Point budget de la
    semaine (dimanche à 11:00), Bilan mensuel (le 1er du mois à 18:00).
- **Choisir le modèle d'IA** : chaque tâche a son propre champ **Modèle d'IA**. Garde **Modèle de
  l'application** (par défaut : il suit le modèle actif dans l'application) ou choisis l'un des
  14 modèles FranceStudent IA, rangés par fournisseur (OpenAI, Anthropic, Autres). Le modèle
  choisi est affiché dans le détail de la tâche et utilisé à chaque exécution.
- **Créer une tâche** : clique sur un modèle ou sur **Nouvelle**, puis règle le nom, le modèle
  d'IA, la consigne (« Ce que Colocs doit faire »), la fréquence (une seule fois avec une date,
  tous les jours, chaque semaine sur un ou plusieurs jours choisis avec les chips Lun.→Dim., ou
  chaque mois un jour du mois) et l'heure. Tu peux aussi tout écrire toi-même.
- **Suivre et agir** : chaque tâche se met en pause, se réactive, se modifie, se duplique
  (**Dupliquer**) ou se supprime (avec une confirmation), et **Exécuter maintenant** lance une
  exécution tout de suite sans attendre l'heure prévue. **Arrêter** coupe une exécution en cours.
  **Tout mettre en pause** et **Tout réactiver** agissent sur toutes les tâches en un clic. La
  colonne de gauche liste les tâches, avec le nombre d'actives et celles en pause.
- **Retrouver et ranger** : recherche par nom ou consigne, puces **Toutes / Actives / En pause /
  Terminées**, tri (**Prochaine exécution**, **Nom**, **Dernière activité**), frise des 7 prochains
  jours (un clic filtre les tâches de ce jour) et épingle pour mettre une tâche en tête.
- **Agir vite** : **+1 h** et **+1 jour** reportent la prochaine exécution ; **Copier** copie un
  résultat de l'historique ; **Exporter** et **Importer** gardent toutes les tâches dans un fichier
  JSON ; la barre latérale affiche le bilan des exécutions (réussies, échecs).
- **Résultats** : chaque exécution garde la réponse complète de Colocs (mise en forme simple :
  titres, gras, listes, liens) ou son message d'erreur dans l'historique de la tâche. Les 8
  dernières exécutions sont gardées, avec **Afficher tout** pour les longues réponses. Le bouton
  de téléchargement exporte la tâche et tout son historique en Markdown (`.md`).
- **Quand ça tourne** : l'application FranceStudent IA doit être ouverte à l'heure prévue. Le
  planificateur vérifie toutes les 15 secondes. Si l'application est fermée au moment prévu, la
  tâche manquée démarre au prochain lancement, puis reprend son rythme normal. À la fin d'une
  tâche, un toast cliquable dans l'application (si Planifier est ouvert) ouvre le résultat ; une
  notification système est aussi tentée, mais elle n'est pas cliquable. Il n'y a pas de
  lancement par le planificateur de Windows ou de macOS quand l'application est fermée : elle
  doit rester ouverte. L'heure est celle du PC.
- **Sur ton PC** : les tâches et leurs résultats sont gardés dans le stockage local de
  l'application (`fsp-plan:tasks`). Chaque exécution passe par FranceStudent IA avec ta session
  et le modèle choisi pour la tâche, puis la conversation serveur créée pour la tâche est
  supprimée. Rien n'est envoyé ailleurs.
- **Langue** : l'interface suit celle de l'application (français ou anglais).

## Palette, aide, sauvegarde et mode économie

- **Palette de commandes** : `Ctrl+K` (ou `Cmd+K` sur Mac) ou le bouton loupe de la barre du haut
  ouvre une palette de commandes. Tape le début d'une action puis `Entrée` : Chat, Work, Colocs,
  Planifier, Skills, paramètres, nouvelle conversation, export de la conversation en Markdown, effet
  hiver, mode économie, Compagnon, sauvegarde, restauration, aide ou annulation de la dernière
  restauration. Les flèches haut et bas choisissent l'action, `Échap` ferme. Les 5 dernières
  commandes utilisées s'affichent en tête avec l'étiquette **Récent**, et leur raccourci connu est
  affiché à droite (`Ctrl+Alt+W`, `Ctrl+Alt+C`, `Ctrl+Alt+P`, `F1`).
- **Centre d'aide** : `F1` ou le bouton **?** de la barre du haut ouvre l'aide FS Plus en 9 sections
  (bien démarrer, Colocs, Planifier, Contrôle du PC, MCP et apps, Mode Work, Compagnon, sauvegarde et
  restauration, raccourcis clavier), avec un champ de recherche qui filtre les sections par mot-clé.
- **Sauvegarde et restauration** : la sauvegarde crée un fichier JSON `fs-plus` (version 1, nommé
  `fs-plus-sauvegarde-AAAA-MM-JJ-HHmm.json`) avec tes données FS Plus du stockage local : Colocs et
  groupes (`fsp-colocs:*`), tâches Planifier (`fsp-plan:*`), Compagnon, photo de profil et réglages
  de l'interface (`fsp-work:*`, sans le cache des marketplaces), journal MCP (`fsp-mcp:*`) et
  réglages des extras (`fsp-extras:*`). La restauration lit ce fichier, demande confirmation,
  remplace ces clés (les autres données de l'application ne sont pas touchées) puis recharge la
  page. Un bouton **Tout fermer** apparaît dès que 2 notifications sont affichées. Avant de
  restaurer, l'état actuel est gardé : la commande **Annuler la dernière restauration** de la
  palette le remet. Rien n'est envoyé sur le réseau.
- **Mode économie** : s'active ou se coupe dans la palette (`Ctrl+K` > Mode économie). Il coupe la
  neige et réduit les animations, transitions et flous des panneaux FS Plus ; le choix est gardé
  sur le PC (`fsp-work:eco`) et se voit par l'attribut `html[data-fsp-eco]`. Il ne change pas la
  cadence de capture native de Liquid Glass.
- **Raccourcis globaux** : `Ctrl+Alt+W` ouvre Work, `Ctrl+Alt+C` ouvre Colocs et `Ctrl+Alt+P` ouvre
  Planifier.

### Quota d'usage

- **Pastille dans la barre du haut** : sur toutes les pages (Chat, Work, Colocs, Planifier), une
  pastille **Quota** montre l'anneau de progression et le pourcentage utilisé du budget chat
  quotidien (par exemple `0,4 %`). La couleur reste normale, puis passe à l'orange à partir de
  70 % utilisé et au rouge à partir de 90 %. La souris sur la pastille rappelle le budget et le
  temps avant la remise à zéro.
- **Détail au clic** : le panneau **Utilisation et limites** affiche le **budget chat quotidien
  (24 h)** avec sa barre, « X % utilisé » et « Réinitialisation dans 5 h 12 min » (ou
  « Réinitialisation bientôt »), puis la liste **Autres limites (N)** : transcription audio en
  texte, invitations récompensées, appels API, génération d'images, limites par modèle... Chacune
  montre « utilisé / limite », sa barre et le nombre restant, ou « Vous n'avez pas encore utilisé
  ... ». Le panneau indique aussi les **boosts de limites** (crédits disponibles et fin du boost
  actif), « Vos limites sont temporairement doublées. » si un boost est actif et « La consommation
  affichée est une estimation. » si le serveur le signale.
- **Actualiser et réglages** : le bouton **Actualiser** relit le quota tout de suite ; le bouton
  **Réglages** ouvre les réglages de l'application sur la page **Utilisation**. L'heure de la
  dernière mise à jour est affichée en bas du panneau.
- **Mise à jour** : le quota est relu toutes les 60 secondes quand l'application est visible, au
  retour sur la fenêtre, après une réponse de Coloc ou une exécution de Planifier, et avec
  **Actualiser**. La dernière valeur connue est gardée sur le PC (`fsp-quota:cache`) pour
  s'afficher tout de suite au démarrage.
- **Données** : FS Plus lit `GET https://api.francestudent.org/user/usage` et
  `GET /user/rate-limit-credits` avec le jeton de la session de l'application, comme les Colocs.
  Rien n'est envoyé ailleurs. Lecture seule : FS Plus affiche le quota, il ne l'augmente pas.
- **Quand le quota n'est pas disponible** : la pastille affiche `—` et une info-bulle « Quota
  indisponible ». Le quota quotidien se réinitialise à 5 h (heure de Paris) ; les modèles
  Mistral ne comptent pas dans le budget chat.

Limites connues de cette release candidate : le **Compagnon** reste indisponible sur macOS ; la
version macOS n'est pas notariée (clic droit puis **Ouvrir** au premier lancement) ; il n'y a pas de
lancement d'une tâche **Planifier** par le planificateur du système quand l'application est
fermée ; le **Terminal** Work et les commandes de l'IA ne sont pas interactifs ; l'onglet
**Browse** n'existe pas sur Mac ; une modification de fichier par l'IA n'affiche pas de diff à
valider avant de s'appliquer ; les apps MCP « Prochainement » (Microsoft 365) ne sont pas encore
connectables et on ne peut pas autoriser ou bloquer un outil précis d'un serveur MCP ; l'indicateur
**Quota d'usage** dépend de l'API FranceStudent IA et reste en lecture seule (il ne change pas les
limites du compte).

## Questions fréquentes

<details>
<summary><b>Comment voir mon quota d'usage ?</b></summary><br>

La pastille **Quota** de la barre du haut est visible sur toutes les pages (Chat, Work, Colocs,
Planifier). Elle affiche le pourcentage utilisé du budget chat quotidien (24 h) avec un anneau de
progression : couleur normale, orange à partir de 70 % utilisé, rouge à partir de 90 %. Clique
dessus pour ouvrir **Utilisation et limites** : budget chat avec sa barre et le temps avant la
remise à zéro, autres limites (transcription audio en texte, invitations récompensées, appels
API, génération d'images, limites par modèle...), boosts de limites et heure de dernière mise à
jour. **Actualiser** relit le quota tout de suite et **Réglages** ouvre la page **Utilisation** des
réglages de l'application. Le quota est aussi relu tout seul toutes les 60 secondes quand
l'application est visible, après une réponse de Coloc ou une exécution de Planifier. FS Plus
utilise la session de l'application et ne fait que lire ces chiffres : il n'augmente pas les
limites. Le quota quotidien se réinitialise à 5 h (heure de Paris) et les modèles Mistral ne
comptent pas dans le budget chat. Si l'API ne répond pas et qu'aucune valeur n'est encore connue, la pastille affiche
`—` avec « Quota indisponible » ; sinon la dernière valeur connue reste affichée en attendant.
</details>

<details>
<summary><b>Comment utiliser un serveur MCP local (Blender, Roblox Studio...) ?</b></summary><br>

FS Plus branche lui-même les serveurs MCP installés sur ton PC dans les outils de l'IA, sans serveur
public ni tunnel. Il faut que les outils de l'ordinateur soient activés dans l'application
(**Paramètres > Ordinateur**, avec un dossier de travail), comme pour le contrôle du PC.

FS Plus a son propre fichier de serveurs : `%LOCALAPPDATA%\FS Plus\mcp.json` sur Windows
(`~/Library/Application Support/FS Plus/mcp.json` sur Mac). Il est créé au premier lancement avec
les serveurs détectés : **Roblox Studio** (son fichier `mcp.bat` sur Windows, `StudioMCP` sur Mac,
installé avec Roblox Studio) et **Blender** (le serveur MCP de Blender installé dans
`%LOCALAPPDATA%\FS Plus\mcp\blender`).

**Roblox Studio :** dans **Paramètres > MCP**, le bloc **Serveurs locaux** commence par une carte
**Roblox Studio** (badge FS PLUS) dédiée. Si Roblox Studio est installé, le bouton **Connecter**
enregistre tout seul le serveur dans `mcp.json` et vérifie la connexion. La carte montre l'état en
direct, mis à jour tant que les réglages sont ouverts :

- **Connecté · nom du projet** (vert) : l'IA peut travailler dans le projet ouvert.
- **Studio ouvert · aucun projet** : Roblox Studio est joint, mais sur la page d'accueil. Ouvre un
  projet, ou demande à l'IA d'en ouvrir un (`open_place`).
- **En attente de Roblox Studio** : la carte donne les étapes. Ouvre Roblox Studio, clique en haut à
  droite sur **Assistant**, puis sur **… > Manage MCP Servers** (ou **Settings > MCP Servers**), et
  active **Enable Studio as MCP server**. FS Plus se connecte tout seul dès que c'est activé.
- **Roblox Studio introuvable** : le serveur MCP de Roblox Studio manque (`mcp.bat` sur Windows,
  `StudioMCP` sur Mac). Mets Roblox Studio à jour, puis rouvre-le.

Le bouton **Retirer** (avec confirmation) enlève `Roblox_Studio` de `mcp.json`. Dans une
conversation, l'IA commence par `fsmcp call Roblox_Studio list_roblox_studios '{}'`, puis passe
l'`id` du Studio dans `studio_id` à chaque outil Roblox ; si aucun Studio n'est listé, elle te dit
quoi activer dans Studio.

Pour ajouter ou retirer un serveur sans ouvrir le fichier, va dans **Paramètres > MCP** : le bloc
**Serveurs locaux** présente les serveurs du fichier en cartes compactes, avec un nom lisible
(Blender, GitHub...) et une étiquette **Commande** ou **URL**. Le bouton **+** ouvre
un formulaire (nom, commande et arguments un par ligne, ou URL locale). Un serveur se retire avec son bouton corbeille,
qui demande confirmation. Tu peux aussi ajouter d'autres serveurs dans ce fichier à la main :

```json
{
  "mcpServers": {
    "mon-serveur": { "command": "C:\\Tools\\mon-serveur.exe", "args": ["--stdio"] },
    "serveur-http": { "url": "http://127.0.0.1:3001/mcp" }
  }
}
```

`command` et `args` lancent un serveur sur le PC ; `url` joint un serveur HTTP local (Streamable
HTTP, sur `127.0.0.1`, `localhost` ou `::1` seulement). Après un ajout, un retrait ou une
modification du fichier, le serveur est relancé au prochain appel de l'IA. Dans une conversation,
l'IA voit les serveurs disponibles et appelle leurs outils quand ta
demande en a besoin (pour un outil qui prend un seul texte, comme du code Python pour Blender, elle
affiche le code directement après `fsmcp call`, sans JSON). Rien n'est exposé sur Internet, sauf le
MCP GitHub (voir ci-dessous).

Chaque carte de serveur local a un bouton **Tester** : il lance `fsmcp tools <serveur>` et affiche
le résultat (serveur prêt ou erreur). La carte **Roblox Studio** n'a pas ce bouton : elle affiche
l'état de la connexion en direct et ses boutons **Connecter** et **Retirer** (voir la FAQ plus bas).
Sous les serveurs, le **Journal des appels** montre les 30
derniers appels `fsmcp` (heure, OK ou Échec, commande, début de la sortie) ; **Vider** l'efface. Le
journal reste sur le PC (`fsp-mcp:journal`), sans argument complet ni réponse entière. Dans une
conversation, l'IA peut aussi utiliser `fsmcp find <mot>` (chercher un outil dans tous les
serveurs), `fsmcp ping <serveur>` (temps de réponse), `fsmcp restart <serveur>` (relancer une
session bloquée), `fsmcp tools <serveur> <mot>` (filtrer les outils) et `fsmcp list --json` ;
`fsmcp help` les détaille.

**GitHub :** dans **Paramètres > MCP**, la ligne **GitHub** de la section Apps a un bouton
**Connecter** propre à FS Plus (le bouton désactivé de l'application est remplacé). Clique dessus :
ton navigateur s'ouvre sur la page d'autorisation GitHub ; connecte-toi et autorise GitHub.
Aucun jeton à créer ni à coller. FS Plus installe le serveur MCP GitHub officiel dans
`%LOCALAPPDATA%\FS Plus\mcp\github` (téléchargé depuis GitHub) et l'ajoute à `mcp.json` sous le nom
`github`, sans jeton dans le fichier. La ligne affiche **Connecté** avec ton compte et l'IA voit les
outils GitHub (dépôts, issues, pull requests...) avec `fsmcp`. FS Plus garde ton autorisation dans
son dossier (`%LOCALAPPDATA%\FS Plus\github.json`, `~/Library/Application Support/FS Plus/github.json`)
et la renouvelle toute seule : tu restes connecté après un redémarrage de l'application, sans
réautoriser. La ligne n'indique **À reconnecter** que si l'autorisation a été révoquée ou a expiré
(clique alors sur **Reconnecter**). **Déconnecter** retire le serveur, le compte et les jetons.
Seul ce serveur parle à GitHub (`github.com` et `api.github.com`).

**Apps (32 apps, dont Canva, Notion, Figma, Sentry, Stripe, Atlassian, GitLab, Cloudflare...) :**
dans **Paramètres > MCP**, la section Apps présente ces apps dans une grille compacte de cartes,
avec un bouton **Connecter** propre à FS Plus (la ligne Notion de l'application est reprise, les
apps connectées passent en premier). Une barre **Rechercher une app…**, des filtres par catégorie
(**Toutes**, **Connectées**, **Travail**, **Développement**, **Création**, **Finance & web**) et un
compteur (nombre d'apps et de connectées) aident à s'y retrouver ; un seul badge **FS PLUS** est
affiché dans la barre et les lignes **Prochainement** de l'application (Microsoft 365 et l'ancienne
ligne Atlassian en double) sont masquées. Liste complète : Airtable, Atlassian (Jira, Confluence),
Canva, ClickUp, Cloudflare, Datadog, Dropbox, Exa, Figma, Gamma, GitLab, Grafana, Granola, Intercom,
Linear, Miro, monday.com, Neon, Netlify, Notion, PayPal, PostHog, Postman, Resend, Sentry, Stripe,
Supabase, Tavily, Todoist, Vercel, Webflow, Zapier. Clique sur **Connecter** : ton navigateur
s'ouvre sur la page d'autorisation de l'app ; connecte-toi et autorise FS Plus. Aucun jeton à
créer ni à coller. La ligne affiche **Connecté** et l'IA voit les outils de l'app (designs Canva
et Figma, pages Notion, tickets Linear et Jira, dépôts GitLab, paiements Stripe et PayPal, tâches
Todoist et monday.com...) avec `fsmcp`, comme les serveurs locaux. FS Plus garde l'autorisation
dans son dossier (`%LOCALAPPDATA%\FS Plus\oauth\<app>.json`,
`~/Library/Application Support/FS Plus/oauth/` sur Mac) ; elle se rafraîchit toute seule, donc pas
besoin de te reconnecter à chaque lancement. Le serveur de l'app est ajouté à `mcp.json` avec son
adresse et le nom de l'app, sans jeton dedans (`"canva": { "url": "https://mcp.canva.com/mcp",
"oauth": "canva" }`). **Déconnecter** retire le serveur de `mcp.json` et efface l'autorisation.
Si l'app refuse la connexion ou si l'autorisation n'est plus valable, un message clair s'affiche :
clique sur **Déconnecter** puis **Connecter** pour réautoriser. Pour Figma, FS Plus s'enregistre
avec l'identité publique de Visual Studio Code, seule acceptée par le catalogue MCP de Figma.
</details>

<details>
<summary><b>Comment marche le marketplace de skills ?</b></summary><br>

Ouvre **Skills** dans la barre latérale : sous les onglets **Mes skills** et **Partagés avec moi**,
un bloc **Marketplace** (badge FS PLUS) liste 15 skills prêts à l'emploi (dont Lettre de motivation, Plan d'exposé et Rapport de stage). Filtre-les par catégorie
(Révisions, Rédaction, Méthode, Langues, Sciences, Organisation) ou masque le bloc avec **Masquer**
(il reste mémorisé). Le bouton **Ajouter** crée le skill dans ton compte FranceStudent, comme si tu
l'avais importé toi-même : il apparaît dans **Mes skills**, il est activé pour le chat et l'IA
l'utilise quand ta demande correspond à sa description. Tu peux aussi l'appeler avec sa mention :
`$Fiche-de-révision`, `$Tuteur-maths`, `$Plan-de-devoirs`... (le nom du skill avec des tirets à la
place des espaces). Le bouton devient **Ajouté** pour les skills déjà présents dans ton compte.
Pour retirer un skill, supprime-le depuis **Mes skills** dans l'application. FS Plus embarque le
catalogue et utilise seulement la session de l'application pour parler à FranceStudent
(`api.francestudent.org`) ; aucun jeton n'est créé ni stocké. L'étoile de chaque carte ajoute le
skill aux **favoris** (mémorisés) et la puce **★ Favoris** n'affiche qu'eux ; le sélecteur trie par
nom, plugin ou favoris, les pastilles des marketplaces affichent le nombre de skills, et
**Copier le lien** / **Vider le cache** copient l'adresse GitHub du marketplace ou forcent son
rechargement.

**Marketplaces Anthropic et personnalisés.** Au-dessus du catalogue FS Plus, une rangée de
pastilles choisit la source : **FS Plus**, **Anthropic Skills** (`anthropics/skills`),
**Anthropic Travail** (`anthropics/knowledge-work-plugins`) ou **Anthropic Plugins**
(`anthropics/claude-plugins-official`). FS Plus lit le fichier `.claude-plugin/marketplace.json`
de ces dépôts (le format des marketplaces Claude Code) et liste les skills qu'ils contiennent,
avec un nom lisible, leur description d'origine (en anglais), un filtre par plugin et une
recherche. Pour un autre dépôt, clique sur **+ Ajouter** et donne un dépôt GitHub (`owner/repo`)
ou son lien : le marketplace est gardé sur ton PC et se retire avec **×**. **Ajouter** envoie le
`SKILL.md` du skill et ses fichiers annexes (references, scripts, assets...) dans un ZIP à
FranceStudent, comme le constructeur de skills de l'application ; le skill arrive dans **Mes
skills** et s'appelle avec `$Nom-du-skill`. Si les annexes dépassent 140 fichiers ou 6 Mo, seul
le `SKILL.md` est envoyé (un message le signale). Les plugins hébergés sur un autre dépôt ou sans
skill ne sont pas listés, seuls les dépôts GitHub sont acceptés, et les commandes, agents, hooks
et serveurs MCP d'un plugin Claude ne sont pas installés. Les marketplaces tiers sont du contenu
externe non vérifié par FS Plus ; aucun jeton n'est envoyé à GitHub (lectures publiques
seulement).
</details>

<details>
<summary><b>Comment marche le Compagnon ?</b></summary><br>

Sous Windows, FS Plus pose un petit personnage sur le bureau : une fenêtre transparente, toujours
au-dessus des autres fenêtres, qui laisse passer les clics partout ailleurs. Le personnage est l'un
des 60 pets de FranceStudent IA : Ours, Lapin, Chat, Dinosaure, Renard, Pingouin, Chevalier, Robot
facteur... Tous les personnages de l'application peuvent devenir le compagnon. Clique sur le bouton
**patte** dans la barre du haut pour choisir le personnage (grille avec aperçus, recherche,
catégories Tous, Animaux, Personnages, Robots et objets), régler sa **taille** (64 à 280 px),
afficher ou couper les **bulles d'activité**, le renvoyer à sa place ou l'afficher / le masquer.
**Tester** montre une bulle et une réaction d'exemple, **Réinitialiser** remet les réglages par
défaut (Ours, 120 px, bulles).
Le compagnon est affiché par défaut.

Il suit l'activité réelle de l'IA dans l'application : au repos il cligne des yeux et regarde vers
la souris ; quand l'IA réfléchit puis travaille, il s'anime avec une bulle « Réfléchit… » puis
« Au travail… » ; à la fin d'une réponse il rebondit avec « Prêt » ; en cas d'erreur il secoue la
tête avec « Bloqué : une erreur est survenue. ». Une pièce jointe envoie un cœur, une action un
clin d'œil. Il réagit aussi à la fin d'une tâche **Planifier** et aux réponses des **Colocs**
(« Prêt » si ça a réussi, « Bloqué » sinon). Un clic gauche lui fait une petite réaction (cœur, étincelles, ravi ; 4 clics rapides
l'étourdissent). Glisse-le pour le placer où tu veux, sa place est retenue. Un clic droit ouvre son
menu : **Choisir un personnage…**, **Masquer le compagnon**, **Projet d'origine (leo51500)**.

Le Compagnon est inspiré et adapté du projet open source
[Compagnon France Student IA (non officiel)](https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel)
de **leo51500**. Rien à installer en plus : pas de Python, tout est intégré à FS Plus. Les dessins
restent ceux des pets de l'application, chargés depuis ton PC ; FS Plus n'héberge aucune image et
rien d'autre n'est envoyé à FranceStudent (seule la liste `GET /user/pets` est lue avec la session
de l'application pour afficher les personnages de ton compte). Les réglages restent sur ton PC.
Disponible sur Windows pour l'instant, pas sur macOS.
</details>

<details>
<summary><b>Windows ou mon antivirus affiche une alerte, est-ce normal ?</b></summary><br>

C'est possible : l'installateur n'a pas de certificat payant, et la façon dont l'addon se branche sur
l'application peut être signalée par un antivirus. Ne contourne pas l'alerte les yeux fermés. Compare
d'abord l'empreinte de ton fichier à celle de la page de la version :

```powershell
Get-FileHash .\FS-Plus-Setup.exe
```

Tu peux aussi lire le code et [compiler l'addon toi-même](CONTRIBUTING.md).
</details>

<details>
<summary><b>FS Plus n'apparaît pas, ou l'application demande une mise à jour à chaque ouverture</b></summary><br>

Tu ouvres sans doute l'ancienne application, **FranceStudent GPT**. Ouvre **FranceStudent IA** depuis le
menu Démarrer, ou relance `FS-Plus-Setup.exe` : il propose de corriger l'ancien raccourci.
</details>

<details>
<summary><b>FS Plus voit-il mes conversations ?</b></summary><br>

L'addon s'exécute dans la page de l'application, mais il n'enregistre pas tes conversations et ne les
envoie nulle part ailleurs. Quand le contrôle du PC est allumé (ou que des serveurs MCP locaux sont
branchés), il écrit ses consignes dans tes **Instructions personnalisées** (Paramètres >
Personnalisation, bloc `<fsplus>` mis à jour tout seul, retiré quand il n'y a plus ni contrôle du PC
ni serveur MCP), joint les captures à la conversation et utilise pour cela la session de
l'application, seulement avec France Student. Tes messages restent sans consigne, et les anciennes
conversations qui en gardaient une s'affichent sans ce bloc. Le code est public pour que chacun
puisse le vérifier.
</details>

<details>
<summary><b>Que fait-il sur Internet ?</b></summary><br>

Il cherche si une nouvelle version existe, sur GitHub. Cette recherche se coupe dans
**Paramètres > Apparence > FS Plus**. Si le contrôle du PC est allumé, il envoie aussi les captures
demandées par l'IA à France Student.
</details>

<details>
<summary><b>Pourquoi capture-t-il les fenêtres derrière l'application ?</b></summary><br>

Pour dessiner l'effet de verre. Il capture jusqu'à 4 fenêtres et, si un fond d'écran animé tourne
(Wallpaper Engine, Lively...), ce fond en plus, pour le refléter en direct. Les images restent sur ta
carte graphique, elles ne sont ni enregistrées ni envoyées. Si tu coupes Liquid Glass, la capture
s'arrête.
</details>

<details>
<summary><b>L'application ne s'ouvre plus correctement, que faire ?</b></summary><br>

Après trois démarrages ratés, FS Plus se désactive tout seul. Tu peux aussi le désinstaller avec
`FS-Plus-Setup.exe`, puis [signaler le problème](../../issues/new/choose).
</details>

## Participer

Une idée ou un bug ? [Ouvre un ticket](../../issues/new/choose). Pour le code, tout est dans
[CONTRIBUTING.md](CONTRIBUTING.md).

## Crédits

- **Compagnon de bureau** : idée et projet d'origine
  [Compagnon France Student IA (non officiel)](https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel)
  de **leo51500**. FS Plus en reprend le principe (un personnage sur le bureau qui suit l'activité de
  l'IA) et l'adapte avec les pets de FranceStudent IA ; le code d'origine n'est pas copié. Projet
  indépendant et non officiel : FS Plus n'est pas affilié à leo51500, ni à Anthropic, OpenAI,
  Mistral AI ou les développeurs de France Student IA.
- **Colocs et OpenMausBot** : portage réel et adapté d'[OpenMausBot](https://github.com/milind-soni/OpenMausBot)
  (Apache License 2.0, Copyright 2026 Supamaus Software Private Limited et contributeurs) : Colocs
  Chief of Staff, les 18 bots prêts à l'emploi (`src/lib/ready-bots.ts`) traduits et adaptés, trois
  modèles propres à FS Plus (Révisions, Emploi, Budget), et les idées du menu de modèles par bot,
  des conversations multiples, de la mémoire et des approbations. Les fichiers sources repris sont conservés dans `vendor/openmausbot/upstream/`
  avec la licence et la notice d'origine (`vendor/openmausbot/LICENSE`, `NOTICE`) ; le runtime est
  réécrit nativement dans FS Plus et branché sur FranceStudent IA, sans serveur ni logiciel
  OpenMausBot lancé. Projet indépendant, sans affiliation avec Supamaus Software Private Limited.
- **Dessins des pets** : ceux de l'application FranceStudent IA. Galerie pets-v2 :
  [page-mascot](https://github.com/nilbuild/page-mascot) de Kamran Ahmed (MIT). Pets hérités
  (apupepe, claude-pixel, codix, dario, goblin-lp, luoxiaohei2d, mini-elon, mini-sama) : voir
  `pets-v2/README.md` dans l'application. FS Plus n'héberge ni ne redistribue ces images.

## Licence

[MIT](LICENSE). Le dossier `vendor/openmausbot/` contient la licence Apache 2.0, la notice
d'OpenMausBot et les sources reprises (`upstream/`), dont les Colocs sont le portage
adapté (voir `vendor/openmausbot/PORT.md`).
Les formules de réfraction viennent de
[LiquidGlass](https://github.com/ybouane/liquidglass) de ybouane (MIT).
FranceStudent IA appartient à France Student et n'est pas inclus dans ce dépôt.
