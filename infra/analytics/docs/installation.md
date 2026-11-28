# Installer OIA Analytics sur un site

Ce guide dit quoi ajouter dans le code d'un projet pour qu'il soit mesuré. Il vaut pour tout site, interne ou client.

**État au 28 novembre 2026 : le collecteur n'est pas encore déployé.** Rien de ce qui suit ne doit être posé sur un site réel tant que les conditions de collecte ne sont pas validées (voir le rapport de nuit). Dans les exemples, `COLLECTE` désigne le domaine du collecteur, à fixer au déploiement, et `CLE_DU_SITE` la clé publique du site.

## 1. Avant de toucher au code

Un site se déclare par configuration, sans modifier le moteur :

1. Le site existe dans Visibility (`vis.site`), rattaché à son client.
2. Une ligne est créée dans `analytics.sites` : clé publique, **domaines autorisés** (les seuls d'où le collecteur accepte des événements), fuseau horaire, mode.
3. Deux modes, à choisir par site :

| | `essentiel` (par défaut) | `avance` |
| --- | --- | --- |
| Mesure | Pages vues, visites, pages, référent, pays, appareil | La même, plus campagnes (`utm_*`), propriétés d'événements |
| Chiffres affichés | Arrondis à la dizaine | Exacts, hors résultats filtrés |
| Consentement | Exemption visée, à faire valider par un juriste | Envoi seulement après accord du visiteur, sauf configuration contraire |

La clé publique n'est pas un secret : elle figure dans le code du site. Elle ne sert à rien depuis un autre domaine.

## 2. Le code à ajouter

### Site HTML, WordPress, ou tout gabarit de page

Dans le `<head>` de **toutes** les pages :

```html
<script defer src="https://COLLECTE/oia.js" data-site="CLE_DU_SITE"></script>
```

C'est tout pour le mode `essentiel`. Le script pèse 1,3 Ko compressé, se charge sans bloquer la page, ne pose aucun cookie et n'écrit rien dans le navigateur.

### Next.js (App Router)

Dans `app/layout.tsx` :

```tsx
import Script from "next/script";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        {children}
        <Script src="https://COLLECTE/oia.js" data-site={process.env.NEXT_PUBLIC_OIA_SITE} strategy="afterInteractive" />
      </body>
    </html>
  );
}
```

Et dans les variables d'environnement du projet (Vercel, ou `.env.local` en développement) :

```bash
NEXT_PUBLIC_OIA_SITE=CLE_DU_SITE
```

Rien d'autre : les changements de page sans rechargement sont suivis automatiquement. Ne pas ajouter d'appel dans un `useEffect` de navigation, il compterait chaque page deux fois.

### Next.js (Pages Router)

Même balise `<Script>`, dans `pages/_app.tsx`.

### Application React, Vue ou Svelte (Vite), sans rendu serveur

Dans `index.html`, dans le `<head>` :

```html
<script defer src="https://COLLECTE/oia.js" data-site="CLE_DU_SITE"></script>
```

Le routeur (React Router, TanStack Router, Vue Router, SvelteKit) est suivi automatiquement s'il utilise l'historique du navigateur. **Les routeurs à fragment (`/#/page`) ne sont pas suivis** : seul le chemin compte.

### Astro, Nuxt, Remix, SvelteKit

La même balise, dans le gabarit commun à toutes les pages (`Layout.astro`, `app.vue`, `root.tsx`, `app.html`).

## 3. Mode avancé

Ajouter l'attribut `data-mode`, et déclarer la fonction d'appel avant le script pour pouvoir l'utiliser tout de suite :

```html
<script>window.oia = window.oia || function () { (window.oia.q = window.oia.q || []).push(arguments); };</script>
<script defer src="https://COLLECTE/oia.js" data-site="CLE_DU_SITE" data-mode="avance"></script>
```

L'attribut doit correspondre au mode déclaré pour le site. S'il dit `avance` alors que le site est en `essentiel`, le collecteur refuse les événements et le signale dans les rejets.

### Consentement

En mode avancé, **rien n'est envoyé tant que le visiteur n'a pas accepté**. Le site transmet la décision de son bandeau de consentement :

```js
// Le visiteur accepte la mesure d'audience
window.oia("consentement", true);

// Le visiteur refuse, ou retire son accord
window.oia("consentement", false);
```

- À l'acceptation, la page en cours est comptée ; les pages vues avant ne sont pas rattrapées.
- Au retrait, plus rien n'est envoyé, envois en attente compris.
- Le script ne mémorise pas le consentement : c'est le bandeau du site qui le porte, et qui doit rappeler `oia("consentement", true)` à chaque chargement de page tant que l'accord tient.

Si le site n'a pas besoin de consentement (décision du client, sous sa responsabilité), ajouter `data-consentement="non"` à la balise, et déclarer le site avec `consentement_requis = false`.

### Événements personnalisés

```js
window.oia("evenement", "inscription");
window.oia("evenement", "achat", { plan: "pro", quantite: 2 });
```

- Nom : 64 caractères au plus, lettres, chiffres, espaces, `_ : . -`.
- Propriétés (mode avancé seulement) : 20 au plus, valeurs texte, nombre ou booléen.
- **Aucune donnée personnelle** : un nom de propriété comme `email`, `nom`, `telephone`, `token` ou `user_id` fait refuser l'événement entier ; une valeur qui ressemble à une adresse électronique ou à un identifiant est remplacée.

En mode `essentiel`, seul le nom de l'événement est accepté.

### Durée de la dernière page (option)

Par défaut, le temps passé sur la dernière page d'une visite n'est pas mesuré. Pour le mesurer, activer l'option sur le site (`signal_depart`) et ajouter l'attribut :

```html
<script defer src="https://COLLECTE/oia.js" data-site="CLE_DU_SITE" data-depart="oui"></script>
```

Le script envoie alors un signal quand la page est quittée. Cela double à peu près le nombre de requêtes, donc le coût de collecte. Disponible dans les deux modes.

## 4. Droit d'opposition du visiteur

Tout site mesuré doit offrir au visiteur un moyen de s'opposer, par exemple un lien dans la politique de confidentialité :

```html
<button onclick="window.oia('refuser')">Ne plus être compté sur ce site</button>
<button onclick="window.oia('accepter')">Être de nouveau compté</button>
```

L'opposition est mémorisée dans le navigateur du visiteur (c'est la seule chose que le script y écrit, et seulement sur ce geste) et persiste d'une visite à l'autre.

## 5. Ce que le script ne compte pas

- les pages ouvertes en local (`localhost`, `127.0.0.1`, fichiers) ;
- les navigateurs automatisés et les robots ;
- les pages d'un domaine non déclaré pour le site ;
- les visiteurs qui se sont opposés.

Pour tester sur un site de préproduction, déclarer son domaine dans les domaines autorisés du site, ou créer un site distinct pour ne pas mélanger les chiffres.

## 6. Ce que le script retire de lui-même

Avant tout envoi, et de nouveau côté collecteur :

- les paramètres d'adresse (`?…`) et le fragment (`#…`), sauf les paramètres de campagne en mode avancé ;
- les parties de chemin qui ressemblent à une adresse électronique, un jeton, un identifiant technique, un numéro de téléphone ou une longue suite de chiffres, remplacées par `:x`.

Exemple : `/compte/jean.dupont@exemple.fr/commande/20261100042?email=…` est enregistré `/compte/:x/commande/:x`.

**Conséquence pour les projets** : si des pages distinctes ne diffèrent que par un identifiant numérique long (plus de 6 chiffres) ou un identifiant technique, elles seront comptées ensemble. C'est voulu.

## 7. Politique de sécurité du contenu (CSP)

Si le site déclare une CSP, y ajouter le domaine du collecteur :

```
script-src  https://COLLECTE;
connect-src https://COLLECTE;
```

## 8. Vérifier que tout remonte

1. Ouvrir le site dans un navigateur ordinaire (pas en local, pas en navigation automatisée).
2. Dans les outils de développement, onglet Réseau : une requête `POST https://COLLECTE/e` doit partir à chaque page, avec une réponse `204`.
3. Une réponse `200` sans contenu signifie que l'événement a été refusé (domaine non déclaré, mode incompatible, consentement absent) : le motif est compté dans les rejets du site.
4. Côté OIA, le site passe de « en attente » à « vérifié » à la réception du premier événement. Les chiffres apparaissent au plus cinq minutes après.

Si un site vérifié cesse d'émettre pendant 24 heures, une alerte « site muet » s'ouvre d'elle-même.

## 9. Texte d'information à prévoir

Chaque site mesuré doit informer ses visiteurs. Éléments à faire figurer dans sa politique de confidentialité, à faire relire par un juriste :

- la mesure d'audience est faite par OIA Analytics, sans cookie ;
- l'adresse IP sert à un calcul instantané et n'est pas conservée ; aucun suivi d'un jour à l'autre ni d'un site à l'autre ;
- seules des statistiques agrégées sont produites ;
- le moyen de s'opposer (section 4).
