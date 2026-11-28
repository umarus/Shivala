# Registre des décisions

Tenu par Awa. Une décision n'est jamais réécrite : si elle change, on ajoute une nouvelle entrée qui remplace l'ancienne et on marque l'ancienne « Remplacée par D-xxx ».

Statuts : **Actée** (s'applique) · **Proposée** (s'applique par défaut, à confirmer à l'échéance indiquée) · **Remplacée**.

| N° | Date | Sujet | Statut |
| --- | --- | --- | --- |
| D-001 | 2026-11-28 | Node.js LTS + TypeScript strict | Actée |
| D-002 | 2026-11-28 | Monorepo npm workspaces | Actée |
| D-003 | 2026-11-28 | Fastify pour HTTP | Actée |
| D-004 | 2026-11-28 | `ws` pour WebSocket | Actée |
| D-005 | 2026-11-28 | PostgreSQL via `pg` | Actée |
| D-006 | 2026-11-28 | Redis via `ioredis` | Actée |
| D-007 | 2026-11-28 | BullMQ pour les crédits à retenter | Actée |
| D-008 | 2026-11-28 | Vitest | Actée |
| D-009 | 2026-11-28 | Marge de 3 % par défaut | Actée |
| D-010 | 2026-11-28 | Montants entiers en XOF | Actée |
| D-011 | 2026-11-28 | Portefeuille Bet360 simulé en attendant sa documentation | Actée |
| D-012 | 2026-11-28 | Modules ES, résolution `NodeNext`, sources exposées par condition d'export | Actée |
| D-013 | 2026-11-28 | Le moteur arbitre les encaissements | Proposée (J1-A1) |
| D-014 | 2026-11-28 | Canal durable pour les événements qui valent de l'argent | Proposée (J1-A1) |
| D-015 | 2026-11-28 | Paramètres de jeu dans `game_config`, pas dans l'environnement | Actée |
| D-016 | 2026-11-28 | Emplacement des contrats partagés | Proposée (J1-A1) |
| D-017 | 2026-11-28 | Courbe du multiplicateur dans `packages/fairness` | Proposée (J1-A2) |

---

## D-001 — Node.js LTS + TypeScript strict

- **Contexte.** Un service temps réel qui manipule de l'argent ; une équipe d'agents qui doit partager des contrats vérifiables par la machine.
- **Choix.** Node.js 22 (LTS, version installée : 22.23.5, figée dans `.nvmrc`). TypeScript 6 avec `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, plus `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`.
- **Raison.** Imposé par SPEC §2. Le mode strict attrape à la compilation les accès hors bornes et les champs optionnels mal gérés, deux sources classiques d'erreurs sur les montants.

## D-002 — Monorepo npm workspaces

- **Contexte.** Neuf composants (SPEC §2) qui partagent des types ; six agents aux dossiers distincts.
- **Choix.** Un seul dépôt, npm workspaces, dix espaces de travail `@shivala/*` calqués sur les dossiers de SPEC §2. Pas d'outil d'orchestration supplémentaire.
- **Raison.** Un contrat modifié et son usage changent dans le même commit ; une installation, une commande de test. npm suffit à cette taille ; un outil de plus serait une chose de plus à apprendre et à casser.

## D-003 — Fastify pour HTTP

- **Contexte.** API internes entre services, portefeuille simulé.
- **Choix.** Fastify 5.
- **Raison.** Imposé par SPEC §2. Validation des entrées par schéma, faible surcoût.

## D-004 — `ws` pour WebSocket

- **Contexte.** Passerelle temps réel, messages JSON.
- **Choix.** Bibliothèque `ws` 8, sans surcouche.
- **Raison.** Imposé par SPEC §2. Le protocole (reconnexion, `state.sync`, `requestId`) est défini par nous dans `packages/protocol` ; une surcouche imposerait le sien.

## D-005 — PostgreSQL via `pg`

- **Contexte.** Écritures d'argent en ajout seul, contraintes d'unicité qui portent l'idempotence.
- **Choix.** PostgreSQL 17 en développement (`docker-compose.yml`), pilote `pg`, SQL explicite. L'outil de migration est choisi par Mariam (tâche J1-M2) et consigné ici.
- **Raison.** Imposé par SPEC §2. Les contraintes d'unicité et les transactions de la base sont le dernier rempart contre un double mouvement.

## D-006 — Redis via `ioredis`

- **Contexte.** Diffusion vers les passerelles, état public de la manche en cours, verrou du moteur actif.
- **Choix.** Redis 7 en développement, client `ioredis`.
- **Raison.** Imposé par SPEC §2.

## D-007 — BullMQ pour les crédits à retenter

- **Contexte.** Un crédit en échec doit être retenté jusqu'au succès (SPEC §6).
- **Choix.** BullMQ, sur le même Redis, réglé pour ne jamais évincer de clés (`noeviction`). La table `wallet_tx` reste la source de vérité ; la file n'est qu'un mécanisme de relance.
- **Raison.** Imposé par SPEC §2. Si Redis perd la file, elle se reconstruit à partir de `wallet_tx` : aucun gain ne dépend de la seule mémoire de Redis.

## D-008 — Vitest

- **Contexte.** « Pas de code sans test » pour l'argent et le tirage (`TEAM.md`).
- **Choix.** Vitest 5, une configuration à la racine, tests à côté du code (`*.test.ts`).
- **Raison.** Imposé par SPEC §2. Exécute le TypeScript sans compilation préalable.

## D-009 — Marge de 3 % par défaut

- **Contexte.** Paramètre central du tirage (SPEC §4).
- **Choix.** `houseEdge = 0,03`, soit un RTP de 97 %. Configurable dans `game_config`.
- **Raison.** Valeur de départ de la spécification. La simulation de 10 millions de manches (J5-S1) doit la retrouver.

## D-010 — Montants entiers en XOF

- **Contexte.** Le franc CFA n'a pas de décimales (SPEC §1).
- **Choix.** Tout montant est un entier de francs : `number` entier sûr en TypeScript (vérifié par `Number.isSafeInteger`), `BIGINT` en base, entier en JSON. Aucun flottant pour de l'argent. Les multiplicateurs sont manipulés en centièmes entiers dès qu'ils servent à calculer un gain (voir `CONVENTIONS.md`).
- **Raison.** Imposé par SPEC §1 et §2. Élimine les erreurs d'arrondi binaire.

## D-011 — Portefeuille Bet360 simulé

- **Contexte.** La documentation du portefeuille interne Bet360 n'est pas disponible.
- **Choix.** Le contrat de SPEC §6 est figé au jalon 1 (`WALLET-API.md`) ; `services/wallet-connector` fournit un portefeuille simulé qui l'implémente, avec injection de pannes. Tout le développement et tous les tests s'appuient dessus (`WALLET_MODE=mock`).
- **Raison.** Ne pas bloquer l'équipe. Risque assumé : le portefeuille réel peut différer ; l'écart sera absorbé dans le seul connecteur. **L'intégration réelle reste à faire et à tester dès réception de la documentation.**

## D-012 — Modules ES, `NodeNext`, sources exposées par condition d'export

- **Contexte.** Les espaces de travail s'importent entre eux ; devoir compiler avant chaque vérification de types ou chaque test ralentit et crée des erreurs fantômes.
- **Choix.** `"type": "module"` partout ; `module` et `moduleResolution` à `NodeNext` (imports relatifs avec l'extension `.js`). Chaque `package.json` expose `./src/index.ts` sous la condition `@shivala/source`, connue de TypeScript (`customConditions`) et de Vitest. La compilation désactive la condition et produit `dist/`.
- **Raison.** `npm run typecheck` et `npm test` fonctionnent sur un dépôt fraîchement cloné, sans étape de compilation. Vérifié le 2026-11-28 avec un import croisé temporaire (`tests` → `protocol`) : types, tests, lint et compilation passent.

## D-013 — Le moteur arbitre les encaissements (proposée)

- **Contexte.** SPEC §3 : le point d'arrêt reste en mémoire du moteur jusqu'à `CRASHED`. SPEC §8 : une demande reçue après l'instant d'arrêt est refusée. SPEC §2 : l'heure d'un encaissement est prise à la réception du message, avec l'horloge monotone. Les horloges monotones de deux processus ne se comparent pas.
- **Choix.** L'heure qui fait foi est prise à la réception **par le moteur**. Le moteur décide (accepté ou refusé, multiplicateur) et publie sa décision ; le service de mises calcule le gain et fait les écritures. Le moteur tient en mémoire le registre des mises actives.
- **Raison.** Seule lecture qui respecte à la fois le secret du point d'arrêt et l'horloge monotone. À confirmer en J1-A1 ; question posée au décideur dans `JOURNAL.md` car la spécification ne nomme pas le processus qui horodate.

## D-014 — Canal durable pour les événements qui valent de l'argent (proposée)

- **Contexte.** Redis Pub/Sub peut perdre des messages. Une décision d'encaissement perdue est un gain perdu.
- **Choix.** Flux Redis (Redis Streams) avec accusé de réception et consommation idempotente pour moteur ↔ mises. Pub/Sub uniquement pour la diffusion vers les joueurs.
- **Raison.** Garantie de livraison sans ajouter de brique hors de la pile de SPEC §2. À confirmer en J1-A1, en particulier la tenue de la cible « encaissement < 50 ms dans 99 % des cas ».

## D-015 — Paramètres de jeu dans `game_config`

- **Contexte.** SPEC §7 : chaque changement de configuration crée une nouvelle ligne, avec son auteur.
- **Choix.** Durées, marge, plafonds sont lus dans `game_config`. L'environnement ne porte que l'infrastructure. Un changement ne s'applique qu'à la manche suivante.
- **Raison.** Traçabilité des changements ; une manche se déroule de bout en bout avec les mêmes règles.

## D-016 — Emplacement des contrats partagés (proposée)

- **Contexte.** `TEAM.md` confie les « types partagés » à Awa et `packages/protocol/` à Yao, sans dossier propre pour les premiers. Le contrat portefeuille revient à Mariam.
- **Choix.** `packages/protocol/src/client/` : messages temps réel (Yao). `packages/protocol/src/shared/` et `src/internal/` : énumérations transverses et événements entre services, rédigés par Awa dans le dossier de Yao, avec son accord explicite. Le contrat portefeuille vit dans `services/wallet-connector` (Mariam) et en est exporté.
- **Raison.** Ne pas créer un onzième espace de travail absent de SPEC §2. Entorse limitée et écrite à la règle « chacun dans ses dossiers » ; à confirmer par le décideur produit (voir `JOURNAL.md`).

## D-017 — Courbe du multiplicateur dans `packages/fairness` (proposée)

- **Contexte.** Le moteur et le client calculent tous deux `m(t) = exp(0.00006 × t)` (SPEC §3) : le moteur pour les gains, le client pour l'animation. Deux écritures séparées finiraient par diverger. SPEC §2 ne dit pas où vit cette fonction ; `packages/protocol` ne porte aucune logique.
- **Choix.** Les fonctions pures de la courbe (multiplicateur à un instant, instant pour un multiplicateur) sont écrites par Koffi dans `packages/fairness` (tâche J1-K3), que le moteur et le client importent déjà.
- **Raison.** Une seule écriture, testée une fois, sans onzième espace de travail. Ne change rien à l'autorité du serveur : seule la valeur calculée par le moteur compte pour les gains. À confirmer à la clôture de J1.
