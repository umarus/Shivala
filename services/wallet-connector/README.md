# @shivala/wallet-connector — connecteur portefeuille

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §6, §1 (idempotence), §9.

## Rôle

Seul point de contact avec le portefeuille interne Bet360 : validation de session, solde, débit, crédit, annulation. Fournit aussi le **portefeuille simulé** utilisé tant que la documentation réelle n'est pas disponible, et pour tous les tests.

## Contrat de l'API portefeuille (J1-M1, J1-CM1 : version `1.0.0-draft.2`)

Dans `src/contract/`, exporté par la racine du paquet (`import { … } from '@shivala/wallet-connector'`). Document remis à l'équipe portefeuille Bet360 : `docs/WALLET-API.md`.

| Fichier | Contenu |
| --- | --- |
| `api.ts` | `WALLET_CALLS` (les cinq appels : méthode, chemin, schémas, codes de refus, délai), `WALLET_CALL_TIMEOUTS_MS`, `buildBalancePath`, `WALLET_CONTRACT_VERSION` |
| `schemas.ts` | Schémas Valibot et types des requêtes (objets stricts) et des réponses (champs inconnus ignorés, D-049) : `debitRequestSchema`, `DebitResponse`…, `walletProtocolErrorSchema`, `listIgnoredResponseFields` |
| `codes.ts` | Codes de refus (`REFUSED`) par appel et codes de requête rejetée (`ERROR`) avec leur statut HTTP |
| `client.ts` | Interface `WalletClient`, `WalletCallResult` (`OK`, `REFUSED`, `ERROR`, `UNKNOWN`), `isKnownOutcome` |
| `response.ts` | `readWalletResponse` : seul passage d'un statut HTTP et d'un corps vers une issue ; compare le `txId` de la réponse à celui de la requête ; dit quand alerter tout de suite |
| `signature.ts` | Signature HMAC-SHA256 : `signWalletRequest`, `verifyWalletSignature`, `buildWalletSigningString`, `generateWalletNonce`, `WALLET_NONCE_RETENTION_MS` |
| `examples.ts` | Un exemple valide par requête et par réponse (valeurs fictives) |

Règles à retenir pour qui utilise `WalletClient` :

- `UNKNOWN` (délai dépassé, coupure, 5xx, réponse illisible) n'est **ni un succès ni un échec** : rejouer le même `txId` jusqu'à une issue connue.
- `ERROR` (400, 401, 409) : requête rejetée, défaut de notre côté, à alerter. **Un rejet ne prouve pas que rien n'a été fait** (D-067) : `REPLAYED_REQUEST` dit qu'une première copie de la requête a été reçue, `TX_ID_CONFLICT` que le `txId` est connu. Pour un débit, l'appelant le traite comme une issue inconnue (`ROLLBACK_DUTY_BY_DEBIT_OUTCOME`). Le code est recoupé avec le statut HTTP (EC-50 c) : un rejet qui se contredit (`REPLAYED_REQUEST` sous un `409`) est rendu `UNKNOWN` / `INVALID_RESPONSE`, cause `STATUS_CODE_MISMATCH`.
- Les `txId` viennent de `deriveTxId` (`@shivala/protocol`) ; les schémas de requête refusent tout autre `txId`.
- `rollback` : `txId` = `<betId>:rollback`, `originalTxId` = `<betId>:debit`, `playerId` (D-048).
- Toute réponse passe par `readWalletResponse` : un champ inconnu est ignoré et son nom rendu dans `ignoredFields` (à journaliser et compter, jamais la valeur) ; une réponse `OK` dont le `txId` ou `originalTxId` diffère de la requête est une issue `UNKNOWN` ; `immediateAlert` vaut `true` pour une réponse `200` illisible à un appel d'argent (D-049).
- `DEBIT_ROLLED_BACK` peut refuser un `debit` : le débit est arrivé après son annulation (D-051). La mise a déjà été refusée au joueur : trace, aucun mouvement (D-050).
- Aucune clé de signature dans le dépôt : les tests en génèrent une à chaque exécution.

## Client HTTP signé (J2-M2)

`src/client/` : `HttpWalletClient` implémente `WalletClient` au-dessus de `node:http` / `node:https`.

```ts
const client = new HttpWalletClient({
  baseUrl,            // https://… ; http:// seulement avec allowInsecureHttp (portefeuille simulé)
  keyId, secret,      // clé de signature : vient de la configuration, jamais du dépôt
  observer,           // journal, mesures et alertes du service appelant
});
const result = await client.debit({ txId: deriveTxId(betId, 'DEBIT'), playerId, roundId, betId, amount });
```

Ce qu'il garantit :

- **Requête validée avant tout envoi** contre le schéma strict du contrat. Une requête non conforme (`txId` non dérivé de la mise, montant non entier…) fait rejeter l'appel avec `WalletRequestError` : rien ne part. C'est un défaut de programmation, pas une réponse du portefeuille.
- **Signature** HMAC-SHA256 de chaque tentative, avec un horodatage et un nonce neufs (`WALLET-API.md` §7). Le chemin de `baseUrl`, s'il y en a un, fait partie de la cible signée.
- **Délai sur chaque appel** (`WALLET_CALL_TIMEOUTS_MS`, réglable par appel), qui couvre tout l'échange jusqu'au dernier octet du corps.
- **Toute réponse passe par `readWalletResponse`**, et par rien d'autre : champs inconnus ignorés, écho du `txId` et de l'`originalTxId` comparé à la requête (EC-31), réponse illisible jamais prise pour un succès.
- **`UNKNOWN` n'est ni un succès ni un échec** : délai dépassé (`TIMEOUT`), coupure ou refus de connexion (`NETWORK_ERROR`), statut autre que 200, 400, 401, 409 (`HTTP_ERROR`), réponse illisible ou trop longue (`INVALID_RESPONSE`). Le client ne rejoue jamais lui-même : la politique de rejeu appartient à l'appelant.
- **Quand l'appel rend la main, la tentative est terminée de notre côté** : après un délai dépassé ou une panne, la connexion est détruite avant que la promesse ne se résolve (D-057, W-2). Cela ne rappelle pas une requête déjà partie : le portefeuille peut encore la recevoir.

**Compte rendu de chaque appel** (`WalletClientObserver.onCall`) : appel, `txId`, issue, code, raison de l'issue inconnue, cause d'une réponse illisible, statut HTTP, durée (horloge monotone), **noms** des champs ignorés, et `immediateAlert` (réponse `200` illisible sur un appel d'argent : à alerter tout de suite, D-049). Jamais de jeton, de corps, de solde ni de signature. `createWalletCallRecorder()` fournit des compteurs en mémoire (issues par appel, durées, champs ignorés, alertes immédiates). Brancher le journal et l'alerte `WALLET_MOVEMENT_REFUSED` sur ce port est le travail de J2-M3 et J2-M4.

## Bet360 simulé : plateforme, portefeuille, compte « Jon Do » (J3-M0, D-096 à D-098)

**Simulation de développement. Argent fictif. Rien de ceci n'engage Bet360** (`docs/INTEGRATION-SIMULEE.md`).

```sh
NODE_ENV=development BET360_INTEGRATION_MODE=simulated npm run simulator -w @shivala/wallet-connector
```

La commande compile puis lance `dist/simulated/cli.js` : **un** processus, **un** serveur sur `127.0.0.1` (port `8082`), qui sert à la fois le portefeuille simulé (les cinq appels signés de `WALLET-API.md`) et la plateforme simulée (`POST /sim/session`, non signée). Elle affiche les deux adresses, la clé acceptée et la commande `curl` d'un jeton ; **elle n'écrit jamais un jeton**. SIGTERM ou SIGINT l'arrête. Vérifiée par l'essai `services/bets/src/process.exclusive.integration.test.ts`, qui lance cette commande.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `NODE_ENV` | — | Doit valoir `development` ou `test` |
| `BET360_INTEGRATION_MODE` | — | Doit valoir `simulated` |
| `WALLET_CONNECTOR_PORT` | `8082` | Port d'écoute (`0` : port libre) |
| `WALLET_KEY_ID`, `WALLET_HMAC_KEY` | clé de développement publiée `game-crash-dev` (`SIMULATOR_DEV_WALLET_KEY`) | Clé de signature acceptée par le portefeuille simulé ; 32 octets au moins |
| `SIM_SESSION_KEY_ID`, `SIM_SESSION_KEY_SECRET` | clé de développement publiée `dev-sim-bet360-1` | Clé qui signe les jetons simulés ; les deux ou aucune ; seule une clé de développement est acceptée |

```sh
# Un jeton pour Jon Do :
curl -s -X POST http://127.0.0.1:8082/sim/session -H 'content-type: application/json' -d '{"playerId":"sim-jon-do","sessionId":null}'
# Son solde (appel signé au portefeuille simulé, clé de développement publiée) :
npm run balance -w @shivala/wallet-connector
```

`npm run balance -w @shivala/wallet-connector [-- <playerId>]` lit `WALLET_BASE_URL` (défaut `http://127.0.0.1:8082`), `WALLET_KEY_ID` et `WALLET_HMAC_KEY` (défaut : la clé de développement publiée), appelle `GET /balance` avec le vrai client signé et écrit une ligne JSON : `{"playerId":"sim-jon-do","balance":5000000}` (XOF entiers). Outil de développement : il refuse de tourner hors `NODE_ENV=development|test` avec `BET360_INTEGRATION_MODE=simulated`.

**Verrous (D-097).** Le portefeuille simulé **et** la plateforme refusent d'être créés dès que `listSimulationStartRefusals` rend un motif : `NODE_ENV` autre que `development` ou `test` (absent compris), mode absent ou `real`, clé qui ne s'appelle pas `dev-sim-…`, secret qui ne commence pas par `dev-only-not-a-secret`, compte qui ne s'appelle pas `sim-…`. La commande sort alors avec le code 1 et nomme les motifs. Écoute sur `127.0.0.1` seulement.

**Compte Jon Do** (`sim-jon-do`, 5 000 000 XOF) : créé au démarrage, en mémoire. **Redémarrer le simulateur remet le solde à 5 000 000 et efface la mémoire des mouvements** : à faire entre deux manches, sur une base de développement réinitialisée (`INTEGRATION-SIMULEE.md` §B.3). `resetDemoAccount()` (fonction, jamais une route) ramène le solde sans effacer cette mémoire.

## Plateforme multi-opérateurs : un portefeuille par opérateur (J6-M2)

Référence : `docs/BACKOFFICE.md` §3.6, §8.3, §10.4 ; D-101, D-111, D-114.

- **Contrat `1.1.0-draft.1`** (`src/contract/schemas-v1-1.ts`, `WALLET_CALLS_V1_1`, `readWalletResponseV11`) : mêmes appels, chemins, délais et codes que 1.0 ; **montants en unités mineures** de la devise (le franc pour XOF, le centime pour EUR et USD : 12,34 € s'écrit `1234`) ; **`currency` obligatoire** dans `debit`, `credit`, `rollback` ; `session/validate` et `balance` répondent la devise du compte (XOF, EUR ou USD) ; une réponse `OK` d'un mouvement **répète `currency`**, comme `txId` : une réponse dans une autre devise est illisible (`ECHO_MISMATCH`, alerte immédiate), jamais un succès. À écrire dans `docs/WALLET-API.md` par J6-M5.
- **`createOperatorWallets`** (`src/client/operator-wallets.ts`) : un client signé **par opérateur** (URL, clé, délais, connexions, journal), choisi par `operatorId`. **Aucun appel sans opérateur** : un opérateur inconnu ou inactif est refusé avant tout envoi (`WalletOperatorUnknownError`) ; un mouvement dans une autre devise que celle de l'opérateur aussi (`WalletCurrencyError`) ; une session dont le portefeuille répond une autre devise est refusée (`CURRENCY_MISMATCH`, le refus du lanceur). Les clients ne partagent rien : un portefeuille qui ne répond pas ne retarde que les appels de son opérateur. Mesures par opérateur : `createOperatorWalletCallRecorder`.
- **Refus de démarrer hors développement** (`listOperatorWalletsRefusals`) : un opérateur actif sans clé, un identifiant de clé ou un secret partagé entre deux opérateurs, un secret de développement. Configuration par l'environnement (`readOperatorWalletConfigs`) : `WALLET_OPERATORS=demo-xof,demo-eur`, puis pour chacun `WALLET_<OP>_CURRENCY`, `WALLET_<OP>_BASE_URL`, `WALLET_<OP>_KEY_ID`, `WALLET_<OP>_HMAC_KEY` (`<OP>` : `DEMO_XOF`…). En développement seulement, les deux opérateurs de démonstration prennent leurs clés publiées (`SIMULATOR_DEV_OPERATOR_WALLET_KEYS`, une par opérateur).
- Le client mono-opérateur `HttpWalletClient` (contrat 1.0) reste inchangé pour le code d'avant J6 ; les deux clients partagent le même transport signé (`WalletHttpTransport`).

### Opérateurs simulés (`@shivala/wallet-connector/simulated`)

`createSimulatedOperators` (`src/simulated/simulated-operators.ts`) : les deux opérateurs de démonstration, **chacun sur son propre serveur local** — **`demo-xof`** avec Jon Do (5 000 000 F) et **`demo-eur`** avec Jane Doe (`sim-jane-doe`, 5 000,00 € = `500000` centimes). Pour chacun : son portefeuille (contrat 1.1, soldes en unités mineures, sa clé, ses pannes à injecter ; un mouvement sans `currency` ou dans une autre devise est refusé `INVALID_REQUEST` sans mouvement) ; `POST /sim/session` (le site de l'opérateur remet un jeton opaque à un joueur de démonstration) ; `POST /sim/launch` (**le lanceur simulé**, D-111 : le serveur de l'opérateur obtient un jeton puis appelle le `POST /operator/v1/launch` de la plateforme, signé avec **sa** clé de lanceur, en-têtes `x-operator-*`, texte `buildOperatorSigningText`). Garde-fous de D-097 inchangés : rien ne se construit hors `NODE_ENV=development|test` **et** `BET360_INTEGRATION_MODE=simulated`, clés de développement et joueurs `sim-…` seulement, écoute sur 127.0.0.1. Commande : `npm run simulator:operators -w @shivala/wallet-connector` (ports 8090 et 8091, `OPERATOR_LAUNCHER_URL` pour le lanceur) ; elle affiche les variables `WALLET_<OP>_*` du client.

Essais : `src/operator-wallets.test.ts`.

## Portefeuille simulé (J2-M2)

Entrée séparée du paquet depuis J2-M4 (demande de la relecture de la vague 1) : `import { createSimulatedWallet } from '@shivala/wallet-connector/simulated'`. L'entrée principale le réexporte encore, le temps que les tests de `tests/` et de `services/bets` changent d'import ; elle cessera de le faire ensuite, pour qu'un service ne puisse pas l'embarquer par mégarde.

`src/simulated/` : `createSimulatedWallet({ keys, nowMs })` — serveur Fastify qui implémente le contrat `1.0.0-draft.2`. **Pour les tests et le développement uniquement : il refuse d'être créé hors `NODE_ENV=development|test` avec `BET360_INTEGRATION_MODE=simulated` (D-097).** Ses commandes de test sont des appels de fonction, jamais des routes HTTP.

Ce qu'il fait comme un portefeuille :

- vérifie la signature dans l'ordre de `WALLET-API.md` §7.3 (en-têtes et signature, horodatage à ± 30 s, nonce, puis corps) ; **mémoire des nonces de 90 s** (`REPLAYED_REQUEST`, EC-37) ;
- valide les requêtes en objets stricts (`400 INVALID_REQUEST`) ;
- tient des soldes entiers en mémoire ; refuse un débit pour solde insuffisant, joueur bloqué ou inconnu ; accepte toujours le crédit d'une mise débitée ; rend la mise exacte à l'annulation ;
- **idempotence par `txId`** : la première réponse définitive (succès ou refus) est rendue telle quelle à tout rejeu, sans mouvement ; même `txId` avec un autre contenu : `409 TX_ID_CONFLICT` ;
- valide des jetons de session de test (`ledger.setSession`), avec expiration ;
- **D-051** : annulation d'un débit jamais appliqué → `OK` sans mouvement, mémorisée ; le débit qui arrive ensuite est refusé `DEBIT_ROLLED_BACK`. Deux réglages (`ledger.settings`) : `unknownDebitRollback: 'DEBIT_NOT_FOUND'` (annulation refusée, rien n'est mémorisé) et `lateDebit: 'APPLIED'` (le débit annulé est appliqué quand même ; `movements()` le marque `appliedAfterRollback`, pour les tests de rapprochement).

Pannes pilotées par les tests (`injectFault({ call?, txId?, times?, fault })`) :

| `fault.kind` | Effet |
| --- | --- |
| `DELAY` | Latence avant traitement |
| `NO_RESPONSE` | Aucune réponse : requête perdue (`NOT_APPLIED`) ou **réponse perdue après effet** (`APPLIED`) ; connexion laissée ouverte (délai dépassé) ou coupée |
| `HTTP_ERROR` | Statut d'erreur (5xx, 429, ou un 4xx fabriqué avec son corps), avant ou après effet |
| `HOLD` | **Requête retenue avant que le portefeuille la voie**, puis délivrée par `releaseHeld(index)` — après l'annulation, par exemple (D-057, EC-21) |
| `DUPLICATE_DELIVERY` | La requête arrive deux fois ; la première copie est traitée, l'appelant reçoit la réponse à la seconde (`401 REPLAYED_REQUEST`, EC-50) |
| `CROSS_RESPONSES` | Deux requêtes traitées normalement reçoivent chacune la réponse de l'autre (`times: 2`) |
| `EXTRA_FIELDS`, `MISSING_FIELD`, `WRONG_TX_ID`, `RAW_BODY` | Réponse altérée au retour : champ en plus, champ manquant, `txId` faux, corps qui n'est pas du JSON |

Et aussi : `setUnavailable(true)` (indisponibilité totale), `replayReceived(index)` (**rejoue octet pour octet une requête déjà reçue**, même nonce), `receivedRequests()`, `heldRequests()`, `ledger.movements()` (mouvements réellement appliqués), `rememberedNonces()`, `openConnections()`.

### Ce que les tests ont montré, à savoir pour J2-M3 et J2-M4

- **Un refus croisé n'est pas détecté (EC-50 a, ouvert).** Un refus ne nomme aucun mouvement : la réponse `REFUSED` d'un autre débit est lue comme le refus de celui-ci, alors qu'il a été appliqué. Le test `OPEN GAP EC-50 (a)` le montre ; il est à retourner le jour où les refus reprendront le `txId` (question P-13). **Depuis J2-M5, le service de mises borne la conséquence** : une annulation de sûreté suit tout débit refusé (D-076 ; `services/bets`, réglage `safetyRollbackAfterRefusedDebit`), si bien que le joueur dont le débit a été appliqué retrouve sa mise. Le client, lui, ne voit toujours pas le croisement.
- **`ERROR` / `REPLAYED_REQUEST` ne veut pas dire « rien n'a été fait » (EC-50 b).** Avec `DUPLICATE_DELIVERY`, le débit est appliqué et l'appelant lit `ERROR`. Seul le rejeu du même `txId` dit la vérité.
- **La fenêtre d'horodatage borne le débit tardif.** Un débit retenu puis délivré plus de 30 s après sa signature est rejeté `REQUEST_EXPIRED`, dans tous les modes : si le portefeuille réel vérifie l'horodatage à la réception, un débit annulé ne peut plus être appliqué au-delà de cette fenêtre.

## Tests

`npm test -w @shivala/wallet-connector` : aucun test ne demande de base ni de réseau extérieur. Les tests de bout en bout (`src/connector.*.test.ts`) font parler le vrai client au portefeuille simulé sur un port éphémère de `127.0.0.1`, avec une horloge murale simulée commune ; `src/test-support.ts` fournit le montage. La clé de signature est tirée au hasard à chaque exécution.

## Contraintes

- Le jeu ne détient aucun solde.
- Un même `txId` reçu deux fois renvoie la première réponse.

Tâches : `docs/PLAN.md` (J1-M*, J2-M*). Commandes : `npm test -w @shivala/wallet-connector`.
