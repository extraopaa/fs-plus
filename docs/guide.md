# Guide d’utilisation

[← Accueil](../README.md) · [Fonctionnalités](fonctionnalites.md) · [FAQ](faq.md)

**Dans ce guide :** [Contrôle du PC](#laisser-lia-contrôler-le-pc) · [Work](#le-mode-work) · [Colocs](#colocs-agents-ia-portage-dopenmausbot) · [Planifier](#planifier--des-tâches-planifiées-pour-colocs) · [Palette et sauvegarde](#palette-aide-sauvegarde-et-mode-économie)

## Laisser l'IA contrôler le PC

FS Plus suffit, il n'y a rien d'autre à installer.

1. Dans **Paramètres > Ordinateur**, active les outils, choisis un dossier de travail et ne désactive
   pas les commandes.
2. Dans **Paramètres > Contrôle du PC**, allume l'interrupteur et accepte.
3. Ouvre une nouvelle conversation avec un modèle **Claude ou GPT**, puis demande par exemple
   « Ouvre Paint et dessine une maison ».

FS Plus n'écrit rien dans tes instructions personnalisées : il ajoute une consigne d'une ligne au
premier message de chaque conversation, puis aux messages qui parlent du PC ou d'un serveur MCP
local, ou quand la consigne change (par exemple Roblox Studio connecté plus tard). La même consigne
n'est jamais répétée. L'IA sait ainsi utiliser le PC même si ta demande est vague.

L'IA a son propre pointeur : une flèche bleue entourée d'un anneau fin, visible à l'écran et dans ses captures. Elle ne déplace jamais ta souris : tu peux continuer à utiliser la tienne en même temps. Une pilule sombre « L'IA contrôle ton PC » (rappelant qu'Échap deux fois arrête tout) s'affiche en haut de l'écran pendant que l'IA travaille ; son bouton **Arrêter** coupe tout de suite le contrôle.
**Échap deux fois de suite arrête tout**, tant que le contrôle est activé, même entre deux actions.

Dans les applications Windows modernes (Calculatrice, Paramètres...), les clics et le défilement passent par l'accessibilité ; le glisser n'y est pas disponible (utilise les touches à la place).

Dans **Paramètres > Contrôle du PC**, l'option « Demander avant chaque action » fait valider chaque action par l'IA dans une fenêtre du système. Sans elle, l'IA agit sans demander d'accord à chaque étape, même si l'application demande d'habitude de valider les commandes. Elle peut se tromper ou se laisser influencer par un texte affiché à l'écran.
> Reste devant ton PC et ferme ce qui est privé : elle voit tout l'écran.

- Les captures sont envoyées à France Student et au fournisseur du modèle. Elles sont enregistrées dans
  tes fichiers France Student, puis supprimées dès que l'IA a fini son tour (et au plus tard après un jour).
- Chaque commande compte comme un message dans ta limite du jour, et une réponse en contient 30 au plus.
- Sur Windows, pour économiser les tokens, les actions n'envoient pas de capture : l'IA ajoute une ligne `screenshot` ou `zoom` dans la même commande seulement quand elle a besoin de voir l'écran, et vérifie d'abord avec les commandes texte (`elements`, `read`, `waitfor`). Les captures font 1024 px au plus grand côté (le zoom garde plus de détail) et ne listent plus les fenêtres ouvertes : `windows` les liste à la demande, sans image. Sur Mac, chaque commande envoie encore une capture.
- FS Plus refuse d'écrire ou de cliquer dans les terminaux, la fenêtre Exécuter et l'éditeur du registre. Il refuse aussi de taper ou coller dans un champ de mot de passe : demande-le à l'utilisateur.
- Commandes utiles : `zoom x y w h` (voir une zone en plus grand), `paste "texte"` (coller un texte long ou accentué), `move x y` (survoler), `wait stable` (attendre que l'écran ne change plus), `windows` (lister les fenêtres ouvertes), `screens` (lister les écrans numérotés : taille, position, principal, sélectionné) et `journal [n]` (les 20 dernières actions de l'IA, 50 au plus, avec le nom de l'action et `done` ou `refused`, sans le texte tapé ni le titre des fenêtres). `screenshot N` choisit un écran et le garde pour les actions suivantes (coordonnées et clics). `fsplus help` donne la liste complète et `fsplus help <commande>` le détail d'une commande. `fsplus version` donne la version, `fsplus info` résume la fenêtre active, le pointeur de l'IA et les écrans, `fsplus elements [mot]` filtre les boutons et champs par nom, `fsplus windows [n] [mot]` choisit le nombre de fenêtres et filtre par titre, `fsplus zoom reset` annule le zoom et `fsplus journal clear` vide le journal.
- **Les commandes de l'IA tournent en arrière-plan** : quand FS Plus est actif, les commandes lancées par `run_command` s'exécutent sans fenêtre de terminal, donc sans bascule de fenêtre (plus d'alt+tab). Les commandes `fsplus …` du contrôle du PC et `fsmcp …` des MCP locaux fonctionnent comme avant. Une commande qui attend une saisie clavier ou qui reste ouverte (par exemple un serveur) n'est pas adaptée : elle tourne jusqu'au délai (120 s par défaut, 600 s au plus) puis elle est arrêtée.

## Le mode Work

Garde une copie de ton travail avant de laisser l'IA modifier des fichiers.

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

Limites : sur Mac, l'onglet **Browse** n'existe pas encore ; le **Terminal** et les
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

Limites connues : le **Compagnon** reste indisponible sur macOS ; la
version macOS n'est pas notariée (clic droit puis **Ouvrir** au premier lancement) ; il n'y a pas de
lancement d'une tâche **Planifier** par le planificateur du système quand l'application est
fermée ; le **Terminal** Work et les commandes de l'IA ne sont pas interactifs ; l'onglet
**Browse** n'existe pas sur Mac ; une modification de fichier par l'IA n'affiche pas de diff à
valider avant de s'appliquer ; les apps MCP « Prochainement » (Microsoft 365) ne sont pas encore
connectables et on ne peut pas autoriser ou bloquer un outil précis d'un serveur MCP ; l'indicateur
**Quota d'usage** dépend de l'API FranceStudent IA et reste en lecture seule (il ne change pas les
limites du compte).
