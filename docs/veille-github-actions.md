# Mise en veille OIA — 26 décembre 2026

OIA n'est plus utilisé. Les quatre workflows `analytics`, `ci`, `discovery` et `visibility-moteur` sont disponibles uniquement sur demande manuelle. Aucune exécution planifiée ni sur push/PR. Les jobs, données et secrets sont conservés. Les demandes de visibilité ne sont donc plus traitées automatiquement et les découvertes ne sont plus rafraîchies.

OIAAnalytics (oolytics.com) est un dépôt distinct et n'est pas touché. Aucun changement Supabase ni Vercel.

Réactivation : revert de ce commit après validation du besoin et de son coût. Ne pas déclencher manuellement Discovery/Visibility sans vérifier les plafonds des services externes.
