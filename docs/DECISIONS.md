# Registre des décisions

Tenu par Awa. Une décision n'est jamais réécrite : si elle change, on ajoute une nouvelle entrée qui remplace l'ancienne et on marque l'ancienne « Remplacée par D-xxx ».

Statuts : **Actée** (s'applique) · **Proposée** (s'applique par défaut, à confirmer à l'échéance indiquée) · **Remplacée**.

Origine d'une décision : **produit** (tranchée par le décideur produit, Oumarou Sabaly ; un agent ne la modifie pas) ou **technique** (prise par Awa ; se discute avec elle). Une décision produit reprend l'énoncé de la question d'origine : `R-x` dans `GAME-RULES.md`, `Q-x` dans `JOURNAL.md`.

| N° | Date | Sujet | Statut |
| --- | --- | --- | --- |
| D-001 | 2026-11-28 | Node.js LTS + TypeScript strict | Actée |
| D-002 | 2026-11-28 | Monorepo npm workspaces | Actée |
| D-003 | 2026-11-28 | Fastify pour HTTP | Actée |
| D-004 | 2026-11-28 | `ws` pour WebSocket | Actée |
| D-005 | 2026-11-28 | PostgreSQL via `pg` ; migrations par `postgres-migrations` 5.3.0 (complément J1-M2) | Actée |
| D-006 | 2026-11-28 | Redis via `ioredis` | Actée |
| D-007 | 2026-11-28 | BullMQ pour les crédits à retenter | Actée |
| D-008 | 2026-11-28 | Vitest | Actée |
| D-009 | 2026-11-28 | Marge de 3 % par défaut (unité précisée par D-040) | Actée |
| D-010 | 2026-11-28 | Montants entiers en XOF | Actée |
| D-011 | 2026-11-28 | Portefeuille Bet360 simulé en attendant sa documentation | Actée |
| D-012 | 2026-11-28 | Modules ES, résolution `NodeNext`, sources exposées par condition d'export | Actée |
| D-013 | 2026-11-28 | Le moteur arbitre les encaissements (Q-1) | Actée — produit |
| D-014 | 2026-11-28 | Canal durable pour les événements qui valent de l'argent | Actée — technique |
| D-015 | 2026-11-28 | Paramètres de jeu dans `game_config`, pas dans l'environnement | Actée |
| D-016 | 2026-11-28 | Emplacement des contrats partagés (Q-2) | Actée — produit |
| D-017 | 2026-11-28 | Courbe du multiplicateur dans `packages/fairness` | Actée — technique |
| D-018 | 2026-11-28 | Bibliothèque de schémas : Valibot | Actée — technique |
| D-019 | 2026-11-28 | R-1 — Au multiplicateur maximal, les mises actives sont encaissées d'office | Actée — produit |
| D-020 | 2026-11-28 | R-2 — Cible automatique égale au point d'arrêt : gagnée | Actée — produit |
| D-021 | 2026-11-28 | R-3 — Arrondis : multiplicateur au centième inférieur, gain au franc inférieur | Actée — produit |
| D-022 | 2026-11-28 | R-4 — Manche à 1,00x : toutes les mises perdues ; cible automatique minimale 1,01x | Actée — produit |
| D-023 | 2026-11-28 | R-5 — Formule du tirage conservée ; 3,96 % des manches à 1,00x | Actée — produit |
| D-024 | 2026-11-28 | R-6 — Une seconde connexion du même compte remplace la première | Actée — produit |
| D-025 | 2026-11-28 | R-7 — `SETTLED` dès que les crédits sont enregistrés | Actée — produit |
| D-026 | 2026-11-28 | R-11 — La cible de 50 ms se mesure jusqu'à la décision du moteur | Actée — produit |
| D-027 | 2026-11-28 | Q-4 — Lignes d'argent : identité et montants immuables, statut et essais tracés | Actée — produit |
| D-028 | 2026-11-28 | Q-6 — Détection des encaissements suspects : Mariam, signalement seul | Actée — produit (seuils et suite : ouverts) |
| D-029 | 2026-11-28 | Q-8 — Messages hors SPEC §5 proposés par Yao, validés par Awa | Actée — produit |
| D-030 | 2026-11-28 | Q-9 — Configuration et position dans la chaîne transmises au moteur sans SQL | Actée — produit |
| D-031 | 2026-11-28 | Q-10 — Exposition d'une mise : le plus petit de trois montants | Actée — produit |
| D-032 | 2026-11-28 | Q-11 — Encaissement d'office au gain maximal : exactement le plafond | Actée — produit |
| D-033 | 2026-11-28 | Q-12 — Back-office hors périmètre de cette version | **Remplacée par D-099** (décision produit du 2026-12-04 : le back-office entre dans le périmètre) |
| D-034 | 2026-11-28 | Dérivation déterministe des `txId` | Actée — technique |
| D-035 | 2026-11-28 | Fermeture des mises : le moteur a le dernier mot | Actée — technique |
| D-036 | 2026-11-28 | Demande d'encaissement passerelle → moteur par flux Redis | Actée — technique |
| D-037 | 2026-11-28 | Manche invalidée : pas de cinquième état | Actée — technique |
| D-038 | 2026-11-28 | Paramètres chiffrés : toujours non décidés, valeurs de test | Actée — produit |
| D-039 | 2026-11-28 | Marge et multiplicateur maximal d'une manche publiés dans `round.betting` avant les mises (EC-11, Q-14) | Actée — produit |
| D-040 | 2026-11-28 | Calcul exact du tirage : `FAIRNESS.md` §6 fait foi ; marge en points de base, plafond en centièmes | Actée — technique |
| D-041 | 2026-11-28 | Domaine du tirage : bornes des paramètres, casse de la graine, forme du sel | Actée — technique |
| D-042 | 2026-11-28 | `tools/simulation` dépend de `tests` (oracle) ; ordre de compilation | Actée — technique |
| D-043 | 2026-11-28 | Longueur de la chaîne de graines : 10 000 000 | Actée — technique |
| D-044 | 2026-11-28 | Messages hors SPEC §5 : les huit ajouts de `PROTOCOL.md` §6 sont validés | Actée — technique (par délégation, D-029) |
| D-045 | 2026-11-28 | Messages client : noms de SPEC §5 conservés, multiplicateurs en centièmes entiers | Actée — technique |
| D-046 | 2026-11-28 | Paramètres publics de la manche transmis au client (`publicConfig`) | Actée — technique |
| D-047 | 2026-11-28 | Source de `history.rounds` : route `recentRounds` du service de mises | Actée — technique |
| D-048 | 2026-11-28 | Contrat portefeuille : précisions apportées à SPEC §6 validées ; `playerId` dans `rollback` | Actée — technique (proposition au portefeuille Bet360) |
| D-049 | 2026-11-28 | Réponses du portefeuille : champs inconnus ignorés ; réponse illisible = alerte immédiate | Actée — technique |
| D-050 | 2026-11-28 | Correspondance des refus du portefeuille vers les codes côté joueur | Actée — technique |
| D-051 | 2026-11-28 | Portefeuille simulé : annulation d'un débit inconnu | Actée — technique (en attendant P-3) |
| D-052 | 2026-11-28 | « Manche vérifiée » exige la comparaison du point d'arrêt (EC-20) | Actée — technique |
| D-053 | 2026-11-28 | Qui construit chaque message serveur → client, et par quel chemin il part | Actée — technique |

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
- **Complément du 2026-11-28 — outil de migration (J1-M2, texte de Mariam, inscrit par Awa).**
  - **Contexte.** D-005 laisse à J1-M2 le choix de l'outil de migration. Besoins : SQL lisible et relisible par un humain, pilote `pg`, aucun ORM, et une règle « une migration appliquée n'est jamais modifiée » garantie par la machine.
  - **Choix.** `postgres-migrations` 5.3.0, version figée, derrière une surcouche de `db/src/` (commandes `migrate` et `migrate:status`, lecture de `DATABASE_URL`, nommage strict `NNNN_nom.sql`, refus si un fichier appliqué a été modifié ou supprimé). Avance seule, pas de migration « down ».
  - **Raison.** C'est l'outil le plus petit qui réunit fichiers SQL bruts, transaction par migration incluant le registre, verrou consultatif et contrôle d'empreinte. `node-pg-migrate` 9.0.0 n'a pas de contrôle d'empreinte ; Postgrator 8.0.1 n'a ni verrou ni transaction englobant le registre ; un outil maison aurait dû réécrire et prouver ces garanties. Risque assumé : bibliothèque sans publication depuis 2021, mais courte, isolée derrière `db/src/migrator.ts` et remplaçable sans toucher aux fichiers SQL.
  - **Limites connues, acceptées.** Le verrou de migration attend sans limite de durée (comportement de la bibliothèque) : une migration se lance à la main ou par une étape de déploiement surveillée, jamais au démarrage d'un service. La comparaison écartant `node-pg-migrate` et Postgrator est celle de Mariam ; Awa ne l'a pas refaite.
- **Complément du 2026-11-28 — encodage de la base (Awa, technique).** L'exigence posée par la migration de contrôle `0001_migration-control.sql` est **confirmée et conservée** : la base est en **UTF8**, et la migration échoue sur toute autre valeur de `server_encoding`. Raison : les identifiants de joueur viennent du portefeuille Bet360, dont le format n'est pas connu (Q-3), et `audit_log` portera du texte libre ; une base dans un autre encodage refuserait ou altérerait des caractères, sur des lignes qui ne se corrigent pas (D-027). C'est l'encodage par défaut de l'image `postgres:17-alpine` du dépôt ; pour l'hébergement réel, c'est une exigence à inscrire dans `RUNBOOK.md` (J5-M1). Le classement (`collation`) n'est pas fixé ici : à décider par Mariam en J2-M1 s'il a un effet sur une contrainte d'unicité.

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
- **Précision du 2026-11-28 (D-040).** La valeur n'est jamais écrite ni transportée comme un nombre à virgule : la clé de `game_config` est `houseEdgeBps`, entier en points de base, valeur de départ **300**. L'écriture `houseEdge = 0,03` ci-dessus reste juste comme valeur, pas comme forme.

## D-010 — Montants entiers en XOF

- **Contexte.** Le franc CFA n'a pas de décimales (SPEC §1).
- **Choix.** Tout montant est un entier de francs : `number` entier sûr en TypeScript (vérifié par `Number.isSafeInteger`), `BIGINT` en base, entier en JSON. Aucun flottant pour de l'argent. Les multiplicateurs sont manipulés en centièmes entiers dès qu'ils servent à calculer un gain (voir `CONVENTIONS.md`).
- **Raison.** Imposé par SPEC §1 et §2. Élimine les erreurs d'arrondi binaire.

## D-011 — Portefeuille Bet360 simulé

- **Contexte.** La documentation du portefeuille interne Bet360 n'est pas disponible.
- **Choix.** Le contrat de SPEC §6 est figé au jalon 1 (`WALLET-API.md`) ; `services/wallet-connector` fournit un portefeuille simulé qui l'implémente, avec injection de pannes. Tout le développement et tous les tests s'appuient dessus (`WALLET_MODE=mock`). *(Note du 2026-12-02 : la variable `WALLET_MODE`, qu'aucun code n'a jamais lue, est remplacée par `BET360_INTEGRATION_MODE` — D-097.)*
- **Raison.** Ne pas bloquer l'équipe. Risque assumé : le portefeuille réel peut différer ; l'écart sera absorbé dans le seul connecteur. **L'intégration réelle reste à faire et à tester dès réception de la documentation.**

## D-012 — Modules ES, `NodeNext`, sources exposées par condition d'export

- **Contexte.** Les espaces de travail s'importent entre eux ; devoir compiler avant chaque vérification de types ou chaque test ralentit et crée des erreurs fantômes.
- **Choix.** `"type": "module"` partout ; `module` et `moduleResolution` à `NodeNext` (imports relatifs avec l'extension `.js`). Chaque `package.json` expose `./src/index.ts` sous la condition `@shivala/source`, connue de TypeScript (`customConditions`) et de Vitest. La compilation désactive la condition et produit `dist/`.
- **Raison.** `npm run typecheck` et `npm test` fonctionnent sur un dépôt fraîchement cloné, sans étape de compilation. Vérifié le 2026-11-28 avec un import croisé temporaire (`tests` → `protocol`) : types, tests, lint et compilation passent.

## D-013 — Le moteur arbitre les encaissements

- **Contexte.** SPEC §3 : le point d'arrêt reste en mémoire du moteur jusqu'à `CRASHED`. SPEC §8 : une demande reçue après l'instant d'arrêt est refusée. SPEC §2 : l'heure d'un encaissement est prise à la réception du message, avec l'horloge monotone. Les horloges monotones de deux processus ne se comparent pas.
- **Choix.** L'heure qui fait foi est prise à la réception **par le moteur**. Le moteur décide (accepté ou refusé, multiplicateur) et publie sa décision ; le service de mises calcule le gain et fait les écritures. Le moteur tient en mémoire le registre des mises actives.
- **Raison.** Seule lecture qui respecte à la fois le secret du point d'arrêt et l'horloge monotone. À confirmer en J1-A1 ; question posée au décideur dans `JOURNAL.md` car la spécification ne nomme pas le processus qui horodate.
- **Confirmée le 2026-11-28 par le décideur produit (réponse à Q-1).** C'est le moteur qui horodate un encaissement. Le contrat correspondant est dans `packages/protocol/src/internal/` (`gateway.cashout_requested`, `engine.cashout_decided`) ; le canal est fixé par D-036.

## D-014 — Canal durable pour les événements qui valent de l'argent

- **Contexte.** Redis Pub/Sub peut perdre des messages. Une décision d'encaissement perdue est un gain perdu.
- **Choix.** Flux Redis (Redis Streams) avec accusé de réception et consommation idempotente pour moteur ↔ mises. Pub/Sub uniquement pour la diffusion vers les joueurs.
- **Raison.** Garantie de livraison sans ajouter de brique hors de la pile de SPEC §2. À confirmer en J1-A1, en particulier la tenue de la cible « encaissement < 50 ms dans 99 % des cas ».
- **Confirmée le 2026-11-28 par Awa (J1-A1).** Trois flux Redis, nommés dans `REDIS_STREAMS` : `engine-events` (moteur → mises), `bets-events` (mises → moteur), `engine-commands` (passerelles → moteur, D-036). Chaque événement porte un `eventId` dérivé de son objet (jamais tiré au hasard) pour une consommation idempotente. Sur la cible de 50 ms : D-026 la fait porter sur la décision du moteur, prise en mémoire à la lecture de la commande ; l'écriture de la décision dans le flux vient après. **Cette tenue n'est pas mesurée à ce jour** : elle le sera en J2-K2 (traitement) et J5-S4 (charge). Si la mesure échoue, c'est le canal de commande (D-036) qui sera revu, pas la durabilité des décisions.

## D-015 — Paramètres de jeu dans `game_config`

- **Contexte.** SPEC §7 : chaque changement de configuration crée une nouvelle ligne, avec son auteur.
- **Choix.** Durées, marge, plafonds sont lus dans `game_config`. L'environnement ne porte que l'infrastructure. Un changement ne s'applique qu'à la manche suivante.
- **Raison.** Traçabilité des changements ; une manche se déroule de bout en bout avec les mêmes règles.

## D-016 — Emplacement des contrats partagés

- **Contexte.** `TEAM.md` confie les « types partagés » à Awa et `packages/protocol/` à Yao, sans dossier propre pour les premiers. Le contrat portefeuille revient à Mariam.
- **Choix.** `packages/protocol/src/client/` : messages temps réel (Yao). `packages/protocol/src/shared/` et `src/internal/` : énumérations transverses et événements entre services, rédigés par Awa dans le dossier de Yao, avec son accord explicite. Le contrat portefeuille vit dans `services/wallet-connector` (Mariam) et en est exporté.
- **Raison.** Ne pas créer un onzième espace de travail absent de SPEC §2. Entorse limitée et écrite à la règle « chacun dans ses dossiers » ; à confirmer par le décideur produit (voir `JOURNAL.md`).
- **Confirmée le 2026-11-28 par le décideur produit (réponse à Q-2).** L'autorisation vient du décideur ; elle remplace l'« accord explicite » de Yao prévu ci-dessus, et Yao en est informé par le journal. Awa écrit et maintient `packages/protocol/src/shared/` et `src/internal/` ; elle ne touche au `package.json` et à `src/index.ts` du paquet que pour y brancher ces deux dossiers. Tout le reste de `packages/protocol` reste à Yao.

## D-017 — Courbe du multiplicateur dans `packages/fairness`

- **Contexte.** Le moteur et le client calculent tous deux `m(t) = exp(0.00006 × t)` (SPEC §3) : le moteur pour les gains, le client pour l'animation. Deux écritures séparées finiraient par diverger. SPEC §2 ne dit pas où vit cette fonction ; `packages/protocol` ne porte aucune logique.
- **Choix.** Les fonctions pures de la courbe (multiplicateur à un instant, instant pour un multiplicateur) sont écrites par Koffi dans `packages/fairness` (tâche J1-K3), que le moteur et le client importent déjà.
- **Raison.** Une seule écriture, testée une fois, sans onzième espace de travail. Ne change rien à l'autorité du serveur : seule la valeur calculée par le moteur compte pour les gains. À confirmer à la clôture de J1.
- **Confirmée le 2026-11-28 par Awa (J1-A1).** Rien dans les contrats internes ne la contredit : `packages/protocol` ne porte aucun calcul de courbe, et la règle d'arrondi qu'attendait J1-K3 est fixée par D-021. La relecture du code de J1-K3 reste à faire en J1-A2.

## D-018 — Bibliothèque de schémas : Valibot

- **Origine.** Technique (J1-A1).
- **Contexte.** Toute donnée qui entre dans un processus est validée contre un schéma (`CONVENTIONS.md` §3). Les schémas vivent dans `@shivala/protocol`, importé par les services **et par le client de jeu**, dont le premier chargement doit peser moins de 1 Mo (SPEC §9).
- **Choix.** Valibot 1.x (`valibot@^1.5.0`), dépendance de `@shivala/protocol`. Les types TypeScript sont déduits des schémas (`v.InferOutput`), jamais écrits deux fois. Les contrats internes utilisent des objets stricts (`v.strictObject`) : un champ inconnu est refusé. La fonction `validate(schema, valeur)` de `@shivala/protocol` rend une valeur typée ou une liste d'écarts, sans lever d'exception.
- **Raison.** Bibliothèque modulaire : seules les fonctions importées finissent dans le paquet du navigateur. Aucune dépendance, aucun module Node, fonctionne dans le navigateur. Écartées : Zod (plus lourde côté navigateur dans son API classique), TypeBox / Ajv (compilation de schémas JSON, génération de code à l'exécution, moins adaptée au client).
- **Conséquence.** Un espace de travail qui écrit ses propres schémas (contrat portefeuille, J1-M1) ajoute `valibot` à ses dépendances avec la même version majeure.

## D-019 — R-1 : au multiplicateur maximal, les mises actives sont encaissées d'office

- **Origine.** Produit, 2026-11-28.
- **Choix.** Quand la course atteint le multiplicateur maximal, la manche s'arrête d'office (SPEC §8) et **toute mise encore active est encaissée à ce multiplicateur : le joueur gagne**. Aucune mise n'est perdue dans une manche qui atteint le maximum.
- **Mise en œuvre.** Décision du moteur de type `MAX_MULTIPLIER`, émise avant l'événement d'arrêt de la manche.

## D-020 — R-2 : cible automatique égale au point d'arrêt

- **Origine.** Produit, 2026-11-28.
- **Choix.** Un encaissement automatique demandé à x est **gagné si le point d'arrêt est supérieur ou égal à x**. L'égalité est gagnante.
- **Raison.** C'est la condition pour que « probabilité d'atteindre x = (1 − marge) / x » (SPEC §4) soit vraie.

## D-021 — R-3 : arrondis

- **Origine.** Produit, 2026-11-28.
- **Choix.** Le multiplicateur d'un encaissement manuel est celui de l'heure de réception, **arrondi à l'inférieur à deux décimales**. Le gain est `mise × multiplicateur`, **arrondi à l'inférieur au franc** : en entiers, `floor(amount × multiplierCents / 100)`.
- **Conséquence à connaître.** Un encaissement manuel reçu dans les 166 premières millisecondes de la course (avant 1,01x) est décidé à 1,00x : le joueur récupère sa mise, sans gain. Ce n'est pas une règle nouvelle, c'est l'effet de SPEC §8 et de cet arrondi.

## D-022 — R-4 : manche à 1,00x et cible automatique minimale

- **Origine.** Produit, 2026-11-28.
- **Choix.** Dans une manche dont le point d'arrêt vaut 1,00x, **toutes les mises sont perdues**. La **cible automatique minimale est 1,01x** : une cible de 1,00x est refusée à la mise (`AUTO_CASHOUT_OUT_OF_RANGE`).
- **Mise en œuvre.** Constante `MIN_AUTO_CASHOUT_CENTS = 101` et schéma `autoCashoutCentsSchema` dans `@shivala/protocol`.

## D-023 — R-5 : formule conservée, 3,96 % des manches à 1,00x

- **Origine.** Produit, 2026-11-28.
- **Choix.** La formule de SPEC §4 est conservée telle quelle. Le chiffre exact est **3,96 % de manches à 1,00x** (3 % de tirages bruts inférieurs à 1, plus 0,96 % entre 1,00 et 1,01 ramenés à 1,00 par l'arrondi). `SPEC.md` est corrigé. C'est ce chiffre qui est annoncé aux joueurs (`FAIRNESS.md`) et contrôlé par la simulation.

## D-024 — R-6 : une seconde connexion remplace la première

- **Origine.** Produit, 2026-11-28.
- **Choix.** Un compte, une session active (SPEC §8). Quand le même compte ouvre une seconde connexion, **la nouvelle remplace l'ancienne : l'ancienne est évincée**. Les mises du joueur ne sont pas touchées.
- **Mise en œuvre.** Code `SESSION_REPLACED` pour la connexion évincée ; le message d'éviction et le mécanisme entre instances de passerelle reviennent à Yao (J1-Y1, J3-Y1).

## D-025 — R-7 : `SETTLED` dès que les crédits sont enregistrés

- **Origine.** Produit, 2026-11-28.
- **Choix.** Une manche passe à `SETTLED` dès que tous ses gains sont **enregistrés** dans `wallet_tx` ; l'envoi au portefeuille et ses relances continuent en fond. Un portefeuille lent n'arrête pas le jeu.
- **Mise en œuvre.** Le service de mises émet `bets.round_closed` quand tout est enregistré ; le moteur attend cet événement **et** la fin des 3 s de `CRASHED` avant `SETTLED` et la manche suivante.

## D-026 — R-11 : ce que mesure la cible de 50 ms

- **Origine.** Produit, 2026-11-28.
- **Choix.** « Traitement d'un encaissement < 50 ms dans 99 % des cas » (SPEC §9) se mesure **jusqu'à la décision du moteur**. `bet.cashed` porte le solde connu à ce moment-là ; il n'attend pas le crédit du portefeuille.

## D-027 — Q-4 : lignes d'argent

- **Origine.** Produit, 2026-11-28.
- **Choix.** « Aucune ligne d'argent n'est modifiée ni supprimée » (SPEC §7) se lit ainsi : **l'identité et les montants d'une ligne sont immuables** ; seuls le statut (`bets.status`, `wallet_tx.status`) et le compteur d'essais (`wallet_tx.attempts`) évoluent, et **chaque changement est tracé**. `game_config` et `audit_log` sont strictement en ajout seul. Aucune ligne n'est supprimée.

## D-028 — Q-6 : détection des encaissements systématiques juste avant l'arrêt

- **Origine.** Produit, 2026-11-28.
- **Choix.** La détection est portée par **Mariam** (J3-M3). Elle produit un **signalement seul**, sans aucune action automatique sur le compte.
- **Reste ouvert.** Les seuils de détection et ce que Bet360 fait d'un signalement n'avaient pas de proposition : ils restent des questions pour le décideur (Q-6, partie ouverte).

## D-029 — Q-8 : messages absents de SPEC §5

- **Origine.** Produit, 2026-11-28 (question soumise pour information).
- **Choix.** Les messages nécessaires mais absents de SPEC §5 (réponse à `bet.cancel`, refus d'un encaissement, manche invalidée, battement, erreur générique, éviction d'une session, historique des manches) sont proposés par Yao dans `PROTOCOL.md` (J1-Y1), marqués « hors SPEC §5 », et validés par Awa. La spécification n'est pas amendée au préalable.

## D-030 — Q-9 : configuration du jeu et position dans la chaîne, sans SQL dans le moteur

- **Origine.** Produit, 2026-11-28 (question soumise pour information) ; détail technique fixé en J1-A1.
- **Configuration.** Le service de mises lit `game_config`, en construit un instantané complet et versionné (`GameConfigSnapshot` : `configVersion` strictement croissant, les seize clés) et le transmet au moteur par deux voies : la clé Redis `REDIS_KEYS.gameConfig`, lue par le moteur à son démarrage, et l'événement durable `bets.config_published`, émis à chaque changement et à chaque démarrage du service de mises. Le moteur applique la version la plus haute **à la prochaine manche qu'il crée**, jamais à une manche en cours. `engine.round_opened` porte la configuration complète de la manche : le service de mises applique celle-là, et la manche se déroule de bout en bout avec les mêmes règles (D-015). Sans instantané valide, le moteur ne démarre pas.
- **Position dans la chaîne.** Le moteur écrit sa position dans la clé Redis `REDIS_KEYS.chainCursor` (`ChainCursor`) **avant** de publier `engine.round_opened`. Le service de mises enregistre `rounds.chain_index` et publie dans l'instantané le plus haut indice enregistré (`chainWatermark`). Au démarrage et à la bascule, le moteur recoupe : le curseur doit être supérieur ou égal au repère, et la manche suivante prend l'indice suivant. **Un indice n'est jamais utilisé deux fois** (une graine réutilisée rendrait la manche prévisible). En cas d'incohérence, ou de curseur absent alors que des manches existent, le moteur refuse de démarrer et alerte ; il ne devine pas. Le service de mises refuse une manche dont l'indice est déjà enregistré.

## D-031 — Q-10 : exposition d'une mise pour le plafond par manche

- **Origine.** Produit, 2026-11-28.
- **Choix.** Le « gain maximal possible » d'une mise est **le plus petit** de trois montants : le gain maximal par mise (`maxPayoutPerBet`) ; `amount × multiplicateur maximal` ; et, si une cible automatique est fixée, `amount × cible`. L'exposition de la manche est la somme de ces montants sur les mises acceptées ; au-delà de `maxRoundExposure`, les nouvelles mises sont refusées (`ROUND_EXPOSURE_EXCEEDED`).

## D-032 — Q-11 : montant d'un encaissement d'office au gain maximal

- **Origine.** Produit, 2026-11-28.
- **Choix.** Le joueur reçoit **exactement le plafond** `maxPayoutPerBet`, pas un franc de plus.
- **Mise en œuvre.** Le service de mises calcule, à la mise, le multiplicateur auquel `amount × multiplicateur` atteint le plafond (`forcedCashoutCents`, premier centième qui l'atteint) et le transmet au moteur, qui décide l'encaissement d'office (`MAX_PAYOUT`) à ce multiplicateur. Le gain versé est `min(floor(amount × multiplierCents / 100), maxPayoutPerBet)`. Le moteur ne fait aucun calcul d'argent.

## D-033 — Q-12 : back-office

> **Remplacée par D-099** (décision du propriétaire du produit du 2026-12-04 : « il faut les back-offices maintenant »). Le texte ci-dessous est gardé tel quel ; il reste exact pour l'état du code jusqu'à la livraison du jalon 6.

- **Origine.** Produit, 2026-11-28.
- **Choix.** Le back-office est **hors périmètre de cette version**. La configuration se change par insertion contrôlée dans `game_config` (J2-M5), tracée dans `audit_log`.

## D-034 — Dérivation déterministe des `txId`

- **Origine.** Technique (J1-A1).
- **Contexte.** Un `txId` rejoué doit être le même que l'original, y compris après un redémarrage (SPEC §1, §6).
- **Choix.** `txId = <betId>:<suffixe>`, suffixe `debit`, `credit` ou `rollback`. Une mise a au plus un mouvement de chaque type : un débit (la mise), au plus un crédit (le gain, si `CASHED`), au plus une annulation (si `CANCELLED` ou `REFUNDED`). Le `txId` ne dépend ni du numéro d'essai ni de l'heure. Une seule fonction le construit : `deriveTxId(betId, type)` dans `@shivala/protocol`. Un `betId` ne peut pas contenir `:`, donc deux mouvements distincts ont toujours deux `txId` distincts.
- **Précision.** L'annulation a son propre `txId` dans `wallet_tx` (`<betId>:rollback`) ; l'appel `POST /rollback` désigne le débit d'origine par son `txId` (`<betId>:debit`), comme l'exige SPEC §6. La forme exacte de la requête relève du contrat portefeuille (J1-M1).

## D-035 — Fermeture des mises : le moteur a le dernier mot

- **Origine.** Technique (J1-A1). Précise ARCHITECTURE §5.4.
- **Contexte.** Entre le clic du joueur et le début de la course, il y a un débit au portefeuille et un aller-retour entre services. Il faut une règle unique pour les mises qui arrivent à la limite.
- **Choix.**
  1. Le service de mises débite, puis soumet la mise au moteur (`bets.bet_placed`). Le moteur répond à **chaque** soumission par exactement un événement : `engine.bet_registered` s'il l'a lue alors que la manche était encore en `BETTING` sur son horloge monotone, `engine.bet_refused` sinon.
  2. Une mise n'est `ACTIVE`, et le joueur ne reçoit `bet.accepted`, qu'après `engine.bet_registered`. Après `engine.bet_refused`, ou si le débit n'a pas d'issue connue quand `engine.round_started` arrive, la mise est refusée et le débit annulé (SPEC §6).
  3. Même règle pour l'annulation : le service de mises demande (`bets.cancel_requested`), le moteur confirme (`engine.bet_unregistered`) ou refuse (`engine.cancel_refused`) ; le débit n'est annulé qu'après confirmation. Une mise ne peut donc pas être à la fois annulée côté mises et encaissée côté moteur.
  4. **Marge de temps.** Côté moteur : aucune ; la fermeture est un instant de son horloge, et ce qu'il n'a pas lu à cet instant est refusé. Côté service de mises : il n'engage plus de nouveau débit pendant les `betIntakeGuardMs` dernières millisecondes de `BETTING` (réponse `BETTING_CLOSED`), pour éviter des débits aussitôt annulés. Valeur de départ : 200 ms, technique, configurable (0 la désactive), à mesurer en J2 avec la latence réelle du portefeuille.
  5. `engine.round_started` porte le nombre de mises du registre du moteur ; le service de mises le compare au sien et alerte en cas d'écart.
- **Raison.** Le début de la course ne dépend d'aucun autre service que le moteur : la durée de `BETTING` reste exacte. L'autre solution (le service de mises « scelle » la liste et le moteur attend) ferait dépendre l'horloge du jeu de N instances du service de mises.

## D-036 — Demande d'encaissement passerelle → moteur par flux Redis

- **Origine.** Technique (J1-A1). Fixe le « canal de commande interne » d'ARCHITECTURE §3.
- **Choix.** La passerelle écrit la commande `gateway.cashout_requested` dans le flux Redis `REDIS_STREAMS.engineCommands` ; le moteur actif le lit en continu. **L'heure qui fait foi est celle de la lecture par le moteur, sur son horloge monotone, avant tout traitement asynchrone** (D-013). La commande ne porte ni multiplicateur ni heure opposable ; l'heure de la passerelle n'y figure que comme mesure. Pas de réponse synchrone : une décision favorable suit le chemin durable (`engine.cashout_decided` → mises → `bet.cashed`) ; un refus est envoyé au joueur par la diffusion, avec un code (`CASHOUT_TOO_LATE`, `BET_NOT_ACTIVE`, `ROUND_NOT_RUNNING`, `BET_NOT_FOUND`). Rejouer la commande donne la même décision : une mise s'encaisse une fois.
- **Raison.** Pas de découverte du moteur actif par les passerelles (actif et secours lisent le même flux), ordre d'arrivée garanti, aucune brique nouvelle. Écartés : Pub/Sub (perte possible d'une demande d'argent) ; appel direct au moteur (la passerelle devrait savoir lequel est actif, y compris pendant une bascule).
- **Risque.** Le passage par Redis ajoute son délai au transit, toujours en défaveur du joueur (D-013). À mesurer (J2-K3, J5-S4) ; voir D-014.

## D-037 — Manche invalidée : pas de cinquième état

- **Origine.** Technique (J1-A1).
- **Contexte.** SPEC §3 fixe quatre états ; SPEC §8 prévoit l'invalidation d'une manche sans dire quel état elle prend.
- **Choix.** `RoundState` garde quatre valeurs. Une manche invalidée (possible depuis `BETTING` ou `RUNNING` seulement) est annoncée par `engine.round_voided`, qui révèle la graine, puis archivée en `SETTLED` avec un marqueur `voided`. Elle ne passe pas par `CRASHED` : pour les joueurs, il n'y a pas eu d'arrêt. Après `CRASHED`, le résultat est acquis : une panne ne l'invalide plus, le service de mises termine la clôture.
- **Conséquence.** La table `rounds` a besoin d'un marqueur d'invalidation en plus des champs « principaux » de SPEC §7 (J2-M1, Mariam).

## D-038 — Paramètres chiffrés : toujours non décidés

- **Origine.** Produit, 2026-11-28.
- **Choix.** Mise minimale et maximale, gain maximal par mise, multiplicateur maximal, plafond par manche (et, avec eux, limite de demandes par seconde et pic de joueurs) **ne sont pas décidés**. L'équipe continue avec les valeurs de test, fictives (`TEST_GAME_CONFIG`). Ils ne bloquent pas le développement ; **ils bloquent la mise en ligne**.

## D-039 — Marge et multiplicateur maximal d'une manche publiés avant les mises

- **Origine.** Produit, 2026-11-28. Fait suite à l'écart EC-11 du testeur (`TEST-REPORT.md` §4.2) et répond à la question Q-14 du journal.
- **Contexte.** Pour refaire le calcul du point d'arrêt, le joueur doit connaître la marge et le multiplicateur maximal de **sa** manche. SPEC §5 ne les mettait dans aucun message, alors que SPEC §7 les rend modifiables. L'opérateur connaît les graines à venir : s'il pouvait changer l'un de ces paramètres sans engagement public préalable, il pourrait modifier le résultat d'une manche tout en restant « vérifiable ».
- **Choix.** La marge (`houseEdgeBps`) et le multiplicateur maximal (`maxMultiplierCents`) applicables à une manche sont **publiés dans `round.betting`, avant l'ouverture des mises**, pour être inclus dans la vérification du joueur.
- **Conséquences.**
  1. Un changement de ces paramètres ne peut s'appliquer qu'à une manche **pas encore ouverte**. Une manche ouverte garde jusqu'au bout les valeurs qu'elle a publiées (cohérent avec D-015 et D-030).
  2. **La valeur publiée est celle utilisée pour le tirage.** Le moteur tire le point d'arrêt d'une manche avec les deux valeurs de la configuration de cette manche, et ce sont ces mêmes valeurs qu'il publie ; il n'existe pas d'autre source.
  3. Les deux valeurs sont **archivées avec la manche** (table `rounds`) et rendues avec l'historique : une manche ancienne se revérifie avec ses propres paramètres, pas avec ceux du jour.
- **Mise en œuvre.**
  - Contrats internes (Awa, fait) : `engine.round_opened.config` porte déjà la configuration complète de la manche, dont `houseEdgeBps` et `maxMultiplierCents` ; l'état public de la manche (`PublicRoundSnapshot`) les porte désormais dans ses quatre variantes, pour `state.sync` ; `roundDrawParametersSchema` nomme la paire.
  - Message client `round.betting`, `state.sync`, historique des manches : Yao (J1-Y1), mêmes noms de champs, mêmes unités (entiers).
  - Colonnes de `rounds` : Mariam (J2-M1). Tirage avec la configuration de la manche : Koffi (J2-K1). `FAIRNESS.md` (où le joueur trouve les deux valeurs) : Koffi.
- **Ce que la décision ne couvre pas.** Elle ne fixe aucun délai de préavis pour un changement : un paramètre peut changer d'une manche à la suivante, pourvu qu'il soit publié avant les mises. La question du préavis (seconde moitié de Q-14) reste posée au décideur produit dans l'index du journal.

## D-040 — Calcul exact du tirage : `FAIRNESS.md` §6 fait foi

- **Origine.** Technique (Awa), 2026-11-28. Ferme les écarts EC-01, EC-02, EC-03, EC-05, EC-06, EC-07 de `TEST-REPORT.md` et répond à la demande de Koffi (entrée J1-K1 du journal).
- **Contexte.** SPEC §4 donne la formule du tirage en nombres réels et ne dit ni comment la graine et le sel deviennent des octets, ni dans quelle arithmétique calculer. Deux implémentations honnêtes pouvaient donc diverger. Koffi (`packages/fairness`) et Seydou (oracle de `tests/`, écrit sans lire le code de Koffi) ont retenu, chacun de leur côté, les mêmes précisions.
- **Choix.** Les précisions suivantes complètent SPEC §4. **Le texte normatif est `docs/FAIRNESS.md` §6** : toute implémentation (moteur, page de vérification, oracle, outil d'un tiers) le suit à la lettre ; en cas de désaccord entre un code et ce texte, c'est le code qui est faux.
  1. **Clé du HMAC** : les 32 octets obtenus en décodant la graine de l'hexadécimal, pas ses 64 caractères.
  2. **Chaînage** : SHA-256 de ces mêmes 32 octets ; empreinte écrite en hexadécimal minuscule.
  3. **Sel** : les octets UTF-8 du texte du sel, tel que publié. Il n'est **jamais décodé**, même s'il a l'apparence d'une empreinte hexadécimale, ni normalisé.
  4. **Tirage** : les 52 premiers bits de `h` sont ses 13 premiers caractères hexadécimaux, lus comme un entier non signé, **poids fort en tête**.
  5. **Arithmétique entière exacte, aucun nombre à virgule flottante** : `q = ⌊(10 000 − houseEdgeBps) × 2^52 ÷ (100 × (2^52 − n))⌋`, en entiers de précision arbitraire. `U` n'est jamais calculé.
  6. **Ordre** : plancher (100) **puis** plafond (`maxMultiplierCents`).
- **Unités.** `houseEdgeBps` : entier en **points de base** (3 % = 300). `maxMultiplierCents` : entier en **centièmes** (1 000,00x = 100 000). Le résultat est un entier de centièmes. Ces deux noms et ces deux unités sont les seuls employés dans `game_config`, les contrats internes, les messages publics et la bibliothèque. La clé `houseEdge` (0,03) de `game_config` est **remplacée par `houseEdgeBps` (300)** ; aucune conversion depuis un nombre à virgule n'a lieu dans un service (`houseEdgeToBps` reste un outil de la bibliothèque, pour une saisie humaine).
- **Raison.** Une seule arithmétique sans cas particulier : le calcul flottant naïf de la formule donne un centième faux sur quelques centaines de tirages (mesures concordantes de Koffi et de Seydou), que des graines aléatoires ne rencontrent jamais ; un seul écart rend une manche invérifiable.
- **État de la preuve.** L'accord de principe des deux implémentations est établi par leurs descriptions (`FAIRNESS.md` §6, `TEST-REPORT.md` §2.1). **La comparaison exécutée des résultats n'est pas faite à cette date** : quatre tests de `tests/src/fairness/comparison.test.ts` échouent sur la branche d'intégration, parce que le raccord passe encore la marge en fraction (0,03) à une fonction qui attend des points de base. Seydou corrige ce raccord ; la preuve T-2 sera constatée à la clôture du jalon (J1-A2). Cette décision fixe la règle, elle ne certifie pas le code.

- **Complément du 2026-11-28 — preuve constatée (clôture J1-A2, Awa ; répond à EC-17).**
  - Le raccord de comparaison a été corrigé par Seydou. Sur la branche d'intégration, `npm test` passe en entier (exécuté par Awa le 2026-11-28 : 44 fichiers, 1 136 tests avant ses propres ajouts) ; `tests/src/fairness/comparison.test.ts` ne relève **aucun écart** entre l'oracle indépendant et `@shivala/fairness` sur plus de 5,5 millions de comparaisons, dont toutes les frontières de centième de 1,01x à 1 000,00x pour huit marges (`TEST-REPORT.md` §2.4). Le paragraphe « État de la preuve » ci-dessus est donc dépassé : T-2 est prouvé par l'exécution.
  - **Où est le texte normatif (EC-17).** Cette décision est l'enregistrement demandé : pour tout ce que SPEC §4 laisse ouvert (encodage de la clé, du chaînage et du sel ; lecture des 52 bits ; arithmétique ; ordre plancher-plafond ; unités), **`FAIRNESS.md` §6 fait foi**, et D-041 en fixe le domaine. SPEC §4 reste la source de la formule et de la procédure ; il n'est pas contredit, il est précisé. Une implémentation tierce doit lire SPEC §4 **et** `FAIRNESS.md` §6 ; les vecteurs figés des deux implémentations (`packages/fairness/vectors/`, `tests/vectors/`) en sont le contrôle.
  - Aucun agent ne modifie `SPEC.md`. Un renvoi d'une ligne depuis SPEC §4 vers `FAIRNESS.md` §6 fermerait la boucle pour un lecteur qui n'ouvrirait que la spécification : il est demandé au décideur produit (journal, Q-16).
  - EC-18 est fermé par cette même décision : la configuration ne contient plus de fraction (`houseEdgeBps`), et la valeur publiée au joueur est l'entier utilisé par le calcul (vérifié dans `round.betting`, `state.sync`, `history.rounds` et `PublicRoundSnapshot`). `houseEdgeToBps` n'est appelée par aucun service.

## D-041 — Domaine du tirage : bornes des paramètres, casse de la graine, forme du sel

- **Origine.** Technique (Awa), 2026-11-28. Ferme EC-04, EC-08, EC-09.
- **Bornes (EC-08).**
  - `houseEdgeBps` : entier, de 0 à 9 999. Une marge de 100 % ou plus, négative, ou qui n'est pas un nombre entier de points de base, est refusée.
  - `maxMultiplierCents` : entier sûr. La bibliothèque de tirage accepte 100 (1,00x) comme borne mathématique ; **la configuration du jeu exige au moins 101** (1,01x), car à 100 chaque manche s'arrêterait à 1,00x.
  - Hors de ces bornes, toute implémentation **refuse par une erreur** ; aucune ne corrige ni ne borne en silence.
  - Ce sont les bornes de ce que le calcul sait faire. Les valeurs que Bet360 s'autorise à mettre en ligne (marge minimale et maximale, plafond) restent des décisions produit (D-038).
- **Casse de la graine (EC-09).** La forme canonique d'une graine et d'une empreinte est **64 caractères hexadécimaux minuscules**. Nos services n'émettent, n'archivent et n'acceptent que cette forme (`seedSchema`, `seedHashSchema`). Un outil de vérification destiné à une personne (ligne de commande, page publique) peut accepter des majuscules en saisie, puisqu'elles désignent les mêmes 32 octets, et rend toujours des minuscules. L'oracle de Seydou, qui refuse les majuscules, et la bibliothèque de Koffi, qui les accepte en entrée, sont donc tous deux conformes : ils ne peuvent pas donner deux résultats différents pour une même graine.
- **Forme du sel (EC-04).** Le sel public d'une chaîne mise en service est un texte de **1 à 256 caractères ASCII imprimables, sans espace** (codes 0x21 à 0x7E), comparé et utilisé **octet pour octet**, sans retrait d'espaces, sans changement de casse, sans normalisation (`publicSaltSchema` dans `@shivala/protocol`). Le sel vide est refusé partout. Si le sel est une empreinte (bloc Bitcoin, par exemple), c'est sa chaîne hexadécimale **en minuscules, dans l'ordre où les explorateurs publics l'affichent**, qui est le sel. Le calcul lui-même (`FAIRNESS.md` §6) reste défini pour tout texte non vide, et les vecteurs de test à sel non ASCII restent valables : la restriction porte sur ce que l'exploitation a le droit de publier, pour qu'aucun caractère invisible ou ambigu ne puisse séparer deux vérificateurs. Le contrôle se fait là où le sel est chargé (moteur, J2). **Quel** événement fixe le sel, qui l'annonce et quand : question produit R-10, inchangée.

## D-042 — `tools/simulation` dépend de `tests` ; ordre de compilation

- **Origine.** Technique (Awa), 2026-11-28. Traite EC-16.
- **Contexte.** Le simulateur de RTP sait tirer ses points d'arrêt de deux sources : `@shivala/fairness` et l'oracle indépendant de Seydou, qui vit dans `tests/`. `tools/simulation` importe donc `@shivala/tests`. Le graphe d'`ARCHITECTURE.md` §5.8 ne le prévoyait pas, et la racine compilait `tools/simulation` avant `tests`.
- **Choix.** La dépendance `tools/simulation → tests` est **autorisée**, pour l'oracle exporté par `@shivala/tests` et rien d'autre. En contrepartie, `tests/` **n'importe jamais** `tools/simulation` (pas de cycle) : la règle « `tests/` peut tout importer » s'entend désormais « sauf `tools/simulation` ». Dans le tableau `workspaces` de la racine, `tests` passe avant `tools/simulation` ; `npm run build` compile dans cet ordre.
- **Raison.** L'oracle doit rester une seule écriture, dans le dossier du testeur ; le déplacer dans un paquet commun le rapprocherait du code qu'il contrôle. L'autre solution (un onzième espace de travail pour l'oracle) n'apporte rien à cette taille.
- **Suite.** Le contournement posé par Seydou dans le script `build` de `tools/simulation` (compiler `tests` d'abord) n'est plus nécessaire ; il est sans danger et peut être retiré par son propriétaire.

## D-043 — Longueur de la chaîne de graines

- **Origine.** Technique (Awa), 2026-11-28, sur proposition de Koffi (`FAIRNESS.md` §8).
- **Choix.** `seedChainLength` = **10 000 000** de graines pour la chaîne de mise en service : environ 8 ans au rythme moyen calculé avec les durées par défaut, 2,85 ans dans le pire cas théorique. Ce n'est pas une clé de `game_config` : la longueur est fixée une fois, à la préparation de la chaîne (SPEC §4). Si les durées ou le coefficient de la courbe changent avant le lancement, elle est recalculée par la même méthode.
- **Raison.** Satisfait « plusieurs années de manches » (SPEC §4) pour un coût mesuré par Koffi de quelques secondes au démarrage et d'environ 100 Ko de mémoire. Awa n'a pas refait ces mesures.

## D-044 — Messages hors SPEC §5 : les huit ajouts sont validés

- **Origine.** Technique (Awa), 2026-11-28, par la délégation de D-029. Répond à la demande de Yao (entrée J1-Y1 du journal).
- **Choix.** Les huit messages serveur → client proposés par Yao dans `PROTOCOL.md` §6 sont **validés tels qu'écrits** et font partie du protocole : `bet.cancelled`, `bet.cancel_rejected`, `bet.cashout_rejected`, `round.voided`, `sync.heartbeat`, `error`, `session.replaced`, `history.rounds`, ainsi que le code de fermeture WebSocket 4001. Ils couvrent exactement la liste de Q-8. La mention `inSpec: false` du catalogue est conservée : elle dit d'où vient un message, pas qu'il est provisoire.
- **Ce qui a été contrôlé.** Chacun répond à une demande qui, sans lui, resterait sans réponse (`bet.cancel`, `bet.cashout` refusé) ou porte une règle de SPEC §8 qui n'avait pas de message (manche invalidée, session évincée, battement). Aucun de ceux qui peuvent partir avant `round.crashed` n'a de champ capable de porter le point d'arrêt ou la graine (`secrecy.test.ts`, liste relue des champs). `round.voided` et `history.rounds` ne portent que des résultats déjà publics. Les codes de refus sont les sous-ensembles définis en J1-A1.
- **Réserves** (corrections demandées à Yao, `PLAN.md` J1-CY1 et J2-Y1 ; elles ne remettent pas en cause les huit messages).
  1. `PROTOCOL.md` §6.4 dit que le client « retrouve statuts et solde au `state.sync` suivant ». Or `state.sync` n'est envoyé qu'à la connexion : après une manche invalidée, un crédit ou un remboursement, un joueur resté connecté n'apprend ni son solde ni le statut `REFUNDED` de ses mises. À corriger par une proposition de Yao (J2-Y1), qui ne doit coûter aucun appel supplémentaire au portefeuille.
  2. Un seul code de fermeture WebSocket existe (4001). Les autres fermetures décidées par la passerelle (jeton refusé, limite de débit, client lent) auront leur code en J3-Y1.
  3. Les mentions « à valider par Awa » de `PROTOCOL.md` (§6, §8) et du README du paquet sont à retirer.
- **SPEC §5 n'est pas amendée** (D-029). `PROTOCOL.md` est la référence des messages ; SPEC §5 reste la liste minimale.

## D-045 — Messages client : noms de SPEC §5, multiplicateurs en centièmes entiers

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande de Yao (noms de SPEC, ou suffixe `Cents` partout).
- **Choix.** Sur le fil client ↔ serveur, **les champs que SPEC §5 nomme gardent leur nom** : `autoCashout`, `multiplier`, `crashPoint`, `closesAt`, `startedAt`, `amount`, `payout`. Leur valeur est celle des contrats internes, sans conversion : multiplicateurs en **entiers de centièmes** (2,37x → 237), heures en millisecondes, montants en francs entiers. **Tout champ que SPEC §5 ne nomme pas porte son unité dans son nom** (`houseEdgeBps`, `maxMultiplierCents`, `growthRatePerMs`), comme le veut `CONVENTIONS.md` §3. La proposition de Yao est donc acceptée telle quelle.
- **Raison.** La spécification fait foi et `CONVENTIONS.md` §1 reprend ses noms tels quels ; un renommage aurait écarté chaque message de SPEC §5 pour un gain de lisibilité seulement. Aucun nombre à virgule ne circule, et la passerelle ne convertit rien : le risque d'argent (arrondi) est écarté par le type, pas par le nom.
- **Risque accepté, et garde-fous.** Un nom sans unité peut être lu de travers par le code du client : `autoCashout: 250` signifie 2,50x, pas 250x. Trois garde-fous, à la charge des tâches citées :
  1. le schéma refuse tout multiplicateur non entier et toute cible inférieure à 101 : une cible « 2.5 » ou « 2 » envoyée par erreur est refusée, pas interprétée (déjà testé, J1-Y1) ;
  2. le client convertit entre l'affichage et les centièmes en **un seul module**, testé dans les deux sens (saisie « 2,5 » → `250` ; `237` → « 2,37x ») : J4-I2 ;
  3. le panneau de mise affiche la cible **renvoyée par `bet.accepted`**, pas la saisie locale : le joueur voit ce que le serveur a compris avant le départ de la course (J4-I4).
- **Conséquence.** Les contrats internes gardent le suffixe (`crashPointCents`, `autoCashoutCents`, `closesAtMs`). La correspondance entre un nom interne et un nom client est un renommage sans calcul, fait là où le message client est construit ; `PROTOCOL.md` §2.2 la décrit.

## D-046 — Paramètres publics de la manche transmis au client

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande de Yao : le client a besoin de `growthRatePerMs` (animation de la courbe, SPEC §3) et de `minBet`, `maxBet`, `maxPayoutPerBet` (bornes de la saisie, affichage du gain maximal), qui sont configurables (SPEC §8) et qu'aucun message ne portait.
- **Choix.** Ces quatre valeurs forment la **partie publique de la configuration d'une manche**, `publicConfig` (`publicGameConfigSchema`, `PUBLIC_GAME_CONFIG_KEYS`, `toPublicGameConfig` dans `@shivala/protocol`, `src/shared/`). Elles voyagent **avec la manche**, au même endroit que les paramètres du tirage (D-039) :
  - le moteur les extrait de la configuration de la manche (`engine.round_opened.config`) par `toPublicGameConfig`, les publie dans `round.betting` et les écrit dans l'état public de la manche (`PublicRoundSnapshot.publicConfig`, quatre variantes : fait dans `src/internal/`) ;
  - la passerelle les recopie dans `round` de `state.sync`. Un joueur qui se connecte en pleine course a donc le coefficient de la manche en cours.
- **Pourquoi par manche, et pas un message de configuration à part.** Une configuration est figée pour la durée d'une manche et peut changer à la suivante (D-015, D-030). Un message séparé poserait la question « à quelle manche s'applique-t-il ? » ; porté par la manche, le paramètre ne peut pas être en avance ou en retard sur elle. Coût : quelques dizaines d'octets par manche.
- **Ce qui n'est pas publié.** `maxRoundExposure` (donnée de gestion du risque), les délais techniques, la limite de demandes. `slotsPerPlayer` non plus : le protocole fixe deux emplacements (SPEC §5).
- **Portée.** Aide à l'affichage et à la saisie seulement. Le service de mises contrôle chaque mise contre la configuration complète de la manche, quoi qu'affiche le client ; le multiplicateur d'un gain reste celui du moteur. `growthRatePerMs` est le seul nombre à virgule du fil : c'est un coefficient d'animation, jamais un montant ni un multiplicateur.
- **Mise en œuvre.** Contrats partagés et internes : faits (Awa, tests compris). Messages client `round.betting` et `state.sync` : Yao (J1-CY1), ce qui porte `PROTOCOL_VERSION` à 2. Publication : Koffi (J2-K1, J2-K3). Usage : Inès (J4-I3, J4-I4), qui ne code en dur aucune de ces valeurs.

## D-047 — Source de `history.rounds`

- **Origine.** Technique (Awa), 2026-11-28. Répond aux demandes de Yao (à Awa et à Mariam).
- **Choix.** L'historique vient de **la table `rounds`, par le service de mises** : route `recentRounds` de l'API interne (`POST /internal/v1/rounds/recent`, `recentRoundsRequestSchema`, `recentRoundsResponseSchema`, `RECENT_ROUNDS_MAX` = 50 ; contrat écrit dans `src/internal/bets-api.ts`). Chaque manche rendue porte `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `crashPointCents`, `seed`, `voided` : ses **propres** paramètres de tirage (D-039), pas ceux du jour.
- **Règles.**
  1. Seules les manches dont l'arrêt ou l'invalidation est **enregistré** en base sont rendues, la plus récente d'abord. Le service de mises ne connaît un point d'arrêt qu'après `engine.round_crashed` ou `engine.round_voided` : il n'a rien à révéler avant. C'est la seule route de l'API interne qui porte un point d'arrêt et une graine.
  2. La passerelle appelle la route pour construire `history.rounds` (renommage `crashPointCents` → `crashPoint`, D-045) et peut garder la réponse en mémoire le temps d'une manche. Le client complète ensuite la liste lui-même à chaque `round.crashed` ou `round.voided`.
  3. La liste n'est pas une preuve de l'ordre des manches à elle seule : le chaînage se vérifie graine par graine (`FAIRNESS.md` §5).
- **Écarté.** Une liste tenue dans Redis par le moteur : elle ferait double emploi avec `rounds`, se perdrait avec Redis et ne porterait pas le marqueur d'invalidation enregistré par le service de mises.
- **Mise en œuvre.** `rounds` archive les deux paramètres et le marqueur `voided` : Mariam (J2-M1). Route : Mariam (J3-M1). Appel et cache : Yao (J3-Y2).

## D-048 — Contrat portefeuille : précisions apportées à SPEC §6

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande de relecture de Mariam (`WALLET-API.md` §11). Le contrat est une **proposition** faite au portefeuille Bet360 (D-011) : ces choix valent pour le jeu et le portefeuille simulé, et se rediscutent avec la documentation réelle (Q-3, Q-15).
- **Validé.**
  1. **Un refus métier est une réponse `200` avec `outcome: 'REFUSED'` et un code.** Même règle que l'API interne des mises (`ARCHITECTURE.md` §8.7) : un statut HTTP d'erreur signifie toujours « issue inconnue » ou « requête rejetée », jamais « refusé pour de bon ». Le connecteur n'a pas à deviner si un `4xx` est définitif.
  2. **Champ `balance` dans les réponses de `debit`, `credit` et `rollback`.** SPEC §5 fait porter le solde par `bet.accepted` et `bet.cashed` ; sans ce champ, chaque mise coûterait un `GET /balance` de plus pendant les six secondes où le portefeuille est le plus sollicité. Affichage seulement (SPEC §6).
  3. **`POST /rollback` porte son propre `txId` (`<betId>:rollback`) et `originalTxId` (`<betId>:debit`).** Conforme à D-034 et à SPEC §6 : le débit d'origine est bien désigné par son `txId`, et l'annulation a sa clé d'idempotence et sa ligne `wallet_tx`.
  4. **Codes propres au portefeuille** (`PLAYER_NOT_FOUND`, `SESSION_INVALID`, `SESSION_EXPIRED`, `DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`, `DEBIT_ALREADY_CREDITED`) et **codes de requête rejetée** (`400`, `401`, `409`). Ils ne sortent pas du connecteur vers le joueur : correspondance en D-050.
  5. **Signature HMAC-SHA256** (quatre en-têtes, texte signé de sept lignes, fenêtre de 30 s, nonce). SPEC §6 laisse le choix entre HMAC et TLS mutuel ; le TLS mutuel peut s'y ajouter (P-7).
- **Réserve, correction demandée à Mariam (J1-CM1).** La requête `rollback` ne nomme pas le joueur. Pour un débit que le portefeuille n'a jamais vu (cas réel : `WALLET-API.md` §3.5), il ne peut alors ni renseigner `balance`, pourtant obligatoire dans la réponse `OK`, ni rattacher l'annulation à un compte. **La requête `rollback` porte aussi `playerId`**, comme `debit` et `credit`. C'est un ajout à SPEC §6, qui ne cite que le `txId` du débit d'origine ; il est signalé au portefeuille dans la question P-11.
- **Non tranché ici.** P-1 (limites), P-2 (bonus et freebets), P-4 (jeton) restent des questions pour Bet360 ; P-3 a une réponse provisoire pour le portefeuille simulé (D-051).

## D-049 — Réponses du portefeuille : champs inconnus ignorés, réponse illisible signalée tout de suite

- **Origine.** Technique (Awa), 2026-11-28. Tranche le point d'attention de Mariam (entrée J1-M1 du journal).
- **Contexte.** Le contrat valide les réponses du portefeuille en objets stricts (`CONVENTIONS.md` §3). Si le portefeuille réel ajoute un champ à une réponse, un `OK` devient une issue inconnue (`UNKNOWN`, `INVALID_RESPONSE`) : un débit réussi serait annulé à la fermeture des mises, et **un crédit serait rejoué sans fin** alors que le joueur a été payé, sans qu'aucun rejeu puisse réussir.
- **Choix.**
  1. **Les réponses du portefeuille tolèrent les champs inconnus.** Les schémas des réponses des cinq appels (succès, refus, requête rejetée) deviennent des objets non stricts : un champ inconnu est **ignoré et retiré** de la valeur typée ; les champs connus restent obligatoires et validés comme aujourd'hui (présence, type, entier, code de la liste). **Les requêtes émises par le jeu restent strictes.**
  2. **Seul `outcome` porte l'issue.** Aucun champ que le jeu ne lit ne peut changer le sens d'une réponse : c'est écrit dans `WALLET-API.md` à l'attention du portefeuille. Le nom de chaque champ inconnu rencontré est journalisé (le nom, jamais la valeur) et compté dans une mesure, pour qu'une dérive du contrat se voie avant de compter.
  3. **Le connecteur vérifie l'écho.** Une réponse `OK` dont `txId` (ou `originalTxId`) n'est pas celui de la requête est une réponse illisible.
  4. **Une réponse illisible reste une issue inconnue**, jamais un succès ni un échec : champ obligatoire absent ou mal typé, `outcome` inconnu, code de refus inconnu, écho faux. On ne devine pas. Mais, à la différence d'un délai dépassé, le rejeu ne la guérira pas : sur un appel d'argent, `INVALID_RESPONSE` avec un statut `200` **lève une alerte dès la première occurrence**, sans attendre `creditAlertAfterMs`. Le crédit continue d'être rejoué, à intervalles croissants : un gain n'est jamais abandonné (SPEC §6).
- **Raison.** L'objet strict protège contre nos propres erreurs entre nos propres services, déployés ensemble. Face à un système que nous ne contrôlons pas, il transforme un ajout anodin en panne d'argent silencieuse. Ignorer un champ inconnu ne peut pas déplacer d'argent à tort : tout ce sur quoi le jeu s'appuie reste validé.
- **Limite.** Si le portefeuille changeait le **sens** d'une réponse par un nouveau champ (un `OK` « en attente », par exemple), le jeu ne le verrait pas. C'est pourquoi le point 2 est une exigence du contrat, et pourquoi le rapprochement quotidien reste obligatoire (SPEC §9).
- **Portée.** `CONVENTIONS.md` §3 est précisé : objets stricts pour les contrats entre nos services et pour tout ce que nous émettons ; champs inconnus ignorés pour les réponses d'un système extérieur. Le protocole client ↔ serveur reste strict dans les deux sens (client et serveur sont déployés ensemble, `PROTOCOL.md` §3).
- **Mise en œuvre.** Schémas, tests, `WALLET-API.md` §2.1 et P-11, version `1.0.0-draft.2` du contrat : Mariam (J1-CM1). Alerte, mesure, vérification de l'écho : Mariam (J2-M2, J2-M4).

## D-050 — Correspondance des refus du portefeuille vers les codes côté joueur

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande de Mariam (à Awa et Yao). Règle générale : **un code propre au portefeuille ne sort jamais vers le joueur** ; le joueur reçoit un `ErrorCode` de `@shivala/protocol`, et aucun code nouveau n'est créé pour cela.

| Appel | Réponse du portefeuille | Vu par le joueur | Côté jeu |
| --- | --- | --- | --- |
| `debit` | `REFUSED` / `INSUFFICIENT_FUNDS` | `bet.rejected`, `INSUFFICIENT_FUNDS` | Mise `CANCELLED`, aucun mouvement |
| `debit` | `REFUSED` / `PLAYER_BLOCKED` | `bet.rejected`, `PLAYER_BLOCKED` | Idem |
| `debit` | `REFUSED` / `PLAYER_NOT_FOUND` | `bet.rejected`, `INTERNAL_ERROR` | Anomalie (le joueur vient d'être authentifié par ce même portefeuille) : alerte |
| `debit` | `REFUSED` / `DEBIT_ROLLED_BACK` (débit arrivé après son annulation, D-051) | Rien : la mise a déjà été refusée | Trace ; aucun mouvement |
| `debit` | `ERROR` (`400`, `401`, `409`) | `bet.rejected`, `INTERNAL_ERROR` | Défaut d'intégration : alerte. **Ligne corrigée par D-067 (2026-11-28) :** une requête rejetée ne prouve pas que rien n'a été fait (`REPLAYED_REQUEST`, `TX_ID_CONFLICT`) ; elle se traite **comme une issue inconnue** : plus aucun débit pour cette mise, annulation envoyée et rejouée jusqu'à réponse (W-1, W-2, W-4, W-5) |
| `debit` | `UNKNOWN` jusqu'à la fermeture des mises | `bet.rejected`, `WALLET_UNAVAILABLE` | Annulation rejouée jusqu'à réponse (SPEC §6) |
| `credit` | `REFUSED` (`DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`), `ERROR` | Rien : `bet.cashed` est déjà parti, le gain est dû | Alerte immédiate ; la ligne `wallet_tx` reste non aboutie et apparaît au rapprochement ; la mise reste `CASHED` |
| `rollback` | `REFUSED` / `DEBIT_ALREADY_CREDITED` | Rien | Défaut du jeu : alerte immédiate |
| `rollback` | `REFUSED` / `DEBIT_NOT_FOUND` | Rien | Si le débit n'avait jamais eu d'issue `OK` : rien à annuler, issue enregistrée, mise marquée pour le rapprochement. Si le débit avait réussi : alerte |
| `session/validate` | `REFUSED` / `SESSION_INVALID`, `SESSION_EXPIRED` | `error`, `UNAUTHENTICATED`, puis fermeture | Le motif exact reste dans le journal de la passerelle |
| `session/validate` | `REFUSED` / `PLAYER_BLOCKED` | `error`, `PLAYER_BLOCKED`, puis fermeture | — |
| `session/validate` | `ERROR`, `UNKNOWN` | `error`, `SERVICE_UNAVAILABLE`, puis fermeture | Le client réessaie avec une attente croissante |
| `balance` | `REFUSED` / `PLAYER_NOT_FOUND`, `ERROR`, `UNKNOWN` | `balance: null` dans le message concerné | Aucun autre effet (affichage seulement) |

- **Complément du 2026-12-01 (D-081).** Depuis J2-M5, les trois refus d'un débit (`INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `PLAYER_NOT_FOUND`) sont suivis d'une **annulation de sûreté** : « aucun mouvement » reste ce que le portefeuille déclare, mais le jeu ne s'y fie plus. Le code de l'alerte d'un refus `PLAYER_NOT_FOUND` est fixé par D-080.
- **Raison de `INTERNAL_ERROR` pour `PLAYER_NOT_FOUND`.** Dire à un joueur authentifié que son compte n'existe pas serait faux et inquiétant ; `PLAYER_BLOCKED` serait une information inexacte sur son compte. C'est une incohérence entre deux réponses du portefeuille : elle se traite chez nous.
- **Mise en œuvre.** Table sous forme de données, avec un test par ligne : service de mises pour `debit`, `credit`, `rollback`, `balance` (Mariam, J2-M3 et J2-M4) ; passerelle pour `session/validate` (Yao, J3-Y1), avec les codes de fermeture WebSocket correspondants.

## D-051 — Portefeuille simulé : annulation d'un débit inconnu

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande de Mariam. **Provisoire** : la réponse du portefeuille réel est la question P-3 de `WALLET-API.md`, posée à Bet360 (Q-15).
- **Contexte.** Le jeu envoie un débit, n'obtient pas de réponse avant la fermeture des mises, refuse la mise et annule (SPEC §6). Le portefeuille peut n'avoir jamais reçu ce débit, l'avoir refusé, ou le recevoir **après** l'annulation. Un débit appliqué après son annulation prélève un joueur pour une mise qui n'existe pas, sans que le jeu puisse l'empêcher seul.
- **Choix : comportement par défaut du portefeuille simulé**, qui est aussi celui que le jeu demande au portefeuille réel.
  1. `rollback` d'un `originalTxId` inconnu, ou connu et refusé : réponse **`OK`, sans mouvement**, avec le solde courant du joueur (`playerId` de la requête, D-048). L'annulation est mémorisée.
  2. **Un débit annulé ne peut plus jamais être appliqué** : un `debit` qui arrive ensuite avec ce `txId` reçoit `REFUSED` / `DEBIT_ROLLED_BACK`, sans mouvement. Ce code est ajouté aux refus possibles de `debit`.
  3. Idempotence inchangée : le même `rollback` rejoué reçoit la même réponse ; le même débit tardif rejoué reçoit le même refus.
- **Configurable, pour les tests.** Le portefeuille réel peut répondre autrement. Le simulateur expose deux réglages, pilotés par les tests : la réponse à l'annulation d'un débit inconnu (`OK` sans effet, ou `REFUSED` / `DEBIT_NOT_FOUND`) et le sort d'un débit arrivé après son annulation (refusé, ou **appliqué**). Le service de mises doit rester juste dans le mode par défaut et dans le mode `DEBIT_NOT_FOUND` (D-050) ; dans le mode « débit tardif appliqué », il ne peut pas l'être : le test attendu est que **le rapprochement détecte et nomme l'écart** (J3-M2, J5-S3).
- **Conséquence pour le produit.** Si le portefeuille réel ne peut pas garantir le point 2, un joueur peut être débité à tort lors d'une lenteur du portefeuille, et seul le rapprochement quotidien le révèle. C'est une exigence à obtenir de l'équipe portefeuille avant la mise en ligne (note de jalon, journal).
- **Mise en œuvre.** Portefeuille simulé et ses réglages : Mariam (J2-M2). Code `DEBIT_ROLLED_BACK` dans les refus de `debit`, texte de P-3 : Mariam (J1-CM1).

## D-052 — « Manche vérifiée » exige la comparaison du point d'arrêt

- **Origine.** Technique (Awa), 2026-11-28. Statue sur l'écart EC-20 du testeur. Reproduit par Awa : avec les graines de l'exemple de `FAIRNESS.md` §5.1, une marge fausse (`--house-edge-bps 500`) et sans `--crash-point`, l'outil affiche « Résultat : manche vérifiée », un point d'arrêt de 24,01x au lieu de 24,51x, et sort avec le code 0.
- **Règle.** Vérifier une manche, c'est faire **deux** contrôles (SPEC §4) : le chaînage, **et** l'égalité entre le point d'arrêt recalculé et le point d'arrêt publié. Le mot « vérifiée », et tout signal de réussite destiné à une personne ou à un programme, sont **réservés au cas où les deux contrôles ont été faits et ont réussi**. Quand aucun point d'arrêt n'est fourni, le résultat dit ce qui a été fait : « chaînage vérifié ; point d'arrêt recalculé, non comparé ».
- **Mise en œuvre attendue** (Koffi, J2-K4 ; Inès, J4-I5).
  1. `verifyRound` rend en plus un verdict à trois valeurs : `VERIFIED` (chaînage valide et point d'arrêt comparé, conforme), `CHAIN_ONLY` (chaînage valide, rien à comparer), `FAILED` (un contrôle a échoué). Le champ `valid` garde son sens actuel (« aucun contrôle effectué n'a échoué »), pour ne pas rompre la comparaison de Seydou ; sa documentation le dit, et plus aucun texte ne s'appuie sur lui.
  2. Outil `verify-round` : sans `--crash-point`, il affiche le libellé ci-dessus et sort avec un **code propre (3)**, distinct de 0 (vérifiée), 1 (échec) et 2 (arguments invalides). Dans tous les cas il rappelle les paramètres utilisés (sel, marge, multiplicateur maximal) : un paramètre faux est la première cause d'un point d'arrêt différent.
  3. Page publique (J4-I5) : elle compare toujours au point d'arrêt publié de la manche (`round.crashed` ou l'historique) et n'écrit « vérifiée » que sur le verdict `VERIFIED` ; les paramètres sont ceux de la manche (D-039), affichés.
  4. `FAIRNESS.md` §5.1 est mis à jour avec ces libellés et ces codes.
- **Raison.** Le comportement actuel est documenté et cohérent, mais le mot couvre moins que ce que le joueur croit, sur le seul sujet où le jeu demande sa confiance.

## D-053 — Qui construit chaque message serveur → client

- **Origine.** Technique (Awa), 2026-11-28. Relevé en relisant J1-Y1 contre les contrats internes : `ARCHITECTURE.md` faisait partir `bet.accepted` à la fois de la réponse HTTP du service de mises et de la diffusion Pub/Sub. Deux chemins pour une même réponse, dont un qui peut perdre.
- **Choix.**

| Message | Construit par | Chemin |
| --- | --- | --- |
| `bet.accepted`, `bet.rejected` | **Passerelle**, à partir de la réponse HTTP de `placeBet` et du `requestId` qu'elle a reçu | Sur la connexion qui a fait la demande |
| `bet.cancelled`, `bet.cancel_rejected` | **Passerelle**, à partir de la réponse HTTP de `cancelBet` | Idem |
| `state.sync`, `history.rounds`, `error`, `session.replaced` | **Passerelle** (`PublicRoundSnapshot`, `playerState`, `recentRounds`) | Sur la connexion concernée |
| `bet.cashed` | **Service de mises**, une fois le gain enregistré | Diffusion, audience `PLAYER` |
| `feed.bet`, `feed.cashout` | **Service de mises** | Diffusion, audience `ALL` |
| `round.betting`, `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` | **Moteur** | Diffusion, audience `ALL` |
| `bet.cashout_rejected` | **Moteur** | Diffusion, audience `PLAYER` |

- **Règles.** La réponse à une demande qui a voyagé par HTTP revient par cette réponse HTTP : elle ne dépend pas d'un canal qui peut perdre, et elle n'est émise qu'une fois. Le service de mises **ne publie donc pas** `bet.accepted`, `bet.rejected`, `bet.cancelled` ni `bet.cancel_rejected`. Si la passerelle n'obtient pas de réponse exploitable, elle répond `error` / `SERVICE_UNAVAILABLE` et le client rejoue avec le même `requestId` (idempotence de l'API interne). Ce qui part par la diffusion peut se perdre : `state.sync` le rattrape à la reconnexion, et le chemin d'argent correspondant est durable (D-014).
- **Les noms.** Qui construit un message client fait le renommage depuis les noms internes (`autoCashoutCents` → `autoCashout`, `crashPointCents` → `crashPoint`, `closesAtMs` → `closesAt` : D-045), sans calcul, et valide le message contre son schéma avant de l'émettre.
- **Mise en œuvre.** Mariam (J2-M3, J2-M4, J3-M1), Koffi (J2-K3), Yao (J3-Y1, J3-Y2). `ARCHITECTURE.md` §3, §4 et §8.8 sont alignés.

## D-054 — Une mise refusée ou annulée libère son emplacement

- **Origine.** Produit (Oumarou Sabaly), 2026-11-28, fin de journée. Répond à Q-17 et à l'écart EC-24 du testeur.
- **Choix.** Une mise **refusée** (débit refusé, portefeuille sans réponse à la fermeture, arrivée trop tard) ou **annulée** par le joueur **ne garde pas son emplacement**. Le joueur peut remiser aussitôt dans le même emplacement de la même manche, tant que les mises sont ouvertes.
- **Conséquence sur SPEC §7.** Les deux cas aboutissent au statut `CANCELLED`, et à lui seul. La contrainte d'unicité (`round_id`, `player_id`, `slot`) ne porte donc plus sur toutes les lignes de `bets`, mais **sur les lignes dont le statut n'est pas `CANCELLED`** : c'est un index unique partiel. `SLOT_HOLDING_BET_STATUSES` (`PENDING`, `ACTIVE`, `CASHED`, `LOST`, `REFUNDED`) et `holdsSlot` le disent en données dans `@shivala/protocol`. La règle « deux mises au plus par manche et par joueur » (SPEC §5) reste vraie à tout instant ; ce qui change, c'est qu'un emplacement peut avoir porté plusieurs lignes dans une manche, dont une seule au plus n'est pas `CANCELLED`.
- **Pour Mariam (J2-M1, J2-M3) — règles précises.**
  1. **Index.** Unicité de (`round_id`, `player_id`, `slot`) restreinte aux lignes dont `status <> 'CANCELLED'`. L'unicité de `request_id` et celle de `tx_id` ne changent pas.
  2. **Instant de libération.** L'emplacement est libre à la validation de la transaction qui passe la ligne à `CANCELLED`, pas avant. Pendant qu'une annulation attend la réponse du moteur, la mise est encore `ACTIVE` et occupe l'emplacement : une nouvelle demande reçoit `SLOT_TAKEN`.
  3. **Une nouvelle mise est une mise neuve** : nouveau `requestId` (le client en génère un), nouveau `betId`, donc nouveaux `txId`. Rejouer l'ancien `requestId` rend l'ancienne réponse et ne crée rien.
  4. **Le service n'attend pas la fin de l'annulation précédente** pour accepter la nouvelle demande : un portefeuille lent ne doit pas bloquer l'emplacement. Si le remboursement de la première mise n'est pas encore revenu, le nouveau débit peut être refusé `INSUFFICIENT_FUNDS` : c'est une réponse normale, le joueur réessaie.
  5. **`REFUNDED` garde l'emplacement** : la manche est invalidée, plus personne n'y mise.
  6. **Plafond par manche (D-061).** L'exposition d'une mise passée à `CANCELLED` est retirée du compteur de la manche dans la même transaction.
  7. **Les lignes `CANCELLED` ne sont jamais supprimées** (D-027). L'état d'un joueur rendu à la passerelle (`playerState`) ne liste que les mises qui occupent un emplacement : au plus une par manche et par emplacement (contrôlé par le schéma).
- **Pour Koffi (J2-K2).** Le registre du moteur est indexé par `betId`. Il n'impose **aucune** unicité par joueur et emplacement : après `engine.bet_unregistered`, une autre mise du même joueur sur le même emplacement s'inscrit normalement.
- **Pour Yao et Inès.** `SLOT_TAKEN` signifie « une mise en attente ou en jeu occupe cet emplacement ». Après `bet.rejected` ou `bet.cancelled`, le panneau redevient libre ; le client envoie la nouvelle mise avec un nouveau `requestId` (J2-Y1 pour le texte de `PROTOCOL.md`, J4-I4 pour le panneau).
- **Risque accepté.** Chaque tentative coûte un débit et une annulation au portefeuille. Le seul frein est la limite de demandes par seconde (SPEC §8) ; le nombre de mises annulées par joueur et par manche devient une mesure (J3-M1), et un compte qui en abuse relève de la détection (J3-M3).
- **Validation attendue (J2-M1, J2-M3, J2-S1).** Mise refusée pour solde insuffisant puis nouvelle mise sur le même emplacement : acceptée. Mise annulée puis nouvelle mise : acceptée, deux lignes en base dont une `CANCELLED`. Nouvelle mise pendant que l'annulation attend le moteur : `SLOT_TAKEN`. Deux nouvelles mises simultanées sur un emplacement libéré : une seule acceptée. Mise `ACTIVE` puis seconde mise sur l'emplacement : `SLOT_TAKEN`, comme avant.

## D-055 — Préavis de 24 heures pour tout changement de la marge ou du multiplicateur maximal

- **Origine.** Produit (Oumarou Sabaly), 2026-11-28, fin de journée. Ferme le reste de Q-14 et la première moitié de l'écart EC-33. Complète D-039.
- **Choix.** Tout changement de `houseEdgeBps` ou de `maxMultiplierCents` est **annoncé publiquement et ne s'applique au plus tôt que 24 heures après son annonce**. Le préavis est **imposé par la machine** : une valeur ne peut pas entrer en vigueur plus tôt, quelle que soit la personne qui l'insère.
- **Règles.**
  1. **Durée.** `DRAW_PARAMETER_NOTICE_MS` = 86 400 000 ms. C'est une **constante du code**, pas une clé de `game_config` : qui peut changer la configuration ne peut pas raccourcir le préavis. La modifier demande une décision produit et une version du logiciel.
  2. **Clés concernées.** Les deux paramètres du tirage, et eux seuls (`NOTICE_BOUND_GAME_CONFIG_KEYS`). Les autres clés gardent la règle de D-015 : applicables à la prochaine manche.
  3. **Deux instants par ligne.** L'**annonce** est l'instant d'insertion de la ligne dans `game_config`, pris par la base elle-même (`created_at`, horloge de PostgreSQL, non fournie par celui qui insère). L'**entrée en vigueur** est `valid_from`. Règle : `valid_from ≥ created_at + 24 h`. Une manche créée avant `valid_from` utilise l'ancienne valeur (D-039, D-030 inchangées).
  4. **Première valeur.** La toute première ligne d'une clé n'est pas un changement : elle n'a pas de préavis. Aucune manche ne peut exister avant elle, puisque la configuration doit être complète.
  5. **Pas de retrait.** Une annonce ne se retire pas (`game_config` est en ajout seul). Une erreur se corrige par une nouvelle annonce, soumise elle aussi au préavis. Si la valeur annoncée par erreur est dangereuse, l'exploitation suspend le jeu avant son entrée en vigueur (procédure : `RUNBOOK.md`, J5-M1).
  6. **Deux lignes de la même clé ne peuvent pas avoir le même `valid_from`.**
- **Qui l'impose (trois niveaux, chacun testable).**
  1. **La base** (Mariam, J2-M1) : un déclencheur fixe `created_at` et refuse l'insertion d'une ligne de l'une des deux clés si une ligne antérieure existe pour cette clé et si `valid_from < created_at + 24 h`.
  2. **Le service de mises** (Mariam, J2-M5) : à chaque lecture, il recontrôle la règle sur les lignes des deux clés. Une ligne non conforme (base modifiée hors déclencheur) n'est **jamais** appliquée : alerte `DRAW_PARAMETER_NOTICE_VIOLATED`, la valeur précédente reste en vigueur. Il compare `valid_from` à l'horloge de la base, pas à la sienne.
  3. **Le contrat** (Awa, fait) : `drawParameterChangeSchema` refuse un changement dont l'entrée en vigueur précède l'annonce de moins de 24 h ; un tel changement ne peut être ni publié ni transmis.
- **Annonce publique.** Dès l'insertion, le changement est consultable par les joueurs : valeurs en vigueur, changements à venir avec leurs deux instants, changements passés. Source : route `drawParameterSchedule` de l'API interne des mises (contrat écrit). Message vers le client : proposition de Yao (J2-Y1). Affichage : page de vérification (Inès, J4-I5). Chaque insertion est aussi tracée dans `audit_log` (J2-M5).
- **Ce que la décision ne ferme pas.** L'opérateur connaît les graines à venir et la durée de chaque manche s'en déduit : il peut en théorie viser, 24 heures à l'avance, la manche qui se jouera à l'instant d'entrée en vigueur. Le préavis rend la manœuvre visible un jour avant, il ne la rend pas impossible. Recommandation soumise au décideur (journal, Q-19) : limiter la fréquence des changements.
- **Pour les tests** (Mariam, Seydou). Les essais d'un changement « appliqué à la manche suivante » se font sur une clé non soumise au préavis (`minBet`, par exemple). Pour les deux clés soumises, on teste le refus du déclencheur, le recontrôle du service avec une horloge de base simulée, et l'application à l'instant exact.

## D-056 — Journal public des manches invalidées

- **Origine.** Produit (Oumarou Sabaly), 2026-11-28, fin de journée. Répond à Q-16 (numérotation de Seydou) et à la seconde moitié de l'écart EC-33.
- **Contexte.** L'opérateur connaît les graines. Une manche peut être invalidée une fois les mises connues ; sa graine est révélée, elle reste « vérifiable », et une manche coûteuse a été évitée. Rien ne permettait à un joueur de voir combien de manches sont invalidées, lesquelles, ni pourquoi.
- **Choix.** Les manches invalidées sont inscrites dans un **journal public, consultable par les joueurs** : pour chacune, la manche, le **motif** et la **graine révélée**.
- **Contenu d'une entrée** (`voidedRoundViewSchema`) : `roundId`, `chainIndex`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `reason` (`ENGINE_FAILOVER` ou `ENGINE_ABORT`), `voidedInState` (`BETTING` ou `RUNNING`), `voidedAtMs`, `seed`, `crashPointCents` (le point d'arrêt que la manche aurait eu, recalculable par le joueur). Avec la liste : le **nombre total de manches enregistrées et le nombre de manches invalidées** depuis la mise en service de la chaîne, pour que la proportion soit publique elle aussi.
- **Règles.**
  1. **Complet et permanent.** Le journal n'est pas limité aux dernières manches : il se lit par pages de 50, de la plus récente à la plus ancienne. Une entrée n'est jamais retirée.
  2. **Une manche y entre à l'enregistrement de son invalidation** (`engine.round_voided` appliqué par le service de mises), jamais avant : le journal ne peut rien révéler d'une manche en cours.
  3. **Aucune commande d'invalidation n'existe.** Une manche n'est invalidée que par le moteur, pour l'un des deux motifs de `ROUND_VOID_REASONS`. Arrêter volontairement le moteur produit une invalidation de motif `ENGINE_FAILOVER`, inscrite comme les autres. Si une invalidation décidée par une personne devait un jour exister, elle aurait son propre motif, publié : c'est une décision produit.
  4. **`chainIndex` est publié** pour que quiconque puisse contrôler qu'aucune manche ne manque : les indices des manches de l'historique et du journal se suivent sans trou.
  5. **Chaque invalidation lève l'alerte `ROUND_VOIDED`** et laisse une ligne dans `audit_log`. La mesure « manches invalidées » (nombre, proportion glissante) est exposée ; son seuil d'alerte se fixe après les essais de pannes (J5-S2).
- **Mise en œuvre.** Contrat interne : route `voidedRounds` (`POST /internal/v1/rounds/voided`), fait (Awa). Colonnes de `rounds` (motif, état d'invalidation, indice de chaîne) et index : Mariam (J2-M1). Route : Mariam (J3-M1). Message vers le client, et motif dans `round.voided` : proposition de Yao (J2-Y1). Page publique : Inès (J4-I5). Alerte et mesure : Mariam (J2-M4, J3-M1).
- **Limite.** Le journal rend une invalidation choisie visible et dénombrable ; il ne l'empêche pas. Le motif publié est celui que le moteur déclare.

## D-057 — Contrat portefeuille transmis ; débit sans issue à la fermeture : comportement en attendant la réponse à P-3

- **Origine.** Produit, 2026-11-28, pour la transmission ; technique (Awa), pour le comportement d'attente. Répond à Q-15 et à l'écart bloquant EC-21. Complète D-035, D-050, D-051.
- **Fait produit.** `docs/WALLET-API.md` est **transmis ce jour à l'équipe du portefeuille Bet360**. La réponse à la question **P-3** (un débit arrivé après son annulation peut-il encore être appliqué ?) est attendue d'elle. À confirmer par le décideur : la version transmise. Sur la branche d'intégration le contrat est encore `1.0.0-draft.1` ; la version `1.0.0-draft.2` (J1-CM1, en cours) ajoute `playerId` à l'annulation et le refus `DEBIT_ROLLED_BACK` : si c'est la première qui est partie, la seconde doit suivre dès son intégration.
- **Ce que le système fait de son côté, quelle que soit la réponse.** Règles numérotées, à tester une à une (J2-M3, J2-S1).
  - **W-1 — Plus aucun débit après la fermeture.** Pour une mise donnée, le service de mises ne lance aucune tentative de débit, première ou rejouée, après avoir appliqué `engine.round_started` de sa manche, ni après le premier envoi de l'annulation.
  - **W-2 — L'annulation attend la fin locale du débit.** Le `rollback` n'est envoyé qu'une fois terminée, de notre côté, toute tentative de débit en cours : réponse reçue, erreur, ou délai dépassé avec la connexion fermée par le connecteur. L'attente est bornée par le délai d'un appel de débit. Cela ne supprime pas le débit « encore en route » chez le portefeuille ; cela réduit la fenêtre à ce que nous ne maîtrisons pas.
  - **W-3 — Le joueur est refusé tout de suite** (`bet.rejected`, `WALLET_UNAVAILABLE`) à la fermeture, sans attendre l'annulation. Le texte affiché ne promet pas « rien n'est débité » : il dit que la mise est refusée et que tout prélèvement est annulé (correction de `PROTOCOL.md` §5.10 : Yao, J1-CY2).
  - **W-4 — L'annulation est rejouée jusqu'à une réponse définitive** (`OK` ou `REFUSED`), sans limite de temps. La ligne `wallet_tx` du débit garde un statut « issue jamais connue », distinct de « abouti » et de « refusé ».
  - **W-5 — Chaque cas est tracé et signalé.** Une ligne `audit_log` (mise, joueur, `txId`, montant), l'alerte `DEBIT_CANCELLED_UNRESOLVED` **dès la première occurrence**, et l'inscription de la mise sur la **liste des débits à surveiller** (une requête sur `wallet_tx`). Une mise n'en sort que lorsque le rapprochement a constaté que le portefeuille n'a aucun débit net pour ce `txId`.
  - **W-6 — Le jeu ne répare pas seul.** Il ne renvoie jamais le débit « pour voir », et n'émet aucun crédit de compensation : SPEC §6 ne prévoit pas ce mouvement. Un débit appliqué à tort, constaté au rapprochement, lève l'alerte `LATE_DEBIT_REPORTED` et se traite par la procédure de `RUNBOOK.md` (J5-M1).
- **Portefeuille simulé (Mariam, J2-M2).** Inchangé par rapport à D-051 : par défaut, l'annulation d'un débit inconnu réussit sans mouvement et rend ce débit définitivement refusable (`DEBIT_ROLLED_BACK`) ; deux réglages simulent un portefeuille moins protecteur. Ajout : le simulateur sait **retenir une requête de débit et la délivrer après l'annulation**, pour prouver W-1, W-2 et le comportement du mode par défaut.
- **Ce qui dépend de la réponse de l'équipe portefeuille.**

| Réponse à P-3 | Conséquence |
| --- | --- |
| A. Un débit annulé n'est plus jamais appliqué (comportement demandé) | Le dispositif ci-dessus devient définitif. La liste de surveillance reste, comme contrôle |
| B. L'annulation d'un débit inconnu est refusée ou sans mémoire, mais le portefeuille peut offrir autre chose | Nous demandons l'un de ces deux moyens, par ordre de préférence : un **débit à échéance** (la requête porte une heure limite au-delà de laquelle le portefeuille la refuse), ou une **lecture de l'état d'un `txId`**. Changement de contrat (version `1.0.0-draft.3`, Mariam), puis du connecteur |
| C. Aucune garantie possible | **Décision produit avant la mise en ligne** : un joueur peut être prélevé à tort lors d'une lenteur du portefeuille. Il faut alors un rapprochement ciblé de la liste de surveillance à courte échéance et une procédure de remboursement chez Bet360. L'équipe ne recommande pas d'ouvrir dans cet état sans cette procédure |

- **Statut.** EC-21 n'est plus bloquant pour J2-M2 ni J2-M3 : le comportement de notre côté et celui du simulateur sont fixés. Il **reste bloquant pour la mise en ligne** tant que P-3 n'a pas de réponse.

## D-058 — Les événements du moteur sont appliqués dans l'ordre de leur numéro, et dans aucun autre

- **Origine.** Technique (Awa), 2026-11-28. Ferme l'écart bloquant EC-22. Remplace la règle « tolérance au désordre » d'`ARCHITECTURE.md` §8.2.
- **Contexte.** L'ancienne règle laissait un service de mises répliqué consommer les événements du moteur dans le désordre en s'appuyant sur le statut des mises : un événement visant une mise dans un statut définitif était « acquitté et ignoré ». Seydou l'a exécutée : l'arrêt consommé avant une décision d'encaissement perd le gain ; le départ consommé avant une inscription rembourse une mise que le moteur fait jouer.
- **Choix.** Le moteur numérote ses événements : chaque événement de `engine-events` porte `seq`, entier qui vaut 1 pour le premier événement jamais écrit puis augmente de 1, sans trou, d'une manche à l'autre et d'un moteur à l'autre. **Le service de mises applique l'événement `seq = dernier appliqué + 1`, et aucun autre.** L'ordre d'arrivée, le nombre de répliques et les redistributions n'ont plus d'effet sur le résultat.
- **Invariants** (détail, table des effets et mise en œuvre : `ARCHITECTURE.md` §8.9 ; code : `packages/protocol/src/internal/event-order.ts`).
  - **O-1.** Chaque événement du moteur est appliqué exactement une fois, dans l'ordre croissant de `seq`.
  - **O-2.** L'effet d'un événement et l'avancée du curseur (`dernier seq appliqué`) sont dans **une seule transaction** de base, sous un verrou qui sérialise les répliques.
  - **O-3.** Un événement en avance (`seq` > curseur + 1) n'a aucun effet et **n'est pas acquitté** : il est relu. Il n'est jamais écarté ni appliqué hors tour.
  - **O-4.** « Acquitté et ignoré » n'existe que pour un doublon (`seq` ≤ curseur, même `eventId`) et pour un événement d'un moteur destitué (D-059). **Jamais à cause du statut d'une mise.**
  - **O-5.** Une décision d'encaissement est toujours appliquée avant l'arrêt ou l'invalidation de sa manche : une mise ne devient ni `LOST` ni `REFUNDED` tant qu'un événement de `seq` inférieur n'est pas appliqué. **Aucun ordre d'arrivée ne peut perdre un gain.**
  - **O-6.** `engine.round_started` ne touche que les mises jamais soumises au moteur. Une mise soumise (`bets.bet_placed` écrit) attend la réponse du moteur, qui porte un `seq` inférieur à celui du départ si la mise joue. **Aucun ordre d'arrivée ne peut rembourser une mise que le moteur fait jouer.**
  - **O-7.** Après avoir appliqué `engine.round_started` ou `engine.round_voided` d'une manche, le service de mises n'écrit plus aucun `bets.bet_placed` pour elle. Soumettre une mise et appliquer ces événements se font sous le même verrou.
  - **O-8.** L'effet d'un événement sur une mise est donné par la table `ENGINE_EVENT_BET_EFFECTS` (événement × état de la mise). Une case « anomalie » ne perd rien : la mise n'est pas touchée, l'événement est conservé en entier, le curseur avance, l'alerte `ENGINE_EVENT_ANOMALY` part ; une décision d'encaissement dans ce cas est gardée comme **gain en litige**.
  - **O-9.** Un événement manquant plus longtemps qu'un seuil (à fixer en J2-M4) lève `ENGINE_EVENT_GAP` : le traitement s'arrête à cet endroit, il ne saute pas l'événement.
- **Ce que le moteur garantit en retour** (Koffi, J2-K3). `seq` est contigu et suit l'ordre d'écriture dans le flux : l'écriture d'un événement et l'avancée de `REDIS_KEYS.engineEventCursor` sont une seule opération atomique, qui échoue si le curseur n'est pas à `seq − 1`. Les réponses à `bets.bet_placed` gardent la règle de D-035 : exactement une par mise, et une inscription n'est écrite qu'avant `engine.round_started`.
- **Mode de lecture (demandé à Mariam en J2-M4).** Il devient un choix de performance et non plus de sûreté : lecteur unique, ou répliques qui lisent toutes et dont une seule applique à la fois. La vérité de « déjà traité » est le curseur en base, pas l'accusé de réception Redis. Recommandation : toutes les répliques lisent le flux à partir du curseur ; un lot d'événements consécutifs peut être appliqué dans une seule transaction.
- **Preuve.** `event-order.test.ts` (`@shivala/protocol`) : la règle et la table, exécutées par un modèle sur 500 manches générées, chacune livrée dans 4 ordres aléatoires avec doublons : même résultat que l'ordre du moteur, zéro anomalie ; et les deux scénarios de EC-22, un par un. C'est une preuve de la **règle**, pas du futur code de J2-M4.

## D-059 — Époque du moteur dans ses événements

- **Origine.** Technique (Awa), 2026-11-28. Statue sur l'écart EC-32, avant J2-K3.
- **Contexte.** Après une bascule, un ancien moteur encore vivant (pause longue, verrou perdu) pouvait continuer d'écrire dans le flux : décision d'encaissement après l'invalidation, arrêt d'une manche déjà invalidée. Rien dans un événement ne disait quel moteur l'avait écrit.
- **Choix.**
  - **E-1.** L'**époque** d'un moteur est un entier tiré d'un compteur Redis (`REDIS_KEYS.engineEpoch`), **incrémenté à chaque prise du verrou de moteur actif**. Elle identifie une période d'activité, pas un processus : un moteur qui perd puis reprend le verrou change d'époque.
  - **E-2.** Chaque événement de `engine-events` porte `engineEpoch`. Les `eventId` ne changent pas : ils désignent un fait, pas son auteur.
  - **E-3.** **Écriture conditionnelle.** Toute écriture durable du moteur (événement, curseur de chaîne, état public de la manche) est une opération atomique qui vérifie que `REDIS_KEYS.engineEpoch` vaut encore sa propre époque. Un moteur destitué ne peut plus rien écrire : c'est la garantie principale.
  - **E-4.** **Reprise.** Le moteur qui prend le verrou lit `REDIS_KEYS.engineEventCursor` et continue la numérotation à `lastSeq + 1`. Son premier événement sur la manche interrompue est `engine.round_voided` (ou `engine.round_settled` si elle était déjà arrêtée).
  - **E-5.** **Contrôle à la lecture, en second rempart.** Le service de mises garde l'époque du dernier événement appliqué. Un événement d'époque inférieure à une position non encore appliquée est `STALE` : acquitté, sans effet, alerte `STALE_ENGINE_EPOCH`. Une position déjà appliquée réclamée par une époque supérieure est `CONFLICT` : rien n'est appliqué, alerte `ENGINE_SEQUENCE_CONFLICT`, une personne décide (`RUNBOOK.md`). Ce second cas suppose que Redis a perdu des données.
- **Ce que l'époque ne couvre pas.** Les messages de diffusion (Pub/Sub) d'un moteur destitué ne sont pas filtrés : un joueur peut voir un message `round.*` périmé, corrigé au `state.sync` suivant. Aucun argent n'en dépend. Le garde-fou de D-030 (refus d'un indice de chaîne déjà enregistré) reste.
- **Mise en œuvre.** Contrat : fait (`engineEpoch` et `seq` dans les dix événements du moteur, `engineEventCursorSchema`, deux clés Redis). Écriture conditionnelle, époque et reprise : Koffi (J2-K3 pour l'écriture et le curseur, J3-K1 pour le verrou et la bascule, qui n'a donc plus de contrat à changer). Contrôle à la lecture : Mariam (J2-M4).

## D-060 — Une décision du moteur est recoupée avant tout mouvement d'argent ; cloisonnement interne

- **Origine.** Technique (Awa), 2026-11-28. Statue sur l'écart EC-30.
- **Recoupement (Mariam, J2-M4).** Le service de mises ne refait pas la décision d'encaissement — il ne connaît pas le point d'arrêt —, mais il vérifie, avant d'écrire le gain, tout ce qu'il sait :
  1. `playerId` de l'événement = propriétaire de la mise ;
  2. `multiplierCents` ≤ `maxMultiplierCents` de la manche ;
  3. nature `AUTO` : `multiplierCents` = cible de la mise ; `MAX_PAYOUT` : = `forcedCashoutCents` de la mise ; `MAX_MULTIPLIER` : = `maxMultiplierCents` de la manche ;
  4. nature `MANUAL` : `requestId` présent ; `multiplierCents` ne dépasse ni la cible automatique de la mise, si elle en a une, ni `forcedCashoutCents` ; pour les trois autres natures, `requestId` vaut `null` ;
  5. la manche de l'événement est celle de la mise, et elle a démarré (`engine.round_started` appliqué).
- **Si un contrôle échoue.** Aucun mouvement d'argent. L'événement est conservé comme **gain en litige**, l'alerte `ENGINE_DECISION_REJECTED` part aussitôt, le curseur avance (O-8), la mise suit le sort de la manche. Une décision fausse est le signe d'un moteur défaillant ou d'une écriture étrangère dans le flux : une personne tranche, le jeu ne paie pas seul.
- **Le gain reste plafonné** par `maxPayoutPerBet` (D-032), en dernier rempart.
- **Cloisonnement, avant la mise en ligne.**
  1. **Redis** : un compte par service, droits limités à ses canaux (le moteur écrit `engine-events` et lit les deux autres flux ; le service de mises l'inverse ; la passerelle n'écrit que `engine-commands` et lit la diffusion et l'état public). Fichier de droits dans la configuration d'infrastructure : Awa (J3-A1).
  2. **API interne des mises et connecteur** : chaque appel entre services est authentifié (secret partagé signé, même mécanisme que la signature du portefeuille, ou TLS mutuel) : Yao et Mariam (J3-Y1, J3-M1), choix consigné à la clôture de J3.
  3. Seydou vérifie les deux en J3-S2 (écriture étrangère dans un flux, appel non authentifié à l'API interne : refusés).

## D-061 — Plafond par manche : un seul arbitre, la base

- **Origine.** Technique (Awa), 2026-11-28. Statue sur l'écart EC-40.
- **Choix.** L'exposition d'une manche est un **compteur en base**, lié à la manche. Accepter une mise, c'est, dans la transaction qui insère la ligne `PENDING`, augmenter ce compteur de l'exposition de la mise (D-031) **par une mise à jour conditionnelle** (« augmenter seulement si le total reste inférieur ou égal à `maxRoundExposure` »). Si la mise à jour ne touche aucune ligne, la mise est refusée `ROUND_EXPOSURE_EXCEEDED`. Deux répliques ne peuvent donc pas dépasser le plafond ensemble. Le compteur diminue quand une mise passe à `CANCELLED` (D-054), dans la même transaction.
- **Écarté.** Faire arbitrer le moteur : il ne manipule aucun montant autre que la mise et les seuils (§8.4), et un refus après débit coûterait un débit et une annulation par mise refusée.
- **Mise en œuvre.** Colonne ou table dédiée (au choix de Mariam, pour ne pas mettre en concurrence le placement des mises et l'application des événements) : J2-M1. Logique : J2-M3. Test de concurrence (N placements simultanés au bord du plafond, total jamais dépassé) : Seydou, J2-S1.

## D-062 — Précisions issues de la vérification des contrats (EC-26, EC-27, EC-28, EC-29, EC-39, EC-41, EC-42)

- **Origine.** Technique (Awa), 2026-11-28. Une décision par point, regroupées parce qu'aucune ne change un schéma.
- **Identifiant de manche (EC-26).** `roundId` ne dérive **jamais** de la graine, de son empreinte, du HMAC ni du point d'arrêt : il vient d'un compteur ou d'un tirage aléatoire indépendant de la chaîne. Même règle pour tout identifiant fabriqué par le moteur. Et le moteur ne crée, n'écrit ni n'annonce la manche suivante avant d'avoir révélé la graine de la manche courante, puisque l'empreinte de l'une est la graine de l'autre. Koffi (J2-K1) ; contrôle par l'oracle de Seydou (J2-S1).
- **Encaissement confirmé jamais vu (EC-27).** Deux parts. (1) *Reconnexion après la fin de la manche* : `playerState` rend désormais les mises du joueur dans la manche en cours **et dans la dernière manche terminée** ; le contrat interne le dit, à Yao de le porter dans `state.sync` (J2-Y1). (2) *`bet.cashed` perdu par un joueur resté connecté* : proposition demandée à Yao dans J2-Y1, avec cette contrainte : à `round.crashed`, le client n'affiche pas « perdue » une mise dont il n'a pas reçu le résultat personnel ; il doit pouvoir le demander ou le recevoir sans se reconnecter.
- **`bet.cancel` sans `requestId` (EC-28).** Exception **voulue** à SPEC §1 : la mise est la clé d'idempotence (une annulation au plus par mise, `txId` dérivé). Réponse à un rejeu : une fois l'annulation du joueur réussie, **tout rejeu répond `ACCEPTED` avec la même mise** et n'émet aucune seconde annulation ; un refus, lui, n'est pas mémorisé : il reflète l'état de la mise à chaque appel. Une mise `CANCELLED` pour une autre raison répond `BET_NOT_ACTIVE`.
- **Portée d'un `requestId` (EC-29).** Unicité **globale** de `bets.request_id`, comme l'écrit SPEC §7. Un `requestId` déjà utilisé par un autre joueur reçoit `REQUEST_ID_CONFLICT`, sans aucune information sur l'autre demande. Le client tire ses identifiants d'un générateur cryptographique (UUID version 4 : Inès, J4-I2), ce qui rend le sondage ou le blocage de l'identifiant d'autrui impraticable. **`REQUEST_ID_CONFLICT` ne concerne pas `bet.cashout`** : la clé d'un encaissement est la mise (une décision par mise, D-036), son `requestId` est tracé dans la décision mais n'est pas soumis à l'unicité. `PROTOCOL.md` §2.3 est à corriger (Yao, J1-CY2) ; `CashoutRejectionCode` ne change pas.
- **Crédit refusé pour de bon (EC-39, second cas).** Un refus est une réponse définitive, que le rejeu du même `txId` redonnera : le service **cesse de rejouer** un crédit refusé (`REFUSED`), à la différence d'un crédit sans réponse ou illisible, qu'il rejoue toujours (D-049). La ligne `wallet_tx` prend le statut « refusé par le portefeuille », la mise reste `CASHED`, l'alerte `WALLET_MOVEMENT_REFUSED` part, la ligne figure au rapprochement. Le gain est dû : son versement passe par une procédure humaine chez Bet360 (`RUNBOOK.md`, J5-M1 ; question Q-20). Le premier cas (champ inconnu dans une réponse) est fermé par D-049.
- **Décision `MAX_MULTIPLIER` et secret du point d'arrêt (EC-41, point 3).** Exception consignée à SPEC §3 : quand la course atteint le multiplicateur maximal, les décisions d'encaissement d'office précèdent `engine.round_crashed` dans le flux. Le service de mises apprend donc, à l'instant où la manche s'arrête, qu'elle s'arrête au maximum. L'information n'a aucune avance exploitable et ne sort pas du service avant `round.crashed`.
- **Solde de `bet.cashed` (EC-42).** `balance` est **le dernier solde rendu par le portefeuille** que le service de mises connaît pour ce joueur, ou `null`. Le jeu n'y ajoute jamais un gain pas encore crédité : il ne tient et ne calcule aucun solde (SPEC §6). Le solde après crédit arrive par le message que J2-Y1 doit proposer. L'exemple de `PROTOCOL.md` §5.11 est à corriger (Yao, J1-CY2).

## D-063 — Le préavis de 24 heures s'étend au gain maximal par mise, à la mise maximale et au plafond par manche

- **Origine.** Produit (Oumarou Sabaly), 2026-11-28 au soir. Répond à Q-21 et à l'écart EC-45 du testeur. Étend D-055, dont toutes les règles restent en vigueur.
- **Contexte.** L'opérateur connaît les graines à venir. D-055 ne liait que `houseEdgeBps` et `maxMultiplierCents`. Baisser `maxPayoutPerBet` pour une manche choisie force l'encaissement d'office des grosses mises à un petit multiplicateur ; baisser `maxBet` ou `maxRoundExposure` écarte les joueurs de cette manche. C'est l'effet d'une baisse du multiplicateur maximal, obtenu sans préavis.
- **Choix du décideur.** Le préavis de 24 heures s'étend à `maxPayoutPerBet`, `maxBet` et `maxRoundExposure`, c'est-à-dire à tout réglage qui permettrait d'obtenir le même effet qu'un changement de marge ou de multiplicateur maximal.
- **Règles.**
  1. **Cinq clés liées**, et elles seules : `houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` (`NOTICE_BOUND_GAME_CONFIG_KEYS`). Le déclencheur de la base (J2-M1) et le recontrôle du service de mises (J2-M5) s'appliquent à cette liste, lue dans `@shivala/protocol`, jamais recopiée.
  2. **Dans les deux sens.** Une hausse comme une baisse est soumise au préavis : la règle ne dépend pas de la valeur.
  3. **Mêmes règles que D-055** pour le reste : durée constante du code, annonce datée par la base, première valeur d'une clé sans préavis, pas de retrait, pas deux lignes d'une clé au même instant d'entrée en vigueur, alerte `DRAW_PARAMETER_NOTICE_VIOLATED` et valeur précédente conservée si une ligne non conforme est trouvée.
  4. **Publication.** Un préavis que personne ne peut lire ne protège personne. La route `drawParameterSchedule` rend, en plus des deux paramètres du tirage, les trois limites en vigueur (`currentLimits`) et les changements annoncés des cinq clés. **`maxRoundExposure` devient public par cette route, et par elle seule** ; `publicConfig` d'une manche ne change pas (D-046). Message vers le client et affichage : proposition de Yao (J2-Y1), page d'Inès (J4-I5).
  5. **Cohérence entre deux clés.** `maxBet ≤ maxPayoutPerBet` et `minBet ≤ maxBet` doivent rester vrais à chaque instant futur : une configuration complète incohérente ne valide pas (`gameConfigSchema`) et le service de mises ne la publie pas : il garde la précédente et le signale. La procédure d'insertion annonce donc ensemble les changements qui dépendent l'un de l'autre (`RUNBOOK.md`, J5-M1).
- **Conséquence à connaître.** Le plafond par manche et la mise maximale ne sont plus des leviers d'urgence : pour réduire le risque en moins de 24 heures, l'exploitation n'a plus que la suspension du jeu (D-055, règle 5). C'est le prix de la règle ; le décideur en est informé dans l'entrée de journal.
- **Ce que la décision ne tranche pas.**
  - **Q-19** (limiter la fréquence des changements) **reste ouverte** : elle n'est pas décidée.
  - **Q-22 (nouvelle)** : le principe énoncé (« tout réglage qui permettrait le même effet ») couvre-t-il aussi `minBet` (le relever jusqu'à `maxBet` écarte les petites mises), `bettingDurationMs` (réduite à presque rien, personne ne mise) et `slotsPerPlayer` ? L'équipe n'a lié **que les trois clés nommées** : étendre une règle produit n'est pas son rôle. Recommandation dans le journal.
- **Tests.** Les essais d'un changement « appliqué à la manche suivante » se font désormais sur `minBet` ou `bettingDurationMs` ; plus sur `maxBet`.
- **Mise en œuvre.** Contrat : fait (Awa). Déclencheur étendu aux cinq clés : Mariam (J2-M1 ; si la tâche est rendue avec deux clés, complément dans J2-M5). Recontrôle et publication : Mariam (J2-M5, J3-M1). Proposition client : Yao (J2-Y1).

## D-064 — Soumission d'une mise au moteur : la marque en base d'abord, l'événement ensuite

- **Origine.** Technique (Awa), 2026-11-28. Lève la réserve 1 du testeur (écart EC-44). Précise D-058 (O-6, O-7) et `ARCHITECTURE.md` §8.3.
- **Contexte.** Soumettre une mise, c'est deux écritures qu'aucune transaction ne réunit : la marque « soumise » en base et l'événement `bets.bet_placed` dans le flux Redis. Seydou a exécuté les deux ordres sur la table des effets. Flux d'abord, arrêt avant la marque : le moteur fait jouer une mise que le service rembourse au départ, et son gain finit « en litige ». Marque d'abord, arrêt avant le flux : aucun mouvement faux, mais la mise reste `PENDING` et la manche ne se clôt pas.
- **Choix.** **La marque d'abord, l'événement ensuite, et l'événement est réémis tant que le moteur n'a pas répondu.** La marque en base tient lieu de boîte d'envoi : c'est elle, et non l'accusé de Redis, qui dit qu'un `bets.bet_placed` est dû. L'ordre est dans le contrat (`BET_SUBMISSION_WRITE_ORDER`, `owesBetPlacedEvent`).
- **Règles** (numérotées pour J2-M3 et J2-S1).
  - **S-1 — La marque.** Dans **une transaction de base, sous le verrou qui sérialise aussi l'application de `engine.round_started` et de `engine.round_voided`** (O-2, O-7), le service vérifie que la mise est `PENDING` non soumise, que son débit a réussi, et qu'aucun de ces deux événements n'est appliqué pour la manche ; il la marque alors « soumise » (instant pris par la base). Si l'un des deux événements est déjà appliqué, la mise n'est pas marquée : elle a suivi ou suit le chemin d'une mise non soumise (`CANCELLED`, annulation du débit).
  - **S-2 — L'événement.** Après validation de la transaction, et jamais avant, le service écrit `bets.bet_placed` dans le flux. Cette écriture ne prend aucun verrou. Son `eventId` dérive de la mise (`deriveEventId`) : la réécrire ne crée pas un autre fait.
  - **S-3 — O-7 reformulé.** Après avoir appliqué `engine.round_started` ou `engine.round_voided` d'une manche, le service ne **marque** plus aucune mise de cette manche. Il peut encore **écrire** l'événement d'une mise déjà marquée (S-4) : le moteur, qui le lit après le départ, la refuse (`engine.bet_refused`), et la mise est annulée et remboursée par la table.
  - **S-4 — Reprise.** Une mise marquée « soumise » à laquelle aucun événement du moteur n'a encore été appliqué **doit** son `bets.bet_placed`. Le service le réécrit, avec le même `eventId` : à son démarrage, puis toutes les `resubmitAfterMs` (valeur proposée : 2 000 ms, à fixer par Mariam en J2-M3). Il ne réémet que lorsqu'il a appliqué tous les événements du moteur qu'il peut lire : la réponse est peut-être déjà dans le flux. Une mise sortie de cet état (réponse appliquée, manche invalidée) n'est plus jamais réémise.
  - **S-5 — Côté moteur** (Koffi, J2-K2, J2-K3). Règle de D-035 inchangée : exactement une réponse par mise. Un `bets.bet_placed` pour une mise qui a déjà sa réponse dans la manche est acquitté **sans seconde réponse**. Un `bets.bet_placed` lu hors de `BETTING`, ou pour une autre manche que la manche courante, reçoit `engine.bet_refused`. Un moteur qui a repris la main sans mémoire de la manche peut répondre une seconde fois par un refus : la table le classe sans effet (`REFUNDED`) ou en anomalie sans effet (O-8), jamais en mouvement d'argent.
  - **S-6 — `engine.bet_registered` sur une mise non soumise reste une anomalie** (O-8) : la mise n'est pas touchée, l'événement est gardé, l'alerte part, une personne décide. Avec S-1 et S-2 le cas ne peut plus naître d'un arrêt du service ; il ne naît que d'une base revenue à un état antérieur ou d'une écriture étrangère dans le flux. Le service ne « répare » pas en faisant jouer la mise : sans la marque, rien ne garantit que le débit a réussi.
  - **S-7 — Manche qui n'avance pas.** Une mise soumise restée sans réponse malgré les réémissions empêche la clôture de sa manche (`bets.round_closed` attend qu'aucune mise ne soit `PENDING`). Au-delà d'un seuil (proposé : 30 s, à fixer en J2-M3), alerte `BET_SUBMISSION_UNANSWERED`. Si le moteur est vivant, il répond ; s'il ne l'est plus, la bascule invalide la manche et la mise est remboursée (`engine.round_voided`).
- **Ce que cela garantit.** *Une mise jouée n'est jamais remboursée* : le moteur ne peut lire `bets.bet_placed` qu'après la marque, donc toute mise qu'il inscrit est connue « soumise », et le départ ne la touche pas (O-6). *Une manche ne reste jamais bloquée par un arrêt du service* : la marque survit à l'arrêt, l'événement est réémis, le moteur répond.
- **Écarté.** *Le flux d'abord* : c'est le scénario qui rembourse une mise jouée. *Une table « boîte d'envoi » séparée* : une écriture de plus, sans garantie de plus ; la marque sur la mise porte déjà l'information, et une colonne « dernier envoi » suffit à espacer les réémissions. *Rendre `engine.bet_registered` applicable à une mise non soumise* : voir S-6.
- **Preuve attendue.** J2-M3 : arrêt simulé entre S-1 et S-2, puis redémarrage → l'événement est écrit, la mise joue si les mises sont ouvertes, est annulée et remboursée sinon. J2-S1 (`it.todo` EC-44 de Seydou) : service tué aux deux points possibles ; aucune mise jouée n'est remboursée, aucune manche ne reste non close.

## D-065 — Un événement du moteur à une position déjà appliquée : relivraison ou conflit, jamais « doublon » sans preuve

- **Origine.** Technique (Awa), 2026-11-28. Lève la réserve 2 du testeur (écart EC-43). Précise D-058 (O-4) et D-059 (E-5).
- **Contexte.** `classifyEngineEvent` ne reçoit que l'époque et `seq`. À une position déjà appliquée, elle répond `DUPLICATE` pour une relivraison comme pour un **autre** événement (Redis restauré à un état antérieur, compteurs revenus en arrière). La distinction n'existait que dans un commentaire ; un service qui suit la fonction seule acquitte et perd l'événement, qui peut être une décision d'encaissement.
- **Choix.**
  1. **Nouvelle fonction de référence : `resolveEngineEvent(curseur, événement, enregistrement de la position)`.** Elle applique la règle de position (`classifyEngineEvent`), puis, à une position déjà appliquée, compare l'événement à ce que le service a gardé pour cette position. Même `eventId` **et** même époque : `DUPLICATE` (relivraison, acquittée). Tout autre cas — autre `eventId`, autre époque, **ou aucun enregistrement** : `CONFLICT`. Un événement qu'on ne peut pas identifier n'est jamais appelé doublon.
  2. **`classifyEngineEvent` reste la règle de position, et rien de plus.** Sa signature ne change pas ; son `DUPLICATE` signifie « position déjà appliquée ». **Un service n'acquitte jamais sur sa seule réponse** : J2-M4 appelle `resolveEngineEvent`.
  3. **Ce que le service garde : toutes les positions.** Une ligne par événement appliqué (`seq`, époque, `eventId` : `appliedEngineEventSchema` ; plus le type, la manche et l'instant, au choix de Mariam), écrite dans la transaction qui applique l'événement et avance le curseur (O-2). **Aucune position n'est purgée dans cette version.** Une ligne pèse quelques dizaines d'octets et leur nombre est de l'ordre de deux fois celui des mises : la table `bets`, elle, n'est jamais purgée non plus. Une purge serait une décision ultérieure, avec sa règle ; d'ici là, une position sans enregistrement est un `CONFLICT`.
  4. **Traitement d'un `CONFLICT`** (inchangé sur le fond). Rien n'est appliqué ; l'événement n'est pas acquitté ; il est **conservé en entier** (même mémoire que les anomalies) ; alerte `ENGINE_SEQUENCE_CONFLICT` à la première occurrence d'un même triplet (`seq`, époque, `eventId`), pas à chaque relecture ; une personne décide (`RUNBOOK.md`). Un conflit **n'arrête pas** l'application des positions suivantes : le curseur fait foi.
- **Pourquoi une seconde fonction plutôt qu'un troisième argument.** Les tests du testeur appellent `classifyEngineEvent` à deux arguments et contrôlent qu'elle n'en reçoit que deux (O-4 : l'ordre ne dépend ni du type ni du statut) ; je ne modifie pas ses tests. La règle de position reste donc testable seule, et la règle complète a son nom.
- **Pour Mariam (J2-M4).** Lire l'enregistrement de la position **dans la transaction, sous le verrou du curseur**, puis `resolveEngineEvent` ; n'acquitter dans Redis que `APPLY` (après validation), `DUPLICATE` et `STALE`. Pour Mariam (J2-M1) : la « mémoire des événements appliqués » demandée par J1-A3 porte au moins `seq` (clé), `engine_epoch`, `event_id`.
- **Pour Seydou.** L'`it.fails` EC-43 vise `classifyEngineEvent` seule : il restera « en échec attendu », par construction. Le contrôle demandé porte maintenant sur `resolveEngineEvent` (`internal/event-resolution.test.ts` est ma preuve, pas la sienne).

## D-066 — Gain dont le crédit est refusé : versé par le service client Bet360 sous 24 heures ; alerte immédiate et état consultable

- **Origine.** Produit (Oumarou Sabaly), 2026-11-28 au soir, pour le principe ; technique (Awa) pour ce que le système doit produire. Répond à Q-20 et au reste de l'écart EC-39. Complète D-062 (un crédit refusé n'est plus rejoué) et D-050.
- **Choix du décideur.** Un gain dont le crédit est refusé par le portefeuille est **versé par le service client de Bet360, sous 24 heures**. Le système doit produire pour lui **une alerte immédiate** et **un état consultable** de ces gains en attente.
- **Ce qui déclenche.** Une réponse `REFUSED` à un `credit` (D-062) : réponse définitive, que le rejeu redonnerait. Un crédit sans réponse, illisible ou rejeté en `ERROR` n'est **pas** dans ce cas : il est rejoué (D-049) et relève de `CREDIT_PENDING_TOO_LONG`.
- **Ce que le système fait** (Mariam, J2-M4 ; exposition : J3-M1).
  1. Dans la transaction qui enregistre le refus : la ligne `wallet_tx` prend le statut « refusé par le portefeuille », la mise reste `CASHED` (D-062), et le gain entre dans l'état des gains à verser avec son échéance : instant du refus (horloge de la base) + 24 h (`REFUSED_CREDIT_PAYOUT_DEADLINE_MS`, constante du code).
  2. **Deux alertes à la première occurrence** : `WALLET_MOVEMENT_REFUSED` (exploitation, inchangée) et **`CREDIT_REFUSED_PAYOUT_DUE`**, destinée au service client, qui porte de quoi agir sans rien chercher : mise, manche, joueur, `txId` du crédit, montant dû, code de refus du portefeuille, instant du refus, échéance (`refusedCreditSchema`).
  3. **État consultable** (`refusedCreditsReportSchema`) : tous les gains encore dus, du plus ancien au plus récent, jamais tronqué, avec le nombre de gains dus, en retard et versés. Ce n'est pas une route de la passerelle et il n'atteint jamais un joueur ; sa forme d'accès (requête, export, route d'exploitation authentifiée) est choisie en J2-M4 et J3-M1.
  4. **Échéance dépassée** : un gain encore dû 24 heures après son refus lève `REFUSED_CREDIT_PAYOUT_OVERDUE`.
  5. **Versement constaté** : le service client verse dans le portefeuille Bet360 par ses propres moyens, puis le versement est **inscrit** (qui, quand, référence Bet360), par un ajout ; ni la ligne `wallet_tx` ni la mise ne sont modifiées (D-027), et **le jeu n'émet aucun second crédit**. En l'absence de back-office (D-033), l'inscription est une insertion contrôlée, tracée dans `audit_log` ; sa procédure est dans `RUNBOOK.md` (J5-M1).
  6. Le rapprochement quotidien (J3-M2) liste ces lignes à part : un gain « versé à la main » doit se retrouver côté portefeuille.
- **Ce que le joueur voit.** Rien de plus : `bet.cashed` est déjà parti, le gain est dû et sera versé. Aucun code du portefeuille ne lui parvient (D-050).
- **Questions restantes pour le décideur (Q-23, nouvelle).** Par quel canal le service client reçoit-il l'alerte et consulte-t-il l'état (messagerie, outil interne, courriel) ; qui inscrit le versement ; le joueur est-il prévenu, et par qui ? Elles bloquent la mise en ligne, pas le développement.
- **Mise en œuvre.** Contrat : fait (`shared/refused-credit.ts`, deux codes d'alerte). Table ou colonnes de l'état et de l'inscription du versement : Mariam (J2-M4, migration ajoutée à cette tâche). Essai : crédit refusé `DEBIT_NOT_FOUND` → une entrée due, les deux alertes, aucun rejeu ; horloge de base avancée de 24 h → alerte de retard ; versement inscrit → l'entrée sort de la liste, le total « versés » augmente.

## D-067 — Un débit rejeté (`ERROR`) se traite comme une issue inconnue pour l'annulation

- **Origine.** Technique (Awa), 2026-11-28. Lève la réserve 3 du testeur (écart EC-50, point b). **Corrige une ligne de D-050.**
- **Contexte.** D-050 disait d'un débit rejeté en `400`, `401` ou `409` : « rien n'a été fait, pas d'annulation ». C'est faux pour `REPLAYED_REQUEST`, qui signifie que **cette requête a déjà été reçue** (une couche réseau l'a réémise : la première copie a pu être appliquée), et douteux pour `TX_ID_CONFLICT`, qui dit que le `txId` est connu.
- **Choix.** Pour un `debit`, l'issue `ERROR`, **quel que soit son code**, se traite comme `UNKNOWN` pour tout ce qui touche à l'annulation. La règle est dans le contrat (`ROLLBACK_DUTY_BY_DEBIT_OUTCOME`, `debitOutcomeRequiresRollback`).
  1. Le joueur reçoit `bet.rejected`, `INTERNAL_ERROR`, tout de suite (inchangé).
  2. **Plus aucun débit n'est tenté pour cette mise** (W-1). On ne rejoue pas pour « voir » : un rejet est un défaut d'intégration que le rejeu ne corrige pas.
  3. La mise passe à `CANCELLED` par la transition qui porte l'annulation (`DEBIT_UNRESOLVED_AT_CLOSE`, dont le nom est conservé et le sens élargi : débit sans issue utilisable, à la fermeture ou dès un rejet). Elle libère son emplacement (D-054) et son exposition (D-061).
  4. **L'annulation est envoyée et rejouée jusqu'à une réponse définitive** (W-2, W-4), la ligne `wallet_tx` du débit garde « issue jamais connue », l'alerte `DEBIT_CANCELLED_UNRESOLVED` part et la mise entre sur la liste des débits à surveiller (W-5). Une annulation de trop ne déplace rien (D-051) ; `DEBIT_NOT_FOUND` en réponse se lit comme à la ligne correspondante de D-050.
- **Les autres issues ne changent pas** : `OK` (débit appliqué, annulé seulement si la mise finit `CANCELLED` ou `REFUNDED`), `REFUSED` (le portefeuille déclare qu'aucun mouvement n'a eu lieu : pas d'annulation), `UNKNOWN` (SPEC §6).
- **Le reste de EC-50, attribué.** (a) Refus croisé : demander à l'équipe portefeuille l'écho du `txId` dans les refus — à joindre à la question P-13 de `WALLET-API.md` (réponses du portefeuille) dans le contrat `1.0.0-draft.3` (Mariam, quand les réponses à la `draft.2` arriveront ; d'ici là le rapprochement, J3-M2, est le filet). (c) Code d'un `ERROR` non recoupé avec son statut HTTP : Mariam, J2-M2. (d) Réponse de `session/validate` non liée au jeton, et réponses non signées en général : authentification des réponses (signature ou TLS mutuel) **avant la mise en ligne**, avec le cloisonnement de D-060 (J3-Y1, J3-M1 ; contrôle J5-S5).
- **Pour Mariam.** J2-M2 : le portefeuille simulé sait rejouer une requête déjà reçue (`REPLAYED_REQUEST` alors que la première copie est appliquée) et croiser deux réponses (demande de Seydou). J2-M3 : un test par issue de `ROLLBACK_DUTY_BY_DEBIT_OUTCOME` ; débit appliqué puis rejeté `REPLAYED_REQUEST` → annulation envoyée, solde du simulateur rétabli.

## D-068 — Réponses aux trois ambiguïtés du protocole version 3 (J1-CY2)

- **Origine.** Technique (Awa), 2026-11-28. Lève la réserve 5 du testeur. Répond à l'entrée de journal de Yao (J1-CY2).
- **1. Réponses à `bet.cancel` : confirmé.** `bet.cancelled` et `bet.cancel_rejected` n'ont **pas** de `requestId`, comme la demande (D-062) : la mise est la clé, le client suit sa demande par `betId`. Le protocole version 3 est conforme. Le message `error` ne reçoit pas de `betId` aujourd'hui : la règle écrite par Yao (après un `error` sans `requestId`, rejouer l'annulation de chaque mise en attente, ce qui est sans effet sur l'argent) suffit ; si Inès en a besoin pour l'affichage, Yao le propose dans J2-Y1.
- **2. « Dernière manche terminée » : la règle devient « les deux manches les plus récentes ».** `playerState` rend les mises du joueur qui occupent un emplacement dans **les deux manches les plus récentes que le service de mises a enregistrées** (indice de chaîne le plus haut, et la précédente), **quel que soit leur état**. La question « terminée veut-il dire `CRASHED` ou `SETTLED` ? » ne se pose plus : quand la plus récente est en cours, l'autre est nécessairement arrêtée ou invalidée ; quand la plus récente est elle-même arrêtée, la précédente est **encore rendue**.
  - **Pourquoi pas la lecture de Yao** (« quand `round` est `CRASHED` ou `SETTLED`, `previousRoundBets` est vide »). Elle est cohérente, mais elle ouvre un trou : un joueur dont le `bet.cashed` de la manche N−1 s'est perdu et qui se reconnecte pendant les secondes où la manche N est arrêtée ne verrait plus jamais le sort de sa mise. C'est le cas que EC-27 voulait fermer.
  - **Répartition par la passerelle** (`state.sync`) : `bets` = mises dont `roundId` est celui de `round` (l'état public tenu par le moteur) ; `previousRoundBets` = mises de **la plus récente des autres manches** rendues, une seule manche au plus. Si le moteur a déjà ouvert une manche que le service de mises n'a pas encore enregistrée, `bets` est vide et `previousRoundBets` porte la manche la plus récente connue du service.
  - **Contrat.** `playerStateResponseSchema` refuse des mises de plus de deux manches (`PLAYER_STATE_ROUNDS`). Aucun champ ne change. **`PROTOCOL.md` §5.12 et le commentaire de `previousRoundBets` dans `src/client/` sont à corriger par Yao dans J2-Y1** (« vide quand `round` est lui-même terminé » n'est plus vrai) ; le schéma client n'impose pas cette vacuité, il n'a pas à changer.
- **3. Contrôles ajoutés à `state.sync` : conservés.** Refuser une mise `CANCELLED` et deux mises sur un même emplacement ne change aucun champ et empêche le message de promettre moins que sa source. La fiche disait « commentaires et exemples seulement » ; l'écart est accepté.
- **Remarque de Yao, retenue pour Inès (J4-I4).** Une mise refusée n'apparaît plus dans `state.sync` : « mise envoyée, absente de `state.sync` » se traite comme « refusée ou jamais reçue », en rejouant le même `requestId`.

## D-069 — Contrat portefeuille `draft.2` remis au décideur ; réponses aux écarts EC-46 à EC-51 et EC-41 (6), (7)

- **Origine.** Produit pour le premier point (2026-11-28 au soir) ; technique (Awa) pour le reste.
- **Contrat portefeuille.** La version **`1.0.0-draft.2`** de `docs/WALLET-API.md` a été **remise au décideur produit pour transmission à l'équipe du portefeuille Bet360**. Cela lève le doute laissé par D-057 sur la version transmise : c'est la `draft.2` qui fait référence. La réponse à P-3 reste attendue de cette équipe et bloque toujours la mise en ligne (EC-21).
- **EC-41 (6) — fait.** `CHANGELOG.md` et le README de `@shivala/protocol` décrivent le protocole version 3 et le contrat `draft.2`. **EC-41 (7) — fait** : les commentaires de `ENGINE_EVENT_GAP` et de `ENGINE_SEQUENCE_CONFLICT` disent que `seq` est global. EC-41 (5) reste Q-18 (décideur).
- **EC-46 — le préavis n'est pas vérifiable de l'extérieur. Attribué, par point.**

| Point | Réponse | Qui, quand |
| --- | --- | --- |
| (a) calendrier plafonné à 50, sans curseur | Le contrat de `drawParameterSchedule` sera revu **en une fois**, quand la proposition J2-Y1 sera validée : curseur, et garantie que tous les changements en attente sont lisibles. D'ici là, J2-M5 remplit la réponse par les changements en attente d'abord | Awa, J2-A2 ; Mariam, J2-M5 |
| (b) manche archivée sans instant d'ouverture | `rounds` archive l'instant d'ouverture de chaque manche ; `archivedRoundViewSchema` et `history.rounds` le porteront, dans la même révision que (a) | Mariam, J2-M1 ou J2-M5 (colonne) ; Yao, J2-Y1 (message) ; Awa, J2-A2 (contrat) |
| (c) instant d'annonce déclaré par l'émetteur | La base fait foi : `created_at` est fixé par le déclencheur (D-055), chaque insertion a sa ligne `audit_log` (J2-M5), et le service ne publie que ce qu'il lit en base. Une preuve opposable à l'opérateur lui-même (annonce signée, chaînée ou horodatée par un tiers) est de même nature que R-10 : **question Q-24 au décideur**, avant la mise en ligne | Mariam, J2-M5 ; décideur |
| (d) `current` lié à aucun changement ; (e) deux changements d'une clé au même instant acceptés | Contrôles de schéma ajoutés dans la révision de (a) ; la règle 6 de D-055 est déjà imposée par la base | Awa, J2-A2 |
| (f) l'instantané de configuration ne porte aucun instant | Le moteur applique ce que le service de mises publie ; le service ne publie une valeur liée qu'à son entrée en vigueur (J2-M5), et c'est lui qu'on teste (`it.todo` de J2-S1). Un second rempart côté moteur est examiné à la clôture de J2 | Mariam, J2-M5 ; Seydou, J2-S1 ; Awa, J2-A2 |

- **EC-47 — journal des manches invalidées.** `chainIndex` entre dans `archivedRoundViewSchema` et dans `history.rounds` avec la révision de EC-46 (b) ; le schéma d'une page refusera alors une manche en double, un ordre non décroissant et plus d'entrées que le total publié. Awa (J2-A2), Yao (J2-Y1). La colonne existe déjà (D-056).
- **EC-48 — fait.** `publicGameConfigSchema` refuse `minBet > maxBet` et `maxBet > maxPayoutPerBet`, comme la configuration complète. La borne haute de `growthRatePerMs` n'est pas fixée : valeur à proposer par Yao avec Inès (J2-Y1), d'après ce que la scène sait animer.
- **EC-49 — forme du `requestId` : risque accepté pour J2, à fermer en J2-Y1.** Avec notre client (UUID version 4 tirés d'un générateur cryptographique, J4-I2) le blocage de l'identifiant d'autrui est impraticable. Imposer la forme dans le schéma est un changement de protocole (version 4) : Yao le propose dans J2-Y1, Awa le valide en J2-A2.
- **EC-51 — outil `verify-round`.** Une valeur n'est pas une option : `-h` ou `--help` en position de valeur ne doit pas afficher l'aide ni rendre le code 0. Koffi, en complément de J2-K4 (tâche déjà rendue : correction à livrer avant J4-I5, avec un test qui appelle la fonction d'entrée).


## D-070 — Relecture de la vague 1 du jalon 2 : verdicts, et réponses aux sept choix de Mariam

- **Origine.** Technique (Awa), relecture d'étape. Les décisions D-070 à D-076 ont été rédigées le 2026-11-28, interrompues par la pause du projet, puis **relues, vérifiées contre le code livré et terminées le 2026-11-30** ; D-077 les complète pour ce qui est arrivé entre-temps (protocole version 5). Le détail de chaque verdict, les corrections attendues et la liste « à faire vérifier par un humain » sont dans le journal (entrée « Awa — relecture de la vague 1 de J2 », 2026-11-30).
- **Verdicts.**

| Livrable | Verdict | Ce qui manque pour « accepté » |
| --- | --- | --- |
| J2-K1, machine à états (Koffi) | **Accepté avec réserves** | `openedAtMs` dans `round.betting` et `reason` dans `round.voided` (réparés sur la branche de Koffi, **pas encore intégrés** : sur la branche d'intégration le moteur ne compile pas) ; doublures de test hors de l'entrée principale du paquet ; règle écrite « une écriture qui échoue arrête le moteur » (J2-K3). La machine n'est branchée sur rien avant J2-K2 |
| J2-M1, schéma (Mariam) | **Accepté avec réserves** | Déclencheur du préavis sur **cinq** clés et plafond des changements en attente (migration suivante) ; rôles non propriétaires (D-075) ; commentaire de `REFUSED` corrigé ; garde « gain ≤ exposition » |
| J2-M2, connecteur et portefeuille simulé (Mariam) | **Accepté avec réserves** | Aucun essai en HTTPS ; EC-50 (a) ouvert (D-076) ; réponses non authentifiées (D-067, avant mise en ligne) ; portefeuille simulé à sortir de l'entrée principale du paquet (entrée séparée `@shivala/wallet-connector/simulated`), comme les doublures du moteur |
| J2-Y1, protocole version 4, et sa suite J2-Y1b, version 5 (Yao) | **Accepté avec réserves** : les versions 4 et 5 sont validées (D-071, D-077) | Livrés par la version 5 : `currentLimits`, `PROTOCOL.md` §5.12 selon D-068. Restent : `chainIndex` et `openedAtMs` dans `history.rounds` ; plafond des changements en attente aligné sur `NOTICE_BOUND_PENDING_CHANGES_MAX` ; `parameters.announced` émis après validation de l'insertion ; textes « proposition » et §8 de `PROTOCOL.md` (liste complète : D-077, point 5) |

- **Les sept choix de Mariam.**
  1. **D-061 par déclencheur et contrainte : accepté, et c'est désormais la forme de référence.** La décision demandait une « mise à jour conditionnelle » faite par le service ; un compteur tenu par déclencheur dans la transaction de la mise, plafonné par `round_exposure_within_cap`, donne la même garantie et retire au service la possibilité de l'oublier. Deux conséquences à tenir : (a) toutes les mises d'une manche prennent le même verrou de ligne jusqu'à la fin de leur transaction — **la transaction qui insère une mise ne contient jamais d'appel au portefeuille ni d'attente** (contrôle J2-A2, mesure J5-S4) ; (b) le service traduit la contrainte en `ROUND_EXPOSURE_EXCEEDED` par son **nom** (`DB_CONSTRAINTS.roundExposureCap`), jamais par le texte de l'erreur.
  2. **Noms de colonnes de SPEC §7 gardés, en centièmes entiers : accepté.** L'unité est dans le commentaire de colonne ; les colonnes nouvelles la portent dans leur nom.
  3. **Colonnes ajoutées hors SPEC §7 : acceptées** (`rounds.config`, `config_version`, `opened_at`, `closes_at`, `settled_at` ; `bets.forced_cashout_cents`, `exposure`, `status_trigger` ; `wallet_tx.wallet_code`). Elles s'ajoutent à la liste des renvois manquants de `SPEC.md` (Q-18).
  4. **Concordance d'un mouvement avec sa mise, contrôlée à la validation : accepté.** Limite connue : le contrôle ne s'exerce qu'à l'insertion du mouvement ; rien, en base, n'oblige une mise `CASHED` à avoir sa ligne de crédit. La règle reste donc au service : **le passage à `CASHED` et l'insertion du crédit sont dans la même transaction** (D-025), contrôle de J2-A2 et essai de J2-S1.
  5. **Totaux du journal des manches invalidées : accepté** (« enregistrées » = issue enregistrée, manche en cours exclue). `ROUND_TOTALS_SQL` compte la table à chaque appel : à mettre en cache par le service (quelques secondes) en J3-M1.
  6. **Statuts de `wallet_tx` : acceptés et portés dans `@shivala/protocol`** (`WALLET_TX_STATUSES`, `walletTxStatusSchema`, `FINAL_WALLET_TX_STATUSES`, `WALLET_TX_STATUSES_BY_TYPE`). **Une précision qui corrige le commentaire de la migration et de `db/src/schema.ts` :** `REFUSED` est le statut d'une réponse `REFUSED` du portefeuille, et d'elle seule. Une requête **rejetée** (`ERROR`) n'est jamais `REFUSED` : pour un débit elle se traite comme une issue inconnue (`UNRESOLVED`, D-067) ; pour un crédit ou une annulation elle reste `PENDING` et est rejouée (D-049, D-066). `NOT_APPLICABLE` ne concerne qu'une annulation dont le débit n'a jamais eu d'issue `OK`.
  7. **Requête non conforme côté client → exception `WalletRequestError` : accepté.** Ce n'est pas une réponse du portefeuille ; le service qui la reçoit a un défaut, il journalise et refuse la demande en `INTERNAL_ERROR` sans rien envoyer.
- **Miroir des énumérations.** `db` ne dépend pas de `protocol` (`ARCHITECTURE.md` §5.8, inchangé) : un schéma de base ne doit pas tirer une bibliothèque de validation. Le contrôle du miroir revient à **`services/bets`**, seul espace qui dépend des deux : un test y compare `DB_*` de `@shivala/db` aux listes de `@shivala/protocol` (états, statuts, transitions, types et statuts de mouvement, **clés soumises au préavis**, motifs d'invalidation). Mariam, J2-M3.
- **Tests d'intégration et `npm test`.** Fait depuis J2-A1 et vérifié sur la branche intégrée : la configuration racine exclut `**/*.integration.test.ts` (`npx vitest list` : 0 fichier d'intégration, `DATABASE_URL` défini ou non) ; `npm run test:integration` exécute les six fichiers de Mariam avec les trois miens (9 fichiers, 101 tests). Les fichiers de Mariam créent encore chacun leur propre base en plus de celle que la commande leur prépare : sans danger, à simplifier quand elle y repassera (lire `DATABASE_URL`, déjà migrée et isolée).

## D-071 — Protocole version 4 validé ; instant d'ouverture d'une manche ; préavis vérifiable manche par manche

- **Origine.** Technique (Awa), 2026-11-28. Répond aux demandes 1 à 4, 6, 7 et 8 de Yao (J2-Y1), ferme EC-46 (a, b, d, e) et EC-47 côté contrats internes, et fixe la définition demandée par la mission pour Koffi et Mariam.
- **1. La version 4 est validée.** `PROTOCOL_VERSION = 4` n'est plus une proposition : `balance.updated`, `state.request`, `parameters.announced`, `parameters.request`, `parameters.schedule`, `voided.request`, `voided.rounds`, `reason` dans `round.voided`, `openedAtMs` dans `round.betting` et `state.sync`, les états impossibles refusés par `state.sync`, les codes de fermeture 4002 à 4005 et `WS_CLOSE_CATALOG`. Les auteurs des nouveaux messages sont ceux de `PROTOCOL.md` §7.1, repris dans `ARCHITECTURE.md` §8.8. **Corrections attendues de Yao avant J3** (aucune ne change un message déjà écrit par Koffi ou Mariam) :
  - `parameters.schedule` porte aussi `currentLimits` (les trois limites en vigueur), et le lien « valeur en vigueur = dernier changement appliqué » couvre les cinq clés — **livré par la version 5 (D-077)** ;
  - `history.rounds` porte `chainIndex` et `openedAtMs` par manche (source : `archivedRoundViewSchema`, point 3) et refuse un ordre autre que `chainIndex` strictement décroissant ;
  - `SCHEDULE_MAX_PENDING_CHANGES` devient `NOTICE_BOUND_PENDING_CHANGES_MAX` (point 4) ;
  - `PROTOCOL.md` : §5.12 et §7.1 selon D-068 (« les deux manches les plus récentes ») — **§5.12 livré par la version 5** — et D-073 (solde) ; §5.1 et §2.2 selon le point 2 ; §6.13 selon les points 4 à 6 ; le mot « proposition » retiré. La liste à jour de ce qui reste est en D-077, point 5.
- **2. `openedAtMs` — une seule définition.** C'est **l'heure murale du moteur (millisecondes Unix, entier) à l'instant de son horloge monotone où la manche entre en `BETTING`**, la configuration de la manche étant figée à ce même instant. Le moteur la calcule **une fois** par manche et écrit le même nombre dans `engine.round_opened.openedAtMs`, `PublicRoundSnapshot.openedAtMs` et `round.betting.openedAtMs`. Le service de mises l'archive **telle quelle** dans `rounds.opened_at` (au millième de seconde), et `closes_at` de même depuis `closesAtMs` : jamais l'horloge de la base, jamais l'heure de lecture de l'événement. `recentRounds` et `history.rounds` rendent ce nombre. La machine de Koffi calcule déjà ainsi (`#wallAt`) ; rien à changer chez lui hors du message client.
- **3. `archivedRoundViewSchema` porte `chainIndex` et `openedAtMs` (changement incompatible, annoncé par D-069).** Une page de `recentRounds` refuse une manche en double et un ordre autre que `chainIndex` strictement décroissant. Un trou entre deux voisines se lit (écart supérieur à 1), il n'est pas refusé : la page peut commencer n'importe où.
- **4. `drawParameterSchedule` : pas de curseur, un plafond.** Une clé soumise au préavis ne peut pas avoir plus de **quatre changements en attente** à la fois (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY` ; vingt pour les cinq clés), règle imposée par la base à l'insertion (Mariam, migration suivante) et recontrôlée par le service. Une réponse (cinquante changements) contient donc **toujours tous les changements en attente** : la complétude ne dépend plus de l'ordre de remplissage ni d'un curseur (EC-46 a). Contenu d'une réponse : tous les changements en attente ; puis, pour chaque clé, son dernier changement en vigueur ; puis les autres, du plus récent au plus ancien. Le schéma refuse en plus : une annonce datée après `asOfMs` (c), deux changements d'une clé au même instant d'effet (e), une valeur en vigueur différente du dernier changement en vigueur listé de sa clé (d), plus de changements en attente que la base n'en admet.
  - **Écarté : un curseur dans la requête.** Il aurait changé la requête et la réponse pendant que trois personnes codent contre, sans rien garantir de plus qu'une borne. **Écarté aussi : une route pour les changements anciens.** Les manches auxquelles ils s'appliquaient ne sont pas servies non plus (`recentRounds` rend les cinquante dernières) ; à revoir si une archive publique de manches anciennes est décidée (J4-I5).
  - Ce plafond borne ce que l'opérateur peut programmer d'avance, pas la fréquence des changements : **Q-19 reste ouverte**.
- **5. `maxRoundExposure` n'entre pas dans `publicConfig`.** La valeur est déjà publique (route `drawParameterSchedule`, D-063) : le motif n'est donc pas le secret. Le motif est qu'un joueur **ne peut pas vérifier** qu'elle a été appliquée — il ne voit ni l'exposition d'une manche ni les refus opposés aux autres — alors que `maxBet` et `maxPayoutPerBet`, qu'il constate sur ses propres mises, sont dans `publicConfig`. La publier manche par manche afficherait une vérification qui n'en est pas une, et changerait un contrat que le moteur, le protocole et les tests emploient. Le contrôle manche par manche de cette clé est **interne** : `rounds.config` archive la configuration entière de chaque manche, immuable, et le service la recoupe à l'ouverture (point 6). Limite dite au joueur dans `GAME-RULES.md` ; elle rejoint Q-24.
- **6. Deux horloges, une marge.** Le préavis se compte à l'horloge de la base ; `openedAtMs` est lue à celle du moteur. Règle publique (`mayRoundUseNoticeBoundChange`) : **une manche ne porte la valeur d'un changement que si son `openedAtMs` est supérieur ou égal à l'`effectiveAtMs` du changement.** Pour qu'elle tienne malgré l'écart des horloges : le service de mises ne remet une nouvelle valeur d'une clé liée au moteur qu'à `effectiveAtMs` **+ 5 secondes** de l'horloge de la base (`NOTICE_PUBLICATION_GUARD_MS`, `earliestPublicationToEngineAtMs`) ; et, en appliquant `engine.round_opened`, il recoupe les cinq clés de `config` avec `game_config` à l'instant `openedAtMs` — une valeur dont l'entrée en vigueur est postérieure lève `DRAW_PARAMETER_NOTICE_VIOLATED` (la manche, déjà ouverte par le moteur, n'est pas arrêtée ; une personne décide). C'est le second rempart demandé par EC-46 (f). **Condition d'exploitation :** les horloges du moteur et de la base concordent à moins de 5 secondes (NTP, écart surveillé : J3-K2, J5-A1).
- **7. Reportés, sans changement aujourd'hui.** Forme du `requestId` (EC-49) : la resserrer casserait les jeux d'essai des quatre développeurs en cours de vague ; le risque accepté par D-069 est maintenu, décision à J2-A2. Borne haute de `growthRatePerMs` : attend une valeur de Yao et Inès.
- **8. Noms conservés.** `drawParameterChangeSchema`, `NOTICE_BOUND_GAME_CONFIG_KEYS` et `drawParameterScheduleResponseSchema.entries.current` ne changent ni de nom ni de forme.
- **Tests.** `internal/review-j2-wave1.test.ts`, `shared/decisions-j2-review1.test.ts`.

## D-072 — Préavis : l'annonce compte à partir de sa validation ; `track_commit_timestamp` exigé

- **Origine.** Technique (Awa), 2026-11-28. Répond au constat de Mariam (J2-M1) et précise D-055 (règle 2) et D-063.
- **Contexte.** `game_config.created_at` est l'instant de l'insertion. Une transaction qui insère un changement et reste ouverte ne le rend lisible qu'à sa validation : le préavis réellement laissé aux joueurs serait plus court que celui que la ligne affiche. Le contrôle différé de la base (validation refusée plus de 5 secondes après l'insertion) peut être déclenché tôt par une session qui a un accès SQL direct.
- **Choix.**
  1. **Le serveur PostgreSQL de production tourne avec `track_commit_timestamp = on`.** Hors développement, le service de mises **refuse de démarrer** si le réglage est absent. Les deux infrastructures de développement l'activent dès maintenant (`docker-compose.yml`, `scripts/dev-infra-local.sh`).
  2. **Recontrôle du service (J2-M5), pour chaque ligne d'une clé liée qui n'est pas la première de sa clé :** il lit l'instant de validation de la ligne (`pg_xact_commit_timestamp(xmin)`) et n'applique ni ne publie la ligne que si cet instant ne dépasse pas `created_at` de plus de 5 secondes (`NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS`, `isAnnouncementCommittedPromptly`) **et** si `valid_from ≥ created_at + 24 h`. Sinon : ligne jamais appliquée, alerte `DRAW_PARAMETER_NOTICE_VIOLATED`, valeur précédente conservée (règle 7 de D-055). Instant de validation inconnu **pour une ligne sans verdict enregistré** (ligne antérieure à l'activation du réglage) : même traitement hors développement.
     - **Le verdict est rendu une fois et enregistré (ajout du 2026-11-30).** PostgreSQL ne garde pas les horodatages de validation indéfiniment : ils sont purgés avec les anciens numéros de transaction (gel des lignes), après quoi la fonction rend `NULL`. Le service contrôle donc chaque ligne **à sa première lecture, pendant qu'elle est encore en attente**, et inscrit son verdict (acceptée ou écartée, avec l'instant de validation lu) de façon durable et en ajout seul (`audit_log`, ou une table dédiée : choix de Mariam en J2-M5). Aux lectures suivantes et à chaque redémarrage, c'est le verdict enregistré qui fait foi ; une ligne déjà acceptée n'est jamais écartée parce que son horodatage a disparu. Sans cette règle, un redémarrage tardif ferait revenir une limite à sa valeur précédente.
     - **Essayé le 2026-11-30** sur PostgreSQL 16.15 local : une ligne insérée dans une transaction gardée ouverte 1,2 seconde donne `pg_xact_commit_timestamp(xmin) − created_at` = 1,204 s ; la valeur reste lisible après `VACUUM (FREEZE)` de la table. La purge elle-même n'a pas été reproduite : l'essai de J2-M5 doit couvrir le cas « horodatage absent, verdict enregistré ».
  3. **`announcedAtMs` ne change pas de sens** : c'est toujours `created_at`. L'écart avec l'instant où l'annonce devient lisible est borné à 5 secondes sur 24 heures, par deux contrôles indépendants (base, service).
- **Écarté.** *Publier l'instant de validation comme instant d'annonce* : deux définitions selon que le serveur le fournit ou non, et un changement de sens d'un champ publié. *Se fier au seul contrôle différé* : contournable par qui a la main sur la session.
- **Limite restante.** Qui administre le serveur peut désactiver le réglage ou les déclencheurs : c'est l'objet de D-075 (rôles) et de Q-24 (preuve opposable à l'opérateur).

## D-073 — `playerState` ne lit jamais le portefeuille

- **Origine.** Technique (Awa), 2026-11-28. Répond à la demande 5 de Yao.
- **Contexte.** Avec la version 4, un client envoie `state.request` à la fin de chaque manche où il a une mise « à confirmer ». Si la route appelait le portefeuille, chaque fin de manche déclencherait un appel par joueur, au moment où le service envoie ses crédits.
- **Choix.** La route `playerState` **ne fait aucun appel au portefeuille**, jamais. Son champ `balance` est **le dernier solde qu'une réponse du portefeuille a donné au service de mises pour ce joueur** (le sens que D-062 a donné au solde de `bet.cashed`), ou `null` s'il n'en détient pas. Le schéma ne change pas. Le service garde ce dernier solde hors de la base (c'est un affichage, pas un compte : SPEC §6) ; emplacement et durée de garde proposés par Mariam en J3-M1.
- **Solde à la connexion.** La passerelle, qui valide déjà la session auprès du portefeuille, **peut** lire le solde (`GET /balance`) une fois par connexion acceptée et l'employer dans le premier `state.sync`. Elle ne le fait jamais pour répondre à `state.request`. Choix laissé à Yao (J3-Y1), à mesurer avec la limite de débit du portefeuille (question P-1).
- **Côté client (Inès, J4-I2).** Un `balance` à `null` ne remplace pas le solde affiché.

## D-074 — Réponses au moteur : manche invalidée avant sa clôture, annulation visant une autre manche, outil d'audit du testeur

- **Origine.** Technique (Awa), 2026-11-28. Répond aux trois demandes de Koffi (J2-K1).
- **1. État public d'une manche invalidée avant `bets.round_closed` : le choix de Koffi est confirmé, sans nouvelle variante.** Dès `engine.round_voided`, le moteur écrit la variante `SETTLED` avec `voided: true` ; `settledAtMs` y est l'instant de l'invalidation, puis l'instant réel à `engine.round_settled`, où l'état est réécrit. Raisons : (a) pour un joueur, la manche est finie et sa graine est publique ; laisser `RUNNING` afficherait une course qui n'existe plus ; (b) le `state.sync` de la version 4 refuse une mise `REFUNDED` hors d'une manche marquée invalidée : l'état public doit donc dire « invalidée » **avant** que le service de mises n'enregistre les remboursements, sinon la passerelle ne pourrait plus construire un message valide ; (c) une cinquième variante contredirait D-037 et changerait un contrat lu par trois composants. **Ce que l'état ne dit pas :** que les remboursements sont enregistrés. Ce fait est `bets.round_closed`, et aucun lecteur ne le déduit de l'état public (commentaire de `round-snapshot.ts`).
- **2. Annulation visant une autre manche que la manche courante : `BETTING_CLOSED`, confirmé.** Pour cette manche, les mises sont fermées : c'est tout ce que le joueur peut apprendre, et c'est le code que le service de mises lui donnerait lui-même. `BET_NOT_FOUND` et `BET_NOT_ACTIVE` ne parlent que du registre de la manche **courante**. La liste des codes de `engine.cancel_refused` ne reçoit pas `ROUND_NOT_FOUND`. Pour une **mise** visant une autre manche, `engine.bet_refused` / `ROUND_NOT_FOUND` reste la règle (S-5).
- **Constat lié, à connaître de Mariam.** Le moteur ne mémorise pas les refus qui visent une autre manche : la relivraison d'une telle entrée produit un **nouvel** événement de refus, avec le même `eventId` et un autre `seq`. C'est conforme à S-5 (« peut répondre une seconde fois par un refus ») et à la table des effets (sans effet, ou anomalie sans effet). Conséquence : **aucune unicité de `event_id` ne doit être posée dans `engine_events_applied`** (il n'y en a pas : à garder), et la protection contre la relecture en boucle est le curseur de lecture de J2-K3.
- **3. Le moteur ne dépend pas de l'outil d'audit du testeur : confirmé.** `services/engine` n'importe pas `tests/` (`ARCHITECTURE.md` §5.8, inchangé). Le contrôle permanent de la diffusion du moteur par `auditServerMessages` est un test de `tests/` (J2-S1), qui importe le moteur ; l'exécution à la main de Koffi (2 000 manches, 0 violation) vaut indication, pas preuve. Le découpage de l'oracle sur de longues séries est à Seydou.
- **Réserve associée.** Les doublures de test du moteur (`ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds`, source d'identifiants séquentiels) sortent de l'entrée principale du paquet et passent sous une entrée séparée (`@shivala/engine/testing`) : un processus de production ne doit pas pouvoir construire un moteur sur une horloge manuelle par simple import. Koffi, avec J2-K3 ; Seydou adapte ses imports.

## D-075 — Les services se connectent à PostgreSQL avec des rôles non propriétaires

- **Origine.** Technique (Awa), 2026-11-28. Répond au constat de Mariam (J2-M1) : les garde-fous de la base sont des déclencheurs, que le propriétaire des tables peut désactiver.
- **Choix.** Quatre rôles, dont un seul possède les objets.

| Rôle (groupe, sans connexion) | Usage | Droits |
| --- | --- | --- |
| `shivala_owner` | Migrations seulement (`npm run migrate`), jamais un service | Propriétaire du schéma et des tables |
| `shivala_bets` | Service de mises | `SELECT`, `INSERT`, `UPDATE` sur `rounds`, `bets`, `wallet_tx`, `engine_events_applied` et les tables que J2-M3 et J2-M4 ajoutent ; `SELECT`, `INSERT` sur `audit_log` ; `SELECT` sur `game_config` et les tables écrites par déclencheur. Ni `DELETE`, ni `TRUNCATE`, ni `TRIGGER`, ni `REFERENCES`, ni création d'objet |
| `shivala_config` | Insertion contrôlée de la configuration (D-033) et inscription des versements (D-066) | `SELECT`, `INSERT` sur `game_config`, `audit_log` et la table des versements ; rien d'autre |
| `shivala_readonly` | Rapprochement, états, consultation | `SELECT` |

  - Aucun de ces rôles n'est super-utilisateur ; aucun n'a `BYPASSRLS`, `CREATEROLE` ni `CREATEDB`. Les fonctions des déclencheurs qui écrivent dans une table que le service ne peut pas modifier (`round_exposure`, les tables d'historique, `engine_event_cursor`) deviennent `SECURITY DEFINER`, avec un `search_path` fixé.
  - Les rôles de groupe et les droits sont posés par une **migration** (sans mot de passe : aucun secret dans le dépôt). Les comptes de connexion, membres de ces groupes, sont créés au déploiement (J3-A1 en développement, J5-A1 pour la production).
  - Hors développement, le service de mises **refuse de démarrer** s'il est connecté en super-utilisateur ou avec le rôle propriétaire des tables.
- **Qui, quand.** Migration et fonctions : Mariam, **J2-M5**. Comptes et lancement : Awa, J3-A1. Les tests d'intégration de J2-S1 font tourner le service sous `shivala_bets` (le rôle de développement actuel est super-utilisateur : aucun essai d'aujourd'hui ne prouve qu'un rôle restreint suffit, ni qu'il est arrêté).
- **Limite.** Un administrateur du serveur garde tous les pouvoirs. La relecture humaine (Q-5) porte sur qui détient `shivala_owner` et le compte d'administration.

## D-076 — EC-50 (a) : un refus croisé peut être lu comme le refus d'un débit appliqué

- **Origine.** Technique (Awa), 2026-11-28. Répond au constat de Mariam (J2-M2), montré par son test `OPEN GAP EC-50 (a)`.
- **Le défaut.** Une réponse `OK` répète le `txId` de la requête, et le client refuse celle qui en nomme un autre. Un **refus** ne répète rien. Si le portefeuille, ou un équipement placé devant lui, croise les réponses de deux débits — l'un appliqué, l'autre refusé —, le jeu lit `REFUSED / INSUFFICIENT_FUNDS` pour le débit appliqué : la mise est `CANCELLED`, **aucune annulation n'est envoyée** (D-067 : un refus déclare qu'aucun mouvement n'a eu lieu), et le joueur reste débité jusqu'au rapprochement. C'est l'argent d'un joueur ; rien dans le contrat `draft.2` ne permet de le voir.
- **Ce que notre côté garantit déjà.** Une connexion ne porte qu'une requête à la fois et est détruite après un délai dépassé ou une coupure (W-2) : le client ne peut pas, de lui-même, lire la réponse d'un autre appel. Le défaut ne peut donc venir que de l'autre côté de la connexion.
- **Choix.**
  1. **La règle de D-067 ne change pas en J2** (`REFUSED` → pas d'annulation) : Mariam code J2-M3 contre elle.
  2. **Demande à l'équipe portefeuille, à joindre à P-13 dans le contrat `1.0.0-draft.3` :** tout refus et tout rejet répètent le `txId` de la requête. Dès qu'elle est acquise, `readWalletResponse` traite un refus qui nomme un autre mouvement comme une réponse illisible (issue inconnue : annulation), et le test de Mariam est retourné.
  3. **Condition de mise en ligne**, au même rang que P-3 : soit le portefeuille répète le `txId` dans ses refus, soit le jeu envoie une **annulation de sûreté** après tout débit refusé (sans effet si le débit n'existe pas, D-051 ; un appel de plus par refus). Le choix entre les deux se fait à la réponse de l'équipe portefeuille ; il n'y a pas de troisième option.
  - **Suite (2026-12-01) : la seconde branche du point 3 est mise en œuvre** (J2-M5) et inscrite au contrat par **D-081**. Le point 1 ne vaut donc plus : un débit `REFUSED` est suivi d'une annulation de sûreté.
  4. **Filet d'ici là :** le rapprochement quotidien (J3-M2) liste à part tout débit `REFUSED` de notre côté que le portefeuille déclare appliqué, avec une alerte : c'est un montant dû à un joueur.
- **Lié.** Les réponses du portefeuille ne sont pas authentifiées (EC-50 d, D-067) ; la réponse `OK` ne répète pas le montant : à ajouter à la même demande.

## D-077 — Protocole version 5 validé ; ordre des deux manches de `playerState` ; limites en vigueur cohérentes ; ce qui reste à Yao

- **Origine.** Technique (Awa), 2026-11-30, à la reprise après la pause. Répond aux quatre demandes de Yao (J2-Y1b) et met à jour D-071 pour ce qui a été livré depuis. Aucune décision antérieure n'est remplacée.
- **1. La version 5 est validée.** `PROTOCOL_VERSION = 5` : `currentLimits` (obligatoire) dans `parameters.schedule`, repris tel quel de la source (`noticeBoundLimitsSchema`) ; valeur en vigueur de chacune des cinq clés liée à son dernier changement appliqué ; `maxBet` ≤ `maxPayoutPerBet` ; `previousRoundBets` décrit selon D-068. Relu : schéma, exemple, `version-5.test.ts`, `PROTOCOL.md` §3.4, §5.12, §6.13. Secret : les trois limites sont des montants de configuration annoncés 24 heures à l'avance, sans lien avec une manche en cours ; rien à redire. Les versions 4 et 5 ne sont plus des propositions.
- **2. Ordre des deux manches de `playerState` : c'est l'ordre de la liste qui le porte ; aucun champ n'est ajouté.** `bets` est rendu **manche la plus récente d'abord** (indice de chaîne le plus haut), puis la manche précédente ; dans une manche, par emplacement croissant. Règle de la passerelle, qui remplace la phrase de D-068 sur la répartition : `bets` de `state.sync` = les mises dont `roundId` est celui de `round` ; **`previousRoundBets` = les mises de la première manche de la liste qui n'est pas `round`**. Quand `round` est `null` ou inconnu du service, c'est donc la manche la plus récente où le joueur a une mise.
  - **Conséquence assumée.** Si le joueur n'a aucune mise dans la plus récente des autres manches mais en a dans celle d'avant, ce sont ces dernières qui sont rendues. C'est plus d'information, jamais une information fausse : chaque mise porte son `roundId`.
  - **Contrôle.** Le schéma refuse une liste où deux manches s'entrelacent (seul contrôle possible sans l'indice) ; l'ordre lui-même se vérifie contre la base, où `rounds.chain_index` existe : essai de J2-S1, puis de J3-S1 à travers la passerelle.
  - **Écarté : `chainIndex` dans `betViewSchema`.** Ce schéma sert aussi aux réponses de `placeBet` et de `cancelBet` : un champ obligatoire de plus casserait ce que Mariam écrit en ce moment (J2-M3), pour une information qui n'est pas une propriété de la mise. **Écarté aussi : un champ `rounds` dans la réponse**, plus explicite mais incompatible au même moment. Si la passerelle (J3-Y2) montre qu'elle a besoin de connaître une manche où le joueur n'a pas de mise, le champ sera ajouté à la clôture d'un jalon, pas pendant une vague.
- **3. `maxRoundExposure` : D-071 point 5 est confirmé.** La valeur reste publiée par le calendrier seul, avec aucune manche. Yao a raison de dire que ce n'est pas un oubli mais une décision : elle est technique tant que D-046 et la règle 4 de D-063 tiennent ; la rendre vérifiable par un joueur demanderait de publier l'exposition reçue par chaque manche, ce qui est une décision produit. Elle est posée au décideur avec Q-24 (index des questions).
- **4. `drawParameterSchedule` rend des limites cohérentes.** `drawParameterScheduleResponseSchema` refuse désormais `maxBet` > `maxPayoutPerBet` dans `currentLimits` : sans cela la passerelle recevrait une réponse valide qu'elle ne pourrait pas transmettre (`parameters.schedule` la refuse). C'est la règle 5 de D-063, déjà imposée à la configuration complète ; J2-M5 ne publie pas une configuration qui la viole.
- **5. Ce qui reste à Yao avant J3** (tâche J2-Y2, fiche dans `PLAN.md` ; un seul changement de forme, donc une seule version de plus) :
  - `history.rounds` : `chainIndex` et `openedAtMs` par manche, ordre strictement décroissant de `chainIndex` (source prête : `archivedRoundViewSchema`, D-071 point 3). **C'est la version 6.**
  - `parameters.schedule` : `pending` plafonné par `NOTICE_BOUND_PENDING_CHANGES_MAX` (vingt, quatre par clé) au lieu de `SCHEDULE_MAX_PENDING_CHANGES` (quarante-neuf) ; la complétude vient du plafond imposé par la base, plus de la règle « une page pleine est refusée ».
  - `parameters.announced` : émis **après la validation** de l'insertion, pas « dès l'insertion » (D-072 : une annonce ne compte que lisible) — commentaire du schéma, `PROTOCOL.md` §6.11 et §7.1.
  - `PROTOCOL.md` : mots « proposition » retirés (§3.3, §3.4, §6.9 à §6.15, §7.1) ; §8 mis à jour (versions validées ; ordre de `playerState` : point 2 ; `state.request` sans appel au portefeuille : D-073 ; manche archivée et `chainIndex` : D-071) ; §6.13, liste de ce qui reste invérifiable : la manche archivée et le calendrier incomplet en sortent ; §5.1 et §2.2 : définition de `openedAtMs` (D-071 point 2) ; §5.12 : règle de répartition du point 2.
- **6. Inchangés par cette décision.** `betViewSchema`, les requêtes des six routes, les événements `engine.*` et `bets.*`, les codes d'erreur et d'alerte, `publicGameConfigSchema`.
- **Tests.** `internal/review-j2-wave1.test.ts` (ordre de `playerState`, limites cohérentes).

## D-078 — Flux Redis : un seul champ `payload` par entrée ; groupes de consommateurs ; époque fournie au démarrage

- **Origine.** Décision du coordinateur du 2026-11-30, inscrite par Awa le 2026-12-01 (J2-A2). Répond aux demandes de Koffi (J2-K3 : forme d'une entrée, groupes, époque) et de Mariam (J2-M3 choix 9, J2-M4).
- **1. Une entrée, un champ.** Une entrée de l'un des trois flux durables (`engine-events`, `bets-events`, `engine-commands`) porte **un seul champ, `payload`**, dont la valeur est le message en JSON, **dans les deux sens**. Constante : `STREAM_PAYLOAD_FIELD` de `@shivala/protocol`. Les deux services s'y conforment déjà (constaté dans `services/engine/src/redis/scripts.ts` et `services/bets/src/redis-events.ts` ; un test de Mariam compare les deux valeurs). Le champ `event` de J2-M3 a disparu avec J2-M4.
- **2. Groupes.** `engine-events` est lu par le groupe `bets` (`BETS_CONSUMER_GROUP`) ; `bets-events` et `engine-commands` par le groupe `engine` (`ENGINE_CONSUMER_GROUP`), sous **un seul nom de consommateur, `active-engine`** (`ENGINE_CONSUMER_NAME`), quelle que soit l'époque : le moteur qui reprend relit d'abord ce qui a été remis à son prédécesseur sans accusé. Table : `STREAM_CONSUMER_GROUPS`.
- **3. Qui crée un groupe.** Toujours à partir de la première entrée (`0`, jamais `$`), de façon idempotente, **par le premier arrivé** : le moteur à sa prise d'époque (les trois groupes), et le service de mises **avant** de lire ou de reprendre (`recover()`). Le choix de Koffi de créer aussi le groupe `bets` est confirmé. Constat du testeur à corriger : un service de mises dont `recover()` est appelé avant que le groupe existe échoue (`NOGROUP`) — Mariam, J3-M1.
- **4. Mode de lecture du service de mises (choix 1 de J2-M4) : accepté.** Toutes les répliques sont consommatrices du même groupe, chacune sous son nom ; l'accusé de réception ne décide de rien, le curseur en base seul (D-058) ; une entrée en avance ou en conflit n'est jamais acquittée ; les entrées d'une réplique muette sont reprises par `XAUTOCLAIM`.
- **5. Époque au jalon 2 : la lecture de Koffi est confirmée.** L'époque fournie doit être **strictement supérieure** à celle de Redis, et le démarrage l'y inscrit ; qui lance un moteur lui donne une époque neuve. Que la **diffusion** d'un moteur destitué soit bloquée avec ses écritures durables est plus strict que D-059 ne l'exigeait : gardé (un moteur destitué n'annonce plus rien aux joueurs). Constat de Mariam : un moteur qui refuse de démarrer faute de configuration a déjà pris son époque — sans conséquence tant que l'époque est fournie ; à ne pas reproduire quand le verrou l'incrémentera (J3-K1 : lire la configuration avant de prendre l'époque, ou accepter de « brûler » une époque, à écrire).
- **6. Pour information (Koffi).** L'état public `SETTLED` d'une manche **non invalidée** n'est jamais lisible : il est remplacé dans le même lot par le `BETTING` de la manche suivante. Aucun lecteur ne doit donc l'attendre ; `round-snapshot.ts` ne le promettait pas. À savoir de Yao (J3-Y2).
- **Contrat.** Ajouts seulement, aucune valeur valide ne cesse de l'être : `STREAM_PAYLOAD_FIELD`, `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME`, `STREAM_CONSUMER_GROUPS`. **À reprendre, sans urgence :** Koffi retire ses trois constantes de même nom et importe celles du contrat (J3-K2) ; Mariam fait de même pour `STREAM_PAYLOAD_FIELD` et `BETS_EVENT_STREAM_FIELD` (J3-M1) ; Seydou pour `PAYLOAD_FIELD` de son banc.
- **Tests.** `internal/closing-j2.test.ts`.

## D-079 — Troncature des flux : personne aujourd'hui ; règle fixée, à livrer avant la mise en ligne

- **Origine.** Technique (Awa), 2026-12-01. Répond à Koffi (J2-K3) et à la limite relevée par Mariam (J2-M4).
- **Constat.** Aucun flux n'est tronqué. C'est sans danger pour l'argent (la mémoire durable des événements appliqués est en base, D-065) mais pas pour Redis : une dizaine d'événements par manche plus plusieurs par mise, pour toujours.
- **Règles, valables dès maintenant.**
  1. **Jamais de limite à l'écriture** (`MAXLEN` ou `MINID` sur `XADD`) : une entrée ne disparaît pas parce qu'une autre arrive.
  2. Une entrée n'est supprimée que si elle est **acquittée par son groupe** (aucune entrée en attente plus ancienne qu'elle) **et plus vieille que la durée de garde** — 24 heures par défaut, réglable, jamais moins que le délai de reprise d'une panne.
  3. Pour `engine-events` s'ajoute : son `seq` est **inférieur ou égal au curseur en base** du service de mises. La dernière entrée du flux n'est jamais supprimée (le moteur compare au démarrage le dernier événement à son curseur ; un flux vide avec un curseur avancé reste accepté, comme aujourd'hui).
  4. La troncature est une **opération d'exploitation datée et tracée** (`audit_log`), pas un effet de bord d'un service : une commande du service de mises pour `engine-events` (lui seul connaît le curseur en base), une du moteur pour ses deux flux d'entrée.
- **Qui, quand.** Commandes et procédure : Mariam (J5-M1) et Koffi (J5-K1), avec `RUNBOOK.md`. Croissance mesurée en charge : J5-S4. **Condition de mise en ligne**, pas du jalon 3. Ce que fait Redis d'une entrée encore en attente quand on tronque : à essayer en J5-S3.

## D-080 — Entrée de flux non valide : écartée et signalée ; quatre codes d'alerte réservés, portés au contrat à l'ouverture du jalon 3

- **Origine.** Technique (Awa), 2026-12-01. Répond à Koffi (J2-K3 : « faut-il une alerte ? »), à Mariam (J2-M3 choix 8, J2-M5 demande 2) et à Seydou (EC-52 : manche restée ouverte).
- **1. Oui, une entrée non valide écartée est signalée.** Le comportement de Koffi est confirmé (journal `input_rejected` avec flux, identifiant et **noms** de champs seulement ; entrée acquittée et écartée : la relire ne la guérirait pas). S'y ajoute une alerte immédiate, **`STREAM_ENTRY_REJECTED`** : une entrée illisible dans un flux durable est soit un défaut d'un de nos services, soit une écriture étrangère (D-060). Le moteur n'ayant pas de canal d'alerte, il expose un compteur par flux (mesures de J3-K2) et l'alerte se déclenche sur ce compteur ; le service de mises lève la sienne pour `engine-events`.
- **2. Commande d'encaissement écartée : le joueur n'a pas de réponse du moteur.** La passerelle borne donc l'attente : sans décision ni refus pour un `bet.cashout` après un délai (valeur de départ : 2 000 ms), elle répond `error` / `SERVICE_UNAVAILABLE` avec le `requestId`, et le client peut rejouer la même demande. Aucun code nouveau. Yao, J3-Y1.
- **3. Codes réservés.** Ils nomment des alertes qui existent déjà ou sont demandées ; leur nom ne changera pas.

| Code | Seuil | Levée par | Sens |
| --- | --- | --- | --- |
| `STREAM_ENTRY_REJECTED` | Immédiate | Moteur (compteur), service de mises | Entrée d'un flux durable sans champ `payload`, non JSON, ou non conforme au schéma de son flux |
| `WALLET_DEBIT_ANOMALY` | Immédiate | Service de mises | Débit refusé `PLAYER_NOT_FOUND` (D-050), ou réponse de débit illisible (D-049) |
| `GAME_CONFIG_NOT_PUBLISHED` | Immédiate | Service de mises | Configuration incohérente ou ligne inutilisable : la configuration n'est pas publiée au moteur, qui garde la précédente |
| `ROUND_LEFT_OPEN` | Immédiate | Service de mises | Une manche s'ouvre alors qu'une manche antérieure n'est ni close ni invalidée (EC-52) |

- **4. Pourquoi ils n'entrent pas dans `OPERATIONAL_ALERTS` aujourd'hui.** La liste des codes d'alerte est figée par un test du testeur (`tests/src/contracts/spec-coverage.test.ts`, « the operational alerts … »), que je ne modifie pas : l'ajouter à la clôture rendrait `npm test` rouge sans rien changer au comportement, les deux premières alertes étant déjà levées sous ces noms par `BETS_LOCAL_ALERTS`. **Ils entrent au contrat par la tâche J3-A0** (ouverture du jalon 3), avec Seydou qui met sa liste à jour dans la même vague ; Mariam vide alors `BETS_LOCAL_ALERTS`.
- **5. Alertes levées « une fois par processus » (choix 6 de J2-M4) : accepté pour le jalon 2.** Une autre réplique ou un redémarrage relève la même alerte ; le dédoublonnage appartient à l'acheminement des alertes, qui n'existe pas encore (mesures de J3-M1, exploitation en J5). Celles qui valent de l'argent (refus d'un crédit, requête rejetée, conflit de position) sont arbitrées par la base et sont uniques : c'est la bonne ligne de partage.

## D-081 — Une annulation de sûreté suit tout débit refusé (EC-50 a) ; le contrat le dit sans changer la table des obligations

- **Origine.** Technique (Awa), 2026-12-01. Répond à la demande 1 de Mariam (J2-M5) ; met en œuvre D-076 point 3, seconde branche, et la recommandation de Q-25.
- **Constat.** Mariam a livré l'annulation de sûreté (réglage `safetyRollbackAfterRefusedDebit`, actif par défaut) : inscrite dans la transaction qui passe la mise à `CANCELLED`, envoyée après la fin de la tentative de débit, rejouée comme toute annulation. L'essai du testeur qui chiffrait le défaut (6 000 F restés débités) réussit désormais : le joueur retrouve son solde. La base n'accepte une annulation que pour une mise `CANCELLED` ou `REFUNDED` : elle ne peut pas viser le débit d'une mise qui joue.
- **Choix.**
  1. **`ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED` reste `NEVER`.** La table dit ce qui est **dû** : après un refus, le portefeuille déclare qu'aucun mouvement n'a eu lieu, et rien n'est dû. Changer la valeur casserait un test de Mariam qui l'affirme (`wallet-failures.integration.test.ts`) et le sens de `debitOutcomeRequiresRollback`, pour dire autre chose que la réalité.
  2. **Le contrat nomme la précaution à part** : `SAFETY_ROLLBACK_DEBIT_OUTCOMES = ['REFUSED']` et `debitOutcomeIsFollowedByRollback(outcome, safetyRollback)`. Avec la sûreté active, seul un débit `OK` d'une mise qui joue n'est pas suivi d'une annulation.
  3. **La sûreté est active par défaut et le reste jusqu'à la réponse à Q-25.** La couper est une décision de mise en ligne, prise par écrit, jamais un réglage d'exploitation : sans elle et sans `txId` dans les refus, EC-50 (a) revient.
- **Ce que la sûreté ne fait pas.** Elle rend sa mise au joueur ; elle **ne détecte pas** le croisement (le portefeuille répond `OK` à l'annulation d'un débit inconnu comme à celle d'un débit appliqué, D-051). Le constat reste au rapprochement (J3-M2, D-076 point 4). Elle coûte un appel au portefeuille par mise refusée — solde insuffisant compris —, à mesurer avec la limite de débit du portefeuille (P-1, J5-S4). Elle provoque un `balance.updated` après un refus : sans gravité.
- **Demande ajoutée à Q-25.** Que la réponse à une annulation dise si un mouvement a réellement été annulé : le jeu pourrait alors alerter aussitôt sur un croisement.
- **À reprendre.** Mariam (J3-M1, sans urgence) : `debitRuleRequiresRollback` peut s'appuyer sur `debitOutcomeIsFollowedByRollback`. Seydou : confirmer la clôture de EC-50 (a) (D-089).
- **Tests.** `shared/decisions-j2-closing.test.ts`.

## D-082 — Seuils du service de mises : valeurs de départ acceptées, aucune n'est mesurée

- **Origine.** Technique (Awa), 2026-12-01. Répond à Mariam (J2-M3 choix 1 et 7, J2-M4 choix 2, J2-M5) ; consigné dans `ARCHITECTURE.md` §8.9, comme D-064 le demandait.

| Réglage (`BetsSettings`) | Valeur | Sert à | Remarque |
| --- | --- | --- | --- |
| `resubmitAfterMs` | 2 000 ms | Réécrire `bets.bet_placed` d'une mise marquée sans réponse (S-4) | Trois réémissions au plus dans une fenêtre de mises de 6 s |
| `submissionUnansweredAlertMs` | 30 000 ms | `BET_SUBMISSION_UNANSWERED` (S-7) | — |
| `engineEventGapAlertMs` | 5 000 ms | `ENGINE_EVENT_GAP` | À rapprocher du délai de bascule du moteur (10 s, J3-K1) : pendant une bascule l'alerte **doit** se lever |
| `engineEventClaimIdleMs` | 5 000 ms | Reprise des entrées d'une réplique muette | — |
| `roundClosedResendAfterMs` | 1 000 ms | Réécrire `bets.round_closed` jusqu'à `engine.round_settled` | Couvre aussi un moteur relancé |
| `creditRetryInitialMs` → `creditRetryMaxMs` | 200 ms → 30 s | Rejeu d'un crédit | Idem pour les annulations |
| `creditAlertAfterMs` | Celui de `game_config` de la manche | `CREDIT_PENDING_TOO_LONG` | **Une seule source** : la proposition de Mariam est retenue |
| `unknownRoundWaitMs` | 400 ms | EC-54 (D-083) | — |
| `debitAttemptBoundMs` | Délai d'un débit + 500 ms | W-2 entre répliques | Une marge, pas une preuve (D-084 point 8) |

- **Statut.** Ce sont des valeurs **de départ**. Aucune n'a été mesurée sous charge ni contre un portefeuille réel : J5-S4 les confronte aux délais réels, et toute valeur changée l'est ici.
- **`owesBetPlacedEvent` : la lecture de Mariam est confirmée.** L'écart se compte depuis la **marque** tant que l'événement n'a jamais été écrit, puis depuis le dernier envoi : sans cela la boucle de fond doublerait l'écriture de la demande en cours. Le contrat ne change pas.
- **Garde d'admission (choix 7 de J2-M3) : accepté.** `betIntakeGuardMs` s'applique à la validation et aux **rejeux** d'un débit, pas à la première tentative d'une mise déjà enregistrée : la refuser reviendrait à refuser une mise acceptée à temps.

## D-083 — EC-54 : une mise sur une manche encore inconnue attend côté service de mises ; la passerelle ne rejoue pas

- **Origine.** Technique (Awa), 2026-12-01. Répond à Seydou (EC-54), à Mariam (J2-M5 demande 5) et à Yao.
- **Constat.** Le moteur annonce une manche aux joueurs dans la même écriture que `engine.round_opened` ; le service de mises ne la connaît qu'après avoir lu l'événement. Une mise envoyée entre les deux était refusée `ROUND_NOT_FOUND`, 12 fois sur 12. Depuis J2-M5 le service applique d'abord les événements lisibles puis attend au plus `unknownRoundWaitMs` (400 ms) ; rien n'est enregistré ni débité pendant l'attente. L'essai du testeur réussit.
- **Choix.** **C'est le seul mécanisme.** La passerelle ne rejoue ni ne retarde une mise : elle ne porte aucune règle de jeu (SPEC §2), et deux mécanismes pour un même défaut en cachent les limites. Si 400 ms ne suffisent pas sous charge, on allonge l'attente (jusqu'à 1 000 ms, au-delà c'est le lecteur du flux qu'il faut corriger), on n'ajoute pas un rejeu.
- **Limites dites.** L'attente occupe une requête HTTP par mise visant une manche inexistante : un client malveillant peut en ouvrir autant que sa limite de débit le permet (J3-Y3 la borne ; J5-S4 mesure). Un refus `ROUND_NOT_FOUND` n'est pas définitif : le même `requestId` rejoué est réévalué (D-084 point 2).
- **Preuve attendue.** J3-S1 : sur 1 000 manches par WebSocket, une mise envoyée à la réception de `round.betting` n'est jamais refusée `ROUND_NOT_FOUND`. J5-S4 : la même mesure en charge.

## D-084 — Relecture de J2-M3 et J2-M4 : réponses aux choix de Mariam

- **Origine.** Technique (Awa), 2026-12-01 (J2-A2). Les choix non cités ici sont traités par D-078 (flux), D-080 (alertes), D-082 (seuils).
- **1. Emplacement que la manche n'offre pas (`slot` 2 quand `slotsPerPlayer` vaut 1) : `SLOT_TAKEN`, pas de code nouveau.** `slotsPerPlayer` est dans `publicConfig` : un client conforme ne l'envoie jamais ; pour le joueur, « cet emplacement ne vous est pas ouvert » et « cet emplacement est pris » appellent le même geste. Un code de plus changerait `BET_REJECTION_CODES`, `PROTOCOL.md` §5.10 et les listes de trois personnes pour un cas qu'un client honnête ne produit pas. La description de `SLOT_TAKEN` est à compléter par Yao dans `PROTOCOL.md` (J3-Y1). À revoir si J4-I4 montre qu'un joueur le rencontre.
- **2. Réponse à un rejeu reconstruite depuis la base : accepté, avec sa conséquence.** « Même demande, même réponse » vaut **dès qu'une mise est enregistrée**. Un refus prononcé avant tout enregistrement (validation, emplacement pris, plafond, manche fermée ou inconnue) n'a rien débité et n'est pas mémorisé : le même `requestId` rejoué est réévalué et peut être accepté. Aucune règle d'argent n'est touchée (SPEC §1 protège contre un second **mouvement**) ; consigné dans `ARCHITECTURE.md` §5.3, et à dire dans `PROTOCOL.md` §2.3 (Yao, J3-Y1).
- **3. Annulation d'une mise encore `PENDING` : `BET_NOT_ACTIVE`, accepté.** Le moteur ne connaît pas encore la mise.
- **4. Refus d'annulation lu dans l'événement appliqué (migration `0008`) : accepté.** Index non unique, conforme à D-074.
- **5. Débit qui répond `OK` après la fermeture : accepté.** La mise est déjà refusée, l'annulation enregistrée ; le débit reste `UNRESOLVED` et la réponse tardive est tracée (`debit.answer_after_refusal`). Le rapprochement seul le règle (W-5, W-6).
- **6. Manche invalidée en base (choix 3 de J2-M4) : accepté.** Entre `engine.round_voided` et `engine.round_settled`, la ligne est « invalidée, en `BETTING` ou `RUNNING` » : aucune mise n'y est acceptée ; `SETTLED` vient avec l'événement du moteur (D-025, D-037).
- **7. Recoupement de D-060 lu à la lettre (choix 4) : accepté.** Pas de contrôle « multiplicateur ≤ seuil d'office » pour `AUTO` et `MAX_MULTIPLIER` : le gain est plafonné par `cashoutPayout` et par la contrainte « gain ≤ exposition » de la migration `0009`. **Complément demandé (Mariam, J3-M1) :** en appliquant `engine.round_crashed`, lever `ENGINE_EVENT_ANOMALY` si une mise déjà `CASHED` de la manche porte un multiplicateur **supérieur au point d'arrêt** révélé. C'est le seul recoupement qui confronte une décision au résultat ; il ne retient aucun crédit (déjà enregistré), il signale.
- **8. W-1 entre le comptage d'une tentative et son départ sur le réseau.** La limite dite par Mariam est exacte : entre répliques, l'annulation attend la fin de la tentative par une **marge** (`debitAttemptBoundMs`), pas par une preuve. Acceptée pour le jalon 2 ; elle fait partie de ce que la réponse à P-3 doit rendre sans importance, et figure sur la liste de relecture humaine.
- **9. Un arrêt que la base refuse (choix 5 de J2-M4)** — graine qui ne correspond pas à l'empreinte publiée, point d'arrêt au-dessus du maximum : **le jeu s'arrête, et c'est voulu.** L'événement est gardé, l'alerte levée, la manche ne se clôt pas, donc le moteur n'en ouvre aucune autre. Une personne décide. Procédure, à écrire dans `RUNBOOK.md` (Koffi et Mariam, J5) et possible seulement après J3-K1 : arrêter le moteur, garder les pièces (événement, graine, empreinte), relancer un moteur — la manche interrompue est alors invalidée et ses mises encore actives remboursées, les encaissements déjà confirmés restent acquis. Aucune commande ne « force » un arrêt refusé.
- **10. Points d'arrêt d'essai dans le code de production (choix 7 et 8 de J2-M4, et J2-M5).** `beforeEngineEventStep`, `reportOverdueRefusedCredits(clockAdvanceMs)` et surtout **`refresh(clockAdvanceMs)` / `schedule(clockAdvanceMs)` du service de configuration**, qui avance l'horloge du recontrôle du préavis. Acceptés pour les essais, **refusés tels quels pour la mise en ligne** : hors développement (`NODE_ENV` autre que `development` ou `test`), toute valeur non nulle et tout crochet renseigné doivent faire échouer l'appel ou le démarrage ; aucune route ne les expose. Mariam, J3-M1 ; contrôle J3-A2. La base, elle, n'est jamais avancée : le préavis reste imposé à l'insertion.
- **11. Portefeuille simulé encore réexporté par l'entrée principale du connecteur.** L'entrée `@shivala/wallet-connector/simulated` existe ; l'ancienne reste tant que `tests/` l'importe. Seydou change ses imports (J3-S1), Mariam retire la réexportation ensuite. Même réserve côté moteur (D-086 point 5).

## D-085 — Relecture de J2-M5 : configuration, préavis, rôles ; droits réels de `shivala_bets`

- **Origine.** Technique (Awa), 2026-12-01. Répond aux six choix de Mariam (J2-M5) et à sa demande 3.
- **1. Verdicts dans une table dédiée (`game_config_notice_verdicts`) : accepté.** D-072 laissait le choix ; la clé primaire rend « une fois » vrai entre répliques, `shivala_config` ne peut pas y écrire, et chaque verdict est aussi tracé dans `audit_log`. La purge des horodatages de validation, que D-072 demandait de prouver, a été reproduite à la main par Mariam (gel de toutes les bases) : un changement déjà jugé reste appliqué, un changement jamais lu avant la purge est écarté et doit être réannoncé. **Conséquence d'exploitation :** un service de mises doit tourner entre l'annonce d'un changement et la purge ; à écrire dans `RUNBOOK.md` §3.2 (Mariam).
- **2. `configVersion` = 1 + nombre de lignes qui comptent : accepté.** Strictement croissante, identique sur toutes les répliques et après redémarrage.
- **3. Changement qui rendrait `maxBet > maxPayoutPerBet` : écarté par verdict (`LIMITS_INCOHERENT`), accepté ; le refus à l'insertion est demandé en plus.** D-077 admettait les deux. Le verdict garantit que rien d'incohérent n'est publié ; mais la personne qui insère n'apprend son erreur que par une alerte, et son changement occupe une des quatre places en attente de sa clé. Mariam, J3-M1 : refuser à l'insertion ce que la base peut juger seule (les deux clés dans la même table), garder le verdict comme second rempart. **Même demande pour `minBet` au-dessus de `maxBet`** (limite relevée par Mariam : la configuration cesse d'être publiée, alerte `GAME_CONFIG_NOT_PUBLISHED`) ; la question de savoir si `minBet` doit lui-même un préavis est Q-22.
- **4. Droits de `shivala_bets` : la livraison, plus étroite, remplace le tableau de D-075.**

| Objet | Droits de `shivala_bets` |
| --- | --- |
| `rounds`, `bets`, `wallet_tx` | `SELECT`, `INSERT` ; `UPDATE` **des seules colonnes qui évoluent** (état et issue d'une manche ; statut, gain, marque de soumission d'une mise ; statut, essais et code d'un mouvement). Identité, montants, empreinte, configuration : aucun `UPDATE` |
| `engine_events_applied`, `engine_event_conflicts`, `audit_log` | `SELECT`, `INSERT` (ajout seul) |
| `engine_event_cursor` | `SELECT`, et `UPDATE (updated_at)` **pour pouvoir verrouiller la ligne** ; le déclencheur refuse toute écriture directe |
| `refused_credit_payouts` | `SELECT`, `INSERT` (le service inscrit un versement : `recordRefusedCreditPayout`) |
| `game_config`, `game_config_notice_verdicts`, `round_exposure`, historiques, `refused_credits` | Lecture ; le verdict du préavis s'inscrit par le service (droit d'insertion sur sa table), tout le reste par déclencheur |
| Partout | Ni `DELETE`, ni `TRUNCATE`, ni `TRIGGER`, ni création d'objet, ni `SET ROLE shivala_owner` |

  Prouvé par Mariam sous un vrai compte membre du rôle : toute la suite d'intégration de `services/bets` passe, et les contournements sont refusés **par les droits** (`42501`), pas seulement par les déclencheurs. **Non vérifié par le testeur** (son banc se connecte en super-utilisateur) : Seydou, J3-S1. Le détail colonne par colonne fait foi dans la migration `0010` et `db/README.md`.
- **5. « Développement » = `NODE_ENV` valant `development` ou `test` ; tout le reste est strict : accepté.** Une recette est traitée comme la production. Refus de démarrer hors développement : clé manquante (nommée), super-utilisateur, propriétaire des tables, `track_commit_timestamp` absent.
- **6. Réglages nouveaux de `BetsSettings` optionnels : accepté pour ne pas casser le banc du testeur**, à rendre obligatoires quand il sera repris (J3-M1 avec Seydou) : un réglage d'argent absent ne doit pas se régler tout seul sans que personne le lise.
- **7. `docs/RUNBOOK.md` créé en avance sur le plan (J5-M1) : accepté.** Le document dit ce qui a été exécuté et ce qui ne l'a pas été, et dit qu'une panne du moteur n'est pas couverte. Il reste un document **en cours** : les parties de Koffi (J5-K1) et les procédures de D-079 et D-084 point 9 y manquent ; la liste est dans son §6, tenue par ses deux auteurs. Les quatre rôles existent une fois par serveur PostgreSQL : deux environnements ne partagent pas un serveur (à écrire au §1).
- **8. Pour J3-A1 (Awa).** Comptes de connexion membres des rôles, `REVOKE CREATE, TEMPORARY ON DATABASE … FROM PUBLIC`, service lancé sous `shivala_bets` ; J3-M1 appelle `config.start()` avant de servir et crée le groupe de lecture avant `recover()`.

## D-086 — Relecture de J2-K2 et J2-K3 : arbitrage, adaptateurs Redis ; la limite de 5 ms ; ce que la reprise après panne doit faire

- **Origine.** Technique (Awa), 2026-12-01 (J2-A2).
- **1. Durée d'un battement : le critère « sans dépasser 5 ms » est remplacé par ce qui est mesuré et par ce qui compte.** Mesure de Koffi, 10 000 mises actives, machine partagée à 2 cœurs : médiane 0,0005 ms, 99e centile 0,05 ms, maximum isolé 6 à 7 ms, tri des seuils au départ 6 à 12,5 ms, et **56 à 75 ms quand les 10 000 mises ont la même cible et sont décidées dans le même battement** (4 à 7 microsecondes par décision). Nouveau critère : **99e centile d'un battement ≤ 5 ms, et aucun battement ne retarde de plus de 50 ms la prise en compte d'une demande d'encaissement** (cible de SPEC §9, mesurée jusqu'à la décision du moteur : D-026).
  - **Pourquoi cela compte pour un joueur.** Le moteur horodate un encaissement manuel quand il le traite (D-013). Tant qu'il décide 10 000 encaissements automatiques d'un bloc, une demande manuelle arrivée entre-temps attend : son multiplicateur est pris jusqu'à 75 ms plus tard, et si l'arrêt tombe dans cet intervalle elle est refusée. Des milliers de mises à la même cible ne sont pas un cas d'école (2,00x).
  - **Ce qui est permis sans changer une règle du jeu.** Étaler les décisions **automatiques** sur plusieurs battements ne change aucun résultat : leur multiplicateur est la cible, pas l'instant, et leur gain est acquis dès que la courbe a atteint la cible avant l'arrêt. Deux contraintes : toutes sont écrites **avant** `engine.round_crashed` de leur manche, et une demande manuelle garde son heure de réception. Koffi a raison de ne pas l'avoir fait sans décision ; elle est prise ici **dans son principe**, et ne sera mise en œuvre que si la mesure en charge le demande (J5-S4, avec une répartition réaliste des cibles et le pic de joueurs que le décideur doit encore donner).
  - **D'ici là :** mesure du retard de la boucle d'événements exposée par le moteur (J3-K2, déjà à la fiche) ; le cas des 10 000 cibles identiques reste un essai de performance consigné, pas un critère en échec caché.
- **2. Mémoire des réponses d'encaissement bornée.** Au-delà de la borne, un rejeu d'une demande déjà décidée est réarbitré et reçoit `BET_NOT_ACTIVE` alors que l'encaissement a réussi. Aucun argent n'est en jeu (le gain passe par l'événement durable), l'affichage peut tromper. À dire dans le README du moteur, et à mesurer avec le pic de joueurs (Koffi, J3-K2).
- **3. Reprise après une panne réelle (EC-52, EC-53) : ce que J3-K1 doit faire, et où.** La reprise appartient au **démarrage du moteur assemblé** (`createEngineRuntime` puis `start()` ou `startManual()`), quelle que soit la façon dont l'époque a été obtenue : le verrou et le secours sont une couche au-dessus. C'est la condition pour que les essais du testeur réussissent **tels qu'ils sont écrits** (ils lancent un moteur neuf avec une époque fournie).
  - Manche laissée en `BETTING` ou `RUNNING` : premier événement du nouveau moteur = `engine.round_voided` (`reason: ENGINE_FAILOVER`, `voidedInState` = l'état laissé, graine et point d'arrêt révélés et vérifiables), état public et diffusion dans le même lot ; puis clôture (`bets.round_closed` → `engine.round_settled`) ; puis nouvelle manche à l'indice de chaîne **suivant**, sans réemploi ni saut.
  - Manche laissée en `CRASHED` : son résultat est acquis, elle n'est **pas** invalidée ; le nouveau moteur attend `bets.round_closed` (que le service réécrit) et écrit `engine.round_settled`.
  - Manche invalidée mais pas encore archivée : même traitement, `engine.round_settled` avec `voided: true`.
  - Une décision d'encaissement **écrite** avant la panne reste acquise ; une décision restée en mémoire n'a jamais existé.
  - Les entrées remises à l'ancien moteur sans accusé sont relues par le nouveau (même nom de consommateur, D-078) et reçoivent un refus.
  - Source de vérité pour l'état laissé : l'état public et le dernier événement du flux, écrits dans le même lot atomique ; s'ils se contredisent, le moteur ne démarre pas.
- **4. Erreur d'écriture : le moteur s'arrête et ne réessaie pas. Confirmé** (issue inconnue ; la reprise invalide). File d'écriture sans limite si Redis ralentit : à borner ou à mesurer en J5-S3.
- **5. Réserve non levée de la vague 1 :** les doublures de test du moteur sont toujours exportées par l'entrée principale (`ManualClock`, `MemoryOutput`, `driveRounds`…) ; l'entrée `@shivala/engine/testing` demandée par D-074 n'existe pas. Koffi, J3-K2 ; Seydou et Mariam changent leurs imports dans la même vague.
- **6. Secret.** Le balayage de Koffi (1 000 manches, 479 670 commandes) et celui, indépendant, du testeur (185 manches, 3,3 Go fouillés) concordent : aucune graine avant sa révélation. Le canal temporel n'est contrôlé que statistiquement, à quelques millisecondes près : relecture humaine et J3-S2.

## D-087 — Protocole version 6 validé ; `splitPlayerStateBets` ; forme du `requestId` (EC-49) ; borne de `growthRatePerMs`

- **Origine.** Technique (Awa), 2026-12-01. Répond à Yao (J2-Y2) ; tranche les deux points que D-071 (point 7) reportait à J2-A2.
- **1. La version 6 est validée.** `PROTOCOL_VERSION = 6` : `history.rounds` porte `chainIndex` et `openedAtMs` par manche (construit sur `archivedRoundViewSchema`), ordre strictement décroissant ; `pending` de `parameters.schedule` plafonné à 20 et à 4 par clé, `SCHEDULE_MAX_PENDING_CHANGES` retiré ; `parameters.announced` décrit comme émis après validation de l'insertion ; « proposition » retiré de `PROTOCOL.md`. Relu : schémas, exemples, `version-6.test.ts`, `PROTOCOL.md` §2.4, §3.5, §5.12, §6.8, §6.13. Les réserves de D-070, D-071 et D-077 (point 5) sont levées. Le testeur a réexaminé la version de son côté (ses listes sont à jour, EC-47 a clos).
- **2. Secret.** Le raisonnement de Yao tient : l'indice d'une manche archivée ne révèle que le **rang** de la manche en cours (déjà déductible de `voided.rounds`), jamais une graine ; `openedAtMs` est un nombre déjà publié. Aucun message pouvant partir avant la fin d'une manche ne porte de `chainIndex`.
- **3. Le rang de la manche en cours n'est pas publié dans `round.betting`** (demande 3 de Yao). Le contrôle « aucune entrée de l'historique ne porte le `seedHash` de la manche en cours » reste au client (J4-I5, règle 4 du §6.8) et à l'oracle du testeur (J3-S2). À rouvrir seulement si l'un des deux montre que cela ne suffit pas.
- **4. `splitPlayerStateBets(bets, roundId)` : accepté**, bien qu'hors fiche. Fonction pure, à côté du schéma qu'elle sert, testée ; elle rend exécutable la règle de D-077 point 2 et évite que la passerelle la réécrive. **`playerState` ne reçoit pas de champ `rounds`** : la question laissée ouverte par D-077 est close, la passerelle n'a pas besoin de connaître une manche où le joueur n'a pas de mise. À rouvrir à la clôture du jalon 3 si J3-Y2 prouve le contraire.
- **5. Forme du `requestId` (EC-49) : inchangée, risque accepté, écart clos.** Imposer un format (UUID) n'imposerait pas l'aléa : un client mal écrit choisirait encore des identifiants devinables. Ce qui protège est le tirage aléatoire par le client, et ce que coûte une collision est un refus `REQUEST_ID_CONFLICT` sans mouvement d'argent, que le client corrige en tirant un nouvel identifiant. Critère ajouté à J4-I2 : le client tire ses `requestId` par `crypto.randomUUID()`. Resserrer le schéma casserait les jeux d'essai de quatre personnes pour ne rien garantir.
- **6. Borne haute de `growthRatePerMs` (reste de EC-48) :** toujours sans valeur proposée. Attribuée à Inès avec Yao (J4-I1), qui savent ce qu'une animation supporte ; sans effet sur l'argent (la courbe du serveur fait foi).

## D-088 — Essais d'intégration qui agissent sur tout le serveur (EC-55) ; dépendances de test entre services

- **Origine.** Technique (Awa), 2026-12-01. Répond à Koffi (J2-K3), Mariam (J2-M4, J2-M5 demande 6) et Seydou (EC-55).
- **Constat.** L'isolement de `CONVENTIONS.md` §8 (une base et une base logique Redis par fichier) ne couvre pas ce qui est **commun au serveur** : la diffusion Pub/Sub et `MONITOR` voient toutes les bases logiques ; `CLIENT KILL` et `CLIENT LIST` voient toutes les connexions ; côté PostgreSQL, un gel de toutes les bases ou un rôle créé touchent le serveur entier. Deux suites du moteur échouaient sept fois sur huit dès qu'un autre fichier faisait tourner un moteur ; le testeur n'obtient une suite verte qu'en attendant que le serveur soit calme. Les développeurs seuls ont aussi des échecs au hasard sur une machine à 2 processeurs (essais sensibles au temps).
- **Règles** (texte complet : `CONVENTIONS.md` §8).
  1. Un fichier qui **agit sur le serveur entier ou l'observe en entier** s'appelle `<sujet>.exclusive.integration.test.ts`. Il sort de la passe parallèle et tourne **seul, dans une seconde passe en série** de `npm run test:integration` (`vitest.integration.exclusive.config.ts`, livré aujourd'hui ; aucun fichier ne porte encore ce nom).
  2. Dans la passe parallèle : tout moteur lancé par un essai porte un **nom de connexion propre à l'essai** ; un essai ne coupe une connexion que par son **identifiant**, jamais par un nom partagé ; un essai qui compte des messages diffusés publie sur un **canal propre à l'essai**.
  3. Un objet commun au serveur créé par un essai (compte, rôle) porte un nom aléatoire et est supprimé par l'essai ; les rôles de groupe des migrations sont les seuls noms fixes, et leur création est idempotente.
  4. Un essai n'affirme pas une durée réelle plus serrée que ce qu'une machine à 2 processeurs chargée tient : il affirme un ordre, un état ou un compte, ou il passe sur horloge manuelle. Une mesure de performance est un fichier `*.perf.test.ts` qui affirme des centiles.
- **Corrections attendues.** Koffi, **première tâche du jalon 3 (J3-CK1)** : séparer de `engine-redis.integration.test.ts` les suites qui emploient `MONITOR` et `CLIENT KILL` dans un fichier `*.exclusive.integration.test.ts`, couper par identifiant. Mariam (J3-M1) : les deux essais sensibles au temps signalés (`cashout`, `event-order`), non reproduits par elle. Seydou : retirer son contournement une fois J3-CK1 intégrée, et dire si la suite tient sans lui (J3-S1). **Tant que ce n'est pas fait, EC-55 reste ouvert et la suite d'intégration est dite instable.**
- **Dépendances de test entre services.** `services/bets` dépend de `@shivala/engine` et de `@shivala/fairness` en **`devDependencies`**, pour ses essais d'intégration avec le vrai moteur. `ARCHITECTURE.md` §5.8 l'interdisait sans distinguer. Règle précisée : **aucun fichier de production d'un service n'importe un autre service** (contrôlé : seuls deux fichiers d'essai et le banc de `services/bets` importent le moteur) ; un fichier `*.integration.test.ts` ou sous `testing/` le peut, en `devDependencies`. Le graphe du §5.8 est mis à jour, y compris `tests → bets, engine` et `simulation → engine, protocol`, qui existaient sans y figurer.

## D-089 — Clôture du jalon 2 : verdicts, état des écarts, ce qui est reporté

- **Origine.** Technique (Awa), 2026-12-01 (J2-A2). Le détail, la liste de relecture humaine et la note au décideur sont dans le journal (entrée « Awa — J2-A2 »).
- **Verdicts.**

| Livrable | Verdict | Réserves, propriétaire, jalon |
| --- | --- | --- |
| J2-K2, arbitrage des encaissements (Koffi) | **Accepté avec réserves** | Critère de 5 ms redéfini et cas des cibles identiques (D-086 point 1 : J3-K2, J5-S4) ; mémoire bornée des réponses (J3-K2) |
| J2-K3, adaptateurs Redis et moteur assemblé (Koffi) | **Accepté avec réserves** | Une panne réelle n'est pas reprise : EC-52, EC-53 (J3-K1, D-086 point 3) ; suites à isoler (J3-CK1, D-088) ; entrée `@shivala/engine/testing` (J3-K2) ; constantes du contrat (J3-K2) |
| J2-M3, placement et annulation (Mariam) | **Accepté avec réserves** | W-1 entre répliques par une marge (D-084 point 8) ; EC-21 dépend du portefeuille ; essais sensibles au temps (J3-M1) |
| J2-M4, encaissements, gains, crédits, clôture (Mariam) | **Accepté avec réserves** | Recoupement au point d'arrêt (D-084 point 7, J3-M1) ; crochets d'essai à verrouiller (D-084 point 10, J3-M1) ; file BullMQ non vérifiée par le testeur ni à plusieurs répliques (J3-S1, J5-S3) |
| J2-M5, configuration, préavis, rôles (Mariam) | **Accepté avec réserves** | Refus à l'insertion d'une limite incohérente (D-085 point 3, J3-M1) ; **non vérifié par le testeur** (livré après son passage) : J3-S1 |
| J2-Y2, protocole version 6 (Yao) | **Accepté** | — |
| J2-S1, J2-S2, vérification (Seydou) | **Accepté** ; avis « oui, sous réserves » repris | Réserve 2 du testeur (J2-M5 non livré) levée côté livraison, pas côté vérification |

  Aucun livrable n'est renvoyé.
- **Écarts du testeur.** État et attribution de chacun : `PLAN.md` §5, « État des écarts à la clôture ». En bref — clos par cette clôture : EC-41 (6), EC-49 ; clos par le code, **à confirmer par Seydou** : EC-46 (a), EC-50 (a), EC-54 ; ouverts et attribués au jalon 3 : EC-25, EC-27, EC-30, EC-34 (archive), EC-36, EC-43, EC-44, EC-47 (b), EC-50 (d), EC-51, EC-52, EC-53, EC-55 ; ouverts, dépendant d'une réponse extérieure ou du décideur : EC-12, EC-21, EC-33, EC-39, EC-41 (5), EC-46 (c).
- **Intervention du coordinateur dans `tests/`.** Deux `it.fails` du testeur (EC-50 a dans `wallet-faults`, EC-54 dans `opening-race`), devenus verts après J2-M5, ont été passés en `it` et renommés « CLOSED (J2-M5) » sans toucher à leur corps. C'est conforme à ce que ces tests annoncent (un écart attendu qui réussit signale sa correction), mais **la clôture d'un écart appartient à son auteur** : Seydou la confirme ou la conteste dans `TEST-REPORT.md` en tête de J3-S1. **Même situation créée par cette clôture :** `documents.test.ts`, « EC-41 (6) », réussit depuis que `CHANGELOG.md` et le README de `@shivala/protocol` disent la version 6 ; je n'ai pas touché au test.
- **Critère que je m'étais fixé et qui n'est pas tenu.** La fiche J2-A1 disait que l'exécution de `npm run test:integration` sur l'image PostgreSQL 17 « bloque la clôture du jalon 2 ». **Elle n'a pas eu lieu** : aucun environnement d'agent n'a de démon Docker (vérifié encore aujourd'hui). Je propose de clore le jalon 2 **malgré cela**, en le disant : tout a tourné sur PostgreSQL 16.15, rien sur 17. Le critère passe en tête de J3-A1 et **bloque la clôture du jalon 3** ; il ne peut être levé que sur une machine qui a Docker, donc par une personne.
- **Versions.** `0.2.0` : `CHANGELOG.md` et `package.json` racine. Les constantes `VERSION` des paquets valent encore `0.0.0` (chacune est dans le dossier de son propriétaire) : à porter à `0.2.0` par chacun en tête de sa première tâche du jalon 3. L'étiquette `v0.2.0` se pose sur `main` après fusion, par le coordinateur.

## D-090 — Contrats d'ouverture du jalon 3 : les quatre codes d'alerte entrent au contrat ; une page de `voidedRounds` est cohérente à elle seule (EC-47 b)

- **Origine.** Technique (Awa), 2026-12-02 (J3-A0). Exécute D-080 point 4 et clôt EC-47 (b) côté contrat.
- **1. Codes d'alerte.** `STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED` et `ROUND_LEFT_OPEN` sont dans `OPERATIONAL_ALERTS`, tous à lever dès la première occurrence : dix-neuf codes. Leur sens est celui du tableau de D-080, inchangé. Suite : Mariam vide `BETS_LOCAL_ALERTS` et lit ses codes dans le contrat (J3-M1) ; `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` ne sont encore levés par personne (J3-M1 ; compteur du moteur en J3-K2).
- **2. Page de `voidedRounds`.** Le schéma de la réponse refuse une manche listée deux fois, un ordre autre que `chainIndex` strictement décroissant, et plus d'entrées que le nombre publié de manches invalidées. Ce sont les règles de `recentRounds` et du message `voided.rounds` : la passerelle ne peut plus recevoir une page que son propre message refuserait. Le schéma des totaux est exporté à part (`voidedRoundsTotalsSchema`) ; `voidedRoundsResponseSchema.entries` est conservé, le protocole client s'en sert.
- **Condition pour qui construit une page.** Le journal ne fait que grandir : lire les entrées **d'abord**, les totaux **ensuite** (ou les deux dans un même instantané). Dans l'ordre inverse, une manche invalidée entre les deux lectures ferait refuser une page honnête. Le service de mises lit déjà dans le bon ordre (`findVoidedRounds`) ; à ne pas inverser (Mariam).
- **Ce que le schéma ne montre toujours pas.** Qu'aucune manche invalidée ne manque à une page : deux manches invalidées sont rarement voisines dans la chaîne, un écart entre deux entrées est donc normal. Le contrôle « aucune manche ne manque » se fait sur l'historique et le journal réunis (J3-S2, J4-I5).

## D-091 — Le verrou du moteur actif est une clé du contrat ; qui a le droit d'écrire quoi dans Redis

- **Origine.** Technique (Awa), 2026-12-02 (J3-A0). Répond à la demande 1 de Koffi (J3-K1). Précise D-059 (E-1) et D-060 (cloisonnement, point 1).
- **1. La clé.** `REDIS_KEYS.engineActiveLock` vaut `shivala:engine:active-lock`, le nom que le moteur emploie depuis J3-K1. Sa valeur est un identifiant opaque du processus qui la tient, rien d'autre. C'est la seule clé du moteur qui expire. Prendre le verrou et incrémenter l'époque sont un seul geste atomique : le verrou dit **qui peut essayer**, l'époque dit **qui peut écrire**.
- **2. Pourquoi les droits comptent.** Qui peut supprimer le verrou ou écrire l'époque destitue le moteur actif : la manche en cours est invalidée et remboursée. Ce n'est pas un vol — personne n'y gagne —, mais c'est un moyen d'arrêter le jeu ou d'effacer une manche. Ces deux clés ne sont donc écrites que par le compte du moteur.
- **3. Tableau des droits Redis, par compte de service.** Il sert de cahier des charges au fichier de droits de J3-A1 et aux essais de J3-S2 (écriture étrangère refusée). « — » : aucun accès.

| Nom | Compte du moteur | Compte du service de mises | Compte des passerelles |
| --- | --- | --- | --- |
| `engineActiveLock`, `engineEpoch` | Lecture, écriture | — | — |
| `engineEventCursor`, `chainCursor` | Lecture, écriture | — | — |
| `roundSnapshot` | Lecture, écriture | — | Lecture |
| `gameConfig` | Lecture | Lecture, écriture | — |
| Flux `engine-events` | Écriture, lecture (reprise) | Lecture par le groupe `bets`, accusés | — |
| Flux `bets-events` | Lecture par le groupe `engine`, accusés | Écriture | — |
| Flux `engine-commands` | Lecture par le groupe `engine`, accusés | — | Écriture |
| Diffusion `broadcast` | Publication | Publication | Abonnement |
| Canal `sessions`, `sessionGeneration`, `shivala:session:owner:*` (D-092) | — | — | Lecture, écriture, publication, abonnement |
| File des crédits (BullMQ, préfixe du service de mises) | — | Lecture, écriture | — |

- **4. Limites, à écrire dans le fichier de droits.** Les groupes de consommateurs sont créés par le moteur (script de prise du verrou) et par le service de mises pour le sien : ces deux comptes ont `XGROUP CREATE` sur les flux concernés. La troncature des flux (D-079) se fera sous un compte d'exploitation, pas sous un compte de service. Aucun compte de service n'a `FLUSHALL`, `FLUSHDB`, `KEYS`, `CONFIG`, `DEBUG`, `SCRIPT FLUSH`, ni `CLIENT KILL`.
- **Correction demandée à Koffi (J3-K2).** `services/engine/src/redis/active-lock.ts` lit `REDIS_KEYS.engineActiveLock` au lieu de sa constante locale `ENGINE_ACTIVE_LOCK_KEY` (qui peut rester comme alias exporté). Je n'ai pas touché au moteur ; les deux valeurs sont égales aujourd'hui, un essai du contrat fixe le nom.

## D-092 — Une session par compte entre plusieurs passerelles : contrat interne (EC-36)

> **Amendée par D-095** (règle 3 : un titulaire relu dans Redis fait foi, quelle que soit sa génération ; le compteur se répare) **et complétée par D-096** (le « non couvert » ci-dessous : un jeton plus ancien que la session en cours ne la remplace pas).

- **Origine.** Technique (Awa), 2026-12-02 (J3-A0). Met en œuvre D-024 (produit : la nouvelle connexion remplace l'ancienne) quand la passerelle tourne en plusieurs processus. La fiche prévoyait d'écrire ce contrat « sur la proposition de Yao » : aucune proposition n'existe à l'ouverture du jalon, et J3-Y1 en a besoin pour commencer. Ce contrat est donc **ma proposition** ; Yao peut la faire amender avant d'écrire son code, par une demande au journal.
- **En clair.** Chaque connexion acceptée reçoit un numéro d'ordre tiré d'un compteur unique. Pour un même compte, la connexion au numéro le plus élevé est la session ; toute autre est évincée. La passerelle qui accepte une connexion l'inscrit dans Redis et prévient les autres.
- **Contrat** (`packages/protocol/src/internal/gateway-sessions.ts`).
  - `REDIS_KEYS.sessionGeneration` : compteur commun à tous les joueurs. La valeur prise par une connexion est sa **génération**. Deux connexions n'ont jamais la même.
  - `sessionOwnerKey(playerId)` (`shivala:session:owner:<joueur>`) : le **titulaire** de la session du joueur (`sessionHolderSchema` : joueur, génération, identifiant de la passerelle, identifiant de la connexion, instant). C'est lui qui fait foi. Il expire s'il n'est pas renouvelé (60 s par défaut).
  - `REDIS_PUBSUB_CHANNELS.sessions` : le signal `gateway.session_opened`, qui porte le titulaire. Il ne sert qu'à rendre l'éviction immédiate.
  - `sessionIsReplacedBy(connexion, titulaire)` : toute la règle — même joueur, génération strictement supérieure.
- **Règles pour la passerelle (J3-Y1).**
  1. Accepter une connexion = **un seul geste atomique** : incrémenter le compteur, écrire le titulaire, publier le signal.
  2. À la réception du signal, chaque passerelle évince ses connexions du même joueur de génération inférieure (`session.replaced`, fermeture 4001), y compris celle qui vient d'accepter : le chemin est le même avec une passerelle ou dix.
  3. **Le signal peut se perdre** (Pub/Sub). Chaque passerelle relit donc le titulaire de chacune de ses connexions à intervalle régulier (5 s par défaut) : un titulaire de génération supérieure évince la connexion ; le sien est renouvelé ; un titulaire absent est réécrit avec la **même** génération, seulement s'il est toujours absent. Deux sessions d'un compte peuvent donc coexister **5 secondes au plus**.
  4. Fermer une connexion ne supprime le titulaire que s'il la désigne encore.
- **Ce que cela protège, et ce que cela ne protège pas.** Aucun argent n'en dépend : pendant la fenêtre de 5 s, les deux connexions peuvent envoyer des demandes, et ce qui protège l'argent est ce qui le protège avec une seule connexion — le `requestId`, les deux emplacements par manche, les limites, tous arbitrés par la base. La règle « une session » est une règle d'usage et de lutte contre le partage de compte, pas un rempart d'argent.
- **Secret.** Rien de dérivé du jeton de session n'est écrit dans Redis ; rien ici ne concerne une manche.
- **Non couvert (seconde moitié de EC-36).** Un client évincé qui se reconnecte avec le même jeton évince à son tour son remplaçant. La génération ordonne des connexions, elle ne distingue pas deux appareils. Cela dépend du jeton de session (Q-13) et reste à J3-Y1. Le client, lui, ne se reconnecte pas de lui-même après `session.replaced` (`PROTOCOL.md` §6.7).
- **État de EC-36.** Contrat écrit ; l'écart reste **ouvert** jusqu'à l'essai à deux passerelles de J3-Y2 et de J3-S1.

## D-093 — Authentification des appels entre nos services : secret partagé et signature HMAC-SHA256

- **Origine.** Technique (Awa), 2026-12-02 (J3-A0). Tranche le choix laissé ouvert par D-060 (cloisonnement, point 2 : « secret partagé signé […] ou TLS mutuel »). La fiche demandait de le consigner « avec Mariam et Yao » : ils n'ont pas encore commencé J3-M1 ni J3-Y1 ; le choix est pris pour qu'ils partent de la même base, et se rediscute à la clôture du jalon si l'un des deux y trouve un obstacle.
- **Choix.** Chaque appel HTTP d'un de nos services à un autre (aujourd'hui : la passerelle vers l'API interne des mises ; demain l'accès du service client de D-066) est signé par **HMAC-SHA256 avec un secret partagé**, selon la même construction que la signature des appels au portefeuille (`WALLET-API.md` §7) : identifiant de clé, horodatage, valeur à usage unique, méthode, cible, empreinte du corps.
- **Pourquoi pas le TLS mutuel.** Il demande une autorité de certification, une distribution et une rotation de certificats que le projet n'a pas, et il ne peut pas être essayé dans les environnements des agents. La signature, elle, est déjà écrite, essayée et relue pour le portefeuille ; elle se teste sans infrastructure. Le TLS reste nécessaire pour chiffrer sur un réseau partagé : c'est une question de déploiement (J5), pas un substitut.
- **Contrat** (`packages/protocol/src/internal/internal-auth.ts`). Quatre en-têtes `x-shivala-key-id`, `x-shivala-timestamp`, `x-shivala-nonce`, `x-shivala-signature` ; texte signé de sept lignes, dont la première est `shivala-internal-v1` — elle n'est pas celle du portefeuille (`v1`), donc une signature faite pour l'un ne vaut jamais pour l'autre. Fenêtre de 30 s, mémoire des valeurs à usage unique de 90 s, secret d'au moins 256 bits. Le paquet fixe les noms et le texte ; il ne calcule rien (il sert aussi au navigateur).
- **Règles.**
  1. **Un secret par service appelant**, jamais partagé entre deux appelants, et **différent du secret du portefeuille**. L'appelé connaît, par identifiant de clé, l'appelant et les routes qui lui sont permises. Deux clés valides à la fois : on change un secret sans arrêt.
  2. L'appelé vérifie **avant de lire le corps** : en-têtes, signature (comparaison en temps constant), horodatage, valeur déjà vue. Échec : HTTP 401 sans détail, cause au journal, rien n'est appliqué.
  3. Hors développement, un service **refuse de démarrer** sans secret ; aucun secret, aucune signature dans un journal ni dans le dépôt.
- **Limites, à dire.** Les réponses ne sont pas signées. La mémoire des valeurs à usage unique est propre à chaque réplique : un appel rejoué vers une **autre** réplique dans la fenêtre est accepté — sans effet, toute route qui déplace de l'argent étant idempotente par `requestId`.
- **Qui, quand.** Signature côté passerelle : Yao (J3-Y1). Vérification côté service de mises : Mariam (J3-M1). Ils peuvent réemployer le code de signature du connecteur. Contrôle : Seydou (J3-S2, appel non signé, mal signé, rejoué, périmé : refusés).

## D-094 — Relecture de J3-CK1 et J3-K1 : reprise acceptée avec réserves ; refus d'un encaissement pendant une reprise ; les deux passes d'intégration tournent toujours

- **Origine.** Technique (Awa), 2026-12-02 (J3-A0). Relecture par lecture du code (`redis/recovery.ts`, `redis/active-lock.ts`, `engine-candidate.ts`, la reprise dans `round-machine.ts`) et par exécution des suites. Les constats détaillés, adressés à chacun, sont au journal.
- **1. Verdict.** J3-CK1 et J3-K1 sont **acceptées avec réserves**. Aucun constat bloquant. EC-52 et EC-53 sont **corrigés par le code**, les essais du testeur réussissent tels qu'écrits ; leur clôture appartient à Seydou.
- **2. Une reprise ne révèle pas une graine qui vaut encore quelque chose.** Question posée : la graine sort-elle alors qu'une mise ou un encaissement de la manche peut encore être accepté ? **Une mise, oui ; un gain, non.** Entre l'écriture de l'invalidation dans Redis (la graine devient publique) et son application par le service de mises, celui-ci peut encore accepter et débiter une mise sur cette manche. Elle ne peut pas gagner : (a) le seul qui décide un encaissement est le moteur, et le nouveau moteur refuse tout sur une manche invalidée ; (b) l'ancien moteur ne peut plus rien écrire, la prise du verrou et le changement d'époque étant un seul geste ; (c) le service de mises applique les événements dans l'ordre, et tout encaissement placé après l'invalidation est une anomalie sans paiement ; (d) la mise est remboursée au pair par l'invalidation, ou annulée par le refus du moteur — jamais les deux (`ENGINE_EVENT_BET_EFFECTS` : un refus sur une mise déjà remboursée est sans effet). Connaître le point d'arrêt d'une manche invalidée ne rapporte donc rien, et ne dit rien de la manche suivante. **Affirmé par lecture du code et par les essais de Koffi ; non vérifié par le testeur** : J3-S2 (mise placée entre l'invalidation et son application ; encaissement injecté après l'invalidation).
- **3. Encaissement lu pendant une reprise.** Le moteur qui reprend ne connaît pas les mises de la manche interrompue : une demande d'encaissement relue reçoit `BET_NOT_FOUND`, alors que la mise existe et sera remboursée. Aucun argent n'en dépend, mais le message est faux pour le joueur. **Décision :** tant que la manche vivante est une manche **reprise**, le moteur refuse toute demande d'encaissement par un code qui parle de la manche, pas de la mise : `ROUND_NOT_RUNNING` si elle a été laissée en `BETTING`, en `RUNNING` ou déjà invalidée ; `CASHOUT_TOO_LATE` si elle a été laissée en `CRASHED`. La commande ne porte pas de manche et le moteur ne reconstruit pas le registre : la même réponse est donc faite à toute demande pendant ce temps, ce qui ne révèle rien (l'état de la manche est public). Aucun changement de contrat : les deux codes existent. Koffi, J3-K2. La passerelle n'a rien à changer (son délai de 2 000 ms, D-080, se déclenche avant pendant une bascule).
- **4. Un seul chemin vers le rôle de moteur actif en exploitation.** `takeEpochAndReadPosition` (époque fournie) ne regarde pas le verrou : un moteur lancé ainsi destitue le titulaire du verrou sans le prendre, puis est destitué à son tour par le premier secours qui trouve le verrou libre — deux manches invalidées pour rien. Le processus de J3-K2 passe **toujours** par `createEngineCandidate` ; l'époque fournie est réservée aux essais et refusée hors développement.
- **5. Un secours qui prend le verrou puis refuse de démarrer.** Il a déjà pris l'époque : si le moteur précédent était seulement lent (renouvellement en retard de plus de 3 s), il est destitué et il ne reste **aucun** moteur, avec une manche ouverte et des mises débitées jusqu'à l'intervention d'une personne. À faire (Koffi, J3-K2) : avant de demander le verrou, le candidat fait **à blanc, en lecture seule**, tout ce que le démarrage vérifiera (position, cohérence, chaîne de graines et sel) et ne demande le verrou que si ce contrôle passe ; le contrôle est refait après la prise. Et le processus sort en erreur avec le code du refus. Que l'absence de moteur actif soit **alertée** est à décider avec Mariam et Koffi avant J3-A1 (mesure « verrou tenu » du moteur, ou alerte du service de mises sur une manche ouverte sans événement) ; aucun code d'alerte n'est ajouté aujourd'hui.
- **6. Troncature de `engine-events` (complément de D-079, demande 2 de Koffi).** La reprise relit le flux depuis l'ouverture de la dernière manche. Règle ajoutée : **la troncature ne supprime jamais l'événement `engine.round_opened` de la dernière manche ouverte, ni rien de ce qui le suit.** Mariam et Koffi, J5.
- **7. `npm run test:integration` : les deux passes tournent toujours** (demande 3 de Koffi). `scripts/test-integration.sh` lance la passe parallèle puis la passe en série, quelle que soit l'issue de la première, et échoue si l'une échoue. `CONVENTIONS.md` §8 est corrigé.
- **8. Arrêt volontaire du moteur.** D-056 règle 3 (produit) dit qu'arrêter le moteur invalide la manche en cours, sous le motif `ENGINE_FAILOVER`. Maintenant que la bascule existe, chaque mise à jour du moteur invaliderait donc une manche. **Question Q-27 au décideur** (journal) ; rien ne change d'ici sa réponse.
- **9. Durée de vie du verrou (3 s).** Valeur de départ acceptée. Elle fixe un compromis : plus courte, une panne coûte moins de temps mais un moteur simplement ralenti est destitué et sa manche invalidée ; plus longue, l'inverse. À régler sur la mesure en charge et sur le taux de manches invalidées (J5-S3, J5-S4), pas avant.

## D-095 — Session entre passerelles : un titulaire relu dans Redis fait foi, et le compteur se répare (amende D-092)

- **Origine.** Technique (Awa), 2026-12-02. Répond au constat de Seydou (`TEST-REPORT.md` §13.1, EC-36 point a) et à sa demande au journal.
- **Le défaut, en clair.** D-092 range les connexions d'un compte par un numéro d'ordre tiré d'un compteur. Si Redis perd ses données, le compteur repart de 1. Une connexion restée ouverte porte alors un grand numéro (5 000), la connexion suivante du même compte un petit (3). La règle de D-092 ne savait évincer qu'une connexion de numéro **inférieur** : aucune des deux n'était évincée, et le compte gardait deux sessions sans limite de durée.
- **Décision.**
  1. **Un signal et une relecture ne se jugent pas de la même façon.** Un signal peut arriver en retard : on continue de le juger par le numéro (`sessionIsReplacedBy`, inchangée). Un titulaire **relu dans Redis** est le présent : s'il désigne une autre connexion du même compte, la connexion qui le relit est évincée, **quel que soit le numéro**. Nouvelle fonction `judgeHolderReread`, quatre verdicts : renouveler (c'est moi), réécrire (personne), évincer (numéro supérieur : le cas ordinaire d'un signal perdu), évincer pour **compteur revenu en arrière** (numéro inférieur ou égal). Ce dernier cas est journalisé et compté par la passerelle.
  2. **Le compteur se répare.** Le geste atomique qui accepte une connexion lit le titulaire en place et prend `nextSessionGeneration` : le compteur incrémenté, ou le numéro du titulaire plus un si le compteur n'est pas au-dessus ; il réécrit alors le compteur. Tant qu'un titulaire existe, le numéro d'un compte ne redescend jamais, et l'éviction passe par le chemin ordinaire.
  3. **Écriture « seulement si absent » refusée.** Quand une passerelle veut réécrire un titulaire absent et que quelqu'un l'a devancée, elle relit et juge aussitôt, sans attendre 5 s.
- **Ce que cela garantit.** Après une perte du compteur, deux sessions d'un compte coexistent **5 secondes au plus** (la durée déjà admise par D-092 pour un signal perdu), au lieu de sans fin. Prouvé au contrat : quelle que soit la paire de numéros, une relecture laisse exactement une des deux connexions (`gateway-sessions.test.ts`).
- **Limite, à dire.** Si Redis perd ses données dans les 5 secondes qui suivent un remplacement, la connexion qui reste peut être l'ancienne et non la nouvelle : le joueur évincé se reconnecte. Une seule session subsiste dans tous les cas, et aucun argent n'en dépend (D-092).
- **Pas de nouvelle alerte.** Une perte des données de Redis est un incident bien plus large (époque du moteur, curseurs) : le moteur refuse alors de démarrer, et c'est cela qui alerte.
- **Autre point de Seydou (b).** `*`, `?`, `[` sont permis dans un identifiant de joueur : les droits Redis de D-091 s'écrivent sur le **préfixe** `shivala:session:owner:`, et personne ne construit un motif à partir d'un identifiant (J3-A1, J3-Y1).
- **`engineActiveLock` sans schéma** (remarque de Seydou) : accepté tel quel. Sa valeur est un identifiant opaque choisi par le moteur ; son contenu est contrôlé à l'exécution par le testeur, pas par le contrat.
- **Mise en œuvre.** Yao (J3-Y1). `sessionIsReplacedBy` ne change pas : l'essai « FACTS » du testeur reste vrai pour le signal ; son commentaire (« deux sessions, sans fin ») est à revoir par Seydou.

## D-096 — Intégration Bet360 simulée (décision produit du 2026-12-02) ; jeton de session simulé (lève Q-13 par simulation)

- **Décision du propriétaire du produit, mot pour mot (2026-12-02).** « simuler un contrat d'intégration avec un compte Jon Do qui à 5 000 000 de FCFA dans son compte pour ne pas que cela soit un point bloquant ».
- **Lecture retenue.** Bet360 n'a pas encore répondu sur l'intégration (jeton de session : Q-13 = P-4 ; questions P-1 à P-3 de `WALLET-API.md`). Pour que rien ne bloque, l'équipe **simule le côté Bet360** : une plateforme simulée, de développement uniquement, qui délivre un jeton de session au joueur de démonstration « Jon Do » et tient son compte (5 000 000 F CFA) dans le portefeuille simulé. La passerelle (J3-Y1) et le client (J4) se construisent contre ce contrat simulé. **Le jour où Bet360 répond, on remplace le simulateur sans toucher au reste.**
- **Statut de tout ce qui suit.** Ce qui est produit est la décision de simuler et le compte Jon Do. **La forme du jeton, sa durée, les règles ci-dessous sont des choix techniques d'Awa, PROVISOIRES : des hypothèses de simulation, à confirmer ou à remplacer par Bet360.** Aucune n'engage Bet360. Document de référence : `docs/INTEGRATION-SIMULEE.md`.
- **Le jeton simulé, en clair.** Un texte en trois parties séparées par un point : le mot fixe `shsim1` (qui le rend reconnaissable comme simulé), le contenu, la signature.
  - **Contenu** (lisible par tous, il ne cache rien) : émetteur (`bet360-simulator`), clé de signature, identifiant de la session Bet360, identifiant du joueur, pseudo affiché, devise (`XOF`), instant d'émission, instant d'expiration.
  - **Signature** : HMAC-SHA256 du début du jeton, avec une clé de développement **publiée dans le dépôt** (D-097). La passerelle vérifie le jeton **sans aucun appel réseau**.
  - Ce n'est volontairement **pas** un JWT : pas d'en-tête, pas de choix d'algorithme, rien qu'une bibliothèque interpréterait à notre place.
- **Durée de vie.** 5 minutes par défaut (réglable de 1 seconde à 1 heure). Un jeton sert à **ouvrir** une connexion, pas à la garder.
- **Connexion ouverte quand le jeton expire : elle reste ouverte.** Le jeton est vérifié une fois, à l'ouverture. Couper un joueur en pleine manche parce qu'un jeton de 5 minutes a expiré l'empêcherait d'encaisser. C'est la recommandation déjà faite au décideur le 2026-11-28 ; le code de fermeture 4002 reste réservé au refus à l'ouverture.
- **Obtenir un nouveau jeton.** Le client en demande un **neuf avant chaque connexion**, la première comprise, à la page qui héberge le jeu — en simulation : `POST /sim/session` de la plateforme simulée (D-098). Après une fermeture 4002, même geste.
- **Le client évincé qui revient avec le même jeton (seconde moitié de EC-36, non couverte jusqu'ici).** Règle d'admission `sessionMayReplaceHolder` : **un jeton émis avant l'ouverture de la session en cours du compte ne peut pas la remplacer.** Le client évincé qui représente son ancien jeton est refusé (4002). Pour revenir, il lui faut un jeton neuf, donc un geste du joueur sur la page Bet360 — et alors, conformément à D-024, la nouvelle connexion remplace l'ancienne. Deux clients qui gardent chacun leur jeton ne peuvent plus s'évincer en boucle. La règle ne demande aucune clé Redis de plus : elle compare l'instant d'émission du jeton à `openedAtMs` du titulaire, dans le geste atomique de D-092.
  - **Limites, à dire.** (a) Deux horloges sont comparées (plateforme, passerelle) : avec un écart de d entre elles, un jeton neuf peut être refusé pendant d après un remplacement ; le client en redemande un. (b) Un client qui redemande un jeton neuf en boucle évince encore son remplaçant à chaque fois : seule la plateforme Bet360, qui connaît les connexions d'un compte, peut y mettre fin. À demander à Bet360.
- **Le jeton est lié à la réponse du portefeuille (EC-50 d, en simulation).** La passerelle appelle toujours `POST /session/validate` (SPEC §6, inchangée), qui dit si le compte est bloqué et donne `limits` ; elle refuse la connexion si la réponse nomme un autre joueur ou une autre devise que le jeton.
- **Une seule pièce à changer le jour venu.** La passerelle a **un module** qui transforme un jeton en « session vérifiée » (`verifiedSessionSchema` : joueur, pseudo, devise, session Bet360, émission, expiration) ou en refus. Tout le reste de la passerelle lit la session vérifiée, jamais le jeton. Ces six informations sont aussi **la liste de ce que le vrai mécanisme Bet360 devra fournir**.
- **Secret.** Le jeton n'est jamais journalisé, jamais écrit dans Redis, jamais transmis à un autre service que le connecteur portefeuille. Les journaux nomment `sessionId`. Les raisons d'un refus (`SESSION_REFUSAL_REASONS`) vont au journal ; le joueur reçoit `UNAUTHENTICATED` sans détail.
- **Transmission du jeton à l'ouverture.** Contrainte ferme : **jamais dans l'URL** (elle finit dans les journaux). Le moyen exact appartient au protocole client, donc à Yao (`PROTOCOL.md`, J3-Y1) ; recommandation : un premier message, attendu 5 secondes.
- **Contrat.** `packages/protocol/src/internal/session-admission.ts` (contrat de production) et `packages/protocol/src/internal/simulated/session-token.ts` (entrée séparée `@shivala/protocol/simulated`), avec un **jeton de référence** que la plateforme doit produire et la passerelle accepter à l'identique.
- **État de Q-13.** **Levée par simulation, à confirmer par Bet360.** Elle ne bloque plus J3-Y1 ; elle bloque toujours la mise en ligne.
- **Ce que la simulation ne dit pas.** Rien du vrai jeton Bet360 (format, durée, révocation), ni de la façon dont la page Bet360 le remet au jeu.

## D-097 — La simulation ne tourne jamais, et n'est jamais acceptée, hors développement

- **Origine.** Technique (Awa), 2026-12-02. Condition de D-096 : une plateforme qui délivre des jetons à qui le demande, signés par une clé publique, serait une porte ouverte si elle atteignait la production.
- **En clair.** La clé qui signe les jetons simulés est **écrite dans le dépôt** : n'importe qui peut fabriquer un jeton « Jon Do ». C'est voulu, et c'est pourquoi un jeton simulé ne doit rien valoir ailleurs qu'en développement. Sept verrous, indépendants les uns des autres.
  1. **Deux clés pour allumer la simulation.** Il faut `BET360_INTEGRATION_MODE=simulated` **et** `NODE_ENV` valant `development` ou `test` (D-085 point 5 : tout le reste, absent compris, est strict). Variable absente : mode `real` — la simulation n'est jamais un choix par défaut. `simulated` hors développement, ou une valeur inconnue : **le service refuse de démarrer** (`resolveIntegrationMode`).
  2. **La plateforme simulée refuse d'être créée** hors développement, hors mode simulé, avec une clé qui n'est pas une clé de développement, ou avec un compte qui n'est pas un compte de démonstration (`listSimulationStartRefusals`, cinq motifs). Elle n'écoute que sur `127.0.0.1`. Le portefeuille simulé s'aligne : aujourd'hui il ne refuse que `NODE_ENV=production` (Mariam, J3-M0).
  3. **Tout est reconnaissable.** Un jeton simulé commence par `shsim1.` ; sa clé s'appelle `dev-sim-…` ; son secret commence par `dev-only-not-a-secret` ; un compte de démonstration s'appelle `sim-…`.
  4. **La simulation ne peut signer qu'avec une clé de développement.** Un vrai secret collé là par erreur est refusé : il ne sera jamais employé pour signer des jetons de démonstration.
  5. **Un service qui n'est pas en mode simulé refuse tout jeton `shsim1.` avant tout autre contrôle** et lève l'alerte `SIMULATED_TOKEN_PRESENTED` (au plus une par minute et par processus, avec le compte). Quelqu'un essaie du matériel de développement ici, ou un client vise le mauvais environnement.
  6. **Hors développement, un service refuse de démarrer** si l'un de ses identifiants de clé est de la forme `dev-sim-…` ou si l'un de ses secrets — portefeuille, appels internes (D-093), session — commence par `dev-only-not-a-secret`.
  7. **Tant que Bet360 n'a pas répondu, la passerelle n'a aucun vérificateur de jeton réel : en mode `real` elle refuse de démarrer.** Elle ne peut donc pas être mise en ligne par mégarde avec la seule simulation.
- **Séparation dans le code.** Le contrat simulé est une **entrée à part** du paquet (`@shivala/protocol/simulated`) ; la racine ne l'exporte pas, et un essai le vérifie. Ce dont un service de production a besoin pour **reconnaître et refuser** la simulation est dans le contrat de production (`session-admission.ts`).
- **Contrat ajouté.** `OPERATIONAL_ALERTS.SIMULATED_TOKEN_PRESENTED` (vingtième code) ; `INTEGRATION_MODE_ENV`, `resolveIntegrationMode`, `isDevelopmentEnvironment`, `looksLikeSimulatedSessionToken`, `isSimulationKeyId`, `isDevelopmentSecret`. `.env.example` : `BET360_INTEGRATION_MODE=simulated` remplace `WALLET_MODE=mock`, que personne ne lisait.
- **Ce que ces verrous ne font pas.** Ils ne protègent pas contre quelqu'un qui peut modifier le code ou l'environnement d'un service de production. Ils protègent contre l'erreur de déploiement et contre le matériel de développement présenté de l'extérieur. La relecture humaine avant mise en ligne (Q-5) doit vérifier `NODE_ENV` et `BET360_INTEGRATION_MODE` de chaque service.
- **Mise en œuvre.** Mariam (J3-M0), Yao (J3-Y1). Contrôle : Seydou (J3-S2) — jeton simulé présenté à une passerelle en mode réel, démarrage refusé dans chacun des cas ci-dessus.

## D-098 — Plateforme Bet360 simulée, compte de démonstration « Jon Do », réponses provisoires à P-1, P-2 et P-3

- **Origine.** Produit pour le compte (décision du 2026-12-02, D-096) ; technique (Awa) pour le reste, **provisoire**.
- **Qui la possède.** **Mariam**, dans `services/wallet-connector/src/simulated/`, à côté du portefeuille simulé et dans le même processus : la plateforme délivre le jeton, le portefeuille le reconnaît dans `POST /session/validate`. Tâche J3-M0.
- **Ce qu'elle expose.** Une seule route, `POST /sim/session` : « la page Bet360 remet un jeton au jeu ». On nomme un joueur de démonstration ; `sessionId: null` ouvre une nouvelle session Bet360, un `sessionId` connu demande un jeton neuf de la même session. La réponse porte le jeton et, à côté, ce qu'il dit (joueur, pseudo, devise, session, émission, expiration) : le client n'a jamais à lire le jeton. Pas de solde dans la réponse. La route n'est pas signée (elle tient lieu d'une page chargée par un joueur connecté) ; elle n'existe qu'en développement (D-097).
- **Le compte de démonstration.**
  - Joueur **« Jon Do »**, identifiant stable **`sim-jon-do`**, devise XOF, solde de départ **5 000 000 F CFA** (entier). De l'argent fictif : il n'existe que dans la mémoire du portefeuille simulé.
  - **Création** : au démarrage du portefeuille simulé, de façon idempotente — si le compte n'existe pas, il est créé avec le solde de départ ; s'il existe, son solde n'est pas touché.
  - **Remise à zéro** : par une fonction (jamais une route HTTP), qui ramène le solde à 5 000 000 **sans effacer la mémoire des mouvements** (`txId`) : un mouvement rejoué après la remise à zéro reçoit toujours sa première réponse. Redémarrer le portefeuille simulé remet aussi le compte à 5 000 000, mais efface cette mémoire : à faire entre deux manches, sur une base de développement réinitialisée, sinon le rapprochement (J3-M2) signalera des écarts attendus.
  - D'autres comptes de démonstration (`sim-…`) peuvent être configurés pour les essais à plusieurs joueurs ; par défaut, Jon Do seul.
- **Réponses provisoires du simulateur, chacune réglable** (`simulatedIntegrationSettingsSchema`).

| Question | Réponse provisoire (valeur par défaut) | Autre réglage |
| --- | --- | --- |
| **P-1** — contenu de `limits` | **Objet vide.** Les limites d'un joueur sont appliquées par le portefeuille, qui refuse le débit ; le jeu n'en lit aucun champ (recommandation R-9) | N'importe quel objet JSON, pour vérifier que le jeu le transporte sans le lire |
| **P-2** — bonus et freebets | **Un seul solde, d'argent réel.** Ni bonus ni freebet ; la mise en est débitée, le gain y est crédité en entier | Aucun : toute autre réponse demande de nouveaux champs au contrat, donc une nouvelle version de `WALLET-API.md` |
| **P-3** — débit reçu après son annulation ; annulation d'un débit inconnu | Celle de D-051, inchangée : annulation d'un débit inconnu = `OK` sans mouvement, **mémorisée** ; le débit qui arrive ensuite est **refusé** (`DEBIT_ROLLED_BACK`), jamais appliqué | `DEBIT_NOT_FOUND` (rien n'est mémorisé) ; débit tardif **appliqué** — reproduit EC-21 : le joueur perd sa mise pour une mise qui n'existe pas |

- **P-3 et EC-21 : rien n'est levé.** Avec le réglage par défaut, Jon Do ne peut pas perdre une mise annulée. Cela **ne dit rien** du portefeuille réel : EC-21 reste ouvert et bloque toujours la mise en ligne. Le réglage « débit tardif appliqué » existe pour que l'équipe répète le pire cas et que le rapprochement ait un écart à trouver.
- **Critère d'acceptation voulu par le propriétaire du produit.** « Jon Do peut miser et encaisser de bout en bout et son solde est juste au franc près » : fiche J3-M0 (par le service de mises), puis J3-S1 (par WebSocket, avec un jeton de la plateforme).
- **Contrat.** `packages/protocol/src/internal/simulated/platform.ts` : `JON_DO_DEMO_ACCOUNT`, `SIMULATED_PLATFORM_API`, `SIMULATED_INTEGRATION_DEFAULTS`, `SIMULATED_PLATFORM_DEV_KEY`, `listSimulationStartRefusals`.
- **Le pseudo affiché.** Le jeton porte le pseudo (« Jon Do ») : en simulation, la **source** du pseudo de R-8 est donc le jeton. Son **format masqué** dans le fil public reste la question R-8, non tranchée ; rien n'est ajouté à l'API des mises aujourd'hui.


## D-099 — Le back-office entre dans le périmètre ; plateforme multi-opérateurs (lève D-033)

- **Origine.** Produit (Oumarou Sabaly), 2026-12-04. **Remplace D-033.**
- **Décision, mot pour mot.** « il faut les back-offices maintenant ». Réponses du propriétaire aux deux questions de cadrage :
  1. **Exploitation** : « Bet360 ET des opérateurs tiers ». Le jeu sera aussi proposé à d'autres sites de paris : il faut une vraie plateforme **multi-opérateurs** — chaque opérateur avec son portefeuille (son API, ses clés), sa devise, ses réglages et limites, ses joueurs, ses rapports, ses utilisateurs du back-office, cloisonnés. Contexte donné : Bet360 (Noventis SAS, Côte d'Ivoire, XOF) vise aussi le Burkina Faso, le Cameroun, le Togo, le Bénin, le Tchad et le Mali ; une entité par pays est probable (XOF et XAF au moins).
  2. **Modules de la première version, tous** : (a) suivi en direct et exposition, avec la pause du jeu ; (b) réglages et limites, avec préavis et validation à deux personnes ; (c) rapports et finance, par jour, opérateur et pays, exports comptables et réglementaires (LONACI en Côte d'Ivoire) ; (d) joueurs et service client (historique, blocage, crédits refusés à payer, vérification d'une manche).
- **Ce qui suit de la décision.** Un dossier de conception (`docs/BACKOFFICE.md`), à valider par le propriétaire avant toute construction (D-100) ; un jalon 6 au plan ; des décisions techniques (D-101 à D-112) dont plusieurs attendent une réponse du propriétaire (Q-28 à Q-37).
- **Ce qui ne change pas.** Toutes les règles d'argent et d'équité en vigueur (SPEC §7, §8 ; D-027, D-055, D-063, D-066…). Le back-office ne modifie jamais une ligne d'argent ; il passe par les mêmes garde-fous qu'une personne qui écrirait en base.
- **Jusqu'à la livraison du jalon 6**, la configuration se change toujours par insertion contrôlée (`RUNBOOK.md` §3), comme le décrivait D-033.

## D-100 — La conception d'abord ; le jalon 6 ne démarre qu'après la validation du propriétaire

- **Origine.** Technique (Awa), 2026-12-04.
- **Porte franchie le 2026-12-04 (D-113)** : dossier validé, construction lancée ; la condition « après la clôture du jalon 3 » est levée (ce qui reste ouvert du jalon 3 est listé dans `PLAN.md` §8 bis). Texte d'origine :
- **Choix.** `docs/BACKOFFICE.md` est soumis au propriétaire du produit. **Aucune tâche de construction du jalon 6 ne commence avant sa validation et avant ses réponses à Q-28, Q-29, Q-30, Q-31, Q-34 et Q-37**, qui changent les contrats. Les autres (Q-32, Q-33, Q-35, Q-36) ne bloquent qu'une partie (exports réglementaires, relevé mensuel, annonce aux opérateurs, fil public) et peuvent arriver pendant la construction.
- **Ordre ensuite.** Les contrats d'abord (J6-A1), comme aux jalons 1 à 3 ; puis le schéma, le portefeuille, le moteur et la passerelle ; puis les services ; puis l'interface ; puis la vérification indépendante (`PLAN.md` §8 bis).
- **Place dans le plan.** Le multi-opérateurs touche le cœur (identité d'un joueur, limites, exposition, portefeuille). Le jalon 6 se construit **après la clôture du jalon 3** (J3-A2), et la vérification complète du jalon 5 porte sur la version multi-opérateurs : **J5 passe après J6**.

## D-101 — Vocabulaire ; un joueur est le couple (opérateur, identifiant)

- **Origine.** Technique (Awa), 2026-12-04. Actée pour la conception ; s'applique quelle que soit la réponse à Q-28.
- **Choix.** *Plateforme* : l'installation qui sert plusieurs opérateurs. *Opérateur* (`operatorId`, identifiant court et stable, par exemple `bet360-ci`) : une entité qui propose le jeu, avec son portefeuille, sa devise, sa licence. *Salle* (`roomId`) : un moteur, une chaîne de graines, un sel, une configuration de tirage ; tous les joueurs d'une salle voient la même course. **Joueur** : le couple (`operatorId`, `playerId`) — deux opérateurs peuvent avoir chacun un joueur `12345`.
- **Règle.** Tout contrat, toute table, toute clé Redis qui nomme un joueur nomme aussi son opérateur. Le moteur, qui ne connaît que des mises, n'est pas concerné. `request_id` reste unique pour toute l'installation (D-062).

## D-102 — Manches partagées dans une salle commune ; la salle est l'unité du moteur

- **Origine.** Technique (Awa), 2026-12-04. ~~Proposée — attend Q-28.~~ **Actée le 2026-12-04 : recommandation validée par le propriétaire du produit (D-113).** La V1 tourne avec une seule salle partagée ; les tâches « plusieurs salles à la fois » sortent de la V1.
- **Constat.** Le jeu est déjà, par construction, en manches partagées : un moteur, une chaîne, une manche diffusée à toutes les passerelles ; le moteur ignore joueurs et devises (`BACKOFFICE.md` §3.1).
- **Choix proposé.** (1) La **salle** devient l'unité du moteur ; `roomId` entre dès le jalon 6 dans les contrats, les événements, les clés Redis et la base. (2) La V1 fonctionne avec **une seule salle, partagée par tous les opérateurs**. (3) Une salle séparée s'ouvre quand un régulateur ou un contrat l'exige ; faire tourner plusieurs salles à la fois est chiffré à part (trois tâches conditionnelles du jalon 6).
- **Conséquences à connaître.** La marge, le multiplicateur maximal et les durées sont **communs à tous les opérateurs d'une salle** (ils entrent dans le tirage ou l'horloge du moteur). Le risque des opérateurs est corrélé (une grosse manche les touche tous) ; chacun reste borné par son propre plafond. Une seule chaîne à publier et à vérifier.
- **Écarté par défaut.** Manches séparées pour chaque opérateur : un moteur, une chaîne, un sel, une preuve datée (R-10) et une page de vérification par opérateur ; coût et exploitation multipliés ; fil vide chez un petit opérateur. Reste possible par la salle dédiée.

## D-103 — Hébergement : une plateforme centrale, et le même code installable à part

- **Origine.** Technique (Awa), 2026-12-04. ~~Proposée — attend Q-29.~~ **Actée le 2026-12-04 : plateforme centrale Bet360 (D-113).** L'installation nationale reste une possibilité de l'architecture ; rien ne la construit en V1 (D-116).
- **Choix proposé.** Une plateforme centrale exploitée pour tous les opérateurs (plus un environnement de recette). Le code ne suppose jamais qu'il n'existe qu'une installation : une **installation nationale** (un pays, un ou plusieurs opérateurs) se déploie avec le même code si un régulateur exige que serveurs ou données restent dans le pays. Chaque installation est multi-opérateurs et a sa base, son Redis et ses salles ; un serveur PostgreSQL par environnement (D-085 point 7) reste la règle.

## D-104 — Devises : un opérateur, une devise ; aucune conversion d'argent

- **Origine.** Technique (Awa), 2026-12-04. ~~Proposée — attend Q-30.~~ **Remplacée en partie par D-114 et D-115 (2026-12-04)** : les devises de la V1 sont XOF, EUR et USD (pas XAF pour l'instant), EUR et USD ont des centimes ; la consolidation est indicative. Les points (1), (2) et (5) ci-dessous restent vrais ; (3) et (4) sont remplacés.
- **Choix proposé.** (1) Un opérateur a une devise, fixée à sa création ; la `currency` de `session/validate` doit être la sienne. (2) **Aucune conversion d'argent, jamais** : mise, gain, remboursement, limites et plafonds sont dans la devise de l'opérateur. (3) Montants entiers dans l'unité de la devise ; **V1 : devises sans décimales seulement, XOF et XAF** (une devise à centimes demande une décision sur l'unité et sur l'arrondi de D-021). (4) Consolidation pour l'affichage et les rapports plateforme seulement, au taux déclaré et daté, saisi à deux personnes ; recommandation : consolider en XOF, XAF = XOF à la parité fixe. (5) Le fil public porte la devise de chaque montant.
- **Contrat.** `CURRENCIES` passe à `['XOF', 'XAF']` avec l'exposant de chaque devise ; `amountXofSchema` garde son nom pour la compatibilité ; un schéma de montant générique accompagne la devise (J6-A1).

## D-105 — Isolation des données : une base par installation, `operator_id` partout, sécurité au niveau des lignes pour le back-office

- **Origine.** Technique (Awa), 2026-12-04.
- **Choix.** (1) Tables de salle sans `operator_id` (`rounds`, configuration de salle, événements du moteur) ; tables propres à un opérateur avec `operator_id` obligatoire et immuable (mises, mouvements, exposition, crédits refusés, joueurs, blocages, suspensions, configuration d'opérateur, demandes, clôtures, utilisateurs, audit). (2) Le service de mises (`shivala_bets`) écrit pour tous les opérateurs, comme aujourd'hui. (3) **Le back-office lit sous un rôle dédié, `shivala_backoffice`, soumis à la sécurité au niveau des lignes de PostgreSQL** : chaque transaction fixe par `SET LOCAL` les opérateurs de la portée de l'utilisateur ; un défaut du code de l'API ne peut pas montrer les joueurs d'un opérateur à un autre. (4) Installation séparée (D-103) quand la loi l'exige.
- **Écarté.** Une base par opérateur : une manche partagée n'existerait pas une seule fois, migrations multipliées, rapports plateforme par assemblage.
- **Preuve demandée.** J6-S1 : un utilisateur de l'opérateur A tente de lire B par chaque route et directement en SQL sous le rôle du back-office.

## D-106 — Réglages par portée ; préavis conservé ; double validation ; la suspension reste le seul levier immédiat

- **Origine.** Technique (Awa), 2026-12-04. Applique D-055, D-063, D-072, D-085 à plusieurs portées.
- **Répartition des seize clés.** **Salle** : `houseEdgeBps`, `maxMultiplierCents`, `bettingDurationMs`, `crashedDurationMs`, `growthRatePerMs`, `slotsPerPlayer`, `syncIntervalMs`, `engineFailoverMaxMs`, `betIntakeGuardMs`. **Opérateur** : `currency` (fixée à la création), `minBet`, `maxBet`, `maxPayoutPerBet`, `maxRoundExposure`, `requestsPerSecondLimit`, `creditAlertAfterMs`. **Plages autorisées** : pour chaque clé d'opérateur, un minimum et un maximum fixés par la plateforme (contrat).
- **Règles.** Le préavis de 24 heures, imposé par la base, s'applique par (portée, clé) aux cinq clés liées (deux de salle, trois d'opérateur) ; quatre changements en attente au plus par (portée, clé) ; cohérence des limites par opérateur ; recontrôle et verdict par le service de mises, inchangés. **Tout changement de réglage se fait à deux personnes** (`BACKOFFICE.md` §4.3) ; **le préavis court de la validation**, qui insère la ligne : une demande non validée n'est pas une annonce. Le principe de D-063 tient : en moins de 24 heures, le seul levier est la suspension.
- **Ce qui n'est pas tranché.** ~~Q-35~~ (tranchée le 2026-12-04 : préavis contractuel de 30 jours, D-117), Q-19 et Q-22 (inchangées).

## D-107 — Pause de la salle et suspension d'un opérateur

- **Origine.** Technique (Awa), 2026-12-04. Dépend de la réponse à Q-27 pour la pause de la salle (toujours ouverte au 2026-12-04 : la pause en fin de manche se construit sur la recommandation, marquée provisoire).
- **Choix.** (1) **Suspension d'un opérateur** : les nouvelles mises de ses joueurs sont refusées (`GAME_SUSPENDED`), un message s'affiche ; les mises déjà acceptées vont au bout de leur manche ; les autres opérateurs ne sont pas touchés. (2) **Pause de la salle** (plateforme seulement) : le moteur termine la manche en cours puis n'en ouvre plus, jusqu'à la reprise ; c'est la réponse recommandée à Q-27. L'ordre passe au moteur par une commande **durable**. (3) **L'arrêt immédiat** (manche invalidée et remboursée, D-056) reste une procédure d'urgence de l'exploitation, pas un bouton du back-office en V1. (4) Suspendre, reprendre, mettre en pause : une personne habilitée, motif obligatoire, journal d'audit, historique de l'état du jeu lu par les rapports.
- **Blocage d'un joueur au jeu** (`PLAYER_EXCLUDED`) : même effet, pour un joueur ; ses mises acceptées vont au bout et ses gains lui sont crédités ; déblocage à deux personnes. Il ne remplace pas le blocage du compte chez l'opérateur (`PLAYER_BLOCKED`).

## D-108 — Rôles et portées ; double validation ; journal d'audit chaîné

- **Origine.** Technique (Awa), 2026-12-04. La liste des actions à deux personnes, d'abord Proposée, **est actée avec la validation du dossier (D-113)** ; elle est au contrat (`BACKOFFICE_ACTIONS`, J6-A1, D-118). Au moins deux super-administrateurs de plateforme (Q-34).
- **Rôles.** Super-administrateur plateforme ; administrateur opérateur ; gestion des risques ; finance ; service client ; lecture seule. Chacun attribué avec une portée : la plateforme ou un opérateur. Tableau des droits : `BACKOFFICE.md` §4.2.
- **Double validation.** Deux personnes différentes, chacune avec le droit de l'action au moment où elle agit ; second facteur redemandé à la validation ; expiration à 72 heures. À deux personnes : tout réglage, les plages autorisées, le portefeuille d'un opérateur, la création et la mise en production d'un opérateur, l'attribution d'un rôle d'administrateur, de risques ou de finance, le déblocage d'un joueur, un taux de consolidation. À une personne : suspendre, reprendre, bloquer, inscrire un versement (D-066).
- **Journal d'audit.** Toute action qui change quelque chose, et les consultations sensibles (fiche joueur, recherche, lecture du journal) ; ajout seul (comme `audit_log` aujourd'hui) ; **chaîné** par l'empreinte SHA-256 de la ligne précédente ; l'empreinte de la dernière ligne de chaque jour entre dans la clôture journalière. Jamais un secret, un mot de passe, un code, une clé, un jeton ni une graine.

## D-109 — Définition des chiffres ; journée comptable ; clôture immuable

- **Origine.** Technique (Awa), 2026-12-04. Définitions exactes : `BACKOFFICE.md` §6, qui fait foi pour tout rapport. **Complément du 2026-12-04 (D-114, D-115, D-117)** : tous les montants sont en unités mineures de la devise de l'opérateur (le franc pour XOF, le centime pour EUR et USD) ; les chiffres se calculent et se rapportent **par devise** ; le relevé mensuel suit la règle de D-117.
- **Choix.** Mise comptée = mise `CASHED` ou `LOST` ; `CANCELLED` et `REFUNDED` à part. **GGR = Σ mises comptées − Σ gains des mises `CASHED`**, un gain comptant dès sa décision, qu'il ait été crédité, soit en attente ou refusé puis versé à la main. Marge réelle, RTP réel, marge théorique (marge de la manche pondérée par les mises) en points de base entiers arrondis à l'inférieur. Exposition d'une mise : D-031, avec le `maxPayoutPerBet` de l'opérateur et le multiplicateur maximal de la salle. Une mise appartient à la **journée comptable de son opérateur** (son fuseau horaire) où **sa manche s'est terminée**. Une journée est close 2 heures après sa fin, en ajout seul, avec empreinte ; elle ne change plus ; une correction est un ajustement daté, jamais une réécriture.
- **Hors V1.** Bonus, taxes, commission : un produit net (NGR) se définira à côté du GGR, jamais à sa place.

## D-110 — Architecture logicielle du back-office

- **Origine.** Technique (Awa), 2026-12-04. L'authentification ~~est Proposée — attend Q-31~~ **est actée le 2026-12-04 : comptes propres, code à usage unique obligatoire pour tous (D-113)**.
- **Choix.** (1) Un service séparé, `services/backoffice-api` : ni port, ni nom d'hôte, ni secrets communs avec la passerelle des joueurs. (2) Une application séparée, `apps/backoffice`. (3) Le contrat de l'API (`/bo/v1`) est écrit d'abord, dans `packages/protocol/src/backoffice/` (Awa, D-016). (4) Le service lit la base sous `shivala_backoffice` avec la sécurité au niveau des lignes (D-105) et n'écrit que ses propres tables ; **il n'écrit jamais dans `bets`, `wallet_tx`, `rounds`**. Ce qui touche une règle d'argent passe par les routes d'exploitation du service de mises (`/ops/v1/*`, signées, D-093, avec une clé propre au back-office). (5) Direct par un flux SSE filtré par la portée ; le navigateur ne parle jamais à Redis.
- **Authentification proposée.** Comptes propres ; mot de passe de 12 caractères au moins haché par scrypt ; **second facteur obligatoire pour tous** (TOTP, codes de secours) ; session par cookie `HttpOnly`, `Secure`, `SameSite=Strict`, 30 minutes d'inactivité, 10 heures au plus ; jeton anti-falsification ; réauthentification pour les actions sensibles ; verrouillage après 5 échecs. SSO plus tard.
- **Écarté.** Ajouter le back-office à la passerelle ou au service de mises : surface d'attaque partagée avec les joueurs, et un service d'argent qui gère des sessions humaines.

## D-111 — Lancement du jeu chez un opérateur : ticket à usage unique ; protocole version 8 ; contrat portefeuille 1.1

- **Origine.** Technique (Awa), 2026-12-04. **Proposée** : à confirmer avec le premier opérateur tiers (le dossier est validé, D-113 ; le ticket se construit en J6-Y1). Contrat écrit en J6-A1 (D-118). Complète D-096 (dont toutes les règles restent vraies), ne la remplace pas.
- **Choix proposé.** Le serveur de l'opérateur appelle `POST /operator/v1/launch` (signé HMAC-SHA256 avec sa clé) en donnant le jeton de session qu'il a émis ; la plateforme le fait valider par **le portefeuille de cet opérateur** et répond une URL de lancement portant l'identifiant public de l'opérateur et un **ticket opaque, à usage unique, valable 60 secondes**. Le client le présente dans `session.open` ; la passerelle l'échange contre une session vérifiée (`operatorId`, `playerId`, pseudo, devise, session de l'opérateur). Reconnexion : nouveau ticket demandé par la page de l'opérateur. Alternative pour un opérateur qui ne peut pas appeler un serveur : jeton remis au cadre par `postMessage`, présenté dans `session.open` comme aujourd'hui.
- **Protocole version 8** (Yao, avec Awa) : ticket ou jeton dans `session.open` ; configuration de l'opérateur du joueur dans l'ouverture et `state.sync` ; devise dans `feed.bet` et `feed.cashout` ; messages d'état du jeu (pause, suspension, blocage) ; codes `GAME_SUSPENDED`, `PLAYER_EXCLUDED` ; `publicConfig` de `round.betting` réduite à la salle.
- **Contrat portefeuille `1.1.0`** (Mariam), additif : `currency` dans `debit`, `credit`, `rollback` ; une clé par opérateur et par environnement ; devise de l'opérateur acceptée dans `session/validate`. Les questions P-1 à P-14 se posent à chaque opérateur.
- ~~**Kit de conformité**~~ : **hors périmètre de cette version (D-116, 2026-12-04)**. Texte d'origine : essais automatiques du portefeuille de recette d'un opérateur (signature, idempotence, P-3, crédit toujours accepté…), condition de la mise en production.

## D-112 — Répartition du jalon 6 dans l'équipe

- **Origine.** Technique (Awa), 2026-12-04. ~~Proposée — attend Q-37~~ **Actée le 2026-12-04 (D-113) : Inès construit `apps/backoffice`, Yao `services/backoffice-api` et le lanceur.** `TEAM.md`, que seul le propriétaire modifie, reste à compléter des deux dossiers.
- **Choix proposé.** **Inès** : `apps/backoffice` (c'est une application de navigateur ; elle a construit le client). **Yao** : `services/backoffice-api` et le lanceur des opérateurs (authentification, sessions, droits, limitation de débit, signatures : son métier à la passerelle), protocole version 8. **Mariam** : schéma, mises multi-opérateurs, connecteur multi-portefeuilles, rapports, clôtures, exports, rapprochement par opérateur, contrat portefeuille 1.1 et kit de conformité (tout ce qui calcule de l'argent reste chez elle). **Koffi** : salle, configuration de salle, pause et reprise, arrêt en fin de manche. **Awa** : contrats (`shared`, `internal`, `backoffice`), relectures, clôture. **Seydou** : vérification indépendante (cloisonnement, argent à deux opérateurs, double validation, audit, sécurité du back-office, rapports recalculés par une seconde implémentation).
- **Charge.** Inès et Mariam portent le plus ; les tâches d'Inès commencent contre des doublures de l'API, dès que le contrat existe, en parallèle des services.

## D-113 — Réponses du propriétaire sur le dossier du back-office : dossier validé, construction lancée

- **Origine.** Produit (Oumarou Sabaly), 2026-12-04, sur `docs/BACKOFFICE.md` (D-099 à D-112), transmises par le coordinateur.
- **Réponses, mot pour mot, là où elles ont été écrites.**
  - Q-30 (devises) : « pour les devises : XOF, euro, dollars ». Suite : D-114 (devises et exposants), D-115 (consolidation).
  - Q-32 (régulateurs) : « oublie les exigences réglementaires ». Suite : D-116 (retrait du réglementaire).
- **Réponses rapportées par le coordinateur (pas de texte du propriétaire à citer).** Le dossier `docs/BACKOFFICE.md` est **validé** ; le propriétaire a demandé de **lancer la construction** ; pour les autres questions, il a **validé les recommandations de l'équipe en bloc** : Q-28 manches communes dans une salle partagée ; Q-29 plateforme centrale Bet360 ; Q-31 comptes propres avec code à usage unique obligatoire ; Q-33 pourcentage du GGR mensuel positif avec report des mois négatifs ; Q-34 Bet360 plateforme et Bet360 opérateur séparés, au moins deux super-administrateurs ; Q-35 préavis contractuel de 30 jours avant un changement de marge ; Q-36 fil public commun, pseudos masqués ; Q-37 construction par Inès (`apps/backoffice`) et Yao (`services/backoffice-api`, lanceur). Application de ces réponses : D-117.
- **Précondition levée.** Le jalon 6 ne se construit plus « après la clôture du jalon 3 » (D-100) : le propriétaire veut avancer. Ce qui reste ouvert du jalon 3, et pourquoi cela ne bloque pas J6, est écrit dans `PLAN.md` §8 bis (« Ce qui reste ouvert du jalon 3 »).
- **Conséquences.** Porte d'entrée de D-100 franchie ; D-102, D-103, D-108 (liste des actions à deux), D-110 (authentification) et D-112 deviennent Actées ; D-104 est remplacée en partie (D-114, D-115) ; Q-32 est retirée ; les trois tâches conditionnelles « plusieurs salles à la fois » (J6-K2, J6-M6, J6-Y3) sortent de la V1. **Reste ouvert** : Q-27 (pause en fin de manche, construite sur la recommandation, provisoire), R-8 (format du pseudo masqué), `TEAM.md` à compléter par le propriétaire (Q-37), et la question nouvelle Q-38 (D-116).

## D-114 — Devises : XOF, EUR, USD ; montants entiers en unités mineures ; arrondi à l'unité mineure inférieure

- **Origine.** Produit pour la liste (D-113 : « XOF, euro, dollars ») ; technique (Awa) pour la forme. 2026-12-04. **Remplace D-104 points (3) et (4)** ; complète D-010 et D-021 sans changer leur effet pour le franc CFA.
- **Devises de la V1 et exposants (ISO 4217).** `XOF` exposant 0 (pas de décimales), `EUR` exposant 2, `USD` exposant 2. Pas de XAF pour l'instant. **La structure reste ouverte** : ajouter une devise, c'est une ligne au contrat (`CURRENCY_EXPONENTS`) et une décision ; XAF, par exemple, s'ajouterait avec l'exposant 0 sans autre travail.
- **Règle des montants.** Un montant est un **entier d'unités mineures** de la devise de son opérateur : le franc pour XOF, le **centime** pour EUR et USD (12,34 € s'écrit `1234`). Jamais un nombre à virgule, jamais un texte décimal dans un contrat, jamais une devise implicite : tout contrat nouveau porte `currency` à côté de chaque montant ou de chaque groupe de montants d'une même devise. Le plus petit montant possible est une unité mineure (1 F, 0,01 €).
- **Un opérateur, une devise ; aucune conversion d'argent** (D-104 points (1), (2), (5), inchangés).
- **Arrondis (étend D-021 et les formules de D-031, D-032).** Les formules ne changent pas, elles s'écrivent en unités mineures : gain = ⌊ mise × multiplicateur en centièmes / 100 ⌋ ; exposition et seuil d'encaissement d'office, idem. Le gain est donc arrondi **au franc inférieur** pour XOF (comme aujourd'hui) et **au centime inférieur** pour EUR et USD. Les calculs se font en entiers ; un produit qui dépasserait l'entier sûr se calcule en `BigInt`. Les ratios restent en points de base entiers.
- **Saisie et affichage.** Le joueur et le personnel lisent et saisissent en unités principales (« 12,50 € », « 5 000 F CFA ») ; la conversion d'un texte en unités mineures refuse plus de décimales que l'exposant : **un montant XOF avec des centimes est refusé**, un montant EUR à trois décimales aussi (`parseDecimalAmount`). La présentation (séparateurs, symbole) est l'affaire des applications.
- **Portefeuille.** Contrat `1.1.0` (J6-M5) : `amount` en unités mineures de `currency`, `currency` obligatoire dans `debit`, `credit`, `rollback` ; un portefeuille qui compte autrement s'adapte chez l'opérateur, pas chez nous.
- **Compatibilité (D-118).** `amountXofSchema`, `balanceXofSchema`, `currencySchema` et le type `Currency` (XOF seulement) restent pour le code mono-opérateur et disparaissent à la clôture de J6 (J6-A2). `CURRENCIES` liste désormais les trois devises ; `operatorCurrencySchema` les accepte. Le portefeuille actuel (`session/validate`) et la passerelle continuent donc de refuser EUR et USD jusqu'à leur migration : aucune session en centimes ne peut s'ouvrir sur du code qui compte en francs.
- **Coût.** Tout le code d'argent actuel suppose des francs entiers. Chaque service migre (fiches J6 de `PLAN.md`, paragraphe « Devises à centimes ») ; l'essai de bout en bout à deux opérateurs du jalon se fait avec un opérateur XOF et un opérateur EUR.

## D-115 — Consolidation des rapports entre devises : par devise toujours ; consolidé seulement indicatif

- **Origine.** Technique (Awa), 2026-12-04, à la demande du propriétaire (D-113).
- **Règle.** (1) **Les rapports sont par devise.** Aucun total n'additionne deux devises ; un rapport « plusieurs opérateurs » regroupe par devise. (2) **Le consolidé est indicatif** : un écran et un export à part, dans une devise de référence choisie par l'utilisateur parmi les devises du contrat (XOF par défaut), chaque montant converti portant **le taux employé, sa date et la mention « indicatif »**. (3) **Les taux sont saisis et datés** par la finance de la plateforme, **à deux personnes** (D-108), en ajout seul : un taux s'applique aux journées comptables à partir de sa date, jusqu'au taux suivant. Sans taux pour une date, le montant consolidé est vide, jamais deviné. La parité fixe EUR/XOF (655,957) est saisie comme un taux daté, comme les autres : aucune constante cachée. (4) **Un taux ne sert jamais à un mouvement d'argent**, ni à une limite, un plafond, une exposition, une clôture journalière ou un relevé mensuel (le relevé est dans la devise de l'opérateur, D-117). (5) Forme : taux positif écrit en texte décimal (9 décimales au plus) ; conversion en entiers, arrondie à l'unité mineure inférieure de la devise de référence (`consolidateIndicative`, contrat `backoffice`).
- **Écarté.** Consolider en continu au taux du marché (imprévisible, non reproductible) ; stocker des montants convertis (une clôture ne change plus, D-109, et un taux peut être corrigé par un taux plus récent).

## D-116 — Aucune fonctionnalité réglementaire dans cette version (Q-32 retirée)

- **Origine.** Produit (Oumarou Sabaly), 2026-12-04 : « oublie les exigences réglementaires ».
- **Ce qui sort de la V1.** L'export propre à la LONACI et tout format de rapport de régulateur ; l'accès d'un régulateur au back-office (le rôle « lecture seule » reste, pour la direction et les auditeurs internes) ; la colonne « prélèvement indicatif » ; la durée de conservation fixée pays par pays ; les salles ou installations séparées « parce qu'un régulateur l'exige » (l'architecture les permet toujours, rien ne les construit) ; la certification par un laboratoire (déjà hors V1) ; **le kit de conformité du portefeuille d'un opérateur** (J6-M5, `BACKOFFICE.md` §8.4), retiré comme demandé par le coordinateur.
- **Ce qui reste.** Les **exports génériques** en CSV des rapports (journées, détail des mises, relevé mensuel, consolidé indicatif) ; ils contiennent les chiffres qu'un rapport réglementaire reprendrait. Ajouter un format plus tard sera un nouvel export, sans changer les chiffres.
- **Signalé.** Le kit de conformité n'était pas une exigence d'un régulateur : c'était l'essai technique du portefeuille d'un opérateur tiers contre `WALLET-API.md` (signature, idempotence, débit tardif P-3). Sans lui, la recette du portefeuille d'un tiers se fait à la main, avec la liste du §8.4 comme fiche de recette, et la mise en production d'un tiers ne l'exige plus. **Question Q-38** au propriétaire : voulait-il retirer aussi cet essai technique, ou seulement le réglementaire ? *Recommandation : le garder, sous le nom « recette technique du portefeuille », dès qu'un premier opérateur tiers est en vue.* Il n'est pas construit en attendant.

## D-117 — Recommandations validées en bloc : ce qu'elles imposent au produit

- **Origine.** Produit (D-113) pour les principes ; technique (Awa) pour la forme exacte, 2026-12-04.
- **Q-28, Q-29** : D-102 et D-103 actées. Une salle, `main`, partagée par tous les opérateurs.
- **Q-31** : D-110 actée telle qu'écrite (mot de passe, TOTP obligatoire pour tous, codes de secours, réauthentification, verrouillage). SSO hors V1.
- **Q-33 — relevé mensuel d'un opérateur tiers.** Par opérateur, par mois calendaire de ses journées comptables, **dans sa devise** : `ggr` = GGR du mois (D-109) ; `carriedLossIn` ≥ 0 = perte reportée du mois précédent ; `net` = `ggr` − `carriedLossIn` ; **base** = max(`net`, 0) ; `carriedLossOut` = max(−`net`, 0) ; **part de la plateforme** = ⌊ base × `feeRateBps` / 10 000 ⌋, avec `feeRateBps` le pourcentage du contrat de l'opérateur, saisi et daté à deux personnes. Un mois négatif ne donne rien à la plateforme et augmente le report ; un mois positif l'absorbe d'abord. La V1 produit le relevé, pas la facture ; minimum mensuel et taxes : hors V1. Le schéma du relevé refuse tout relevé qui ne suit pas ces égalités (`monthlyStatementSchema`).
- **Q-34.** La plateforme n'est pas un opérateur : elle n'a pas d'`operatorId`. Bet360 Côte d'Ivoire est l'opérateur `bet360-ci`, au même rang que les tiers, et son personnel ne voit pas les autres opérateurs. **Au moins deux super-administrateurs de plateforme actifs** (`MIN_PLATFORM_SUPER_ADMINS`) : l'API refuse de désactiver ou de rétrograder l'avant-dernier.
- **Q-35.** Un changement de la marge (`houseEdgeBps`) ou du multiplicateur maximal (`maxMultiplierCents`) d'une salle ne peut entrer en vigueur moins de **30 jours** après sa validation (`ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS`) : la règle est contractuelle, le back-office l'applique (refus `OPERATOR_NOTICE_TOO_SHORT`) et l'annonce aux administrateurs de chaque opérateur de la salle à la validation. La base continue d'imposer les 24 heures dues aux joueurs (D-055) : la machine garde le minimum, le back-office le contrat.
- **Q-36.** Le fil public d'une salle est commun à tous ses opérateurs : pseudos masqués (format : R-8, ouvert), sans nom d'opérateur, chaque montant avec sa devise.
- **Q-37.** D-112 actée.

## D-118 — Forme du contrat du jalon 6 (J6-A1) : additif, deux entrées nouvelles, codes réservés, migration propriétaire par propriétaire

- **Origine.** Technique (Awa), 2026-12-04.
- **Racine du paquet, ajouts seulement.** `src/shared/` : `operatorIdSchema`, `roomIdSchema`, `DEFAULT_ROOM_ID`, `playerRefSchema` ; `CURRENCIES` (trois devises), `operatorCurrencySchema`, `CURRENCY_EXPONENTS`, schémas de montants en unités mineures et `moneySchema` ; répartition des seize clés par portée et configurations de salle et d'opérateur ; codes d'erreur et d'alertes **réservés**. Rien n'est retiré ni renommé ; `currencySchema`, `amountXofSchema` et les contrats mono-opérateurs restent valables jusqu'à J6-A2.
- **Deux entrées nouvelles.** `@shivala/protocol/multi-operator` (`src/internal/multi-operator/`) : les contrats internes multi-opérateurs, **sous les mêmes noms** que leurs équivalents mono-opérateurs de la racine (`placeBetRequestSchema`, `verifiedSessionSchema`, `broadcastAudienceSchema`…) ; migrer, pour un service, c'est changer d'import et suivre le compilateur. Routes internes en `/internal/v2/` (le service de mises sert v1 et v2 le temps de la passerelle), noms Redis par salle (`shivala:room:<roomId>:…`), clé de session par (opérateur, joueur), commandes durables de pause et de reprise, lanceur des opérateurs, routes d'exploitation appelées par le back-office. `@shivala/protocol/backoffice` (`src/backoffice/`) : rôles et portées, actions et leurs droits (une source pour l'API, l'interface et le testeur), routes `/bo/v1` avec leurs schémas, codes d'erreur, exemples.
- **Codes réservés.** `GAME_SUSPENDED`, `PLAYER_EXCLUDED` (codes du joueur) et les alertes nouvelles sont écrits au contrat dans des listes **réservées** ; ils entrent dans `ERROR_CODES` et `OPERATIONAL_ALERTS` avec la tâche qui les lève (J6-Y1 et J6-I7 pour les codes du joueur, qui demandent un libellé du client ; J6-M3, J6-Y2, J6-M4 pour les alertes). Raison : un code dans le catalogue vivant doit être levé par un service (règle du testeur, `spec-coverage.test.ts`) et le client de jeu exige un libellé pour chacun.
- **Ce qui ne pouvait pas être additif.** Un montant XOF entier devient un montant avec devise ; un joueur devient (opérateur, joueur) ; la configuration globale se scinde ; les noms Redis prennent la salle. Ces changements cassent forcément chaque service ; ils sont faits par chaque propriétaire dans sa tâche J6, en passant à l'entrée `multi-operator`. La migration attendue de chacun est écrite dans sa fiche (`PLAN.md` §8 bis). Les données de développement sont effacées au passage (aucune donnée réelle n'existe).
- **Signalé au testeur.** Les noms Redis et les constructeurs de clés de l'entrée `multi-operator` ne sont pas vus par la liste figée de `secrecy.test.ts`, qui ne lit que la racine : à relire en J6-S1.
- **Fin.** À la clôture (J6-A2), les contrats mono-opérateurs sont retirés de la racine, qui réexporte ceux de l'entrée `multi-operator` ; les imports par l'entrée restent valables.

## D-119 — Lot de contrats J6-A3 : codes du joueur vivants ; routes et versions nouvelles à part ; fusion à J6-A2

- **Origine.** Technique (Awa), 2026-12-05. Traite en un lot les demandes de contrat notées au journal depuis J6-A1 (Inès, Koffi, Mariam, Yao : liste dans l'entrée « Awa — J6-A3 »). Complète D-118, qu'elle applique.
- **Codes du joueur.** `GAME_SUSPENDED` et `PLAYER_EXCLUDED` entrent dans `ERROR_CODES` (`MULTI_OPERATOR_ERROR_CODES`) : J6-Y1 les lève, J6-I7 a leurs libellés. **`BET_REJECTION_CODES` ne change pas** : c'est la liste de `bet.rejected` en version 7, figée par `PROTOCOL.md` §5.10 et par l'essai du testeur ; la version 8 et l'API multi-opérateurs acceptent cette liste plus les deux codes. `RESERVED_MULTI_OPERATOR_ERROR_CODES` reste exporté, **vide** (sinon `ERROR_CODES_V8` listerait chaque code deux fois et le client de jeu, qui exige un libellé par code, ne passerait plus) ; `reservedMultiOperatorErrorCodeSchema` reste le nom des deux codes. Les deux disparaissent à J6-A2.
- **Alertes.** Les alertes réservées ne passent pas dans `OPERATIONAL_ALERTS` dans ce lot, bien que J6-K1 et J6-Y2 lèvent déjà `ROOM_PAUSED`, `OPERATOR_SUSPENDED`, `AUDIT_CHAIN_BROKEN`, `BACKOFFICE_ACCOUNT_LOCKED` : deux essais du testeur figent les vingt alertes vivantes (`documents.test.ts`, `spec-coverage.test.ts`). Elles entrent toutes ensemble à J6-A2, avec Seydou. Une alerte de plus est réservée : `RECONCILIATION_DISCREPANCY` (D-128).
- **Routes ajoutées à part.** Une route nouvelle n'entre pas dans un catalogue qu'un propriétaire compte déjà (`BACKOFFICE_API` : 47, compté par l'API et l'application ; `BETS_INTERNAL_API` de l'entrée `multi-operator` : 6, appelé en entier par un essai de la passerelle) : elle va dans un catalogue `…_ADDITIONS` (`BACKOFFICE_API_ADDITIONS`, `BETS_INTERNAL_API_ADDITIONS`, `BETS_OPS_API_ADDITIONS`), mêmes règles. Les catalogues fusionnent à J6-A2, quand les comptes peuvent bouger.
- **Versions nouvelles à côté.** Une réponse vérifiée par un schéma strict ne gagne pas de champ obligatoire : `playerState` et `drawParameterSchedule` ont une v2 sur une route à elle (D-122) ; la v1 reste telle quelle jusqu'à J6-A2, puis la v2 reprend son nom.
- **Types des routes du back-office (demande d'Inès, J6-I1).** `BACKOFFICE_API_TYPED` garde le type de chaque schéma (mêmes objets que `BACKOFFICE_API`, dont le type ne change pas : un essai de l'API s'appuie dessus) ; `BackofficeResponse<'live'>`, `BackofficeBody`, `BackofficeQuery`, `BackofficeParams`, et leurs équivalents `BackofficeAny…` pour les routes ajoutées.
- **Petits points tranchés ici.** La portée d'une transaction du back-office est au contrat (`BACKOFFICE_DB_SCOPE_SETTING`, `BACKOFFICE_PLATFORM_SCOPE` = `*`, `backofficeDbScopeValue`), les constantes de `@shivala/db` en sont le miroir. La signature d'un appel d'opérateur est bien `v1=` suivi de 64 caractères hexadécimaux, comme les appels internes (`OPERATOR_AUTH_SIGNATURE_PREFIX`, `…_PATTERN`).

## D-120 — Enrôlement du second facteur d'un utilisateur créé : invitation à usage unique, deux étapes, secrets montrés une fois

- **Origine.** Technique (Awa), 2026-12-05, à la demande de Yao (J6-Y2, point 1, la plus urgente : un compte créé par l'API ne pouvait pas se connecter). Applique `BACKOFFICE.md` §5.5 (E3) et D-110.
- **Choix.** (1) **Invitation** : `POST /bo/v1/users/{userId}/invitation` (droit `MANAGE_USER`, donc réauthentification ; audité ; `requestId`) tire un jeton de 256 bits, n'en garde que l'empreinte SHA-256, le rend **une fois** ; valable 24 heures ; une nouvelle invitation remplace la précédente ; refusée (`STATE_CONFLICT`) pour un compte désactivé ou dont le second facteur est déjà enrôlé (le remettre à zéro d'abord : `SECOND_FACTOR_RESET`, à deux personnes). Le rejeu du même `requestId` rend la même réponse **sans le jeton** : le magasin de rejeu ne le garde jamais. (2) **Début** : `POST /bo/v1/auth/enrollment/start`, sans session : jeton et mot de passe choisi (12 caractères au moins) ; secret TOTP neuf (160 bits), chiffré, en attente 15 minutes, rendu **une fois** avec son URI `otpauth://`. (3) **Confirmation** : `POST /bo/v1/auth/enrollment/confirm`, sans session : jeton et code à six chiffres du secret en attente ; consomme l'invitation, enrôle, écrit `SECOND_FACTOR_ENROLLED`, rend **une fois** les dix codes de secours (seules leurs empreintes sont gardées). Ensuite la personne se connecte normalement.
- **Règles.** Aucun code d'erreur nouveau (l'application garde un libellé par code) : `INVALID_REQUEST`, `UNAUTHENTICATED` sans détail (jeton inconnu, utilisé, expiré, compte désactivé), `ACCOUNT_LOCKED` (un mauvais code compte comme un échec de connexion du compte), `RATE_LIMITED`, `STATE_CONFLICT`. Le lien remis à la personne porte le jeton dans le **fragment** (`<back-office>/enrolement#invitation=<jeton>`) ; la plateforme n'envoie pas de courriel en V1 : l'administrateur transmet le lien par son propre canal. Trois réponses seulement portent un secret, dans les champs listés (`ONE_TIME_SECRET_FIELDS`) ; l'essai du contrat le vérifie.
- **Écarté.** Mot de passe initial choisi par l'administrateur (il le connaîtrait) ; courriel automatique (pas de service d'envoi dans la V1) ; secret TOTP rendu par `createUser` (le créateur le verrait).

## D-121 — Diffusion de l'état du jeu : `game.state` est le message de changement d'état ; qui le publie

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Koffi (J6-K1, points 1 et 2) et de Yao (J6-Y1, point 4).
- **Choix.** (1) Ce que le moteur d'une salle publie sur `roomPubSubChannels(roomId).broadcast` est au contrat (`roomEngineMessageSchema`, `roomEngineBroadcastSchema`) : les messages de la **version 8** (`round.betting` avec la seule configuration de la salle, `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` à toute la salle ; `bet.cashout_rejected` à un joueur). (2) **Pas de message interne `room.play_state`** : le changement d'état de la salle est le `game.state` de portée `ROOM` de la version 8, publié par le moteur à chaque écriture de la clé `playState`, avec le même `sinceMs`, à toute la salle. La clé reste la source de vérité (Pub/Sub peut perdre un message). (3) `game.state` de portée `OPERATOR` et `PLAYER` : publié par l'API du back-office après l'écriture de la suspension, de la reprise, du blocage ou du déblocage validé, à l'audience `OPERATOR` ou `PLAYER` (`GAME_STATE_PUBLICATION`, `gameStateBroadcastSchema`) ; jamais le motif.

## D-122 — `playerState` v2 et `drawParameterSchedule` v2 : une source durable pour la passerelle ; ce qu'un joueur voit des valeurs de son opérateur

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Yao (J6-Y1, point 1) et de Mariam (J6-M3, point 3).
- **`playerState` v2** (`/internal/v2/players/state-v2`). Les champs de la v1, plus `roomId`, `operatorConfig` (les limites publiques de l'opérateur du joueur, dans sa devise : celles contre lesquelles une mise posée maintenant est vérifiée) et `gameState` (salle, opérateur, joueur : l'objet même de `state.sync.gameState`). La passerelle n'a plus à deviner des limites ni à se souvenir d'une suspension apprise par la diffusion : une passerelle redémarrée relit tout à l'ouverture de chaque session.
- **`drawParameterSchedule` v2** (`/internal/v2/config/draw-parameters-v2`). Pour un joueur d'un opérateur : les deux paramètres du tirage de **sa salle** et les trois limites liées par le préavis de **son opérateur**, en unités mineures de sa devise, en vigueur et annoncées ; chaque changement dit sa portée (`ROOM` ou `OPERATOR`). `maxRoundExposure` reste public, par opérateur (le principe de D-063 vaut pour chacun). `minBet` n'y est pas (il n'est pas lié par le préavis ; il vient avec `operatorConfig`). Jamais une valeur d'un autre opérateur ; jamais le préavis de 30 jours dû aux opérateurs (D-117), qui ne promet rien aux joueurs. Mêmes règles de contenu que la v1 (D-071).

## D-123 — Lancement : URL de développement en `http` local ; ticket dans le fragment ; nouveau ticket remis par la page de l'opérateur

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Yao (J6-Y1, point 3) et d'Inès (J6-I7, point 2). Complète D-111.
- **Choix.** (1) `launchUrl` et `returnUrl` admettent `http` sur la boucle locale seulement (`127.0.0.1`, `localhost`, `[::1]`), pour la page Vite de développement ; la refuser hors développement reste à la configuration de la passerelle (D-097). (2) Le ticket est dans le **fragment** de l’URL de lancement (`#ticket=`), jamais dans sa requête : le schéma refuse un `ticket=` dans la requête, `launchUrlKeepsTicketInFragment` vérifie la forme complète (une doublure du lanceur peut répondre sans vrai ticket) ; l'exemple de J6-A1, qui le mettait dans la requête, est corrigé. (3) **Nouveau ticket à la reconnexion** : si la demande de lancement nomme l'origine de la page de l'opérateur qui encadre le jeu (`embedOrigin`, facultatif), l'URL de lancement la porte dans sa requête, et le jeu peut demander un ticket à cette page par `postMessage` (`shivala.ticket_request` → `shivala.ticket`, `shivala.token` ou `shivala.ticket_unavailable`) : jamais `'*'` comme destination, réponse acceptée seulement de `window.parent`, de cette origine exacte, pour son opérateur et son nonce, sous 10 secondes, dix demandes par heure au plus ; le ticket va aussitôt dans `session.open`, une fois. Sans `embedOrigin`, rien ne change : le jeu demande de le relancer depuis le site de l'opérateur.

## D-124 — Le pseudo d'un joueur vient de son opérateur ; à défaut, « Joueur »

- **Origine.** Technique (Awa), 2026-12-05, aux demandes d'Inès (J6-I7, point 3) et de Yao (J6-Y1, point 6). Ne tranche pas R-8 (format du pseudo masqué du fil public), toujours ouvert.
- **Choix.** Le pseudo est celui que l'opérateur donne : `displayName`, **facultatif**, dans la réponse `session/validate` du contrat portefeuille 1.1 (Mariam), qui sert les deux chemins (ticket et jeton). La plateforme n'en invente jamais un à partir de l'identifiant du joueur et ne montre jamais cet identifiant ; sans pseudo, la session porte `DISPLAY_NAME_FALLBACK` (« Joueur »). Le client apprend son propre pseudo par `state.sync` (version 8, champ à ajouter par Yao), et non plus par le jeton simulé.

## D-125 — Noms Redis de la plateforme hors des salles, et leurs droits

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Yao (J6-Y1, point 2 ; J6-Y2, point 5). Étend D-091.
- **Choix.** Au contrat, sous les noms que les services emploient déjà : tickets de lancement `shivala:launch-ticket:<SHA-256>` (60 s ; passerelle seule) ; présence des passerelles `shivala:gateway:presence:<gatewayId>` (hachage opérateur → nombre de sessions, renouvelé toutes les 5 s, vie 15 s ; écrit par la passerelle, lu par l'API du back-office) ; tout ce que l'API du back-office garde sous `shivala:backoffice:` (réponses rejouables `request:<userId>:<requestId>` 72 h ; codes déjà employés `totp:<userId>:<pas>` 2 min). Un seul compte écrit chaque famille (`PLATFORM_REDIS_RIGHTS`) ; aucune ne garde un secret en clair. À relire par le testeur en J6-S1 avec les noms de salle (D-118).

## D-126 — Configuration initiale d'un opérateur, solde d'un joueur, essai du portefeuille : par le service de mises

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Yao (J6-Y2, points 2 et 4). Applique D-110 (le back-office n'écrit ni `game_config` ni l'argent, et ne détient aucune clé de portefeuille).
- **Choix.** Trois routes d'exploitation de plus (`BETS_OPS_API_ADDITIONS`), signées avec la clé du back-office : (1) `initializeOperatorConfig` : la **première** configuration d'un opérateur, devise comprise, à la validation de sa création (la première valeur d'une clé n'est pas un changement et ne s'annonce pas, D-055) ; refus `ALREADY_INITIALIZED`, `CURRENCY_MISMATCH`, `SCOPE_UNKNOWN` ; `applyConfigChange` continue de refuser `currency` (D-114). (2) `playerBalance` : le solde lu au portefeuille de l'opérateur. (3) `testOperatorWallet` : un `GET /balance` signé pour un joueur qui ne peut pas exister (`WALLET_TEST_PLAYER_ID`) ; réussi si la réponse est un `PLAYER_NOT_FOUND` signé et bien formé ; aucun argent ne bouge.

## D-127 — Aucun secret de portefeuille ni de lanceur ne passe par le back-office en V1

- **Origine.** Technique (Awa), 2026-12-05, à la demande de Yao (J6-Y2, point 3 : génération, coffre, secret montré une fois). **Demande refusée pour la V1.**
- **Choix.** La rotation d'une clé (portefeuille ou lanceur) est une **procédure d'exploitation** : la clé est tirée et installée dans la configuration des services (coffre de déploiement, variables `WALLET_<OP>_*`, clés de lanceur de la passerelle) et remise à l'opérateur par un canal sûr hors du produit. Le back-office garde ce qu'il a : la demande `KEY_ROTATION` à deux personnes **autorise** la rotation et l'inscrit au journal d'audit ; la fiche du portefeuille montre l'identifiant et l'empreinte courte de la clé installée, jamais le secret. La validation de `KEY_ROTATION` n'appelle donc rien et ne répond plus `503`.
- **Raison.** Un coffre dans l'API du back-office en ferait la cible la plus précieuse de la plateforme (les clés d'argent de tous les opérateurs) pour une opération rare ; la procédure est à écrire dans `RUNBOOK.md` à J6-A2. À revoir avec le premier opérateur tiers.

## D-128 — Rapprochement : alerte `RECONCILIATION_DISCREPANCY` ; le relevé du portefeuille reste au contrat portefeuille

- **Origine.** Technique (Awa), 2026-12-05, aux demandes de Mariam (J3-M2 et J6-M3, points 1 et 2).
- **Choix.** (1) `RECONCILIATION_DISCREPANCY` (`IMMEDIATE`), réservée : tout écart du rapprochement quotidien d'un opérateur qui n'est pas un débit tardif (absent d'un côté, en double, montant, joueur ou devise différents, mouvement non abouti, versement manuel absent) ; `LATE_DEBIT_REPORTED` garde les débits tardifs, `SAFETY_ROLLBACK_REFUNDED` est listé sans alerte (D-081). Elle entre dans le catalogue vivant à J6-A2 (D-119). (2) Le relevé du portefeuille (`walletStatementSchema`) est la forme que le jeu lit en attendant la réponse de chaque opérateur à P-9 : il appartient au **contrat portefeuille** (Mariam : `services/wallet-connector`, `WALLET-API.md` §12), pas aux contrats partagés ; il se décrit dans `WALLET-API.md` comme forme provisoire.

## D-129 — Jeton simulé `shsim1` : protocole 7 et `demo-xof` seulement

- **Origine.** Technique (Awa), 2026-12-05, à la demande de Mariam (J6-M2, point 1). **Pas d'extension du contrat `@shivala/protocol/simulated`.**
- **Choix.** Le jeton signé simulé (XOF, Jon Do) reste celui du protocole 7 et de l'opérateur par défaut ; il disparaît à J6-A2 avec la version 7. Les opérateurs simulés multi-opérateurs (`demo-xof`, `demo-eur`) passent, comme un vrai opérateur, par un jeton opaque validé par leur portefeuille et par le lanceur (D-111) : c'est le chemin à éprouver. Étendre `shsim1` à `operatorId` et à l'euro ferait vivre un second chemin qu'aucun opérateur réel n'emprunte.

## D-130 — Réglage « au plus tôt » : 24 heures + une minute de marge, comptées à la validation ; la base garde les 24 heures exactes

- **Origine.** Technique (Awa), 2026-12-05, au défaut trouvé par le coordinateur en passant `npm run play:full` (JOURNAL, même date) : un réglage d'une clé liée proposé sans date (`requestedEffectiveAtMs: null`) était **toujours** refusé `NOTICE_TOO_SHORT` à sa validation.
- **Cause.** `earliestSettingEffectiveAtMs` rendait exactement validation + 24 h, l'instant de validation étant lu à l'horloge de l'API du back-office. La base recompte le préavis à **son** horloge, à l'insertion (`game_config.created_at` := `clock_timestamp()`, contrainte `game_config_draw_parameter_notice`), un appel plus tard (API → `/ops/v2/config/apply` → service de mises → base) : `valid_from` − `created_at` < 24 h de quelques millisecondes. C'est le cas des deux horloges de D-071 (règle 6), côté annonce.
- **Choix.** (1) `SETTING_NOTICE_CLOCK_MARGIN_MS` = **60 000 ms**, constante du code. Pour une clé liée (D-055, D-063), l'entrée en vigueur au plus tôt est **validation + 24 h + 60 s** (`earliestSettingEffectiveAtMs`). La marge couvre l'appel au service de mises et l'écart des horloges avec une large réserve : la concordance à 5 s que D-071 exige du moteur et de la base est **étendue à l'hôte de l'API du back-office** (NTP, écart surveillé). Les 30 jours d'une salle (Q-35) ne changent pas : ils ne sont jugés que par le back-office, au même instant que celui qui les calcule. (2) Une date demandée est tenue au **même** seuil que l'absence de date : `settingNoticeRefusal(scope, keys, effectiveAtMs, approvedAtMs)` rend `OPERATOR_NOTICE_TOO_SHORT`, `NOTICE_TOO_SHORT` ou `null`. Une date que la base pourrait refuser un appel plus tard est refusée par l'API, avec le même code, avant toute écriture. (3) **La base ne change pas** : son déclencheur juge exactement 24 h (`DRAW_PARAMETER_NOTICE_MS`, miroir `DB_DRAW_PARAMETER_NOTICE_HOURS`). La marge n'y est jamais reportée : elle n'est qu'une précaution de l'appelant.
- **Ce que la règle garantit.** Le préavis réel n'est jamais inférieur à 24 h : c'est la base qui le juge à son horloge, comme avant. Un joueur a, pour un réglage « au plus tôt », entre 24 h et 24 h + 60 s. Si l'appel et l'écart des horloges dépassent 60 s (incident), la base refuse toujours (`NOTICE_TOO_SHORT`) : la demande reste proposée, une nouvelle validation recalcule l'instant.
- **Écarté.** Faire calculer `valid_from` par la base (« au plus tôt » envoyé tel quel au service de mises) : plus exact, mais demande un changement du contrat `/ops/v2`, du service de mises et du déclencheur (une expression `clock_timestamp()` dans l'insertion précède encore celle du déclencheur) pour une minute de préavis en plus ou en moins. Une marge dans le déclencheur : raccourcirait le préavis réel.
- **À adapter.** Yao (`services/backoffice-api`) : remplacer `checkNotice` par `settingNoticeRefusal` ; essai sur la vraie base d'une validation sans date d'une clé liée. Mariam (`db/`, `services/bets`) : rien d'obligatoire ; ne pas reporter la marge dans le déclencheur ni dans le recontrôle du service de mises. Voir JOURNAL, 2026-12-05, Awa.
