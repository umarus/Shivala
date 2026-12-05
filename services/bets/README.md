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
| J3-M1 | Processus (assemblage, journal, alertes, mesures : il appelle `config.start()` avant de servir), authentification interne (D-093), publication de `feed.bet` et de `feed.cashout` (pseudo masqué **provisoire**, R-8), accès du service client à l'état des gains à verser, alertes `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` | Fait (2026-12-02) ; restes listés en fin de section « Ce que J3-M1 livre » |

## Lancer le service (J3-M1)

Trois commandes, depuis la racine du dépôt. Elles sont exécutées telles quelles par l'essai `src/process.exclusive.integration.test.ts`.

```sh
# Réglages communs du développement (infrastructure locale : `npm run dev:infra` ou `scripts/dev-infra-local.sh up`)
export NODE_ENV=development BET360_INTEGRATION_MODE=simulated
export DATABASE_URL='postgres://shivala:dev-only-not-a-secret@127.0.0.1:5432/shivala_dev' REDIS_URL='redis://127.0.0.1:6379'

npm run migrate -w @shivala/db                      # une fois : le schéma
npm run seed:demo -w @shivala/db                    # une fois : la configuration de DÉMONSTRATION du jeu (db/README.md)
npm run simulator -w @shivala/wallet-connector      # terminal 1 : Bet360 simulé (portefeuille, plateforme, Jon Do), 127.0.0.1:8082
npm run start -w @shivala/bets                      # terminal 2 : service de mises, 127.0.0.1:8081
```

`npm run start` compile les paquets dont il dépend puis lance `node dist/main.js` ; `npm run start:built -w @shivala/bets` relance sans recompiler. Le processus écrit une ligne JSON par événement sur sa sortie ; il est prêt à la ligne `"event":"process_started"` (ou quand `GET /healthz` répond `{"status":"ok"}`). **SIGTERM** ou **SIGINT** : il cesse d'accepter, termine les requêtes en cours, arrête le lecteur du flux, attend ce qu'il a en vol, ferme ses connexions, sort avec le code 0 (`"event":"process_stopped"`). Un arrêt, propre ou non, ne perd rien : tout ce que le service doit est en base et repris par `recover()` au démarrage suivant.

Codes de sortie : `0` arrêt propre ; `2` **refus de démarrer** (le message nomme la variable ou la condition, jamais une valeur) ; `1` autre échec.

### Variables d'environnement

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `NODE_ENV` | — (absent = environnement réel) | `development` ou `test` : développement. Toute autre valeur : règles strictes |
| `BET360_INTEGRATION_MODE` | `real` | `simulated` : portefeuille simulé ; **refusé hors développement** (D-097) |
| `DATABASE_URL` | — obligatoire | PostgreSQL. Hors développement : un compte membre de `shivala_bets` seulement (D-075), sinon refus |
| `REDIS_URL` | — obligatoire | Redis (flux, diffusion, file des crédits) |
| `BETS_HOST`, `BETS_PORT` | `127.0.0.1`, `8081` | Adresse d'écoute de l'API interne. `BETS_PORT=0` : port libre (essais) |
| `WALLET_BASE_URL` | mode simulé : `http://127.0.0.1:8082` ; mode réel : obligatoire, `https://` | Adresse du portefeuille |
| `WALLET_KEY_ID`, `WALLET_HMAC_KEY` | mode simulé : la clé de développement **publiée** du simulateur (`game-crash-dev`) ; mode réel : obligatoires | Clé de signature des appels au portefeuille (texte, 32 octets au moins). Une valeur `dev-only-not-a-secret…` est refusée hors développement |
| `BETS_INTERNAL_AUTH_KEYS` | développement : absent = **appels non authentifiés** (avertissement au journal) ; ailleurs : obligatoire | Clés de la passerelle : `identifiant=secret`, plusieurs séparées par une virgule (D-093). Secret : texte, 32 octets au moins, sans virgule |
| `BETS_OPS_AUTH_KEYS` | absent | Clés de l'exploitation et du service client (routes `/ops/v1/…`), même format, **autres secrets** |
| `BETS_MIGRATIONS` | développement : `apply` ; ailleurs : `verify` | `apply` : applique les migrations en attente (refusé hors développement) ; `verify` : refuse de démarrer si une migration est en attente, modifiée ou absente |
| `BETS_CREDIT_QUEUE` | `bullmq` | `bullmq` : file BullMQ des crédits (D-007) ; `local` : relance en processus |
| `BETS_INSTANCE_ID` | `bets-<pid>` | Nom de la réplique dans le groupe de lecture du flux du moteur : distinct par réplique |
| `BETS_FEED_DISPLAY_NAMES` | mode simulé : `{"sim-jon-do":"Jon Do"}` ; sinon `{}` | **Provisoire (R-8)** : pseudo par joueur, objet JSON. Un joueur sans pseudo n'apparaît pas dans le fil public |
| `BETS_FEED_NAME_VISIBLE_CHARS` | `3` | **Provisoire (R-8)** : nombre de caractères du pseudo montrés avant `***` |
| `LOG_LEVEL` | `info` | `info`, `warn`, `error`, `silent` |

Les paramètres du **jeu** (durées, limites, marge) ne sont pas des variables : ils vivent dans `game_config` (D-030).

### Jouer en tant que Jon Do, à la main

```sh
# Un jeton de session pour Jon Do (5 minutes ; un jeton neuf avant chaque connexion) :
curl -s -X POST http://127.0.0.1:8082/sim/session -H 'content-type: application/json' -d '{"playerId":"sim-jon-do","sessionId":null}'
# Son solde, lu au portefeuille simulé (appel signé par la clé de développement publiée) :
npm run balance -w @shivala/wallet-connector          # ou : … -- sim-jon-do
# L'état de ses mises, vu du service de mises (D-073 : `balance` y est le dernier solde connu, `null` avant tout mouvement) :
curl -s -X POST http://127.0.0.1:8081/internal/v1/players/state -d '{"playerId":"sim-jon-do"}'
# Les mesures :
curl -s http://127.0.0.1:8081/ops/v1/measures
```

Les deux derniers appels sont écrits sans signature : ils passent tant que `BETS_INTERNAL_AUTH_KEYS` est absent (développement). Miser et encaisser demandent une manche ouverte par le **moteur** (processus : J3-K2) et passent par la **passerelle** (J3-Y1) ; l'essai d'intégration joue ces deux rôles.

### Appel signé (D-093, `@shivala/protocol` `internal-auth.ts`)

Quatre en-têtes ; la signature est le HMAC-SHA256, en hexadécimal minuscule précédé de `v1=`, du texte de **sept lignes** jointes par `\n` (sans retour final) : `shivala-internal-v1`, identifiant de clé, horodatage (ms), valeur à usage unique, méthode, cible (chemin et requête tels qu'envoyés), SHA-256 hexadécimal des octets exacts du corps (de la chaîne vide s'il n'y en a pas).

```sh
# Service lancé avec : BETS_INTERNAL_AUTH_KEYS='gateway-dev=dev-only-not-a-secret:gateway-to-bets:v1'
KEY_ID='gateway-dev'; SECRET='dev-only-not-a-secret:gateway-to-bets:v1'     # valeur de développement, PAS un secret
TARGET='/internal/v1/players/state'; BODY='{"playerId":"sim-jon-do"}'
TS=$(($(date +%s) * 1000)); NONCE=$(openssl rand -hex 16)
BODY_SHA=$(printf '%s' "$BODY" | openssl dgst -sha256 -r | cut -d' ' -f1)
SIG=$(printf 'shivala-internal-v1\n%s\n%s\n%s\nPOST\n%s\n%s' "$KEY_ID" "$TS" "$NONCE" "$TARGET" "$BODY_SHA" | openssl dgst -sha256 -hmac "$SECRET" -r | cut -d' ' -f1)
curl -s -X POST "http://127.0.0.1:8081$TARGET" -d "$BODY" \
  -H "x-shivala-key-id: $KEY_ID" -H "x-shivala-timestamp: $TS" -H "x-shivala-nonce: $NONCE" -H "x-shivala-signature: v1=$SIG"
```

En TypeScript, `signInternalCall({ keyId, secret, method, target, body })` de `src/internal-auth.ts` rend les quatre en-têtes (essais et outils de ce paquet ; la passerelle a sa propre mise en œuvre, J3-Y1). Exemple chiffré vérifié par `src/internal-auth.test.ts`, qui écrit les sept lignes à la main.

Ce que le service vérifie, **dans cet ordre, sur les octets reçus et avant de lire le corps comme du JSON** : les quatre en-têtes présents une fois et bien formés, clé connue ; signature (comparaison en temps constant) ; horodatage à ± 30 s de son horloge ; couple (clé, valeur à usage unique) pas déjà accepté depuis 90 s ; route permise à cette clé. Tout échec : **`401 {"error":"UNAUTHENTICATED"}`**, sans détail ; la cause est au journal (`internal_call_refused`, avec son code : `HEADER_MISSING_OR_MALFORMED`, `KEY_UNKNOWN`, `SIGNATURE_INVALID`, `TIMESTAMP_OUT_OF_WINDOW`, `NONCE_REPLAYED`, `ROUTE_NOT_ALLOWED`) ; rien n'est appliqué. `GET /healthz` est la seule route sans clé.

Deux points pour qui appelle : signer **les octets envoyés** (pas une nouvelle sérialisation du même objet), et tirer une valeur à usage unique neuve à **chaque envoi**, rejeu d'un même `requestId` compris — un rejeu avec les mêmes en-têtes est refusé `401`.

## Ce que J3-M1 livre

| Fichier (`src/`) | Rôle |
| --- | --- |
| `main.ts` | Point d'entrée : lance `startBetsProcess(process.env)`, arrêt sur SIGTERM et SIGINT, codes de sortie |
| `process.ts` | L'assemblage et son ordre : environnement jugé → migrations → `config.start()` → groupe de lecture → `recover()` → boucles → API. Journal en lignes JSON |
| `process-config.ts` | Lecture et jugement de l'environnement, sans rien ouvrir : chaque refus a un code stable (`PROCESS_CONFIG_REFUSALS`) et un essai |
| `internal-auth.ts` | `InternalCallVerifier` (côté appelé de D-093) et `signInternalCall` |
| `http.ts` | Les six routes du contrat, authentifiées ; `GET /healthz` ; les routes d'exploitation `BETS_OPS_API` |
| `metrics.ts` | Mesures : `readBetsMeasures`, ratios en points de base entiers, compteur d'alertes |
| `feed.ts` | Pseudo masqué du fil public, **provisoire** (R-8) |

### Ordre d'un démarrage, et pourquoi

1. **L'environnement est jugé** avant toute connexion (verrous de D-097 compris : mode simulé hors développement, secret de développement hors développement, absence de secret interne hors développement).
2. **Migrations** appliquées (développement) ou **vérifiées** : le service lit le registre (`migrations`, droit de lecture donné à `shivala_bets` par la migration `0011`) et refuse de servir sur un schéma qui n'est pas celui de son code.
3. **`config.start()`** : conditions de D-072 et D-075, puis la configuration du jeu est remise au moteur — qui ne démarre pas sans elle (D-030, D-085).
4. **Le groupe de lecture du flux du moteur est créé avant `recover()`** (D-078, D-085) : `recover()` réécrit des `bets.bet_placed`, et la réponse du moteur ne doit pas arriver sur un flux où personne n'est inscrit.
5. **`recover()`**, puis la boucle de fond et le lecteur.
6. **L'API écoute en dernier.**

Plusieurs processus tournent sur la même base et le même Redis (répliques) : rien d'un jeu n'est en mémoire. Deux répliques qui reçoivent la même demande rejouée enregistrent une seule mise (essai, `http.integration.test.ts`).

### Routes d'exploitation (`BETS_OPS_API`) — jamais des routes de la passerelle

| Route | Contenu |
| --- | --- |
| `GET /healthz` | `{"status":"ok"}` : le processus sert. Sans clé |
| `GET /ops/v1/measures` | Les mesures (ci-dessous) |
| `GET /ops/v1/refused-credits` | D-066 : l'état des gains dont le crédit a été refusé, validé par `refusedCreditsReportSchema` |
| `POST /ops/v1/refused-credits/payouts` | D-066 : inscrit le versement fait par le service client (`{ txId, paidBy, paymentReference }`). Une fois : un second envoi, ou un gain qui n'est pas dû, répond `409 {"error":"NOT_OWED"}`. Aucun second crédit n'est émis |

Elles demandent une clé de `BETS_OPS_AUTH_KEYS` ; une clé de la passerelle y reçoit `401`, et l'inverse.

### Mesures (`GET /ops/v1/measures`)

Deux sources, séparées dans la réponse. `money` est lu **en base**, en une requête : même réponse depuis toute réplique, après tout redémarrage. `process` est compté **en mémoire de la réplique** depuis son démarrage : à sommer entre répliques par qui collecte (J5).

| Mesure | Champ |
| --- | --- |
| Exposition de la manche en cours, et sa part du plafond | `money.currentRound.exposure`, `maxExposure`, `money.exposureUseBps` |
| Mises et montant misés de la manche en cours | `money.currentRound.bets`, `stakes` |
| Mises annulées de la manche, et le plus grand nombre pour un même joueur | `money.currentRound.cancelledBets`, `maxCancelledBetsOfOnePlayer` |
| RTP glissant (gains / mises des mises soldées des 100 dernières manches arrêtées) | `money.rtpBps`, `money.window` |
| Manches invalidées : nombre total, proportion glissante | `money.voidedRoundsTotal`, `money.voidedProportionBps` |
| Crédits en attente : nombre, montant, âge du plus ancien | `money.pendingCredits` |
| Gains à verser par le service client, et en retard (D-066) | `money.refusedCredits` |
| Débits sur la liste à surveiller (W-5, D-057) | `money.unresolvedDebits` |
| Position dans le flux du moteur | `money.engineCursor` |
| Appels au portefeuille : nombre par issue, durée totale et maximale par appel | `process.wallet` |
| Alertes levées, par code | `process.alerts` |

Les ratios sont des **points de base entiers** (1 pb = 0,01 %), arrondis vers le bas : `20000` = 200 %. Une mesure n'est jamais une consigne : rien ici n'arrête une manche ni ne refuse une mise.

### Alertes

Une alerte est une ligne du journal de niveau `error`, événement `alert`, champ `alert` = son code (`OPERATIONAL_ALERTS`), et un compteur des mesures. L'acheminer vers une personne est un travail de déploiement (J5). `BETS_LOCAL_ALERTS` est vide : tous les codes viennent du contrat (D-090).

- **`ROUND_LEFT_OPEN`** (D-080, EC-52) : à l'application de `engine.round_opened`, toute autre manche qui n'est ni `SETTLED` ni invalidée est signalée (manche, état, indice de chaîne, manche qui vient de s'ouvrir), une fois par manche et par processus. La nouvelle manche n'est pas arrêtée.
- **`STREAM_ENTRY_REJECTED`** (D-078, D-080) : une entrée du flux `engine-events` sans champ `payload`, non JSON ou refusée par le schéma n'est pas un message : journalisée (noms de champs seulement), signalée une fois, **acquittée** et écartée — elle ne reste plus en attente. Si elle tenait une position, l'alerte `ENGINE_EVENT_GAP` signale l'événement manquant.

### Fil public (`feed.bet`, `feed.cashout`) — **R-8 non tranchée, choix provisoires**

- **Format :** les trois premiers caractères du pseudo, puis `***` — « Jon Do » donne **« Jon\*\*\* »**. Réglable (`BETS_FEED_NAME_VISIBLE_CHARS`).
- **Source :** une table pseudo par joueur donnée au processus (`BETS_FEED_DISPLAY_NAMES`). En mode simulé elle contient le compte de démonstration du contrat simulé. **L'API interne ne porte aucun pseudo** : pour un vrai joueur il faudra que la passerelle le transmette (champ à ajouter à `placeBetRequestSchema`, demande à Awa) ou qu'une autre source soit décidée.
- Un joueur sans pseudo n'apparaît pas dans le fil : un `playerId` n'est jamais publié. `feed.bet` part quand la mise devient `ACTIVE`.

### Reste de J3-M1, non fait dans cette session

- (D-084 point 7) `ENGINE_EVENT_ANOMALY` quand une mise `CASHED` porte un multiplicateur supérieur au point d'arrêt révélé.
- (D-084 point 10) refus, hors développement, de `clockAdvanceMs` non nul et de `beforeEngineEventStep` : le processus ne les passe ni ne les expose, mais les classes ne les refusent pas encore.
- (D-085 point 3) refus à l'insertion de `maxBet > maxPayoutPerBet` et de `minBet > maxBet` à un instant futur ; (D-085 point 6) réglages d'argent de `BetsSettings` obligatoires.
- (D-084 point 11) retrait de la réexportation du portefeuille simulé par l'entrée principale de `@shivala/wallet-connector`.
- (EC-57) bornage des attentes sur une manche inconnue ; (D-094 point 5) qui alerte quand il n'y a plus de moteur actif.
- Durée de garde et emplacement du dernier solde connu (D-073) : toujours en mémoire par réplique.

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

## Rapprochement quotidien (J3-M2)

Commande, **un opérateur à la fois**, dans sa devise :

```bash
npm run reconcile -w @shivala/bets -- --operator demo-xof --day 2026-12-05 --simulator http://127.0.0.1:8090
npm run reconcile -w @shivala/bets -- --operator demo-eur --watch-list --statement releve.json [--json]
```

- **Journée** : de 00 h à 24 h dans le fuseau de l'opérateur (`operators.time_zone`, `BACKOFFICE.md` §6.5), calculée par la base. Le relevé demandé couvre la journée, 1 h avant et 2 h après (`RECONCILIATION_STATEMENT_MARGINS_MS`).
- **Relevé du portefeuille** : un fichier JSON (`walletStatementSchema` de `@shivala/wallet-connector`, mouvements appliqués en unités mineures, paiements manuels des gains refusés) ou un opérateur simulé (`POST /sim/statement`). Le moyen d'obtenir celui d'un vrai portefeuille reste la question P-9.
- **Ordre (D-057)** : la liste des débits à surveiller d'abord (`--watch-list` la traite seule, sans attendre la journée), puis les mouvements de la journée, puis les gains au crédit refusé (D-066 : dus, en retard, versés et retrouvés ou non au relevé).
- **Écarts** (`RECONCILIATION_DISCREPANCY_KINDS`) : débit tardif appliqué (`LATE_DEBIT_APPLIED`, EC-21, alerte `LATE_DEBIT_REPORTED`) ; débit refusé chez nous et appliqué (`REFUSED_DEBIT_APPLIED`, D-076, même alerte) ; annulation de sûreté qui a réellement rendu de l'argent, listée à part (`SAFETY_ROLLBACK_REFUNDED`, D-081) ; mouvement absent d'un côté, en double, de montant, joueur ou devise différents ; crédit, annulation ou débit non aboutis ; versement manuel absent du relevé. Chaque écart nomme la mise, le joueur, le montant et le `txId`, et laisse une ligne `audit_log` (`reconciliation.discrepancy`, avec `operator_id`).
- **Effet** : un débit de la liste de surveillance que le portefeuille n'a jamais appliqué (`NOT_APPLICABLE`), ou appliqué puis rendu (`SUCCEEDED`), en sort ; une ligne `reconciliation.debit_settled`. Rien d'autre n'est écrit : le jeu ne répare pas (W-6).
- **Code de sortie** : 0 aucun écart, 1 au moins un écart, 2 le rapprochement n'a pas pu se faire (arguments, opérateur inconnu, relevé illisible ou d'un autre opérateur). Rapport lisible sur la sortie standard (`--json` : le rapport entier), chaque alerte en une ligne JSON sur la sortie d'erreur.
- Essais : `src/reconciliation.test.ts` (cas par cas), `src/reconciliation.integration.test.ts` (journée saine, mouvement supprimé à la main du simulateur, EC-21 en mode « débit tardif appliqué », liste soldée, D-081, commande).

## Mises de plusieurs opérateurs (J6-M3)

- **`/internal/v2`** (contrats de `@shivala/protocol/multi-operator`), servie à côté de `/internal/v1` : `placeBetV2`, `cancelBetV2`, `playerStateV2`, historique des manches de la salle `main`. Un joueur est (opérateur, identifiant). La voie `v1` reste celle de l'opérateur hérité `demo-xof`, en XOF, sans changement (`npm run play`).
- **Avant tout enregistrement** : devise de la demande différente de celle de l'opérateur, ou opérateur inconnu → `400` (`BetRequestInvalidError`, la passerelle répond `INVALID_MESSAGE`), rien n'est débité ; opérateur suspendu ou salle en pause (`roomPlayState` : `PAUSE_REQUESTED` ou `PAUSED`) → `GAME_SUSPENDED` ; joueur bloqué par le personnel de l'opérateur → `PLAYER_EXCLUDED`. Une mise déjà active d'un joueur bloqué va au bout et son gain est payé.
- **Limites** : celles de l'opérateur en vigueur à l'ouverture de la manche (`findOperatorLimitsAt`, comme le plafond d'exposition de la base) ; l'opérateur hérité garde la configuration de sa manche. Gain, exposition, seuil d'encaissement d'office en unités mineures (`BigInt`), plafond de gain de l'opérateur de la mise. Exposition par (manche, opérateur), arbitrée par la base.
- **Argent** : chaque débit, crédit et annulation part vers le portefeuille de l'opérateur de sa mise (`BetsWallet` : client 1.0 pour l'opérateur hérité, clients 1.1 par opérateur `operatorWallets`, avec `currency`). Soldes connus par (opérateur, joueur).
- Essai de bout en bout : `src/two-operators.integration.test.ts` (`demo-xof` et `demo-eur` dans les mêmes manches).
- Essai de bout en bout avec le **vrai moteur en mode salle** : `src/room-engine.integration.test.ts`.

### Mode salle (`ENGINE_ROOM_ID=main`, `src/room-mode.ts`)

La même variable que le moteur de J6-K1. Absente : contrat mono-opérateur de J3, inchangé. Présente (`main` seule, D-102) :
- flux `shivala:room:main:stream:engine-events` lu avec les contrats `multi-operator` (un événement d'une autre salle n'est pas un message) ; `operatorId` de `engine.cashout_decided` recoupé avec l'opérateur de la mise (`OPERATOR_MISMATCH`, D-060) ; `engine.round_opened` (neuf clés de la salle) complété par les clés de l'opérateur hérité de la même version ;
- `bets.bet_placed` avec `roomId`, `operatorId`, `currency` ; `bets.cancel_requested` avec `operatorId` ; `bets.round_closed` avec `roomId` ; configuration publiée en `bets.room_config_published` et dans `shivala:room:main:config:current` ;
- diffusion sur `shivala:room:main:pubsub:broadcast` en protocole 8 : audience `PLAYER` avec `operatorId`, fil (`feed.*`) avec la devise, annonce d'une limite d'opérateur aux seuls joueurs de cet opérateur ; en mode mono-opérateur, un message qui concerne un autre opérateur que l'hérité n'est pas publié ;
- pause lue dans `shivala:room:main:play-state` (illisible → `PAUSED`, aucune mise).
- **Données** : passer d'un mode à l'autre demande une base et un Redis neufs (curseur du moteur, index de chaîne par salle ; D-118).

### Routes d'exploitation du back-office (`/ops/v2`, `src/ops-v2.ts`), clés `BETS_OPS_AUTH_KEYS`

| Route | Rôle |
| --- | --- |
| `POST /ops/v2/config/apply` | Changement validé à deux, écrit sous `shivala_config` (connexion `BETS_CONFIG_DATABASE_URL`, sinon `503`) avec `change_request_id`, `proposed_by`, `approved_by` (migration 0014). Idempotent par `changeRequestId`. Refus : `NOTICE_TOO_SHORT`, `PENDING_CHANGES_EXCEEDED`, `INCOHERENT_LIMITS` (à tout instant futur), `SCOPE_UNKNOWN` |
| `POST /ops/v2/measures` | Mesures d'un opérateur dans sa devise ; `walletLatencyP95Ms` sur la dernière minute |
| `POST /ops/v2/refused-credits`, `/payouts` | Gains à verser d'un opérateur ; versement inscrit une fois (rejeu identique : même réponse ; bet d'un autre opérateur : `NOT_FOUND`) |
| `POST /ops/v2/players/balance` | **Hors contrat** (demande à Awa) : solde lu au portefeuille de l'opérateur, `OK`/`REFUSED`/`UNAVAILABLE` |
| `POST /ops/v2/wallets/test` | **Hors contrat** : appel `balance` signé pour un joueur inexistant ; `ok` si réponse au contrat |

`/ops/v1/measures` ne compte plus que l'opérateur hérité, en XOF (`operatorId`, `currency`). `/internal/v2/config/draw-parameters` : paramètres de la salle et limites de l'opérateur du joueur. Portefeuilles 1.1 du processus : `WALLET_OPERATORS` et `WALLET_<OP>_*` (`readOperatorWalletConfigs`).

## Rapports, clôtures, relevés, exports (J6-M4, `@shivala/bets/reports`)

Définitions : `BACKOFFICE.md` §6, appliquées exactement (`src/reports/figures.ts`) ; nombre de manches = manches de la salle de l'opérateur terminées dans la journée (non défini par §6). Fonctions sur une connexion, **sans le reste du service** : l'API du back-office les appelle dans sa transaction (`SET LOCAL ROLE shivala_backoffice` + portée) et la sécurité au niveau des lignes s'applique (un opérateur hors portée → `ReportScopeError`, à traduire en `403`).

| Route du back-office | Fonction |
| --- | --- |
| `GET reports/summary` | `reportSummary(db, { operatorIds, from, to })` → `reportSummaryResponseSchema` (un groupe par devise) |
| `GET reports/days` | `reportDays(db, { operatorIds, from, to, cursor, limit })` → `pageOf(accountingDaySchema)` (curseur = décalage) |
| `GET reports/monthly` | `reportMonthly(db, { operatorIds, month })` → `{ statements }` |
| `GET reports/consolidated` | `reportConsolidated(db, { operatorIds, from, to, referenceCurrency })` → une ligne par (jour, devise), au taux du jour |
| `POST exports` | `createExport(db, { exportId, kind, operatorIds, from, to, referenceCurrency, requestedBy })` → `exportStatusSchema` (l'API inscrit l'empreinte au journal d'audit) |
| `GET exports/{id}` et le fichier | `readExportStatus(db, id)`, `readExportFile(db, id)` (contenu dans `export_files`, empreinte vérifiée par la base) |

Écriture, par le service de mises seulement (`startReportsCloser`, chaque minute) : `closeDueDays` (2 h après la fin de la journée, fuseau de l'opérateur, empreintes, ligne d'audit `accounting_day.closed`), recalcul des journées closes (`verifyClosedDays`, alerte réservée `DAILY_CLOSE_RECOMPUTE_MISMATCH` journalisée), `issueMonthlyStatements` (mois complet, report D-117). Ajustement daté : `recordDayAdjustment`. Validation : `src/reports/reports.integration.test.ts` (jeu de mises écrit à la main, chiffres calculés à la main).

## Limites connues

- **Préavis et purge des horodatages.** Un changement doit être lu par un service en marche avant que PostgreSQL purge son horodatage de validation (gel des anciennes transactions, des millions de transactions plus tard en réglage courant) ; sinon il est écarté et doit être réannoncé. Reproduit sur une instance jetable le 2026-12-01 (journal).
- **Cohérence de `minBet` avec `maxBet`.** `minBet` n'est pas soumis au préavis : un `minBet` au-dessus du `maxBet` en vigueur n'est pas refusé à l'insertion ; la configuration n'est alors plus publiée (alerte) jusqu'à une ligne qui la rétablit. Pendant ce temps le calendrier public reste juste pour les cinq clés liées.
- **Annulation de sûreté (EC-50 a).** Elle rend sa mise au joueur dont le débit appliqué a été lu comme refusé. Elle ne détecte pas le croisement : le portefeuille répond `OK` à l'annulation d'un débit inconnu comme à celle d'un débit appliqué (D-051). Le rapprochement quotidien reste le seul constat (J3-M2). Le cas inverse — un `OK` croisé — était déjà refusé par le client (`txId` répété).
- **Attente d'une manche inconnue (EC-54).** Une mise sur un identifiant de manche qui n'existe pas attend `unknownRoundWaitMs` avant son refus, sans rien enregistrer : quelques lectures de la base par requête. La limite de débit par joueur est à la passerelle (J3-Y1).
- **Solde connu d'un joueur.** Tenu en mémoire par réplique (dernière réponse du portefeuille) : `null` après un redémarrage ou sur une réplique qui n'a jamais parlé au portefeuille pour ce joueur (D-073).
- **Alertes « une fois ».** `CREDIT_PENDING_TOO_LONG`, `REFUSED_CREDIT_PAYOUT_OVERDUE`, réponse de crédit illisible et `ENGINE_EVENT_GAP` sont levées une fois par objet **et par processus** : un redémarrage ou une autre réplique les relève. Les alertes d'un refus et d'une requête rejetée, elles, sont levées une seule fois quel que soit le nombre de répliques (l'écriture en base arbitre).
- **Entrée de flux en conflit.** Jamais acquittée : elle reste dans la liste d'attente du groupe et est relue à chaque tour. Au-delà de quelques centaines d'entrées de ce genre, les lectures ralentissent ; une personne doit les traiter (`RUNBOOK.md`, J5). Une entrée **illisible**, elle, est acquittée et signalée depuis J3-M1 (`STREAM_ENTRY_REJECTED`).
- **Mémoire des valeurs à usage unique (D-093).** Propre à chaque réplique : un appel rejoué vers une autre réplique dans la fenêtre de 30 s est accepté — sans effet, toute route d'argent étant idempotente par `requestId`.
- **Pseudo du fil public.** Format et source provisoires (R-8) ; aucun vrai joueur n'a de pseudo tant que l'API interne n'en porte pas.
- **W-2 entre répliques.** Une réplique ne sait pas si une autre a une tentative de débit en cours : elle attend alors `debitAttemptBoundMs` avant d'annuler. L'intervalle entre le comptage d'une tentative et son envoi sur le réseau n'est couvert que par cette marge.

## Interdits

- Ne décide jamais du résultat d'une manche et ne connaît pas le point d'arrêt avant `CRASHED`.
- Aucune ligne d'argent modifiée ou supprimée : on ajoute.
- Aucun `bets.bet_placed` avant la marque validée en base ; aucun débit après la fermeture des mises.

## Commandes

- `npm run start -w @shivala/bets` : lance le service (voir « Lancer le service »). `npm run start:built -w @shivala/bets` : sans recompiler.
- `npm test -w @shivala/bets` : tests unitaires (tables de données, validation, calculs, configuration du processus, authentification interne).
- `npm run test:integration` (racine, `DATABASE_URL` et `REDIS_URL`) : le service réel sur PostgreSQL **sous un compte membre de `shivala_bets`**, le vrai client signé contre le portefeuille simulé, les flux Redis, la file BullMQ ; le moteur est la doublure (`testing/engine-double.ts`), sauf dans `real-engine.integration.test.ts`, `jon-do.integration.test.ts`, `config.integration.test.ts` et `process.exclusive.integration.test.ts` (les **processus** lancés par leurs commandes npm, seconde passe), qui font tourner le **vrai moteur** de `@shivala/engine` (dépendance de test) sous un nom de connexion Redis à eux (`bets-it-engine`, EC-55). Chaque test a sa propre base, clonée de celle du fichier.

Exploitation (démarrage, changement d'un réglage, gain dont le crédit est refusé, reprise après panne) : `docs/RUNBOOK.md`. Tâches : `docs/PLAN.md` (J2-M*, J3-M*).
