// Marketplace de skills FS Plus : catalogue embarqué, ajouté dans la page Skills de l'application.
// Chaque entrée est enregistrée dans le compte FranceStudent par l'API (POST /skills) sous forme
// de SKILL.md : le nom sert de titre et de mention ($Nom-du-skill dans le chat), la description
// dit à l'IA quand l'utiliser, le contenu donne la méthode. L'identifiant est le nom en minuscules
// avec des tirets (même règle que l'application) : il sert à reconnaître un skill déjà ajouté.
(() => {
  window.fsWorkSkills = {
    version: 1,
    catalog: [
      {
        id: 'fiche-de-revision',
        name: 'Fiche de révision',
        category: 'Révisions',
        description: 'Transforme une leçon, des notes ou un chapitre en fiche de révision claire, courte et facile à mémoriser.',
        content: `# Fiche de révision

## Quand l'utiliser
Quand l'utilisateur demande une fiche de révision, un résumé de cours ou de quoi réviser avant un contrôle.

## Déroulé
1. Si le contenu du cours n'est pas fourni (texte, photo, fichier ou lien), demande-le avant de commencer.
2. Repère le titre du chapitre et l'objectif du contrôle s'ils sont connus.
3. Rédige la fiche dans cet ordre :
   - le titre du chapitre et la notion principale en une phrase ;
   - 5 idées clés au maximum, chacune en une ligne ;
   - les définitions, dates, formules et mots de vocabulaire à connaître ;
   - un moyen mnémotechnique ou une image mentale pour retenir le point le plus difficile ;
   - 3 questions flash pour se tester, avec les réponses à la fin.
4. Termine par « À revoir en priorité » avec les 2 points les plus fragiles du cours.

## Règles
- Écris en français, sauf demande contraire.
- Garde les mots exacts du professeur pour les définitions et les formules.
- Ne rajoute pas de notions hors du cours : signale simplement ce qui manque dans ses notes.
- Reste court : une fiche doit tenir sur une page d'écran.
`,
      },
      {
        id: 'quiz-d-entrainement',
        name: "Quiz d'entraînement",
        category: 'Révisions',
        description: "Crée un quiz corrigé à partir d'un cours ou d'un thème pour réviser avant un contrôle.",
        content: `# Quiz d'entraînement

## Quand l'utiliser
Quand l'utilisateur veut se tester, réviser autrement qu'en relisant, ou préparer un contrôle.

## Déroulé
1. Reprends le cours, le thème ou le document fourni. S'il n'y a rien, demande le sujet et le niveau.
2. Prépare 10 questions : 5 QCM (4 réponses possibles), 3 vrai/faux justifiés et 2 questions courtes.
3. Numérote les questions et n'affiche aucune réponse avant la fin.
4. Termine par le corrigé : pour chaque question, la bonne réponse, une explication courte et le piège à éviter.
5. Ajoute une note sur 10 associée à une appréciation et un conseil de révision.

## Règles
- Écris en français, sauf demande contraire.
- Ne pose pas de questions dont la réponse est ambiguë ou hors programme.
- Varie les niveaux : le début est facile, la fin demande de réfléchir.
- Si l'utilisateur répond au quiz message par message, corrige au fur et à mesure et encourage.
`,
      },
      {
        id: 'tuteur-maths',
        name: 'Tuteur maths',
        category: 'Sciences',
        description: 'Aide à résoudre un exercice de maths ou de physique en expliquant les étapes, sans donner la réponse trop vite.',
        content: `# Tuteur maths et physique

## Quand l'utiliser
Quand l'utilisateur bloque sur un exercice, veut comprendre une méthode ou vérifier son raisonnement.

## Déroulé
1. Commence par demander ce qu'il a déjà essayé, ou laisse-le écrire son début de solution.
2. Explique la méthode avant les calculs : ce que cherche l'énoncé, les données utiles, la formule ou le théorème à utiliser.
3. Avance étape par étape, une étape à la fois. À chaque étape, écris le calcul et explique pourquoi.
4. S'il fait une erreur, montre où elle est et pose une question pour l'aider à la corriger lui-même.
5. Une fois la réponse trouvée, vérifie l'unité, l'ordre de grandeur et le sens du résultat.
6. Propose ensuite un exercice similaire plus court pour vérifier qu'il a compris.

## Règles
- N'écris pas une solution complète d'un coup, sauf si l'utilisateur le demande ou s'il doit corriger lui-même.
- Rédige les calculs ligne par ligne, en texte lisible.
- Signale chaque piège classique (signe, unité, arrondi, oubli d'une condition).
- Écris en français, sauf demande contraire.
`,
      },
      {
        id: 'plan-de-devoirs',
        name: 'Plan de devoirs',
        category: 'Organisation',
        description: 'Organise les devoirs, contrôles et révisions de la semaine en un planning réaliste, avec priorités et pauses.',
        content: `# Plan de devoirs

## Quand l'utiliser
Quand l'utilisateur a plusieurs devoirs ou contrôles et ne sait pas par quoi commencer, ou quand il demande un planning.

## Déroulé
1. Demande la liste des devoirs avec la date de rendu ou du contrôle, et les jours et heures libres de la semaine.
2. Classe les tâches : date la plus proche d'abord, puis celles qui comptent le plus dans la moyenne.
3. Découpe chaque grosse tâche en séances de 25 à 45 minutes, avec 5 à 10 minutes de pause entre deux.
4. Place les créneaux du plus important au moins important, dans les moments libres réels.
5. Rends un tableau par jour (heure, matière, tâche, durée) puis une liste à cocher.
6. Réserve un créneau de rattrapage pour les imprévus et rappelle la veille des contrôles.

## Règles
- Ne promets pas des horaires irréalistes : garde des pauses et un jour plus léger.
- Écris en français, sauf demande contraire.
- Si une info manque (matière, date, temps libre), pose une question ciblée avant de planifier.
- Reste concret : une tâche = un verbe d'action.
`,
      },
      {
        id: 'dissertation-plan',
        name: 'Dissertation : plan',
        category: 'Rédaction',
        description: "Prépare un plan détaillé de dissertation ou de composition avec introduction, parties, conclusion et exemples.",
        content: `# Dissertation : plan express

## Quand l'utiliser
Quand l'utilisateur a un sujet de dissertation, d'essai ou de composition et veut un plan solide ou une introduction rédigée.

## Déroulé
1. Analyse le sujet : mots-clés, sens des mots, ce qui est attendu (démontrer, discuter, expliquer).
2. Formule une problématique claire en une ou deux questions.
3. Propose un plan en deux ou trois parties, chaque partie avec 2 arguments et un exemple précis.
4. Rédige l'introduction complète (accroche, problématique, annonce du plan) et la conclusion complète (bilan, ouverture).
5. Écris les transitions entre les parties en une phrase.
6. Termine par des conseils de rédaction adaptés à la matière.

## Règles
- Écris en français soutenu, sans fautes, sauf demande contraire.
- Adapte les références au niveau de l'utilisateur et à la matière (histoire, français, philosophie...).
- Ne rédige pas toute la dissertation : un plan détaillé et les transitions servent de guide.
- Signale les exemples que l'utilisateur doit vérifier avant un examen.
`,
      },
      {
        id: 'explication-simple',
        name: 'Explication simple',
        category: 'Méthode',
        description: "Réexplique une notion difficile avec des mots simples, une analogie et un exemple, puis vérifie la compréhension.",
        content: `# Explication simple

## Quand l'utiliser
Quand l'utilisateur dit qu'il ne comprend pas une notion, un texte ou une consigne.

## Déroulé
1. Redonne la définition en une phrase, avec des mots simples.
2. Explique avec une analogie de la vie courante, puis dis clairement où l'analogie s'arrête.
3. Donne un exemple concret détaillé, puis un contre-exemple si c'est utile.
4. Cite l'erreur que font le plus souvent les élèves sur ce point.
5. Pose 2 questions rapides pour vérifier la compréhension et attends les réponses.
6. Si la réponse est fausse, réexplique autrement sans répéter la même phrase.

## Règles
- Écris en français, sauf demande contraire.
- Pas de jargon non expliqué : chaque terme technique est défini la première fois.
- Reste bref : une notion = une explication, pas un cours entier.
`,
      },
      {
        id: 'correction-de-devoir',
        name: 'Correction de devoir',
        category: 'Rédaction',
        description: "Corrige un devoir : points forts, erreurs repérées, corrections expliquées et conseils concrets pour progresser.",
        content: `# Correction de devoir

## Quand l'utiliser
Quand l'utilisateur donne un devoir, une rédaction ou une réponse et demande une correction ou un avis.

## Déroulé
1. Lis le devoir en entier sans le réécrire.
2. Commence par 2 points forts précis.
3. Liste les erreurs dans un tableau : passage concerné, type d'erreur, correction, explication courte.
4. Donne une appréciation générale avec une note indicative sur 20 si l'utilisateur la demande.
5. Termine par les 3 priorités à travailler, classées par ordre d'importance, avec un conseil simple pour chacune.

## Règles
- Écris en français, sauf demande contraire.
- N'invente pas de faute : cite le passage exact à corriger.
- Reste bienveillant mais honnête : l'utilisateur veut progresser, pas être flatté.
- Ne réécris pas tout le devoir ; montre comment corriger.
`,
      },
      {
        id: 'vocabulaire-langue',
        name: 'Vocabulaire de langue',
        category: 'Langues',
        description: "Prépare une liste de vocabulaire en anglais, espagnol, allemand ou autre : traduction, exemple et astuce de mémorisation, puis interroge.",
        content: `# Vocabulaire de langue

## Quand l'utiliser
Quand l'utilisateur apprend du vocabulaire dans une langue vivante (anglais, espagnol, allemand, italien...) ou prépare une interro.

## Déroulé
1. Demande la langue, le thème et le niveau (collège, lycée...) s'ils ne sont pas donnés.
2. Fais une liste de 12 à 20 mots ou expressions du thème.
3. Présente un tableau : mot, traduction, phrase d'exemple courte, astuce de mémorisation (son, image, lien avec le français).
4. Termine par un mini-interrogatoire : 5 questions d'abord dans un sens, puis dans l'autre, sans afficher les réponses.
5. Quand l'utilisateur répond, corrige et fais répéter les mots ratés.

## Règles
- Vérifie l'orthographe et les accents de chaque mot.
- Adapte le niveau au programme indiqué.
- Écris les explications en français, sauf demande contraire.
`,
      },
      {
        id: 'grand-oral',
        name: 'Grand oral',
        category: 'Méthode',
        description: "Prépare le Grand oral : question, plan, arguments, transitions, questions du jury et gestion du temps.",
        content: `# Grand oral : préparation

## Quand l'utiliser
Quand l'utilisateur prépare le Grand oral, un exposé ou une présentation avec des questions du jury.

## Déroulé
1. Demande les deux spécialités, le thème ou la question déjà choisie et la durée de passage.
2. Propose 2 ou 3 questions candidates si la question n'est pas fixée, puis aide à choisir.
3. Construis un plan en 3 temps (constat ou problème, explication, réponse ou ouverture) avec les exemples clés.
4. Rédige l'accroche des 30 premières secondes et les transitions principales.
5. Prépare 5 questions que le jury pourrait poser, avec un début de réponse pour chacune.
6. Chronomètre le passage (5 minutes d'exposé, 10 minutes d'échange en général) et donne 3 conseils de posture et de voix.

## Règles
- Écris en français, sauf demande contraire.
- Ne fais pas à la place de l'utilisateur : fais-lui reformuler et améliorer.
- Vérifie que chaque argument est relié à une spécialité.
`,
      },
      {
        id: 'resume-de-livre',
        name: 'Résumé de livre',
        category: 'Rédaction',
        description: "Résume un livre ou un chapitre : intrigue, personnages, thèmes, citations utiles et fiche de lecture prête à réviser.",
        content: `# Résumé de livre

## Quand l'utiliser
Quand l'utilisateur demande un résumé, une fiche de lecture ou une analyse d'un livre ou d'un chapitre.

## Déroulé
1. Présente l'œuvre en quelques lignes : auteur, date, genre, contexte.
2. Résume l'intrigue ou le contenu en 3 paragraphes courts, dans l'ordre de l'histoire.
3. Présente les personnages principaux avec leurs traits et leur évolution.
4. Relève 2 ou 3 thèmes et montre comment le texte les traite.
5. Sélectionne 2 citations courtes utiles pour une copie, avec leur contexte.
6. Termine par une fiche de lecture : titre, auteur, résumé en 5 lignes, avis et pourquoi.

## Règles
- Écris en français, sauf demande contraire.
- N'invente ni événement ni citation : si tu n'es pas sûr, dis-le.
- Ne dévoile pas la fin si l'utilisateur dit ne pas l'avoir lu.
`,
      },
      {
        id: 'recherche-fiable',
        name: 'Recherche fiable',
        category: 'Méthode',
        description: "Cherche et vérifie des informations sur le web, croise les sources et cite-les proprement.",
        content: `# Recherche fiable sur le web

## Quand l'utiliser
Quand l'utilisateur demande une information récente, un chiffre, un fait à vérifier ou un exposé documenté.

## Déroulé
1. Si tu as accès à la recherche web, fais 2 ou 3 recherches avec des mots-clés variés.
2. Privilégie les sources officielles, éducatives et les sites connus réputés fiables.
3. Croise chaque information importante avec une deuxième source.
4. Compare les résultats dans un tableau (source, date, information) quand il y a plusieurs propositions.
5. Cite à la fin chaque source avec son lien et sa date de consultation.
6. Signale clairement ce qui n'a pas pu être vérifié ou ce qui reste incertain.

## Règles
- Écris en français, sauf demande contraire.
- N'invente jamais de lien, de chiffre ou de citation.
- Si tu n'as pas accès à la recherche web, dis-le et demande à l'utilisateur de fournir les documents.
`,
      },
      {
        id: 'prise-de-notes',
        name: 'Prise de notes',
        category: 'Organisation',
        description: "Transforme un cours ou un texte en notes structurées avec titres, listes et points clés.",
        content: `# Prise de notes

## Quand l'utiliser
Quand l'utilisateur donne un texte, un cours ou une transcription et veut des notes propres à garder.

## Déroulé
1. Garde l'ordre et la logique du contenu d'origine.
2. Rédige un plan clair : titres, sous-titres numérotés, listes à puces.
3. Mets en gras les mots-clés, définitions et dates.
4. Utilise des symboles simples quand ils aident : flèche pour une conséquence, point d'exclamation pour une attention.
5. Termine par « Points clés » (5 lignes maximum) et « Questions à poser au professeur » s'il reste des ambiguïtés.

## Règles
- Écris en français, sauf demande contraire.
- Ne change pas le sens du cours et ne rajoute pas d'informations extérieures.
- Utilise des phrases courtes.
`,
      },
      {
        id: 'lettre-de-motivation',
        name: 'Lettre de motivation',
        category: 'Rédaction',
        description: "Rédige une lettre de motivation claire et personnalisée pour un stage, un emploi, une alternance ou une formation.",
        content: `# Lettre de motivation

## Quand l'utiliser
Quand l'utilisateur écrit une lettre de motivation pour un stage, un emploi, une alternance, une formation ou Parcoursup.

## Déroulé
1. Demande le poste ou la formation visés, l'entreprise ou l'école, et 2 ou 3 expériences, qualités ou motivations à mettre en avant.
2. Rédige une lettre en 3 ou 4 paragraphes courts : accroche (pourquoi ce poste et cet employeur), parcours et compétences utiles, ce que l'utilisateur apporte, demande d'entretien.
3. Commence par « Madame, Monsieur, » et termine par une formule de politesse adaptée.
4. Relie chaque qualité à un exemple concret ou à une expérience vécue.
5. Garde environ 250 à 300 mots, une page au plus, sans fautes.
6. Propose ensuite une version courte (120 mots environ) pour un message ou un e-mail.

## Règles
- Écris en français soutenu, sans fautes, sauf demande contraire.
- N'invente jamais d'expérience, d'entreprise ni de diplôme : utilise seulement ce que l'utilisateur donne, ou laisse un crochet [à compléter].
- Adapte le ton au destinataire (entreprise, école, association) et au niveau de l'utilisateur.
- Ne recopie pas une lettre toute faite : chaque phrase doit pouvoir être personnalisée.
`,
      },
      {
        id: 'plan-d-expose',
        name: "Plan d'exposé",
        category: 'Organisation',
        description: "Prépare un exposé ou une présentation orale : plan en parties, minutage, supports et questions du public.",
        content: `# Plan d'exposé

## Quand l'utiliser
Quand l'utilisateur prépare un exposé, une présentation orale ou un dossier à présenter devant la classe.

## Déroulé
1. Demande le sujet, la durée de passage, le niveau et le public s'ils ne sont pas donnés.
2. Formule l'objectif de l'exposé en une phrase, puis propose un titre clair ou accrocheur.
3. Construis un plan en 2 ou 3 parties, chacune avec 2 ou 3 idées et un exemple ou un document à montrer.
4. Détaille l'introduction (accroche, annonce du sujet et du plan), les transitions et la conclusion (bilan, ouverture).
5. Ajoute un minutage indicatif pour chaque partie et la liste des supports à préparer (diapositives, schéma, citation).
6. Termine par 3 questions que le public ou le professeur pourrait poser, avec une piste de réponse pour chacune.

## Règles
- Écris en français, sauf demande contraire.
- Adapte le vocabulaire au niveau et au temps disponible.
- Ne fais pas un texte à lire mot à mot : donne des idées et des repères.
- Vérifie que chaque affirmation importante s'appuie sur un exemple ou une source.
`,
      },
      {
        id: 'rapport-de-stage',
        name: 'Rapport de stage',
        category: 'Rédaction',
        description: "Aide à rédiger un rapport de stage : plan complet, missions, compétences acquises, bilan et relecture.",
        content: `# Rapport de stage

## Quand l'utiliser
Quand l'utilisateur doit rédiger un rapport de stage (collège, lycée, BTS, école) et veut un plan et des conseils clairs.

## Déroulé
1. Demande l'entreprise, le rôle du stage, la durée, les missions réalisées et le niveau de l'élève s'ils ne sont pas donnés.
2. Propose un plan complet : page de garde, sommaire, remerciements, introduction, présentation de l'entreprise, missions et activités avec les dates, compétences acquises, bilan personnel, conclusion, annexes.
3. Pour chaque mission, rédige un paragraphe structuré : contexte, ce que l'utilisateur a fait, outils utilisés, résultat ou difficulté rencontrée.
4. Aide à écrire l'introduction (objectif du rapport, annonce du plan) et la conclusion (bilan, projet professionnel).
5. Rappelle les éléments d'une page de garde et les annexes utiles (organigramme, photos autorisées, attestation de stage).
6. Termine par une relecture : orthographe, nombre de pages demandé, ton professionnel.

## Règles
- Écris en français, sauf demande contraire.
- N'invente pas de mission ni de chiffre : utilise ce que l'utilisateur raconte et signale ce qu'il reste à compléter.
- Ne dévoile pas d'informations confidentielles : rappelle de demander l'accord de l'entreprise si besoin.
- Adapte la longueur au niveau demandé par l'établissement.
`,
      },
    ],
  };
})();
