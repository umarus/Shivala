# @shivala/protocol — protocole

**Propriétaire : Yao** (messages temps réel) · types transverses et événements internes relus et arbitrés par **Awa** · Spécification : `docs/SPEC.md` §5, §3 (états), §7 (statuts d'une mise).

## Rôle

Source unique des types et des schémas de validation des messages, partagée par les services et par le client de jeu. Les contrats sont écrits ici **avant** tout code qui les utilise (`docs/TEAM.md`, « Les contrats d'abord »).

## À construire

- Types et schémas des messages client ↔ serveur de SPEC §5, avec `requestId`.
- Énumérations partagées : états de manche, statuts de mise, motifs de refus.
- Événements internes entre services (moteur ↔ mises ↔ passerelle).
- Version du protocole et règles de compatibilité ; `docs/PROTOCOL.md` avec exemples.

## Messages client ↔ serveur (J1-Y1, Yao)

Section tenue par Yao. Référence lisible : [`docs/PROTOCOL.md`](../../docs/PROTOCOL.md) (champs, sens, moment d'envoi, un exemple JSON par message). Tout s'importe depuis la racine du paquet.

| Fichier de `src/client/` | Contenu |
| --- | --- |
| `client-messages.ts` | Client → serveur : `bet.place`, `bet.cancel`, `bet.cashout` ; `clientMessageSchema`, `ClientMessage` |
| `server-messages.ts` | Serveur → client : `round.*`, `feed.*`, `bet.*`, `state.sync`, `sync.heartbeat`, `error`, `session.replaced`, `history.rounds` ; `serverMessageSchema`, `ServerMessage` ; `WS_CLOSE_CODES`, `HISTORY_MAX_ROUNDS` |
| `common.ts` | `PROTOCOL_VERSION`, `houseEdgeBpsSchema`, paramètres du tirage publiés (D-039), `playerBetSchema`, `maskedNameSchema` |
| `parse.ts` | `parseClientMessage`, `parseServerMessage` : valeur typée ou `ProtocolParseError`, sans exception |
| `catalog.ts` | `CLIENT_MESSAGE_CATALOG`, `SERVER_MESSAGE_CATALOG` : chaque message, son schéma, son audience, s'il est dans SPEC §5 (`inSpec`), s'il peut porter le résultat d'une manche (`mayCarryOutcome`) |
| `examples.ts` | Un exemple valide par message (valeurs fictives) ; `STATE_SYNC_EXAMPLES` par état de manche |

À savoir :

- **Unités.** Montants : entiers de XOF. Multiplicateurs (`autoCashout`, `multiplier`, `crashPoint`) : **entiers de centièmes**, sous les noms de SPEC §5 ; aucune conversion à la passerelle. Tirage : `houseEdgeBps`, `maxMultiplierCents`, dans les unités de `@shivala/fairness`. Heures : millisecondes depuis l'époque Unix.
- **Objets stricts** dans les deux sens : champ inconnu refusé, pas de champ optionnel (`null`). Tout changement d'un message augmente `PROTOCOL_VERSION`.
- **Secret.** Aucun message antérieur à `round.crashed` n'a de champ pouvant porter le point d'arrêt ou la graine : `secrecy.test.ts` le prouve sur les schémas, avec une liste relue des champs de chacun de ces messages. Ajouter un champ à l'un d'eux fait échouer le test tant que la liste n'est pas mise à jour.
- **Documentation vérifiée.** `protocol-doc.test.ts` extrait tous les blocs JSON de `docs/PROTOCOL.md` et les valide contre les schémas.
- **Navigateur.** `browser-safe.test.ts` vérifie qu'aucune source du paquet (hors tests) n'importe un module Node.
- Ajouts hors SPEC §5 (`inSpec: false`) : proposés, **en attente de validation par Awa** (D-029).

## Types transverses et contrats internes (J1-A1, Awa)

Section tenue par Awa (D-016). Tout s'importe depuis la racine du paquet : `import { … } from '@shivala/protocol'`. Détail des règles : `docs/ARCHITECTURE.md` §8.

Bibliothèque de schémas : **Valibot 1.x** (D-018). Chaque type est déduit de son schéma (`v.InferOutput`). Convention de nommage : `fooSchema` pour le schéma, `Foo` pour le type, `FOOS` pour la liste des valeurs d'une énumération.

| Dossier | Fichier | Contenu |
| --- | --- | --- |
| `src/shared/` | `primitives.ts` | `AmountXof`, `BalanceXof`, `MultiplierCents`, `AutoCashoutCents` (≥ 1,01x), `RoundId`, `BetId`, `RequestId`, `PlayerId`, `Slot`, `WallClockMs`, `DurationMs`, `SeedHash`, `Seed`, `ChainIndex`, et leurs schémas |
| | `enums.ts` | `RoundState`, `BetStatus`, `WalletTxType`, `CashoutKind`, `RoundVoidReason`, `Currency` |
| | `error-codes.ts` | `ErrorCode` et ses sous-ensembles `BetRejectionCode`, `CancelRejectionCode`, `CashoutRejectionCode` |
| | `transitions.ts` | `ROUND_STATE_TRANSITIONS`, `BET_STATUS_TRANSITIONS` (données, sans logique), statuts définitifs, actions du joueur par état |
| | `tx-id.ts` | `deriveTxId(betId, type)`, `parseTxId`, `txIdSchema` — seule façon de construire un `txId` (D-034) |
| | `game-config.ts` | Clés typées de `game_config` : `GAME_CONFIG_VALUE_SCHEMAS`, `gameConfigSchema`, `gameConfigEntrySchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` (valeurs de test, fictives) |
| | `validation.ts` | `validate(schema, valeur)` → `Result` typé, sans exception |
| `src/internal/` | `engine-events.ts` | Événements moteur → mises (`EngineEvent`) |
| | `bets-events.ts` | Événements mises → moteur (`BetsEvent`) |
| | `engine-commands.ts` | Commande passerelle → moteur (`gateway.cashout_requested`) |
| | `bets-api.ts` | API HTTP interne passerelle → mises (`BETS_INTERNAL_API`, requêtes, réponses, `BetView`) |
| | `round-snapshot.ts` | `PublicRoundSnapshot` (état public de la manche), `ChainCursor` |
| | `broadcast.ts` | Enveloppe de diffusion vers les passerelles (`broadcastEnvelopeSchema`) |
| | `channels.ts` | Noms des flux, canaux et clés Redis |
| | `event-id.ts` | `deriveEventId`, `eventIdSchema` |
| | `catalog.ts` | `INTERNAL_MESSAGE_CATALOG` : chaque message durable, son schéma, son canal, s'il révèle le résultat |
| | `examples.ts` | Un exemple valide par message (valeurs fictives) |

### Pour Yao (J1-Y1, `src/client/`)

- Ajouter `export * from './client/index.js';` dans `src/index.ts` (les deux lignes d'export de `shared/` et `internal/` y sont déjà ; ne pas les retirer).
- Réutiliser, sans les redéfinir : `amountXofSchema` (refuse non-entier, zéro, négatif, au-delà de `Number.MAX_SAFE_INTEGER`), `slotSchema` (1 ou 2), `requestIdSchema`, `betIdSchema`, `roundIdSchema`, `seedHashSchema`, `seedSchema`, `balanceXofSchema`, `wallClockMsSchema`, `betStatusSchema`, `roundStateSchema`, les codes de refus (`betRejectionCodeSchema`, `cancelRejectionCodeSchema`, `cashoutRejectionCodeSchema`, `errorCodeSchema`) et `validate` pour `parseClientMessage` / `parseServerMessage`.
- Multiplicateurs : en interne, toujours des centièmes entiers (`multiplierCentsSchema`, `autoCashoutCentsSchema`, `MIN_AUTO_CASHOUT_CENTS`). La forme de `autoCashout`, `multiplier` et `crashPoint` dans les messages client est à fixer dans `PROTOCOL.md` ; si elle diffère, la conversion se fait à la passerelle, en entiers.
- Diffusion : le moteur et le service de mises publient des messages serveur → client déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)`. La passerelle transmet `message` à `audience` sans le transformer.
- Messages hors SPEC §5 à proposer (D-029) : réponse à `bet.cancel` (codes : `CancelRejectionCode`), refus d'un encaissement (`betId`, `requestId`, `CashoutRejectionCode`), manche invalidée, battement, erreur générique (`ErrorCode`), éviction d'une session (`SESSION_REPLACED`, règle R-6), historique des manches.
- `state.sync` se construit à partir de `PublicRoundSnapshot` (clé Redis) et de `PlayerStateResponse` (API interne des mises).
- Aucun message serveur → client antérieur à `round.crashed` ne doit avoir de champ pouvant porter le point d'arrêt ou la graine (voir `src/internal/secrecy.test.ts` pour la méthode de preuve).

### Pour Mariam (J1-M1, `services/wallet-connector/src/contract/`)

- Ajouter `valibot` (même version majeure) à `@shivala/wallet-connector` : `npm install -w @shivala/wallet-connector valibot@^1.5.0`.
- Réutiliser : `txIdSchema`, `deriveTxId`, `parseTxId`, `walletTxTypeSchema`, `amountXofSchema`, `balanceXofSchema`, `playerIdSchema` (volontairement lâche tant que le portefeuille réel n'est pas documenté, Q-3), `roundIdSchema`, `betIdSchema`, `currencySchema`, `validate`, `Result`. Codes déjà définis et à reprendre tels quels : `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `WALLET_UNAVAILABLE`.
- `txId` : `<betId>:debit`, `<betId>:credit`, `<betId>:rollback`. L'annulation a son propre `txId` dans `wallet_tx` ; l'appel `POST /rollback` désigne le débit d'origine par `<betId>:debit` (SPEC §6).
- Pour J2 : `BET_STATUS_TRANSITIONS` (avec le mouvement portefeuille de chaque passage), `EngineEvent` / `BetsEvent`, `gameConfigSchema`, `GameConfigSnapshot`, `TEST_GAME_CONFIG` pour le jeu de données de développement de `game_config`, et les listes `BET_STATUSES`, `ROUND_STATES`, `WALLET_TX_TYPES` pour les contraintes SQL.

## Contraintes

- Aucune logique métier, aucune entrée/sortie ; doit fonctionner dans le navigateur.
- Tout changement de contrat passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.

- Aucun import `node:*` dans `src/` : le paquet tourne dans le navigateur.
- Contrats internes : objets stricts (champ inconnu refusé), pas de champ optionnel (`null` explicite).

Tâches : `docs/PLAN.md` (J1-Y*, J1-A*). Commandes : `npm test -w @shivala/protocol`.
