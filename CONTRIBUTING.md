# Contribuer à FS Plus

[← Accueil](README.md) · [Aide](SUPPORT.md) · [Code de conduite](CODE_OF_CONDUCT.md)

Merci de contribuer ! Avant de commencer, cherche si un ticket existe déjà. Pour un bug, indique les versions et les étapes pour le reproduire, sans publier de données privées. Pour une modification importante, ouvre un ticket pour présenter ton idée.

**Sommaire :** [Fonctionnement](#fonctionnement) · [Compiler sur Windows](#compiler) · [Compiler sur macOS](#compiler-sur-macos) · [Publier](#publier-une-version) · [Signature](#signature-des-mises-à-jour)

## Fonctionnement

| Dossier | Rôle |
|---|---|
| `loader/` | `msimg32.dll`, chargé par l'application au démarrage. Transmet les appels au vrai composant Windows, se branche sur WebView2 et dessine le verre. |
| `glass/` | Partie affichée dans la page, écrite en Rust puis convertie en JavaScript, car la page interdit le WebAssembly. |
| `work-core/` | Socle du mode Work, partagé Windows/macOS : dossier de travail, fichiers, Git, sauvegardes/annulation, commandes et arrêt. |
| `setup/` | Installateur. |
| `mac/` | Version macOS : `fsplus.dylib`, chargé par `DYLD_INSERT_LIBRARIES` dans une copie re-signée de l'application, lanceur et application `FS Plus.app`. |
| `tools/` | Conversion, contrôle de la conversion et signature. |

### Boutons de fenêtre

`glass/src/chrome.rs` ajoute les boutons épingle, réduire, agrandir/restaurer et fermer
(`#lg-controls`) et la bande de déplacement en haut (`#lg-top`). Windows envoie l'état réel de la
fenêtre agrandie (`IsZoomed`) par le message `fsplus:maximized:1|0` (`loader/src/window.rs`, quand la
page est prête et à chaque changement de taille). La taille seule ne suffit pas : une fenêtre
normale qui occupe toute la zone de travail serait prise pour une fenêtre agrandie (icône
« restaurer » au lieu d'« agrandir »). L'attribut `html[data-maximized]` change l'icône, retire
l'arrondi du contour de la fenêtre et cache la bande de redimensionnement du haut. En verre, les
boutons gardent la même place (`top` et `right` à 8 px) dans une fenêtre normale et agrandie : ils
restent ainsi sur la ligne du bouton « + » de l'en-tête. Sur macOS, sans ce message, la taille de la
page sert de repli.

### Fenêtres de connexion OAuth (Windows)

Pour connecter un serveur MCP par OAuth (ElevenLabs, Notion, serveur personnalisé...), la page de
l'application appelle `window.open('about:blank', 'mcp-oauth', 'popup,...')`. Tauri refuse les
fenêtres contextuelles : `window.open` renvoie `null` (« Autorisez les fenêtres contextuelles pour
continuer. ») et Windows demande une application pour ouvrir le lien `about`. FS Plus reprend ces
fenêtres dans `loader/src/window.rs` (`NewWindowRequested`) et `loader/src/popup.rs` : il ouvre une
vraie fenêtre WebView2 avec l'environnement de l'application (`companion::get_env`), la donne à la
page par `SetNewWindow` (le `window.open` renvoie donc une fenêtre utilisable, avec `window.opener`)
et laisse l'autorisation se terminer dans cette fenêtre. `window.close()` dans la page de connexion
ferme la fenêtre ; un lien qui demanderait une autre fenêtre s'ouvre dans le navigateur habituel.
Seules les adresses `about:` sont reprises : les liens ordinaires ne changent pas.

### Consignes FS Plus (`loader/src/notes.js`)

Les consignes données à l'IA (contrôle du PC, serveurs MCP locaux) ne sont pas écrites dans les
instructions personnalisées du compte, que l'application envoie avec chaque message. Le bloc
`<fsplus>…</fsplus>` qu'y laissaient les anciennes versions est retiré au lancement (`GET` puis
`PATCH /user/instructions` avec le jeton `desktop_session`, texte personnel gardé, 5 réessais).
À la place, `loader/src/notes.js` (isolé par `guard("consignes")`, placé avant `pc.js` dans
`page.js` donc wrapper `fetch` le plus proche du réseau) ajoute une consigne d'une ligne
(« FS Plus : ton outil run_command peut lancer … », 5 noms de serveurs au plus) au message de
l'utilisateur, au moment de l'envoi : `POST /chats/stream` (`initialContent`, premier message) ou
`POST /chats/{uuid}/stream` (`content`, message suivant). Elle est toujours ajoutée au premier
message d'une conversation (même demande vague, pour que l'IA sache utiliser le PC dès le début),
et sur un message suivant si celui-ci parle du PC (mots de `PC_INTENT` : écran, souris, fenêtre,
ouvrir, clic, Paint...), s'il nomme un serveur MCP local (nom d'un serveur du pont
`fsplus:mcp-servers:{"servers": [...]}`) ou si la consigne a changé depuis la dernière reçue dans
cette conversation (serveur ajouté ou retiré, contrôle du PC activé...). Quand `Roblox_Studio` est
configuré, la consigne donne sa première commande (`fsmcp call Roblox_Studio list_roblox_studios
'{}'`) pour que l'IA voie tout de suite Roblox Studio ; `fsmcp help` reste le détail des commandes.
Rien n'est ajouté sans `clientTools` contenant `run_command`, quand ni le contrôle du PC n'est prêt
ni aucun serveur MCP local n'est configuré, ni quand la conversation a déjà la même consigne : la
liste `seen` garde pour chaque conversation l'empreinte FNV-1a de la consigne (`{id, sig}`,
`noteSig`), dans `localStorage`, clé `fsp-notes:chats`, 200 entrées au plus ; les anciens
identifiants seuls (versions précédentes) restent lus et ne comptent pas comme un changement (pas
de consigne sur un message ordinaire, mais la consigne à jour est ajoutée dès qu'un message parle
du PC ou d'un serveur). L'état vient des
messages du pont `fsplus:control:ready` (contrôle du PC prêt) et `fsplus:mcp-servers:…`. La
consigne est entre parenthèses (`(FS Plus : …)`), donc `stripChat`/`stripNotes` la retirent à
l'affichage quand l'application recharge un message (`GET /chats/{uuid}` : paragraphes finaux
`(FS Plus …)` et `(Des serveurs MCP …)`, plusieurs à la suite possibles, texte entre parenthèses du
message intact ; `Response` recopiée). Le détail des commandes et des règles est donné à l'IA
seulement quand elle en a besoin, par `fsplus help` et `fsmcp help`. Tests :
`node --test tools/notes.test.mjs`.

### MCP locaux

FS Plus donne à l'IA les serveurs MCP installés sur le PC (Blender, Roblox Studio...) sans serveur
public ni tunnel : l'IA lance `fsmcp …` avec run_command, comme `fsplus` pour le contrôle du PC.
La page (`loader/src/mcp.js`, isolé par `guard("mcp")`, placé avant le mode Work pour que ses droits
s'appliquent) intercepte `desktop_tools_run` quand `name` vaut `run_command` et que la commande
commence par `fsmcp`, envoie `fsplus:mcp:<numéro>|<commande>` au natif, puis renvoie la réponse
`{id, ok, text, image, mime}` (`fsplus:mcp:<json>`) à l'application ; une image est téléversée en
fichier du compte et jointe au message suivant comme pour le contrôle du PC. La consigne avec les
noms des serveurs est ajoutée par `notes.js` au message de l'utilisateur quand il nomme un serveur
MCP local (voir ci-dessus), pas dans les instructions personnalisées.

Tout est dans `work-core/src/mcp.rs` (partagé Windows/macOS). FS Plus est autonome : il lit
uniquement son propre fichier `<données FS Plus>/mcp.json` (format `mcpServers` : `command`,
`args`, `env`, `cwd`, `url`, `headers`, `disabled`, `timeout`). Au premier lancement,
`ensure_config` le crée avec `discover` : Roblox Studio si `%LOCALAPPDATA%\Roblox\mcp.bat` existe
(Windows), ou `StudioMCP` dans `/Applications/RobloxStudio.app/Contents/MacOS` ou
`~/Applications/RobloxStudio.app/Contents/MacOS` (macOS, via `roblox_command`), et Blender si
`<données FS Plus>/mcp/blender/Scripts/blender-mcp.exe` (Windows) ou `bin/blender-mcp` (macOS)
existe ; ce dossier contient le serveur MCP de Blender propre à FS Plus
(paquet `blender-mcp`, avec `mcp` 1.x). Un fichier existant n'est jamais réécrit. Le serveur
Blender est mis à jour par `upgrade_blender_server` (appelé par `ensure_config`) : l'ancien
serveur sans capture est remplacé par `work-core/assets/blender_server.py`, qui ajoute l'outil
`get_viewport_screenshot` (capture de la vue 3D par l'addon « MCP for Blender », image PNG
renvoyée dans la réponse MCP puis supprimée du disque) ; un serveur plus récent ou inconnu n'est
pas touché. L'IA appelle cet outil seulement quand elle a besoin de voir la scène (consigne dans
`loader/src/notes.js`), et l'image suit le même chemin que le contrôle du PC : `fsmcp` la renvoie
à la page, qui la téléverse et l'ajoute au message suivant. Sessions MCP
gardées ouvertes (relancées si la config change ou si le serveur tombe), transport stdio
(processus enfant sans fenêtre ; `.cmd`/`.bat` et commandes du PATH par `cmd.exe` ; `${VAR}`
remplacées) et HTTP local (Streamable HTTP : JSON ou flux SSE, `Mcp-Session-Id`,
`MCP-Protocol-Version` ; seules les adresses `http://127.0.0.1`, `localhost` ou `[::1]` sont
acceptées). Commandes : `fsmcp list` (et `fsmcp list --json` : nom, type, actif, détail en JSON) —
sortie compacte, pour consommer moins de tokens : une ligne par serveur avec le nombre d'outils et
leurs noms, sans description (`list_line`) ; `fsmcp find <mot>` (cherche dans le nom et la
description des outils de tous les serveurs, 20 lignes au plus), `fsmcp tools <serveur> [mot]`
(filtre par mot du nom ou de la description, compte « N of M tools » : description complète,
schéma à 4 000), `fsmcp call <serveur> <outil> '<json>'`, `fsmcp ping <serveur>` (temps de
`tools/list`), `fsmcp restart <serveur>` (ferme la session puis relance `tools/list`), `fsmcp help`
(aide courte) ; listes coupées à 10 000 caractères (`clip_listing`, avec une note qui invite à
filtrer par mot), résultat d'un outil inchangé à 30 000 (JSON `structuredContent` compact, sans
espaces inutiles), avec `work-core/src/mcp.rs` (`tools`, `list_line`, `tool_matches`,
`fold_text`, `find`, `ping`, `restart`, `list_json`) et la consigne de `loader/src/mcp.js`. Pour un outil dont le schéma
n'a qu'un seul argument texte (`properties` avec une seule propriété de type `string`, comme `code`
de `execute_blender_code`), le texte écrit après le nom de l'outil, sans JSON ni guillemets (sur
une ou plusieurs lignes), devient la valeur de cet argument : `fsmcp tools` le signale par « Single
text argument ». Un texte qui commence par `{` ou `[` reste lu comme du JSON (une erreur JSON ne
devient jamais du code). Côté natif pour `fsmcp` : `loader/src/mcp.rs`
+ `loader/src/window.rs` (message fenêtre `FsPlusMcp`, `window::mcp_answered`) et `mac/src/mcp.rs` +
`mac/src/bridge.rs`.

Le menu des réglages MCP (section « MCP locaux » dans `loader/src/work/app.js`, styles `.fsw-mcp-*`
dans `work.css`) ajoute un bloc « Serveurs locaux » (badge FS PLUS) juste sous la section
officielle « Serveurs personnalisés » de l'onglet **Paramètres > MCP**. Il présente les serveurs de
`mcp.json` en cartes compactes, avec un nom lisible (`Roblox Studio`, `Blender`, `GitHub`...) et
une petite étiquette de type **Commande** ou **URL**, et permet d'en ajouter (bouton + : nom,
commande et arguments un par ligne, ou URL locale `127.0.0.1`, `localhost` ou `::1`) ou d'en retirer
(corbeille avec confirmation). Chaque carte a aussi un bouton **Tester** (`window.fsMcp.testServer(nom)`
appelle `fsmcp tools <serveur>`) et le bloc **Journal des appels** (`data-fsw-mcp-journal`, sous la
liste) montre les 30 derniers appels `fsmcp` gardés dans `fsp-mcp:journal` par `loader/src/mcp.js`
(heure, OK ou Échec, commande courte, début de sortie, jamais l'argument complet ni la réponse
entière), avec le bouton **Vider** ; l'événement `fsw-mcp:journal` le met à jour en direct.

Carte **Roblox Studio** (connexion simplifiée) : dans le bloc « Serveurs locaux », la carte
technique de `Roblox_Studio` est remplacée par une carte dédiée (styles `.fsw-mcp-roblox*`,
attribut `data-fsw-roblox-card`, état `mcpCfg.roblox` dans `loader/src/work/app.js`), affichée en
tête dès que Roblox Studio est installé (`mcp.bat` sur Windows, `StudioMCP` du paquet Roblox
Studio sur macOS) ou que l'entrée existe déjà ; le nom `Roblox_Studio` est retiré de la liste des
cartes compactes. Elle montre l'état en direct : **Connecté · <projet>** (vert), **Studio ouvert ·
aucun projet**, **En attente de Roblox Studio** ou **Roblox Studio introuvable**, avec les étapes à
faire dans Studio (Assistant > … > Manage MCP Servers > Enable Studio as MCP server), et deux
actions : **Connecter** et **Retirer** (confirmation). Côté natif, `work_core::mcp` expose
`ROBLOX_SERVER` (`Roblox_Studio`), `roblox_command()` (commande de lancement détectée),
`roblox_status(data_dir)` (état `installed`, `configured`, `server`, `connected`, `ready`,
`studios`, `detail`) et `roblox_connect(data_dir)` (écrit ou remplace l'entrée `Roblox_Studio`
dans `mcp.json`, ferme l'ancienne session puis attend jusqu'à 10 s que Studio rejoigne le proxy
MCP). Le pont `mcpcfg` accepte deux opérations de plus : `roblox_check` ->
`{ "roblox": {...} }` et `roblox_connect` -> `{ "servers": [...], "roblox": {...} }`
(`loader/src/mcp.rs` et `mac/src/mcp.rs`). La page interroge `roblox_check` toutes les 3 s (8 s une
fois connecté) tant que le panneau MCP est ouvert ; la carte n'est redessinée que quand son état
change (`mcpCfgRobloxPaint`). L'aide `fsmcp help` (`work-core/src/mcp.rs`) indique, pour Roblox
Studio, de commencer par `fsmcp call Roblox_Studio list_roblox_studios '{}'`, de passer l'`id` du
Studio en `studio_id` à chaque outil Roblox et d'ouvrir un projet (`list_place` puis `open_place`)
si `state` vaut « Place is not open » ; cette aide n'est lue par l'IA que quand elle utilise
`fsmcp`. Tests :
`cargo test --manifest-path work-core/Cargo.toml` (écriture/remplacement de l'entrée
`Roblox_Studio`, lecture de `list_roblox_studios`, Studio sur la page d'accueil ou avec un projet).

La ligne **GitHub** de la section Apps du panneau MCP est reprise par FS Plus : le badge
« Prochainement » et le bouton officiel désactivé sont masqués (`data-fsw-gh-hide`) et remplacés
par l'état de connexion (vert **Connecté**, orange **À reconnecter**) et des boutons **Connecter** /
**Reconnecter** / **Déconnecter** (bloc `gh` dans `loader/src/work/app.js`, styles `.fsw-gh-*`).
La connexion est faite par `work_core::github` : OAuth GitHub dans le navigateur (PKCE S256,
retour sur `http://localhost:<port>/callback`, écoute sur `127.0.0.1`),
client public du serveur MCP officiel lu dans le binaire installé (chaînes `OAuthClientID=` et
`OAuthClientSecret=` de ses informations de build Go : rien n'est inscrit dans FS Plus), scopes
par défaut du serveur officiel. Les jetons (accès et rafraîchissement) et le login sont gardés
dans `<données FS Plus>/github.json` (`"oauth": true`). Le jeton d'accès est rafraîchi
automatiquement quand il expire (`work_core::github::access_token`) ; si le rafraîchissement est
refusé, les jetons sont effacés et la page repasse en **À reconnecter**. Le pont natif `github`
(`loader/src/github.rs` + `loader/src/window.rs`, message `FsPlusGithub` ; `mac/src/github.rs` +
`mac/src/bridge.rs`) répond aux opérations `status`, `connect` et `disconnect` :

- `connect` installe le serveur MCP GitHub officiel (`github/github-mcp-server`, version `v2.4.2`)
  dans `<données FS Plus>/mcp/github` (`github-mcp-server.exe` sur Windows, `github-mcp-server`
  sur Mac ; archive téléchargée depuis GitHub puis extraite par `tar`), puis appelle
  `work_core::mcp::github_config` (entrée `github` dans `mcp.json` : `command`, `args: ["stdio"]`,
  sans jeton) et `work_core::mcp::github_login(dir, &binary, open)` (connexion OAuth, écriture de
  `github.json`, retour du login). `github_status` renvoie `{"connected", "login", "live"}` ;
  `live` est vrai tant que le jeton gardé par FS Plus est utilisable, y compris après un
  redémarrage de l'application.
- Au lancement du serveur `github`, `work_core::mcp` transmet le jeton au serveur officiel par la
  variable d'environnement `GITHUB_PERSONAL_ACCESS_TOKEN` (le serveur officiel ne garde pas en
  mémoire un jeton obtenu par son propre OAuth). Une entrée `github` de `mcp.json` qui fixe déjà
  `GITHUB_PERSONAL_ACCESS_TOKEN` ou `GITHUB_ACCESS_TOKEN` dans `env` n'est pas modifiée.
  L'empreinte de la session MCP inclut le jeton, pour relancer le serveur quand il est rafraîchi.
- `disconnect` appelle `work_core::mcp::github_remove` : entrée `github` retirée de `mcp.json`,
  `github.json` effacé, session GitHub fermée.
- `status` renvoie `work_core::mcp::github_status`.

**Apps OAuth (189 apps : Canva, Notion, Figma, ElevenLabs, TikTok, Status 200 Uploads, Sentry, Stripe, Atlassian, Trello, GitLab, Cloudflare, MongoDB Atlas, Railway, Context7...).**
La section Apps du panneau MCP propose aussi ces apps dans une grille compacte de cartes sur deux
colonnes, avec un bouton **Connecter** propre à FS Plus (bloc `oa` dans `loader/src/work/app.js`,
styles `.fsw-gh-*` réutilisés et styles `.fsw-mcp-*` pour la grille) : la ligne **Notion** de
l'application est reprise comme GitHub (bouton officiel masqué par `data-fsw-gh-hide`, état,
boutons), et les lignes **Canva, Linear, ClickUp, Airtable, Supabase, Figma, Sentry, Stripe,
Atlassian, GitLab, Cloudflare...** sont ajoutées à la section Apps (`data-fsw-oa-row`, icônes de
marque simple-icons ou logos équivalents). La barre de recherche (**Rechercher une app…**) et les
filtres par catégorie (**Toutes**, **Connectées**, **Travail**, **Développement**, **Création**,
**Finance & web**) masquent les cartes hors filtre ; les apps connectées passent en premier, les
badges **FS PLUS** répétés sont masqués (`data-fsw-oa-badge`, `data-fsw-gh-badge`) au profit d'un
seul badge dans la barre, et le compteur affiche le nombre d'apps et de connectées. Les lignes
**Prochainement** de l'application (Microsoft 365 et l'ancienne ligne Atlassian en double) sont
masquées. Les attributs posés par `app.js` servent aux styles et au filtrage :
`data-fsw-mcp-apps` (section), `data-fsw-mcp-apps-list` (grille), `data-fsw-mcp-card` (carte),
`data-fsw-mcp-bar` (barre), `data-fsw-mcp-chip` (filtre), `data-fsw-mcp-off` / `data-fsw-mcp-out`
(lignes masquées) et `data-fsw-mcp-empty` (message vide) ; le bloc des serveurs locaux garde
`data-fsw-mcp-list`.
Chaque carte affiche **Connecter** / **Connexion…** / **Déconnecter** et l'état **Connecté**, avec
une description sur une ligne et des boutons compacts ; les erreurs du natif (`oauth timeout`,
`oauth denied`, `oauth browser`, `oauth discover`, `oauth register`, `oauth network`,
`oauth refresh`) sont traduites en messages clairs et les toasts confirment connexion et
déconnexion.

Le flux est dans `work-core/src/oauth.rs` (catalogue `APPS`, `status`, `connect`, `disconnect`,
`access_token`) et le client HTTPS dans `work-core/src/web.rs` (WinHTTP sous Windows, `curl` sous
macOS ; `https://` obligatoire, `http://` seulement pour `127.0.0.1`, `localhost` et `::1`).
`connect` fait, dans l'ordre : requête `initialize` non authentifiée sur l'URL MCP → réponse 401
dont l'en-tête `WWW-Authenticate` donne l'URL des métadonnées de la ressource protégée
(RFC 9728, repli sur `/.well-known/oauth-protected-resource`, puis sur l'origine de l'URL MCP
comme serveur d'autorisation quand aucune métadonnée de ressource n'est publiée, cas d'Atlassian)
→ métadonnées du serveur d'autorisation (RFC 8414, avec insertion du chemin de l'émetteur, repli
OpenID) → enregistrement dynamique du client (RFC 7591, `token_endpoint_auth_method` `none` si
annoncé, sinon `client_secret_post`), ou, quand le serveur n'a pas de point d'enregistrement mais
annonce `client_id_metadata_document_supported` (ElevenLabs), document client public (CIMD) :
`client_id` = `https://hugoberl.github.io/fs-plus/oauth-client.json` (fichier
`docs/oauth-client.json`, hébergé par GitHub Pages), `token_endpoint_auth_method` `none`, et
écoute sur l'un des ports fixes 47321 à 47324 déclarés dans le document (redirection identique
exigée) → PKCE S256 et état aléatoires → ouverture du navigateur par le pont natif
(`open` passé en rappel) sur la page d'autorisation → petit serveur local temporaire
`http://127.0.0.1:<port>/callback` (jusqu'à 240 s, page HTML française « Connexion réussie » ou
« Connexion refusée ») → échange du code contre `access_token` et `refresh_token` sur
`token_endpoint`. Le jeton est écrit dans `<données FS Plus>/oauth/<app>.json` (`client_id`,
`client_secret` éventuel, `token_endpoint`, `resource`, `access_token`, `refresh_token`,
`expires_at`, `scope`), et l'entrée du serveur dans `mcp.json` vaut
`{ "url": "<url de l'app>", "oauth": "<app>" }` (aucun jeton dans `mcp.json`). `access_token`
rafraîchit le jeton (grant `refresh_token`) quand `expires_at` est à moins de 60 s. `disconnect`
retire l'entrée de `mcp.json`, ferme la session MCP de l'app et efface le fichier. URL validées
en direct (découverte, enregistrement dynamique, page d'autorisation) : Canva
(`https://mcp.canva.com/mcp`), Notion (`https://mcp.notion.com/mcp`), Linear
(`https://mcp.linear.app/mcp`), ClickUp (`https://mcp.clickup.com/mcp`), Airtable
(`https://mcp.airtable.com/mcp`, serveur d'autorisation `https://airtable.com/oauth2/v1`),
Supabase (`https://mcp.supabase.com/mcp`, serveur d'autorisation `https://api.supabase.com`),
Figma (`https://mcp.figma.com/mcp`, scope `mcp:connect`, autorisation `https://www.figma.com/oauth/mcp`,
enregistrement `https://api.figma.com/v1/oauth/mcp/register`), Sentry
(`https://mcp.sentry.dev/mcp`), Stripe (`https://mcp.stripe.com`, serveur d'autorisation
`https://access.stripe.com/mcp`, scope `mcp`), Atlassian (`https://mcp.atlassian.com/v1/mcp`,
sans métadonnées de ressource protégée), Trello (`https://mcp.trello.com/v1`, serveur MCP officiel
Trello, serveur d'autorisation `https://auth.atlassian.com/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3`,
enregistrement dynamique, scopes `offline_access read:me read:account read:board:trello
write:board:trello read:organization:trello write:organization:trello read:member:trello
read:member.inbox:trello write:member.inbox:trello read:member.planner:trello
write:member.planner:trello`), GitLab (`https://gitlab.com/api/v4/mcp`, scope `mcp`),
Cloudflare (`https://mcp.cloudflare.com/mcp`, scopes `user:read account:read`), Vercel
(`https://mcp.vercel.com`), Neon (`https://mcp.neon.tech/mcp`), Netlify
(`https://netlify-mcp.netlify.app/mcp`, scopes `read write offline_access`), Postman
(`https://mcp.postman.com/mcp`), Datadog (`https://mcp.datadoghq.com/api/unstable/mcp-server/mcp`),
Grafana (`https://mcp.grafana.com/mcp`), Todoist (`https://ai.todoist.net/mcp`, scope
`data:read_write`), monday.com (`https://mcp.monday.com/mcp`), Miro (`https://mcp.miro.com`, scopes
`boards:read boards:write`), Dropbox (`https://mcp.dropbox.com/mcp`), Gamma
(`https://mcp.gamma.app/mcp`, scopes `gamma:read generate`), Granola (`https://mcp.granola.ai/mcp`,
scope `mcp`), Zapier (`https://mcp.zapier.com/api/mcp/mcp`), Intercom
(`https://mcp.intercom.com/mcp`, scope `mcp`), PostHog (`https://mcp.posthog.com/mcp`), Resend
(`https://mcp.resend.com/mcp`), PayPal (`https://mcp.paypal.com/mcp`), Webflow
(`https://mcp.webflow.com/mcp`), Exa (`https://mcp.exa.ai/mcp`, scope `mcp:tools`), Tavily
(`https://mcp.tavily.com/mcp`, scopes `openid offline_access`), Context7
(`https://mcp.context7.com/mcp`, serveur d'autorisation `https://clerk.context7.com`, enregistrement
dynamique, scopes `offline_access profile email`), ElevenLabs
(`https://api.elevenlabs.io/v1/mcp`, serveur d'autorisation `https://api.us.elevenlabs.io`, scopes
`convai_read convai_write text_to_speech speech_history_read flows image_video_generation
voice_generation user_read workspace_members_read`, sans enregistrement dynamique : document
client public CIMD). Particularité Figma : son point
d'enregistrement refuse les noms de clients hors de son catalogue MCP (403) et accepte l'identité
publique de Visual Studio Code ; `registration_identity` envoie donc `client_name` « Visual Studio
Code » et `client_uri` `https://code.visualstudio.com` pour Figma uniquement (méthode décrite
publiquement par mcp-compress-router). 152 apps ont été ajoutées (186 au total) après vérification
en direct de la découverte, de l'enregistrement dynamique ou du document client public et de la
page d'autorisation : Railway, Fly.io, Heroku, DigitalOcean, CircleCI, Sourcegraph, Socket,
New Relic, Better Stack, Upstash, MongoDB Atlas, Algolia, Mem0, Cal.com, Toggl, Attio, Shortcut,
TickTick, Evernote, Retool, Hootsuite, Semrush, Close, Apollo.io, Brevo, Mailchimp, Klaviyo,
Loops, Fireflies, Otter.ai, tl;dv, Mixpanel, Amplitude, Sanity, Contentful, Wix, Framer, Spline,
LottieFiles, Cloudinary, Prismic, Runway, VEED, HeyGen, Substack, Buffer, Square, Mercury, Qonto,
Pennylane, Wise et Paddle. Cent autres apps ont été ajoutées depuis (186 au total), vérifiées en direct de la même façon : Qovery, Sevalla, Hostinger, Honeycomb, incident.io, Rootly, LaunchDarkly, LogRocket, Apify, Browserless, Bright Data, Scrapfly, Reclaim, Jotform, Pylon, Customer.io, Beehiiv, MailerLite, Typefully, Recurly, Ramp, ClickHouse, Appwrite, AssemblyAI, Vapi, Icons8, InVideo, Tavus, Opus Clip, Productive, Rocketlane, Productboard, Featurebase, Vultr, Thinkific, Ahrefs, Attention, Baserow, Capacities, Kit, Crisp, Everhour, HappyScribe, Drip, Outline, Harvest, Heptabase, Mailshake, Meltwater, Outreach, SavvyCal, Slite, Statsig, Streak, Supademo, Timely, Yext, Nimble, Circleback, Coda, Hugging Face, Mural, Adalo, Affinity, Airwallex, Arcade, BambooHR, Basecamp, Braze, Builder.io, Circle, Cision, Clerk, Cognism, Convex, Craft, Culture Amp, fal.ai, Feedly, Fibery, Folk, Frame.io, GoCardless, Gorgias, GrowthBook, Hunter, iLovePDF, Instantly, JumpCloud, Kajabi, Lusha, Mux, noCRM.io, Papermark, Podio, Publer, Readwise, Salesflare, ScrapingBee, Smartlead, Trello. Context7 a été ajoutée depuis (187 apps au total) : son serveur MCP répond sans jeton (outils `resolve-library-id` et `query-docs`), et OAuth (Clerk) permet de connecter un compte. TikTok et Status 200 Uploads ont été ajoutées depuis (189 apps au total) : TikTok utilise son serveur MCP social officiel (`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social`, enregistrement dynamique, scopes `user.info.basic user.info.username user.info.stats user.info.profile user.insights video.list video.insights comment.list comment.list.manage discovery.search.words`) ; ses outils de publication vidéo et photo ne sont pas encore ouverts par l'autorisation MCP standard côté TikTok (il sert aux statistiques, aux commentaires et aux tendances). Status 200 Uploads (`https://mcp.status200uploads.com/mcp`, enregistrement dynamique, scopes `status200.read status200.publish`) publie et programme des vidéos sur TikTok, Instagram, YouTube et d'autres réseaux (compte payant requis côté Status 200 Uploads). MongoDB Atlas, Toggl, Loops, Wise, Crisp, Outline, Timely, Affinity et BambooHR passent par le document client public (CIMD) et Socket demande les scopes `packages:list alerts:list threat-feed:list`. Asana
(client préenregistré obligatoire), Calendly (redirection `https` exigée, refusée pour
`http://127.0.0.1`) et les services sans enregistrement dynamique ni document client public
(Slack, HubSpot, Box, Zendesk, PagerDuty, Render, Shopify...) ne sont pas dans le catalogue.

Côté client MCP (`work-core/src/mcp.rs`), un serveur peut porter un champ `oauth` : `HttpServer`
accepte alors une URL `https://` distante, ajoute `Authorization: Bearer <jeton>` (jeton obtenu par
`oauth::access_token` avant chaque requête, donc rafraîchi tout seul) et renvoie `oauth refresh`
si le serveur répond 401. Les autres serveurs HTTP restent limités aux adresses locales. Le pont
natif `oauth` (`loader/src/oauth.rs` + `loader/src/window.rs`, message `FsPlusOAuth` ;
`mac/src/oauth.rs` + `mac/src/bridge.rs`) répond sur `fsplus:oauth:<json>` aux opérations `status`,
`connect` (`app`) et `disconnect` (`app`) ; `connect` ouvre le navigateur par `ShellExecuteW`
(Windows) ou `open` (macOS). `status` renvoie `{"apps": [{"id", "name", "connected"}]}`.

Tests : `cargo test --manifest-path work-core/Cargo.toml` couvre `web` et `oauth`, dont le flux
complet (découverte, DCR, callback, jeton, rafraîchissement, déconnexion) et le flux CIMD
(document client public, port fixe, sans enregistrement) contre un faux serveur OAuth local ; le
test `live_discovery` est ignoré par défaut et vérifie la découverte réelle de toutes les apps
(`cargo test --manifest-path work-core/Cargo.toml -- --ignored`).

La page
envoie `fsplus:mcpcfg:<json>` avec `{"id", "op"}` (`op` : `list`, `add` ou `remove`) ; la réponse
est `fsplus:mcpcfg:<json>` (`{"id", "ok": true, "value": {"servers": [...]}}` ou
`{"id", "ok": false, "error"}`), et la liste `fsplus:mcp-servers` repart après chaque
changement. Côté natif : `work_core::mcp::{settings, add_server, remove_server}` écrivent seulement
dans `mcp.json` (le seul fichier lu) et ferment la session du serveur touché, relancée au prochain
appel `fsmcp`. Windows : `loader/src/mcp.rs` (`config_run`) + `loader/src/window.rs` (message
fenêtre `FsPlusMcpCfg`, `window::mcp_config_answered`) ; macOS : `mac/src/mcp.rs` +
`mac/src/bridge.rs`.

Tests : `cargo test --manifest-path work-core/Cargo.toml` (config, arguments,
résultats, SSE, chunked).

Marketplace (ajouts) : `loader/src/work/market.js` expose aussi `FAV_KEY` (`fsp-work:mk:fav`),
`favKey`, `readFavs`, `saveFavs`, `isFav`, `toggleFav`, `sortSkills` (favoris en tête, puis nom,
plugin ou ordre d'origine), `filterSkills` (recherche sans accents, plugin, favoris seulement),
`clearCache` (`fsp-work:mk:list:*` et `fsp-work:mk:tree:*` seulement), `countSkills` et `repoUrl`.
L'interface (section Skills de `loader/src/work/app.js`) affiche l'étoile de favori sur chaque
carte, la puce **★ Favoris**, le sélecteur de tri (`fsp-work:mksort`), la recherche aussi pour le
catalogue FS Plus, le nombre de skills sur chaque pastille, **Copier le lien** et **Vider le
cache** ; le filtrage se fait avant le rendu des cartes. `loader/src/work/skills.js` contient 15
skills (Lettre de motivation, Plan d'exposé, Rapport de stage en plus). Tests :
`tools/market.test.mjs`.

### Skills : marketplace FS Plus

Dans la page **Skills** de l'application, FS Plus ajoute un bloc « Marketplace » (badge FS PLUS,
styles `.fsw-sk-*` dans `work.css`, code `sk` dans `loader/src/work/app.js`) juste après les onglets
`nav[data-slot="gooey-nav"]` (page repérée par `/skills` et `main main`, posé par le même observateur
que les réglages MCP : `mcpCfgSchedule` appelle `skPlace`). Le catalogue est embarqué dans
`loader/src/work/skills.js` (`window.fsWorkSkills.catalog`, ajouté par `loader/build.rs` et
`mac/build.rs` à côté de `logic.js`, `ui.js` et `app.js`) : 12 skills (nom, catégorie, description,
méthode en Markdown).

**Ajouter** appelle l'API FranceStudent avec la session de l'application
(`window.__TAURI_INTERNALS__.invoke('desktop_session')`, comme `mcp.js`) : `POST
https://api.francestudent.org/skills` en multipart, champ `files`, avec un `SKILL.md` dont
l'en-tête est `---`, `name: <nom>`, `description: "<description>"`, `---` suivi de la méthode (même
format que le constructeur de l'application). Le skill créé est actif (`enabled`) : il apparaît dans
« Mes skills » et l'IA l'utilise dans le chat (mention `$Nom-du-skill`, espaces remplacés par des
tirets). La liste de l'application (SWR) se recharge quand `window` reçoit `focus` : `skWake` attend
d'abord que `GET /skills?limit=100` contienne le nouveau skill (le serveur peut mettre une seconde),
emit `focus`, puis le réémet 2,4 s plus tard. `skLoad` lit `GET /skills?limit=100` et
`GET /skills/shared` pour marquer **Ajouté** les skills déjà présents (comparaison sur le nom sans
accents ni casse, même règle que l'application). Les erreurs (session expirée, doublon, taille,
réponse inconnue) passent par `skProblem` et une notification FS Plus. Le bloc se masque (bouton
Masquer/Afficher, état `fsp-work:market`) et se filtre par catégorie. Aucun jeton n'est stocké et
rien d'autre n'est envoyé à FranceStudent.

#### Marketplaces personnalisés (format Claude Code)

La même rangée du bloc Marketplace propose des marketplaces externes au format Claude Code :
`.claude-plugin/marketplace.json` à la racine d'un dépôt GitHub. Le moteur est dans
`loader/src/work/market.js` (ajouté aux listes de `loader/build.rs` et `mac/build.rs` à côté de
`skills.js`, avant `comp.js` et `app.js`) et expose `window.fsWorkMarket` : `PRESETS`,
`parseInput`, `slug`, `humanTitle`, `frontmatter`, `inspect`, `load`, `packageSkill`, `makeZip`.
Aucun jeton n'est envoyé à GitHub : uniquement des GET publics.

- **Presets** (`PRESETS`) : **Anthropic Skills** (`anthropics/skills`, 19 skills :
  document-skills, example-skills, claude-api, academy-guide, discernment-nudge), **Anthropic
  Travail** (`anthropics/knowledge-work-plugins`, 123 plugins dont 22 à source relative, ~229
  skills listés ; 101 plugins hébergés ailleurs ou sans `SKILL.md` ne sont pas listés) et
  **Anthropic Plugins** (`anthropics/claude-plugins-official`, 316 plugins, 19 plugins internes
  et 3 listes explicites, ~54 skills listés, le reste hébergé ailleurs ou sans skill n'est pas
  listé). Le catalogue FS Plus reste la source par défaut et ne change pas.
- **Marketplaces personnalisés** : le bouton **+ Ajouter** ouvre le formulaire `.fsw-sk-addform`
  (champ `owner/repo` GitHub ou lien : `https://github.com/owner/repo`, `/tree/<branche>`,
  `.git`, `git@github.com:…`, ou URL brute `raw.githubusercontent.com/…/.claude-plugin/marketplace.json`).
  `parseInput` normalise en `{repo, ref}` ; seuls les dépôts GitHub sont acceptés. `inspect` lit
  le seul `.claude-plugin/marketplace.json` pour valider le dépôt et obtenir son nom ; un dépôt
  sans ce fichier est refusé avec un message clair. La liste est gardée dans `localStorage`
  `fsp-work:markets` (`{id, repo, ref, label}`, jamais de jeton), la sélection dans
  `fsp-work:marketplace`. La pastille d'un marketplace personnalisé porte un bouton **×** pour le
  retirer.
- **Résolution des sources** (`load`) : `marketplace.json` donne des plugins `{name, description,
  skills?, source}`. Une source chaîne (`./…`) pointe dans le dépôt du marketplace ; les objets
  `github`, `git-subdir` et `url` GitHub sont résolus, avec `skills` explicite ou, par défaut,
  un scan de `<base>/skills/<nom>/SKILL.md` dans l'arborescence du dépôt. Les sources `npm`,
  `archive`, `command` et les dépôts non-GitHub sont ignorés. Un plugin externe sans `skills`
  explicite n'est exploré que s'il y a au plus 8 dépôts externes distincts à résoudre ; sinon il
  n'est pas listé (note `.fsw-sk-note` dans l'interface avec le nombre de plugins non listés).
  Les dossiers de skills sont dédupliqués (même dépôt, même ref, même dossier).
- **Accès réseau et cache** : la politique de sécurité (CSP) de l'application interdit les
  requêtes de la page vers GitHub. `app.js` fournit donc à `window.fsWorkMarket` un `fetch`
  (`skFetch`) qui passe par le composant natif : canal `fsplus:github`, op `fetch`
  (`{"id", "op": "fetch", "url"}`), limité à `raw.githubusercontent.com` et `api.github.com` en
  HTTPS, GET seulement, réponse `{status, body}` en base64 (16 Mo au plus ; services de Windows
  avec proxy et certificats du PC dans `loader/src/github.rs`, `curl` dans `mac/src/github.rs`).
  `marketplace.json` et `SKILL.md` sont lus en brut sur `raw.githubusercontent.com` (pas de
  quota). L'arborescence d'un dépôt (skills par
  défaut et fichiers annexes) passe par l'API GitHub `git/trees/<ref>?recursive=1` (60
  requêtes/heure par IP sans authentification), mis en cache 24 h ; la liste des skills d'un
  marketplace est mise en cache 12 h (`localStorage` `fsp-work:mk:list:…`, `fsp-work:mk:tree:…`,
  arborescence stockée compactée en `[chemin, taille]`). En cas de quota dépassé (403), le
  marketplace reste utilisable pour les skills à liste explicite ; les plugins externes sans
  liste de skills sont ignorés et l'ajout se replie sur le seul `SKILL.md`.
- **Lecture des skills** : le frontmatter YAML est lu par `frontmatter` (clés `name` et
  `description`, y compris guillemets et blocs `|`/`>` ; les autres clés comme `license` sont
  ignorées). `slug` reprend la normalisation de l'application (minuscules, sans accents,
  séparateurs en tirets) pour reconnaître un skill déjà ajouté ; `humanTitle` fabrique le nom
  lisible (`pdf` → PDF, `frontend-design` → Frontend Design, acronymes courants en majuscules).
  Les descriptions et instructions des skills Anthropic sont en anglais, contenu d'origine non
  traduit. L'interface affiche les cartes avec le nom lisible, la description et le plugin
  (catégorie), un filtre par plugin (`<select>`, barre `.fsw-sk-extbar`) et une recherche texte.
- **Ajout** (`packageSkill`, `makeZip`) : le `SKILL.md` et les fichiers annexes du dossier du
  skill (`references/`, `scripts/`, `assets/`…) sont téléchargés en brut puis rangés dans un ZIP
  non compressé (méthode stored, UTF-8, `SKILL.md` à la racine, annexes dans leurs sous-dossiers,
  entrées de dossiers), envoyé en multipart champ `files` sous `<slug>.zip` sur `POST /skills`,
  comme le constructeur de skills de l'application (`skExtAdd`). Au-delà de 140 fichiers annexes
  ou 6 Mo, seul le `SKILL.md` est envoyé et un message « sans ses fichiers annexes (trop lourds) »
  s'affiche ; si l'arborescence GitHub n'est pas disponible, seul `SKILL.md` est envoyé. Les
  erreurs serveur (413 trop lourd, 409 doublon, session expirée) passent par `skProblem` et les
  notifications existantes ; le rafraîchissement de « Mes skills » reste `skWake`. Les commandes,
  agents, hooks et serveurs MCP d'un plugin Claude ne sont pas installés : seuls les skills sont
  listés et ajoutés. Les marketplaces tiers sont du contenu externe non vérifié par FS Plus ;
  les skills ne sont pas exécutés par FS Plus, ils sont enregistrés dans le compte FranceStudent.
- **UI et état** : dans `loader/src/work/app.js`, `sk.market` (marketplace sélectionné), `sk.ext`
  (cache mémoire par marketplace : `loading`, `error`, `data`), `sk.form` (formulaire d'ajout),
  filtres externes plugin/recherche ; fonctions `skExtLoad` (charge un marketplace à la demande) et
  `skExtAdd` (prépare le ZIP et l'envoie). Rangée `.fsw-sk-markets` (pastilles, actif
  `aria-pressed=true`, customs avec **×**, bouton **+ Ajouter**), intro `.fsw-sk-lead` adaptée,
  barre `.fsw-sk-extbar`, note `.fsw-sk-note`, compteur « X sur N ajoutés ». Styles `.fsw-sk-*`
  dans `work.css`. Le test `tools/market.test.mjs` (`node --test tools/market.test.mjs`) couvre
  `parseInput`, `frontmatter`, `slug`/`humanTitle`, `makeZip`, `load`/`inspect`/`packageSkill`
  avec un `fetch` factice, sans réseau.

Réglages : boutons **Tester** (`#fsw-comp-test`, bulle d'exemple + réaction « terminé » sur le canal
natif) et **Réinitialiser** (`#fsw-comp-defaults`, personnage Ours, 120 px, bulles et affichage à
« off »). Le Compagnon est désactivé par défaut : `readComp` n'affiche le compagnon que si
`fsp-work:comp` contient `on: true` (valeur choisie avec l'interrupteur).

### Compagnon de bureau (Windows)

Le Compagnon est adapté du projet open source
[Compagnon France Student IA (non officiel)](https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel)
de **leo51500** : un personnage sur le bureau qui suit l'activité de l'IA, ici avec les pets de
l'application (aucun code du projet d'origine n'est copié, aucun Python n'est requis).

Côté natif, `loader/src/companion.rs` crée une fenêtre WebView2 transparente (`WS_POPUP` +
`WS_EX_TOPMOST|WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE`, sans fond) dans l'environnement WebView2 de
l'application (récupéré dans `hook.rs`), avec `SetDefaultBackgroundColor` alpha 0 et
`NavigateToString` pour la page du compagnon. La transparence aux clics passe par `SetWindowRgn` :
la page envoie les rectangles visibles (personnage, bulle, menu) et le natif n'active que cette
région. La position de la fenêtre est gardée dans `%LOCALAPPDATA%\FS Plus\companion.json` ; les
feuilles de sprites reçues de la page sont mises en cache dans
`%LOCALAPPDATA%\FS Plus\companion\cache\`.

La page du compagnon est dans `loader/src/companion/companion.html`, `companion.css` et
`companion.js` (intégrés par `include_str!`, sans ressource externe) : grille de sprites 3×3
`directions` et `reactions` des pets-v2 de l'application, bulle d'activité, menu du clic droit,
glisser-déposer, clic « boop », regard vers la souris.

Côté page de l'application, `loader/src/work/comp.js` (ajouté par `loader/build.rs` et
`mac/build.rs` avant `app.js`, API `window.fsWorkCompanion`) gère les réglages
(`localStorage` `fsp-work:comp`), le bouton patte `#fsw-comp-toggle` de la barre du haut, la
section de réglages `#fsw-comp-settings` (personnages de `GET /user/pets`, taille 64–280 px,
bulles) et l'activité. La section est ajoutée sous la grille de la page officielle **Paramètres >
Personnalisation > Compagnon** (`[role="dialog"] [data-settings-scroll]` avec `input[name="pet-v2"]`,
surveillé par `MutationObserver` et un intervalle de 800 ms) et retirée quand cette page n'est plus
affichée ; le bouton patte, la palette et l'événement natif `openSettings` ouvrent Paramètres
(clic `[data-testid="user-nav-button"]` puis `[data-testid="user-nav-item-settings"]`), cliquent
**Personnalisation** puis **Compagnon** et font défiler jusqu'à la section. Côté activité :
il écoute l'événement `pets-v2:activity` émis par l'application (`sent` → réflexion, `thinking` →
travail, `done` → terminé, `error` → erreur, `attachment` et `action` → réactions ponctuelles).
Quand le compagnon a besoin des dessins d'un personnage, la page récupère
`/pets-v2/<id>-directions.webp` et `/pets-v2/<id>-reactions.webp` et les envoie en base64.

Le canal natif est `fsplus:companion:<json>` : opérations `show`, `config`, `state`, `pulse`,
`sheet`, `hide`, `resetPos`, `credit` ; vers la page, `send("companion", ...)` renvoie les
réponses et les événements `need`, `hidden`, `openSettings`, `error`. Vers la page du compagnon,
le natif pousse des messages `PostWebMessageAsJson` (`config`, `sheet`, `state`, `pulse`).

Commandes ajoutées : `fsplus help <commande>` (détail : syntaxe, phrase, exemple), `fsplus version`,
`fsplus info` (fenêtre active, pointeur, écrans choisis, sans capture), `fsplus elements [mot]`
(filtre les éléments par nom), `fsplus windows [n] [mot]` (20 par défaut, 50 au plus, filtre titre
ou application), `fsplus zoom reset` (annule le zoom), `fsplus journal clear` (vide le journal).
HELP et `COMMAND_HELP` sont dans `loader/src/control/commands.rs` et `mac/src/control/commands.rs` ;
le mémo de `loader/src/pc.js` les cite. Tests : `cargo test --manifest-path loader/Cargo.toml`.

### Contrôle du PC

L'IA lance `fsplus …` avec `run_command`, un outil de l'application. `loader/src/pc.js` reconnaît cette
commande et la transmet à `loader/src/control/`, qui agit puis capture l'écran seulement si l'IA en
demande une. Pour réduire fortement les tokens, les actions (`click`, `type`, `keys`, `scroll`, `move`,
`open`, `url`, `focus`, `drag`, `wait`, `waitfor`) ne renvoient pas d'image par défaut : seules les
lignes `screenshot`/`zoom` (et les erreurs) prennent une capture (`Done::show` dans
`loader/src/control/commands.rs`), et le texte d'une capture ne liste plus les fenêtres ouvertes
(la commande `windows` reste séparée, sans image). Pour consommer moins de tokens, `fsplus help`
est raccourci (3 821 caractères au lieu de 4 885 ; le détail de chaque commande reste dans
`fsplus help <commande>`) et le texte d'une commande `fsplus` est coupé à 10 000 caractères
(`clip_reply`, avec une note). La consigne de `loader/src/notes.js` demande à
l'IA d'ajouter `screenshot` ou `zoom` seulement quand elle a besoin de voir l'écran et de vérifier
d'abord avec les commandes texte (`elements`, `read`, `waitfor`). Les captures Windows sont plus
petites : 1024 px au plus grand côté (`MAX_SIDE` dans `loader/src/control/desk.rs`), qualité JPEG
0,65 ; `zoom` garde 1366 px (`ZOOM_SIDE`). `mac/src/control` n'est pas modifié : sur Mac, chaque
commande envoie encore une capture. La page envoie la capture
dans les fichiers du compte (`POST /filesv2`, effacement de secours après 24 h) et la joint au
résultat. Chaque conversation suivie garde la liste des captures jointes pendant son tour ; quand
la réponse finale arrive (événement `completed` sans `toolCalls`), qu'une erreur survient ou que le
flux s'arrête, `pc.js` supprime ces fichiers du stockage France Student (`DELETE /filesv2/{id}`, la
même route que la médiathèque de l'application). Une capture jamais jointe (tour arrêté avant
l'envoi du résultat) part après 5 minutes. Tests : `node --test tools/pc.test.mjs`. Aucun port n'est ouvert. Le mémo des commandes
est la consigne ajoutée au message par `notes.js` (voir Consignes FS Plus) ; `pc.js` abandonne une réponse native après
120 s (message clair, sans laisser l'attente bloquée).

Les commandes `fsplus` sont les mêmes sur Windows et sur Mac (`HELP` dans
`loader/src/control/commands.rs` et `mac/src/control/commands.rs`) : `screenshot`, `zoom x y w h`,
`elements`, `read`, `windows`, `screens`, `journal [n]`, `open`, `url`, `focus`, `move`, `click`,
`drag`, `scroll`, `type`, `paste "texte" [in "champ"]`, `keys`, `wait`, `wait stable` et
`waitfor`. `screenshot N` choisit l'écran N et le garde pour les actions suivantes : `desk::aim(None)`
réutilise l'écran sélectionné (repli sur l'écran actif s'il disparaît). `screens` liste les écrans
numérotés (taille, position, principal, sélectionné) sans capture. `journal [n]` affiche les 20
dernières actions de l'IA (50 au plus) depuis un tampon circulaire (`JOURNAL`) alimenté à chaque
action : seulement le nom de l'action et `done` ou `refused: raison courte`, jamais le texte tapé
ni le titre des fenêtres. Le découpage `actions()`
respecte les guillemets (et l'apostrophe de `l'eau`) ; `click 300,200` et `click 300 200` se valent.
`elements` et `read` n'écrasent plus la vue mémorisée (`existing_or_aim`) et incluent les textes
visibles (UIA `Text`/noms de contrôles, textes AX) pour `read` et `waitfor`. `zoom` recadre la zone
demandée, l'agrandit jusqu'à ×4 et met à jour la vue pour que les clics restent dans les coordonnées
de l'image ; `wait stable` compare deux captures JPEG successives (300 ms) jusqu'à stabilité (5 s par
defaut, 15 s au plus) ; `paste` passe par le presse-papiers (Win32 `CF_UNICODETEXT` avec
`Win32_System_DataExchange`, `pbpaste`/`pbcopy` sur Mac), envoie Ctrl+V ou Cmd+V puis remet l'ancien
texte ; `move` survole sans cliquer. `windows` liste 20 fenêtres au plus avec leur application.

Les champs de mot de passe sont refusés : côté Windows `UIA_IsPasswordPropertyId`
(`CachedIsPassword`/`CurrentIsPassword`), côté Mac `AXSecureTextField` (valeur jamais lue) ; `find`,
`type`, `paste` et `write` renvoient une erreur claire. Les terminaux (liste élargie : Windows
Terminal, wt, WezTerm, Tabby, ConEmu… ; Terminal, iTerm, WezTerm, Ghostty, Tabby, Rio… sur Mac) et
l'éditeur du registre restent interdits, y compris par `open`. `focus` essaie le titre exact, puis le
préfixe, puis un extrait. Sous Windows, Échap deux fois arrête le contrôle tant qu'il est prêt, même
entre deux actions (`ring.rs`), et `scroll` revérifie la fenêtre sous le pointeur après le trajet.

Tout autre `run_command` est aussi intercepté par `loader/src/pc.js` (branche `desktop_tools_run` de
`window.fetch`, hors `fsplus` et hors `fsmcp` traité avant par `mcp.js`) : la commande part sur le canal
`fsplus:work` avec `{"id", "op": "shell", "command", "cwd", "timeout"}` (identifiants réservés à
partir de 900 000 000 pour ne pas gêner ceux du mode Work) et le résultat revient tel quel à
l'application (`{output, isError}`). Le dossier de base est celui des outils de l'ordinateur de
l'application (clé `workspace` de `client-tools.json`), sinon le dossier personnel ; l'argument `cwd`
de l'outil est respecté (absolu, relatif au dossier de base, ou `~`). La réponse native est
`{output, isError, exitCode, timedOut, durationMs}`. Ainsi, la commande ne passe plus par le lanceur de
l'application, qui ouvrait Windows Terminal et volait le premier plan : elle tourne en arrière-plan,
sans fenêtre de terminal.

Pendant qu'une réponse s'écrit, l'application affiche un message assistant par étape d'outil avec la
carte « N actions sur ton ordinateur » (le total du tour). `loader/src/actions.js` (isolé par
`guard("cartes")`, inséré dans `page.js` à la place de `/*ACTIONS*/` par `loader/build.rs` et
`mac/build.rs`) masque les cartes en double des messages précédant le dernier de la suite
(`data-fsw-actions-hide`) : la dernière carte reste, avec le total et la réponse ; un message
précédent sans texte disparaît, un message qui a du texte le garde sans la carte ni les boutons en
double. Au rechargement de la conversation, l'application réunit déjà tout en un seul message.
Le contrôle est regroupé (140 ms), sort tout de suite d'une conversation sans carte d'actions, ne
change les marques que si l'ensemble change et tourne toutes les 2,5 s au repos (pas onglet masqué).
Dans `follow.js`, pendant l'écriture d'une réponse, le défilement suit à chaque image mais la barre
latérale n'est remesurée que toutes les ~450 ms ; sans génération connue, l'observateur sort tout
de suite. Le suivi garde aussi la tâche vivante quand on quitte la conversation : `window.fetch`
mémorise le signal d'abandon des envois (`/chats/stream`, `/chats/{id}`), `AbortController.abort`
ignore l'abandon d'un signal suivi sauf après un `POST /chats/{id}/stream/cancel` récent, et
les appels des modules internes (`window.__fspColocCall` : Colocs, Plan, MCP) ne sont ni suivis ni
gardés (leur `abort` passe normalement), et
`francestudent:start-new-chat` est bloqué tant qu'une tâche de la conversation est vivante. Un
clone de chaque flux (envoi, reprise) nourrit l'état `lives` (étapes, outils, texte, chrono) :
pastille en bas à droite hors de la conversation, carte `#fsw-follow-live` dans la conversation
(`data-mode="dock"` avant `.app-composer-bar`). Une tâche envoyée depuis la conversation ouverte
n'affiche pas de carte (`here`). À la fin, si l'application avait chargé un ancien instantané de
la conversation, `refreshChat` fait un aller-retour d'itinéraire (`/` puis `/chat/{id}`) qui
recharge la conversation et la réponse finale ; le brouillon du composeur est gardé dans
`sessionStorage` (`fsp-follow:draft:{id}`). Tests : `tools/follow.test.mjs`.

Ajouts du panneau : filtre multi-mots sans accents et compteur dans Files, bouton **Copier le
chemin** sur chaque fichier et dossier (`copyPathButton`, `fileRow`, `branch`), filtre des
fichiers modifiés et **Tout déplier / Tout replier** dans Changes, **Copier le diff** par fichier
(`L.patchText`) et **Copier la liste des fichiers modifiés** (`L.changesListText`), **Relancer** et
**Copier la sortie** dans Terminal, filtres **Toutes / Réussies / Échouées** et **Copier la sortie**
dans Actions, **Copier le résumé** dans Activity (`L.activitySummary`), indicateur Git de la barre
du haut (branche et nombre de fichiers, cliquable), raccourcis `Alt+1` à `Alt+6` pour les onglets
visibles (`dockTabOrder`, `applyDockShortcuts`, ignorés dans les champs de saisie et hors Work).
Tests : `tools/work.test.mjs`.

### Mode Work

Le reste de FS Plus ne dépend pas de lui : chaque partie du script de la page est isolée par un `try/catch`.

Le mode Work vit dans la page (`loader/src/work/` : `logic.js` pour les règles, `ui.js` pour les briques
d'affichage, `app.js` pour l'interface, `work.css` pour les styles). `loader/build.rs` et `mac/build.rs`
assemblent ces fichiers dans `loader/src/page.js`, à la place de `/*WORK*/`.

La page parle au natif par `window.chrome.webview` :

- `fsplus:work:<json>` (demandes `project`, `files`, `read`, `changes`, `diff`, `before`, `after`,
  `undo`, `reveal`, `run`, `kill`, `drop`, `shell`) ; réponses `{id, ok, value|error}`, flux des
  commandes `{run, data}` puis `{run, done, code, duration_ms, killed}`. Côté Windows :
  `loader/src/work.rs` et `loader/src/browse.rs` ; côté macOS : `mac/src/work.rs` (sans navigateur
  intégré). Toute la logique commune est dans `work-core/`.
- `shell` tourne les commandes de l'IA (`run_command`) en arrière-plan : dans `loader/src/work/app.js`,
  `handleTool` exécute tout `run_command` hors `fswork`, `fsplus` et `fsmcp` par l'opération native
  `shell` (dossier de base = dossier du projet Work, `cwd` de l'outil respecté) et non plus par
  `desktop_tools_run` ; les sous-agents (`runAgentTool`) font de même. Hors mode Work, `loader/src/pc.js`
  intercepte de la même façon tout `run_command` hors `fsplus` (et `fsmcp` reste traité par `mcp.js`)
  et passe par le même canal `fsplus:work` (identifiants `900000000 + n`). L'opération est routée dans `loader/src/work.rs` et
  `mac/src/work.rs` avant la découverte du projet Work. Côté natif, `work_core::capture`
  (`work-core/src/run.rs`) lance la commande cachée avec le même interpréteur que le terminal Work
  (`cmd.exe /D /S /C "chcp 65001>nul & <commande>"` + `CREATE_NO_WINDOW` sous Windows, `/bin/sh -c` avec
  `setsid` sous macOS), capture stdout et stderr séparément (128 Kio au plus par flux, note
  `Output was truncated.`), attend la fin ou le délai (120 s par défaut, `timeout_seconds` de 1 à
  600 s) puis tue l'arbre de processus (`taskkill /T /F` caché, `kill(-pid)`). `work_core::shell`
  (`work-core/src/shell.rs`) résout le dossier de base (paramètre `base` du mode Work, sinon dossier de
  l'application, sinon dossier personnel), le `cwd` et le délai, puis formate la réponse comme l'outil
  d'origine : `exit code: N`, `--- stdout`, `--- stderr`, avec `Command timed out after N seconds.` en
  cas de dépassement et `isError` vrai si le délai est dépassé ou le code non nul. Pour consommer
  moins de tokens, le texte rendu à l'IA est coupé à 20 000 caractères (`clip_output` : début et
  dernière 3 000 caractères gardés, avec le nombre de caractères retirés et le conseil de
  restreindre la commande). Aucune fenêtre de
  terminal n'est ouverte ; les applications GUI lancées par la commande s'ouvrent normalement. Tests :
  `cargo test --manifest-path work-core/Cargo.toml`.
- `fsplus:browse:<json>` (Windows seulement) : `loader/src/browse.rs` pilote une seconde WebView2 avec
  un dossier de données séparé (`FS Plus/browse`).

Multi-agent (mode Équipe) : dans `loader/src/work/app.js` (section « Multi-agent »), l'orchestrateur
lance de vrais sous-agents en arrière-plan avec `run_command` (`fswork agent <rôle> <tâche>`, rôle
parmi `plan`, `codeur`, `testeur`, `reviewer`), les attend avec `fswork agent wait <id|all>`, les
liste avec `fswork agent list` et les arrête avec `fswork agent stop <id|all>`. Règles pures dans
`logic.js` (`SUB_ROLES`, `subTools`, `subRefusal`, `subPrompt`, `parseFswork`). Chaque sous-agent a
sa propre conversation : `runAgent()` envoie `POST https://api.francestudent.org/chats/stream` (jeton
de la session Tauri `desktop_session`, en-têtes de l'application et liste `clientTools` réduite aux
outils de son rôle), lit le flux SSE (`response.output_text.delta`, `completed` avec `toolCalls`),
exécute chaque outil (les `fswork` restent locaux : `role` et `agent` sont refusés aux sous-agents ;
les autres passent par `desktop_tools_run`, avec les droits `L.allowed('equipe', rôle, outil)` et
l'enregistrement avant/après pour **Annuler**), puis renvoie les résultats par `POST /chats/<id>`
(`toolResults`). Limites : 6 sous-agents en cours, 24 tours, résultats d'outils coupés à 20 000
caractères et un rapport de 5000 caractères au plus.
La conversation temporaire de chaque sous-agent est supprimée par `DELETE /chats/<id>` dès qu'il a
fini (chat de l'utilisateur à l'arrêt ou au changement de mode, sans toucher à sa conversation
principale ; un appel sur l'API ne passe pas par `prepareChat`). Les appels réseau utilisent la
chaîne `prevFetch` (sans les wrappers Work) et un drapeau `subToolCall` laisse passer l'appel
`synchronous` de l'outil dans le wrapper `fetch`. Les étapes des sous-agents apparaissent dans
**Actions** avec le libellé du sous-agent (ex. « Codeur 3 ») et dans le fil **Activity** rattachées à
leur agent ; l'onglet **Agents** (visible en mode Équipe) montre les cartes (état, durée, tâche,
activité, bouton **Arrêter**, rapport) avec le nom à la couleur du sous-agent. Le bouton
**Arrêter** d'une carte arrête ce sous-agent : l'attente de l'orchestrateur se termine tout de suite
(rapport « Stopped ») et sa conversation temporaire est supprimée sans attendre la fin de l'outil
natif en cours. **Stop**, l'envoi d'un nouveau message ou le changement de mode arrêtent tous les
sous-agents en cours de la même façon.

Onglet **Activity** (premier du panneau par défaut, `renderActivity()` dans `app.js`, styles
`.fsw-act-*` dans `work.css`, icône `activity` dans `ui.js`) : fil d'activité en direct.

- Logique pure dans `logic.js` : `ACTIVITY_TONES` (teal, violet, amber, sky, orange, pink) et
  `activityTone(id)` (couleur d'un sous-agent d'après son numéro), `activityFamily(name)` (read,
  search, edit, run, browse, other), `activityTarget(step)`, `formatElapsed(ms)` et
  `activityTimeline(steps, agents)`. `activityTimeline` transforme les étapes récentes
  (`recentSteps()`) et `team.list` en entrées chronologiques : `tools` (étapes principales
  consécutives regroupées, une pause de plus de 1,2 s après la fin de la précédente ouvrant un
  nouveau paquet : une seule -> libellé précis avec la cible, plusieurs -> genres
  dédupliqués, ex. « Lecture de fichiers, commandes exécutées »), `agent-start` (débuts consécutifs
  à 5 s près groupés : « Codeur 1, Testeur 2 ont commencé à travailler ») et `agent-end`
  (« Codeur 1 a terminé · 2 min 5 s »). Les étapes de nom `agent` et `role` sont ignorées ; les
  étapes des sous-agents (`agentId`) sont rattachées à leur agent (agent synthétique si l'agent
  n'est plus dans `team.list`) et n'apparaissent pas dans le fil principal.
- `renderActivity()` construit l'en-tête (`.fsw-act-head`, chrono « Travaille depuis … » / « A
  travaillé pendant … ») et la liste `.fsw-act-list` : lignes `.fsw-act-item` (`fsw-act-tools`,
  `fsw-act-start`, `fsw-act-end`), icônes colorées par famille (`.fsw-act-ico[data-family]`),
  badges, noms et points à la couleur du sous-agent (`data-tone` -> `--fsw-tone`), activité en direct
  (`.fsw-act-live`) et détails dépliables (`fsw-act-more`, sortie et bouton **Annuler** pour une
  action seule). L'état ouvert est gardé dans `openActivity` ; le fil suit le bas de la liste.
- Chrono du tour : `sendChat()` (branche conversation du wrapper `fetch`) compte les requêtes en
  cours (`chatPending`) et attend la fin du flux (`Response.clone()` lu jusqu'au bout) ;
  `beginTurn()` démarre le tour à l'envoi d'un message, `touchTurn()` le reprend sinon, et
  `wakeActivity()` regarde `isRunning() || teamRunning() > 0 || chatPending > 0`. Pendant l'activité,
  un intervalle d'une seconde (`refreshActivityChrome`) met à jour la barre du haut, la pastille de
  l'onglet (`data-busy`, `updateChangeBadges()`) et le fil ; le tour se termine après 1,5 s sans
  activité (`turn.endedAt`). `record()`, `finish()`, `teamChanged()` et `setMode()` appellent
  `wakeActivity()`. `statusInfo()` affiche « Travaille depuis … · N sous-agents ». Tests :
  `node --test tools/work.test.mjs` (tons, familles, cibles, `formatElapsed`, regroupement des
  actions, débuts et fins des sous-agents).

Intégration : la barre `#fsw-topbar` se pose dans l'en-tête vide de 40 px en haut de la colonne de
contenu (`main`), avec les mêmes bords mesurés par `--fsw-left`, `--fsw-top-offset` et `--fsw-right`.
Elle n'a ni fond ni liseré propre et laisse passer la souris hors de ses contrôles. Le panneau
`#fsw-dock` reprend le fond, le bord et le rayon de la barre latérale native et réserve sa largeur
par `padding-right` sur `main`. La zone de saisie de l'application n'est jamais modifiée.

Les notifications (`.fsw-toasts`, bâties par `toast()` dans `ui.js`) sont des cartes empilées (4 au
plus) centrées sur la colonne de contenu (`--fsw-left`, `--fsw-right`, panneau retiré quand
`data-fsp-dock` est ouvert) et posées au-dessus de la zone de saisie quand elle est collée en bas
(`--fsw-toasts-bottom`, mesuré par `placeToasts()` dans `app.js`). Trois genres : `ok` (coche verte),
`error` (alerte rouge, `role="alert"`, délai plus long) et `info` (par défaut). Chaque carte a une
croix de fermeture ; le délai (3,2 s à 6 s, 6 s à 10 s pour une erreur, selon la longueur du texte)
se met en pause au survol ou au focus et une barre montre le temps restant (Web Animations, coupée
en `prefers-reduced-motion`). Un message identique déjà affiché relance son délai.

L'effet hiver est un petit jeu décoratif indépendant du mode Work (section « Effet hiver » dans
`loader/src/work/app.js` et styles `fsw-winter*` dans `work.css`) : neige dessinée dans un
`<canvas>` fixe, congère SVG arrondie posée sur le bord (`pr.top + 4`) du champ de saisie d'une
nouvelle conversation, dont les deux bords retombent en goutte sur les coins du champ, quatre
bonshommes et une boule libre. Un clic sur un bonhomme le fait s'effondrer en
morceaux et laisse un monticule sur la congère (celui à l'écharpe rouge garde des bouts de laine).
La boule libre s'attrape à la souris : on la lève, on la déplace, on la lâche (elle retombe et
s'écrase en monticule) ou on la fait rouler sur la congère, où elle creuse un sillon, ramollit les
monticules sur son passage et grossit en renversant les bonhommes qu'elle percute. Un clic sur la
congère fait apparaître une nouvelle petite boule. La congère est redessinée par le script (tas et
sillons) et la scène se reconstruit toute seule quand les quatre bonshommes sont tombés.

Intégration : le calque `.fsw-winter` est fixe, au-dessus de la barre (`#fsw-topbar`, z-index 30)
et du panneau (`#fsw-dock`, 25) (z-index 40, sous les menus et les notifications), et laisse passer
la souris partout (seuls les bonhommes, la boule libre et la congère la prennent). La scène est placée et mise à l'échelle sur le vrai panneau du champ de saisie
(mesuré dans `.app-composer-bar`), puis recalculée à chaque redimensionnement et par le suivi
périodique (`applyHome`). Elle n'est visible que sur l'accueil (`isHome()` : `/` ou `/new`) et quand
`state.winter` est actif ; sinon `winterClear()` vide les timers, les boules et les tas et
`winterStop()` arrête le canvas. Le flocon de la barre bascule l'effet (`fsp-work:winter`). En
`prefers-reduced-motion`, les flocons et les animations CSS sont coupés.

Pour la consommation : le canvas de neige est calculé en 0,75× (étiré par le CSS), à 24 images par
seconde, avec 36 à 52 flocons ; les trous ne sont recalculés que quand la mise en page change
(`applyWinter` compare une signature : fenêtre, panneau de saisie, barre latérale, réduction des
animations) ; les bonshommes ne s'animent plus en boucle au repos (seuls le clic, l'effondrement,
le retour et le survol bougent) et chaque ombre est un seul `drop-shadow`. Le suivi de géométrie de
la page (barre, accueil, navigateur intégré, onglets) est un intervalle de 600 ms qui sort tout de
suite si rien n'a changé et ne tourne pas fenêtre masquée (`tick` dans `app.js`), au lieu d'une
ancienne boucle `requestAnimationFrame` permanente. L'accueil d'origine (logo,
message, saisie) n'est pas modifié et la scène ne bloque ni le champ, ni les icônes, ni la barre,
ni le panneau.

Les flocons sont dessinés avec un sprite radial 64×64 mis en cache (`winterSprite`) : trois familles
(lointains ~70 %, moyens ~20 %, proches flous ~10 %), 80 à 140 flocons, chute lente et balancement
doux. `winterHoles()` découpe le canvas par `ctx.clip('evenodd')` pour laisser des trous : bande
du haut (54 px : barre FS Plus, boutons de fenêtre, en-tête), barre latérale (dépliée ou repliée),
bloc d'accueil (conteneur `max-w-3xl`) et champ de saisie (`.app-composer-bar`). Les flocons passent
ainsi derrière l'interface et le texte reste propre ; les trous sont recalculés dans `applyWinter`
et toutes les 500 ms dans `winterTick`. Les gerbes (`bursts`) sont dessinées après le `restore`,
sans découpe.

La photo de profil (section « Photo de profil » dans `loader/src/work/app.js`, style `.fsw-avatar-item`
dans `work.css`) remplace l'identicon généré par l'application par l'image choisie par la personne :
l'avatar d'origine (data URL SVG) est repéré sur `[data-testid=user-nav-button]`, puis un
`MutationObserver` applique la photo à toutes les images de l'utilisateur (barre latérale, menu du
compte, messages, réglages) et la retire quand on l'enlève. L'image est recadrée en carré (256 px)
dans un canvas et gardée dans le stockage local (`fsp-work:avatar`), sans envoi sur le réseau. Deux
entrées sont ajoutées au menu du compte (en bas à gauche), copiées sur « Paramètres » pour garder le
style de l'application : « Modifier la photo de profil » (ouvre un choix de fichier image) et
« Retirer la photo de profil » (remet l'avatar d'origine). Ces entrées en plus rendent le menu plus
haut que celui prévu par l'application : `avatarFitMenu`, appelée dans `avatarMenu()`, mesure le
panneau et lui met un `margin-top` négatif si son bas dépasse la fenêtre (8 px de marge), sans
toucher au `transform` de Radix. Le calcul est refait à chaque rendu du menu et au redimensionnement
de la fenêtre (`resize`).

L'export en Markdown (section « Export de la conversation en Markdown » dans `loader/src/work/app.js`)
lit les messages affichés (`[data-testid^="message-"][data-role]` et leur `[data-testid="message-content"]`)
et reconstruit le Markdown dans la page : titres (décalés sous `## Vous` / `## Assistant`), paragraphes,
gras, italique, barré, code inline, liens, listes et cases à cocher, citations, tableaux, blocs de
code (`data-streamdown="code-block"`, langue et `textContent` du `code`) et formules KaTeX (source
LaTeX lue dans `annotation`). Les boutons et icônes sont ignorés. Le bouton `#fsw-export` de la barre
du haut (`buildTopbar`, icône `download` dans `ui.js`) n'est visible que si une conversation est
affichée (`exportRefresh`, appelé par `refresh()` et le suivi périodique). Le fichier est fabriqué
avec un `Blob` et téléchargé par un lien `<a download>` en `conversation-AAAA-MM-JJ_HHmm.md` (dossier
Téléchargements), sans aucun appel réseau.

Le dépôt de fichiers (section « Dépôt de fichiers » dans `loader/src/work/app.js`, styles `.fsw-drop*`
dans `work.css`) réutilise la zone de dépôt de l'application sur le formulaire du message
(`.app-composer`) : elle vérifie les types, limite les images, envoie les fichiers et affiche leurs
aperçus. Sur Windows comme sur macOS, l'enveloppe Tauri (wry) intercepte le lâcher et prévient la
page par ses événements `tauri://drag-enter`, `drag-over`, `drag-leave` et `drag-drop` (chemin des
fichiers dans `payload.paths`). La page les écoute avec `window.__TAURI_INTERNALS__`
(`transformCallback` puis `invoke('plugin:event|listen', {event, target:{kind:'Any'}, handler})`),
affiche le calque `.fsw-drop` tant que le fichier survole la fenêtre, puis envoie les chemins au
composant natif (`fsplus:work`, op `drop`). `work-core/src/drop.rs` lit les fichiers (64 Mo et 20
fichiers au plus, type MIME d'après l'extension, base64) et écarte les dossiers et les fichiers
illisibles ; `loader/src/work.rs` et `mac/src/work.rs` répondent sans exiger de dossier de travail.
La page reconstruit des `File`, les place dans un `DataTransfer` et les donne au champ de fichiers
caché du formulaire (événement `change`), d'où le même chemin que le bouton « + » ; un repli HTML5
(`drop` dans la page) garde le même chemin si les événements du navigateur arrivent directement.
Rien n'est envoyé sur le réseau par l'addon : c'est l'application qui fait l'envoi.

Les modifications de l'IA sont enregistrées avant/après (`work-core/src/snap.rs`) pour pouvoir être
annulées seulement si le fichier n'a pas changé depuis. Tests : `cargo test --manifest-path work-core/Cargo.toml`, `cargo test --manifest-path loader/Cargo.toml`,
`node --test tools/work.test.mjs`.

Dans l'onglet **Changes** du mode Work (`loader/src/work/app.js`), quand le projet est un dépôt Git,
un champ de message et trois boutons sont ajoutés au-dessus du diff : **Commit** (nettoie le message
avec `gitCommitMessage` de `logic.js`, puis lance `git add -A` et `git commit -m`), **Push**
(`git push`) et **Créer une PR** (`githubRepoFromRemote` lit l'adresse `origin` et la branche courante,
`compareUrl` construit la page de comparaison GitHub, ouverte dans le navigateur). Les commandes
passent par le mécanisme de commande existant du mode Work, avec un délai de sécurité de 90 s ; la
sortie s'affiche et un toast confirme le résultat. Dans l'onglet **Actions**, le bouton **Tout
annuler** (`undoAll()`) parcourt toutes les actions encore annulables et remet chaque fichier dans
son état d'avant (bilan des réussites et des échecs ; une action dont le fichier a changé depuis est
refusée). Tests : `tools/work.test.mjs` (`gitCommitMessage`, `githubRepoFromRemote`, `compareUrl`).

Journal technique : `%LOCALAPPDATA%\FS Plus\fs-plus.log`.

Pour ouvrir l'application une fois sans l'addon, définir la variable d'environnement `FS_PLUS_OFF=1`.

Nouveautés Colocs (logique pure dans `colocs-core.js` : `searchMessages`, `draftGet`/`draftSet`,
`messageCopyText`, `normalizePins`/`pinMessage`/`pinnedEntries`, `toggleFavorite`, `sortColocs`,
`countWords`/`draftCounts`, `groupSuggestions`, `REACTION_EMOJIS`/`normalizeReactions`/
`reactionsOf`/`toggleReaction`, `memoryMatch`/`filterMemoryBots`) : recherche dans la conversation
(loupe ou `Ctrl+F`, compteur « X sur N », ↑/↓, Échap), brouillons par conversation
(`fsp-colocs:drafts`), bouton **Copier** sur chaque réponse, messages épinglés (3 au plus,
`fsp-colocs:pins`), réactions rapides (`fsp-colocs:reactions`), favoris (`fsp-colocs:favorites`) et
tri de la liste (`fsp-colocs:sort`), compteur de mots et caractères du brouillon, suggestions de
groupe vide qui remplissent le composeur sans envoyer, filtre des mémoires. Styles `.fsw-cl-*`
dans `colocs.css`. Tests : `tools/colocs.test.mjs`.

### Colocs (agents IA, portage d'OpenMausBot)

L'onglet **Colocs** (bouton `#fsw-mode-colocs` de la barre du haut, emoji 🫂) est le
portage réel et adapté d'OpenMausBot (Apache 2.0), sans serveur Node ni Electron : voir
`vendor/openmausbot/PORT.md`, les sources reprises dans `vendor/openmausbot/upstream/` et la
licence et la notice d'origine (`vendor/openmausbot/LICENSE`, `NOTICE`). Tout vit dans la page, à
côté du mode Work.

- `loader/src/work/colocs-core.js` : logique pure (`window.fsColocsCore`). `MODELS` liste les 14
  modèles FranceStudent IA (`{id, apiId, label, provider}`), avec `resolveModel(profileModel,
  appModel)`, `modelLabel`, `modelGroups`, `supportsTools` et `toolsFor(profile, model)` (seuls
  OpenAI et Anthropic reçoivent des outils, comme dans l'app officielle ; Ministral 3 14B répond en
  texte seul). `PRESETS` contient 25 modèles : les 18 bots repris de `ready-bots.ts` et adaptés en
  français (`id`, `category`, `label`, `emoji`, `tone`, `role`, `hint`, `instructions`, `tryAsking`,
  `tools`), puis 3 modèles propres à FS Plus (`revisions`, `emploi`, `budget`) et 4 modèles Roblox
  (`roblox-script`, `roblox-build`, `roblox-ui`, `roblox-qa` : Luau, Brick, Pixel, Playtest) ;
  `CATEGORIES` leurs 7 catégories (dont `roblox`), `TEAM_PRESETS` l'équipe complète,
  `ROBLOX_TEAM_PRESETS` et `TEAM_TEMPLATES` les modèles d'équipe (`general`, `roblox`,
  `teamTemplateById`) et `createChief()` le profil Colocs Chief of Staff (`chief: true`, non
  supprimable, emoji 🫂). `normalizeProfile` borne aussi
  `model` (0 = modèle de l'application), `memory` (4000 caractères), `access` (`ask` ou `full`),
  `grants`, `chief` et `presetId`. Il migre aussi automatiquement un ancien profil chief nommé
  `MausBot` vers `Colocs` (nom et emoji 🫂, et préfixe des instructions). Approbations : `grantKey`, `isGranted`, `addGrant`,
  `needsApproval(name, profile, args)` (« Toujours autoriser » : clé `edit_files` pour
  `edit_file`/`write_file`, clé `run:<commande>` pour `run_command`). Mémoire :
  `extractMemory(text)` retire les lignes `[memoire] ...` et renvoie les notes, `appendMemory(memory,
  notes)` les ajoute (dédupliquées, 4000 caractères au plus). Conversations : `threadTitle(messages)`
  titre une conversation d'après le premier message. `trimMessages` borne chaque message (80 par
  conversation, 12 000 caractères) et garde les messages `role: 'delegate'` (`to`, `toName`,
  `toEmoji`, `question`, `answer`, `state`) ainsi que `files` sur un message utilisateur (`{name,
  id, kind}` ; `MAX_ATTACHMENTS` = 10, `MAX_FILE_SIZE` = 25 Mo). Groupes : `MAX_GROUPS` 50,
  `MAX_GROUP_MEMBERS` 12, `normalizeGroup`/`normalizeGroups` (`{id, name, emoji, members[2..12],
  createdAt}`), `groupTitle`, `groupMembers`. Conversations : `sortThreads` place les conversations
  épinglées (`pinned`) en tête ; chaque conversation garde `pinned` et `archived`. Recherche :
  `searchColocs({bots, groups, threads, query})` cherche sans accents dans les noms, rôles,
  mémoires, titres et messages (groupes compris) et renvoie au plus 40 résultats cliquables
  (`{kind, ownerId, threadId, name, emoji, title, snippet}`). File d'attente : `MAX_QUEUE` 20,
  `normalizeQueue`, `queueAdd`, `queueRemove`, `queueEdit`, `queueFront`, `queueMove` et
  `queueShift` manipulent une liste `[{ id, text, files }]` sans la modifier. Profils : `profileExport(profile)` et
  `parseProfileFile(raw)` lisent et écrivent le JSON `fsplus-coloc` version 1 (sans id, ni chief, ni
  grants ; un profil importé est recréé avec un id neuf). Export : `threadToMarkdown(owner,
  messages, french)` produit le Markdown d'une conversation de Coloc ou de groupe (pièces jointes et
  délégations comprises). `buildPrompt(profile, history, userText, project,
  context)` injecte le rôle (chief ou Coloc), les instructions, la mémoire, la liste des autres
  Colocs (`context.colocs`), les outils et l'accès (`ask`/`full`), le dossier du projet et, pour
  une délégation (`context.delegated`), la consigne de réponse directe. `historyText`, `toolLabel`,
  `stepFamily`, `stepTarget`, `lastPreview`, `parseMarkdown`, `parseInline` et `parseSseBlock`
  complètent l'API.
- `loader/src/work/colocs.js` : interface et runtime (`window.fsWorkColocs` : `open()`, `close()`,
  `toggle()`, `isOpen()`). Branding Colocs (en-tête de liste, crédit « Adapté d'OpenMausBot ·
  Apache 2.0 »), couronne sur le Coloc chief, galerie des 21 modèles filtrable par catégorie dans
  la modale **Nouveau**, sélecteur de modèle groupé dans l'en-tête et dans la modale, champ
  mémoire, réglage d'accès et réinitialisation des autorisations. Le runtime est indexé par
  identifiant de conversation (`state.running`, `state.asks`, `state.streaming`, `state.errors`,
  `state.cleared`) : chaque Coloc peut avoir plusieurs conversations et plusieurs d'entre elles
  peuvent tourner en parallèle. Cartes d'accord **Refuser / Autoriser / Toujours autoriser** ;
  « Toujours autoriser » ajoute la clé aux `grants` du Coloc. Mémoire : `extractMemory` est
  appliqué à chaque texte du modèle avant affichage et les notes sont ajoutées à `bot.memory`.
  Délégation : le bouton **Déléguer** du compositeur envoie la question à un autre Coloc (son
  modèle, sa mémoire, ses instructions, sans outils), la réponse coule dans un message `role:
  'delegate'` de la conversation d'origine (« Colocs → Scout ») et peut être arrêtée.
  Groupes : bouton **Nouveau groupe** (`fsw-cl-new-grp`), modale (nom, emoji, 2 à 12 membres :
  Colocs et/ou conversations classiques, `group.chats = [{id, title, agentId}]`, choisies dans
  la liste du compte `GET /chats?limit=40&sortedBy=lastMessageAt` avec `cursor_chat_id` pour la
  suite ; une conversation membre reçoit la question par `POST /chats/{id}`
  `{content, enableCanvas, enableWebSearch, agentId, files}` et sa réponse arrive en carte
  `role: 'group'` avec `botId: 'chat:<uuid>'` ; cette conversation n'est jamais supprimée),
  `state.groups` sauvegardé dans `fsp-colocs:groups`, section **Groupes** de la barre latérale,
  envoi à tous les membres en parallèle (`Promise.allSettled`, un `AbortController` par membre,
  `run.controllers`), streaming carte par carte (`role: 'group'` avec `botId`, `name`, `emoji`,
  `text`, `state`), **Stop** global et erreurs par membre ; les membres répondent en texte seul
  (sans `clientTools`), avec `buildPrompt` et leur propre modèle et mémoire. Autres fonctions :
  trombone et pièces jointes (`MAX_ATTACHMENTS` 10, `MAX_FILE_SIZE` 25 Mo) téléversées vers
  `/filesv2` puis ajoutées dans `body.files` de `/chats/stream` et `/chats/{id}` ; **file d'attente**
  par conversation (`state.queues`, `buildQueue` au-dessus du composeur : glisser pour réordonner,
  **↵** « Envoyer maintenant » via `sendQueuedNow` et `stopThreadRuntime(threadId, true)`, crayon,
  corbeille) : `submitComposer` empile quand une réponse tourne ou que la file n'est pas vide,
  `drainQueue` envoie la première demande à la fin de `runTurn`/`runGroupTurn` (sauf après
  **Arrêter**, qui met la file en pause) et `sendMessage`/`sendGroupMessage` acceptent un
  `threadId` pour répondre dans la conversation d'origine ; export de la
  conversation en Markdown ; export/import de profil JSON ; **Modifier** un message utilisateur
  (remet le texte et renvoie après suppression de la suite) et **Régénérer** la dernière réponse
  d'un Coloc ; recherche globale dans la barre latérale (`searchColocs`) ; **Épingler** et
  **Archiver** dans le menu des conversations ; gestionnaire des mémoires (bouton cerveau,
  modale avec **Enregistrer** / **Vider** par Coloc). À la fin d'une réponse (bot ou groupe),
  `sendNotify` appelle `desktop_notify` si la conversation n'est pas affichée (échec ignoré) et
  l'événement `fsw-colocs:reply` (`{ok}`) est émis sur `window` pour le Compagnon.
- `loader/src/appqueue.js` (slot `/*QUEUE*/`, après le mode Work dans `page.js`) : file d'attente
  de l'application pour **tous les modes de discussion hors Colocs** (Chat classique et Work).
  Réutilise `window.fsColocsCore` (`normalizeQueue`, `queueAdd`, `queueRemove`, `queueEdit`,
  `queueFront`, `queueMove`, `queueShift`, `MAX_QUEUE`) et les styles `.fsw-cl-queue*` de
  `colocs.css` dans le panneau `#fsp-aq`, inséré avant `.app-composer-bar` (surveillé par
  `MutationObserver` + `setInterval` 400 ms). Une conversation est occupée quand
  `[data-testid="stop-button"]` est dans `.app-composer-bar` ou que `#fsw-stop` est visible
  (`data-stopped` différent de `true`). Pendant ce temps, `keydown` Entrée sur
  `textarea[data-testid="multimodal-input"]` est intercepté en capture (sauf si le menu Work
  `#fsw-menu` est ouvert, si `data-fsp-colocs` ou `data-fsp-plan` est sur `<html>`, ou si un
  autre champ est visé) : le texte est empilé par conversation (`Map` en mémoire, clé = uuid de
  `/chat/{uuid}`), le champ vidé par le setter natif + événement `input`, le panneau
  s'affiche. À la fin de la réponse (occupé → libre), `pump()` remplit le champ avec la première
  demande, clique `[data-testid="send-button"]` (ou Entrée) et remet le brouillon éventuel après
  l'envoi ; si rien ne part en 2,5 s, la demande revient en tête et la file se met en pause.
  Arrêter (`stop-button` ou `#fsw-stop`) met la file en pause (`paused`), **↵** (`sendNow`) passe
  la demande en tête et coupe la réponse en cours (`forceNext`) ; un clic sur Envoyer avec une
  file en attente empile le texte puis suit la file (`enqueue`). Chaque ligne : glisser pour
  réordonner, **↵**, crayon, corbeille.
- `loader/src/import.js` (slot `/*IMPORT*/`, après la file d'attente dans `page.js`) et
  `loader/src/work/import-core.js` (partie Work, avant `app.js`) : import des conversations. Dans
  la fenêtre « Importer une conversation » de l'application (`#external-chat-url`, suivie par
  `MutationObserver`), un sélecteur `.fsw-imp-choice` ajoute **ChatGPT | Codex | Claude** (styles
  `.fsw-imp-*` dans `loader/src/work/import.css`, logos `/icons/openai.svg`,
  `/icons/codex-openai.svg` et `/icons/claude-color.svg` en SVG inline). En mode ChatGPT, le
  formulaire de l'application reste tel quel ; un clic sur son bouton d'envoi arme
  `pendingChatGpt` et, quand l'application navigue vers `/chat/<uuid>` (hors conversation
  locale), `window.fsWorkNav.chat()` repasse en mode Chat. En mode Codex ou Claude : le lien de
  partage `https://chatgpt.com/s/cx_<32 hex>` (validé par `parseCodexLink`) ou
  `https://claude.ai/share/<uuid>` (validé par `parseClaudeLink`) est lu par l'op native
  `import` (`work-core/src/import.rs`, canal `fsplus:work`, act `fetch` = `GET
  https://chatgpt.com/backend-api/wham/shared_threads/cx_…`, act `fetch_claude` = `GET
  https://claude.ai/api/chat_snapshots/<uuid>?rendering_mode=messages&render_all_tools=true`),
  puis rangé dans `<données FS Plus>/imports/<uuid>.json` (`save`, `load`, `list`, `delete`, clé
  `chatId`, champ `source` = `codex` ou `claude`). `codexThreadToChat` garde `userMessage` et
  `agentMessage` (ignore `reasoning` et `fileChange`) ; `claudeSnapshotToChat` garde les blocs
  `text` des messages `human` et `assistant` (ignore `thinking`, `tool_use` et `tool_result`).
  L'interception de `window.fetch` (la plus externe, posée après le mode Work) répond à
  `GET /chats/<id>` (`detailOf`, ou `mergeDetail` = historique local + premier message + messages
  serveur `slice(1)` une fois la conversation envoyée), injecte les conversations non envoyées
  dans `GET /chats` (`summaryOf`), gère `PATCH`/`DELETE` locaux et, au premier message
  (`POST /chats/<id>`), crée la conversation par `POST /chats/stream` avec `chatId` = uuid local
  et   `initialContent` = `buildSeed` (transcription + « Nouveau message : … », source Codex ou
  Claude selon `chat.source`), puis renomme par
  `PATCH /chats/<uuid> {title}`. `openImported` ouvre `/chat/<uuid>` puis `window.fsWorkNav.work()`
  pour Codex ou `window.fsWorkNav.chat()` pour Claude.
  Les erreurs (lien invalide, conversation introuvable ou vide) s'affichent dans `.fsw-imp-error`.
- `tools/import.test.mjs` : tests de `import-core.js` (liens Codex et Claude, transcriptions,
  contexte du premier message, fusion avec la conversation du serveur).
- `loader/src/work/colocs.css` : styles `.fsw-cl-*` et `#fsw-colocs` (menus modèle et conversations,
  groupes, messages, pièces jointes, mémoires, palette de recherche, modale, mémoire, délégation,
  carte d'accord). En Liquid Glass (`html[data-lg-on]`), le panneau
  reçoit `data-lg="panel"` et un `backdrop-filter` de flou posés par `glass/src/lib.rs`, avec une
  teinte bleutée translucide définie dans ce fichier.
- `tools/colocs.test.mjs` : tests de la logique pure (`node --test tools/colocs.test.mjs`), 44 tests
  (profils, presets, groupes, pièces jointes, épingles/archives, recherche, profils JSON, Markdown).

Intégration à la barre du haut (`loader/src/work/app.js`) : troisième bouton `#fsw-mode-colocs` de
`.fsw-switch`, libellé **Colocs** (les identifiants `#fsw-mode-colocs`, `html[data-fsp-colocs]` et
`window.fsWorkColocs` ne changent pas). `open()`/`close()` posent l'état lu par `refresh()`, qui
pose ou retire `html[data-fsp-colocs]`, masque les contrôles propres à Work (projet, agent,
onglets, statut, Stop, panneau) et laisse `applyHome()` en repos ; `window.fsWorkRefresh` permet à
`colocs.js` de redessiner la barre. La grande surface `#fsw-colocs` est fixe (mêmes marges que
`#fsw-dock`, `z-index` sous la barre) et recouvre la conversation officielle tant que l'onglet est
ouvert. Les fichiers sont ajoutés aux listes de `loader/build.rs` et `mac/build.rs` (CSS concaténé
après `work.css`).

Données : `localStorage`, clés `fsp-colocs:list` (profils), `fsp-colocs:groups` (groupes),
`fsp-colocs:threads` (conversations par Coloc ou par groupe : `{id, title, at, messages, pinned,
archived}`), `fsp-colocs:active` (conversation ouverte par Coloc ou groupe), `fsp-colocs:selected`
(Coloc ou groupe ouvert) et `fsp-colocs:chief` (Colocs déjà créé). L'ancienne clé
`fsp-colocs:chats` (une conversation par Coloc) est migrée automatiquement vers `threads` au
chargement. Au premier lancement, Colocs Chief of Staff est ajouté en tête de liste. Chaque envoi
ouvre une conversation temporaire côté FranceStudent IA (`POST /chats/stream` avec `initialContent`
= `buildPrompt()` et `agentId` = modèle résolu par `resolveModel(profile.model, fs.agentId)`, puis
`POST /chats/{id}` avec `toolResults`), lit le flux SSE (`response.output_text.delta`, `completed`,
erreurs), puis supprime la conversation (`DELETE /chats/{id}`) ; l'historique local de la
conversation est renvoyé dans le prompt. Les appels passent par le wrapper `fetch` avec
`window.__fspColocCall` pour contourner les préparations de `pc.js`, `mcp.js` et `app.js` et le
suivi de `follow.js` (aucune consigne Work/PC ajoutée, arrêt et file d'attente immédiats). Outils : `clientTools` n'est envoyé que pour un modèle OpenAI ou
Anthropic (`toolsFor`) et l'API n'accepte que les 6 outils fixes (`list_directory`, `read_file`,
`search_files`, `edit_file`, `write_file`, `run_command`) ; exécution par
`invoke('desktop_tools_run')` avec le même drapeau pour les cinq premiers et op native `shell` du
canal `fsplus:work` (identifiants `910000000 + n`, comme `pc.js`) pour `run_command`. Une carte
**Refuser / Autoriser / Toujours autoriser** est posée dans le fil avant toute modification de
fichier ou commande non couverte par les `grants` ou l'accès complet ; un refus renvoie un résultat
d'outil `isError` au modèle. Comme l'API n'accepte aucun outil personnalisé, la mémoire utilise la
ligne `[memoire] ...` en fin de réponse et la délégation passe par le bouton **Déléguer** (action
visible de l'utilisateur) plutôt qu'un appel d'outil caché.

Nouveautés Planifier (helpers dans `plan-core.js`) : 3 modèles de plus (`veille-bourses`,
`plan-revisions-examen`, `bilan-mensuel`, 16 au total), `searchTasks`/`fold`, `TASK_STATUSES`/
`taskStatus`/`filterByStatus` (`fsp-plan:status`), `sortTasks` (`fsp-plan:sort`),
`tasksToJson`/`parseTasksFile`/`planFilename`/`mergeTasks` (export et import avec fusion sans
écrasement, limite de 50 tâches), `snoozeTask` (+1 h / +1 jour, refusé pour une tâche en pause ou
terminée), `runsOnDay`/`weekOverview`/`filterByDay` (frise des 7 jours), `togglePin`/`sortedTasks`
(`fsp-plan:pinned`), `runStats` (bilan des exécutions) ; bouton **Copier** sur chaque résultat.
Styles `.fsw-pl-*` dans `plan.css`. Tests : `tools/plan.test.mjs`.

### Planifier (tâches planifiées de Colocs)

L'onglet **Planifier** permet de planifier des tâches que **Colocs** exécute
automatiquement (par exemple une veille d'info chaque semaine). L'interface l'appelle Colocs,
mais c'est un module **séparé des conversations des bots** : aucun bot à choisir,
aucun appel à `fsWorkColocs`, aucune conversation créée dans `fsp-colocs:*`, et il ne lit pas la
liste des bots. `loader/src/work/plan-core.js` porte la logique pure (`window.fsPlanCore`, sans DOM ni
stockage) : bornes `MAX_TASKS` 50, `MAX_NAME` 80, `MAX_PROMPT` 4000, `MAX_RUNS` 8,
`MAX_RUN_TEXT` 12000 ; `FREQUENCIES` `['once', 'daily', 'weekly', 'monthly']` ; `WEEKDAYS`
(7 entrées `{value, label, short, en, enShort}` avec `value` = numéro `getDay`, 0 = dimanche,
1 = lundi) ; `CATEGORIES` (6 entrées dont `all` : `all`, `veille`, `quotidien`, `etudes`,
`travail`, `perso`) ; `TEMPLATES` (13 modèles `{id, label, emoji, category, hint, frequency,
time, weekday?, weekdays?, day?, offsetDays?, prompt}` : `veille-ia`, `veille-sujet`, `points-matin`,
`plan-demain`, `motivation`, `bilan-semaine`, `suivi-projet`, `idees-contenu`, `quiz-revision`,
`point-budget`, puis `revisions-espacees` (hebdomadaire `weekdays: [1, 4]`, lundi et jeudi à 18:00),
`suivi-notes` (vendredi à 17:30) et `rappels-echeances` (quotidien à 08:00)). Helpers : `dayKey`, `isDayKey`, `parseDay`, `addDays`, `diffDays`, `timeValid`,
`parseTime`, `newId`, `clipText`, `cleanName`, `cleanPrompt`, `normalizeModel(value)` (entier 0
ou négatif : `0` = modèle de l'application, sinon id FranceStudent IA comme `-1002`, `-2002`,
`-4003` ; toute autre valeur → `0`), `templateById`, `templatesIn`,
`templateDraft(templateId, now)` (renvoie notamment `model: 0`). Planification : `computeNextRun(task, from)` renvoie la
prochaine date locale strictement après `from` (une fois : date + heure, `null` si passée ;
quotidien : aujourd'hui ou demain à l'heure dite ; hebdomadaire : prochain jour de la liste
`weekdays` (triée, avec repli sur `weekday` pour les anciennes tâches) à l'heure dite, la semaine
suivante si l'heure est passée ; mensuel : jour `day` borné au dernier
jour du mois, ex. 31 → 28/29 février, sur 24 mois). `dueTasks(tasks, nowMs)` liste les tâches
actives dont `nextAt` est dû, triées par `nextAt`. `advanceAfterRun(task, now)` désactive une
tâche `once` (`enabled: false`, `nextAt: 0`) et donne aux récurrentes leur prochain créneau.
`addRun(task, run)` ajoute un run en tête (max `MAX_RUNS`) et met à jour `lastRunAt` ; un run
propre vaut exactement `{id, at, ok, text, error}`. `makeTask(input, now)`,
`updateTask(task, patch, now)` (recalcule toujours `nextAt` depuis `now` ; `patch.model` change
le modèle), `normalizeTask`/`normalizeTasks` (nettoie les tâches stockées, ignore d'anciens
champs de bot, normalise `model` via `normalizeModel` — une ancienne tâche sans `model` prend
`0`, ids uniques, 50 tâches au plus) et `syncTasks(tasks, now)` (recalcule `nextAt` des
récurrentes actives à 0). Gestion : `duplicateTask(task, now, makeId)` crée une copie neuve
(id neuf, `enabled: true`, `nextAt` recalculé, sans historique de runs), `setAllEnabled(tasks,
enabled, now)` active ou met en pause toutes les tâches (sans toucher aux tâches en cours côté
interface) et `taskToMarkdown(task, FR)` exporte une tâche et son historique en Markdown.
Libellés FR/EN : `scheduleLabel`, `shortSchedule`, `nextRunLabel`, `runTimeLabel`, `weekdayLabel`,
`weekdaysLabel`, `taskStats` (`{total, active, paused}`), `nextTask`.

Données : `localStorage`, clé unique `fsp-plan:tasks` (liste de tâches `{id, name, emoji,
prompt, model, frequency, time, weekday, weekdays, day, date, enabled, createdAt, nextAt,
lastRunAt, templateId, runs}`, sans aucun champ de bot ; `model` entier : `0` = modèle de l'application
(par défaut, suit `fs.agentId`), ou id FranceStudent IA négatif comme `-1002`, `-2002`,
`-4003` ; `date` `AAAA-MM-JJ` pour `once` seulement,
`weekday` 0..6 (repli de compatibilité), `weekdays` liste triée de jours 0..6 pour une tâche
hebdomadaire, `day` 1..31, `nextAt` en millisecondes ou 0 si inactive). Au chargement,
`plan.js` supprime les anciennes clés `fsp-plan:plans` et `fsp-plan:selected` de l'ancienne
version « tâches du quotidien ». Pour ajouter un modèle, l'ajouter à `TEMPLATES` avec une
catégorie de `CATEGORIES` autre que `all`, une fréquence, une heure, un prompt et, selon la
fréquence, `weekday`/`weekdays`, `day` ou `offsetDays` ; `tools/plan.test.mjs` vérifie la cohérence
de la liste.

`loader/src/work/plan.js` gère l'état et l'interface (`window.fsWorkPlan = {open, close, toggle,
isOpen}`), avec un `Set` `running` des tâches en cours et une `Map` `controllers` (`AbortController`
par tâche) : **Arrêter** annule le `fetch` en cours, le run est enregistré comme échoué (« Arrêtée »)
et le prochain créneau reste celui prévu. La tâche peut être dupliquée (**Dupliquer**), et la barre
latérale propose **Tout mettre en pause** / **Tout réactiver** (`setAllEnabled`). Un toast cliquable
(`role="button"`) ouvre le détail de la tâche terminée ; la notification système native reste
utilisée pour les lancements automatiques mais n'est pas cliquable (l'API `desktop_notify` ne
transmet pas le clic). Le planificateur tourne en permanence
tant que la page est ouverte : `loadState()` au démarrage du script, `tick()` toutes les 15 s
(`TICK_MS`), premier contrôle 4 s après le lancement, `tick()` au retour de visibilité
(`visibilitychange`) et à l'ouverture de l'onglet. `tick()` synchronise les tâches
(`C.syncTasks`) puis lance les tâches dues (`C.dueTasks`). `executeTask(task, {auto})` avance
`nextAt` AVANT l'appel réseau pour un lancement automatique ou une tâche `once` (elle ne peut
pas se rejouer en boucle), appelle `runAiTask(task)`, puis enregistre le run avec `C.addRun`
(succès ou erreur), sauvegarde, met à jour l'affichage, affiche un toast si l'onglet est ouvert
et, pour un lancement automatique, tente une notification système `desktop_notify` en silencieux
(`try/catch` et `.catch(() => {})`). Un événement `fsw-plan:run` (`{taskId, ok}`) est émis sur
`window` à la fin de chaque exécution. Un lancement manuel d'une tâche récurrente ne change pas
son prochain créneau.

`runAiTask(task)` est autonome et sans lien avec les conversations des bots : il lit la session
avec `window.__TAURI_INTERNALS__.invoke('desktop_session')`, choisit le modèle avec
`taskModelId(task)` (le `model` de la tâche s'il est valide via `window.fsColocsCore.modelById`
ou un entier négatif, sinon le modèle actif de l'application `appModelId()` : `fs.agentId`
validé par `modelById`, repli `-1002`) et envoie directement un
`POST https://api.francestudent.org/chats/stream` avec les en-têtes de l'application
(`authorization`, `francestudent-client-platform: web_fs_ai`, `francestudent-device-id` si
présent), `agentId`, un `chatId` neuf, `enableCanvas: false`, `enableWebSearch: false`,
`isIncognito: false`, `isPrivate: true` et `initialContent` commençant par l'identité « You are
Colocs, the user's AI assistant in FS Plus. » puis la phrase de tâche planifiée
(« Scheduled task... ») et la consigne. AUCUN `clientTools` n'est envoyé et `window.fsWorkColocs`
n'est jamais appelé : aucune conversation n'est créée dans Colocs. Le flux SSE est lu localement (lecteur `res.body.getReader()` ou
`res.text()`, blocs séparés par `\n\n`, lignes `data:` JSON : deltas
`response.output_text.delta` accumulés, contenu final de `completed` avec `message.content`,
erreurs `error`/`failed`/`response.failed`/`response.error`), avec un délai maximal de 180 s
(`AbortController`). En `finally`, un `DELETE /chats/{chatId}` supprime silencieusement le chat
créé côté serveur. Une réponse vide ou une erreur API fait échouer le run et affiche le message
dans l'historique.

Interface (`plan.js`, `plan.css`) : la racine `#fsw-plan.fsw-pl` est posée dans `body` au premier
`open()` et affichée par `html[data-fsp-plan] #fsw-plan` (mêmes marges que `#fsw-colocs`,
`z-index` 45, fond opaque `#0b0d12` hors verre). En Liquid Glass (`html[data-lg-on]`),
`glass/src/lib.rs` habille `#fsw-colocs` et `#fsw-plan` avec `apply(..., "panel", ..., 10.0)` :
`data-lg="panel"` et un `backdrop-filter` de flou (plus léger que le filtre SVG sur une si
grande surface), et leurs fenêtres `role=dialog` / `role=alertdialog` en `floating` (réfraction
SVG). Les listes (`role=listbox`), menus et champs internes sont exclus des boucles `FLOATING`
et `FIELDS` du moteur pour garder leur style ; le `MutationObserver` sur `<html>` surveille aussi
`data-fsp-colocs` et `data-fsp-plan` pour relancer le balayage à l'ouverture de l'onglet.
`colocs.css` et `plan.css` définissent les teintes translucides (bleu pour Colocs, ambré pour
Planifier) et rendent les surfaces internes translucides ; aucun `stripGlass` / `guardGlass`
n'existe côté page. La
colonne de gauche (`.fsw-pl-side`) contient la marque, le bouton **Nouvelle** et la liste triée
(en cours, actives par prochaine exécution, en pause, terminées) avec compteurs actives / en
pause. Les textes de l'interface disent « Colocs » (sous-titre « Tâches de Colocs », héros
« Planifie ce que Colocs fait pour toi », « Ce que Colocs doit faire », « Consignes données à
Colocs »). La zone principale affiche soit l'accueil (héros, note sur
l'application ouverte et le rattrapage, filtres de catégories, galerie des modèles), soit le
détail d'une tâche (consignes, prochaine et dernière exécution, modèle affiché par
`modelDisplay(task)` : « Modèle de l'application » ou le nom du modèle choisi, boutons
**Exécuter maintenant**, **Arrêter** (pendant une exécution), **Mettre en pause / Réactiver**,
**Modifier**, **Dupliquer**, **Supprimer**, export Markdown de la tâche et de son historique
(bouton téléchargement, `C.taskToMarkdown`), historique des runs avec **Afficher tout**). Les réponses de Colocs sont rendues en Markdown
simple et sûr par les fonctions locales `appendInline` et `renderRichInto` (titres `h3`/`h4`,
gras, code, liens `https`, listes, paragraphes, blocs de code), uniquement avec `createElement`,
`textContent` et nœuds texte : jamais d'`innerHTML`. La modale (`kind: 'task'` pour
créer/modifier : nom, **Modèle d'IA** (`select.fsw-pl-f-model` : option `0` « Modèle de
l'application » suivie des `optgroup` par fournisseur construits avec `fsColocsCore.modelGroups()`
et une liste de secours locale des 14 modèles si le core manque), consigne, fréquence avec champ
conditionnel date / chips de jours Lun.→Dim. (plusieurs jours pour une tâche hebdomadaire, champ
`weekdays`) / jour du mois, heure ; `kind: 'confirm'` pour la
suppression) est un enfant de `#fsw-plan` (`.fsw-pl-modal`), les toasts `.fsw-pl-toast` sont
posés dans `.fsw-pl-toasts`. Le formulaire envoie `model` (entier, `0` par défaut) à
`C.makeTask` / `C.updateTask`. Tout est en français ou en anglais selon la langue de la page.

Intégration à la barre du haut (`loader/src/work/app.js`) : quatrième bouton `#fsw-mode-plan` de
`.fsw-switch` (après `#fsw-mode-chat`, `#fsw-mode-work` et `#fsw-mode-colocs`) ; `open()` /
`close()` alimentent `planOpen()` et `refresh()`, qui pose ou retire `html[data-fsp-plan]`, masque
les contrôles propres à Work (projet, agent, onglets, statut, Stop, panneau) et laisse
`applyHome()` en repos, comme pour les Colocs. Les boutons Chat, Work et Colocs ferment l'onglet
Planifier (`leavePlan()`) avant d'ouvrir leur vue, et `Alt+W` le ferme aussi. Les fichiers
`plan-core.js` et `plan.js` sont ajoutés aux listes de `loader/build.rs` et `mac/build.rs`
(après `colocs.js`, avant `comp.js` et `app.js`) et `plan.css` est concaténé après `work.css` et
`colocs.css` (et `extras.css` après `plan.css`). Tests : `tools/plan.test.mjs` (`node --test
tools/plan.test.mjs`), 22 tests, sans DOM ni réseau (jours multiples, `duplicateTask`,
`setAllEnabled`, `taskToMarkdown`, 13 modèles). Limites : pas de lancement par le planificateur du
système (Windows `schtasks` ou macOS `launchd`) quand l'application est fermée — elle doit rester
ouverte et une tâche manquée part au prochain lancement ; la notification système n'est pas
cliquable.

Ajouts des extras : commandes de palette **Aller à Skills**, **Ouvrir les paramètres** (clic sur
`[data-testid="user-nav-button"]` puis sur l'entrée Paramètres), **Nouvelle conversation** et
**Annuler la dernière restauration** (`fsp-extras:undo-backup`, copie de l'état avant restauration,
exclue des sauvegardes), historique des 5 dernières commandes (`fsp-extras:palette-recent`,
`parseRecent`/`pushRecent`/`recentActions`), raccourcis affichés dans la palette
(`fsw-ex-item-key`), recherche dans l'aide (`filterHelp`, `#fsw-ex-help-input`), raccourcis globaux
`Ctrl+Alt+W` / `Ctrl+Alt+C` / `Ctrl+Alt+P` (basés sur `e.code`, AltGr ignoré), bouton **Tout
fermer** quand 2 notifications ou plus sont affichées (`syncToastClear`, `dropToast`,
`clearToasts`). La navigation dans l'application passe par le bouton de la barre latérale
(`sidebarItem`) ou par `history.pushState` + `popstate` (`pushRoute`), sans rechargement de page.
Tests : `tools/extras.test.mjs`.

### Extras (palette, aide, sauvegarde et mode économie)

Nouveaux fichiers, autonomes et chargés après `app.js` : `loader/src/work/extras-core.js` (logique
pure, `window.fsWorkExtrasCore`), `loader/src/work/extras.js` (interface et événements,
`window.fsWorkExtras`) et `loader/src/work/extras.css` (styles `.fsw-ex-*` et règles du mode
économie). Ils sont ajoutés aux listes de `loader/build.rs` et `mac/build.rs` (`extras-core.js` puis
`extras.js` après `app.js` ; `extras.css` concaténé après `plan.css`). Tests :
`tools/extras.test.mjs` (`node --test tools/extras.test.mjs`), 11 tests.

- **Extras purs (`extras-core.js`)** : `BACKUP_APP` (`fs-plus`), `BACKUP_VERSION` 1,
  `BACKUP_PREFIXES` (`fsp-colocs:`, `fsp-plan:`, `fsp-work:`, `fsp-mcp:`, `fsp-extras:`),
  `BACKUP_EXCLUDE` (`fsp-work:mk:`, le cache des marketplaces), `isBackupKey`, `collectBackup`,
  `makeBackup(storage, now)` (objet `{app, version, at, keys}`), `parseBackup(text)` (validation
  `{ok, backup}` ou `{ok: false, error}`), `backupSummary(parsed)` (`{colocs, plan, work, total}`),
  `restoreBackup(storage, parsed)` (remplace les clés sauvegardées, garde les autres),
  `backupFilename(now)` (`fs-plus-sauvegarde-AAAA-MM-JJ-HHmm.json`), `fold`, `filterActions(actions,
  query)`, `moveIndex(current, length, delta)`, `ecoOn(raw)`, `toggleEcoValue(raw)` et
  `companionMood(event, detail)`.
- **Palette de commandes** : `Ctrl+K` (ou `Cmd+K`), bouton loupe `#fsw-ex-palette-btn` inséré dans
  `#fsw-topbar` avant `#fsw-winter-toggle` ; flèches haut/bas, `Entrée`, `Échap` ; actions
  disponibles : Chat, Work, Colocs, Planifier, export de la conversation en Markdown, effet hiver,
  mode économie, Compagnon, sauvegarde, restauration et aide. La navigation utilise
  `window.fsWorkNav = {chat, work}` si `app.js` l'expose, sinon les API `fsWorkColocs` /
  `fsWorkPlan` ou les boutons de la barre.
- **Centre d'aide** : `F1` ou bouton `#fsw-ex-help-btn` (barre du haut) ; fenêtre `#fsw-ex-help` avec
  8 sections (bien démarrer, Colocs, Planifier, Contrôle du PC, MCP et apps, Mode Work, Compagnon,
  sauvegarde et restauration) et les raccourcis clavier.
- **Sauvegarde / restauration** : la sauvegarde télécharge le JSON ; la restauration lit le fichier,
  demande confirmation dans `#fsw-ex-confirm-overlay`, applique `restoreBackup` puis recharge la
  page. Rien n'est envoyé sur le réseau.
- **Mode économie** : bascule `html[data-fsp-eco]` mémorisée dans `fsp-work:eco` (`fsp-work:eco`
  vaut `'true'` ou `'false'`), appliquée au démarrage et à chaque changement ; événement
  `fsw-extras:eco` (`{on}`) ; coupe la neige (`.fsw-winter`) et réduit animations, transitions et
  flous (`backdrop-filter`) par CSS. Limite : il agit côté page et ne change pas la cadence de
  capture native de Liquid Glass.
- **Compagnon** : `extras.js` écoute `fsw-plan:run` et `fsw-colocs:reply`, calcule l'humeur avec
  `companionMood` (`done` ou `error`) et émet `pets-v2:activity` (`{detail: 'done' | 'error'}`),
  ce qui fait réagir le Compagnon Windows. Limites : le Compagnon reste indisponible sur macOS,
  la version macOS n'est pas notariée, le planificateur système n'est pas utilisé quand
  l'application est fermée, le terminal Work n'est pas interactif, Browse n'existe pas sur Mac et
  une modification de l'IA ne montre pas de diff à accepter avant de s'appliquer.

### Quota d'usage (indicateur global)

Nouveaux fichiers, autonomes et chargés en dernier : `loader/src/work/quota-core.js` (logique pure,
`window.fsWorkQuotaCore`), `loader/src/work/quota.js` (interface, `window.__fspQuota`) et
`loader/src/work/quota.css` (styles `.fsw-quota*`). Ils sont ajoutés aux listes de
`loader/build.rs` et `mac/build.rs` (`quota-core.js` avec les helpers, `quota.js` après `extras.js` ;
`quota.css` concaténé après `extras.css`). Tests : `tools/quota.test.mjs`
(`node --test tools/quota.test.mjs`).

- **Contrat de `window.fsWorkQuotaCore`** : `API` (`https://api.francestudent.org`), `CACHE_KEY`
  (`fsp-quota:cache`), `BUCKET_LABELS`, `bucketLabel(bucket, lang)`, `bucketName(bucket, lang)`,
  `clampPercent`, `level(usedPercent)` (`ok`, `warn` dès 70, `danger` dès 90), `formatPercent`,
  `formatDuration` (« 5 h 12 min », « 12 min », « 45 s »), `resetText(resetAt, now, lang)`
  (« Réinitialisation dans … » ou « Réinitialisation bientôt »), `normalizeUsage(raw)` (lit
  `chatBudget` et `rateLimits` de `/user/usage` : `{ chat, limits, powerUp }`),
  `normalizeCredits(raw, now)` (`{ available, active }` depuis `/user/rate-limit-credits`),
  `otherLimits(usage)` (retire `chat-write-user-hourly-v1`, garde les buckets par modèle),
  `quotaStatus(usage, lang)` (`{ percent, level, text }` pour la pastille) et
  `buildView(usage, credits, now, lang)` (tous les textes du panneau : budget chat, autres limites,
  boosts, notes). Le paramètre `lang` est une chaîne : `en…` donne l'anglais, tout le reste le
  français.
- **Fenêtre « contexte »** : `parseContext` lit le texte de la fenêtre de jetons de l'application et
  `contextView` le simplifie. `quota.js` masque alors le contenu d'origine (`data-fsw-ctx`) et affiche
  `.fsw-ctx`. Si un seul chiffre n'est pas reconnu, la fenêtre d'origine reste telle quelle.
- **Accueil (`app.js`, `syncAccessBar`)** : dossier, droits (`desktop_tools_settings` et
  `desktop_tools_update` avec `{ patch }`) et contrôle du PC (`fsplus:control:…`) sous la zone de saisie.
- **Interface (`quota.js`)** : IIFE `window.__fspQuota`, pastille `#fsw-quota-btn` posée à droite du
  bouton du modèle (petite jauge, `data-place=model`) ou, si le modèle est introuvable, dans
  `#fsw-topbar` avant `#fsw-winter-toggle` (anneau SVG `.fsw-quota-ring` / `.fsw-quota-arc`,
  `data-level` et `data-state`), panneau `#fsw-quota-pop` (ajouté à `document.body`, fermé par
  `Échap` ou un clic dehors) avec `#fsw-quota-refresh`, `#fsw-quota-close` et
  `#fsw-quota-settings`. Le réglage ouvre les réglages de l'application (clic sur
  `[data-testid="user-nav-button"]` puis `[data-testid="user-nav-item-settings"]`) et tente
  d'ouvrir la page **Utilisation**. Les valeurs viennent de `GET /user/usage` et
  `GET /user/rate-limit-credits` avec le jeton `desktop_session` (même appel que `colocs.js`) ;
  échec de `/user/rate-limit-credits` toléré. Cache de la dernière réponse brute dans
  `fsp-quota:cache` (`{ at, usage, credits }`) pour un affichage immédiat au démarrage.
- **Rafraîchissement** : toutes les 60 s quand l'application est visible, au retour sur la fenêtre
  (`visibilitychange`, `focus`, si la dernière lecture a plus de 15 s), après `fsw-colocs:reply`
  et `fsw-plan:run` (2,5 s après), sur l'événement `fsw-quota:refresh` et par **Actualiser**
  (bouton ignoré pendant une lecture ou moins de 5 s après la précédente). Le panneau ouvert se
  redessine toutes les 30 s pour le compte à rebours. Sans donnée : la pastille affiche `—` et
  l'info-bulle « Quota indisponible ».

### Interface alternative « Lumo » (Paramètres > Apparence)

Nouveaux fichiers, autonomes et chargés en dernier : `loader/src/work/lumo.js` (interface,
`window.fsLumo`) et `loader/src/work/lumo.css` (habillage et section de réglages). Ils sont ajoutés
aux listes de `loader/build.rs` et `mac/build.rs` (`lumo.js` après `quota.js` ; `lumo.css` concaténé
après `import.css`).

- **Installation** : section `#fsw-lumo-settings` insérée dans Paramètres > Apparence, après le choix
  du thème, `#lg-settings` et `#fs-plus` (même emplacement que le verre et FS Plus), retirée quand la
  page Apparence se ferme. Le bouton `#fsw-lumo-toggle` installe ou retire l'interface ; l'état est
  gardé dans `fsp-extras:lumo` (`on` ou `off`, donc inclus dans la sauvegarde FS Plus). La palette
  (`Ctrl+K`) a aussi l'action « Interface Lumo : installer ou retirer ».
- **Fonctionnement** : l'attribut `html[data-fs-lumo]` active le thème sombre violet (variables CSS
  de l'application, fond quasi noir, halo dégradé derrière l'accueil), la barre latérale arrondie
  `#0f0f15` avec la marque `FranceStudent IA` et une mascotte chat SVG, et la classe `dark` sur
  `<html>` (retirée au retrait si Lumo l'a ajoutée). Sur l'accueil, le bloc d'origine (logo, message,
  réseaux sociaux) est masqué et remplacé par la mascotte et « Comment puis-je vous aider ? » ; la
  saisie de l'application reste inchangée (déplacée au milieu par `applyHome`). Le module ajoute la
  mention « Protégé par FranceStudent » sous la saisie, le pied de page (À propos, FranceStudent IA,
  Aide) et l'illustration livres et cadeaux à droite. Le bouton violet « Nouvelle discussion » de la
  barre latérale remplace la ligne d'origine et déclenche le même bouton. Décorations retirées et
  attributs nettoyés au retrait ; le DOM de React est surveillé (MutationObserver + intervalle
  600 ms) pour remettre les décorations si l'application les efface. Liquid Glass est masqué tant que
  Lumo est actif.

## Compiler

Il faut Rust (avec la cible `wasm32-unknown-unknown`), `wasm-bindgen-cli` 0.2.100 et Node.js, puis :

```powershell
.\build.ps1
```

L'installateur est créé dans `dist\`.

## Compiler sur macOS

Sur un Mac, avec Rust (cibles `wasm32-unknown-unknown`, `aarch64-apple-darwin`,
`x86_64-apple-darwin`), `wasm-bindgen-cli` 0.2.100, Node.js et les outils Xcode :

```sh
chmod +x mac/build.sh
mac/build.sh
```

`dist/fsplus.dylib` (addon universel signé ad-hoc) et `dist/mac/FS-Plus-macOS.dmg` sont créés.
Le workflow `.github/workflows/mac.yml` fait de même sur GitHub (macos-15).

FS Plus.app copie FranceStudent IA dans `~/Library/Application Support/FS Plus/App/`, y installe le
lanceur (`francestudent-gpt`, le vrai binaire devient `francestudent-gpt.real`), re-signe la copie
ad-hoc sans protection renforcée puis l'ouvre. L'addon est dans
`~/Library/Application Support/FS Plus/fsplus.dylib`, le journal dans `fs-plus.log` au même endroit.

Sur Windows, `loader/src/live.rs` capture les fenêtres derrière celle de l'application (WGC) et
détecte un fond d'écran animé sous le bureau (fenêtres `WPE*`/`EVRFullscreenVideo` de Wallpaper
Engine, WorkerW/Progman de Lively) : capture WGC, sinon repli `PrintWindow(PW_RENDERFULLCONTENT)`
sur un fil de travail. Le fond animé est dessiné par-dessus les fonds statiques (`walls`) ; sans fond
animé détecté, le comportement reste le fond statique. Journal : `glass: fond animé : ...`.
Les fenêtres d'habillage qui ne montrent aucun contenu (overlays de jeu NVIDIA `CEF-OSC-*`,
fenêtres sans activation `WS_EX_NOACTIVATE`, transparentes `WS_EX_TRANSPARENT`, ou à la fois
`WS_EX_TOOLWINDOW` et `WS_EX_LAYERED`) ne sont jamais capturées : sinon, sur le bureau, l'overlay
NVIDIA recouvrait le fond d'écran d'un cadre noir.

Quand la fenêtre de l'application n'est pas au premier plan (`GetForegroundWindow`), le rendu en
direct est gelé : aucune image n'est lue ni dessinée, le fil se réveille toutes les 300 ms, et
l'image complète est redessinée au retour. Dans `glass/src/lib.rs`, les mutations du corps de la
page (texte qui s'écrit, panneaux) déclenchent au plus un balayage complet toutes les 90 ms, avec
un dernier passage une fois la rafale finie ; le redimensionnement et le thème gardent un balayage
par image.

Sur macOS :

- `mac/src/live.rs` capture les fenêtres situées derrière celle de l'application
  (`CGWindowListCreateImage`, autorisation *Enregistrement de l'écran*) et envoie des images JPEG à la
  page ; elle les affiche dans `#lg-live` derrière son contenu, et les `backdrop-filter` existants
  les réfractent en direct. Sans autorisation, le verre utilise la photo du fond d'écran.
- `mac/src/control/` porte le contrôle du PC : commandes `fsplus` de `commands.rs` (mêmes actions
  que Windows), `CGEvent` pour la souris et le clavier, l'API Accessibilité (`AX*`) pour lire les
  éléments et le texte, `osascript` pour les accords, un *event tap* pour l'arrêt par Échap deux fois.
  Les autorisations se règlent dans **Réglages Système > Confidentialité et sécurité**.

## Publier une version

1. Augmenter la version dans `loader/Cargo.toml`, `setup/Cargo.toml` et `mac/Cargo.toml` (ainsi que
   `loader/Cargo.lock`, `setup/Cargo.lock` et `mac/Cargo.lock`). Pour une pré-version, l'ordre est
   `1.0.0-rc.1`, puis `1.0.0-rc.2`, puis la version finale `1.0.0` (`number()` dans
   `loader/src/update.rs` et `mac/src/update.rs` classe les pré-versions avant la finale :
   `0.3.0-alpha.53` < `1.0.0-rc.1` < `1.0.0-rc.2` < `1.0.0`).
2. Placer `fsplus.dylib` (et la version macOS) dans `dist\`, puis lancer `.\release.ps1` : il signe
   la version Windows (`updates/fs-plus.txt`), la version macOS (`updates/fs-plus-mac.txt`) si
   `dist\fsplus.dylib` est présent, et met à jour le bouton de téléchargement du README.
3. Créer la version GitHub, avec le tag `v` suivi du numéro et la case *pre-release* cochée pour
   une pré-version (alpha ou release candidate, par exemple `v1.0.0-rc.1` puis `v1.0.0-rc.2`).
   Pour la finale, `v1.0.0` sans pré-version. Y joindre `FS-Plus-Setup.exe`, `msimg32.dll`,
   `fsplus.dylib` et `FS-Plus-macOS.dmg`.
   Écrire le numéro du tag alpha avec deux chiffres (`v0.3.0-alpha.05`, `v0.3.0-alpha.21`) : GitHub
   trie les releases du même jour par nom de tag (ordre alphabétique), donc `alpha.9` passerait
   devant `alpha.20`. Les tags `v0.3.0-alpha.05` à `.09` ont été renommés pour cette raison.
4. En dernier, envoyer `updates/` et `README.md` sur `main` : l'addon propose alors la version.
   Par défaut, seules les versions finales sont proposées ; une pré-version n'est proposée
   qu'aux personnes qui ont activé « Recevoir aussi les versions alpha » dans les réglages
   (fichier `alpha-channel` dans les données de FS Plus).

L'addon lit l'annonce à l'adresse de `loader/update-url.txt`, puis télécharge le fichier joint à la
version GitHub. Pour un dérivé, y mettre son propre dépôt. Sans GitHub, placer `msimg32.dll` à côté
de l'annonce et indiquer la page des changements avec `.\release.ps1 -Page https://…`.

## Signature des mises à jour

Chaque version est signée (Ed25519). L'addon refuse un fichier non signé, modifié ou plus ancien.
`Get-FileHash msimg32.dll` (ou `shasum -a 256 fsplus.dylib` sur Mac) doit donner l'empreinte
affichée par l'addon. Windows signe le domaine `fs-plus` (`sign file`), macOS le domaine
`fs-plus-mac` (`sign mac`).

La clé privée est dans `%USERPROFILE%\.fs-plus\release.key`, hors du dépôt : elle ne doit jamais être
publiée. Perdue, elle oblige chacun à réinstaller l'addon à la main.

Pour publier son propre dérivé, remplacer `loader/release.pub` par sa clé (`sign key`).
