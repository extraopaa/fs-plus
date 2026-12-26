FS Plus pour FranceStudent IA (macOS, alpha)
============================================

FS Plus ajoute des fonctions a FranceStudent IA sur Mac :
  - Liquid Glass (reflet du fond d'ecran) et le suivi des generations
  - l'epingle « Premier plan », le raccourci global Ctrl+Option+F
  - les boutons de fenetre et les mises a jour au choix

Le controle du PC et le verre en direct ne sont pas encore disponibles sur Mac.

Installer
---------
1. Installe d'abord FranceStudent IA, puis ferme-la.
2. Ouvre ce disque et glisse « FS Plus » dans le dossier Applications.
3. Au premier lancement, clic droit sur « FS Plus » puis « Ouvrir ».
   Si macOS refuse : Reglages Systeme > Confidentialite et securite > Ouvrir quand meme.

FS Plus n'est pas notarie : macOS demande cette confirmation une seule fois.

Utilisation
-----------
- Double-clique sur « FS Plus » : il ouvre une copie de FranceStudent IA avec l'addon.
  L'application installee n'est jamais modifiee.
- Les reglages sont dans Parametres > Apparence (section FS Plus).
- Le journal est dans ~/Library/Application Support/FS Plus/fs-plus.log.
- Pour ouvrir FranceStudent IA sans l'addon : ouvre l'application installee normalement,
  ou lance FS Plus avec la variable FS_PLUS_OFF=1.
- Apres une mise a jour de FranceStudent IA, rouvre l'application par FS Plus.

Desinstaller
------------
Supprime « FS Plus » dans Applications et le dossier
~/Library/Application Support/FS Plus.

Limites connues (alpha)
-----------------------
- Le verre en direct n'existe pas sur Mac : Liquid Glass utilise une photo du fond d'ecran.
- Le controle du PC n'est pas disponible.
- Les liens francestudent-desktop:// peuvent ouvrir l'application officielle au lieu de FS Plus.
