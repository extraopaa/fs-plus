# Questions fréquentes

[← Accueil](../README.md) · [Guide d’utilisation](guide.md) · [Signaler un problème](../../../issues/new/choose)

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
`%LOCALAPPDATA%\FS Plus\mcp\blender`). Pour Blender, l'IA peut prendre une capture de la vue 3D
avec `get_viewport_screenshot` et la recevoir en image ; elle ne le fait que quand elle en a
besoin (par exemple pour vérifier une modification ou demander ton avis).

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

La consigne FS Plus envoyée avec ton message nomme `Roblox_Studio` et cette première commande.
Elle est renvoyée dans une conversation dès que la liste des serveurs change (Roblox Studio
connecté après le début de la conversation). Si l'IA dit quand même qu'elle ne voit pas Roblox
Studio alors que la carte est **Connecté**, vérifie que tu utilises un modèle **Claude ou GPT** et
que les outils de l'ordinateur sont activés (**Paramètres > Ordinateur**), comme pour le contrôle
du PC : sans l'outil `run_command`, FS Plus n'ajoute pas la consigne et l'IA ne peut pas appeler
`fsmcp`.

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
`fsmcp help` les détaille. Pour consommer moins de tokens, `fsmcp list` ne donne que les noms des
serveurs et de leurs outils (sans description), `fsmcp help` est plus court et les listes de
`fsmcp` sont coupées à 10 000 caractères (avec une note qui invite à filtrer par mot) ; le
résultat d'un outil garde sa taille complète (30 000 caractères au plus).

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

**Apps (189 apps, dont Canva, Notion, Figma, ElevenLabs, TikTok, Status 200 Uploads, Sentry, Stripe, Atlassian, Trello, GitLab, Cloudflare, MongoDB Atlas, Railway, Brevo, Qonto, Wise, Context7...) :**
dans **Paramètres > MCP**, la section Apps présente ces apps dans une grille compacte de cartes,
avec un bouton **Connecter** propre à FS Plus (la ligne Notion de l'application est reprise, les
apps connectées passent en premier). Une barre **Rechercher une app…**, des filtres par catégorie
(**Toutes**, **Connectées**, **Travail**, **Développement**, **Création**, **Finance & web**) et un
compteur (nombre d'apps et de connectées) aident à s'y retrouver ; un seul badge **FS PLUS** est
affiché dans la barre et les lignes **Prochainement** de l'application (Microsoft 365 et l'ancienne
ligne Atlassian en double) sont masquées. Liste complète : Adalo, Affinity, Ahrefs, Airtable, Airwallex, Algolia, Amplitude, Apify, Apollo.io, Appwrite,
Arcade, AssemblyAI, Atlassian (Jira, Confluence), Attention, Attio, BambooHR, Basecamp, Baserow,
Beehiiv, Better Stack, Braze, Brevo, Bright Data, Browserless, Buffer, Builder.io, Cal.com, Canva,
Capacities, Circle, Circleback, CircleCI, Cision, Clerk, ClickHouse, ClickUp, Close, Cloudflare,
Cloudinary, Coda, Cognism, Contentful, Context7, Convex, Craft, Crisp, Culture Amp, Customer.io, Datadog,
DigitalOcean, Drip, Dropbox, ElevenLabs, Everhour, Evernote, Exa, fal.ai, Featurebase, Feedly,
Fibery, Figma, Fireflies, Fly.io, Folk, Frame.io, Framer, Gamma, GitLab, GoCardless, Gorgias,
Grafana, Granola, GrowthBook, HappyScribe, Harvest, Heptabase, Heroku, HeyGen, Honeycomb, Hootsuite,
Hostinger, Hugging Face, Hunter, Icons8, iLovePDF, incident.io, Instantly, Intercom, InVideo,
Jotform, JumpCloud, Kajabi, Kit, Klaviyo, LaunchDarkly, Linear, LogRocket, Loops, LottieFiles,
Lusha, Mailchimp, MailerLite, Mailshake, Meltwater, Mem0, Mercury, Miro, Mixpanel, monday.com,
MongoDB Atlas, Mural, Mux, Neon, Netlify, New Relic, Nimble, noCRM.io, Notion, Opus Clip, Otter.ai,
Outline, Outreach, Paddle, Papermark, PayPal, Pennylane, Podio, PostHog, Postman, Prismic,
Productboard, Productive, Publer, Pylon, Qonto, Qovery, Railway, Ramp, Readwise, Reclaim, Recurly,
Resend, Retool, Rocketlane, Rootly, Runway, Salesflare, Sanity, SavvyCal, Scrapfly, ScrapingBee,
Semrush, Sentry, Sevalla, Shortcut, Slite, Smartlead, Socket, Sourcegraph, Spline, Square, Statsig,
Status 200 Uploads, Streak, Stripe, Substack, Supabase, Supademo, Tavily, Tavus, Thinkific, TickTick,
TikTok, Timely, tl;dv,
Todoist, Toggl, Trello, Typefully, Upstash, Vapi, VEED, Vercel, Vultr, Webflow, Wise, Wix, Yext, Zapier. Clique sur **Connecter** : ton navigateur
s'ouvre sur la page d'autorisation de l'app ; connecte-toi et autorise FS Plus. Aucun jeton à
créer ni à coller. La ligne affiche **Connecté** et l'IA voit les outils de l'app (designs Canva
et Figma, pages Notion, tickets Linear et Jira, dépôts GitLab, paiements Stripe et PayPal, tâches
Todoist, monday.com et Trello...) avec `fsmcp`, comme les serveurs locaux. FS Plus garde l'autorisation
dans son dossier (`%LOCALAPPDATA%\FS Plus\oauth\<app>.json`,
`~/Library/Application Support/FS Plus/oauth/` sur Mac) ; elle se rafraîchit toute seule, donc pas
besoin de te reconnecter à chaque lancement. Le serveur de l'app est ajouté à `mcp.json` avec son
adresse et le nom de l'app, sans jeton dedans (`"canva": { "url": "https://mcp.canva.com/mcp",
"oauth": "canva" }`). **Déconnecter** retire le serveur de `mcp.json` et efface l'autorisation.
Si l'app refuse la connexion ou si l'autorisation n'est plus valable, un message clair s'affiche :
clique sur **Déconnecter** puis **Connecter** pour réautoriser. Pour Figma, FS Plus s'enregistre
avec l'identité publique de Visual Studio Code, seule acceptée par le catalogue MCP de Figma.
Pour ElevenLabs, MongoDB Atlas, Toggl, Loops, Wise, Crisp, Outline, Timely, Affinity et BambooHR (sans enregistrement dynamique), FS Plus
s'identifie avec son document client public (CIMD), hébergé par GitHub Pages, et des ports locaux
fixes (47321 à 47324). Socket demande les scopes `packages:list alerts:list threat-feed:list`.
TikTok utilise son serveur MCP social officiel (enregistrement dynamique, sans compte développeur) :
ses outils de publication vidéo et photo ne sont pas encore ouverts par l'autorisation MCP standard
côté TikTok, il sert aux statistiques, aux commentaires et aux tendances. Pour publier et programmer
des vidéos TikTok, Status 200 Uploads (enregistrement dynamique, compte payant requis côté Status
200 Uploads) ou Buffer et Publer, déjà au catalogue, le permettent.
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
facteur... Tous les personnages de l'application peuvent devenir le compagnon. Ses réglages sont
dans **Paramètres > Personnalisation > Compagnon**, sous la grille des pets de l'application ; le
bouton **patte** de la barre du haut ouvre directement cette page. Tu peux y choisir le personnage
(grille avec aperçus, recherche, catégories Tous, Animaux, Personnages, Robots et objets), régler
sa **taille** (64 à 280 px), afficher ou couper les **bulles d'activité**, le renvoyer à sa place
ou l'afficher / le masquer. **Tester** montre une bulle et une réaction d'exemple,
**Réinitialiser** remet les réglages par défaut (Ours, 120 px, bulles, compagnon masqué).
Le compagnon est masqué par défaut : ouvre **Paramètres > Personnalisation > Compagnon** (ou le
bouton **patte**), puis active **Afficher le compagnon sur le bureau**.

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

Tu peux aussi lire le code et [compiler l'addon toi-même](../CONTRIBUTING.md).

Windows Defender signale parfois à tort `msimg32.dll` : `Trojan:Win32/Wacatac.B!ml`. C'est une
alerte automatique sur un fichier sans certificat, qui reproduit les fonctions d'un composant de
Windows pour se brancher sur l'application. Si l'empreinte de ton `msimg32.dll` est bien celle de
la version publiée, tu peux signaler ce faux positif à Microsoft (rubrique *Software developer*,
lien direct : https://www.microsoft.com/en-us/wdsi/filesubmission) pour qu'il soit corrigé pour
tout le monde. En attendant, tu peux ajouter le dossier `%LOCALAPPDATA%\FranceStudent IA` aux
exclusions de Windows Security, seulement après avoir vérifié l'empreinte :

```powershell
Get-FileHash "$env:LOCALAPPDATA\FranceStudent IA\msimg32.dll"
```
</details>

<details>
<summary><b>FS Plus n'apparaît pas, ou l'application demande une mise à jour à chaque ouverture</b></summary><br>

Tu ouvres sans doute l'ancienne application, **FranceStudent GPT**. Ouvre **FranceStudent IA** depuis le
menu Démarrer, ou relance `FS-Plus-Setup.exe` : il propose de corriger l'ancien raccourci.
</details>

<details>
<summary><b>FS Plus voit-il mes conversations ?</b></summary><br>

L'addon s'exécute dans la page de l'application, mais il n'enregistre pas tes conversations et ne les
envoie nulle part ailleurs. Il n'écrit rien dans tes Instructions personnalisées (le bloc `<fsplus>`
d'une ancienne version y est retiré au lancement). Quand le contrôle du PC est allumé ou qu'un
serveur MCP local est branché, il ajoute une courte consigne (une ligne) au premier message de
chaque conversation, pour que l'IA sache utiliser le PC ou les serveurs locaux même si la demande
est vague ; un message suivant ne la reçoit que s'il parle de l'écran, du PC ou d'un serveur local
(par exemple « ouvre Paint » ou « dans Blender »), ou quand la consigne a changé (un serveur MCP
connecté depuis). La même consigne n'est pas répétée dans une conversation, et le détail des
commandes n'est donné à l'IA que quand elle en a besoin, avec `fsplus help` ou `fsmcp help` (la
consigne nomme seulement Roblox Studio et sa première commande). Il joint aussi les captures à la
conversation et utilise pour cela la session de l'application, seulement avec France Student. Les
anciennes conversations qui gardaient une consigne s'affichent sans ce bloc. Le code est public pour
que chacun puisse le vérifier.
</details>

<details>
<summary><b>Que fait-il sur Internet ?</b></summary><br>

Il cherche si une nouvelle version existe, sur GitHub. Cette recherche se coupe dans
**Paramètres > Apparence > FS Plus**. Si le contrôle du PC est allumé, il envoie aussi les captures
demandées par l'IA à France Student, puis les supprime de ton stockage dès que l'IA a fini son tour.
</details>

<details>
<summary><b>Pourquoi capture-t-il les fenêtres derrière l'application ?</b></summary><br>

Pour dessiner l'effet de verre. Il capture jusqu'à 4 fenêtres et, si un fond d'écran animé tourne
(Wallpaper Engine, Lively...), ce fond en plus, pour le refléter en direct. Les images restent sur ta
carte graphique, elles ne sont ni enregistrées ni envoyées. Si tu coupes Liquid Glass, la capture
s'arrête.
</details>

<details>
<summary><b>Comment changer l'apparence de l'interface ?</b></summary><br>

Ouvre **Paramètres > Apparence** : choisis un thème, active **Liquid Glass** ou **FS Plus**, ou installe l'**interface Lumo** (thème sombre et violet avec une mascotte chat, une barre latérale arrondie et la saisie au centre). Le bouton **Installer** l'active et **Désinstaller** remet l'interface d'origine ; la commande existe aussi dans la palette (`Ctrl+K`).
</details>

<details>
<summary><b>L'application ne s'ouvre plus correctement, que faire ?</b></summary><br>

Après trois démarrages ratés, FS Plus se désactive tout seul. Tu peux aussi le désinstaller avec
`FS-Plus-Setup.exe`, puis [signaler le problème](../../../issues/new/choose).
</details>
