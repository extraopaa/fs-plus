# OpenMausBot dans FS Plus : les Colocs

Les **Colocs** sont le portage natif, dans FS Plus, des idées et composants d'**OpenMausBot**
(https://github.com/milind-soni/OpenMausBot), projet open source sous **Apache License 2.0**
(Copyright 2026 Supamaus Software Private Limited et les contributeurs d'OpenMausBot).

Pistes reprises et réécrites pour FS Plus :

- un roster d'agents présentés comme des contacts (avatar, couleur, rôle, personnalité) ;
- un profil par agent (prénom, rôle, instructions permanentes, outils autorisés) ;
- des presets de rôles et la création d'une équipe complète en un clic ;
- un courtier de permissions : l'agent demande **Autoriser / Refuser** avant toute modification de
  fichier ou commande ;
- des réponses en streaming avec des puces d'activité pour chaque outil utilisé ;
- des conversations conservées localement, sur ce PC.

## Différences avec l'amont

- **Aucun serveur Node ni Electron embarqué** : le runtime est réécrit nativement dans le script de
  la page de FS Plus (`loader/src/work/colocs.js` et `colocs-core.js`) et branché sur l'API
  **FranceStudent IA** avec la session de l'utilisateur.
- Les agents utilisent les outils déjà présents dans FS Plus (fichiers, commandes masquées) au lieu
  des CLI `claude` / `codex` ou de machines virtuelles.
- Le nom, l'interface et les textes sont propres à FS Plus : **Colocs**. La licence Apache 2.0
  n'accorde aucun droit sur les marques OpenMausBot / MausBot ni sur leur mascotte.
- Aucune affiliation avec Supamaus Software Private Limited ni avec les auteurs d'OpenMausBot.

La licence et la notice d'origine d'OpenMausBot sont conservées dans ce dossier (`LICENSE`,
`NOTICE`). Le fichier `enterprise/` de l'amont, sous une autre licence, n'est pas utilisé.
