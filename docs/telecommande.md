# Télécommande FranceStudent · Windows

**Distribution Windows suspendue.** Consultez [l’avis de sécurité](alerte-windows.md). Ce guide décrit les changements en cours de test dans les sources.

## Associer le téléphone

1. Le contrôle du PC par l’IA et la télécommande mobile s’utilisent séparément. Arrête le contrôle du PC avant l’association.
2. Connecte le téléphone et le PC au même réseau privé de confiance. La page d’association est servie en HTTP local. Évite les réseaux publics et partagés.
3. Dans FranceStudent, clique sur le téléphone en bas à gauche ou utilise **Ctrl + Alt + M**. Coche **Lecture seule** pour consulter la conversation et l’écran sans piloter l’application. Clique sur **Créer le QR code**. Le compte à rebours indique sa durée de validité. **Nouveau QR code** annule la tentative précédente.
4. Scanne le QR code avec l’appareil photo et ouvre le lien dans le navigateur. Le code expire au bout de deux minutes. Ne le partage pas.
5. Compare les huit caractères affichés sur le téléphone et dans la boîte Windows. Accepte uniquement s’ils correspondent et si tu as demandé la connexion.

Le téléphone autorisé peut voir les conversations et agir avec les droits de ton compte, y compris utiliser les outils de l’application. Garde le PC à portée de main. Une fois la réponse du téléphone reçue, le serveur d’association cesse d’accepter de nouvelles demandes. Les échanges de la session passent par un canal WebRTC direct.

## Piloter l’application

- **Conversation** donne un aperçu des 15 derniers messages visibles, limité aux 600 derniers caractères de chaque message. Vérifie que le champ de saisie du PC est vide avant d’envoyer un message. La saisie se fait à la position du curseur.
- **Chat, Work, Colocs, Planifier** commandent les boutons correspondants quand ils sont présents.
- **Écran** montre des captures successives de la vue principale de FranceStudent. Touche un bouton pour cliquer ou glisse verticalement pour défiler. Le mode paysage agrandit l’affichage. Pour écrire, touche un champ puis utilise **Insérer**. Pour envoyer depuis cette vue, touche ensuite le bouton d’envoi à l’écran.
- **Canvas** est accessible dans la vue Écran. Les fenêtres externes, les boîtes de dialogue Windows et les autres applications ne sont pas pilotées. Certains menus ou gestes qui exigent un clic physique peuvent nécessiter le PC.

## Arrêter

Pour passer au contrôle du PC par l’IA, ferme la session mobile. Une autorisation Windows est nécessaire pour chaque session PC de 15 minutes maximum. Le bandeau affiche le temps restant et le bouton **Arrêter**. Deux pressions sur Échap arrêtent aussi la session. Un dépassement du délai d’une commande révoque l’accès. La confirmation des gestes est réactivée à chaque arrêt.

Utilise **Quitter** sur le téléphone ou **Arrêter le mobile** sur le PC. Le raccourci **Ctrl + Alt + M** arrête aussi le partage. Durée maximale de 30 minutes après confirmation. Si la connexion est perdue, génère un nouveau QR code.

Si la page ne charge pas, vérifie que les appareils communiquent sur le même réseau privé et que FranceStudent a accès à ce réseau. Un VPN, un réseau invité qui isole les appareils ou un navigateur qui refuse WebRTC sur HTTP peuvent bloquer la connexion. Le PC doit rester éveillé et FranceStudent ouvert.
