# @shivala/bets — service de mises

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §2, §6, §7, §8 (encaissement, plafonds d'exposition), §9 · Contrats : `docs/ARCHITECTURE.md` §8.

## Rôle

Valide et enregistre les mises, applique les décisions du moteur, tient les écritures `bets` et `wallet_tx`. Aucun état de jeu en mémoire : la base fait foi, le service est fait pour être répliqué.

## État

| Tâche | Contenu | État |
| --- | --- | --- |
| J2-M3 | Placement et annulation des mises, API HTTP interne (`placeBet`, `cancelBet`, `playerState`), reprise après arrêt | Fait |
| J2-M4 | Encaissements, gains, file des crédits, clôture et invalidation d'une manche, lecture du flux du moteur, `recentRounds`, `voidedRounds` ; premier essai réel avec le moteur | Fait |
| J2-M5 | Configuration du jeu : lecture de `game_config`, verdict du préavis de 24 heures sur les cinq clés liées, publication au moteur par Redis, `drawParameterSchedule`, refus de démarrer ; service connecté sous un rôle non propriétaire ; annulation de sûreté après un débit refusé (EC-50 a) ; attente brève d'une manche tout juste annoncée (EC-54) | Fait |
| J3-M1 | Processus (assemblage, journal, alertes, mesures : il appelle `config.start()` avant de servir), authentification interne, publication de `feed.bet` et de `feed.cashout` (pseudo masqué, R-8), accès du service client à l'état des gains à verser | À faire |

## Ce que J2-M3 livre

| Fichier (`src/`) | Rôle |
| --- | --- |
| `service.ts` | `BetsService` : `placeBet`, `cancelBet`, `playerState`, `applyEngineEvent`, `recover`, `start` / `stop`. La réponse à une demande est la **valeur de retour** ; rien n'est publié vers un joueur (D-053) |
| `http.ts` | `createBetsHttpServer` : les trois routes de `BETS_INTERNAL_API` de cette tâche, corps et réponses validés par les schémas de `@shivala/protocol` |
| `validation.ts` | Règles vérifiées avant tout enregistrement, sur la configuration de la manche (D-030) |
| `money.ts` | Exposition d'une mise (D-031) et seuil d'encaissement d'office (`forcedCashoutCents`), en entiers |
| `wallet-outcomes.ts` | Table de données de D-050 corrigée par D-067 : ce que chaque réponse du portefeuille fait de la mise, du mouvement et du joueur |
| `engine-events.ts` | Application des événements du moteur dans l'ordre de `seq` (§8.9), par `resolveEngineEvent`, effet par `ENGINE_EVENT_BET_EFFECTS` |
| `rollbacks.ts` | Envoi et rejeu des annulations enregistrées dans `wallet_tx`, jusqu'à une réponse définitive (W-2, W-4) |
| `store.ts` | Le SQL du service, et lui seul |
| `redis-events.ts` | `RedisBetsEventSink` : écriture dans le flux Redis `REDIS_STREAMS.betsEvents` |
| `ports.ts` | Ce que le service attend de l'extérieur (flux, journal, alertes, horloge) et ses réglages |
| `testing/` | Doublure du moteur en mémoire (`EngineDouble`, exportée) et banc d'essai des tests d'intégration |

### Chemin d'une mise

1. **Validation**, puis **une transaction** : la mise `PENDING` et son débit à envoyer. La base arbitre seule l'emplacement (index partiel, D-054), le `requestId` (unicité globale) et le plafond de la manche (compteur, D-061).
2. **Débit**, rejoué avec le même `txId` tant que son issue est inconnue et que les mises sont ouvertes. Chaque tentative est comptée **avant** son envoi, dans une transaction qui tient la manche en lecture partagée : après l'application de `engine.round_started`, aucune tentative n'est comptée, donc aucune n'est envoyée (W-1).
3. **Soumission au moteur en deux écritures (D-064)** : la marque « soumise » en base, sous le verrou partagé avec le départ de la manche (S-1), **puis** `bets.bet_placed` dans le flux (S-2). La marque tient lieu de boîte d'envoi : l'événement est réécrit au démarrage et toutes les `resubmitAfterMs` tant que la mise le doit (S-4).
4. **Réponse** : la demande attend ce que les événements du moteur font de la mise, appliqués par cette réplique ou par une autre. `ACCEPTED` n'est rendu qu'une fois la mise `ACTIVE` (débit réussi **et** `engine.bet_registered`).

### Idempotence

- `placeBet` : la clé est `requestId`. Un rejeu rend la réponse de la mise enregistrée, reconstruite depuis la base (statut, cause, code du débit) : même réponse depuis n'importe quelle réplique, après n'importe quel redémarrage. Un `requestId` connu avec un autre joueur ou un autre contenu : `REQUEST_ID_CONFLICT`, sans rien révéler. Un refus prononcé **avant** tout enregistrement (validation, emplacement pris, plafond) n'est pas mémorisé : le rejeu est réévalué.
- `cancelBet` : la clé est la mise (D-062). Une annulation réussie répond `ACCEPTED` à chaque rejeu ; un refus reflète l'état de la mise, ou le refus que le moteur a enregistré pour elle.
- Mouvements : `txId` dérivé de la mise (`deriveTxId`) ; une ligne `wallet_tx` par mouvement, donc au plus un débit et une annulation par mise, quel que soit le nombre de tentatives.

### Réponses HTTP

| Statut | Sens |
| --- | --- |
| `200` | Réponse de la route, refus attendu compris (`outcome: 'REJECTED'` et un code stable) |
| `400` | Corps non conforme au schéma de la route |
| `503` | Issue pas encore connue : la passerelle rejoue la même demande (même `requestId`) |
| `500` | Défaillance inattendue ; même conduite pour la passerelle |

Aucune réponse ne porte un message interne ni un code du portefeuille (D-050).

### Portefeuille : qui décide quoi

`wallet-outcomes.ts` est la seule source. Résumé : `OK` → la mise est soumise au moteur ; `REFUSED` → mise `CANCELLED`, aucun mouvement, puis **une annulation de sûreté** (D-076, EC-50 a : un refus ne répète pas le `txId`, il peut être celui d'un autre débit ; l'annulation ne déplace rien si le débit a vraiment été refusé, rend la mise sinon ; réglage `safetyRollbackAfterRefusedDebit`, à couper quand le portefeuille répétera le `txId` dans ses refus, Q-25) ; `ERROR` (requête rejetée) → traitée comme une issue inconnue : refus `INTERNAL_ERROR`, plus aucun débit, annulation envoyée et rejouée (D-067) ; sans réponse à la fermeture → refus `WALLET_UNAVAILABLE` immédiat (W-3), annulation envoyée après la fin locale de la tentative de débit (W-2) et rejouée sans limite de durée (W-4), ligne `audit_log`, alerte `DEBIT_CANCELLED_UNRESOLVED`, débit `UNRESOLVED` sur la liste à surveiller (W-5). Le service ne renvoie jamais un débit « pour voir » et n'émet aucun crédit de compensation (W-6).

### Réglages (`DEFAULT_BETS_SETTINGS`)

| Réglage | Valeur | Règle |
| --- | --- | --- |
| `resubmitAfterMs` | 2 000 ms | S-4 : écart entre deux écritures de `bets.bet_placed` d'une mise sans réponse |
| `submissionUnansweredAlertMs` | 30 000 ms | S-7 : alerte `BET_SUBMISSION_UNANSWERED` |
| `debitAttemptBoundMs` | délai d'un appel de débit + 500 ms | W-2 : attente avant l'annulation d'un débit dont une autre réplique a pu lancer une tentative |
| `debitRetryDelayMs` | 150 ms | Pause avant le rejeu d'un débit sans réponse |
| `answerTimeoutMs` | 15 000 ms | Attente d'une demande avant `503` |
| `rollbackRetryInitialMs`, `rollbackRetryMaxMs` | 200 ms, 30 000 ms | Pause croissante entre deux essais d'une même annulation |

| `creditRetryInitialMs`, `creditRetryMaxMs` | 200 ms, 30 000 ms | Pause croissante entre deux essais d'un même crédit, sans limite de durée |
| `creditAlertAfterMs` | `null` → valeur de `game_config` de la manche (180 000 ms dans les valeurs de test) | `CREDIT_PENDING_TOO_LONG` |
| `roundClosedResendAfterMs` | 1 000 ms | Écart entre deux écritures de `bets.round_closed` tant que le moteur n'a pas clos la manche |
| `engineEventGapAlertMs` | 5 000 ms | O-9 : seuil de `ENGINE_EVENT_GAP` (demandé par D-058) |
| `engineEventClaimIdleMs` | 5 000 ms | Reprise des entrées lues et non acquittées par une autre réplique |
| `engineEventReadBlockMs` | 1 000 ms | Attente d'une lecture bloquante du flux |
| `safetyRollbackAfterRefusedDebit` | `true` | D-076 : annulation de sûreté après tout débit refusé, tant que le portefeuille ne répète pas le `txId` dans ses refus (un appel de plus par mise refusée) |
| `unknownRoundWaitMs` | 400 ms | EC-54 : attente de `engine.round_opened` avant de répondre `ROUND_NOT_FOUND` à une mise sur une manche inconnue |
| `configRefreshIntervalMs` | 1 000 ms | J2-M5 : relecture de `game_config` (verdicts, entrée en vigueur d'un changement) |

Les deux premières valeurs sont celles que D-064 demandait de fixer en J2-M3, `engineEventGapAlertMs` celle que D-058 demandait en J2-M4 ; toutes sont à mesurer en charge (J5).

## Ce que J2-M4 livre

| Fichier (`src/`) | Rôle |
| --- | --- |
| `payout.ts` | **Le seul endroit où un gain est calculé** : `cashoutPayout` = `min(floor(amount × multiplierCents / 100), maxPayoutPerBet)` (D-021, D-032), en entiers ; et `crossCheckCashoutDecision`, le recoupement d'une décision du moteur avant tout mouvement (D-060) |
| `engine-events.ts` | Les dix événements du moteur sont appliqués : `engine.cashout_decided` (mise `CASHED` **et** ligne de crédit dans la transaction qui avance le curseur, D-070), `engine.round_crashed` (mises actives `LOST`, archive), `engine.round_voided` (mises en attente ou actives `REFUNDED`, annulations ; encaissements confirmés conservés), `engine.round_settled` |
| `credits.ts` | `CreditWorker` : **une** tentative de crédit (comptée avant l'envoi, `txId` dérivé, issue lue dans `CREDIT_ANSWER_RULES`) ; `LocalCreditDispatcher` : relance en processus, sans Redis |
| `credit-queue.ts` | `BullCreditDispatcher` : la file BullMQ des crédits (D-007). Elle ne détient aucun gain : un travail porte un `txId`, la vérité est `wallet_tx`, `rebuild()` la reconstruit |
| `engine-stream.ts` | `RedisEngineEventReader` : lecture du flux `engine-events` par le groupe de consommateurs `bets`, accusés, reprise des entrées d'une réplique arrêtée, alerte `ENGINE_EVENT_GAP` |
| `publications.ts` | `bet.cashed`, `feed.cashout`, `balance.updated` : construits par renommage, validés par `parseServerMessage` avant publication (D-053) ; `RedisBetsBroadcaster` |
| `redis-events.ts` | Forme d'une entrée de flux : **un champ `payload`**, le message en JSON, dans les deux sens (celle du moteur) |

### Fin d'une manche

1. **Encaissement.** `engine.cashout_decided` appliqué à son tour : la table des effets dit si l'état de la mise le permet, puis la décision est recoupée (joueur, manche démarrée, multiplicateur maximal, cible d'un `AUTO`, seuil d'un `MAX_PAYOUT`, `requestId`). Un échec ne déplace aucun argent : l'événement est gardé en entier (`engine_events_applied.anomaly`), l'alerte part, le curseur avance, la mise suit le sort de sa manche.
2. **Gain.** Calculé une fois, enregistré avec la mise ; la base refuse un gain au-dessus de `amount × multiplicateur` et au-dessus de l'exposition de la mise (migration `0009`).
3. **Crédit.** Envoyé après la validation de la transaction, rejoué avec le même `txId` jusqu'à une réponse définitive. Table de données (`CREDIT_ANSWER_RULES`, un test par ligne) :

| Réponse du portefeuille | Ligne `wallet_tx` | Rejoué | Alerte |
| --- | --- | --- | --- |
| `OK` (champ inconnu compris) | `SUCCEEDED` | Non | — ; `balance.updated` au joueur |
| `REFUSED` (`DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`) | `REFUSED` ; entrée dans l'état des gains à verser (échéance + 24 h) | **Non** | `WALLET_MOVEMENT_REFUSED` et `CREDIT_REFUSED_PAYOUT_DUE`, au premier refus |
| `ERROR` (requête rejetée) | reste `PENDING`, code conservé | Oui | `WALLET_MOVEMENT_REFUSED`, à la première occurrence |
| Réponse illisible | reste `PENDING` | Oui | `WALLET_MOVEMENT_REFUSED`, à la première occurrence |
| Pas de réponse (délai, réseau, 5xx) | reste `PENDING` | Oui | `CREDIT_PENDING_TOO_LONG` au-delà de `creditAlertAfterMs` |

4. **Arrêt.** Mises encore `ACTIVE` → `LOST` ; `crash_point` et `seed` entrent en base à cet instant et pas avant.
5. **Invalidation.** Mises `PENDING` ou `ACTIVE` → `REFUNDED`, annulation du débit (un débit sans issue : plus aucun envoi, annulation rejouée, alerte) ; encaissements confirmés intacts ; alerte `ROUND_VOIDED` et ligne `audit_log`. La manche est marquée invalidée, puis `SETTLED` à `engine.round_settled`.
6. **Clôture.** `bets.round_closed` est écrit dès que l'issue de la manche est enregistrée et qu'aucune de ses mises n'est `PENDING` — les gains sont **enregistrés**, pas forcément versés (D-025). La requête `findRoundsToClose` est la boîte d'envoi : l'événement est réécrit toutes les `roundClosedResendAfterMs` et au démarrage, jusqu'à `engine.round_settled`.

### Gain dont le crédit est refusé (D-066)

`refusedCreditsReport()` rend l'état que consulte le service client (valide pour `refusedCreditsReportSchema`) ; `reportOverdueRefusedCredits()` lève `REFUSED_CREDIT_PAYOUT_OVERDUE` à l'échéance (horloge de la base) ; `recordRefusedCreditPayout()` inscrit le versement par ajout, tracé dans `audit_log`. Le jeu n'émet aucun second crédit. L'accès du service client à ces trois fonctions (route d'exploitation, export) est J3-M1.

### Lecture du flux du moteur (choix de D-058)

Toutes les répliques sont des consommateurs du **même groupe `bets`**, chacune sous son nom. Redis remet chaque entrée à une réplique ; l'ordre de remise n'a aucune importance, parce que la vérité de « déjà appliqué » est le curseur en base. Une réplique trie ce qu'elle détient par `seq`, n'acquitte que ce que `applyEngineEvent` autorise (appliqué et validé, relivraison prouvée, époque destituée), garde en attente un événement en avance ou en conflit, et reprend par `XAUTOCLAIM` les entrées d'une réplique muette depuis `engineEventClaimIdleMs`. Le groupe est créé par le moteur à sa prise d'époque, à partir du premier événement ; le lecteur le crée de la même façon s'il démarre avant lui.

## Ce que J2-M5 livre

| Fichier (`src/`) | Rôle |
| --- | --- |
| `game-config.ts` | Règles pures, sans base ni horloge : verdict d'un changement (`judgeUnjudgedChanges`), configuration remise au moteur et sa version (`resolveEngineConfig`), calendrier public (`buildDrawParameterSchedule`) |
| `config-service.ts` | `GameConfigService` : lit `game_config` (le service de mises est le seul lecteur, D-030), enregistre les verdicts, publie au moteur (`RedisGameConfigSnapshotStore` pour la clé `REDIS_KEYS.gameConfig`, puis `bets.config_published`), répond à `drawParameterSchedule`, contrôle les conditions de démarrage |

### Qui applique quoi, et quand

- **Clé sans préavis** (onze clés) : la dernière ligne valide dont `valid_from` est atteint. Publiée au tour de relecture suivant ; le moteur l'applique à **la prochaine manche qu'il crée**, jamais à la manche en cours (essai avec le vrai moteur, sur `minBet`).
- **Clé soumise au préavis** (`NOTICE_BOUND_GAME_CONFIG_KEYS`, cinq clés) : toute ligne après la première de sa clé est un **changement**. Il ne compte que si le service l'a **accepté** : valeur valide ; `valid_from ≥ created_at + 24 h` ; pas déjà quatre changements en attente pour la clé à son annonce (D-071) ; insertion validée au plus 5 s après `created_at`, d'après `pg_xact_commit_timestamp(xmin)` (D-072) ; `maxBet ≤ maxPayoutPerBet` à chaque instant où il serait en vigueur (D-077). Sinon : **jamais appliqué**, alerte `DRAW_PARAMETER_NOTICE_VIOLATED`, valeur précédente conservée, absent du calendrier.
- **Le verdict est rendu une fois**, à la première lecture, et inscrit dans `game_config_notice_verdicts` (ajout seul, tracé dans `audit_log`). Ensuite c'est le verdict inscrit qui fait foi, sur toutes les répliques et après tout redémarrage — y compris quand PostgreSQL a purgé l'horodatage de validation. Un changement **sans verdict** dont l'horodatage a disparu est écarté hors développement (`COMMIT_INSTANT_UNKNOWN`).
- **Deux instants.** Le calendrier (`drawParameterSchedule`) dit un changement en vigueur à `effectiveAtMs` ; le moteur ne le reçoit qu'à `effectiveAtMs` + 5 s de l'horloge de la base (`NOTICE_PUBLICATION_GUARD_MS`, D-071) : aucune manche ne porte donc une valeur avant son entrée en vigueur, même si les deux horloges diffèrent de quelques secondes.
- **`parameters.announced`** est diffusé quand le service accepte un changement, donc après la validation de son insertion (D-072), une fois.
- **Version de la configuration** (`configVersion`) : 1 + nombre de lignes qui comptent à l'instant lu. Les lignes ne sont jamais supprimées, un verdict ne change pas, le temps avance : ce nombre ne décroît jamais et ne demande aucune mémoire ; deux répliques publient la même version pour la même configuration, et la clé Redis refuse une version plus basse que celle qu'elle détient.
- **Configuration incohérente dans son ensemble** (`minBet > maxBet`, garde de fin de mises plus longue que la durée des mises) : non publiée, le moteur garde la précédente, alerte `GAME_CONFIG_NOT_PUBLISHED` (alerte locale au service, demandée à Awa pour le contrat).

### Refus de démarrer (`config.start()`, hors développement)

`ConfigStartupError`, avec un code et un message qui nomme ce qu'il faut corriger, jamais un secret : `GAME_CONFIG_KEY_MISSING` (le message **nomme les clés** sans valeur en vigueur), `GAME_CONFIG_INCOHERENT`, `DATABASE_SUPERUSER`, `DATABASE_TABLE_OWNER`, `DATABASE_EXCESSIVE_RIGHTS` (D-075), `COMMIT_TIMESTAMPS_NOT_TRACKED` (D-072). « Développement » veut dire `NODE_ENV=development` ou `test`, et rien d'autre (`isDevelopmentEnvironment`) : là, les mêmes constats sont journalisés et les clés manquantes prennent les valeurs de test fictives de `TEST_GAME_CONFIG`.

### Rôle de base du service (D-075)

Le service se connecte avec un compte membre de `shivala_bets` et de rien d'autre (`db/README.md`, « Rôles »). Tous les essais d'intégration de ce dossier tournent ainsi : le banc crée un compte jetable par essai (`testing/harness.ts`) ; la connexion d'administration ne sert qu'aux essais eux-mêmes, pour préparer et lire la base.

## Limites connues

- **Aucun processus.** Le lecteur du flux, la file BullMQ, la diffusion Redis et le service existent et sont essayés ensemble (`real-engine.integration.test.ts`), mais rien ne les assemble en un programme qui démarre : J3-M1. Par défaut le service relance les crédits en processus (`LocalCreditDispatcher`) ; `BullCreditDispatcher` se branche par `creditDispatcher`.
- **Configuration du jeu.** `GameConfigService` existe et est essayé avec le vrai moteur, mais aucun processus ne l'appelle encore : `config.start()` avant de servir, puis la boucle du service (`config` dans `BetsServiceDependencies`), c'est J3-M1. Sans la clé `REDIS_KEYS.gameConfig` le moteur refuse de démarrer (`GAME_CONFIG_MISSING`).
- **Préavis et purge des horodatages.** Un changement doit être lu par un service en marche avant que PostgreSQL purge son horodatage de validation (gel des anciennes transactions, des millions de transactions plus tard en réglage courant) ; sinon il est écarté et doit être réannoncé. Reproduit sur une instance jetable le 2026-12-01 (journal).
- **Cohérence de `minBet` avec `maxBet`.** `minBet` n'est pas soumis au préavis : un `minBet` au-dessus du `maxBet` en vigueur n'est pas refusé à l'insertion ; la configuration n'est alors plus publiée (alerte) jusqu'à une ligne qui la rétablit. Pendant ce temps le calendrier public reste juste pour les cinq clés liées.
- **Annulation de sûreté (EC-50 a).** Elle rend sa mise au joueur dont le débit appliqué a été lu comme refusé. Elle ne détecte pas le croisement : le portefeuille répond `OK` à l'annulation d'un débit inconnu comme à celle d'un débit appliqué (D-051). Le rapprochement quotidien reste le seul constat (J3-M2). Le cas inverse — un `OK` croisé — était déjà refusé par le client (`txId` répété).
- **Attente d'une manche inconnue (EC-54).** Une mise sur un identifiant de manche qui n'existe pas attend `unknownRoundWaitMs` avant son refus, sans rien enregistrer : quelques lectures de la base par requête. La limite de débit par joueur est à la passerelle (J3-Y1).
- **Solde connu d'un joueur.** Tenu en mémoire par réplique (dernière réponse du portefeuille) : `null` après un redémarrage ou sur une réplique qui n'a jamais parlé au portefeuille pour ce joueur (D-073).
- **Alertes « une fois ».** `CREDIT_PENDING_TOO_LONG`, `REFUSED_CREDIT_PAYOUT_OVERDUE`, réponse de crédit illisible et `ENGINE_EVENT_GAP` sont levées une fois par objet **et par processus** : un redémarrage ou une autre réplique les relève. Les alertes d'un refus et d'une requête rejetée, elles, sont levées une seule fois quel que soit le nombre de répliques (l'écriture en base arbitre).
- **Entrée de flux illisible ou en conflit.** Jamais acquittée : elle reste dans la liste d'attente du groupe et est relue à chaque tour. Au-delà de quelques centaines d'entrées de ce genre, les lectures ralentissent ; une personne doit les traiter (`RUNBOOK.md`, J5).
- **`feed.cashout`.** Publié seulement si un pseudo masqué est fourni (`maskPlayerName`) ; sa source reste une question produit (R-8).
- **`feed.bet`.** Le service signale la mise devenue `ACTIVE` (`BetActivationListener`), mais ne publie pas le message : il lui faut le pseudo masqué, dont le format et la source restent une question produit (R-8, J3-M1).
- **W-2 entre répliques.** Une réplique ne sait pas si une autre a une tentative de débit en cours : elle attend alors `debitAttemptBoundMs` avant d'annuler. L'intervalle entre le comptage d'une tentative et son envoi sur le réseau n'est couvert que par cette marge.
- **Authentification interne.** Aucune (D-060 : exigée avant la mise en ligne, J3-M1).

## Interdits

- Ne décide jamais du résultat d'une manche et ne connaît pas le point d'arrêt avant `CRASHED`.
- Aucune ligne d'argent modifiée ou supprimée : on ajoute.
- Aucun `bets.bet_placed` avant la marque validée en base ; aucun débit après la fermeture des mises.

## Commandes

- `npm test -w @shivala/bets` : tests unitaires (tables de données, validation, calculs).
- `npm run test:integration` (racine, `DATABASE_URL` et `REDIS_URL`) : le service réel sur PostgreSQL **sous un compte membre de `shivala_bets`**, le vrai client signé contre le portefeuille simulé, les flux Redis, la file BullMQ ; le moteur est la doublure (`testing/engine-double.ts`), sauf dans `real-engine.integration.test.ts` et `config.integration.test.ts`, qui font tourner le **vrai moteur** de `@shivala/engine` (dépendance de test) sous un nom de connexion Redis à eux (`bets-it-engine`, EC-55). Chaque test a sa propre base, clonée de celle du fichier.

Exploitation (démarrage, changement d'un réglage, gain dont le crédit est refusé, reprise après panne) : `docs/RUNBOOK.md`. Tâches : `docs/PLAN.md` (J2-M*, J3-M*).
