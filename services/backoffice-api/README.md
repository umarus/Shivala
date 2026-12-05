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
- **Direct, moteur arrêté** : une manche `RUNNING` dont le multiplicateur aurait atteint le maximum de la manche depuis plus de 3 s est un instantané périmé (moteur qui n'écrit plus) : `multiplierCents` vaut `null` (l'écran peut dire « moteur muet »). Sinon le multiplicateur n'est jamais au-dessus du maximum de la manche.

### Enrôlement d'un utilisateur créé (D-120)

De bout en bout, pour un nouvel utilisateur :

1. Un administrateur crée le compte (`POST /bo/v1/users`, réauthentification), puis **invite** : `POST /bo/v1/users/{userId}/invitation` avec `{ requestId }` (droit `MANAGE_USER` sur l'opérateur du compte, réauthentification, `X-CSRF-Token`). Réponse : `invitationToken` (43 caractères), **montré une fois**, et `expiresAtMs` (24 h). L'administrateur remet le lien `<back-office>/enrolement#invitation=<jeton>` par son propre canal (aucun courriel envoyé). Une nouvelle invitation **remplace** la précédente. Compte désactivé ou déjà enrôlé : `409 STATE_CONFLICT`. **Rejeu du même `requestId` : même réponse avec `invitationToken: null`** (le jeton n'est gardé nulle part) : l'écran doit le dire (« lien déjà remis ; en émettre un autre »).
2. La personne ouvre le lien : la page lit le jeton dans le **fragment**, l'efface de la barre d'adresse, et envoie `POST /bo/v1/auth/enrollment/start` `{ invitationToken, password }` (**sans session, sans `X-CSRF-Token`** ; mot de passe de 12 caractères au moins). Réponse, **montrée une fois** : `totpSecret` (32 caractères base32), `otpauthUri` (à dessiner en QR code **dans la page**, jamais par un service extérieur), `email`, `pendingExpiresAtMs` (15 min). Recommencer avant l'étape 3 remplace le secret et le mot de passe.
3. La personne saisit un code à 6 chiffres de son application : `POST /bo/v1/auth/enrollment/confirm` `{ invitationToken, code }`. Réponse, **montrée une fois** : `backupCodes` (dix codes `XXXX-XXXX`). Aucune session n'est ouverte : la page renvoie vers la connexion.
4. Connexion ordinaire : `login` (adresse, nouveau mot de passe), puis `second-factor` (code de l'application, ou un code de secours).

Refus des étapes 2 et 3 : `401 UNAUTHENTICATED` sans détail (jeton inconnu, remplacé, utilisé, expiré, compte désactivé ; secret en attente expiré ; mauvais code), `423 ACCOUNT_LOCKED` (5 mauvais codes, comme à la connexion), `429 RATE_LIMITED` (même limite par adresse que la connexion), `400 INVALID_REQUEST` (mot de passe court, code qui n'a pas 6 chiffres : un code de secours ne confirme pas). Doublures : `BACKOFFICE_ADDITION_EXAMPLES`.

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
- **Enrôlement** (D-120) : invitation, début, confirmation (`src/enrollment.ts`, ci-dessus).
- **Réglages de la salle** : lus par la plateforme et par le personnel d'un opérateur qui joue dans cette salle (`VIEW_SETTINGS` est un droit sur un opérateur : sur une route de salle, il est vérifié sur la portée de l'utilisateur).
- **Journal d'audit** : les lignes que la base écrit pour un service sont listées comme lignes du système (`userId: null`, ce que le service a écrit dans `after`) : `game_config.inserted` et `game_config.notice_verdict` sous `CHANGE_ROOM_SETTING` / `CHANGE_OPERATOR_SETTING`, `refused_credit.payout_recorded` sous `RECORD_REFUSED_CREDIT_PAYOUT`. Les lignes que le service de mises écrit lui-même (`bets-service`, rapprochement) restent hors liste, faute d'événement au contrat ; la vérification de la chaîne les compte.
- **Rotation de clés** (D-127) : la validation autorise et inscrit au journal, sans appel.

## Routes servies par le service de mises, et `503`

**Aucune route ne répond `503` quelles que soient les données** (`UNAVAILABLE_ROUTES` vide depuis J6-M4).

- **Rapports** (`reports/summary`, `days`, `monthly`, `consolidated`) : fonctions de `@shivala/bets/reports`, appelées dans la transaction de la requête (rôle `shivala_backoffice`, portée fixée) ; un opérateur invisible pour la portée (`ReportScopeError`) → `403`.
- **Exports** : `POST /bo/v1/exports` → `createExport` (fichier construit et rangé tout de suite, ligne d'audit `EXPORT_REPORTS` avec l'empreinte) ; `GET /bo/v1/exports/{id}` → `readExportStatus` ; **`GET /bo/v1/exports/{id}/file`** (le `downloadPath`, hors catalogue du contrat) → `readExportFile` : session vérifiée, droit `EXPORT_REPORTS`, lien de 24 h non expiré, CSV en `text/csv`, empreinte dans `x-content-sha256`, ligne `EXPORT_DOWNLOADED`.

**`503` seulement quand le service de mises ne répond pas la route `/ops/v2` appelée** (rien n'est écrit) — `PARTLY_AVAILABLE_ROUTES` :

- validation d'un **réglage** → `/ops/v2/config/apply` (le service de mises a besoin de `BETS_CONFIG_DATABASE_URL`) ;
- validation d'une **création d'opérateur** → l'API écrit l'opérateur (`DRAFT`), ses plages et sa part marquées de la demande, puis `/ops/v2/operators/config/initialize`, puis la décision ; un échec entre les deux laisse la demande proposée, une nouvelle validation reprend (ordre convenu avec Mariam, journal) ;
- **versement** d'un gain à verser → `/ops/v2/refused-credits/payouts` ;
- **solde** d'un joueur → `/ops/v2/players/balance` (`503` aussi quand le portefeuille ne répond pas : `WALLET_UNAVAILABLE`) ;
- **essai du portefeuille** → `/ops/v2/wallet/test` (le résultat, même un échec, est inscrit sur la fiche).

Une **rotation de clés** est validée sans appel (D-127).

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
| `BACKOFFICE_PUBLIC_SALT` | `PUBLIC_SALT` s'il est donné, sinon `dev-public-salt-not-for-production` (celui de `npm run play`) | Sel public de la chaîne (vérification). Hors développement : `BACKOFFICE_PUBLIC_SALT` seul, obligatoire |
| `BACKOFFICE_VERIFICATION_URL` | `https://verify.shivala.invalid/round` | Page publique de vérification (`?roundId=` ajouté) |
| `BACKOFFICE_ALLOWED_ORIGINS` | `http://127.0.0.1:5473,http://localhost:5473` | Origines admises sur un `POST` |
| `BACKOFFICE_TRUST_PROXY` | non | `1` : adresse cliente lue dans `X-Forwarded-For` |
| `BACKOFFICE_AUTH_ATTEMPTS_PER_5_MIN` | `30` | Tentatives d'authentification par adresse |

## Redis

Lit : l'instantané public et `playState` de la salle, les hachages de présence des passerelles (`gatewayPresenceKey`), la clé de titulaire de session d'un joueur (connecté ou non). Écrit : le flux `engine-commands` de la salle (pause, reprise), la diffusion de la salle (`game.state`), et sous `BACKOFFICE_REDIS_PREFIX` (`shivala:backoffice:`, D-125) : `request:<userId>:<requestId>` (réponses rejouables, 72 h ; **jamais le jeton d'une invitation**), `totp:<userId>:<pas>` (code déjà employé, 2 minutes), et pour l'enrôlement (D-120 ; familles à ajouter à `PLATFORM_REDIS_RIGHTS`, demande à Awa) `invitation:<SHA-256 du jeton>` (utilisateur et échéance, 24 h), `invitation-of:<userId>` (empreinte de l'invitation en cours, 24 h), `enrollment:<userId>` (enrôlement commencé : empreinte de l'invitation et échéance, 15 min). Aucune ne garde un jeton, un mot de passe, un secret ni un code. Jamais le verrou, l'époque ni le curseur d'un moteur.

## Demandes de contrat (pour Awa)

Les cinq demandes de J6-Y2 sont traitées par J6-A3 (D-120, D-125 à D-127). Restent :

1. **Réglages de la salle** : `VIEW_SETTINGS` vise un opérateur, `roomSettings` nomme une salle (`PATH_ROOM`) : `mayPerform` refuse tout le monde. L'API vérifie le droit sur la portée de l'utilisateur et ne sert à un opérateur que sa salle ; à aligner au contrat (droit de lecture `ROOM` pour les rôles de la plateforme et le personnel des opérateurs qui y jouent, ou `target: 'SESSION'`).
2. **Journal d'audit** : un événement pour les lignes que les services écrivent eux-mêmes (proposé : `SERVICE_EVENT`, `userId: null`, l'action d'origine dans `objectType` ou un champ `serviceAction`), pour que la liste ait toutes les lignes de la chaîne.
3. **Direct** : un champ pour « moteur muet » (proposé : `round.staleSinceMs`, nullable, ou `engine: 'RUNNING' | 'SILENT'` au niveau du tableau de bord) ; aujourd'hui `multiplierCents: null` sur une manche `RUNNING`.
4. **Noms Redis de l'enrôlement** (ci-dessus) dans `PLATFORM_REDIS_RIGHTS`.

## Organisation du code

- `src/server.ts` : HTTP, ordre des contrôles, rejeu, flux SSE. `src/http-codec.ts` : routage du contrat, encodage des requêtes.
- `src/auth.ts` : connexion, second facteur, sessions, réauthentification, verrouillage. `src/enrollment.ts` : invitation et enrôlement (D-120). `src/crypto.ts` : scrypt, AES-GCM, TOTP, jetons.
- `src/database.ts` : transaction sous `shivala_backoffice` et sa portée. `src/users.ts` : utilisateurs, ligne d'audit.
- `src/handlers/` : `live.ts` (direct, manches, pause, suspension, vérification), `settings.ts`, `change-requests.ts`, `players.ts`, `admin.ts`, `index.ts` (table des routes).
- `src/ops-client.ts` : appels signés au service de mises. `src/redis-ports.ts`. `src/demo.ts`. `src/main.ts` : `serve`, `demo`, `totp`.

## Commandes

```bash
npm test -w @shivala/backoffice-api                  # essais unitaires
npm run test:integration -- services/backoffice-api  # contre PostgreSQL et Redis (critères de J6-Y2)
```
