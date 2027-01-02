# Canvas dans FS Plus

Lorsque le mode Canvas officiel est actif, FS Plus laisse l’application choisir le format de la réponse. Dans les éditeurs reconnus, clique dans le texte pour afficher les outils.

- **Formater la sélection** transforme le Markdown sélectionné dans un éditeur de texte riche compatible avec la commande d’insertion HTML du navigateur.
- **Markdown ↗** ouvre une copie dans le panneau FS Plus. Utilise **Copier** puis colle le résultat dans le document de destination pour le transférer.
- Dans une réponse structurée du chat, utilise **Canvas**, puis **Markdown** pour accéder au même panneau.

L’intégration repose sur les attributs du Canvas dans l’interface. Si les outils sont absents, la version de l’application peut utiliser un autre balisage.

## Rédiger et illustrer

| Saisie | Rendu |
| --- | --- |
| `# Titre` à `###### Détail` | Six niveaux de titre |
| `**important**`, `*mot*`, `~~ancien~~` | Gras, italique, barré |
| `\*mot\*` | Astérisques visibles |
| `- [ ] À faire`, `- [x] Fait` | Cases visuelles |
| `> Extrait` | Citation |
| `![Légende](https://exemple.fr/photo.png)` | Image distante |
| `![Vue](fs-img: un lac de montagne)` | Illustration IA sur une ligne séparée dans FS Plus |

Dans la source, **Ctrl B** et **Ctrl I** encadrent la sélection. **Ctrl Entrée** valide les modifications. Les équivalents avec Cmd fonctionnent aussi.

Dépose ou colle une image dans la source, ou clique sur **+ Fichier image**. Les formats PNG, JPEG, GIF et WebP sont acceptés jusqu’à 5 Mo. L’image est convertie localement en WebP fixe de 1 800 pixels maximum sur le côté long. Le texte entre crochets devient la légende. La longue chaîne après la légende contient l’image elle-même. Une URL distante entraîne une requête dès l’aperçu.

Les versions sont conservées en mémoire et regroupées par titre. Exporte en **MD** avant de quitter pour garder la source. Une illustration IA est représentée dans ce fichier par sa consigne. Télécharge son PNG pour garder le rendu exact.

