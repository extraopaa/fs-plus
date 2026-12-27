# Sources OpenMausBot reprises

Ces fichiers sont copiés tels quels depuis le dépôt
[OpenMausBot](https://github.com/milind-soni/OpenMausBot), au commit
`1aa6f5fc2855e8fad4aafe66b96208a261b2a83d` (2026-12-28).

| Fichier | Chemin d'origine | Contenu |
|---|---|---|
| `ready-bots.ts` | `src/lib/ready-bots.ts` | Les 18 bots prêts à l'emploi (`READY_BOTS`) : id, catégorie, nom, rôle, description, personnalité, exemples de questions. |
| `default-bot.ts` | `packages/phone-protocol/src/default-bot.ts` | Le bot par défaut MausBot. |
| `server-default-bot.ts` | `server/default-bot.ts` | La fiche serveur du bot par défaut MausBot. |
| `chief-of-staff.ts` | `server/chief-of-staff.ts` | Le rôle de Chief of Staff et la coordination de l'équipe. |
| `simple-model-menu.ts` | `src/lib/simple-model-menu.ts` | Le menu de choix du modèle par bot. |

Ils sont conservés comme référence de portage, sous **Apache License 2.0** (voir `../LICENSE` et
`../NOTICE`). La version adaptée en français utilisée par FS Plus se trouve dans
`loader/src/work/colocs-core.js` ; les différences et limites du portage sont décrites dans
`../PORT.md`.
