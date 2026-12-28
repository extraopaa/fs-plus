# OpenMausBot dans FS Plus : les Colocs

Les **Colocs** de FS Plus (bouton **Colocs** de la barre du haut) sont le portage réel et adapté
d'**OpenMausBot** (https://github.com/milind-soni/OpenMausBot), projet open source sous
**Apache License 2.0** (Copyright 2026 Supamaus Software Private Limited et les contributeurs
d'OpenMausBot). Les sources reprises viennent du dépôt amont au commit
`1aa6f5fc2855e8fad4aafe66b96208a261b2a83d` (2026-12-28).

## Sources reprises (dossier `upstream/`)

| Fichier amont | Copie locale | Rôle dans le portage |
|---|---|---|
| `src/lib/ready-bots.ts` | `upstream/ready-bots.ts` | Les 18 bots prêts à l'emploi (`READY_BOTS`) : identifiants, catégories, noms, rôles, descriptions, personnalité (`soul`), exemples de questions, apps et notes. |
| `packages/phone-protocol/src/default-bot.ts` et `server/default-bot.ts` | `upstream/default-bot.ts`, `upstream/server-default-bot.ts` | Le bot par défaut d'OpenMausBot (renommé Colocs dans FS Plus) et sa fiche de présentation. |
| `server/chief-of-staff.ts` | `upstream/chief-of-staff.ts` | Le rôle de Chief of Staff : point de contact unique, coordination de l'équipe de bots. |
| `src/lib/simple-model-menu.ts` | `upstream/simple-model-menu.ts` | Le principe du choix du modèle par bot et du changement de modèle en cours de conversation. |

La licence Apache 2.0 et la notice d'origine sont conservées dans `LICENSE` et `NOTICE` (dossier
parent). Ces fichiers servent de référence de portage ; les textes adaptés en français vivent dans
`loader/src/work/colocs-core.js`. Le dossier `enterprise/` de l'amont, sous une autre licence,
n'est pas utilisé.

## Ce qui est repris et adapté

- **Colocs Chief of Staff** : coloc vedette intégré (couronne, en tête de liste, non
  supprimable), créé automatiquement au premier lancement. Ses instructions sont adaptées de
  l'amont : il est le point de contact de l'utilisateur, connaît l'équipe et oriente vers le bon
  Coloc.
- **Les 18 bots prêts à l'emploi** : Assistant, Inbox, Scout, Dev, Watch, Buzz, Ops, Quill, Nib,
  Vera, Sigma, Minutes, Atlas, Sage, Echo, Lens, Coach et Fern. Chaque bot reprend l'identifiant,
  le nom, la catégorie, le rôle, la description, la personnalité (`soul`) et les exemples de
  questions de `ready-bots.ts`, traduits et adaptés en français. Catégories : Quotidien, Travail,
  Rédaction, Design, Vente, Perso. La modale **Nouveau** permet de partir de l'un d'eux, de
  filtrer par catégorie et de tout modifier ; **Créer l'équipe complète** ajoute Scout, Quill,
  Vera, Dev et Ops en plus de Colocs. S'y ajoutent 3 modèles propres à FS Plus (`revisions`,
  `emploi`, `budget`), soit 21 modèles au total ; ils ne viennent pas d'OpenMausBot.
- **Ajouts propres à FS Plus** : conversations de groupe (2 à 12 Colocs répondent ensemble dans un
  même fil, en texte seul), pièces jointes, export Markdown des conversations, import/export d'un
  profil de Coloc en JSON, modification d'un message et régénération d'une réponse, recherche
  globale, épinglage et archivage des conversations, gestionnaire des mémoires et notification
  système des réponses arrivées en arrière-plan.
- **Choix du modèle par bot** : chaque Coloc a son propre modèle FranceStudent IA, pris parmi les
  14 modèles de l'application (OpenAI, Anthropic, Autres) ou « Modèle de l'application ». Le menu
  est dans l'en-tête du Coloc et dans la modale créer/éditer ; le changement s'applique au message
  suivant, même en cours de conversation. Les modèles sans outils (Ministral 3 14B), comme dans
  l'app officielle, répondent en texte seul.
- **Conversations multiples par bot** : comme l'amont, chaque Coloc garde plusieurs fils séparés
  (nouvelle conversation, bascule, suppression, titre tiré du premier message). L'ancienne clé
  locale `fsp-colocs:chats` est migrée automatiquement.
- **Mémoire par bot** : champ modifiable dans la modale, mémoire injectée dans chaque prompt et
  fait durable retenu par l'agent (voir plus bas la ligne `[memoire]`).
- **Approbations** : **Refuser / Autoriser / Toujours autoriser** avant toute modification de
  fichier ou commande, autorisations mémorisées par Coloc (toutes les modifications de fichiers,
  chaque commande exacte séparément), réglage **Demander avant d'agir / Accès complet** et
  réinitialisation des autorisations.
- **Délégation** : confier une question à un autre Coloc avec son propre modèle, sa mémoire et ses
  instructions ; sa réponse s'affiche dans la conversation (carte « Colocs → Scout ») et entre
  dans l'historique.

## Différences et limites par rapport à l'amont

- **Aucun serveur Node ni Electron embarqué** : le runtime est réécrit nativement dans le script de
  la page de FS Plus (`loader/src/work/colocs.js` et `colocs-core.js`) et branché sur l'API
  **FranceStudent IA** avec la session de l'utilisateur. Aucun logiciel OpenMausBot n'est lancé.
- **Six outils fixes seulement** : l'API FranceStudent IA n'accepte que `list_directory`,
  `read_file`, `search_files`, `edit_file`, `write_file` et `run_command` (et aucun outil
  personnalisé). Les outils fichiers passent par `desktop_tools_run` et les commandes par le canal
  natif `fsplus:work`.
- **Mémoire par marqueur** : faute d'outil `remember`, l'agent retient un fait durable en terminant
  sa réponse par une ligne `[memoire] ...`. Le script retire cette ligne de l'affichage, puis
  l'ajoute à la mémoire du Coloc (dédupliquée, 4000 caractères au plus).
- **Délégation par action visible** : faute d'outil `ask_coloc`, la délégation passe par le bouton
  **Déléguer** de la barre de saisie (choix du Coloc, streaming de la réponse, arrêt possible) au
  lieu d'un appel d'outil déclenché par le modèle.
- **Pas de rooms au sens de l'amont** (les groupes de FS Plus sont un ajout propre, en texte
  seul), pas de vocal, pas d'appels téléphoniques, pas de navigateur intégré, pas de connecteurs
  externes (Gmail, Notion, réseaux sociaux...), pas de bot par téléphone, et les tâches planifiées
  de l'amont ne sont pas portées dans les Colocs (FS Plus a son propre onglet **Planifier**,
  séparé) : ces fonctions de l'amont ne sont pas portées.
- Dans FS Plus, le bot par défaut repris d'OpenMausBot s'appelle **Colocs** ; l'attribution à
  OpenMausBot (Apache 2.0) reste claire dans l'interface et la documentation. Les textes sont
  adaptés en français et l'interface est propre à FS Plus. Projet indépendant, sans affiliation
  avec Supamaus Software Private Limited ni avec les auteurs d'OpenMausBot.
