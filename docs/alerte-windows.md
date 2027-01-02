# FS Plus pour Windows — installation suspendue

Microsoft Defender a signalé une menace sur le fichier msimg32.dll du dossier FranceStudent IA chez un utilisateur de FS Plus. L’analyse est en cours. Ne lancez pas l’installateur et ne partagez pas de copie.

Si vous avez reçu cette alerte

1. Fermez FranceStudent et déconnectez temporairement le PC du réseau si la menace est encore active.
2. Dans **Sécurité Windows → Protection contre les virus et menaces → Historique de protection**, ouvrez l’alerte et choisissez **Mettre en quarantaine** si elle est encore active. N’autorisez pas le fichier. Si Defender l’a déjà isolé, laissez-le en quarantaine.
3. Enregistrez votre travail. Dans **Options d’analyse**, lancez **Microsoft Defender Antivirus (analyse hors connexion)**. Le PC redémarre. Vérifiez ensuite l’historique de protection. Si la menace persiste, gardez le PC isolé et contactez votre support informatique.
4. Indiquez à la personne qui vous a transmis FS Plus la provenance de l’installateur et le résultat de la mise en quarantaine. Si vous avez encore l’installateur original hors quarantaine, vous pouvez communiquer son empreinte SHA-256 sans le lancer. Ne restaurez aucun fichier pour effectuer cette vérification.

Ne supprimez pas de fichier du dossier système de Windows.

Le [diagnostic hors ligne](diagnostic-windows.html) lit le journal FS Plus ou le rapport Diagnostic-FS et compare les empreintes aux versions locales et aux publications GitHub référencées. Il ne contacte aucun serveur et ne remplace pas une analyse antivirus. Une correspondance avec un installateur ne suffit pas pour identifier la DLL actuellement présente sur un autre PC.

Si le support te demande un diagnostic, lis la [commande PowerShell](../tools/diagnostic-windows.txt) puis utilise-la sur le PC concerné. Elle consulte les informations locales de Defender et les fichiers de FS Plus, puis crée un rapport sur le Bureau. Ouvre ce rapport dans la page de diagnostic locale. Partage uniquement les éléments utiles. Les anciens rapports bruts peuvent contenir des chemins privés.

Consultez les instructions de Microsoft sur [l’historique de protection](https://support.microsoft.com/fr-fr/windows/security/windows-security/protection-history-in-the-windows-security-app) et [l’analyse hors connexion](https://support.microsoft.com/fr-fr/defender/troubleshoot-problems-with-detecting-and-removing-malware).
