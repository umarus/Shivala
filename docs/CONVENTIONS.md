# Conventions

Auteur : Awa. S'appliquent à tout le dépôt. Une convention gênante se discute avec Awa ; elle ne se contourne pas.

## 1. Langues

- **Code, identifiants, commentaires de code, messages de commit, messages de journalisation : anglais.**
- **Documentation (`docs/`, `README.md`, `CHANGELOG.md`) : français.**
- Les noms de la spécification sont repris tels quels en anglais : `roundId`, `seedHash`, `crashPoint`, `autoCashout`, `requestId`, `txId`, `BETTING`, `RUNNING`, `CRASHED`, `SETTLED`. Dans les messages client ↔ serveur, un champ nommé par SPEC §5 garde ce nom, même sans unité (D-045) ; partout ailleurs, la règle des unités du §3 s'applique.

## 2. Chacun dans ses dossiers

| Agent | Peut modifier |
| --- | --- |
| Awa | `docs/` (sauf les documents des autres), fichiers de configuration à la racine, `README.md`, `CHANGELOG.md`, `packages/protocol/src/shared/` et `packages/protocol/src/internal/` (D-016) |
| Koffi | `services/engine/`, `packages/fairness/`, `docs/FAIRNESS.md`, `docs/RUNBOOK.md` (avec Mariam) |
| Mariam | `services/bets/`, `services/wallet-connector/`, `db/`, `docs/WALLET-API.md`, `docs/RUNBOOK.md` (avec Koffi) |
| Yao | `services/gateway/`, `packages/protocol/` (sauf `src/shared/` et `src/internal/`), `docs/PROTOCOL.md` |
| Inès | `apps/game-client/` |
| Seydou | `tests/`, `tools/simulation/`, `docs/TEST-REPORT.md` |
| Tous | `docs/JOURNAL.md` (ajout d'entrées uniquement) |

- Besoin d'un changement ailleurs : l'écrire dans `docs/JOURNAL.md` à l'attention du propriétaire et d'Awa. Ne pas le faire soi-même.
- Ajouter une dépendance npm : dans son propre espace de travail, avec `npm install -w @shivala/<nom> <paquet>`, et le signaler dans le journal. Les dépendances de développement communes (TypeScript, Vitest, ESLint) sont à la racine et relèvent d'Awa.
- `docs/SPEC.md` et `docs/TEAM.md` ne sont modifiés par aucun agent.
- Seydou ne corrige pas le code des autres : il décrit l'écart dans `docs/TEST-REPORT.md`.

## 3. TypeScript

- Mode strict de `tsconfig.base.json`, sans assouplissement local. Pas de `any` ; pas de `@ts-ignore` ; un `@ts-expect-error` porte toujours un commentaire qui l'explique.
- Modules ES. Imports relatifs **avec l'extension `.js`** (`import { x } from './round.js'`). `import type` pour les types.
- Imports entre espaces de travail par le nom du paquet (`@shivala/protocol`), jamais par chemin relatif. Dépendances autorisées : `ARCHITECTURE.md` §5.8.
- Exports nommés uniquement. L'API publique d'un espace de travail est ce qu'exporte `src/index.ts`.
- Toute donnée qui entre dans un processus (message WebSocket, corps HTTP, événement Redis, ligne de base, variable d'environnement) est validée contre un schéma avant usage. Pas de `as` sur une donnée externe. Schémas écrits avec Valibot (D-018) ; le type est déduit du schéma (`v.InferOutput`), jamais écrit à côté ; la validation passe par `validate` de `@shivala/protocol`.
- Contrats entre nos services, messages client ↔ serveur, et tout ce que nous **émettons** vers l'extérieur : objets stricts (un champ inconnu est refusé) et pas de champ optionnel (une valeur absente vaut `null`).
- **Réponses d'un système extérieur** (portefeuille Bet360) : les champs connus sont validés de la même façon, mais un champ inconnu est **ignoré**, son nom journalisé et compté ; il ne fait pas échouer la validation (D-049). Une réponse à laquelle il manque un champ attendu reste une issue inconnue, jamais un succès.
- Unions discriminées pour les messages et les états ; `switch` exhaustif terminé par une vérification `never`.
- Pas de `console.*` (règle ESLint) : passer par le journal du service.

### Nommage

| Élément | Forme | Exemple |
| --- | --- | --- |
| Fichiers | `kebab-case.ts` | `seed-chain.ts`, `seed-chain.test.ts` |
| Types, classes | `PascalCase` | `RoundState`, `BetStatus` |
| Fonctions, variables | `camelCase` | `computeCrashPoint` |
| Constantes de module | `SCREAMING_SNAKE_CASE` | `GROWTH_RATE_PER_MS` |
| Types de messages | `domaine.action` | `round.started`, `bet.cashout` |
| Tables et colonnes SQL | `snake_case` | `wallet_tx.tx_id` |
| Champs JSON | `camelCase` | `autoCashout` |
| Unités dans les noms | suffixe explicite | `closesAtMs`, `bettingDurationMs`, `crashPointCents`, `houseEdgeBps`, `amountXof` quand l'unité n'est pas évidente. Exception : les champs nommés par SPEC §5 dans les messages client (D-045) |

## 4. Argent

- **Un montant est un entier de francs CFA.** Jamais de flottant, jamais de chaîne formatée dans le code métier.
- Toute entrée de montant est vérifiée : `Number.isSafeInteger(amount) && amount > 0`. Colonnes SQL en `BIGINT`.
- **Les multiplicateurs servant à un calcul de gain sont manipulés en centièmes entiers** (2,37x → 237). Le gain se calcule en entiers, arrondi à l'inférieur au franc et plafonné au gain maximal par mise (`GAME-RULES.md`, R-3 et Q-11) : `min(floor(amount * multiplierCents / 100), maxPayoutPerBet)`. Le calcul du gain existe en **un seul endroit** du code.
- **Toute opération d'argent porte un identifiant unique** (`requestId`, `txId`) et est rejouable sans second effet. Un `txId` est dérivé de la mise et du type de mouvement, jamais tiré au hasard au moment de la relance : il se construit uniquement avec `deriveTxId` de `@shivala/protocol` (D-034).
- **Aucune ligne d'argent n'est modifiée ni supprimée** : on ajoute.
- Ordre des opérations : débit réussi avant mise acceptée ; écriture en base avant réponse au joueur.

## 5. Temps

- **La course se mesure avec l'horloge monotone** : `performance.now()` ou `process.hrtime.bigint()`. **Jamais `Date.now()`** pour une durée, un multiplicateur ou une comparaison avec l'instant d'arrêt. Une règle ESLint interdit `Date.now()` dans `services/engine/src/`.
- L'heure murale ne sert qu'à l'affichage et aux horodatages d'archive (`startedAt`, `created_at`). Elle est lue à travers un unique module d'horloge par service, seul endroit où la règle ESLint peut être levée, avec un commentaire.
- **L'heure d'un encaissement est prise par le moteur à la réception de la commande, avant tout `await`** (D-013).
- Le temps est injecté (une interface `Clock` passée en paramètre), jamais lu en dur dans la logique : les tests utilisent une horloge simulée, pas de `setTimeout` réel ni d'attente.
- Durées en millisecondes, suffixe `Ms`.

## 6. Moteur : boucle d'événements

- Aucun calcul lourd, aucun appel synchrone bloquant, aucun appel au portefeuille ou à PostgreSQL dans `services/engine`.
- Le point d'arrêt ne figure dans aucun journal, aucune clé Redis, aucun message, aucune erreur avant `CRASHED`. Les objets qui le portent ne sont pas sérialisables par défaut.

## 7. Erreurs

- Une erreur attendue (solde insuffisant, mises fermées, plafond atteint) est une **valeur de retour typée**, avec un code stable en anglais (`INSUFFICIENT_FUNDS`, `BETTING_CLOSED`). Les codes sont définis dans `packages/protocol`. Le joueur reçoit le code, jamais un message interne ni une trace.
- Une erreur inattendue est une exception : journalisée avec son contexte (`roundId`, `betId`, `playerId`), jamais avalée. Pas de `catch` vide.
- Toute promesse est attendue ou explicitement gérée (règle ESLint `no-floating-promises`).
- Tout appel réseau a un délai d'attente. Un délai dépassé sur un appel d'argent n'est **ni un succès ni un échec** : on rejoue avec le même identifiant jusqu'à connaître l'issue.
- En cas de doute sur l'état d'un mouvement d'argent, le service s'arrête de traiter la mise concernée et alerte ; il ne devine pas.
- Aucun secret, aucun jeton, aucune graine dans les journaux.

## 8. Tests

- Vitest. Fichier de test à côté du code : `foo.ts` → `foo.test.ts`. Tests transverses dans `tests/`.
- **Pas de code sans test pour l'argent et le tirage.** Une relecture refuse un tel code sans ses tests.
- Un test porte le nom de la règle qu'il prouve, avec la section de la spécification quand elle existe : `it('refuses a cashout received after the crash instant (SPEC §8)')`.
- Tests déterministes : horloge simulée, aléa à graine fixe, aucun accès réseau dans les tests unitaires. Les tests qui demandent PostgreSQL ou Redis sont des tests d'intégration, marqués comme tels, et ne tournent jamais dans `npm test` : ils ont leur propre commande, `npm run test:integration`, fournie par la tâche J2-A1 (`PLAN.md` §1.5).
- Tout chemin d'argent a un test de rejeu : la même demande deux fois, un seul mouvement.
- Les vecteurs de test du tirage sont des fichiers JSON figés, partagés avec la seconde implémentation de Seydou.
- Avant de rendre une tâche : `npm run typecheck && npm test && npm run lint && npm run build` passent depuis la racine. On ne déclare « vérifié » que ce qu'on a exécuté.

## 9. Git et commits

- Branche `main`. Un commit par tâche du plan, ou plusieurs petits commits cohérents.
- Format : `<type>(<périmètre>): <résumé à l'impératif, en anglais>` suivi, si utile, d'un corps qui explique le pourquoi et cite l'identifiant de tâche.
  - Types : `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `perf`.
  - Périmètre : nom de l'espace de travail (`engine`, `bets`, `wallet-connector`, `gateway`, `fairness`, `protocol`, `db`, `game-client`, `tests`, `simulation`) ou `repo`, `docs`.
  - Exemple : `feat(fairness): compute crash point from seed and public salt (J1-K1)`.
- Jamais dans un commit : `node_modules/`, `dist/`, `.env`, une graine, une clé, un jeton, un mot de passe réel.
- Un changement de contrat (`packages/protocol`, API portefeuille, schéma de base) : commit séparé, relu par Awa, entrée dans `CHANGELOG.md`.

## 10. Documentation et journal

- Chaque agent **commence** par lire `docs/JOURNAL.md` et **termine** en y ajoutant une entrée (modèle en tête du journal).
- Une décision technique structurante va dans `docs/DECISIONS.md` (par Awa). Une question de produit va dans le journal, section « Questions ouvertes pour le décideur produit » ; elle n'est jamais tranchée par un agent.
- Le `README.md` de chaque espace de travail est tenu à jour par son propriétaire.

## 11. Sécurité

- Aucun secret dans le dépôt ; `.env.example` ne contient que des valeurs fictives.
- Le client ne reçoit jamais le point d'arrêt avant `round.crashed` ; rien dans une animation, un délai ou un message ne permet de le déduire.
- Appels portefeuille signés, sur le réseau interne.
- Aucune reprise de nom, de personnage ou de visuel d'un jeu existant.
