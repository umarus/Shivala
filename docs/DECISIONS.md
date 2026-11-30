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
| D-033 | 2026-11-28 | Q-12 — Back-office hors périmètre de cette version | Actée — produit |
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
- **Choix.** Le contrat de SPEC §6 est figé au jalon 1 (`WALLET-API.md`) ; `services/wallet-connector` fournit un portefeuille simulé qui l'implémente, avec injection de pannes. Tout le développement et tous les tests s'appuient dessus (`WALLET_MODE=mock`).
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
