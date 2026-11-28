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
| D-005 | 2026-11-28 | PostgreSQL via `pg` | Actée |
| D-006 | 2026-11-28 | Redis via `ioredis` | Actée |
| D-007 | 2026-11-28 | BullMQ pour les crédits à retenter | Actée |
| D-008 | 2026-11-28 | Vitest | Actée |
| D-009 | 2026-11-28 | Marge de 3 % par défaut | Actée |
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
