# OIA Analytics Engine · Coûts à 100 000, 1 million et 10 millions de pages vues par mois

Date : 27 novembre 2026, **révision 2** (tarifs Vercel de Francfort corrigés, disque facturé au provisionné, coût marginal à mesurer pendant le pilote). **Estimations de travail.** Aucune dépense n'est engagée ; aucun service nouveau n'est nécessaire aux deux premiers paliers.

## 1. Fiabilité des prix unitaires

| Poste | Prix | Niveau de preuve |
| --- | --- | --- |
| Supabase, calcul : Micro 10 $, Small 15 $, Medium 60 $, Large 110 $ par mois | Documentation Supabase | Vérifié (texte intégral) |
| Supabase, disque : 8 Go inclus par projet, puis 0,125 $ par Go et par mois, **facturé sur le disque provisionné du projet entier**. Le disque grandit seul par paliers de 50 % à 90 % de remplissage et ne rétrécit pas | Documentation Supabase | Vérifié |
| Supabase, requêtes à l'API : non facturées | Page tarifaire | Extrait de recherche |
| Vercel, appels de fonction : 0,60 $ par million | Documentation Vercel | Extrait de recherche |
| Vercel, calcul à Francfort : 0,184 $ par heure de processeur actif, 0,0152 $ par Go-heure de mémoire | Documentation Vercel | Extrait de recherche |
| Vercel, requêtes à Francfort : 10 millions incluses par mois dans l'offre Pro, puis **2,60 $** par million | Page des tarifs régionaux de Vercel | Relevé par la relecture externe ; non relu depuis cette session (site bloqué). La révision 1 utilisait 2 $ |
| Vercel, règle de limite de débit à Francfort : **0,65 $** par million de requêtes autorisées | Page des tarifs régionaux de Vercel | Relevé par la relecture externe ; non relu. La révision 1 utilisait 0,50 $ |
| Vercel, crédit d'usage de 20 $ par mois inclus dans l'offre Pro | Documentation Vercel | Extrait de recherche |

Les prix Vercel n'ont pas pu être lus sur la page tarifaire (site bloqué depuis cette session). **À confirmer sur vercel.com/pricing avant ouverture, puis à mesurer** : le tableau d'usage de Vercel donnera le coût réel par million après la première semaine.

## 2. Hypothèses de calcul

| Hypothèse | Valeur | Sensibilité |
| --- | --- | --- |
| Requêtes de collecte par page vue | 1 (2 si le signal de départ de page est activé) | Double le poste Vercel |
| Téléchargements du script par page vue | 0,3 (mis en cache par le navigateur) | Faible |
| Temps de processeur par requête | 5 ms | À mesurer |
| Pages vues par visite | 2 | Détermine la taille des sessions |
| Taille d'un événement, index compris | 400 octets | À mesurer |
| Taille d'une session, index compris | 450 octets | À mesurer |
| Conservation | Événements 30 jours, sessions 25 mois, agrégats sans limite | Levier principal sur le disque |
| Consommation Vercel des autres projets | Inconnue | Décide si les 10 millions de requêtes incluses suffisent |

Coût marginal Vercel par million de pages vues : environ **1,7 $** tant que les requêtes incluses suffisent (fonction 1,1 $, limite de débit 0,65 $), environ **5,1 $** au-delà (1,3 million de requêtes à 2,60 $ en plus).

Le collecteur répond désormais après l'écriture en base : le temps d'attente s'allonge, mais le processeur n'est pas facturé pendant l'attente ; l'effet porte sur la mémoire provisionnée, déjà comptée avec 50 ms par requête.

## 3. Par palier

| | 100 000 pages vues par mois | 1 million | 10 millions |
| --- | --- | --- | --- |
| Requêtes de collecte | 0,1 million | 1 million | 10 millions |
| Débit moyen, et en pointe (×10) | 0,04 par seconde, 0,4 | 0,4 par seconde, 4 | 4 par seconde, 40 |
| **Vercel** | moins de 1 $ | 2 à 5 $ | 25 à 51 $ |
| Événements bruts (30 jours) | 0,04 Go | 0,4 Go | 4 Go |
| Sessions, après 12 mois | 0,3 Go | 2,7 Go | 27 Go |
| Sessions, après 25 mois | 0,6 Go | 5,6 Go | 56 Go |
| Base de données | Base OIA existante, instance actuelle | Base OIA existante ; passage possible à la taille supérieure | **Projet dédié**, taille Medium ou Large |
| **Supabase** | 0 $ | 0 à 5 $ | 63 à 117 $ (60 ou 110 $ de calcul, 3 à 7 $ de disque) |
| **Total mensuel estimé** | **moins de 1 $** | **2 à 10 $** | **90 à 170 $** |

Lecture :

- **Le « 0 $ » côté Supabase vaut tant que le projet OIA a de la marge** : il occupe aujourd'hui 36 Mo sur 8 Go. Le coût réel dépend du disque du projet entier et, surtout, du travail imposé à la base du cockpit, qui se mesure et ne se chiffre pas à l'avance.
- **Le coût marginal réel reste à établir** avec l'usage Vercel déjà consommé par l'équipe (inconnu ici) et les mesures du pilote. Ces trois paliers sont des ordres de grandeur pour décider, pas un devis.
- **Jusqu'à environ 1 million de pages vues, le coût reste dans le bruit** et tient probablement dans le crédit d'usage déjà payé avec l'offre Vercel Pro. Aucune infrastructure à créer.
- **Vers 1 million**, le disque approche les 8 Go inclus au bout de deux ans. Deux leviers gratuits avant de payer : réduire la conservation des sessions (13 mois divisent le volume par deux) ou ne garder que les agrégats au-delà d'un an.
- **À 10 millions**, la base du cockpit ne doit plus porter la collecte. Le déclencheur réel du projet dédié n'est pas ce volume mais les signaux mesurés de l'ADR 0002, section 5, qui peuvent se manifester bien avant. C'est aussi le palier où une base analytique spécialisée et une file d'attente méritent d'être réévaluées.

## 4. Ce qui peut faire dériver la facture

| Risque | Parade |
| --- | --- |
| Trafic de robots ou attaque sur le point de collecte : chaque requête est facturée, même refusée | Règle de limite de débit ; plafond de dépense Vercel avec alerte (et mise en pause en dernier recours) |
| Signal de départ de page activé partout | Désactivé par défaut, activé site par site |
| Disque qui grossit sans surveillance | Vue de suivi de la taille ; purge par partition ; seuil d'alerte à 6 Go |
| Requêtes du tableau de bord sur de longues périodes | Lecture des agrégats par défaut ; les sessions ne sont lues que pour un filtre croisé |
| Croissance du nombre de sites clients | Coût proportionnel aux pages vues, pas au nombre de sites : c'est la base d'une tarification à l'usage |

## 5. Pour une tarification future

Le coût de revient est de l'ordre de **2 à 17 $ par million de pages vues** selon le palier, hors travail humain. Ce chiffre est à remesurer en production avant de fixer un prix de vente ; il n'inclut ni le support ni la part de l'offre Pro déjà payée pour d'autres usages.
