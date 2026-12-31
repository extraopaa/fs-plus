<p align="center">
  <img src="docs/banner.svg" alt="FS Plus, un addon pour FranceStudent IA" width="100%">
</p>

<p align="center">
  <strong>Plus de possibilités pour ton espace FranceStudent IA.</strong><br>
  Une interface personnalisable, des outils pour travailler et des agents à tes côtés.
</p>

<p align="center">
  <a href="../../releases/download/v1.1.13/FS-Plus-Setup.exe"><strong>⬇ Télécharger pour Windows (v1.1.13)</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="../../releases/download/v1.1.13/FS-Plus-macOS.dmg"><strong>⬇ Télécharger pour macOS (v1.1.13)</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="../../releases/download/v1.1.13/FS-Plus-Linux-x86_64.tar.gz"><strong>⬇ Télécharger pour Linux (v1.1.13)</strong></a>
</p>
<p align="center">
  <a href="../../releases">Versions</a> ·
  <a href="docs/fonctionnalites.md">Fonctionnalités</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="docs/faq.md">FAQ</a> ·
  <a href="SUPPORT.md">Besoin d’aide ?</a>
</p>

---

**FS Plus** est un addon gratuit et indépendant pour l’application **FranceStudent IA**. Il ajoute des
fonctions à l’application déjà installée, sans modifier son fichier ni inclure son code.

> [!NOTE]
> FS Plus **1.1.13** est disponible pour **Windows** (MSVC statique), **macOS** et **Linux** (voir l'[état actuel des versions](#état-actuel-des-versions) en bas de page). Testé avec FranceStudent IA 0.3.2. Le projet est indépendant de France Student.

## Un espace qui te ressemble

| | Découvre |
|---|---|
| 🫧 **Liquid Glass** | Personnalise l’interface et partage tes styles. |
| 🛠️ **Work** | Retrouve agents, fichiers et activité dans un espace de travail. |
| 🫂 **Colocs & Planifier** | Échange avec plusieurs assistants et organise des tâches. |
| 🧩 **MCP & applications** | Connecte tes outils et tes serveurs locaux. |
| 🖱️ **Contrôle du PC** | Laisse l’IA agir à ta demande : l’option est désactivée par défaut. |
| 💾 **Et plus encore** | Sauvegarde, export Markdown, raccourcis et suivi des tâches. |

[Explorer toutes les fonctionnalités →](docs/fonctionnalites.md)

## Installer

> [!IMPORTANT]
> **FranceStudent IA doit être installée avant FS Plus.** Choisis ensuite l’installateur correspondant à ton système : FS Plus ne remplace pas l’application officielle.

### Sur Windows

1. Télécharge et installe d'abord [**FranceStudent IA pour Windows**](https://ia.francestudent.org/api/desktop/latest/windows). Si tu as encore **FranceStudent GPT**, son ancien nom, mets-la à jour.
2. Télécharge [**FS-Plus-Setup.exe**](../../releases/download/v1.1.13/FS-Plus-Setup.exe) et lance-le.
3. Ferme l'application, puis rouvre-la.

Les réglages sont dans **Paramètres > Apparence**.

**Désinstaller ou réinstaller :** relance `FS-Plus-Setup.exe`.

### Sur macOS

1. Télécharge et installe d'abord [**FranceStudent IA pour macOS**](https://ia.francestudent.org/api/desktop/latest/macos), puis ferme-la.
2. Télécharge [**FS-Plus-macOS.dmg (v1.1.13)**](../../releases/download/v1.1.13/FS-Plus-macOS.dmg), ouvre-le et glisse **FS Plus** dans Applications.
3. Au premier lancement, si macOS bloque avec **« Élément « FS Plus.app » non ouvert »** (l'application n'étant pas notariée par Apple) :
   - Clique sur **Terminé**, puis ouvre **Réglages Système > Confidentialité et sécurité** (en bas, section Sécurité) et clique sur **Ouvrir quand même**.
   - Ou en une commande dans le Terminal : `xattr -dr com.apple.quarantine "/Applications/FS Plus.app"`.
4. Ouvre ensuite **FS Plus** : il lance une copie de FranceStudent IA avec l'addon, sans modifier l'application installée. Si FranceStudent IA est déjà ouverte, FS Plus la ferme puis ouvre la copie.

Sur Mac, FS Plus ajoute Liquid Glass (avec le verre en direct), le contrôle du PC, les MCP locaux, le mode Work (sans
l'onglet Browse), le premier plan, le suivi des générations, le raccourci `Ctrl+Option+F` et les mises à
jour au choix.

Pour le verre en direct et le contrôle du PC, macOS demande des autorisations, à accorder une fois
dans **Réglages Système > Confidentialité et sécurité** : **Enregistrement de l'écran** (captures,
verre en direct) et **Accessibilité** (souris, clavier, Échap deux fois). Sur Mac, le contrôle du PC
déplace encore la souris réelle (pas de pointeur propre à l'IA) : le bandeau **Arrêter** s'affiche en
haut de la fenêtre. Pour désinstaller :
supprime **FS Plus** et le dossier `~/Library/Application Support/FS Plus`.

### Sur Linux

1. Installe d'abord **FranceStudent IA pour Linux** (`.deb` ou `.AppImage`).
2. Télécharge [**FS-Plus-Linux-x86_64.tar.gz (v1.1.13)**](../../releases/download/v1.1.13/FS-Plus-Linux-x86_64.tar.gz), extrais l'archive puis lance `./install.sh`.
3. Ouvre **FS Plus** depuis ton menu d'applications ou via `~/.local/bin/fs-plus`. Pour désinstaller : `./uninstall.sh`.

## Prendre en main FS Plus

| Je veux… | Par où commencer ? |
|---|---|
| Comprendre toutes les possibilités | [Découvrir les fonctionnalités](docs/fonctionnalites.md) |
| Utiliser Work, Colocs ou le contrôle du PC | [Lire le guide d’utilisation](docs/guide.md) |
| Résoudre un problème ou comprendre les autorisations | [Consulter les questions fréquentes](docs/faq.md) |
| Participer au projet | [Contribuer](CONTRIBUTING.md) · [Proposer une idée ou signaler un bug](../../issues/new/choose) |
| Signaler une vulnérabilité | [Politique de sécurité](SECURITY.md) |

> [!CAUTION]
> Le contrôle du PC donne à l’IA accès à l’écran, à la souris et au clavier. Garde un œil sur ses actions et ferme ce qui est privé. **Échap deux fois** permet d’arrêter le contrôle. [En savoir plus](docs/guide.md#laisser-lia-contrôler-le-pc).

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
- **Icônes de l'interface** : [Lucide](https://lucide.dev) (licence ISC, voir `vendor/lucide/LICENSE`).

## Licence

[MIT](LICENSE). Le dossier `vendor/openmausbot/` contient la licence Apache 2.0, la notice
d'OpenMausBot et les sources reprises (`upstream/`), dont les Colocs sont le portage
adapté (voir `vendor/openmausbot/PORT.md`).
Les formules de réfraction viennent de
[LiquidGlass](https://github.com/ybouane/liquidglass) de ybouane (MIT).
FranceStudent IA appartient à France Student et n'est pas inclus dans ce dépôt.

## État actuel des versions

> [!IMPORTANT]
> **FS Plus `v1.1.13` est disponible sur Windows, macOS et Linux.**

| Système | Version disponible | Téléchargement | Mise à jour depuis une ancienne version |
|---|---|---|---|
| **Windows** | **`v1.1.13`** | [FS-Plus-Setup.exe](../../releases/download/v1.1.13/FS-Plus-Setup.exe) | Mise à jour automatique in-app (`1.0.x` / `1.1.x` → `1.1.13` et futures) via `updates/fs-plus.txt` signé (build MSVC statique, sans `WebView2Loader.dll`) |
| **macOS** | **`v1.1.13`** | [FS-Plus-macOS.dmg](../../releases/download/v1.1.13/FS-Plus-macOS.dmg) | Mise à jour automatique in-app (`1.0.x` / `1.1.x` → `1.1.13` et futures) via `updates/fs-plus-mac.txt` signé |
| **Linux** | **`v1.1.13`** | [FS-Plus-Linux-x86_64.tar.gz](../../releases/download/v1.1.13/FS-Plus-Linux-x86_64.tar.gz) | Pas d'auto-update intégrée ; mise à jour via `./install.sh` (remplacement atomique de `libfsplus.so`) |
