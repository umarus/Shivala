# @shivala/protocol — protocole

**Propriétaire : Yao** (messages temps réel) · types transverses et événements internes relus et arbitrés par **Awa** · Spécification : `docs/SPEC.md` §5, §3 (états), §7 (statuts d'une mise).

## Rôle

Source unique des types et des schémas de validation des messages, partagée par les services et par le client de jeu. Les contrats sont écrits ici **avant** tout code qui les utilise (`docs/TEAM.md`, « Les contrats d'abord »).

## Vue d'ensemble (état au 2026-12-02, jalon 3 en cours : protocole version 6 validé ; contrats d'ouverture D-090 à D-094 ; intégration Bet360 simulée D-095 à D-098)

Tout s'importe depuis la racine du paquet : `import { … } from '@shivala/protocol'` — **sauf le contrat de l'intégration Bet360 simulée**, qui a son entrée à part, `@shivala/protocol/simulated` (développement et essais seulement, D-097). Trois dossiers, trois responsables :

| Dossier | Contenu | Tenu par | Qui l'utilise |
| --- | --- | --- | --- |
| `src/client/` | Messages client ↔ serveur (SPEC §5 et ajouts validés, D-044) : schémas, types, analyse d'une trame, catalogues, exemples. **Protocole version 6** (`PROTOCOL_VERSION`), validé par D-071, D-077 et D-087 : la version 2 a ajouté `publicConfig` et `previousRoundBets`, la version 3 a retiré `requestId` de `bet.cancel` et de ses réponses, la version 4 ajoute `balance.updated`, `state.request`, `parameters.*`, `voided.*`, `openedAtMs`, `reason` et les codes de fermeture 4002 à 4005, la version 5 ajoute `currentLimits` à `parameters.schedule`, la version 6 ajoute `chainIndex` et `openedAtMs` à chaque manche de `history.rounds` et plafonne `pending` de `parameters.schedule` (`docs/PROTOCOL.md` §3) | Yao | Passerelle, moteur et service de mises (qui publient des messages déjà formés), client de jeu |
| `src/shared/` | Types de base, énumérations, codes d'erreur, transitions, `txId`, clés de `game_config`, paramètres publiés d'une manche, préavis de 24 heures, alertes d'exploitation, gains dont le crédit est refusé, `validate` | Awa (D-016) | Tous |
| `src/internal/` | Échanges entre services : événements durables (ceux du moteur portent leur époque et leur numéro d'ordre), règle d'ordre d'application et d'identité d'un événement, ordre des écritures d'une soumission de mise, commande d'encaissement, API interne des mises (six routes), état public de la manche, diffusion, noms Redis ; depuis le jalon 3 : session d'un compte entre plusieurs passerelles, signature des appels entre nos services, admission d'un joueur (session vérifiée, mode d'intégration) | Awa (D-016) | Moteur, service de mises, passerelle |
| `src/internal/simulated/` | **Entrée à part `@shivala/protocol/simulated`** : contrat de l'intégration Bet360 simulée — jeton de session simulé, route de la plateforme simulée, compte de démonstration « Jon Do », clé de développement publiée, réponses provisoires à P-1, P-2 et P-3, garde-fous (D-096 à D-098, `docs/INTEGRATION-SIMULEE.md`). **Hypothèses de simulation, à confirmer par Bet360 ; jamais hors développement** | Awa | Plateforme et portefeuille simulés (Mariam), le seul module de la passerelle qui lit un jeton (Yao), client de jeu en développement |

Ce que le paquet garantit, par des tests exécutés par `npm test` (1 314 tests dans ce paquet au 2026-12-02, tous réussis) :

- chaque message a un schéma strict, un type déduit du schéma et un exemple valide ; un champ inconnu ou manquant est refusé ;
- aucun message qui peut partir avant l'arrêt d'une manche n'a de champ capable de porter le point d'arrêt ou la graine, ni côté client ni entre services (`secrecy.test.ts` dans `client/` et `internal/`) ;
- tous les exemples JSON de `docs/PROTOCOL.md` valident contre les schémas ;
- la règle d'ordre des événements du moteur (D-058) donne le même résultat quel que soit l'ordre d'arrivée : modèle exécuté sur 500 manches générées, chacune livrée dans quatre ordres aléatoires avec doublons (`internal/event-order.test.ts`) ;
- un événement du moteur à une position déjà appliquée n'est un doublon que s'il a le même `eventId` et la même époque que l'enregistrement de cette position ; sinon c'est un conflit (D-065, `internal/event-resolution.test.ts`) ;
- un changement de l'une des cinq clés soumises au préavis, annoncé moins de 24 heures avant son entrée en vigueur, ne valide pas (D-055, D-063) ;
- une configuration publique de manche qui se contredit (`minBet` au-dessus de `maxBet`) ne valide pas (EC-48) ;
- une page de `recentRounds` ne liste pas deux fois une manche et suit l'ordre décroissant de `chainIndex` ; une réponse de `drawParameterSchedule` ne peut ni dater une annonce après elle-même, ni porter deux changements d'une clé au même instant, ni contredire sa propre valeur en vigueur, ni porter plus de changements en attente que la base n'en admet (D-071, `internal/review-j2-wave1.test.ts`) ;
- `playerState` ne peut pas entrelacer les mises de ses deux manches, et les limites en vigueur du calendrier ne peuvent pas se contredire (D-077, même fichier) ;
- `history.rounds` suit l'ordre strictement décroissant de `chainIndex` et ne porte ni la manche en cours ni un champ nommant une autre manche (version 6, `client/version-6.test.ts`) ;
- une entrée de flux porte un seul champ `payload`, et chaque flux a un groupe de consommateurs et un seul (D-078, `internal/closing-j2.test.ts`) ;
- aucune annulation n'est due après un débit refusé, mais une annulation de sûreté le suit, et jamais le débit d'une mise qui joue (D-081, `shared/decisions-j2-closing.test.ts`) ;
- une page de `voidedRounds` ne liste pas deux fois une manche, suit l'ordre décroissant de `chainIndex` et ne porte pas plus d'entrées que le total publié (D-090, `internal/opening-j3.test.ts`) ;
- de deux connexions d'un même compte, une relecture du titulaire en laisse exactement une, quels que soient leurs numéros d'ordre — y compris après la perte du compteur (D-095, `internal/gateway-sessions.test.ts`) ;
- un jeton émis avant l'ouverture de la session en cours d'un compte ne la remplace pas (D-096, `internal/session-admission.test.ts`) ;
- la simulation n'est accordée qu'en développement, et rien de la simulation — ni la clé de développement, ni le jeton de référence — n'est exporté par la racine du paquet (D-097, même fichier) ;
- la plateforme simulée et la passerelle s'accordent sur un **jeton de référence**, recalculé par un essai ; les exemples de `docs/INTEGRATION-SIMULEE.md` valident contre le contrat (`internal/simulated/`) ;
- aucune source du paquet n'importe un module Node : il tourne dans le navigateur.

Ce qu'il ne garantit pas : les contrats internes ont circulé sur un vrai Redis entre le moteur et le service de mises (jalon 2), mais **aucun message client n'a encore circulé sur un vrai WebSocket** (la passerelle arrive au jalon 3) ; la session entre passerelles, la signature des appels internes et le jeton simulé sont des **contrats seulement** : personne ne les met encore en œuvre ; le paquet ne calcule aucune signature (ni HMAC ni comparaison en temps constant : c'est le travail de l'appelant), et le poids de Valibot dans le lot du navigateur n'est pas mesuré (J4-I1).

Noms et unités (D-045) : dans `src/client/`, les champs nommés par SPEC §5 gardent leur nom (`autoCashout`, `multiplier`, `crashPoint`, `closesAt`) ; dans `src/shared/` et `src/internal/`, l'unité est dans le nom (`autoCashoutCents`, `crashPointCents`, `closesAtMs`). Les valeurs sont identiques : entiers de centièmes, millisecondes, francs entiers. Le passage de l'un à l'autre est un renommage, fait par le composant qui construit le message client (D-053, `docs/ARCHITECTURE.md` §8.8).

## Messages client ↔ serveur (J1-Y1, Yao)

Section tenue par Yao. Référence lisible : [`docs/PROTOCOL.md`](../../docs/PROTOCOL.md) (champs, sens, moment d'envoi, un exemple JSON par message). Tout s'importe depuis la racine du paquet.

| Fichier de `src/client/` | Contenu |
| --- | --- |
| `client-messages.ts` | Client → serveur : `bet.place`, `bet.cancel`, `bet.cashout` et, depuis la version 4, `state.request`, `parameters.request`, `voided.request` ; `clientMessageSchema`, `ClientMessage` |
| `server-messages.ts` | Serveur → client : `round.*`, `feed.*`, `bet.*`, `state.sync`, `sync.heartbeat`, `error`, `session.replaced`, `history.rounds` et, depuis la version 4, `balance.updated`, `parameters.announced`, `parameters.schedule` (avec `currentLimits` depuis la version 5 ; `pending` : 20 au plus, 4 par clé, depuis la version 6), `voided.rounds` ; `history.rounds` porte `chainIndex` et `openedAtMs` par manche depuis la version 6 ; `serverMessageSchema`, `ServerMessage` ; `WS_CLOSE_CODES`, `WS_CLOSE_CATALOG`, `HISTORY_MAX_ROUNDS` ; `splitPlayerStateBets(bets, roundId)` : répartition des mises de `playerState` entre `bets` et `previousRoundBets` de `state.sync` (D-077, D-087) |
| `common.ts` | `PROTOCOL_VERSION`, paramètres du tirage publiés (D-039 ; `houseEdgeBpsSchema` vient de `src/shared/`), `playerBetSchema`, `maskedNameSchema` |
| `parse.ts` | `parseClientMessage`, `parseServerMessage` : valeur typée ou `ProtocolParseError`, sans exception |
| `catalog.ts` | `CLIENT_MESSAGE_CATALOG`, `SERVER_MESSAGE_CATALOG` : chaque message, son schéma, son audience, s'il est dans SPEC §5 (`inSpec`), s'il peut porter le résultat d'une manche (`mayCarryOutcome`) |
| `examples.ts` | Un exemple valide par message (valeurs fictives) ; `STATE_SYNC_EXAMPLES` par état de manche |

À savoir :

- **Unités.** Montants : entiers de XOF. Multiplicateurs (`autoCashout`, `multiplier`, `crashPoint`) : **entiers de centièmes**, sous les noms de SPEC §5 ; aucune conversion à la passerelle. Tirage : `houseEdgeBps`, `maxMultiplierCents`, dans les unités de `@shivala/fairness`. Heures : millisecondes depuis l'époque Unix.
- **Objets stricts** dans les deux sens : champ inconnu refusé, pas de champ optionnel (`null`). Tout changement d'un message augmente `PROTOCOL_VERSION`.
- **Secret.** Aucun message antérieur à `round.crashed` n'a de champ pouvant porter le point d'arrêt ou la graine : `secrecy.test.ts` le prouve sur les schémas, avec une liste relue des champs de chacun de ces messages. Ajouter un champ à l'un d'eux fait échouer le test tant que la liste n'est pas mise à jour.
- **Documentation vérifiée.** `protocol-doc.test.ts` extrait tous les blocs JSON de `docs/PROTOCOL.md` et les valide contre les schémas.
- **Navigateur.** `browser-safe.test.ts` vérifie qu'aucune source du paquet (hors tests) n'importe un module Node.
- Ajouts hors SPEC §5 (`inSpec: false`) : **validés par Awa le 2026-11-28 (D-044)**. `inSpec` dit d'où vient un message, pas qu'il est provisoire.
- Fait : `publicConfig` dans `round.betting` et `state.sync` (version 2, J1-CY1) ; `bet.cancel` et ses réponses sans `requestId` (version 3, J1-CY2). Version 4 (J2-Y1), validée par D-071 : solde et statuts d'un joueur resté connecté, changements annoncés et journal des manches invalidées côté client. Version 5 (J2-Y1b), validée par D-077 : `currentLimits` dans `parameters.schedule`, `previousRoundBets` selon D-068. **Version 6 (J2-Y2), validée par D-087 :** `chainIndex` et `openedAtMs` dans `history.rounds`, ordre strictement décroissant ; `pending` de `parameters.schedule` plafonné par `NOTICE_BOUND_PENDING_CHANGES_MAX` (20) et par clé (4), l'ancien plafond de 49 n'est plus exporté ; `parameters.announced` émis après la validation de l'insertion (D-072) ; le mot « proposition » retiré de `PROTOCOL.md`. Rien ne reste dû sur les versions 4 à 6.

## Types transverses et contrats internes (J1-A1, Awa)

Section tenue par Awa (D-016). Tout s'importe depuis la racine du paquet : `import { … } from '@shivala/protocol'`. Détail des règles : `docs/ARCHITECTURE.md` §8.

Bibliothèque de schémas : **Valibot 1.x** (D-018). Chaque type est déduit de son schéma (`v.InferOutput`). Convention de nommage : `fooSchema` pour le schéma, `Foo` pour le type, `FOOS` pour la liste des valeurs d'une énumération.

| Dossier | Fichier | Contenu |
| --- | --- | --- |
| `src/shared/` | `primitives.ts` | `AmountXof`, `BalanceXof`, `MultiplierCents`, `AutoCashoutCents` (≥ 1,01x), `MaxMultiplierCents` (≥ 1,01x), `HouseEdgeBps` (0 à 9 999), `PublicSalt` (D-041), `RoundId`, `BetId`, `RequestId`, `PlayerId`, `Slot`, `WallClockMs`, `DurationMs`, `SeedHash`, `Seed`, `ChainIndex`, et leurs schémas |
| | `enums.ts` | `RoundState`, `BetStatus`, `WalletTxType`, `CashoutKind`, `RoundVoidReason`, `Currency` ; statuts d'un mouvement de portefeuille (D-070) : `WALLET_TX_STATUSES`, `walletTxStatusSchema`, `FINAL_WALLET_TX_STATUSES`, `WALLET_TX_STATUSES_BY_TYPE` |
| | `error-codes.ts` | `ErrorCode` et ses sous-ensembles `BetRejectionCode`, `CancelRejectionCode`, `CashoutRejectionCode` |
| | `transitions.ts` | `ROUND_STATE_TRANSITIONS`, `BET_STATUS_TRANSITIONS` (données, sans logique), statuts définitifs, actions du joueur par état ; `SLOT_HOLDING_BET_STATUSES`, `holdsSlot` : seul `CANCELLED` libère l'emplacement (D-054) ; `DEBIT_OUTCOMES`, `ROLLBACK_DUTY_BY_DEBIT_OUTCOME`, `debitOutcomeRequiresRollback`, et, pour l'annulation de sûreté après un débit refusé (D-081), `SAFETY_ROLLBACK_DEBIT_OUTCOMES`, `debitOutcomeIsFollowedByRollback` : un débit rejeté (`ERROR`) s'annule comme une issue inconnue (D-067) |
| | `draw-parameter-notice.ts` | Préavis de 24 heures (D-055, étendu par D-063) : `DRAW_PARAMETER_NOTICE_MS`, `NOTICE_BOUND_GAME_CONFIG_KEYS` (cinq clés : `houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`), `DRAW_PARAMETER_GAME_CONFIG_KEYS`, `NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS`, `satisfiesDrawParameterNotice`, `noticeBoundChangeSchema` (alias : `drawParameterChangeSchema`), `noticeBoundLimitsSchema` |
| | `draw-parameter-notice.ts` (suite, D-071 et D-072) | `NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY` (4) et `NOTICE_BOUND_PENDING_CHANGES_MAX` (20) : plafond des changements en attente ; `NOTICE_PUBLICATION_GUARD_MS` et `earliestPublicationToEngineAtMs` : marge entre l'horloge de la base et celle du moteur ; `mayRoundUseNoticeBoundChange` : la règle publique, contrôlée sur `openedAtMs` ; `NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS` et `isAnnouncementCommittedPromptly` : une annonce compte à partir de sa validation |
| | `alerts.ts` | Codes stables des alertes d'exploitation (`OPERATIONAL_ALERTS`, **vingt codes**). Les quatre codes réservés par D-080 sont au contrat depuis l'ouverture du jalon 3 (D-090) : `STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED`, `ROUND_LEFT_OPEN`. Le vingtième, `SIMULATED_TOKEN_PRESENTED` (D-097), signale un jeton de la plateforme simulée présenté à un service qui n'est pas en mode simulé |
| | `refused-credit.ts` | Gain dont le crédit est refusé, versé par le service client sous 24 heures (D-066) : `REFUSED_CREDIT_PAYOUT_DEADLINE_MS`, `refusedCreditSchema` (contenu de l'alerte `CREDIT_REFUSED_PAYOUT_DUE`), `refusedCreditsReportSchema` (état consultable), `isRefusedCreditPayoutOverdue` |
| | `tx-id.ts` | `deriveTxId(betId, type)`, `parseTxId`, `txIdSchema` — seule façon de construire un `txId` (D-034) |
| | `game-config.ts` | Clés typées de `game_config` : `GAME_CONFIG_VALUE_SCHEMAS`, `gameConfigSchema`, `gameConfigEntrySchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` (valeurs de test, fictives). Ce qui est publié avec une manche : `roundDrawParametersSchema` (`houseEdgeBps`, `maxMultiplierCents` : D-039) et `publicGameConfigSchema`, `PUBLIC_GAME_CONFIG_KEYS`, `toPublicGameConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet` : D-046) |
| | `validation.ts` | `validate(schema, valeur)` → `Result` typé, sans exception |
| | `operators.ts` (J6-A1, D-101, D-102) | `operatorIdSchema`, `roomIdSchema` (1 à 32 caractères `[a-z0-9-]`), `DEFAULT_ROOM_ID` (`main`), `playerRefSchema` (un joueur = opérateur + identifiant), `formatPlayerRef`, `parsePlayerRef` |
| | `money.ts` (J6-A1, D-114) | Montants en **unités mineures entières** : `CURRENCY_EXPONENTS` (XOF 0, EUR 2, USD 2), `CURRENCY_SYMBOLS`, `minorUnitsSchema`, `nonNegativeMinorUnitsSchema`, `signedMinorUnitsSchema`, `moneySchema` (montant **avec** sa devise), `nonNegativeMoneySchema`, `signedMoneySchema`, `moneyInCurrencySchema`, `parseDecimalAmount` (texte en unités principales → unités mineures, sans flottant ; refuse un montant XOF avec des centimes), `formatMinorUnits`. `enums.ts` : `CURRENCIES` = XOF, EUR, USD et `operatorCurrencySchema` ; **`currencySchema` et `Currency` restent limités à XOF** pour le code mono-opérateur, jusqu'à J6-A2 |
| | `config-scopes.ts` (J6-A1, D-106) | Les seize clés réparties par portée : `GAME_CONFIG_KEY_SCOPES`, `ROOM_GAME_CONFIG_KEYS`, `OPERATOR_GAME_CONFIG_KEYS`, clés liées de la salle et de l'opérateur, `roomGameConfigSchema`, `operatorGameConfigSchema` (limites en unités mineures), `scopedGameConfigEntrySchema` (aucune clé sans portée), `operatorAllowedRangesSchema`, `operatorConfigOutOfRange`, `roomPublicConfigSchema`, `operatorPublicConfigSchema`, `roomGameConfigSnapshotSchema`, `TEST_ROOM_GAME_CONFIG`, `TEST_OPERATOR_GAME_CONFIGS` (`demo-xof`, `demo-eur`) |
| | `error-codes.ts`, `alerts.ts` (ajouts J6-A1, D-118) | Codes **réservés**, pas encore dans les catalogues vivants : `RESERVED_MULTI_OPERATOR_ERROR_CODES` (`GAME_SUSPENDED`, `PLAYER_EXCLUDED`), `RESERVED_MULTI_OPERATOR_ALERTS` (sept alertes). Ils entrent dans `ERROR_CODES` et `OPERATIONAL_ALERTS` avec la tâche qui les lève |
| `src/internal/` | `engine-events.ts` | Événements moteur → mises (`EngineEvent`) ; chacun porte `engineEpoch` et `seq` (D-058, D-059) |
| | `event-order.ts` | Règle d'application des événements du moteur : **`resolveEngineEvent`** (règle complète : position, puis identité à une position déjà appliquée, D-065), `classifyEngineEvent` (position seulement : ne jamais acquitter sur sa seule réponse), `appliedEngineEventSchema`, `engineEventCursorSchema`, table `ENGINE_EVENT_BET_EFFECTS` (événement × état de la mise) ; soumission d'une mise : `BET_SUBMISSION_WRITE_ORDER`, `owesBetPlacedEvent` (D-064). Explication : `docs/ARCHITECTURE.md` §8.3 et §8.9 |
| | `bets-events.ts` | Événements mises → moteur (`BetsEvent`) |
| | `engine-commands.ts` | Commande passerelle → moteur (`gateway.cashout_requested`) |
| | `bets-api.ts` | API HTTP interne passerelle → mises (`BETS_INTERNAL_API` : `placeBet`, `cancelBet`, `playerState`, `recentRounds`, `voidedRounds`, `drawParameterSchedule` ; requêtes, réponses, `BetView`, `ArchivedRoundView`, `VoidedRoundView`, `RECENT_ROUNDS_MAX`). `recentRounds` est la source de `history.rounds` (D-047) ; depuis D-071, `ArchivedRoundView` porte `chainIndex` et `openedAtMs`, et la réponse de `drawParameterSchedule` contient toujours tous les changements en attente (pas de curseur) ; `playerState` ne lit jamais le portefeuille (D-073) ; `voidedRounds` celle du journal public des manches invalidées (D-056) ; `drawParameterSchedule` celle des valeurs en vigueur et des changements annoncés des cinq clés soumises au préavis (D-055, D-063). `playerState` rend les mises des deux manches les plus récentes (`PLAYER_STATE_ROUNDS`, D-068), **la plus récente d'abord** (D-077 : c'est l'ordre de la liste qui dit laquelle est la plus récente) |
| | `round-snapshot.ts` | `PublicRoundSnapshot` (état public de la manche, avec ses paramètres de tirage et `publicConfig`), `ChainCursor`. `openedAtMs` : heure murale du moteur à l'entrée en `BETTING` (D-071). Manche invalidée : variante `SETTLED` avec `voided: true` dès l'invalidation (D-074) |
| | `broadcast.ts` | Enveloppe de diffusion vers les passerelles (`broadcastEnvelopeSchema`) |
| | `channels.ts` | Noms des flux, canaux et clés Redis, dont `engineEpoch` et `engineEventCursor`. Forme d'une entrée de flux : `STREAM_PAYLOAD_FIELD` (un seul champ `payload`, le message en JSON). Groupes de consommateurs : `BETS_CONSUMER_GROUP`, `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME`, `STREAM_CONSUMER_GROUPS` (D-078). Depuis le jalon 3 : `REDIS_KEYS.engineActiveLock` (verrou du moteur actif, D-091), `REDIS_KEYS.sessionGeneration` et `REDIS_PUBSUB_CHANNELS.sessions` (D-092) |
| | `event-id.ts` | `deriveEventId`, `eventIdSchema` |
| | `gateway-sessions.ts` | « Un compte, une session » entre plusieurs passerelles (D-092, amendée par D-095) : `sessionOwnerKey(playerId)` et `SESSION_OWNER_KEY_PREFIX`, `sessionHolderSchema` (le titulaire), `gatewaySessionOpenedSchema` / `gatewaySessionSignalSchema` (le signal `gateway.session_opened`), `SESSION_HOLDER_DEFAULTS` (vie 60 s, relecture 5 s). Trois règles en fonctions : `sessionIsReplacedBy` pour un **signal** (génération strictement supérieure) ; `judgeHolderReread` pour un titulaire **relu dans Redis** (`RENEW`, `REWRITE`, `EVICT`, `EVICT_COUNTER_REGRESSED` : tout autre titulaire du compte évince, quelle que soit sa génération) ; `nextSessionGeneration` (le compteur se porte au-dessus du titulaire en place) |
| | `internal-auth.ts` | Authentification des appels HTTP entre nos services (D-093) : `INTERNAL_AUTH_HEADERS` (quatre en-têtes `x-shivala-*`), `INTERNAL_AUTH_SCHEME` (`shivala-internal-v1`), `buildInternalSigningText` (sept lignes), motifs et bornes (`INTERNAL_AUTH_MAX_SKEW_MS` 30 s, `INTERNAL_AUTH_NONCE_RETENTION_MS` 90 s, `INTERNAL_AUTH_MIN_SECRET_BYTES` 32). Le fichier fixe les noms et le texte à signer ; il ne calcule rien |
| | `session-admission.ts` | Admission d'un joueur par la passerelle (D-096, D-097) : `verifiedSessionSchema` (ce que la passerelle sait d'une session une fois le jeton vérifié — joueur, pseudo, devise, session Bet360, émission, expiration), `displayNameSchema`, `SESSION_REFUSAL_REASONS` (pour le journal, jamais pour le joueur), `sessionMayReplaceHolder` (un jeton plus ancien que la session en cours ne la remplace pas : seconde moitié de EC-36). Mode d'intégration : `INTEGRATION_MODE_ENV` (`BET360_INTEGRATION_MODE`), `resolveIntegrationMode`, `isDevelopmentEnvironment`. Pour **reconnaître et refuser** la simulation sans l'importer : `SIMULATED_SESSION_TOKEN_PREFIX` (`shsim1`), `looksLikeSimulatedSessionToken`, `isSimulationKeyId`, `DEVELOPMENT_SECRET_MARKER`, `isDevelopmentSecret` |
| `src/internal/simulated/` (entrée `@shivala/protocol/simulated`) | `session-token.ts` | Jeton de session **simulé** (D-096) : `simulatedSessionTokenClaimsSchema`, `buildSimulatedSessionTokenSigningText`, `assembleSimulatedSessionToken`, `parseUnverifiedSimulatedSessionToken` (forme seulement : la signature reste à vérifier par l'appelant), `judgeSimulatedSessionTokenTimes`, `toVerifiedSession`, `SIMULATED_SESSION_TOKEN_TIMES` (5 minutes par défaut) |
| | `platform.ts` | Plateforme Bet360 **simulée** (D-097, D-098) : `SIMULATED_PLATFORM_API` (`POST /sim/session`), `JON_DO_DEMO_ACCOUNT` (`sim-jon-do`, 5 000 000 XOF), `demoAccountSchema`, `SIMULATED_PLATFORM_DEV_KEY` (clé de développement publiée, **pas un secret**), `simulatedIntegrationSettingsSchema` et `SIMULATED_INTEGRATION_DEFAULTS` (réponses provisoires à P-1, P-2, P-3), `listSimulationStartRefusals` (cinq motifs de refus de démarrer) |
| | `examples.ts` | `SIMULATED_SESSION_TOKEN_EXAMPLE` : le **jeton de référence**, que la plateforme doit produire et la passerelle accepter à l'identique ; exemples de la route |
| | `catalog.ts` | `INTERNAL_MESSAGE_CATALOG` : chaque message durable, son schéma, son canal, s'il révèle le résultat |
| | `examples.ts` | Un exemple valide par message (valeurs fictives) |
| `src/internal/multi-operator/` (entrée `@shivala/protocol/multi-operator`, J6-A1, D-118) | tous | Contrats internes multi-opérateurs, **sous les mêmes noms** que les contrats mono-opérateurs ci-dessus : migrer, c'est changer d'import. `bets-api.ts` (routes `/internal/v2`, joueur = `operatorId` + `playerId`, montants en unités mineures avec `currency`), `events.ts` (événements et commandes avec `roomId` ; `ops.room_pause_requested`, `ops.room_resume_requested`), `catalog.ts`, `round-snapshot.ts`, `broadcast.ts` (audiences `ALL`, `OPERATOR`, `PLAYER`), `sessions.ts` (session vérifiée et titulaire avec l'opérateur), `refused-credit.ts`, `game-state.ts` (suspension d'un opérateur, blocage d'un joueur), `rooms.ts` (noms Redis par salle : `roomRedisKeys`, `roomRedisStreams`, `roomPubSubChannels` ; `sessionOwnerKey(player)` ; état de la salle), `launcher.ts` (`POST /operator/v1/launch`, ticket de 60 s), `ops-api.ts` (routes `/ops/v2` appelées par le back-office), `examples.ts` |
| `src/backoffice/` (entrée `@shivala/protocol/backoffice`, J6-A1) | tous | Contrat de l'API du back-office `/bo/v1` : `roles.ts` (rôles et portées, `MIN_PLATFORM_SUPER_ADMINS`), `actions.ts` (`BACKOFFICE_ACTIONS` : droits, validations, réauthentification, audit ; `mayPerform`, `mayApprove` ; ligne du journal d'audit chaîné), `change-requests.ts` (demandes à deux personnes, préavis de 30 jours de la salle), `finance.ts` (rapports par devise, relevé mensuel, taux et `consolidateIndicative`), `screens.ts`, `routes.ts` (`BACKOFFICE_API`), `errors.ts`, `examples.ts` (un exemple par route) |

### Pour Yao (J1-Y1, `src/client/`) — consignes d'origine, tâche faite

Suite : J1-CY1 et J1-CY2 (protocole versions 2 et 3, faites) puis J2-Y1, fiches dans `docs/PLAN.md`. Les multiplicateurs gardent dans les messages client les noms de SPEC §5 avec une valeur en centièmes, sans conversion (D-045).


- Ajouter `export * from './client/index.js';` dans `src/index.ts` (les deux lignes d'export de `shared/` et `internal/` y sont déjà ; ne pas les retirer).
- Réutiliser, sans les redéfinir : `amountXofSchema` (refuse non-entier, zéro, négatif, au-delà de `Number.MAX_SAFE_INTEGER`), `slotSchema` (1 ou 2), `requestIdSchema`, `betIdSchema`, `roundIdSchema`, `seedHashSchema`, `seedSchema`, `balanceXofSchema`, `wallClockMsSchema`, `betStatusSchema`, `roundStateSchema`, les codes de refus (`betRejectionCodeSchema`, `cancelRejectionCodeSchema`, `cashoutRejectionCodeSchema`, `errorCodeSchema`) et `validate` pour `parseClientMessage` / `parseServerMessage`.
- Multiplicateurs : en interne, toujours des centièmes entiers (`multiplierCentsSchema`, `autoCashoutCentsSchema`, `MIN_AUTO_CASHOUT_CENTS`). La forme de `autoCashout`, `multiplier` et `crashPoint` dans les messages client est à fixer dans `PROTOCOL.md` ; si elle diffère, la conversion se fait à la passerelle, en entiers.
- Diffusion : le moteur et le service de mises publient des messages serveur → client déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)`. La passerelle transmet `message` à `audience` sans le transformer.
- Messages hors SPEC §5 à proposer (D-029) : réponse à `bet.cancel` (codes : `CancelRejectionCode`), refus d'un encaissement (`betId`, `requestId`, `CashoutRejectionCode`), manche invalidée, battement, erreur générique (`ErrorCode`), éviction d'une session (`SESSION_REPLACED`, règle R-6), historique des manches.
- `state.sync` se construit à partir de `PublicRoundSnapshot` (clé Redis) et de `PlayerStateResponse` (API interne des mises).
- Aucun message serveur → client antérieur à `round.crashed` ne doit avoir de champ pouvant porter le point d'arrêt ou la graine (voir `src/internal/secrecy.test.ts` pour la méthode de preuve).

### Pour Mariam (J1-M1, `services/wallet-connector/src/contract/`) — consignes d'origine, tâche faite

Suite : J1-CM1 (contrat `1.0.0-draft.2`, faite), fiche dans `docs/PLAN.md`.


- Ajouter `valibot` (même version majeure) à `@shivala/wallet-connector` : `npm install -w @shivala/wallet-connector valibot@^1.5.0`.
- Réutiliser : `txIdSchema`, `deriveTxId`, `parseTxId`, `walletTxTypeSchema`, `amountXofSchema`, `balanceXofSchema`, `playerIdSchema` (volontairement lâche tant que le portefeuille réel n'est pas documenté, Q-3), `roundIdSchema`, `betIdSchema`, `currencySchema`, `validate`, `Result`. Codes déjà définis et à reprendre tels quels : `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `WALLET_UNAVAILABLE`.
- `txId` : `<betId>:debit`, `<betId>:credit`, `<betId>:rollback`. L'annulation a son propre `txId` dans `wallet_tx` ; l'appel `POST /rollback` désigne le débit d'origine par `<betId>:debit` (SPEC §6).
- Pour J2 : `BET_STATUS_TRANSITIONS` (avec le mouvement portefeuille de chaque passage), `EngineEvent` / `BetsEvent`, `gameConfigSchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` pour le jeu de données de développement de `game_config`, et les listes `BET_STATUSES`, `ROUND_STATES`, `WALLET_TX_TYPES` pour les contraintes SQL.

### Pour Mariam (J3-M0) et Yao (J3-Y1) — intégration Bet360 simulée

- Lire d'abord `docs/INTEGRATION-SIMULEE.md`, puis les fiches J3-M0 et J3-Y1 de `docs/PLAN.md`.
- `import { … } from '@shivala/protocol/simulated'` seulement dans la plateforme et le portefeuille simulés (Mariam) et dans **le seul module** de la passerelle qui lit un jeton (Yao). Partout ailleurs : `VerifiedSession`, importée de la racine.
- La signature (HMAC-SHA256 de `signingText`, clé en octets UTF-8, résultat en hexadécimal minuscule) se calcule avec `node:crypto` chez vous, et se compare en temps constant. Votre premier essai : produire, puis accepter, `SIMULATED_SESSION_TOKEN_EXAMPLE`.
- Avant de servir : `listSimulationStartRefusals` (liste vide exigée) pour la plateforme simulée ; `resolveIntegrationMode` pour tout service.

## Contraintes

- Aucune logique métier, aucune entrée/sortie ; doit fonctionner dans le navigateur.
- Tout changement de contrat passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.

- Aucun import `node:*` dans `src/` : le paquet tourne dans le navigateur.
- Contrats internes et messages client : objets stricts (champ inconnu refusé), pas de champ optionnel (`null` explicite).

Tâches : `docs/PLAN.md` (J1-Y1, J1-A1, J1-CY1, J1-CY2, J2-Y1, J2-Y1b, J2-Y2 : faites ; J3-A0, contrats d'ouverture du jalon 3 : faite ; contrat de l'intégration simulée : fait le 2026-12-02). Commandes : `npm test -w @shivala/protocol`.
