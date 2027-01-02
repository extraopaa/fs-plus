# FS Plus · Suivi de l’alerte Windows

**Statut ouvert.** Microsoft Defender a signalé `Trojan:Win32/Wacatac.B!ml`. Les éléments disponibles ne permettent de conclure ni à une infection confirmée ni à un faux positif. La suspension de publication est locale. Elle ne retire aucune version en ligne et ne modifie aucun PC déjà équipé.

## Deux incidents distincts

| Poste et date locale | Ce que montrent les éléments fournis | Ce qui reste inconnu |
| --- | --- | --- |
| A · 1er janvier 2027, 15 h 41 | La capture montre `FranceStudent IA\msimg32.dll` avec une menace active. L’utilisateur rapporte avoir utilisé la mise à jour intégrée. | Version et empreinte de la DLL, moment du remplacement, état après intervention. |
| B · 30 décembre 2026, 17 h 02 à 17 h 04 | Les quatre événements de téléchargement correspondent à l’identifiant de l’installateur GitHub v1.0.8. Defender indique quatre suppressions réussies. | Les octets présents sur ce PC ne sont plus disponibles dans le rapport. |
| B · 31 décembre 2026, 12 h 40 | Mise en quarantaine réussie de `FS-Plus-Setup.exe`. La menace est indiquée inactive à la date du rapport. | Aucun identifiant de publication ni SHA-256 pour ce cinquième événement. |

Les [codes de statut Defender](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/defender/msft-mpthreatdetection) sont lus avec le résultat de l’action. L’état du poste B ne renseigne pas sur celui du poste A. Les journaux du poste B indiquent une mise à jour vers 1.0.9 à 19 h 43 le 30 décembre, après les quatre premiers signalements. Ces signalements ont donc pu se produire au téléchargement sans installation de cette mise à jour.

## Provenance et fonctionnalités

Le chemin public de redirection du téléchargement GitHub se termine par `1511649281/1842b62f-626e-46ef-89fb-4c0909b438f3`. Cet identifiant est commun aux quatre premiers événements. Les paramètres d’accès des liens ont été écartés. Le [relevé GitHub v1.0.8](https://api.github.com/repos/hugoberl/fs-plus/releases/tags/v1.0.8) fournit l’empreinte de référence de l’installateur.

| Référence de FS-Plus-Setup.exe | SHA-256 |
| --- | --- |
| Publication GitHub v1.0.8 | `AA136650797AE5B7CA06571E2E3C8F2C5271F09BB2A26CF75B21119D880F5867` |
| Ancienne compilation locale du dossier 1.0.8 | `E06993E98CCD35DE99D3F445BA729225C4FF3BF21E4A810E542C3784EDD44F8D` |

Ces empreintes diffèrent. Aucun des six installateurs FS Plus relevés dans l’espace de travail ne correspond à l’empreinte publique v1.0.8. Écarter la compilation locale pour l’examen du fichier publié. Les autres différences entre DLL locales et publiques sont consignées dans le [relevé Windows](../WINDOWS-HOLD.md).

Les [sources v1.0.8](https://github.com/hugoberl/fs-plus/tree/v1.0.8/loader/src) comprenaient déjà le composant chargé par FranceStudent, la mise à jour et le contrôle PC. Lumo apparaît dans les sources en [v1.0.13](https://github.com/hugoberl/fs-plus/commit/376c28e). La nouvelle télécommande QR et le nouveau Canvas sont postérieurs à ces signalements dans les sources examinées. Une détection au téléchargement ne démontre l’exécution d’aucune fonction. Le défaut de démarrage de Lumo a été reproduit séparément lorsque la page ne possède pas encore d’élément racine.

## Demande d’examen à Microsoft

1. Pour le poste A, suivre [l’avis de sécurité](alerte-windows.md) et relever l’état actuel de Defender. Si l’empreinte est indisponible, conserver la version comme inconnue. Ne rien restaurer et ne créer aucune exclusion.
2. Pour le poste B, vérifier l’empreinte de l’archive originale de publication. Utiliser seulement une copie de distribution déjà disponible dont le SHA-256 correspond. Ne pas joindre les journaux bruts, les URL signées ou les chemins personnels. Garder le cas de la DLL séparé.
3. Suivre le [guide Microsoft](https://learn.microsoft.com/en-us/defender-xdr/submission-guide) et utiliser le [portail d’analyse](https://www.microsoft.com/en-us/wdsi/filesubmission) en qualité de développeur. Consigner le numéro de dossier, l’empreinte, la réponse finale et la date. Aucune soumission n’a été effectuée dans le cadre de ce diagnostic.

Texte proposé pour la publication v1.0.8, après vérification du fichier joint

> Microsoft Defender a signalé Trojan:Win32/Wacatac.B!ml au téléchargement de FS-Plus-Setup.exe v1.0.8 le 30 décembre 2026. L’identifiant de la ressource GitHub correspond à cette publication. Le programme installe une extension Windows de FranceStudent IA qui ajoute msimg32.dll dans le dossier de l’application et propose des mises à jour signées. Pouvez-vous analyser l’installateur et son composant embarqué, confirmer la classification et préciser les comportements concernés pour que nous puissions les corriger ?

## Avant une reprise de la distribution

- Obtenir et examiner le verdict pour chaque échantillon identifié. Traiter les causes confirmées et documenter les cas sans empreinte. Maintenir la suspension pendant l’enquête.
- Exécuter `.\build.ps1 -ChecksOnly` pour contrôler Work, l’interface, l’installateur sur fichiers factices et les vérifications de mise à jour. Les tests ne remplacent pas une analyse de sécurité.
- Réserver un nouveau numéro de version. Conserver ensemble le commit, les fichiers réellement distribués, leurs empreintes et l’annonce signée. Vérifier que la DLL embarquée correspond octet pour octet à la mise à jour.
- Avant toute diffusion, valider sur une machine de test isolée l’installation, le refus de mise à jour, le redémarrage et la désinstallation avec les protections actives. Examiner la signature Authenticode de l’éditeur pour l’installateur et la DLL. La signature de l’annonce de mise à jour et l’identité Windows de l’éditeur sont deux contrôles distincts.
- Étudier avec FranceStudent une intégration officielle qui évite le chargement d’une DLL portant le nom d’un composant Windows. Conserver le consentement explicite pour les fonctions de contrôle PC.
