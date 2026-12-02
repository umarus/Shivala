# @shivala/gateway — passerelle temps réel

**Propriétaire : Yao** · Spécification : `docs/SPEC.md` §5, §8, §9 · Protocole : `docs/PROTOCOL.md` (version 7) · Tâches : J3-Y1, J3-Y2, J3-Y3.

## Rôle

Tient les connexions WebSocket des joueurs. Elle admet un joueur sur le jeton de session de son premier message, relaie ses demandes (`bet.place` et `bet.cancel` vers le service de mises par HTTP signé ; `bet.cashout` vers le moteur par le flux durable), transmet la diffusion (`round.*`, `feed.*`, battement) à tous et les messages personnels au seul joueur concerné, et construit `state.sync`.

Elle n'applique **aucune règle de jeu**, ne calcule ni gain ni multiplicateur, n'accède pas à PostgreSQL, et ne voit jamais le point d'arrêt avant `round.crashed`. Le joueur d'une demande vient toujours de la session, jamais d'un message.

## Lancer la passerelle

```bash
# Développement, intégration Bet360 simulée (compte « Jon Do ») :
NODE_ENV=development BET360_INTEGRATION_MODE=simulated \
REDIS_URL=redis://127.0.0.1:6379 \
npm run start -w @shivala/gateway
```

La commande compile `@shivala/protocol`, `@shivala/wallet-connector` et la passerelle, puis lance `node dist/main.js`. Elle écoute sur `127.0.0.1:8080` : WebSocket sur **`ws://127.0.0.1:8080/ws`**, état sur `GET /healthz`. Journal : une ligne JSON par événement, sur la sortie standard. Arrêt propre sur `SIGTERM` ou `SIGINT` (connexions fermées avec le code 1001, titulaires de session libérés, code de sortie 0). Un refus de démarrer sort avec le code 1 et une ligne `gateway_start_refused` qui porte un code stable.

Elle a besoin de : Redis ; le service de mises (`BETS_BASE_URL`) ; le portefeuille — en développement, le simulateur (`npm run simulator -w @shivala/wallet-connector`, port 8082), dont elle emploie la clé de développement par défaut. Le moteur n'est pas appelé directement : il lit le flux `engine-commands` et publie sur la diffusion.

### Variables d'environnement

Hors développement (`NODE_ENV` autre que `development` ou `test`), **aucune valeur par défaut pour un secret, une adresse de service ou la liste des origines** : la variable est exigée.

| Variable | Défaut en développement | Sens |
| --- | --- | --- |
| `NODE_ENV` | — | `development` ou `test` : développement. Tout le reste, absent compris, est strict |
| `BET360_INTEGRATION_MODE` | `real` | `simulated` : jetons de la plateforme simulée, en développement seulement. **En mode `real` la passerelle refuse de démarrer** (`REAL_SESSION_VERIFIER_MISSING`) : aucun vérificateur du vrai jeton Bet360 n'existe encore (D-097) |
| `GATEWAY_HOST`, `GATEWAY_PORT` | `127.0.0.1`, `8080` | Écoute (`0.0.0.0` par défaut hors développement ; port `0` : port libre) |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis |
| `BETS_BASE_URL` | `http://127.0.0.1:8081` | API interne du service de mises |
| `INTERNAL_AUTH_KEY_ID`, `INTERNAL_AUTH_SECRET` | `gateway-dev`, `dev-only-not-a-secret:shivala-internal-gateway:v1` | Clé et secret des appels internes signés (D-093). Le secret est le texte de la variable, en UTF-8, 32 octets au moins. **Le service de mises doit connaître la même paire** |
| `WALLET_BASE_URL` | `http://127.0.0.1:8082` | Portefeuille (`POST /session/validate`, `GET /balance`) |
| `WALLET_KEY_ID`, `WALLET_HMAC_KEY` | Clé de développement du simulateur | Signature des appels au portefeuille (`WALLET-API.md` §7) |
| `SIM_SESSION_KEY_ID`, `SIM_SESSION_KEY_SECRET` | Clé publiée du contrat simulé | Clé des jetons simulés, si la plateforme simulée en emploie une autre. Refusées hors développement |
| `GATEWAY_ALLOWED_ORIGINS` | `http://localhost:*,http://127.0.0.1:*` | Origines admises, séparées par des virgules : origine exacte, ou port quelconque avec `:*`. Le client servi en local (Vite, quel que soit son port) est admis par défaut |
| `GATEWAY_ALLOW_MISSING_ORIGIN` | `true` (`false` hors développement) | Admettre une connexion sans en-tête `Origin` (client qui n'est pas un navigateur) |
| `GATEWAY_ID` | aléatoire | Identifiant opaque du processus (journal, titulaire de session) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `GATEWAY_REQUESTS_PER_SECOND` | `10` | Demandes par seconde et par joueur ; le double est admis en rafale |
| `GATEWAY_SESSION_OPEN_TIMEOUT_MS` | `5000` | Attente de `session.open` |
| `GATEWAY_CASHOUT_ANSWER_TIMEOUT_MS` | `2000` | Délai après lequel un `bet.cashout` sans réponse reçoit `SERVICE_UNAVAILABLE` (D-080) |
| `GATEWAY_BETS_TIMEOUT_MS` | `16000` | Attente d'une réponse du service de mises (au-dessus de son propre délai de 15 s) |
| `GATEWAY_MAX_MESSAGE_BYTES` | `16384` | Taille maximale d'un message entrant |
| `GATEWAY_MAX_CONNECTIONS_PER_ADDRESS` | `20` | Connexions simultanées par adresse |

Refus de démarrer hors développement : variable manquante (`VARIABLE_MISSING`), secret qui commence par `dev-only-not-a-secret` (`DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT`), identifiant de clé `dev-sim-…` ou clé de session simulée (`SIMULATION_KEY_OUTSIDE_DEVELOPMENT`), `BET360_INTEGRATION_MODE=simulated` (`SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT`).

## Se connecter (client)

1. Obtenir un jeton **neuf** : en développement, `POST <plateforme simulée>/sim/session` avec `{"playerId":"sim-jon-do","sessionId":null}`.
2. Ouvrir `ws://127.0.0.1:8080/ws`. **Rien dans l'adresse** : une adresse avec des paramètres est refusée (HTTP 400).
3. Envoyer aussitôt, comme première trame : `{"type":"session.open","protocolVersion":7,"token":"<jeton>"}`.
4. Recevoir `state.sync` (solde du portefeuille, manche en cours, mises), puis `history.rounds`. Ensuite : la diffusion, et les demandes de `PROTOCOL.md`.

Refus : `error` / `UNAUTHENTICATED` puis fermeture 4002 (jeton absent après 5 s, refusé, périmé, ou déjà devancé par une session plus récente du compte) ; fermeture 4005 sans message si `protocolVersion` n'est pas 7 ; `error` / `SERVICE_UNAVAILABLE` puis fermeture 1013 si le portefeuille ou le service de mises ne répond pas. Détail : `PROTOCOL.md` §1 et §6.17.

## Organisation du code

| Fichier | Rôle |
| --- | --- |
| `main.ts` | Le processus : configuration, assemblage, signaux |
| `config.ts` | Lecture de l'environnement, refus de démarrer |
| `gateway.ts` | Connexions, admission, routage, diffusion, limites |
| `session-verifier.ts` | **Le seul module qui lit un jeton** : il rend une `VerifiedSession` ou un refus. Le seul aussi qui importe `@shivala/protocol/simulated`. C'est lui qu'on remplacera quand Bet360 aura décrit son jeton |
| `session-registry.ts` | « Un compte, une session » dans Redis : geste atomique d'acceptation (script), relecture, libération (D-092, D-095, D-096) |
| `redis-adapters.ts` | État public de la manche, flux des commandes du moteur, abonnements |
| `bets-client.ts`, `internal-signature.ts` | Appels signés à l'API interne des mises (D-093) |
| `views.ts` | Messages construits par la passerelle (`state.sync`, `history.rounds`, réponses à `bet.place` et `bet.cancel`…) : des renommages, jamais un calcul |
| `origin.ts`, `logger.ts` | Contrôle de l'origine ; journal JSON |
| `testing/` | Doublures, client d'essai, et le banc qui monte tout le jeu (moteur, mises, Bet360 simulé, passerelle). Jamais compilé dans `dist` |

## Secret

Le jeton de session n'est écrit dans **aucun journal** ni dans **Redis**, et n'est transmis qu'au portefeuille. Les journaux nomment `sessionId`. Aucune ligne ne porte un secret, une signature, ni le contenu d'un message d'un joueur. Des essais cherchent le jeton dans tout Redis, dans les messages publiés et dans le journal capturé.

## Limites en vigueur (J3-Y3)

| Limite | Valeur de départ | Au-delà |
| --- | --- | --- |
| Demandes par joueur | 10 par seconde, rafale de 20 | `error` / `RATE_LIMITED` ; fermeture 4003 après 20 refus de suite |
| Demandes d'un joueur ouvertes auprès du service de mises | 4 | `error` / `RATE_LIMITED` |
| Mise sur une manche jamais annoncée (EC-57) | — | `bet.rejected` / `ROUND_NOT_FOUND`, sans appel au service de mises |
| Taille d'un message | 16 Kio | Fermeture 1009, message non analysé |
| File d'envoi d'un client | 1 Mio | Fermeture 4004 |
| Connexions par adresse | 20 | Refus HTTP 429 |
| Connexion muette | Ping toutes les 30 s | Coupée au ping suivant sans réponse |

Aucune de ces valeurs n'est mesurée en charge (J5-S3). L'adresse comptée est celle de la connexion TCP : derrière un répartiteur de charge, la limite par adresse doit être appliquée par lui, ou la passerelle doit apprendre à lire son en-tête (non fait).

## Commandes

```bash
npm test -w @shivala/gateway        # essais sans infrastructure (services et Redis doublés)
npm run test:integration            # avec PostgreSQL et Redis : script Redis des sessions, deux passerelles,
                                    # et Jon Do qui joue par WebSocket sur le vrai moteur et le vrai service de mises
npm run build -w @shivala/gateway
```
