# @shivala/protocol — protocole

**Propriétaire : Yao** (messages temps réel) · types transverses et événements internes relus et arbitrés par **Awa** · Spécification : `docs/SPEC.md` §5, §3 (états), §7 (statuts d'une mise).

## Rôle

Source unique des types et des schémas de validation des messages, partagée par les services et par le client de jeu. Les contrats sont écrits ici **avant** tout code qui les utilise (`docs/TEAM.md`, « Les contrats d'abord »).

## Vue d'ensemble (état au 2026-11-28, clôture du jalon 1)

Tout s'importe depuis la racine du paquet : `import { … } from '@shivala/protocol'`. Trois dossiers, trois responsables :

| Dossier | Contenu | Tenu par | Qui l'utilise |
| --- | --- | --- | --- |
| `src/client/` | Messages client ↔ serveur (SPEC §5 et ajouts validés, D-044) : schémas, types, analyse d'une trame, catalogues, exemples. **Protocole version 1** ; la version 2 arrive avec J1-CY1 (`publicConfig`, D-046) | Yao | Passerelle, moteur et service de mises (qui publient des messages déjà formés), client de jeu |
| `src/shared/` | Types de base, énumérations, codes d'erreur, transitions, `txId`, clés de `game_config`, paramètres publiés d'une manche, `validate` | Awa (D-016) | Tous |
| `src/internal/` | Échanges entre services : événements durables (ceux du moteur portent leur époque et leur numéro d'ordre), règle d'ordre d'application, commande d'encaissement, API interne des mises (six routes), état public de la manche, diffusion, noms Redis | Awa (D-016) | Moteur, service de mises, passerelle |

Ce que le paquet garantit, par des tests exécutés par `npm test` (790 tests dans ce paquet au 2026-11-28, après les décisions de clôture) :

- chaque message a un schéma strict, un type déduit du schéma et un exemple valide ; un champ inconnu ou manquant est refusé ;
- aucun message qui peut partir avant l'arrêt d'une manche n'a de champ capable de porter le point d'arrêt ou la graine, ni côté client ni entre services (`secrecy.test.ts` dans `client/` et `internal/`) ;
- tous les exemples JSON de `docs/PROTOCOL.md` valident contre les schémas ;
- la règle d'ordre des événements du moteur (D-058) donne le même résultat quel que soit l'ordre d'arrivée : modèle exécuté sur 500 manches générées, chacune livrée dans quatre ordres aléatoires avec doublons (`internal/event-order.test.ts`) ;
- un changement de paramètre du tirage annoncé moins de 24 heures avant son entrée en vigueur ne valide pas (D-055) ;
- aucune source du paquet n'importe un module Node : il tourne dans le navigateur.

Ce qu'il ne garantit pas encore : rien n'a circulé sur un vrai WebSocket ni sur un vrai Redis (les services arrivent au jalon 2), et le poids de Valibot dans le lot du navigateur n'est pas mesuré (J4-I1).

Noms et unités (D-045) : dans `src/client/`, les champs nommés par SPEC §5 gardent leur nom (`autoCashout`, `multiplier`, `crashPoint`, `closesAt`) ; dans `src/shared/` et `src/internal/`, l'unité est dans le nom (`autoCashoutCents`, `crashPointCents`, `closesAtMs`). Les valeurs sont identiques : entiers de centièmes, millisecondes, francs entiers. Le passage de l'un à l'autre est un renommage, fait par le composant qui construit le message client (D-053, `docs/ARCHITECTURE.md` §8.8).

## Messages client ↔ serveur (J1-Y1, Yao)

Section tenue par Yao. Référence lisible : [`docs/PROTOCOL.md`](../../docs/PROTOCOL.md) (champs, sens, moment d'envoi, un exemple JSON par message). Tout s'importe depuis la racine du paquet.

| Fichier de `src/client/` | Contenu |
| --- | --- |
| `client-messages.ts` | Client → serveur : `bet.place`, `bet.cancel`, `bet.cashout` ; `clientMessageSchema`, `ClientMessage` |
| `server-messages.ts` | Serveur → client : `round.*`, `feed.*`, `bet.*`, `state.sync`, `sync.heartbeat`, `error`, `session.replaced`, `history.rounds` ; `serverMessageSchema`, `ServerMessage` ; `WS_CLOSE_CODES`, `HISTORY_MAX_ROUNDS` |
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
- À venir (J1-CY1) : `publicConfig` dans `round.betting` et `state.sync`, protocole version 2. À venir (J2-Y1) : solde et statuts d'un joueur resté connecté.

## Types transverses et contrats internes (J1-A1, Awa)

Section tenue par Awa (D-016). Tout s'importe depuis la racine du paquet : `import { … } from '@shivala/protocol'`. Détail des règles : `docs/ARCHITECTURE.md` §8.

Bibliothèque de schémas : **Valibot 1.x** (D-018). Chaque type est déduit de son schéma (`v.InferOutput`). Convention de nommage : `fooSchema` pour le schéma, `Foo` pour le type, `FOOS` pour la liste des valeurs d'une énumération.

| Dossier | Fichier | Contenu |
| --- | --- | --- |
| `src/shared/` | `primitives.ts` | `AmountXof`, `BalanceXof`, `MultiplierCents`, `AutoCashoutCents` (≥ 1,01x), `MaxMultiplierCents` (≥ 1,01x), `HouseEdgeBps` (0 à 9 999), `PublicSalt` (D-041), `RoundId`, `BetId`, `RequestId`, `PlayerId`, `Slot`, `WallClockMs`, `DurationMs`, `SeedHash`, `Seed`, `ChainIndex`, et leurs schémas |
| | `enums.ts` | `RoundState`, `BetStatus`, `WalletTxType`, `CashoutKind`, `RoundVoidReason`, `Currency` |
| | `error-codes.ts` | `ErrorCode` et ses sous-ensembles `BetRejectionCode`, `CancelRejectionCode`, `CashoutRejectionCode` |
| | `transitions.ts` | `ROUND_STATE_TRANSITIONS`, `BET_STATUS_TRANSITIONS` (données, sans logique), statuts définitifs, actions du joueur par état ; `SLOT_HOLDING_BET_STATUSES`, `holdsSlot` : seul `CANCELLED` libère l'emplacement (D-054) |
| | `draw-parameter-notice.ts` | Préavis de 24 heures pour la marge et le multiplicateur maximal (D-055) : `DRAW_PARAMETER_NOTICE_MS`, `NOTICE_BOUND_GAME_CONFIG_KEYS`, `satisfiesDrawParameterNotice`, `drawParameterChangeSchema` |
| | `alerts.ts` | Codes stables des alertes d'exploitation (`OPERATIONAL_ALERTS`) |
| | `tx-id.ts` | `deriveTxId(betId, type)`, `parseTxId`, `txIdSchema` — seule façon de construire un `txId` (D-034) |
| | `game-config.ts` | Clés typées de `game_config` : `GAME_CONFIG_VALUE_SCHEMAS`, `gameConfigSchema`, `gameConfigEntrySchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` (valeurs de test, fictives). Ce qui est publié avec une manche : `roundDrawParametersSchema` (`houseEdgeBps`, `maxMultiplierCents` : D-039) et `publicGameConfigSchema`, `PUBLIC_GAME_CONFIG_KEYS`, `toPublicGameConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet` : D-046) |
| | `validation.ts` | `validate(schema, valeur)` → `Result` typé, sans exception |
| `src/internal/` | `engine-events.ts` | Événements moteur → mises (`EngineEvent`) ; chacun porte `engineEpoch` et `seq` (D-058, D-059) |
| | `event-order.ts` | Règle d'ordre d'application des événements du moteur : `classifyEngineEvent`, `engineEventCursorSchema`, table `ENGINE_EVENT_BET_EFFECTS` (événement × état de la mise). Explication : `docs/ARCHITECTURE.md` §8.9 |
| | `bets-events.ts` | Événements mises → moteur (`BetsEvent`) |
| | `engine-commands.ts` | Commande passerelle → moteur (`gateway.cashout_requested`) |
| | `bets-api.ts` | API HTTP interne passerelle → mises (`BETS_INTERNAL_API` : `placeBet`, `cancelBet`, `playerState`, `recentRounds`, `voidedRounds`, `drawParameterSchedule` ; requêtes, réponses, `BetView`, `ArchivedRoundView`, `VoidedRoundView`, `RECENT_ROUNDS_MAX`). `recentRounds` est la source de `history.rounds` (D-047) ; `voidedRounds` celle du journal public des manches invalidées (D-056) ; `drawParameterSchedule` celle des changements annoncés des paramètres du tirage (D-055) |
| | `round-snapshot.ts` | `PublicRoundSnapshot` (état public de la manche, avec ses paramètres de tirage et `publicConfig`), `ChainCursor` |
| | `broadcast.ts` | Enveloppe de diffusion vers les passerelles (`broadcastEnvelopeSchema`) |
| | `channels.ts` | Noms des flux, canaux et clés Redis, dont `engineEpoch` et `engineEventCursor` |
| | `event-id.ts` | `deriveEventId`, `eventIdSchema` |
| | `catalog.ts` | `INTERNAL_MESSAGE_CATALOG` : chaque message durable, son schéma, son canal, s'il révèle le résultat |
| | `examples.ts` | Un exemple valide par message (valeurs fictives) |

### Pour Yao (J1-Y1, `src/client/`) — consignes d'origine, tâche faite

Suite : J1-CY1 (protocole version 2) et J2-Y1, fiches dans `docs/PLAN.md`. Les multiplicateurs gardent dans les messages client les noms de SPEC §5 avec une valeur en centièmes, sans conversion (D-045).


- Ajouter `export * from './client/index.js';` dans `src/index.ts` (les deux lignes d'export de `shared/` et `internal/` y sont déjà ; ne pas les retirer).
- Réutiliser, sans les redéfinir : `amountXofSchema` (refuse non-entier, zéro, négatif, au-delà de `Number.MAX_SAFE_INTEGER`), `slotSchema` (1 ou 2), `requestIdSchema`, `betIdSchema`, `roundIdSchema`, `seedHashSchema`, `seedSchema`, `balanceXofSchema`, `wallClockMsSchema`, `betStatusSchema`, `roundStateSchema`, les codes de refus (`betRejectionCodeSchema`, `cancelRejectionCodeSchema`, `cashoutRejectionCodeSchema`, `errorCodeSchema`) et `validate` pour `parseClientMessage` / `parseServerMessage`.
- Multiplicateurs : en interne, toujours des centièmes entiers (`multiplierCentsSchema`, `autoCashoutCentsSchema`, `MIN_AUTO_CASHOUT_CENTS`). La forme de `autoCashout`, `multiplier` et `crashPoint` dans les messages client est à fixer dans `PROTOCOL.md` ; si elle diffère, la conversion se fait à la passerelle, en entiers.
- Diffusion : le moteur et le service de mises publient des messages serveur → client déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)`. La passerelle transmet `message` à `audience` sans le transformer.
- Messages hors SPEC §5 à proposer (D-029) : réponse à `bet.cancel` (codes : `CancelRejectionCode`), refus d'un encaissement (`betId`, `requestId`, `CashoutRejectionCode`), manche invalidée, battement, erreur générique (`ErrorCode`), éviction d'une session (`SESSION_REPLACED`, règle R-6), historique des manches.
- `state.sync` se construit à partir de `PublicRoundSnapshot` (clé Redis) et de `PlayerStateResponse` (API interne des mises).
- Aucun message serveur → client antérieur à `round.crashed` ne doit avoir de champ pouvant porter le point d'arrêt ou la graine (voir `src/internal/secrecy.test.ts` pour la méthode de preuve).

### Pour Mariam (J1-M1, `services/wallet-connector/src/contract/`) — consignes d'origine, tâche faite

Suite : J1-CM1 (contrat `1.0.0-draft.2`), fiche dans `docs/PLAN.md`.


- Ajouter `valibot` (même version majeure) à `@shivala/wallet-connector` : `npm install -w @shivala/wallet-connector valibot@^1.5.0`.
- Réutiliser : `txIdSchema`, `deriveTxId`, `parseTxId`, `walletTxTypeSchema`, `amountXofSchema`, `balanceXofSchema`, `playerIdSchema` (volontairement lâche tant que le portefeuille réel n'est pas documenté, Q-3), `roundIdSchema`, `betIdSchema`, `currencySchema`, `validate`, `Result`. Codes déjà définis et à reprendre tels quels : `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `WALLET_UNAVAILABLE`.
- `txId` : `<betId>:debit`, `<betId>:credit`, `<betId>:rollback`. L'annulation a son propre `txId` dans `wallet_tx` ; l'appel `POST /rollback` désigne le débit d'origine par `<betId>:debit` (SPEC §6).
- Pour J2 : `BET_STATUS_TRANSITIONS` (avec le mouvement portefeuille de chaque passage), `EngineEvent` / `BetsEvent`, `gameConfigSchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` pour le jeu de données de développement de `game_config`, et les listes `BET_STATUSES`, `ROUND_STATES`, `WALLET_TX_TYPES` pour les contraintes SQL.

## Contraintes

- Aucune logique métier, aucune entrée/sortie ; doit fonctionner dans le navigateur.
- Tout changement de contrat passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.

- Aucun import `node:*` dans `src/` : le paquet tourne dans le navigateur.
- Contrats internes et messages client : objets stricts (champ inconnu refusé), pas de champ optionnel (`null` explicite).

Tâches : `docs/PLAN.md` (J1-Y1, J1-A1 : faites ; J1-CY1, J2-Y1 : à faire). Commandes : `npm test -w @shivala/protocol`.
