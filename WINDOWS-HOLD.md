# Suspension de la distribution Windows de FS Plus

Une alerte Microsoft Defender Trojan:Win32/Wacatac.B!ml a été signalée sur le fichier msimg32.dll dans le dossier FranceStudent IA. Le fichier du poste concerné n’a pas été identifié par empreinte. La cause reste à établir.

Suspendre la distribution des installateurs Windows et des mises à jour de la DLL. Ne pas restaurer une détection, ni créer d’exclusion.

## État du projet Windows

Les sources Windows, y compris l’intégration à FranceStudent, sont rétablies pour le développement. Les scripts locaux bloquent toujours l’installation automatique et la publication. Ces changements ne modifient ni les copies distribuées ni le dépôt en ligne.

La personne concernée a utilisé la mise à jour intégrée. Le manifeste en ligne correspond à la signature vérifiée localement et à l’empreinte de la DLL de 5 756 416 octets publiée sur [GitHub en version 1.1.13](https://github.com/hugoberl/fs-plus/releases/tag/v1.1.13). Le code de cette version ne comprend ni la télécommande avec QR ni le nouveau Canvas. Le [différentiel avec la version 1.1.2](https://github.com/hugoberl/fs-plus/compare/v1.1.2...v1.1.13) ne modifie dans le chargeur que le routage des modèles dans Work, en plus du numéro de version. Le mécanisme de mise à jour, le chargement et le contrôle PC existaient déjà.

Le mécanisme de mise à jour écrit la DLL avant le redémarrage. Une alerte lors de cette écriture ne prouve pas qu’une fonction de la nouvelle DLL a tourné. Comparer les horaires du journal et des événements Defender 1116 et 1117. Une absence d’événement dans un journal incomplet ne suffit pas pour écarter une hypothèse.

Un second PC a signalé l’installateur. Quatre des cinq événements concernent le téléchargement GitHub v1.0.8. Les deux incidents doivent rester séparés. Consulter le [dossier d’analyse et de suivi Microsoft](docs/dossier-defender.md) et le [comparateur local](docs/diagnostic-windows.html). Les essais automatisés de confinement sont dans `tools/windows-hold.test.mjs`.

## Vérifications locales

Le même dossier de travail contenait des fichiers de versions différentes. Les empreintes SHA-256 ont été relevées sans exécuter les binaires. La DLL séparée correspond à la [version publique 1.1.0](https://github.com/hugoberl/fs-plus/releases/tag/v1.1.0).

| Référence | SHA-256 de msimg32.dll |
| --- | --- |
| Installateur local Remote, DLL embarquée vérifiée octet par octet | 69523FAD1C91B2045CBAB240DBA034AB773793E720DA069EE382D9AA70B54675 |
| DLL séparée de dist lors du relevé, identique à la DLL publique v1.1.0 | F65D190C95F779B89801D39BAD3A1A546461F7125CB67715F4E8984E8E59841B |
| Manifeste local updates/fs-plus.txt | 1F6D2AF2FFCC0CF6F764E0650D46058D3DD09BE6B055CBD6E4D1C74739D25BC7 |

SHA-256 de FS-Plus-Setup.exe Remote sans signature Authenticode

`313AAA91B757CFADE3981E122758DE5D48DF682E8B9876C767B0887459AC4684`

L’empreinte du fichier détecté reste à confirmer. Conserver l’historique de protection et soumettre le fichier de distribution correspondant au [portail d’analyse Microsoft](https://www.microsoft.com/en-us/wdsi/filesubmission) pour examen. Ne pas réutiliser un numéro de version pour plusieurs distributions.
