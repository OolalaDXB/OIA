# OIA Analytics Engine · Références techniques et licences

Date : 27 novembre 2026. Étude en lecture seule des sources d'Umami (`umami-software/umami`, v3.5.0, commit `dbb8d606`) et de Plausible (`plausible/analytics`, commit `06efc5e7`). Aucun code n'a été exécuté ni copié.

Niveau de preuve : tout ce qui suit est **lu dans les sources**, sauf mention « hypothèse ».

## 1. Licences : ce qui peut être réutilisé

| Élément | Licence | Conséquence pour un produit propriétaire et commercialisable |
| --- | --- | --- |
| Umami (tout le dépôt) | MIT | Réutilisation de code permise avec mention de copyright. Non prévue : rien n'est repris |
| Plausible (dépôt principal) | AGPL-3.0 ou ultérieure | **Aucun code ne doit être repris**, même adapté : l'AGPL imposerait de publier OIA Analytics sous AGPL. Lire pour comprendre un mécanisme est permis ; les idées et formules ne sont pas protégées, leur expression l'est |
| Plausible, dossier `tracker/` | MIT | Réutilisable en droit. Non prévu : notre script est plus petit et écrit à neuf |
| Plausible, dossiers `extra/` et `assets/js/dashboard/extra/` | Non libres (« no rights to use ») | Ni étudiés ni repris |
| Marques « Plausible » et « Umami » | Marques déposées | Ne pas les employer pour nommer ou décrire le produit, hors mention factuelle de compatibilité d'import |
| `ua-parser-js` v2 (utilisé par Umami) | AGPL-3.0 ou ultérieure (hypothèse, de mémoire) | **À exclure** de nos dépendances |
| `isbot` | Unlicense (hypothèse) | Utilisable ; à confirmer dans le `package.json` à l'installation |
| Listes de référents de Plausible (`referers.yml`, issu de snowplow-referer-parser) | Dérivé de listes sous GPLv3 (hypothèse) | **Non repris.** Notre table `ai_referrers` et nos règles de sources sont construites à partir de faits observables (noms de domaine), qui ne sont pas protégeables |
| Données Matomo device-detector (utilisées par Plausible) | LGPL-3.0 ou ultérieure (hypothèse) | Non reprises |

Règle retenue : **aucune dépendance sous AGPL, GPL ou LGPL, aucune copie de code tiers.** Un test de build vérifiera la licence de chaque dépendance du paquet (liste d'autorisation : MIT, ISC, BSD, Apache-2.0, Unlicense). Reconnaissance d'agent utilisateur : une fonction maison de quelques expressions régulières (famille de navigateur, système, type d'appareil), suffisante pour les ventilations demandées.

## 2. Mécanismes observés, et ce que nous en retenons

### Collecte

| | Umami | Plausible | Retenu pour OIA |
| --- | --- | --- | --- |
| Transport | `fetch` avec `keepalive`, sans identifiants | `fetch` avec `keepalive`, `Content-Type: text/plain` | `fetch` avec `keepalive` et `text/plain` : pas de requête préalable CORS, donc une seule requête par page vue |
| Navigation SPA | Enveloppe `pushState` et `replaceState` | Enveloppe `pushState`, écoute `popstate`, ignore si le chemin est inchangé, gère le retour par cache (`pageshow`) | Modèle Plausible |
| Exclusions côté navigateur | Drapeau local de désactivation, liste de domaines | `localhost`, `file:`, automates (`navigator.webdriver`, `_phantom`, `__nightmare`, `Cypress`), drapeau local `plausible_ignore`, page en pré-rendu différée | Modèle Plausible, avec notre propre drapeau d'opposition |
| État côté navigateur | Jeton signé renvoyé par le serveur, gardé en mémoire | Aucun | **Aucun** : ni cookie, ni stockage, ni jeton |

### Identité du visiteur

| | Umami | Plausible | Retenu pour OIA |
| --- | --- | --- | --- |
| Formule | Hachage du site, de l'IP, de l'agent, d'un sel et d'un secret | SipHash du sel, de l'agent, de l'IP et du domaine | HMAC-SHA-256 du sel sur site, IP et agent, tronqué à 16 octets |
| Sel | **Dérivé** de la date et d'un secret fixe : jamais supprimé, donc recalculable par qui détient le secret | 16 octets **aléatoires**, en base, rotation quotidienne à 00:00 UTC, **supprimés après 48 h** | Modèle Plausible : sel aléatoire quotidien, supprimé après 48 h. Passé ce délai, plus personne, nous compris, ne peut relier un identifiant à une adresse IP |
| Continuité à minuit | Sans objet (sel mensuel) | Recherche aussi la session sous le sel de la veille | **Non repris** : conserver l'empreinte de la veille permettrait de chaîner les jours. Visites coupées à minuit, heure du site |

### Sessions, rebond, durée

| | Umami | Plausible | Retenu pour OIA |
| --- | --- | --- | --- |
| Fin de session | 30 minutes d'inactivité, état dans le jeton du navigateur | 30 minutes d'inactivité, état dans un cache en mémoire du serveur | 30 minutes d'inactivité, **calculées en SQL** à partir des événements : aucun état à tenir dans le collecteur |
| Rebond | Une page vue, aucun événement | Moins de deux pages vues et aucun événement interactif | Une page vue et aucun événement personnalisé |
| Durée de visite | Dernier événement moins premier | Dernier événement moins début | Dernier événement moins premier |
| Temps sur la page | Absent | Événement d'engagement envoyé au départ de la page | Option par site (P1), car elle double le nombre de requêtes |

### Visiteurs uniques sur plusieurs jours

- Plausible : `uniq(user_id)` sur la période. L'identifiant changeant chaque jour, **une même personne revenue deux jours compte deux fois**, et le décompte est approché.
- Umami : dédoublonnage sur le mois civil, double compte d'un mois à l'autre.

Conséquence (corrigée en révision 2) : le chiffre de Plausible sur une période est proche d'une somme de visiteurs quotidiens, **sans lui être égal** : son sel tourne à minuit UTC alors que ses jours suivent le fuseau du site, et son décompte est approché. La somme des jours de son export peut donc dépasser ce que son tableau de bord affichait. Nous retenons « visiteurs quotidiens cumulés » comme métrique propre à OIA, nommée, **sans revendiquer de parité**.

### Filtrage des robots et des abus

| | Umami | Plausible | Retenu pour OIA |
| --- | --- | --- | --- |
| Agent utilisateur | Bibliothèque `isbot` | Bibliothèque de détection, « Headless Chrome » | Détection par agent utilisateur côté collecteur, automates côté script |
| Adresses de centres de données | Absent | Lu dans un en-tête posé par leur proxy ; aucune liste dans l'édition libre | Non retenu en première version (liste à maintenir). Remplacé par la règle d'anomalie ci-dessous |
| Domaine d'origine | Liste de domaines côté script | Liste d'hôtes autorisés par site | Vérification **côté collecteur** : l'hôte de la page doit appartenir aux domaines déclarés du site |
| Débit | Absent | Limite par site | Règle du pare-feu de l'hébergeur, plus exclusion à l'agrégation des identifiants au volume anormal |
| Validation | Schéma, champs tronqués (adresse 500, nom d'événement 50) | Adresse 2000 octets, nom 120, 30 propriétés | Schéma strict, tailles bornées, rejet du reste |
| Motif de rejet | Non conservé | Motif conservé par événement | **Compteur de rejets par site, par jour et par motif**, sans le contenu : la qualité de la collecte devient mesurable |

### Stockage

- Umami interroge les lignes brutes dans Postgres, sans pré-agrégation : simple, mais le coût de lecture croît avec le volume.
- Plausible tient deux tables dans ClickHouse : événements et **sessions**, la ligne de session portant page d'entrée, page de sortie, source, campagne, pays, appareil, navigateur, système, pages vues, durée et rebond.

Retenu : le modèle à deux niveaux de Plausible (événements, sessions), dans Postgres, complété par des agrégats quotidiens. Le tableau de bord lit les agrégats ; les filtres croisés lisent les sessions ; les événements bruts ne servent qu'au calcul et au temps réel, et sont purgés tôt.

### Attribution des sources

- Plausible : `utm_source`, puis `source`, puis `ref`, puis l'en-tête référent. Référent ignoré s'il est sur le même hôte. Attribution fixée au début de la session.
- Umami : conserve les valeurs brutes, classe à la lecture.

Retenu : attribution fixée à la première page de la session ; **référent observé et campagne déclarée conservés dans des champs séparés**, jamais fondus ; **classement à la lecture** par des tables de règles versionnées (dont `ai_referrers`), chaque classement portant sa preuve.

### Domaines d'assistants IA relevés dans les deux outils

`chatgpt.com`, `chat.openai.com`, `claude.ai`, `copilot.microsoft.com`, `copilot.com`, `gemini.google.com`, `perplexity.ai`, `pplx.ai`, `deepseek.com`, `grok.com`, `x.ai`, `phind.com`, `meta.ai`. Ce sont des faits (des noms de domaine), repris comme jeu initial de `ai_referrers`, chacun avec sa justification. `chat.mistral.ai` reste une hypothèse à confirmer par observation.
