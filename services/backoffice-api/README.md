# @shivala/backoffice-api — API du back-office (`/bo/v1`)

Tâche J6-Y2 (Yao ; D-110, D-112, D-113). Service séparé de la passerelle : son port, son nom d'hôte, ses secrets. Il sert **exactement** les 47 routes du contrat `BACKOFFICE_API` de `@shivala/protocol/backoffice`, avec les droits de `BACKOFFICE_ACTIONS` / `mayPerform` vérifiés côté serveur à chaque requête. Référence : `docs/BACKOFFICE.md` §4, §7, §9.

## Lancer

```bash
# Base migrée (npm run migrate -w @shivala/db), Redis, puis :
NODE_ENV=development npm run demo -w @shivala/backoffice-api    # comptes de démonstration (une fois)
NODE_ENV=development npm run start -w @shivala/backoffice-api   # écoute sur 127.0.0.1:8090
NODE_ENV=development npm run totp -w @shivala/backoffice-api    # code à usage unique courant des comptes de démonstration
```

`DATABASE_URL` et `REDIS_URL` comme les autres services. Arrêt propre sur `SIGINT`/`SIGTERM`. Journal : une ligne JSON par événement, **jamais** un mot de passe, un code, une valeur de session ou anti-falsification, un secret.

## Comptes de démonstration — DÉVELOPPEMENT SEULEMENT

Créés par `npm run demo` (refusé hors `NODE_ENV=development|test`), idempotent. **Valeurs publiques, écrites ici exprès** ; jamais sur une vraie plateforme.

| Adresse | Rôle | Portée |
| --- | --- | --- |
| `superadmin@demo.shivala.invalid` | `PLATFORM_SUPER_ADMIN` | plateforme |
| `superadmin2@demo.shivala.invalid` | `PLATFORM_SUPER_ADMIN` | plateforme (seconde personne des validations, D-117) |
| `admin.xof@demo.shivala.invalid` | `OPERATOR_ADMIN` | `demo-xof` |
| `risque.xof@demo.shivala.invalid` | `RISK` | `demo-xof` (seconde personne côté opérateur) |
| `admin.eur@demo.shivala.invalid` | `OPERATOR_ADMIN` | `demo-eur` (créé seulement si `demo-eur` existe : `npm run seed:demo-operators -w @shivala/db` d'abord) |

- Mot de passe de tous : **`demo-backoffice-2026`**.
- Second facteur de tous : secret TOTP (RFC 6238, SHA-1, 30 s, 6 chiffres) **`SHIVALADEMOBACKOFFICEDEVONLY2345`** (base32) — à saisir dans une application d'authentification, ou `npm run totp -w @shivala/backoffice-api` pour le code courant. Un code ne sert qu'**une fois** par compte et par pas de 30 s : pour une seconde connexion du même compte dans la même demi-minute, attendre le code suivant.
- La commande pose aussi des plages autorisées de démonstration pour `demo-xof` et `demo-eur` (de la limite ÷ 10 à la limite × 10) s'ils n'en ont pas.
- Aucun code de secours n'est remis aux comptes de démonstration.

## Ce que l'application (Inès) doit savoir

- **Adresse** : même origine que l'application. En développement, faire passer `/bo/v1` de Vite (5473) vers `http://127.0.0.1:8090` (mandataire de Vite) ; ouvrir l'application sur `http://localhost:5473` ou `http://127.0.0.1:5473` (ces deux origines sont acceptées par défaut ; le cookie `Secure` y est admis par les navigateurs).
- **Cookie de session** : `__Host-shivala-bo`, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`. L'application ne le lit ni ne l'écrit. Le cookie posé par `login` ne sert qu'à `second-factor` (5 minutes) ; `second-factor` le **remplace** par celui de la session.
- **Anti-falsification : en-tête `X-CSRF-Token`** (nom gardé, décision J6-Y2), valeur = `me.csrf`, sur **toute route dont `writes` vaut `true`**. Les routes de session (`login`, `second-factor`, `reauth`, `logout`) n'en portent pas (elles ne l'ont pas encore, ou la perdent) : elles sont protégées par `SameSite=Strict`, l'exigence `Content-Type: application/json` et l'en-tête `Origin` (refusé s'il ne fait pas partie de `BACKOFFICE_ALLOWED_ORIGINS`, `403 CSRF_REJECTED`).
- **Encodage des `GET`** (décision J6-Y2, celle déjà écrite dans `apps/backoffice/src/api/http.ts`) : une clé par champ **non nul** ; un champ `null` est omis et relu `null` ; un tableau répète sa clé (`operatorIds=a&operatorIds=b`, un seul élément = une seule clé) ; un nombre en chiffres décimaux, entier ; un booléen `true` ou `false`. Une clé inconnue, en double pour un champ qui n'est pas un tableau, ou un nombre non entier : `400 INVALID_REQUEST`. Code : `src/http-codec.ts`.
- **Corps des `POST`** : JSON, `Content-Type: application/json`, 64 Kio au plus ; sinon `400`.
- **Réauthentification** : `POST /bo/v1/auth/reauth` ouvre **5 minutes** (`me.reauthenticatedUntilMs`) ; elle est exigée pour **valider** une demande à deux personnes et pour les actions `MANAGE_USER` (création, désactivation d'un utilisateur) et `EXPORT_REPORTS`. Sinon `401 REAUTHENTICATION_REQUIRED`. Se connecter ne compte pas comme une réauthentification.
- **Rejeu** : une requête qui écrit, rejouée avec le même `requestId` et le même corps par le même utilisateur, rend la même réponse sans second effet ni seconde ligne d'audit ; même `requestId` et autre corps : `409 REQUEST_ID_CONFLICT` ; pendant que la première est en cours : `409 STATE_CONFLICT`.
- **Direct** : `GET /bo/v1/live/stream` en `text/event-stream`, un événement `live` par seconde (`data:` = `liveDashboardSchema`), filtré par la portée ; le flux se ferme quand la session finit.
- **Erreurs** : `{ "error": <code>, "requestId": <celui du corps ou null> }`, statut de `BACKOFFICE_ERROR_HTTP_STATUS`. `403` hors portée ne dit jamais si l'objet existe ; un objet désigné par un identifiant (demande, utilisateur, manche) hors portée répond comme un objet absent (`404`).
- `operatorId` absent (`null`) dans une requête = toute la portée de l'utilisateur (plateforme : tous ; opérateur : le sien).

## Ce qui est fait

- **Comptes** : mot de passe (scrypt de `node:crypto`, N = 2^15), second facteur TOTP obligatoire (secret **chiffré** AES-256-GCM, lié au compte ; la base garde le chiffré et la référence de la clé), codes de secours hachés (à usage unique). Verrouillage : **5 échecs** (mot de passe ou code) → compte verrouillé 15 minutes, sessions closes, ligne `ACCOUNT_LOCKED`. Limite de débit par adresse : 30 tentatives d'authentification / 5 minutes (`429 RATE_LIMITED`). Une adresse inconnue coûte le même scrypt qu'une connue et reçoit la même réponse.
- **Sessions** : valeur de 256 bits, la base n'en garde que le SHA-256 ; 30 minutes sans requête, 10 heures au plus. Anti-falsification dérivée de la session (HMAC sous `BACKOFFICE_SESSION_KEY`).
- **Droits** : `mayPerform` sur la cible de chaque route (`RouteTarget` du contrat) ; `mayApprove` pour valider ou refuser ; l'auteur ne valide jamais sa demande (`422 OWN_REQUEST`, et la base le refuse aussi).
- **Portée en base** : chaque transaction prend `SET LOCAL ROLE shivala_backoffice` puis `SET_BACKOFFICE_SCOPE_SQL` (D-105) avant toute requête ; `backoffice_users` et `rounds` lus colonne par colonne ; l'authentification par `backoffice_user_credentials…`. Deux usages de la portée plateforme qui ne sont pas des lectures d'utilisateur : retrouver une session par l'empreinte du cookie, écrire la ligne d'audit d'un échec d'une adresse inconnue ou d'une expiration.
- **Double validation** (D-108) : proposition, validation (réauthentification), refus (motif), retrait (auteur), expiration à 72 h (balayage chaque minute, ligne d'audit du système). Effets écrits par l'API : plages autorisées, part de la plateforme, taux, statut d'un opérateur (passage en production : deux utilisateurs avec second facteur), portefeuille (URL), déblocage d'un joueur, attribution et retrait de rôle, réinitialisation du second facteur. Au moins deux super-administrateurs actifs (`422 LAST_SUPER_ADMINS`, vérifié par l'API puis par la base).
- **Préavis** : marge ou multiplicateur maximal de la salle à moins de 30 jours → `422 OPERATOR_NOTICE_TOO_SHORT` (D-117) ; autre clé liée à moins de 24 h → `422 NOTICE_TOO_SHORT` ; hors plage → `422 OUT_OF_ALLOWED_RANGE` ; `minBet ≤ maxBet ≤ maxPayoutPerBet` → sinon `422 INCOHERENT_LIMITS`.
- **Journal d'audit** : une ligne par écriture (dans la même transaction), chaînée par la base ; lectures sensibles (`VIEW_PLAYER`, `READ_PLAYER_BALANCE`, `READ_AUDIT_LOG`) inscrites aussi ; connexions, échecs, réauthentifications, verrouillages, déconnexions. Jamais un secret, un mot de passe, un code, un jeton.
- **Pause et reprise de la salle** : événement en base + ligne d'audit + commande durable `ops.room_pause_requested` / `ops.room_resume_requested` dans le flux du moteur (J6-K1), avec un `requestId` **neuf** du service jamais réémis ; réponse lue dans `playState` quand le moteur y a écrit cette commande, sinon l'état demandé (`PAUSE_REQUESTED` ou `OPEN`) à l'horloge de l'API.
- **Suspension d'un opérateur, blocage d'un joueur** : écrits en base, puis `game.state` publié sur la diffusion de la salle (audience `OPERATOR` ou `PLAYER`) pour la passerelle.
- **Direct** : manche publique (instantané de la salle, jamais le point d'arrêt d'une manche en cours), mises, exposition et plafond, résultat courant, pire cas, GGR provisoire du jour (fuseau de l'opérateur), crédits en attente, gains à verser et en retard, joueurs connectés (hachages de présence des passerelles). `walletLatencyP95Ms` : `null` (mesure du service de mises, J6-M3).
- **Vérification d'une manche** : `verifyRound` de `@shivala/fairness` sur la manche archivée (verdict `VERIFIED`, `CHAIN_ONLY`, `FAILED`).

## Routes « non disponibles » (`503 SERVICE_UNAVAILABLE`)

**8 routes** répondent toujours `503`, faute des données ou du contrat (`src/handlers/index.ts`, `UNAVAILABLE_ROUTES`) :

| Route | Pourquoi |
| --- | --- |
| `GET /bo/v1/reports/summary`, `GET /bo/v1/reports/days`, `GET /bo/v1/reports/monthly`, `GET /bo/v1/reports/consolidated` | Rapports, clôtures, relevés, consolidé : J6-M4 |
| `POST /bo/v1/exports`, `GET /bo/v1/exports/{exportId}` | Exports CSV : J6-M4 |
| `GET /bo/v1/operators/{operatorId}/players/{playerId}/balance` | Le solde se lit au portefeuille de l'opérateur avec sa clé ; aucune route du service de mises ne le fait pour le back-office (contrat) |
| `POST /bo/v1/operators/{operatorId}/wallet/test` | Même raison : essai signé avec la clé du portefeuille (contrat) |

**En partie** (réponse `503` pour certains cas seulement, rien n'est écrit) :

- `POST /bo/v1/change-requests/{id}/approve` d'un **réglage** (`SETTING`) : l'application passe par `applyConfigChange` du service de mises (`/ops/v2/config/apply`, J6-M3) ; tant que la route n'est pas servie, `503`. Les 30 jours, les plages et la cohérence sont vérifiés avant. D'une **création d'opérateur** ou d'une **rotation de clés** : `503` (contrat à compléter, ci-dessous).
- `POST /bo/v1/operators/{operatorId}/refused-credits/{betId}/payouts` : `recordRefusedCreditPayout` du service de mises (J6-M3).

`GET /bo/v1/rooms/{roomId}/settings` et `GET /bo/v1/operators/{operatorId}/settings` sont servies ; `proposedBy` et `approvedBy` y restent `null` tant que le service de mises n'écrit pas la demande dans la ligne de configuration (J6-M3).

## Variables d'environnement

Hors développement, aucune valeur par défaut pour un secret, une adresse ou la liste des origines.

| Variable | Défaut en développement | Sens |
| --- | --- | --- |
| `BACKOFFICE_HTTP_HOST`, `BACKOFFICE_HTTP_PORT` | `127.0.0.1`, `8090` | Écoute (`0` : port éphémère) |
| `DATABASE_URL`, `REDIS_URL` | valeurs de développement | Connexion de rôle membre de `shivala_backoffice` seulement |
| `BACKOFFICE_SESSION_KEY` | valeur de développement | ≥ 32 octets ; dérive les valeurs anti-falsification |
| `BACKOFFICE_TOTP_KEY` | dérivée d'un texte de développement | 64 hex (AES-256) : chiffre les secrets du second facteur |
| `BACKOFFICE_TOTP_KEY_REF` | `dev:…` / `env:BACKOFFICE_TOTP_KEY` | Référence écrite à côté de chaque chiffré |
| `BACKOFFICE_OPS_KEY_ID`, `BACKOFFICE_OPS_KEY_SECRET`, `BETS_OPS_URL` | aucune (routes du service de mises : `503`), `http://127.0.0.1:8081` | Appels signés (D-093) aux routes `/ops/v2/*` |
| `BACKOFFICE_ROOM_ID` | `main` | Salle servie |
| `BACKOFFICE_PUBLIC_SALT` | `shivala-test-public-salt-v1` | Sel public de la chaîne (vérification) |
| `BACKOFFICE_VERIFICATION_URL` | `https://verify.shivala.invalid/round` | Page publique de vérification (`?roundId=` ajouté) |
| `BACKOFFICE_ALLOWED_ORIGINS` | `http://127.0.0.1:5473,http://localhost:5473` | Origines admises sur un `POST` |
| `BACKOFFICE_TRUST_PROXY` | non | `1` : adresse cliente lue dans `X-Forwarded-For` |
| `BACKOFFICE_AUTH_ATTEMPTS_PER_5_MIN` | `30` | Tentatives d'authentification par adresse |

## Redis

Lit : l'instantané public et `playState` de la salle, les hachages de présence des passerelles (`shivala:gateway:presence:*`), la clé de titulaire de session d'un joueur (connecté ou non). Écrit : le flux `engine-commands` de la salle (pause, reprise), la diffusion de la salle (`game.state`), ses clés `shivala:backoffice:request:<userId>:<requestId>` (réponses rejouables, 72 h) et `shivala:backoffice:totp:<userId>:<pas>` (code déjà employé, 2 minutes). Jamais le verrou, l'époque ni le curseur d'un moteur.

## Demandes de contrat (pour Awa)

1. **Invitation et enrôlement** : aucune route ne permet à un utilisateur créé (`POST /bo/v1/users`) de choisir son mot de passe et d'enrôler son second facteur (BACKOFFICE.md §5.5 E3). Proposé : `POST /bo/v1/auth/invitation` (jeton d'invitation à usage unique + mot de passe → secret TOTP montré une fois et dix codes de secours), `POST /bo/v1/auth/enroll` (premier code), événement `SECOND_FACTOR_ENROLLED` déjà au contrat ; une table des invitations (empreinte du jeton, échéance) à Mariam. En attendant, un compte créé par l'API ne peut pas se connecter.
2. **Création d'un opérateur** : `applyConfigChangeRequestSchema` refuse la clé `currency`, que la configuration initiale d'un opérateur doit pourtant écrire ; dire qui insère la première configuration (une route `/ops/v2/operators/initial-config`, ou `currency` admise pour un opérateur qui n'a encore aucune ligne).
3. **Rotation de clés** : qui génère le secret, où il est rangé (coffre), comment il est montré une fois ; la réponse `changeRequestSchema` ne peut pas le porter.
4. **Solde d'un joueur et essai du portefeuille** : routes du service de mises pour le back-office (`/ops/v2/players/balance`, `/ops/v2/wallet/test`), puisque l'API ne détient pas les clés des portefeuilles.
5. **Noms Redis** du back-office et de la présence des passerelles (ci-dessus) à mettre dans l'entrée `multi-operator`, avec leurs droits.

## Organisation du code

- `src/server.ts` : HTTP, ordre des contrôles, rejeu, flux SSE. `src/http-codec.ts` : routage du contrat, encodage des requêtes.
- `src/auth.ts` : connexion, second facteur, sessions, réauthentification, verrouillage. `src/crypto.ts` : scrypt, AES-GCM, TOTP, jetons.
- `src/database.ts` : transaction sous `shivala_backoffice` et sa portée. `src/users.ts` : utilisateurs, ligne d'audit.
- `src/handlers/` : `live.ts` (direct, manches, pause, suspension, vérification), `settings.ts`, `change-requests.ts`, `players.ts`, `admin.ts`, `index.ts` (table des routes).
- `src/ops-client.ts` : appels signés au service de mises. `src/redis-ports.ts`. `src/demo.ts`. `src/main.ts` : `serve`, `demo`, `totp`.

## Commandes

```bash
npm test -w @shivala/backoffice-api                  # essais unitaires
npm run test:integration -- services/backoffice-api  # contre PostgreSQL et Redis (critères de J6-Y2)
```
