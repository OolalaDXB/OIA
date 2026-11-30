# MANDAT DE NUIT · OIA Analytics Engine · nuit du 27 au 28 novembre 2026

Tu travailles seul cette nuit. Mickaël dort : **il n'y aura aucune réponse avant le matin.** Ce mandat est conçu pour que tu avances sans jamais attendre une validation, en ne faisant que ce qui est déjà décidé ou réversible.

Objet : passer du cadrage au code. Construire le moteur d'OIA Analytics (schéma, ingestion, calcul des sessions et des agrégats, script, collecteur, fonctions de lecture) et le prouver par des tests exécutés, **sur des données synthétiques uniquement**.

Décision de Mickaël : GO sur l'ADR 0002 en révision 2, et GO sur ce mandat (version du 27 novembre au soir, avec les quatre précisions de la dernière relecture : tests du consentement, détails d'implémentation dans le dépôt privé seulement, intégrations limitées en mode essentiel, complétude du moteur avant le nombre de tâches). Moteur propriétaire, aucun fork, aucun moteur tiers, base Supabase OIA existante avec un schéma dédié, code du moteur et du collecteur dans un dépôt privé.

Références, à lire en entier avant la première ligne de code, dans le dépôt `OolalaDXB/OIA`, branche `claude/oia-analytics-visibility-flmw7u`, dossier `docs/analytics/` :

| Document | Ce qu'il fixe |
| --- | --- |
| `adr/0002-moteur-proprietaire.md` | Architecture, garde-fous, signaux d'arbitrage |
| `08-metriques-et-donnees.md` | Définitions des métriques, tables, ingestion, moteur, tests attendus |
| `07-references-et-licences.md` | Ce qui peut être repris (rien), licences interdites |
| `10-parite-et-plan.md` | Étapes et critères d'acceptation |
| `01-inventaire.md` | Tenancy de Visibility, conventions du dépôt, banc Postgres jetable |

En cas de contradiction entre ces documents et ce mandat, **ce mandat l'emporte** : il intègre les garde-fous ajoutés après la révision 2 (section 3).

---

## 0. À faire par Mickaël avant de lancer la nuit (5 minutes)

Sans le premier point, la nuit ne produit presque rien.

1. Créer le dépôt **privé** `OolalaDXB/OIA-Analytics` (vide, avec un README), y installer l'application GitHub de Claude, et lancer la session avec les deux dépôts : `OIA` et `OIA-Analytics`.
2. Facultatif : déposer l'export complet Plausible d'un site témoin dans la session (hors dépôt). Il débloque la tâche T10 sur de vrais fichiers.

---

## 1. Règles de fonctionnement de la nuit

### 1.1 Ne jamais t'arrêter pour poser une question

- Si une tâche exige une décision de Mickaël, une dépense, un compte, une clé ou un accès que tu n'as pas : **tu ne la fais pas**, tu notes ce qui manque dans le rapport (section « Questions pour Mickaël »), puis tu passes à la suivante.
- Si une tâche échoue : tu annules proprement tes modifications non commitées de cette tâche, tu consignes la commande, l'erreur et ton diagnostic, puis tu passes à la suite. Pas plus de deux tentatives par tâche.
- Si un choix de conception n'est tranché ni par les documents ni par ce mandat : prends l'option la plus stricte pour la vie privée et la plus simple à vérifier, et consigne-la dans « Écarts et choix ».

### 1.2 Où va le code

| Contenu | Dépôt | Branche |
| --- | --- | --- |
| Moteur SQL, logique, script, collecteur, tests, rapport de nuit | `OIA-Analytics` (privé) | La branche de travail attribuée à la session. Jamais `main` |
| Contrat de lecture (noms et colonnes des fonctions et vues), mises à jour de `docs/analytics/` | `OIA` (public) | `claude/oia-analytics-visibility-flmw7u`. Jamais `main` |

**Aucune ligne du moteur, du collecteur ou du script source ne va dans le dépôt public `OIA`**, même provisoirement : un historique public ne se rattrape pas. Si le dépôt privé n'est pas accessible à T0, n'écris pas le moteur ailleurs : fais seulement T11 et la lecture préparatoire, et dis-le en tête du rapport.

- Un commit par étape cohérente, message en français, préfixe `analytics:`. `git push` après chaque tâche terminée : le conteneur de la session est éphémère.
- Avant chaque commit : `git status`, et rien d'autre que tes fichiers.

### 1.3 Interdits absolus

1. Aucune dépense, aucun service payant, aucune création de compte, aucune clé API.
2. **Aucune écriture sur un projet Supabase distant** : pas de migration appliquée, pas de SQL d'écriture, pas de rôle créé, par quelque outil que ce soit. La base OIA de production ne reçoit rien cette nuit. Les migrations restent des fichiers, testés sur un Postgres local jetable.
3. **Aucune action sur Vercel** : pas de projet créé, pas de déploiement, pas de domaine, pas de variable d'environnement. Aucune action DNS.
4. **Aucune collecte sur des visiteurs réels.** Aucun script posé sur un site. Données synthétiques seulement, jusqu'à validation des conditions de collecte réelle.
5. Aucune modification du cockpit (`prototypes/oia-prototype`, géré avec Lovable), aucun appel à Lovable.
6. Aucun appel à un fournisseur de modèles d'IA. Aucun appel aux API de Plausible ou d'un autre outil d'audience.
7. Aucune copie de code d'Umami ou de Plausible. Aucune dépendance sous AGPL, GPL ou LGPL (en particulier pas `ua-parser-js` v2). Ne rouvre pas leurs sources pour t'en inspirer ligne à ligne : le cadrage suffit.
8. Git : pas de `push --force`, pas de réécriture d'historique, pas de commit sur `main`, pas de pull request.
9. Secrets : n'affiche, ne journalise et ne commite aucune valeur de secret. Seuls des `.env.example` sans valeur sont commités.
10. Aucune publication externe : pas de message, pas d'issue, pas de commentaire.
11. Aucun site, client ou domaine réel codé en dur, y compris dans les tests : uniquement des noms fictifs (`exemple-a.test`, `client-a`).

### 1.4 Honnêteté des résultats

- Un test n'est « passé » que si tu l'as exécuté cette nuit et que tu en cites la commande et le décompte.
- Un test qui échoue reste dans la suite et figure comme échoué dans le rapport. **Ne désactive, ne saute et n'affaiblis aucun test pour obtenir du vert.**
- Une mesure prise sur le Postgres local de la session est une mesure locale : écris-le. Elle ne dit rien de la production.
- Ce qui n'a pas été fait est écrit comme non fait.

### 1.5 Périmètre

Dans le périmètre : l'étape 1 du plan (moteur) en entier, l'importateur CSV sur fixtures (T10), le contrat de lecture (T11).

**Priorité si le temps manque : un moteur complet et réellement testé plutôt que onze tâches entamées.** Ordre de valeur : T0 à T3 (schéma, ingestion, moteur), puis T4 à T6 (logique, script, collecteur), puis T7 (lecture), T9 (charge) et T8 (surveillance). T10 et T11 viennent en dernier. Ne commence pas une tâche tant que la précédente n'a pas ses tests exécutés ; ne laisse pas une tâche à moitié faite pour en ouvrir une autre.

Ne cherche jamais à rapprocher artificiellement un résultat de celui de Plausible : nos métriques ont leurs propres définitions, et un écart s'explique, il ne s'ajuste pas.

Hors périmètre cette nuit : tableau de bord, écran croisé avec Visibility, SEO Command, Shyrka, déploiement, parcours, tunnels, API publique. Pas de file d'attente, pas de base analytique tierce, pas de nouvelle infrastructure.

---

## 2. Rapport de nuit

Fichier : `reports/2026-11-28-nuit.md` dans `OIA-Analytics`. Crée-le à T0, complète-le à la fin de **chaque** tâche, commite-le à chaque fois. Structure obligatoire :

1. **En une page** : ce qui fonctionne, ce qui ne fonctionne pas, ce qui bloque la collecte réelle.
2. **Tâches** : pour chacune, état (faite, partielle, échouée, non commencée), commits, commande de test, décompte (passés, échoués).
3. **Critères d'acceptation** : le tableau de la section 5 (30 critères), rempli avec la valeur constatée.
4. **Mesures** : durées et volumes relevés, avec la mention « locale ».
5. **Écarts et choix** : tout ce qui diffère des documents de cadrage, et pourquoi.
6. **Questions pour Mickaël** : une ligne par décision attendue, avec ce qu'elle débloque.
7. **Ce que Mickaël fait au réveil** : gestes dans l'ordre, chacun avec son coût éventuel.

---

## 3. Garde-fous ajoutés après la révision 2

Ils viennent de la dernière relecture, qui a pu lire la grille d'auto-évaluation « mesure d'audience » de la CNIL (juillet 2025). Tu ne l'as pas lue : si `cnil.fr` t'est accessible, lis-la à T0 et consigne chaque exigence avec sa page ; sinon applique ce qui suit et marque chaque point « rapporté, non relu ». Aucun de ces points ne vaut avis juridique.

### 3.1 Deux configurations par site, un seul moteur

Colonne `mode` sur `analytics.sites`, valeur par défaut `essentiel`.

| | `essentiel` (exemption de consentement visée) | `avance` (consentement préalable lorsque requis) |
| --- | --- | --- |
| Pages vues, visites, visiteurs du jour, pages, entrées, sorties | Oui | Oui |
| Pays, appareil, navigateur, système | Oui | Oui |
| Référent observé (hôte seulement) | Oui | Oui |
| Paramètres de campagne (`utm_*`, `source`, `ref`) et tout identifiant de campagne | **Jamais collectés** : écartés par le script et, de nouveau, par le collecteur | Collectés |
| Chaîne de requête de l'adresse | **Écartée en entier** | Écartée, sauf les paramètres de campagne |
| Événements personnalisés | Nom seulement, sans propriétés | Nom et propriétés |
| Objectifs et conversions marketing | Non | Oui |
| Chiffres rendus au client | **Arrondis à la dizaine la plus proche** | Exacts, sous la règle des faibles effectifs |
| Envoi par le script | Dès le chargement | Seulement après un signal de consentement, si `consentement_requis` (vrai par défaut) |

- Le mode est appliqué **au plus près de la collecte** : une donnée interdite par le mode ne doit jamais atteindre la base, et pas seulement être masquée à la lecture. Test : en mode `essentiel`, aucune colonne `utm_*` ni `proprietes` n'est jamais non nulle, quoi que le navigateur envoie.
- Signal de consentement : une fonction du script (`oia('consent', true | false)`) appelée par l'outil de consentement du site. Le script ne stocke pas le consentement : c'est le site qui le porte.
- En mode `avance` avec `consentement_requis` : **aucun événement avant le signal d'acceptation** (ni envoi différé, ni mise en file des pages vues antérieures) ; collecte à partir de l'acceptation ; **arrêt immédiat au retrait**, y compris pour les envois en attente de renvoi. Chaque événement porte un indicateur de consentement, et **le collecteur refuse tout événement incompatible avec la configuration du site** (événement sans consentement pour un site qui l'exige, campagne ou propriété pour un site `essentiel`), en le comptant dans les rejets : le script n'est jamais la seule barrière.
- Passer un site de `essentiel` à `avance` ne rend rien de rétroactif.
- Toute fonction de lecture, pour le cockpit comme pour Visibility, SEO Command et Shyrka, respecte le mode du site : elle ne rend que ce que le mode autorise.
- **Intégrations en mode `essentiel`** : la grille restreint les intégrations externes et les finalités marketing, mais admet la réutilisation de données effectivement anonymisées, sous conditions (rapporté par la relecture, pages 2 et 4 ; non relu). En conséquence, Visibility, SEO Command et Shyrka ne reçoivent d'un site `essentiel` que les sorties anonymisées des fonctions de contrat (agrégats arrondis, jamais de session ni d'événement), et aucune sortie destinée à une finalité marketing. Le contrat porte, pour chaque fonction, un drapeau « utilisable par les intégrations en mode essentiel ». Dans le doute, la fonction ne l'est pas.

### 3.2 Anonymisation des résultats

- Le seuil de 5 visites de la révision 2 **n'est pas une garantie suffisante**. En mode `essentiel` : arrondi à la dizaine sur toute valeur rendue. Dans les deux modes : aucune ligne de visite rendue, à aucun rôle.
- **Déductions par comparaison** : deux requêtes voisines ne doivent pas permettre d'isoler une visite par soustraction (total moins total filtré, période moins période amputée d'un jour, filtre et son complément). Écris les tests de ces trois attaques. Si l'arrondi seul ne suffit pas en mode `avance`, applique la suppression des cellules sous le seuil **et** de leur complément, et consigne la règle retenue.
- Seuil et pas d'arrondi sont des paramètres de la plateforme, pas des constantes dispersées.

### 3.3 Adresse IP et droit d'opposition

- L'adresse IP n'est jamais écrite, journalisée ni renvoyée. Troncature avant tout usage (dernier octet en IPv4, 80 derniers bits en IPv6), **toujours active en mode `essentiel`** : la relecture confirme que la grille recommande de tronquer l'adresse IPv4 (pages 2 et 4). Elle reste un paramètre en mode `avance`. Mesure dans un test son effet sur le décompte des visiteurs et consigne-le : c'est une limite à expliquer au client, pas à corriger.
- Opposition du visiteur : un drapeau posé par le visiteur dans le stockage local de son navigateur, à sa demande explicite, que le script lit avant tout envoi et qui persiste. C'est la seule écriture de stockage du script, et elle n'a lieu que sur ce geste. Fournis la fonction qui le pose et celle qui le retire.

### 3.4 Données personnelles dans les adresses et les propriétés

Appliqué dans le script **et** revérifié dans le collecteur (ne jamais faire confiance au navigateur) :

- chaîne de requête et fragment écartés (sauf paramètres de campagne en mode `avance`) ;
- segments de chemin remplacés par un marqueur quand ils ressemblent à une adresse électronique, un jeton (JWT, longue chaîne hexadécimale ou base64), un UUID, un numéro de téléphone, ou une suite de plus de 6 chiffres ;
- mêmes règles sur le référent (hôte seul conservé) et sur les valeurs des propriétés d'événements ;
- noms de propriétés d'une liste de refus (`email`, `mail`, `phone`, `tel`, `token`, `password`, `name`, `nom`, et variantes) rejetés.

Test : un jeu d'adresses piégées ; aucune des chaînes sensibles ne se retrouve dans aucune colonne.

### 3.5 Référent

Le référent d'une visite est **`document.referrer` lu par le script et envoyé dans le corps**. L'en-tête HTTP `Referer` reçu par le collecteur est l'adresse de la page du site lui-même : il ne doit jamais servir de référent. Il peut servir, avec `Origin`, au seul contrôle du domaine. En navigation SPA, le référent externe n'est envoyé qu'avec la première page ; les suivantes n'ont pas de référent externe. Tests des deux cas.

### 3.6 Concurrence entre ingestion et recalcul

- Un événement écrit pendant qu'un passage du moteur traite son site et son jour doit être pris **au passage suivant, à coup sûr**. La marque dans `analytics.a_calculer` ne doit pas pouvoir être effacée par le passage qui ne l'a pas vue. Prouve-le par un test à deux sessions parallèles (le banc a `sqlAsync`), répété assez de fois pour être probant.
- Après recalcul d'un site et d'un jour, **les sessions qui n'existent plus sont supprimées** (identifiant de session non reproduit par le nouveau calcul). Test : un événement tardif qui fusionne deux visites en une ; il ne doit rester qu'une ligne.
- Deux passages du moteur ne se chevauchent jamais (verrou consultatif).

### 3.7 Permissions PostgreSQL

- Toute fonction `security definer` : `set search_path = ''`, noms entièrement qualifiés, `revoke execute … from public`, droit d'exécution accordé rôle par rôle, vérification explicite de l'appartenance de l'appelant au client.
- Les vues `security_invoker` exigent des droits sur les tables sous-jacentes. **Ne résous jamais un refus d'accès en accordant à `authenticated` la lecture de `analytics.session` ou de `analytics.evenement`** : passe par une fonction qui ne rend que des agrégats.
- Tests négatifs obligatoires, par rôle (`anon`, `authenticated` membre du client A, `authenticated` sans appartenance, rôle du collecteur) : lecture des données du client B, lecture d'une ligne de visite, lecture du sel, écriture directe dans chaque table, appel de chaque fonction avec le site d'un autre client. Tous doivent échouer. Ajoute une requête de contrôle qui liste les droits effectifs du schéma et compare à une liste attendue.

### 3.8 Conservation et filtres après purge

- **Événements bruts : une seule durée pour toute la plateforme** (30 jours), puisque les partitions sont communes. Retire la colonne de durée par site sur les événements. La durée par site ne porte que sur les sessions (suppression par site, 25 mois au plus).
- Écris dans le contrat ce qui reste filtrable et jusqu'à quand :

| Filtre | Disponible tant que |
| --- | --- |
| Par référent, campagne, pays, appareil, navigateur, système, page d'entrée, page de sortie, et leurs croisements | Les sessions existent (durée par site) |
| Par page vue quelconque, par événement personnalisé, croisés avec autre chose | Les événements bruts existent (30 jours) |
| Ventilations simples, sans croisement | Toujours (agrégats quotidiens) |
| Historique importé de Plausible | Ventilations simples seulement |

Une demande hors de ces limites répond « non disponible sur cette période », avec la raison. Jamais un résultat partiel présenté comme complet.

### 3.9 Surveillance de la collecte

- Détection d'un site qui cesse d'émettre : une tâche planifiée compare le temps écoulé depuis `dernier_evenement_le` à un seuil par site (par défaut 24 heures pour un site déjà vérifié) et écrit une alerte dans `analytics.alerte` ; l'alerte se ferme d'elle-même au retour des données.
- Autres alertes : passage du moteur trop long ou en échec ; bond des rejets pour un motif ; marque `a_calculer` restée plus de 30 minutes.
- Une fonction de contrat rend les alertes ouvertes d'un client.

---

## 4. Les tâches, dans l'ordre

Chaque tâche se termine par : tests exécutés, rapport mis à jour, commit, push.

### T0 · Préparation

- Vérifie l'accès aux deux dépôts et la présence de Postgres (`initdb`). S'il manque, installe-le par le gestionnaire de paquets de la session ; si c'est impossible, fais les tâches sans base (T4, T5, T11) et dis-le.
- Lis les cinq documents de référence. Tente de lire la grille de la CNIL.
- Crée le squelette de `OIA-Analytics` : `pnpm`, TypeScript strict, Vitest, mêmes versions de Node et d'outils que `OIA`.

```
sql/            migrations numérotées du schéma analytics
packages/core/  logique pure : validation, expurgation, robots, agent utilisateur, attribution, modes
apps/collector/ gestionnaire HTTP et script du navigateur
test/           banc Postgres jetable, scénarios, bout en bout, charge
reports/        rapport de nuit
```

- Recopie le banc Postgres jetable (`packages/database/test/pg/banc.ts` de `OIA`, code de la maison). Écris une fixture minimale du schéma `vis` (tables `client`, `client_member`, `site` avec leur unicité `(id, client_id)`, et l'émulation de `auth.uid()`), fidèle aux migrations de `OIA`, et un test qui vérifie cette fidélité si le dépôt `OIA` est présent.
- Script de contrôle des licences des dépendances (liste d'autorisation : MIT, ISC, BSD, Apache-2.0, Unlicense), lancé par les tests.
- Crée le rapport de nuit.

### T1 · Schéma et sécurité

Migration `sql/0001_analytics.sql` : tables de `08-metriques-et-donnees.md`, corrigées par la section 3 (`mode`, `consentement_requis`, troncature, conservation, `analytics.alerte`), partitions par jour avec leur index unique `(site_id, id)`, clés étrangères composées, RLS, rôle du collecteur, retour arrière en fin de fichier. Tests : ceux de 3.7, plus le refus d'une ligne dont le client n'est pas celui du site.

### T2 · Ingestion

`analytics.ingerer` selon le document 08 et la section 3. Tests : réponse perdue puis renvoi (une page vue) ; renvoi après minuit (une, comptée le premier jour) ; vingt envois simultanés (une ligne) ; clé inconnue, site inactif, domaine non déclaré (refus comptés dans `analytics.rejet`) ; application du mode (3.1) ; premier événement qui pose `script_verifie_le`.

### T3 · Moteur

`analytics.calculer`, `analytics.recalculer`, tâches planifiées (partitions, sels, purges). Si `pg_cron` n'existe pas en local, teste les fonctions en les appelant et livre les instructions de planification dans la migration. Tests : scénarios de métriques aux **valeurs calculées à la main et écrites dans le test** (visite simple, rebond, retour après 31 minutes, navigation à cheval sur minuit = deux visites, deux référents, fuseau du site différent de UTC) ; concurrence et sessions obsolètes (3.6) ; double calcul sans effet ; identifiants de trois jours sans lien ; purge des sels échus.

### T4 · Logique pure (`packages/core`)

Schéma strict de l'événement ; expurgation (3.4) ; détection des robots et des navigateurs sans interface ; familles de navigateur, de système et d'appareil par règles maison ; référent et campagne séparés ; classement IA avec sa preuve ; règles des modes. Tests : listes d'agents (100 % de refus sur les robots, 0 refus sur les navigateurs réels) ; parité avec le SQL sur un même jeu d'exemples ; une visite sans référent portant `utm_source=chatgpt` n'est jamais un « référent IA observé ».

### T5 · Script du navigateur

Écrit à neuf, sans dépendance. Une requête par page vue (`fetch`, `keepalive`, `text/plain`), un renvoi en cas d'échec avec le même identifiant, navigation SPA, exclusions (automates, pré-rendu, `localhost`, opposition), signal de consentement, expurgation côté navigateur, référent selon 3.5. Mesure et consigne la taille compressée (cible : 1,5 Ko ; si les garde-fous de la section 3 la font dépasser, donne la taille réelle et ce qui pèse, sans retirer de garde-fou).

### T6 · Collecteur

Un gestionnaire `(Request) => Promise<Response>` sans dépendance à un hébergeur, plus un serveur local pour les tests. Ordre des contrôles du document 08, section 3. Connexion à la base par le rôle dédié ; **réponse seulement après l'écriture** ; erreur si la base refuse. Point de diagnostic du chemin réseau qui ne rend jamais d'adresse. Aucune clé de service, nulle part. Tests de bout en bout avec un navigateur piloté sur une page de test locale et le Postgres jetable : valeurs exactes, aucun cookie, aucune écriture de stockage hors opposition, base coupée puis rétablie.

### T7 · Lecture

Fonctions de contrat rendant des agrégats : synthèse, série par jour, ventilation par dimension, filtres croisés, trafic IA par moteur et par preuve, qualité de collecte, alertes. Mode, arrondi et faibles effectifs selon 3.1 et 3.2 ; limites de 3.8. Tests : les trois attaques par comparaison ; isolation entre clients ; « non disponible sur cette période ».

### T8 · Surveillance

Section 3.9, avec ses tests (site muet, retour à la normale, passage en échec).

### T9 · Charge, en local

Injecte 10 000 puis 100 000 événements synthétiques répartis sur plusieurs sites fictifs. Relève : débit et durée d'écriture au 95e centile, durée d'un passage du moteur, taille par événement et par session, index compris. Vérifie qu'aucun événement accusé n'est absent. Compare les tailles aux hypothèses de `09-couts.md` (400 et 450 octets) et consigne l'écart. Ce sont des mesures locales : aucune conclusion sur la production.

### T10 · Importateur de l'export Plausible

Sur l'export témoin s'il a été fourni (jamais commité), sinon sur des fixtures synthétiques bâties d'après les colonnes documentées, en le disant. Aperçu avant écriture, écriture par jour entier, lacunes déclarées, refus d'un fichier illisible avec le numéro de ligne. Tests : double import sans effet ; export tronqué (mesure absente = vide, jamais zéro) ; export plus long qui recouvre le premier.

### T11 · Contrat d'interface (dépôt `OIA`) et documentation interne (dépôt privé)

- Dans `OIA`, **un seul fichier** : `docs/interface/contrat-donnees-analytics.md`. Noms, paramètres et colonnes des fonctions de lecture, comportement par mode, drapeau d'usage par les intégrations, limites de 3.8, définitions des métriques telles qu'un client les lit. **Aucun algorithme, aucun schéma interne, aucun mécanisme de calcul, aucune règle de filtrage des robots.**
- Dans `OIA-Analytics` : `docs/modele-interne.md`, la révision 3 du modèle de données et des mécanismes (modes, conservation, référent, anonymisation, concurrence). C'est désormais là que vit le détail.
- **Ne modifie plus `docs/analytics/` dans le dépôt public**, hormis une ligne en tête de `08-metriques-et-donnees.md` indiquant que la suite du modèle est tenue dans le dépôt privé. Ne supprime ni ne réécris rien de ce qui y est déjà publié : la décision sur ces documents revient à Mickaël.

---

## 5. Critères d'acceptation à remplir dans le rapport

| # | Critère | Attendu |
| --- | --- | --- |
| 1 | Réponse perdue puis renvoi | 1 page vue |
| 2 | Renvoi après minuit | 1 page vue |
| 3 | Vingt envois simultanés du même événement | 1 ligne |
| 4 | Base indisponible | Erreur renvoyée, 0 ligne ; renvoi suivant réussi, 1 ligne |
| 5 | Scénarios de métriques | Valeurs exactes ; navigation à cheval sur minuit = 2 visites |
| 6 | Même adresse et même agent sur trois jours | 3 identifiants que rien ne relie |
| 7 | Événement reçu pendant un recalcul | Pris au passage suivant, sur toutes les répétitions |
| 8 | Sessions obsolètes après recalcul | 0 |
| 9 | Mode `essentiel` | Aucune campagne ni propriété en base ; valeurs rendues arrondies à la dizaine |
| 10 | Attaques par comparaison | Les 3 échouent |
| 11 | Ligne de visite rendue | Par aucune vue ni fonction, à aucun rôle |
| 12 | Adresses piégées | Aucune chaîne sensible en base |
| 13 | Référent | Vient du corps de la requête ; l'en-tête HTTP n'est jamais le référent |
| 14 | Visite sans référent avec `utm_source=chatgpt` | Jamais sous « référent IA observé » |
| 15 | Tests négatifs de permissions | Tous refusés ; droits effectifs conformes à la liste attendue |
| 16 | Rôle du collecteur | N'exécute que l'ingestion et la lecture du sel |
| 17 | Clé de service | Absente du collecteur et de sa configuration |
| 18 | Robots | 100 % de refus sur les robots, 0 sur les navigateurs réels |
| 19 | Script | Taille compressée relevée ; aucun cookie ; aucune écriture de stockage hors opposition |
| 20 | Vie privée | Aucune adresse IP en base ni en journal ; aucun sel échu |
| 21 | Site muet | Alerte ouverte, puis fermée au retour des données |
| 22 | Charge locale | 0 événement accusé puis absent ; mesures relevées |
| 23 | Licences | Aucune dépendance hors liste d'autorisation |
| 24 | Import | Double import sans effet ; aucune valeur inventée |
| 25 | Mode `avance`, avant consentement | 0 requête émise par le script, 0 ligne en base, sur une navigation de plusieurs pages |
| 26 | Mode `avance`, après acceptation | Collecte à partir de l'acceptation seulement ; les pages vues avant ne sont pas rattrapées |
| 27 | Mode `avance`, après retrait | 0 requête après le retrait, renvois en attente compris |
| 28 | Événement incompatible avec la configuration du site | Refusé par le collecteur et compté dans les rejets, même si le script est contourné |
| 29 | Intégrations en mode `essentiel` | Aucune fonction non marquée utilisable ne rend de donnée à Visibility, SEO Command ou Shyrka |
| 30 | Dépôt public | Un seul fichier ajouté (le contrat), sans détail d'implémentation |

Un critère non atteint est écrit non atteint, avec le diagnostic.

---

## 6. Ce que Mickaël fera au réveil (pour mémoire, ne pas faire)

1. Lire la première page du rapport de nuit et les questions.
2. Faire relire par un juriste les deux modes au regard de la grille de la CNIL, **avant toute collecte sur des visiteurs réels**.
3. Décider de l'application de la migration sur la base OIA (sauvegarde, répétition terminée par `rollback`, puis application), et de la création du rôle du collecteur.
4. Donner son accord explicite pour le projet Vercel du collecteur, son plafond de dépense (proposé : 10 $ par mois, avec alertes) et le sous-domaine de collecte (proposé : `collect.oolala.ae`, sans proxy intermédiaire).
5. Confirmer les deux pilotes (proposés : Maisons.co s'il est suivi par Plausible, et un site Oolala non mesuré) et fournir l'export Plausible du premier.
6. Vérifier si des liens de tableau de bord partagés ou des rapports par courriel de Plausible sont réellement utilisés.
