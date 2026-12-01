# Contrat de données OIA Analytics, version 1

Mis à jour le 30 novembre 2026. **Appliqué sur la base OIA**, en phase d'essai fermée (organisations de test, données synthétiques). Le moteur qui sert ce contrat vit dans un dépôt privé. Ce contrat est le seul point d'entrée du cockpit, de Visibility, de SEO Command et de Shyrka : personne ne lit les tables.

## Règles communes

- Appel avec la session de l'utilisateur. Un site d'un autre client et un site inexistant donnent la même réponse : « site introuvable ou accès non accordé ».
- **Aucune fonction ne rend de ligne de visite ni d'identifiant de visiteur.** Seulement des agrégats.
- Le **mode du site** décide de la présentation :

| | Site `essentiel` | Site `avance` |
| --- | --- | --- |
| Valeurs non filtrées | Arrondies à la dizaine | Exactes |
| Valeurs filtrées ou ventilées | Arrondies à la dizaine ; clés sous 10 non rendues | Arrondies à 5 ; clés sous 5 non rendues |

- Paramètre `p_usage` : `'cockpit'` (défaut) ou `'integration'` (Visibility, SEO Command, Shyrka). Pour un site `essentiel`, une intégration ne peut appeler que les fonctions marquées ci-dessous.
- Une mesure absente vaut `null` et s'affiche « non mesurable » ou « non disponible ». Jamais 0.
- Chaque ligne quotidienne porte sa `provenance` : `oia_analytics` ou `plausible_csv`. Pour un site et un jour, une seule est retenue : `oia_analytics` à partir de la date de bascule du site, `plausible_csv` avant. Jamais d'addition.

## Définitions

| Métrique | Définition |
| --- | --- |
| Page vue | Une page affichée, comptée une seule fois quel que soit le nombre de renvois |
| Visiteur du jour | Navigateur distinct ce jour-là, sur ce site. L'identifiant change chaque jour à minuit, heure du site |
| Visiteurs quotidiens cumulés | Somme des visiteurs de chaque jour d'une période. Une personne revenue trois jours compte trois fois. Ce n'est pas un nombre de personnes distinctes |
| Visite | Suite de pages d'un même visiteur sans interruption de plus de 30 minutes. Ne franchit jamais minuit |
| Rebond | Visite d'une seule page vue, sans événement personnalisé |
| Durée de visite | Temps entre le premier et le dernier événement. Le temps passé sur la dernière page n'est pas compté |
| Référent observé | Site d'où vient le visiteur, tel que transmis par son navigateur |
| Campagne déclarée | Paramètres `utm_*` du lien. Une déclaration, pas une observation. Mode avancé seulement |

## Fonctions

| Fonction | Rend | Intégration en mode essentiel |
| --- | --- | --- |
| `ana_synthese_v1(site, du, au, usage)` | `visiteurs_quotidiens_cumules`, `visites`, `pages_vues`, `taux_rebond`, `duree_moyenne_s`, `jours_mesures`, `provenances`, `arrondi` | Oui |
| `ana_serie_v1(site, du, au, usage)` | Par jour : `jour`, `provenance`, `visiteurs`, `visites`, `pages_vues`, `rebonds`, `duree_s` | Oui |
| `ana_ventilation_v1(site, du, au, dimension, limite, usage)` | Par clé : `cle`, `visiteurs`, `visites`, `pages_vues`, `occurrences`, `provenances` | Oui |
| `ana_trafic_ia_v1(site, du, au, usage)` | `moteur`, `preuve`, `visites`, `version_regles` | Oui |
| `ana_filtrer_v1(site, du, au, filtres, usage)` | `disponible`, `raison`, `visites`, `pages_vues`, `rebonds`, `duree_s`, `couvert_du`, `couvert_au`, `partiel` | Non |
| `ana_collecte_v1(site)` | `ouverte`, `raison` | Non |
| `ana_etat_collecte_v1(site)` | `statut_script`, `dernier_evenement_le`, `collecte_ouverte`, `raison_fermeture`, `acceptes_aujourdhui`, `acceptes_7j`, `refuses_aujourdhui`, `refuses_7j`, `arrondi`, `dernier_calcul_le`, `jours_en_attente`, `attente_depuis`, `calcul_en_erreur`, `quota_utilise`, `quota_mensuel`, `quota_atteint`, `plafond_minute`, `jours_mesures_30j`, `premier_jour_mesure` | Non |
| `ana_portefeuille_v1(du, au, organisation)` | `site_id`, `organisation_id`, `organisation`, `domaine`, `mode`, `visites`, `pages_vues`, `visiteurs_quotidiens_cumules`, `etat`, `arrondi`, `jours_mesures`, `jours_periode`, `visites_avant`, `etat_avant`, `statut_script`, `dernier_evenement_le`, `collecte_ouverte`, `raison_fermeture`, `acceptes_7j`, `refuses_7j`, `dernier_calcul_le`, `jours_en_attente`, `attente_depuis`, `calcul_en_erreur`, `quota_utilise`, `quota_mensuel`, `quota_atteint` | Non |
| `ana_anomalies_v1(site, du, au)` | `jour`, `visites`, `reference`, `ecart`, `sens`, `seuil`, `jours_reference`, `juge`, `motif_non_juge`, `arrondi` | Non |
| `ana_qualite_v1(site, du, au)` | Événements refusés : `jour`, `motif`, `nombre` | Non |
| `ana_alertes_v1()` | Alertes ouvertes des sites de l'appelant : `site_id`, `type`, `detail`, `ouverte_le` | Non |
| `ana_temps_reel_v1(site, usage)` | Cinq dernières minutes : `visiteurs_actifs`, `pages_vues`, `depuis` | Non |
| `ana_objectifs_v1(site, du, au, usage)` | Par objectif : `objectif_id`, `nom`, `type`, `cible`, `conversions`, `visites`, `taux` | Non |

Gestes (écriture) :

| Fonction | Qui | Effet |
| --- | --- | --- |
| `ana_definir_objectif_v1(site, nom, type, cible)` | Propriétaire ou approbateur du client ; site en mode avancé | Crée un objectif. `type` : `evenement` (nom de l'événement) ou `page` (chemin exact) |
| `ana_retirer_objectif_v1(objectif)` | Propriétaire ou approbateur du client | Retire l'objectif ; l'historique des agrégats reste |
| `ana_classer_referent_v1(type, motif, moteur, justification)` | Propriétaire d'un client interne | Change une règle de classement des assistants IA. `moteur` nul : retrait. Chaque changement est une nouvelle version |

Une conversion est une visite ayant atteint l'objectif. Sous le seuil, `conversions` et `taux` sont vides. Les objectifs relèvent d'une finalité marketing : mode avancé seulement.

Vue `ana_sites_v1` : `site_id`, `client_id`, `domaines`, `fuseau`, `actif`, `mode`, `consentement_requis`, `signal_depart`, `cle_publique`, `script_verifie_le`, `dernier_evenement_le`, `bascule_le`, `statut_script` (`en_attente`, `verifie`, `muet`).

Dimensions de `ana_ventilation_v1` : `referent`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `source_plausible`, `page`, `page_entree`, `page_sortie`, `pays`, `appareil`, `navigateur`, `systeme`, `evenement`.

Filtres de `ana_filtrer_v1` (objet JSON, valeurs texte) : `referent_hote`, `utm_source`, `utm_medium`, `utm_campaign`, `pays`, `appareil`, `navigateur`, `systeme`, `page_entree`, `page_sortie`.

### Trafic venant des assistants IA

`ana_trafic_ia_v1` rend une ligne par moteur **et par preuve**. Les preuves ne s'additionnent pas et ne se fondent jamais dans un même compteur :

| Preuve | Sens |
| --- | --- |
| `referent_observe` | Le navigateur a transmis un référent appartenant à l'assistant |
| `campagne_declaree` | Le lien portait un paramètre de campagne nommant l'assistant, sans référent observé |
| `source_plausible` | Historique importé : libellé déjà fusionné par Plausible, nature inconnue |

Ce trafic est un **plancher** : une partie des visites venues d'assistants arrive sans référent et reste en « direct ».

### Réponses « non disponible »

`ana_filtrer_v1` rend `disponible = false` avec sa `raison` dans deux cas :

- « effectif trop faible » : la population filtrée, ou son complément, est sous le seuil ;
- « non disponible sur cette période » : la période sort des sessions mesurées par OIA Analytics.

| Demande | Disponible tant que |
| --- | --- |
| Ventilation simple | Toujours |
| Filtres croisés sur référent, campagne, pays, appareil, navigateur, système, page d'entrée, page de sortie | Les sessions existent (durée par site, 25 mois au plus) |
| Historique importé de Plausible | Ventilations simples seulement |
| Filtre par page vue quelconque ou par événement, croisé avec autre chose | Non proposé dans cette version |

## Alertes

Types rendus aux clients : `site_muet` (site vérifié sans événement depuis son seuil, 24 heures par défaut ; se ferme au retour des données), `rejets_en_hausse`.

## Couverture du filtre croisé

`ana_filtrer_v1` indique la plage réellement couverte par le calcul (`couvert_du`, `couvert_au`). Si elle est plus courte que la période demandée, `partiel` vaut vrai et l'interface l'écrit sous le résultat. Les seuils de restitution ne changent pas.

## Ouverture de la collecte

`ana_collecte_v1` dit si les événements d'un site sont enregistrés. Tant que la collecte n'est pas ouverte pour l'organisation, `ouverte` vaut faux, avec la `raison` à afficher telle quelle.

## Description formelle

Le contrat de lecture est décrit au format OpenAPI 3.1 dans `analytics-lecture.openapi.yaml`.

## État de la collecte d'un site

`ana_etat_collecte_v1` rend en une ligne ce que l'écran « Qualité de collecte » affiche : installation, dernier événement, envois acceptés et écartés (aujourd'hui et sur 7 jours, au fuseau du site), fraîcheur du calcul, quota du mois, limite par minute, couverture des 30 derniers jours. Uniquement des compteurs et des dates. En mode essentiel, les envois acceptés sont arrondis et `arrondi` vaut vrai. Un site inaccessible à l'appelant lève la même erreur qu'un site inexistant.

L'écran en tire un verdict par des règles fixes : collecte fermée, quota atteint, aucun événement reçu, site muet (à corriger) ; calcul en erreur, calcul en retard de plus de trente minutes, plus de la moitié des envois écartés sur au moins vingt envois, quota utilisé à 80 % ou plus (à regarder) ; sinon la mesure fonctionne.

Dans `ana_etat_collecte_v1`, `quota_utilise` est arrondi comme les envois acceptés quand le site est en mode essentiel.

## Portefeuille multisite

`ana_portefeuille_v1` rend une ligne par site accessible à l'appelant (toutes ses organisations, ou une seule si `organisation` est donné) : la synthèse du site sur la période, les visites de la période précédente de même durée, et l'état de sa collecte. Chaque valeur est exactement celle que rendent `ana_synthese_v1` et `ana_etat_collecte_v1` pour ce site : mêmes seuils, mêmes arrondis, mêmes états. Période limitée à 366 jours. Une organisation dont l'appelant n'est pas membre ne rend aucune ligne.

Le service ne rend aucun total entre sites. L'interface additionne les visites et les pages vues des seuls sites dont la valeur est rendue, marque le total comme approché si l'une d'elles est arrondie, et compte à part les sites non mesurés et ceux dont l'effectif est insuffisant. Elle n'additionne jamais de visiteurs : un visiteur n'est relié ni d'un jour à l'autre, ni d'un site à l'autre.

## Consommation et horodatages rendus

- La consommation du mois (`quota_utilise`, `evenements_du_mois`) est arrondie, et bornée au quota, pour toute organisation ayant au moins un site en mode essentiel, quel que soit le site ou l'écran d'où elle est lue. Le décompte qui applique le quota et sert la facturation n'est pas exposé par ce contrat.
- Pour un site en mode essentiel, `dernier_evenement_le`, `script_verifie_le`, `dernier_calcul_le` et `attente_depuis` sont rendus à l'heure près ; `attente_depuis` reste vide tant que l'attente a moins de trente minutes. L'interface écrit alors « dans l'heure » ou « il y a environ N h », jamais une précision à la minute.

## Journées inhabituelles

`ana_anomalies_v1` rend une ligne par journée complète de la période (la journée en cours est exclue). Les visites de la journée, telles que les rend `ana_serie_v1`, sont comparées à la médiane des mêmes jours de semaine sur les huit semaines précédentes. `juge` est faux, avec son `motif_non_juge`, quand la journée n'est pas mesurée (`jour_non_mesure`), quand son effectif est masqué (`effectif_insuffisant`) ou quand moins de quatre journées comparables sont disponibles (`reference_insuffisante`). `sens` vaut `hausse` ou `baisse` quand l'écart dépasse `seuil`, le plus grand de trois termes : trois fois la dispersion habituelle de ces journées, 30 % de la référence, deux pas d'arrondi du site. Sinon `sens` est vide. Le calcul est déterministe ; il signale une journée à regarder et ne dit rien de sa cause.

## Rapport entre envois acceptés et écartés (1.4.0)

`ana_etat_collecte_v1` rend `refus_homogenes`. Les envois écartés d'un site sont comptés au jour civil du site, comme les envois acceptés ; ceux d'avant ce changement l'étaient en UTC et ne sont pas recalculés. `refus_homogenes` vaut faux tant que les sept jours lus touchent le jour du changement. L'interface n'affiche le rapport écartés / acceptés, et n'en tire le constat « plus de la moitié des envois sont écartés », que si le champ vaut vrai. Si le champ est absent, elle ne suppose rien : les deux nombres s'affichent, sans rapport. `ana_portefeuille_v1` rend le même champ pour chaque site, avec le même sens.

## Disponibilité d'un site (1.4.0)

Cinq fonctions. `ana_surveillance_v1` rend l'état en une ligne, `ana_incidents_v1` les incidents d'une période, `ana_disponibilite_jours_v1` une ligne par jour sans trou. `ana_surveillance_demander_v1` et `ana_surveillance_retirer_v1` sont réservées aux propriétaires et administrateurs ; `peut_gerer` dit à l'interface si l'appelant en fait partie.

- Un site n'est vérifié qu'après lecture, dans son DNS, de l'enregistrement TXT rendu par `ana_surveillance_demander_v1`. Tant qu'elle manque, `etat` vaut `preuve_attendue`.
- `etat` vaut `fermee` quand le service n'est pas ouvert pour l'organisation, `en_pause` après plusieurs vérifications refusées ou sans résolution du nom, `hors_offre` quand l'offre ne couvre plus ce site.
- Un incident est ouvert après deux vérifications en échec de suite et fermé après deux réussites de suite. `incident_suivi` est faux quand le site n'est plus vérifié : l'interface écrit alors que l'incident n'est plus observé, pas qu'il est en cours.
- `disponibilite_30j` est calculée sur les vérifications faites et reste nulle si moins de la moitié des vérifications prévues ont eu lieu. `couverture_30j` est toujours donnée avec elle. L'interface n'écrit jamais « 100 % » s'il y a eu un échec ou si la couverture est incomplète.
- `lieu_de_mesure` est nul tant que le lieu n'est pas confirmé ; l'interface n'en invente pas.
- Ces lectures ne contiennent que des compteurs, des dates et des durées : rien du contenu des pages, aucune donnée de visiteur.
