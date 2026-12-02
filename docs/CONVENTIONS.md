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
- Ajouter une dépendance npm : dans son propre espace de travail, avec `npm install -w @shivala/<nom> <paquet>`, et le signaler dans le journal. Les lignes que cette commande ajoute à `package-lock.json` font partie du changement ; aucune autre ligne de ce fichier n'est touchée.
- **Aucun fichier de production d'un service n'importe un autre service** (exception : le contrat et le client du connecteur portefeuille). Un fichier `*.integration.test.ts` ou sous `testing/` peut importer un autre service pour l'essayer avec lui, en `devDependencies` (D-088 ; graphe : `ARCHITECTURE.md` §5.8).
- **Doublures, simulateurs et bancs d'essai** sortent de l'entrée principale de leur paquet, sous une entrée nommée (`@shivala/wallet-connector/simulated`, `@shivala/engine/testing`) : un processus de production ne doit pas pouvoir en construire un par simple import. Les dépendances de développement communes (TypeScript, Vitest, ESLint) sont à la racine et relèvent d'Awa.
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
- **Une seule voie d'écriture vers Redis** : le script atomique qui vérifie l'époque avant d'écrire (D-059). Aucune écriture du moteur n'emprunte un autre chemin, et aucune clé n'a de durée de vie.
- **Une écriture qui échoue arrête le moteur** ; il ne réessaie pas et ne continue jamais avec un état que le flux ne reflète pas. Pour une même transition, l'événement durable, l'état public et la diffusion partent dans un seul lot.
- **Une entrée d'un flux durable porte un seul champ, `payload`** (`STREAM_PAYLOAD_FIELD`, D-078) ; les noms de flux, de groupes et de champs viennent de `@shivala/protocol`, jamais d'une constante locale.
- Durée d'un battement : 99e centile ≤ 5 ms avec 10 000 mises actives ; aucune demande d'encaissement retardée de plus de 50 ms (D-086). Un essai de performance affirme des centiles.
- Le point d'arrêt ne figure dans aucun journal, aucune clé Redis, aucun message, aucune erreur avant `CRASHED`. Les objets qui le portent ne sont pas sérialisables par défaut.

## 7. Erreurs

- Une erreur attendue (solde insuffisant, mises fermées, plafond atteint) est une **valeur de retour typée**, avec un code stable en anglais (`INSUFFICIENT_FUNDS`, `BETTING_CLOSED`). Les codes sont définis dans `packages/protocol`. Le joueur reçoit le code, jamais un message interne ni une trace.
- Une erreur inattendue est une exception : journalisée avec son contexte (`roundId`, `betId`, `playerId`), jamais avalée. Pas de `catch` vide.
- Toute promesse est attendue ou explicitement gérée (règle ESLint `no-floating-promises`).
- Tout appel réseau a un délai d'attente. Un délai dépassé sur un appel d'argent n'est **ni un succès ni un échec** : on rejoue avec le même identifiant jusqu'à connaître l'issue.
- En cas de doute sur l'état d'un mouvement d'argent, le service s'arrête de traiter la mise concernée et alerte ; il ne devine pas.
- Aucun secret, aucun jeton, aucune graine dans les journaux.
- **Crochets d'essai dans le code de production** (point d'arrêt simulé, horloge avancée) : tolérés quand aucun autre moyen ne permet de prouver une règle d'argent, à trois conditions — nommés comme tels, absents de toute route et de toute configuration, et **refusés hors développement** (`NODE_ENV` autre que `development` ou `test` : l'appel ou le démarrage échoue). D-084.
- Une alerte porte un code de `OPERATIONAL_ALERTS`. Un code qui manque se demande à Awa ; en attendant, il est levé sous un nom local déclaré dans une liste du service, jamais sous une chaîne libre (D-080).

## 8. Tests

- Vitest. Fichier de test à côté du code : `foo.ts` → `foo.test.ts`. Tests transverses dans `tests/`.
- **Pas de code sans test pour l'argent et le tirage.** Une relecture refuse un tel code sans ses tests.
- Un test porte le nom de la règle qu'il prouve, avec la section de la spécification quand elle existe : `it('refuses a cashout received after the crash instant (SPEC §8)')`.
- Tests déterministes : horloge simulée, aléa à graine fixe, aucun accès réseau dans les tests unitaires. Les tests qui demandent PostgreSQL ou Redis sont des tests d'intégration et ne tournent jamais dans `npm test` : ils ont leur propre commande, `npm run test:integration` (règles ci-dessous).
- **Tests d'intégration (J2-A1).**
  - **Nom.** Un fichier d'intégration s'appelle `<sujet>.integration.test.ts` et vit à côté du code qu'il essaie, dans `src/` de son espace de travail (ou dans `tests/src/` pour les essais transverses). Ce suffixe, et lui seul, le fait entrer dans `npm run test:integration` et le sort de `npm test`.
  - **Infrastructure.** La commande lit `DATABASE_URL` et `REDIS_URL` dans l'environnement, puis, s'ils manquent, dans le fichier `.env` de la racine. Usage normal : `npm run dev:infra` (Docker Compose, PostgreSQL 17 et Redis 7). Sans Docker : `npm run dev:infra:local` démarre un PostgreSQL et un Redis locaux **jetables** (script `scripts/dev-infra-local.sh`, mêmes identifiants que `docker-compose.yml`, écoute sur 127.0.0.1 seulement) et `npm run dev:infra:local:down` les arrête et **efface leurs données**. Si PostgreSQL ou Redis ne répond pas, la commande s'arrête avant le premier test, avec un message qui dit lequel, où, et comment le démarrer.
  - **Isolation.** Chaque fichier reçoit, avant ses tests, **sa propre base** (`shivala_it_<fichier>_<aléa>`), créée vide puis **migrée** avec toutes les migrations de `db/migrations/`, et **sa propre base logique Redis** (1 à 15, vidée avant et après le fichier ; la base 0 n'est jamais touchée). Pendant le fichier, `DATABASE_URL` et `REDIS_URL` désignent ces deux-là : un test les lit comme le ferait un service, sans rien importer. La base est supprimée à la fin du fichier ; les bases laissées par une exécution interrompue le sont au lancement suivant. Les tests d'un même fichier partagent leur base : à eux de ne pas se gêner.
  - **Cas particuliers.** Un test qui a besoin d'une base **vide**, non migrée, la crée avec `createTestDatabase(requireAdminDatabaseUrl())` (`scripts/integration/infrastructure.ts` ; exemple : `scripts/integration/migrations.integration.test.ts`). Un test ne se connecte jamais à la base de développement ni à la base logique 0 de Redis.
  - **Ce qui est commun à tout le serveur (EC-55, D-088).** L'isolation ci-dessus s'arrête à la base et à la base logique. Elle ne couvre ni la diffusion Pub/Sub de Redis (un canal est commun à toutes les bases logiques), ni `MONITOR`, `CLIENT LIST` et `CLIENT KILL` (toutes les connexions du serveur), ni, côté PostgreSQL, les rôles, un gel de toutes les bases (`VACUUM FREEZE`), `ALTER SYSTEM` ou la fin forcée d'une session. D'où quatre règles :
    1. **Un fichier qui agit sur le serveur entier, ou l'observe en entier, s'appelle `<sujet>.exclusive.integration.test.ts`.** Il ne tourne pas dans la passe parallèle : `npm run test:integration` l'exécute dans une **seconde passe, un fichier à la fois** (`vitest.integration.exclusive.config.ts`), avec la même isolation. Exemples : écouter `MONITOR` ou `PSUBSCRIBE *`, couper une connexion, compter les messages du canal de diffusion réel, geler toutes les bases. **Les deux passes tournent toujours** (`scripts/test-integration.sh`, D-094) : un échec de la première ne masque plus le résultat de la seconde, et la commande échoue si l'une des deux échoue.
    2. **Dans la passe parallèle, on ne touche que ce qu'on a créé.** Tout moteur ou service lancé par un essai porte un nom de connexion propre à l'essai ; une connexion ne se coupe que par son identifiant, jamais par un nom partagé ; un essai qui compte des messages diffusés publie sur un canal propre à l'essai.
    3. **Un objet commun au serveur créé par un essai** (compte de connexion, rôle) porte un nom aléatoire et est supprimé par l'essai. Les rôles de groupe créés par les migrations sont les seuls noms fixes ; leur création est idempotente.
    4. **Un essai n'affirme pas une durée réelle serrée.** Il affirme un ordre, un état ou un compte, ou il tourne sur horloge manuelle. Une borne de temps réelle doit tenir sur une machine à 2 processeurs chargée par sept autres fichiers ; une mesure de performance va dans un fichier `*.perf.test.ts` et affirme des centiles, pas un maximum.
  - **Stabilité.** Une suite d'argent qui échoue au hasard finit par ne plus être lue. Un essai qui échoue une fois sans cause trouvée est signalé au journal avec son nom et la machine ; il n'est ni relancé en silence ni désactivé. Avant de rendre une tâche qui ajoute des essais d'intégration : la commande entière, **trois fois de suite**.
  - **Écart attendu (`it.fails`).** Un essai marqué `it.fails` porte le numéro de l'écart qu'il fixe. Quand la correction arrive, il réussit et compte donc en échec : c'est le signal voulu. **Seul son auteur le retourne** en `it`, en confirmant la correction dans `TEST-REPORT.md` ; qui corrige le code le signale au journal et ne touche pas à l'essai.
  - **Honnêteté.** Les fichiers s'exécutent en parallèle (huit au plus). Un test d'intégration non exécuté n'est jamais déclaré « vérifié » : qui n'a ni Docker ni PostgreSQL local l'écrit dans le journal. La version de PostgreSQL et de Redis utilisée s'affiche en tête de l'exécution ; on la recopie dans le journal quand elle n'est pas celle de `docker-compose.yml`.
- Tout chemin d'argent a un test de rejeu : la même demande deux fois, un seul mouvement.
- Les vecteurs de test du tirage sont des fichiers JSON figés, partagés avec la seconde implémentation de Seydou.
- Avant de rendre une tâche : `npm run typecheck && npm test && npm run lint && npm run build` passent depuis la racine, et `npm run test:integration` si la tâche a des tests d'intégration. On ne déclare « vérifié » que ce qu'on a exécuté.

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
