# Back-office (`@shivala/backoffice`)

Console web du personnel de la plateforme et des opérateurs (D-110, `docs/BACKOFFICE.md`). **J6-I1 : le socle.** Propriétaire : Inès.

## Lancer

```sh
npm run dev -w @shivala/backoffice      # http://127.0.0.1:5473/
npm run build -w @shivala/backoffice    # construit, puis vérifie le budget de taille
npm run screenshots -w @shivala/backoffice   # vérification visuelle (application lancée, Chrome)
```

Tant que l'API réelle (J6-Y2) n'existe pas, la page parle à une **doublure de l'API** tirée des exemples du contrat (`BACKOFFICE_EXAMPLES`) : aucun appel réseau, aucune donnée réelle. Comptes, mot de passe et code sont affichés sur la page de connexion. Scénarios : `?doublure=vide` (rien ne se joue, listes vides), `?doublure=panne` (toute route hors session répond `503`). `VITE_BO_API=http` construit la page pour la vraie API `/bo/v1` de la même origine, sans la doublure.

## Ce que fait le socle

- Connexion en deux étapes (mot de passe, puis code à usage unique), messages en français, contrôles avant envoi ; rien de ce qui est saisi n'est gardé.
- Portée : un utilisateur de la plateforme choisit un opérateur ou « tous » ; un utilisateur d'opérateur est fixé sur le sien.
- Menu des quatre modules et de l'administration, filtré par `mayPerform` pour la portée choisie ; un écran ouvert par son adresse sans le droit affiche « Accès refusé ». L'API contrôle de toute façon chaque requête.
- Montants en unités mineures affichés selon la devise (« 5 000 F CFA », « 12,34 € », « 3,00 $ ») ; saisie par `parseDecimalAmount` (un montant XOF avec des centimes est refusé avant envoi) ; jamais de total entre devises.
- Écrans branchés : tableau de bord (A1, cadre) et liste des opérateurs (E1, premier tableau paginé). Les autres annoncent la tâche qui les construit (J6-I2 à J6-I6).
- États de chargement, vide et d'erreur ; accessibilité : lien d'évitement, focus sur le titre après navigation, menu au clavier (Échap), contrastes vérifiés à 4,5:1 (`src/ui/contrast.test.ts`).

## Règles tenues par des essais

- Toute entrée est contrôlée par les schémas stricts du contrat avant envoi ; toute réponse avant affichage (`src/api/client.ts`).
- Aucun secret dans le navigateur hors du cookie de session ; pas de `innerHTML` ; réseau seulement par le transport HTTP ; rien d'une autre origine (`src/ui/hygiene.test.ts`).
- Budget : premier chargement ≤ 200 kB, construction entière ≤ 300 kB (`scripts/size.mjs`).

Captures : `docs/` (1440×900 « bureau », 390×844 « téléphone »).
