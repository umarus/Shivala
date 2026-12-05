# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## Jalon 6 — lot des demandes de contrat (J6-A3), 2026-12-05

Les demandes de contrat notées au journal depuis J6-A1 par Inès, Koffi, Mariam et Yao, traitées en un lot (D-119 à D-129 ; liste numérotée dans l'entrée « Awa — J6-A3 » du journal). **Rien ne casse** : ajouts, ou versions nouvelles à côté des anciennes ; les catalogues que les services comptent déjà ne changent pas.

### Contrats — `@shivala/protocol` (Awa, J6-A3)

- **Racine.** `ERROR_CODES` reçoit **`GAME_SUSPENDED` et `PLAYER_EXCLUDED`** (`MULTI_OPERATOR_ERROR_CODES`, `multiOperatorErrorCodeSchema`) ; `BET_REJECTION_CODES` (version 7) ne change pas. `RESERVED_MULTI_OPERATOR_ERROR_CODES` devient vide (déprécié), `reservedMultiOperatorErrorCodeSchema` garde les deux codes (déprécié). `RESERVED_MULTI_OPERATOR_ALERTS` reçoit `RECONCILIATION_DISCREPANCY` (huit). Nouveau `operator-page.ts` : messages de la page de l'opérateur pour un nouveau ticket, `readLaunchLocation`.
- **Entrée `multi-operator`.** `BETS_INTERNAL_API_ADDITIONS` : `playerStateV2` (`/internal/v2/players/state-v2` : + `roomId`, `operatorConfig`, `gameState`) et `drawParameterScheduleV2` (`/internal/v2/config/draw-parameters-v2` : changements avec portée, limites en unités mineures). `roomEngineMessageSchema`, `roomEngineBroadcastSchema`, `GAME_STATE_PUBLICATION`, `gameStateBroadcastSchema`. Noms Redis `launchTicketKey`, `gatewayPresenceKey`, `backofficeReplayKey`, `backofficeTotpUsedKey`, `PLATFORM_REDIS_RIGHTS`. `BETS_OPS_API_ADDITIONS` : `initializeOperatorConfig`, `playerBalance`, `testOperatorWallet`. Lanceur : `launchUrl` et `returnUrl` admettent `http` sur la boucle locale ; ◆ plus strict : un `launchUrl` dont la requête porte `ticket=` est refusé (la passerelle n’en produit pas ; `launchUrlKeepsTicketInFragment` vérifie la forme complète) ; `embedOrigin` facultatif ; `OPERATOR_AUTH_SIGNATURE_PREFIX` (`v1=`). Exemple `LAUNCH_EXAMPLES.launched` corrigé (ticket dans le fragment). `DISPLAY_NAME_FALLBACK`.
- **Entrée `backoffice`.** `BACKOFFICE_API_TYPED` (mêmes objets que `BACKOFFICE_API`, dont le type ne change pas) et les types `BackofficeResponse`, `BackofficeBody`, `BackofficeQuery`, `BackofficeParams` (et `BackofficeAny…`). `BACKOFFICE_API_ADDITIONS` : `issueInvitation`, `startEnrollment`, `confirmEnrollment` (`enrollment.ts`, exemples `BACKOFFICE_ADDITION_EXAMPLES`) ; aucun code d'erreur nouveau. `scope.ts` : `BACKOFFICE_DB_SCOPE_SETTING`, `BACKOFFICE_PLATFORM_SCOPE`, `backofficeDbScopeValue`.

### Documents

- `DECISIONS.md` : D-119 à D-129. `BACKOFFICE.md` : enrôlement (§7.2, §7.4), nouveau ticket et pseudo (§8.3), §10.7. `PLAN.md` §8 bis : J6-A3, état de J6, suites par personne.

## Jalon 6 — contrats du multi-opérateurs et du back-office (J6-A1), 2026-12-04

Le propriétaire du produit a validé `docs/BACKOFFICE.md` et lancé la construction (D-113). Devises : XOF, EUR, USD (D-114) ; consolidation indicative (D-115) ; aucune fonctionnalité réglementaire (D-116) ; recommandations validées en bloc (D-117). Forme du contrat : D-118.

### Contrats — `@shivala/protocol` (Awa, J6-A1). **Tous les ajouts sont additifs** : aucun nom retiré ni renommé ; rien ne change pour un service qui ne migre pas encore.

- **Racine, `src/shared/`.** Nouveaux fichiers `operators.ts` (`operatorIdSchema`, `roomIdSchema`, `DEFAULT_ROOM_ID`, `playerRefSchema`), `money.ts` (`CURRENCY_EXPONENTS`, montants en unités mineures, `moneySchema`, `parseDecimalAmount`, `formatMinorUnits`) et `config-scopes.ts` (portée de chacune des seize clés, configurations de salle et d'opérateur, plages autorisées, `scopedGameConfigEntrySchema`). `enums.ts` : **`CURRENCIES` vaut désormais `['XOF', 'EUR', 'USD']`** et `operatorCurrencySchema` l'accepte ; `currencySchema` et `Currency` restent XOF seul (`SINGLE_OPERATOR_CURRENCIES`) pour le code mono-opérateur. Codes réservés : `RESERVED_MULTI_OPERATOR_ERROR_CODES` (`GAME_SUSPENDED`, `PLAYER_EXCLUDED`) et `RESERVED_MULTI_OPERATOR_ALERTS` (sept alertes) — **`ERROR_CODES` et `OPERATIONAL_ALERTS` ne changent pas** (vingt alertes).
- **Nouvelle entrée `@shivala/protocol/multi-operator`** (`src/internal/multi-operator/`) : contrats internes multi-opérateurs sous les mêmes noms que les contrats mono-opérateurs (API interne `/internal/v2`, événements et commandes avec `roomId`, pause et reprise de la salle, session et titulaire avec `operatorId`, crédits refusés, noms Redis `shivala:room:<roomId>:…`, lanceur `POST /operator/v1/launch`, routes `/ops/v2`).
- **Nouvelle entrée `@shivala/protocol/backoffice`** (`src/backoffice/`) : rôles, actions et droits (`BACKOFFICE_ACTIONS`, `mayPerform`, `mayApprove`), 47 routes `/bo/v1` avec leurs schémas et un exemple chacune, codes d'erreur, demandes à deux personnes, préavis de 30 jours de la salle, rapports par devise, relevé mensuel, taux et consolidé indicatif, journal d'audit chaîné.
- **Migration** : chaque propriétaire, dans sa tâche J6 (`docs/PLAN.md` §8 bis, « Devises à centimes » et « Règle de migration ») ; retrait des contrats mono-opérateurs à J6-A2.

### Documents

- `DECISIONS.md` : D-113 à D-118 ; D-102, D-103, D-108, D-110, D-112 actées ; D-104 remplacée en partie. `BACKOFFICE.md` validé (devises, consolidation, réglementaire retiré, relevé mensuel §6.7). `PLAN.md` §8 bis : fiches J6 ajustées, ce qui reste ouvert de J3, vague 1 prête. `ARCHITECTURE.md` §10. Index des questions : Q-28 à Q-37 closes ou retirées, **Q-38** nouvelle.

## Conception — jalon 6 (back-office et plateforme multi-opérateurs), 2026-12-04

**Documentation seulement : aucun code, aucun contrat, aucune migration ne change.** Décision du propriétaire du produit : « il faut les back-offices maintenant », exploitation par Bet360 et des opérateurs tiers, quatre modules (D-099, remplace D-033).

- **Nouveau : `docs/BACKOFFICE.md`**, le dossier de conception à valider : architecture multi-opérateurs (manches partagées dans une « salle » commune, plateforme centrale, un opérateur = une devise, `operator_id` et sécurité au niveau des lignes), rôles et droits, double validation, journal d'audit chaîné, les quatre modules écran par écran, définitions exactes des chiffres (GGR, marges, exposition, journée comptable), API du back-office, embarquement d'un opérateur, sécurité, ce qui existe déjà et ce qui change, ce qui n'est pas dans la V1.
- **`DECISIONS.md`** : D-099 à D-112 ; D-033 marquée remplacée. Plusieurs décisions sont « Proposées » et attendent les réponses Q-28 à Q-37.
- **`PLAN.md`** : jalon 6 (§8 bis), 20 tâches en 6 vagues, plus 3 conditionnelles ; J6 après la clôture de J3 ; **J5 passe après J6**.
- **`ARCHITECTURE.md`** : §10, renvoi à la conception (rien n'est construit).
- **`JOURNAL.md`** : index des questions mis à jour (Q-28 à Q-37) ; entrée du 2026-12-04.
- **Changements de contrat à venir** (J6-A1, après validation) : `operatorId` et `roomId`, devise XAF, configuration par portée, protocole client version 8, contrat portefeuille `1.1.0`, contrat de l'API du back-office. Aucun n'est fait aujourd'hui.

## En cours — jalon 3 (passerelle temps réel, bout en bout)

Version `0.3.0` à la clôture du jalon. Protocole client ↔ serveur : **version 6, inchangée**. Contrat portefeuille `1.0.0-draft.2`, inchangé. Schéma de base : inchangé.

### Contrats

**Ouverture du jalon 3 — `@shivala/protocol`, `src/shared/` et `src/internal/` (Awa, J3-A0, 2026-12-02, D-090 à D-094).** Un commit par changement. Changement **incompatible** signalé par ◆.

- **Quatre codes d'alerte (D-080).** `OPERATIONAL_ALERTS` reçoit `STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED` et `ROUND_LEFT_OPEN`, tous `IMMEDIATE` : dix-neuf codes. Aucun code retiré ni renommé. Le service de mises levait déjà les deux du milieu sous ces noms (`BETS_LOCAL_ALERTS`, à vider par Mariam en J3-M1).
- ◆ **Une page de `voidedRounds` est cohérente à elle seule (EC-47 b, D-090).** `voidedRoundsResponseSchema` refuse désormais : une manche deux fois, un ordre autre que `chainIndex` strictement décroissant, plus d'entrées que `totals.roundsVoided`. Mêmes règles que `recentRounds` et que le message `voided.rounds`. Nouveau : `voidedRoundsTotalsSchema` (le schéma des totaux, extrait ; `voidedRoundsResponseSchema.entries` existe toujours). Incompatible pour qui produisait une page incohérente : le service de mises n'en produit pas (page lue par `chain_index` décroissant, totaux lus ensuite).
- **Verrou du moteur actif (D-091, J3-K1).** `REDIS_KEYS.engineActiveLock` (`'shivala:engine:active-lock'`, le nom déjà employé par le moteur). Le verrou et l'époque (`engineEpoch`) ne sont écrits que par le compte Redis du moteur. Six clés au lieu de cinq.
- **Une session entre plusieurs passerelles (D-092, EC-36).** Nouveau fichier `src/internal/gateway-sessions.ts` : canal `REDIS_PUBSUB_CHANNELS.sessions` (`'shivala:pubsub:sessions'`), compteur `REDIS_KEYS.sessionGeneration` (`'shivala:session:generation'`), clé par joueur `sessionOwnerKey(playerId)` (préfixe `SESSION_OWNER_KEY_PREFIX`), `sessionHolderSchema`, signal `gateway.session_opened` (`gatewaySessionOpenedSchema`, `gatewaySessionSignalSchema`), règle `sessionIsReplacedBy`, valeurs de départ `SESSION_HOLDER_DEFAULTS`, exemples. Aucun message client ↔ serveur ne change (`session.replaced` et le code 4001 existaient). Le signal n'est pas un message durable : il n'entre pas dans `INTERNAL_MESSAGE_CATALOG`.
- **Authentification des appels entre nos services (D-093, D-060 point 2).** Nouveau fichier `src/internal/internal-auth.ts` : quatre en-têtes (`INTERNAL_AUTH_HEADERS` : `x-shivala-key-id`, `-timestamp`, `-nonce`, `-signature`), `INTERNAL_AUTH_SCHEME` (`'shivala-internal-v1'`), `buildInternalSigningText` (le texte signé, sept lignes), fenêtre de 30 s, mémoire des nonces de 90 s, secret de 256 bits au moins. Le paquet ne contient aucune cryptographie : la signature HMAC-SHA256 est calculée par l'appelant et vérifiée par l'appelé (J3-Y1, J3-M1).

**Intégration Bet360 simulée — `@shivala/protocol` (Awa, 2026-12-02, D-095 à D-098).** Décision du propriétaire du produit : simuler l'intégration avec un compte de démonstration « Jon Do » (5 000 000 F CFA). Tous les ajouts sont **additifs** ; aucun nom retiré ni renommé. Document : `docs/INTEGRATION-SIMULEE.md`.

- **Session entre passerelles, amendement (D-095, EC-36).** `gateway-sessions.ts` : `judgeHolderReread` et `HOLDER_REREAD_VERDICTS` (`RENEW`, `REWRITE`, `EVICT`, `EVICT_COUNTER_REGRESSED`) — un titulaire relu dans Redis évince toute autre connexion du compte, quelle que soit sa génération ; `nextSessionGeneration` — le compteur se porte au-dessus du titulaire en place ; type `SessionConnectionIdentity`. `sessionIsReplacedBy`, `sessionHolderSchema`, les noms Redis : inchangés.
- **Admission d'un joueur (D-096, D-097).** Nouveau fichier `src/internal/session-admission.ts`, exporté par la racine : `verifiedSessionSchema` / `VerifiedSession`, `displayNameSchema`, `platformSessionIdSchema`, `SESSION_REFUSAL_REASONS`, `SessionVerification`, `sessionMayReplaceHolder` (seconde moitié de EC-36) ; `INTEGRATION_MODE_ENV` (`'BET360_INTEGRATION_MODE'`), `INTEGRATION_MODES`, `resolveIntegrationMode`, `DEVELOPMENT_NODE_ENVS`, `isDevelopmentEnvironment` ; `SIMULATED_SESSION_TOKEN_PREFIX` (`'shsim1'`), `looksLikeSimulatedSessionToken`, `SIMULATION_KEY_ID_PATTERN`, `isSimulationKeyId`, `DEVELOPMENT_SECRET_MARKER`, `isDevelopmentSecret`.
- **Un code d'alerte (D-097).** `OPERATIONAL_ALERTS.SIMULATED_TOKEN_PRESENTED`, `IMMEDIATE` : **vingt codes**.
- **Contrat simulé, entrée à part (D-096 à D-098).** Nouvelle entrée du paquet **`@shivala/protocol/simulated`** (`src/internal/simulated/`), que la racine n'exporte pas : jeton de session simulé (`simulatedSessionTokenClaimsSchema`, `buildSimulatedSessionTokenSigningText`, `assembleSimulatedSessionToken`, `parseUnverifiedSimulatedSessionToken`, `judgeSimulatedSessionTokenTimes`, `toVerifiedSession`, `SIMULATED_SESSION_TOKEN_TIMES`) ; plateforme simulée (`SIMULATED_PLATFORM_API` : `POST /sim/session`, `SIMULATED_PLATFORM_REFUSALS`) ; compte de démonstration (`JON_DO_DEMO_ACCOUNT` : `sim-jon-do`, 5 000 000 XOF ; `demoAccountSchema`) ; clé de développement publiée (`SIMULATED_PLATFORM_DEV_KEY`, **pas un secret**) ; réponses provisoires à P-1, P-2, P-3 (`simulatedIntegrationSettingsSchema`, `SIMULATED_INTEGRATION_DEFAULTS`) ; garde-fous (`listSimulationStartRefusals`) ; jeton de référence (`SIMULATED_SESSION_TOKEN_EXAMPLE`). **Hypothèses de simulation, à confirmer par Bet360.**
- **Contrat portefeuille : inchangé** (`1.0.0-draft.2`, quatorze questions). `WALLET-API.md` ne gagne qu'un renvoi vers `INTEGRATION-SIMULEE.md`.
- **Configuration.** `.env.example` : `BET360_INTEGRATION_MODE=simulated`, `SIM_SESSION_KEY_ID`, `SIM_SESSION_KEY_SECRET` (clé de développement publiée) ; `WALLET_MODE=mock`, qu'aucun code ne lisait, est retiré.

**À la charge du testeur après ces ajouts** (liste exacte au journal, entrée « Awa — intégration Bet360 simulée » du 2026-12-02) : deux essais de `tests/src/contracts/spec-coverage.test.ts` échouent à cause du vingtième code d'alerte ; l'`it.fails` « EC-56 » de `documents.test.ts` reste en échec attendu pour la même raison alors que le README est corrigé.

**À la charge du testeur après les ajouts de J3-A0** (faite le 2026-12-02 par Seydou, J3-S0 ; liste exacte au journal, entrée du 2026-12-02) : cinq essais de `tests/src/contracts/` et une erreur de typage (`secrecy.test.ts`, liste des clés Redis examinées) échouent tant que Seydou n'a pas mis ses listes figées à jour.

### Moteur

- **Reprise après une panne, verrou et secours (Koffi, J3-K1, 2026-12-01 ; relus par D-094).** Un moteur qui démarre invalide la manche laissée en `BETTING` ou `RUNNING` (`ENGINE_FAILOVER`, graine révélée, mises remboursées), mène à `SETTLED` une manche laissée en `CRASHED`, puis ouvre la suivante. Verrou `shivala:engine:active-lock` (3 s, renouvelé chaque seconde) et secours (`createEngineCandidate`). Corrige EC-52 et EC-53 (à confirmer par le testeur). Suites d'essai du moteur isolées (J3-CK1, EC-55).

### Outillage

- `npm run test:integration` lance toujours ses deux passes (`scripts/test-integration.sh`) et échoue si l'une échoue (D-094).

### Défauts connus et limites

- Racine rouge (`npm test` seulement : deux essais) jusqu'à la mise à jour des listes du testeur après le vingtième code d'alerte : voir ci-dessus. La casse de J3-A0 a été reprise par Seydou (J3-S0).
- **L'intégration Bet360 est simulée** (D-096 à D-098) : rien n'est connu du vrai jeton de session ni des réponses de Bet360 à P-1, P-2, P-3. Le contrat simulé n'est mis en œuvre par personne encore (J3-M0, J3-Y1). **Aucune condition de mise en ligne n'est levée.**
- README de `@shivala/protocol` remis à jour (EC-56).
- Un secours qui prend le verrou puis refuse de démarrer peut laisser le jeu sans moteur, sans alerte (D-094 point 5, J3-K2).
- Rien de la session entre passerelles (D-092, D-095) ni de l'authentification interne (D-093) n'est mis en œuvre : contrats seulement.

## 0.2.0 — 2026-12-01 — Moteur, mises, portefeuille simulé, base (jalon 2)

Relecture de clôture du 2026-12-01 (J2-A2, D-078 à D-089). **À la fin de ce jalon, une manche complète se joue entre le moteur, le service de mises, le portefeuille simulé et la base, pilotée par des tests, sans passerelle ni navigateur.** Contrats à la clôture : **protocole version 6** ; contrat portefeuille `1.0.0-draft.2` ; schéma de base : migrations `0001` à `0010`.

Vérifié sur la branche d'intégration (PostgreSQL 16.15 et Redis 7.0.15 locaux) : `typecheck`, `lint`, `build` réussis ; `npm test` 2 279 réussis et 6 échecs attendus avant cette clôture ; `npm run test:integration` 346 réussis et 4 échecs attendus (coordinateur, une exécution). **Rien n'a tourné sous Docker, sur PostgreSQL 17, en HTTPS, contre un portefeuille réel ni en charge.** Voir « Défauts connus et limites » : une panne réelle du moteur en cours de manche n'est pas encore remboursée.

### Contrats

**Clôture du jalon 2 — `@shivala/protocol`, `src/shared/` et `src/internal/` (Awa, 2026-12-01, D-078, D-081).** Ajouts seulement : aucune valeur valide ne cesse de l'être, aucun export n'est retiré ni renommé.

- **Forme d'une entrée de flux (D-078).** Nouveau : `STREAM_PAYLOAD_FIELD` (`'payload'`). Une entrée de `engine-events`, `bets-events` ou `engine-commands` porte ce seul champ, dont la valeur est le message en JSON, dans les deux sens. Les deux services l'écrivaient déjà ainsi.
- **Groupes de consommateurs (D-078).** Nouveaux : `ENGINE_CONSUMER_GROUP` (`'engine'`), `ENGINE_CONSUMER_NAME` (`'active-engine'`), `STREAM_CONSUMER_GROUPS`. `BETS_CONSUMER_GROUP` ne change pas ; son commentaire dit qui crée le groupe, et depuis quelle entrée.
- **Annulation de sûreté après un débit refusé (D-081, EC-50 a).** Nouveaux : `SAFETY_ROLLBACK_DEBIT_OUTCOMES` (`['REFUSED']`), `debitOutcomeIsFollowedByRollback`. **`ROLLBACK_DUTY_BY_DEBIT_OUTCOME` garde ses valeurs** (`REFUSED` : `NEVER`) : aucune annulation n'est due après un refus, une annulation de sûreté est envoyée quand même. `BET_STATUS_TRANSITIONS` ne change pas.
- **Réservés, pas encore au contrat (D-080) :** quatre codes d'alerte — `STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED`, `ROUND_LEFT_OPEN`. Ils entrent dans `OPERATIONAL_ALERTS` à l'ouverture du jalon 3 (J3-A0), avec la mise à jour de la liste figée du testeur ; d'ici là le service de mises lève les deux premiers sous ces noms.
- **Sans changement, par décision :** aucun code d'erreur ajouté (`SLOT_TAKEN` couvre un emplacement que la manche n'offre pas, D-084) ; forme du `requestId` (D-087) ; `playerStateResponseSchema` sans champ `rounds` (D-087).

**Protocole client ↔ serveur version 6 (Yao, J2-Y2), validé par D-087.** ◆ `history.rounds` : chaque manche porte en plus `chainIndex` et `openedAtMs` (obligatoires), ordre strictement décroissant de `chainIndex` ; le schéma est construit sur `archivedRoundViewSchema`. ◆ `parameters.schedule` : `pending` plafonné à 20, et à 4 par clé ; export `SCHEDULE_MAX_PENDING_CHANGES` **retiré**. `parameters.announced` : forme inchangée, décrit comme émis après la validation de l'insertion (D-072). Nouveau : `splitPlayerStateBets(bets, roundId)`. `PROTOCOL.md` : le mot « proposition » retiré, §2.4, §3.5, §5.12, §6.8, §6.13, §8.

**Schéma de base, migrations `0007` à `0010` (Mariam, J2-M3 à J2-M5), acceptées par D-084 et D-085.** Aucune migration appliquée n'est modifiée.

- `0007` — préavis de 24 heures imposé sur les **cinq** clés liées (D-063) ; marque « soumise au moteur » sur une mise, posée une fois, refusée avant un débit réussi et après le départ (D-064) ; une ligne par position d'événement appliquée, événements en conflit conservés (D-065) ; état des gains dont le crédit est refusé et inscription du versement (D-066).
- `0008` — index de `engine_events_applied` par `event_id` (non unique, D-074).
- `0009` — contrainte `bets_payout_within_exposure` : un gain ne dépasse jamais l'exposition comptée pour la mise ; commentaire des statuts de `wallet_tx` corrigé (`REFUSED` = réponse `REFUSED` du portefeuille, et elle seule).
- `0010` — au plus **quatre** changements en attente par clé liée (D-071, EC-46 a) ; ligne `audit_log` écrite par la base à chaque insertion dans `game_config` ; table `game_config_notice_verdicts` (un verdict par changement, ajout seul, D-072) ; **quatre rôles de groupe** `shivala_owner`, `shivala_bets`, `shivala_config`, `shivala_readonly`, droits colonne par colonne, fonctions de déclencheur `SECURITY DEFINER` (D-075, D-085). ◆ Après cette migration, un compte qui n'est membre d'aucun rôle n'a plus aucun droit sur le schéma.

**Contrat portefeuille (`@shivala/wallet-connector`) : `1.0.0-draft.2`, inchangé.** Nouvelle entrée du paquet `@shivala/wallet-connector/simulated` pour le portefeuille simulé ; l'entrée principale le réexporte encore, le temps que `tests/` change ses imports. Le client recoupe le code d'un `ERROR` avec son statut HTTP (EC-50 c).

**Historique du jalon, du plus ancien au plus récent.**

**Décisions d'ouverture du jalon 2 — `@shivala/protocol`, `src/shared/` et `src/internal/` (Awa, 2026-11-28 au soir).** Réponses aux réserves 1 à 5 du testeur (`TEST-REPORT.md` §8) et inscription de deux décisions produit. Aucun message client ↔ serveur ne changeait à cette date (protocole version 3 ; il est en version 6 à la clôture) ; contrat portefeuille `1.0.0-draft.2`, inchangé depuis. Changements **incompatibles** signalés par ◆.

- ◆ **Préavis de 24 heures étendu (D-063, EC-45).** `NOTICE_BOUND_GAME_CONFIG_KEYS` passe de deux à **cinq** clés : `houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`. Nouveaux : `DRAW_PARAMETER_GAME_CONFIG_KEYS`, `NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS`, `noticeBoundChangeSchema` (cinq clés ; `drawParameterChangeSchema` en devient un alias), `noticeBoundLimitsSchema`.
- ◆ **`drawParameterScheduleResponseSchema`** : nouveau champ **obligatoire** `currentLimits` (`maxPayoutPerBet`, `maxBet`, `maxRoundExposure`) ; `changes` accepte les cinq clés. `maxRoundExposure` devient public par cette route, et par elle seule.
- **Événement du moteur à une position déjà appliquée (D-065, EC-43).** Nouveaux : `resolveEngineEvent(curseur, événement, enregistrement)` et `appliedEngineEventSchema` (`seq`, `engineEpoch`, `eventId`). `classifyEngineEvent` ne change pas de signature ni de résultat ; elle est documentée comme règle **de position seulement** : un service n'acquitte plus sur sa seule réponse.
- **Soumission d'une mise (D-064, EC-44).** Nouveaux : `BET_SUBMISSION_WRITE_ORDER` (`DATABASE_MARK`, puis `STREAM_EVENT`), `owesBetPlacedEvent`. La table `ENGINE_EVENT_BET_EFFECTS` ne change pas.
- **Débit rejeté (D-067, EC-50 b).** Nouveaux : `DEBIT_OUTCOMES`, `ROLLBACK_DUTY_BY_DEBIT_OUTCOME`, `debitOutcomeRequiresRollback`. La table des transitions ne change pas ; le déclencheur `DEBIT_UNRESOLVED_AT_CLOSE` couvre désormais aussi un débit rejeté (`ERROR`).
- **Gain dont le crédit est refusé (D-066, Q-20).** Nouveau module `shared/refused-credit.ts` : `REFUSED_CREDIT_PAYOUT_DEADLINE_MS` (24 h), `refusedCreditPayoutDueAtMs`, `REFUSED_CREDIT_PAYOUT_STATUSES`, `refusedCreditSchema`, `refusedCreditsReportSchema`, `isRefusedCreditPayoutOverdue`, `REFUSED_CREDIT_EXAMPLE`.
- ◆ **Trois codes d'alerte nouveaux, quinze en tout** : `CREDIT_REFUSED_PAYOUT_DUE` (immédiate), `REFUSED_CREDIT_PAYOUT_OVERDUE` (seuil), `BET_SUBMISSION_UNANSWERED` (seuil).
- ◆ **`playerStateResponseSchema` (D-068)** : `bets` couvre les **deux manches les plus récentes** enregistrées par le service de mises, quel que soit leur état, et refuse des mises de plus de deux manches (`PLAYER_STATE_ROUNDS`). Aucun champ ne change.
- ◆ **`publicGameConfigSchema` (EC-48)** : refuse `minBet > maxBet` et `maxBet > maxPayoutPerBet`, comme la configuration complète. Ce schéma est celui de `publicConfig` dans `round.betting` et `state.sync` : les mêmes messages, avec des valeurs incohérentes, ne valident plus.
- Commentaires corrigés : `BET_NOT_ACTIVE` (une annulation réussie rejouée répond `ACCEPTED`, D-062) ; `ENGINE_EVENT_GAP` et `ENGINE_SEQUENCE_CONFLICT` (`seq` est global, EC-41 point 7).

**Relecture de la vague 1 — `@shivala/protocol`, `src/shared/` et `src/internal/` (Awa, commencée le 2026-11-28, terminée le 2026-11-30, D-070 à D-077).** Les **versions 4 et 5 du protocole** proposées par Yao (J2-Y1, J2-Y1b) sont **validées** (D-071, D-077). Changements **incompatibles** signalés par ◆.

- ◆ **`archivedRoundViewSchema`** (route `recentRounds`) : deux champs **obligatoires** de plus, `chainIndex` et `openedAtMs` (D-071, EC-46 b, EC-47, annoncé par D-069). `recentRoundsResponseSchema` refuse une manche en double et un ordre autre que `chainIndex` strictement décroissant.
- ◆ **`drawParameterScheduleResponseSchema`** : mêmes champs ; quatre contrôles de plus (D-071, EC-46 a, c, d, e) — annonce au plus tard à `asOfMs`, un seul changement par clé et par instant d'effet, valeur en vigueur égale au dernier changement en vigueur listé, pas plus de changements en attente que la base n'en admet. Une réponse valide avant peut ne plus l'être. Pas de curseur.
- ◆ **`drawParameterScheduleResponseSchema`** refuse aussi `maxBet` > `maxPayoutPerBet` dans `currentLimits` (D-077 ; `parameters.schedule` le refusait déjà).
- ◆ **`playerStateResponseSchema` (D-077)** : `bets` est rendu manche la plus récente d'abord, puis par emplacement ; le schéma refuse deux manches entrelacées. Aucun champ ajouté ; `betViewSchema` ne change pas. La passerelle met dans `previousRoundBets` les mises de la première manche de la liste qui n'est pas celle de l'état public.
- **Préavis** (`shared/draw-parameter-notice.ts`), nouveaux : `NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY` (4), `NOTICE_BOUND_PENDING_CHANGES_MAX` (20), `NOTICE_PUBLICATION_GUARD_MS` (5 000), `earliestPublicationToEngineAtMs`, `mayRoundUseNoticeBoundChange` (D-071) ; `NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS` (5 000), `isAnnouncementCommittedPromptly` (D-072).
- **Statuts d'un mouvement de portefeuille** (`shared/enums.ts`), nouveaux : `WALLET_TX_STATUSES`, `walletTxStatusSchema`, `FINAL_WALLET_TX_STATUSES`, `WALLET_TX_STATUSES_BY_TYPE` (D-070). Mêmes cinq valeurs que la base ; `REFUSED` y est défini comme la réponse `REFUSED` du portefeuille et elle seule.
- **Définitions écrites dans les contrats, sans changement de forme :** `openedAtMs` (`engine.round_opened`, `PublicRoundSnapshot` : heure murale du moteur à l'entrée en `BETTING`, archivée telle quelle, D-071) ; état public d'une manche invalidée (variante `SETTLED` avec `voided: true` dès l'invalidation, D-074) ; `engine.cancel_refused` pour une autre manche : `BETTING_CLOSED` (D-074) ; `playerState` ne lit jamais le portefeuille (D-073).
- Inchangés : `publicGameConfigSchema` (`maxRoundExposure` n'y entre pas, D-071), les événements `engine.*` et `bets.*`, les routes, les codes d'erreur et d'alerte, `drawParameterChangeSchema`, `NOTICE_BOUND_GAME_CONFIG_KEYS`.

**Protocole client ↔ serveur version 5 (Yao, J2-Y1b), validé par D-077.** ◆ `parameters.schedule` : champ obligatoire `currentLimits` (`maxPayoutPerBet`, `maxBet`, `maxRoundExposure`), valeur en vigueur des cinq clés liée au dernier changement appliqué, `maxBet` ≤ `maxPayoutPerBet`. `parameters.announced` : même forme, cinq clés. `state.sync` : même forme, `previousRoundBets` décrit selon D-068. Suite : version 6 (J2-Y2), ci-dessus.

**Protocole client ↔ serveur version 4 (Yao, J2-Y1), validé par D-071.** Nouveaux : `balance.updated`, `state.request`, `parameters.announced`, `parameters.request`, `parameters.schedule`, `voided.request`, `voided.rounds`, codes de fermeture 4002 à 4005 et `WS_CLOSE_CATALOG`. ◆ Modifiés : `round.betting` et `round` de `state.sync` (champ obligatoire `openedAtMs`), `round.voided` (champ obligatoire `reason`), `state.sync` (états impossibles refusés). `currentLimits` est venu avec la version 5.

**Schéma de base (Mariam, J2-M1), accepté avec réserves par D-070.** Migrations `0002` à `0006` : `rounds`, `round_exposure`, `bets`, `bet_status_history`, `wallet_tx`, `wallet_tx_history`, `game_config`, `audit_log`, `engine_event_cursor`, `engine_events_applied`. Unicité de l'emplacement parmi les mises non annulées (D-054) ; plafond par manche tenu par déclencheur et contrainte (D-061) ; préavis de 24 heures imposé par déclencheur **pour deux clés sur cinq** ; curseur des événements du moteur avancé par la seule insertion de l'événement appliqué (D-058, D-065) ; identité et montants immuables, statuts limités aux transitions du protocole (D-027). Livrés depuis par les migrations `0007` à `0010`, ci-dessus : cinq clés et plafond des changements en attente, marque « soumise », rôles, état des gains refusés.

### Ajouté

- **Moteur (`services/engine/`, Koffi).** Machine à états de la manche (J2-K1) ; arbitrage des encaissements manuels, automatiques et d'office, idempotent par `requestId`, où toute décision sort de l'objet scellé qui porte le point d'arrêt (J2-K2) ; adaptateurs Redis et moteur assemblé `createEngineRuntime` : une seule voie d'écriture, atomique et conditionnée à l'époque du moteur, lecture des flux par groupe avec accusé, démarrage qui refuse toute incohérence, battement (J2-K3). Verdict de vérification d'une manche à trois valeurs dans `@shivala/fairness` (J2-K4).
- **Service de mises (`services/bets/`, Mariam).** Placement et annulation : débit avant acceptation, emplacement, `requestId` et plafond par manche arbitrés par la base, règles W-1 à W-6, soumission au moteur en deux écritures ordonnées (J2-M3). Encaissements : événements du moteur appliqués dans l'ordre de leur numéro, gain calculé en un seul endroit (`payout.ts`), recoupement de chaque décision avant tout mouvement, mise `CASHED` et crédit dans la même transaction, file des crédits reconstruite depuis `wallet_tx`, crédit refusé et gains à verser, clôture et invalidation (J2-M4). Configuration du jeu : lecture validée, préavis recontrôlé et verdict rendu une fois, publication au moteur par Redis, refus de démarrer hors développement dans cinq cas (J2-M5). API HTTP interne : six routes.
- **Annulation de sûreté après tout débit refusé** (J2-M5, D-081) et **attente d'une mise visant une manche encore inconnue** (400 ms, D-083).
- **Connecteur et portefeuille simulé (`services/wallet-connector/`, Mariam, J2-M2)** : client HTTP signé, quatre issues par appel, simulateur avec ses pannes (réponse perdue, débit tardif, requête rejouée, réponses croisées).
- **Vérification indépendante (`tests/`, `tools/simulation/`, Seydou, J2-S1, J2-S2)** : neuf fichiers d'essais d'intégration sur le vrai moteur et le vrai service, avec une comptabilité tenue à part ; `npm run simulate:engine -w @shivala/simulation`. Résultats : `docs/TEST-REPORT.md` §9 à §12.
- **`npm run test:integration` (J2-A1, Awa)** : fichiers `*.integration.test.ts`, exclus de `npm test`, une base migrée et une base logique Redis par fichier. **Seconde passe en série** pour les fichiers `*.exclusive.integration.test.ts`, qui agissent sur tout le serveur (`vitest.integration.exclusive.config.ts`, D-088) ; aucun fichier ne porte encore ce nom.
- **`npm run dev:infra:local`** et `dev:infra:local:down` : PostgreSQL et Redis locaux jetables quand Docker est absent ; `track_commit_timestamp = on` dans les deux infrastructures (D-072).
- `docs/RUNBOOK.md`, première version (Mariam, part « mises, portefeuille, base » ; document en cours jusqu'au jalon 5).

### Modifié

- `package.json` racine : version `0.2.0` ; `test:integration` enchaîne les deux passes. `vitest.config.ts` exclut `**/*.integration.test.ts` ; `tsconfig.json` de la racine couvre `scripts/` et les deux configurations d'intégration.
- `docs/DECISIONS.md` : D-063 à D-089 ; la ligne « `debit` / `ERROR` » de D-050 corrigée par D-067, ses lignes « `debit` / `REFUSED` » complétées par D-081 ; D-076 complétée. `docs/ARCHITECTURE.md` : état réel (§9 nouveau), §5.3, §5.5, §5.8 à §5.10, §8.1, §8.9. `docs/GAME-RULES.md`, `docs/CONVENTIONS.md` (§2, §6, §7, §8), `docs/PLAN.md`, `README.md`, README de `@shivala/protocol`.

### Défauts connus et limites

- **Une panne réelle du moteur en cours de manche n'est pas remboursée (EC-52).** Moteur tué en `BETTING` ou en `RUNNING` puis relancé : la manche interrompue n'est jamais invalidée, sa graine jamais révélée, ses mises restent débitées (30 000 F et 25 000 F dans les essais du testeur). SPEC §8 « Pannes » n'est tenu que pour l'abandon décidé par un moteur vivant. Moteur tué en `CRASHED` : l'argent est juste, la manche ne devient jamais `SETTLED` (EC-53). Correction : J3-K1. **À ne pas mettre devant un joueur dans cet état.**
- **Débit appliqué par le portefeuille après son annulation (EC-21).** Le joueur est débité d'une mise qui n'existe pas (5 000 F dans l'essai). Notre côté fait ce qu'il peut (W-1 à W-6) ; le défaut dépend de la réponse de l'équipe du portefeuille Bet360 à la question P-3. Le rapprochement (J3-M2) le détectera, il ne l'empêchera pas.
- **L'annulation de sûreté répare un refus croisé sans le détecter** (D-081) et coûte un appel au portefeuille par mise refusée. Elle reste tant que Q-25 n'a pas de réponse.
- **`npm run test:integration` est instable sur une petite machine (EC-55).** Deux suites du moteur agissent sur tout le serveur Redis ; quelques essais sont sensibles au temps. Le banc du testeur le contourne en attendant un serveur calme. Pendant cette relecture, sur une machine à 2 processeurs : un essai en échec sur 350 à la première exécution (`services/bets`, `event-order`, assertion sur un état pris trop tard), aucun lien avec les changements. Règle écrite et seconde passe livrée ; les fichiers en cause restent à déplacer (J3-CK1).
- **Trois essais du testeur marqués « écart attendu » réussissent parce que l'écart est corrigé** : EC-50 (a) et EC-54, passés en `it` par le coordinateur ; EC-41 (6) (`tests/src/contracts/documents.test.ts`), rendu vert par cette entrée et le README du protocole — **il compte en échec dans `npm test` jusqu'à ce que son auteur le retourne**. Aucun n'a été modifié par celui qui a corrigé.
- **J2-M5 (configuration, préavis, rôles) n'a pas été vérifiée par le testeur** : elle a été livrée après son passage. Ses essais sont ceux de son auteure.
- **Flux Redis et API interne sans authentification** (D-060, J3). **Aucun flux n'est tronqué** (D-079, J5).
- **Durée d'un battement du moteur** : 99e centile sous 0,05 ms avec 10 000 mises, mais jusqu'à 75 ms quand elles ont toutes la même cible (D-086) ; une demande d'encaissement manuelle arrivée dans cet intervalle est horodatée d'autant plus tard.
- **Crochets d'essai dans le code du service de mises** (`clockAdvanceMs`, `beforeEngineEventStep`) : à refuser hors développement avant toute mise en ligne (D-084, J3-M1).
- Doublures du moteur encore exportées par son entrée principale (D-074, J3-K2). Constantes `VERSION` des paquets encore à `0.0.0`.
- Le client du portefeuille n'a jamais tourné en HTTPS ; les réponses du portefeuille ne sont pas authentifiées (D-067, EC-50 d).
- Tous les essais ont tourné sur PostgreSQL 16.15 et Redis 7.0.15 locaux, **jamais sur les images de `docker-compose.yml`** (PostgreSQL 17) : aucun environnement d'agent n'a Docker. Critère reporté au jalon 3, dont il bloque la clôture (D-089).
- Aucun seuil du service de mises n'est mesuré (D-082). Les 10 millions de manches de SPEC §9 ne sont pas simulés (J5-S1) : 2 × 1 000 000 à travers le moteur.

### Décisions

- Décisions produit du 2026-11-28 au soir : **D-063** (préavis étendu à trois limites), **D-066** (gain dont le crédit est refusé : service client sous 24 heures), et la remise de `WALLET-API.md` `1.0.0-draft.2` au décideur pour transmission (**D-069**).
- Décisions techniques d'ouverture : **D-064** (ordre des deux écritures d'une soumission de mise), **D-065** (identité d'un événement à une position appliquée), **D-067** (débit rejeté traité comme une issue inconnue), **D-068** (ambiguïtés du protocole version 3).
- Relecture de la vague 1 : **D-070** (verdicts ; choix de Mariam ; statuts de `wallet_tx`), **D-071** (protocole version 4 ; `openedAtMs` ; préavis vérifiable manche par manche), **D-072** (`track_commit_timestamp`), **D-073** (`playerState` sans appel au portefeuille), **D-074** (réponses au moteur), **D-075** (rôles PostgreSQL), **D-076** (EC-50 a), **D-077** (protocole version 5 ; ordre de `playerState`).
- Relecture de clôture : **D-078** (champ `payload`, groupes de consommateurs — décision du coordinateur), **D-079** (troncature des flux), **D-080** (entrée de flux écartée ; quatre codes d'alerte réservés), **D-081** (annulation de sûreté), **D-082** (seuils de départ), **D-083** (EC-54 : attente côté mises, pas de rejeu par la passerelle), **D-084** (choix de J2-M3 et J2-M4), **D-085** (J2-M5 ; droits réels de `shivala_bets`), **D-086** (moteur : limite de 5 ms, règle de reprise après panne), **D-087** (protocole version 6 ; `requestId`), **D-088** (essais agissant sur tout le serveur ; dépendances de test), **D-089** (verdicts et clôture).

## 0.1.0 — 2026-11-28 — Contrats et tirage (jalon 1)

**État : jalon clos et fusionné dans `main` le 2026-11-28.** Les corrections demandées à la relecture (J1-CY1, J1-CM1, J1-CK1), puis J1-CY2 (Yao) et J1-CS1 (Seydou) sont intégrées ; l'avis du testeur est « oui, sous réserves » (`TEST-REPORT.md` §8). À la clôture : **protocole version 3**, contrat portefeuille **`1.0.0-draft.2`**, 1 585 tests réussis. Les constantes `VERSION` des paquets et l'étiquette git ne sont pas encore posées : chaque constante est dans le dossier de son propriétaire, l'ensemble se fait à la clôture du jalon 2.

Ce que la version contient : tous les contrats (messages client ↔ serveur, échanges entre services, API du portefeuille), la bibliothèque de tirage et sa seconde implémentation indépendante, l'outil de migration. **Aucun service ne tourne encore.**

### Contrats

**Messages client ↔ serveur — `@shivala/protocol`, `src/client/` (J1-Y1, puis J1-CY1 et J1-CY2, Yao). État à la clôture : protocole version 3.**

- Messages de SPEC §5 : `round.betting`, `round.started`, `round.crashed`, `feed.bet`, `feed.cashout`, `bet.place`, `bet.cancel`, `bet.cashout`, `bet.accepted`, `bet.rejected`, `bet.cashed`, `state.sync`. Schémas Valibot, objets stricts, `parseClientMessage` / `parseServerMessage`, catalogues, exemples. Document : `docs/PROTOCOL.md`.
- Ajout à SPEC §5 décidé par le produit (D-039) : `round.betting`, `state.sync` et `history.rounds` portent `houseEdgeBps` et `maxMultiplierCents`.
- Huit messages hors SPEC §5, **validés (D-044)** : `bet.cancelled`, `bet.cancel_rejected`, `bet.cashout_rejected`, `round.voided`, `sync.heartbeat`, `error`, `session.replaced` (fermeture WebSocket 4001), `history.rounds`.
- Unités (D-045) : les champs nommés par SPEC §5 gardent leur nom (`autoCashout`, `multiplier`, `crashPoint`) ; leur valeur est un **entier de centièmes** (2,37x → 237). Aucun nombre à virgule pour un montant ou un multiplicateur.
- **Protocole version 2 (J1-CY1).** `round.betting` et `state.sync` portent `publicConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet` : D-046) ; `state.sync` porte `previousRoundBets` (EC-27) ; dans une mise, `multiplier` et `payout` sont renseignés si et seulement si `status` vaut `CASHED` ; `history.rounds` porte `openRoundId` et refuse la manche en cours ou une manche en double (EC-25). Détail : `PROTOCOL.md` §3.1.
- **Protocole version 3 (J1-CY2).** `bet.cancel`, `bet.cancelled` et `bet.cancel_rejected` n'ont pas de `requestId` : la mise est la clé (D-062). `bets` et `previousRoundBets` de `state.sync` refusent une mise `CANCELLED` et deux mises sur un même emplacement d'une manche (D-054). Détail : `PROTOCOL.md` §3.2.

**Types transverses et contrats internes — `@shivala/protocol`, `src/shared/` et `src/internal/` (J1-A1, Awa).**

- `src/shared/` : types de base, énumérations, codes d'erreur, tables de transitions, dérivation des `txId`, seize clés typées de `game_config`, fonction `validate`. `src/internal/` : événements moteur ↔ mises, commande passerelle → moteur, API HTTP interne passerelle → mises, état public de la manche, enveloppe de diffusion, noms des canaux Redis. Description : `docs/ARCHITECTURE.md` §8.
- La clé de configuration `maxMultiplier` s'appelle `maxMultiplierCents` (centièmes). Nouvelle clé technique `betIntakeGuardMs`.
- **Marge en points de base (D-040).** La clé `houseEdge` (0,03) est **remplacée** par `houseEdgeBps` (entier, 300). Nouveaux schémas `houseEdgeBpsSchema`, `maxMultiplierCentsSchema` (au moins 101), constantes `MAX_HOUSE_EDGE_BPS`, `MIN_MAX_MULTIPLIER_CENTS`. `src/client/` réutilise désormais `houseEdgeBpsSchema` de `src/shared/` au lieu de le redéfinir (correction d'intégration).
- **Paramètres du tirage publiés avec la manche (D-039).** `roundDrawParametersSchema` ; `PublicRoundSnapshot` porte `houseEdgeBps` et `maxMultiplierCents`, obligatoires, dans ses quatre variantes.
- `publicSaltSchema` : forme du sel public d'une chaîne (1 à 256 caractères ASCII imprimables, sans espace : D-041).
- **Configuration publique de la manche (D-046), ajoutée à la clôture.** `publicGameConfigSchema`, `PUBLIC_GAME_CONFIG_KEYS`, `toPublicGameConfig` : `growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet`. `PublicRoundSnapshot` porte `publicConfig`, **obligatoire**, dans ses quatre variantes : changement incompatible pour qui construisait un instantané à la main.
- **Historique des manches (D-047), ajouté à la clôture.** Quatrième route de l'API interne des mises : `BETS_INTERNAL_API.recentRounds` (`POST /internal/v1/rounds/recent`), `recentRoundsRequestSchema`, `recentRoundsResponseSchema`, `archivedRoundViewSchema`, `RECENT_ROUNDS_MAX` (50), exemple `ARCHIVED_ROUND_EXAMPLE`.

**Décisions de clôture du 2026-11-28 au soir — `@shivala/protocol`, `src/shared/` et `src/internal/` (J1-A3, Awa).** Changements **incompatibles** pour qui construisait ces objets à la main ; aucun service ne les utilise encore.

- **Événements du moteur : époque et numéro d'ordre (D-058, D-059).** Les dix événements `engine.*` exigent deux champs nouveaux : `engineEpoch` (entier ≥ 1) et `seq` (entier ≥ 1, continu). Nouveau module `event-order.ts` : `engineEpochSchema`, `engineEventSeqSchema`, `engineEventCursorSchema`, `INITIAL_ENGINE_EVENT_CURSOR`, `classifyEngineEvent` (`APPLY`, `DUPLICATE`, `EARLY`, `STALE`, `CONFLICT`), `BET_ORDERING_STATES`, `BET_AFFECTING_ENGINE_EVENT_TYPES`, `ENGINE_EVENT_BET_EFFECTS`. Nouvelles clés Redis `REDIS_KEYS.engineEpoch` et `REDIS_KEYS.engineEventCursor`. **La règle de « tolérance au désordre » d'`ARCHITECTURE.md` §8.2 est supprimée** et remplacée par le §8.9.
- **Emplacement d'une mise (D-054).** `SLOT_HOLDING_BET_STATUSES`, `SLOT_RELEASING_BET_STATUSES`, `holdsSlot` : seul `CANCELLED` libère l'emplacement. Conséquence pour le schéma de base (J2-M1) : unicité (`round_id`, `player_id`, `slot`) parmi les mises non `CANCELLED`.
- **Préavis de 24 heures (D-055).** Nouveau module `draw-parameter-notice.ts` : `DRAW_PARAMETER_NOTICE_MS`, `NOTICE_BOUND_GAME_CONFIG_KEYS`, `isNoticeBoundGameConfigKey`, `earliestEffectiveAtMs`, `satisfiesDrawParameterNotice`, `drawParameterChangeSchema`.
- **API interne des mises : deux routes nouvelles, six en tout.** `BETS_INTERNAL_API.voidedRounds` (`POST /internal/v1/rounds/voided`, journal public des manches invalidées, D-056) : `voidedRoundsRequestSchema`, `voidedRoundsResponseSchema`, `voidedRoundViewSchema`, `VOIDED_ROUNDS_PAGE_MAX`. `BETS_INTERNAL_API.drawParameterSchedule` (`POST /internal/v1/config/draw-parameters`, D-055) : `drawParameterScheduleRequestSchema`, `drawParameterScheduleResponseSchema`, `DRAW_PARAMETER_SCHEDULE_MAX`.
- **`playerStateResponseSchema` plus strict (D-054, D-062).** `bets` ne contient que des mises qui occupent un emplacement (aucune `CANCELLED`), au plus une par manche et par emplacement ; il couvre la manche en cours et la dernière manche terminée.
- **Codes d'alerte d'exploitation.** Nouveau module `alerts.ts` : `OPERATIONAL_ALERTS`, `OPERATIONAL_ALERT_CODES`, `operationalAlertCodeSchema` (douze codes, dont `DEBIT_CANCELLED_UNRESOLVED`, `ROUND_VOIDED`, `ENGINE_DECISION_REJECTED`).
- Exemples ajoutés : `VOIDED_ROUND_EXAMPLE`, `ENGINE_EVENT_CURSOR_EXAMPLE`, quatre entrées de `BETS_API_EXAMPLES` ; les dix exemples d'événements du moteur portent `engineEpoch` et `seq`.
- **Aucun message client ↔ serveur ne change dans cette livraison.** Les messages que ces décisions demandent (annonce des changements de paramètres, journal des manches invalidées, motif dans `round.voided`) sont à proposer par Yao (J2-Y1).

**API du portefeuille — `@shivala/wallet-connector`, `src/contract/` (J1-M1, puis J1-CM1, Mariam). État à la clôture : contrat `1.0.0-draft.2`.**

- Requêtes et réponses des cinq appels de SPEC §6, codes de refus et de requête rejetée, interface `WalletClient` (issues `OK`, `REFUSED`, `ERROR`, `UNKNOWN`), signature HMAC-SHA256 (`signWalletRequest`, `verifyWalletSignature`), délais de départ, exemples. Document à remettre à l'équipe portefeuille Bet360 : `docs/WALLET-API.md`, avec douze questions (P-1 à P-12).
- Précisions apportées à SPEC §6, validées (D-048) : refus métier en `200` ; `balance` dans les réponses aux mouvements ; `rollback` avec son propre `txId` et `originalTxId` ; codes propres au portefeuille.
- **Contrat `1.0.0-draft.2` (J1-CM1).** Les réponses du portefeuille ignorent un champ inconnu au lieu de le refuser, et une réponse illisible ou qui ne reprend pas le `txId` de la requête est une issue inconnue, jamais un succès (D-049) ; `rollback` porte `playerId` (D-048) ; `debit` peut être refusé `DEBIT_ROLLED_BACK` (D-051). Liste complète : `WALLET-API.md`, historique des versions.
- **Transmission (D-057, D-069).** Le contrat a été transmis à l'équipe du portefeuille Bet360 le 2026-11-28 ; c'est la version `1.0.0-draft.2` qui a été remise au décideur produit pour cette transmission. Les réponses sont attendues, P-3 en tête.

### Ajouté

- Dépendance `valibot` (schémas de validation) dans `@shivala/protocol` et `@shivala/wallet-connector` (D-018).
- **`@shivala/fairness` (J1-K1, J1-K2, J1-K3, Koffi).** Calcul du point d'arrêt en arithmétique entière exacte (`computeCrashPoint(seed, publicSalt, houseEdgeBps, maxMultiplierCents)`, résultat en centièmes), vérification d'une manche et d'un maillon de chaîne (`verifyRound`, `verifyChainLink`), chaîne de graines à points de reprise (`buildSeedChain`), courbe du multiplicateur et son inverse (`multiplierCentsAt`, `elapsedMsToReach`), SHA-256 et HMAC sans dépendance pour le navigateur, point d'entrée `@shivala/fairness/node`, outil `npm run verify-round -w @shivala/fairness`, vecteurs figés `packages/fairness/vectors/*.json`. Document `docs/FAIRNESS.md`, dont le §6 est le texte normatif du calcul (D-040).
- **`@shivala/db` (J1-M2, Mariam).** Outil de migration : `postgres-migrations` 5.3.0 derrière une surcouche (`npm run migrate -w @shivala/db`, `npm run migrate:status -w @shivala/db`), nommage strict `NNNN_nom.sql`, refus si une migration appliquée a été modifiée ou supprimée. Migration de contrôle `0001_migration-control.sql` (base en UTF8 exigée, aucune table métier). Dépendances `pg` et `postgres-migrations`.
- **`@shivala/tests` (J1-S1, Seydou).** Seconde implémentation indépendante du tirage (oracle exact), 62 vecteurs figés recalculés par un script Python, comparaison avec `@shivala/fairness` : **aucun écart** sur plus de 5,5 millions de comparaisons, dont toutes les frontières de centième de 1,01x à 1 000,00x pour huit marges. `docs/TEST-REPORT.md` : matrice des règles critiques, écarts EC-01 à EC-20.
- **`@shivala/simulation` (J1-S3, Seydou).** Simulateur de RTP en ligne de commande (`npm run simulate -w @shivala/simulation`), sources `reference` (oracle) et `fairness`, option `--cross-check`.

### Modifié

- `README.md` de la racine : décrit l'état réel à la clôture du jalon 1 (il décrivait encore le jalon 0).
- `docs/ARCHITECTURE.md` : §8.2 (ordre), §8.3, §8.4, §8.5, §8.7, nouveau §8.9 « Ordre d'application des événements du moteur » ; `docs/GAME-RULES.md` : emplacement libéré, préavis, journal public ; `docs/PLAN.md` : tâches J1-A3, J1-CS1, J1-CY2, vingt et une fiches complétées (« Ajout J1-A3 »).

- Ordre des espaces de travail à la racine : `tests` est compilé avant `tools/simulation`, qui en dépend (D-042, EC-16). `package-lock.json` suit.
- `.gitignore` : le motif des artefacts de chaîne de graines est restreint à `*.seed` et `seed-chain*.json|.bin|.txt` ; un fichier source `seed-chain.ts` n'est plus ignoré.
- `docs/CONVENTIONS.md` : objets stricts pour nos contrats et pour ce que nous émettons, champs inconnus ignorés dans les réponses d'un système extérieur (D-049) ; noms de SPEC §5 conservés dans les messages client (D-045) ; `npm run build` ajouté aux vérifications avant de rendre une tâche.

### Corrigé

- La comparaison des deux implémentations du tirage échouait sur quatre tests (le raccord passait la marge en fraction à une fonction qui attend des points de base). Raccord réécrit par Seydou : `npm test` passe en entier.

### Défauts connus et limites

- Les tests de `tests/src/contracts/` qui figeaient des listes étendues par J1-A2 et J1-A3 ont été réexaminés par leur auteur (J1-CS1) : la suite était verte à la clôture (1 585 réussis, 12 écarts attendus, 28 à faire).
- **Un débit arrivé au portefeuille après son annulation** peut prélever un joueur pour une mise qui n'existe pas si le portefeuille réel ne l'empêche pas (question P-3, sans réponse). Le comportement d'attente du jeu est fixé (D-057) ; le point bloque la mise en ligne.
- La règle d'ordre des événements du moteur (D-058) est prouvée sur un modèle, pas sur du code de service : il n'en existe pas encore.

- `npm run verify-round` sans `--crash-point` concluait « manche vérifiée » sur le seul chaînage (EC-20) : corrigé avant la clôture (D-052, J2-K4 faite par avance ; verdict `VERIFIED`, `CHAIN_ONLY`, `FAILED`). Reste EC-51 : l'outil sort avec le code 0 si un argument vaut `-h`.
- `docs/FAIRNESS.md` était en retard sur D-039, D-020, D-022, D-041 et D-043 (EC-19) : corrigé par J1-CK1 avant la clôture. Le calcul et son §6 n'étaient pas en cause.
- Un joueur resté connecté n'apprend ni son solde après un crédit ou un remboursement, ni le statut de ses mises après une manche invalidée : le protocole ne le prévoit qu'à la reconnexion. Proposition attendue : J2-Y1.
- `npm run migrate` n'a pas été exécuté sur l'image PostgreSQL 17 du dépôt (vérifié sur un PostgreSQL 16.15 local seulement). Rejoué en test d'intégration par J2-A1, toujours sur PostgreSQL 16 : voir la version 0.2.0.
- Rien n'a été exécuté contre un vrai Redis, un vrai WebSocket, un navigateur ou le portefeuille réel : il n'y a pas encore de service.

### Décisions

- Réponses du décideur produit du 2026-11-28 inscrites au registre : D-013 et D-016 confirmées, D-019 à D-033 et D-038 ajoutées ; règles R-1 à R-7 et R-11 passées dans `docs/GAME-RULES.md` §6.2. Décisions techniques D-018, D-034 à D-037 ; D-014 et D-017 confirmées.
- Décision produit **D-039** (2026-11-28) : la marge et le multiplicateur maximal d'une manche sont publiés dans `round.betting` avant l'ouverture des mises.
- Décisions techniques **D-040** (calcul exact du tirage, `FAIRNESS.md` §6 normatif, unités ; complétée à la clôture : preuve constatée, EC-17), **D-041** (bornes des paramètres, casse de la graine, forme du sel), **D-042** (`tools/simulation` dépend de `tests`), **D-043** (longueur de la chaîne : 10 000 000). **D-005** complétée : outil de migration et base en UTF8.
- Décisions techniques de la relecture de clôture (J1-A2) : **D-044** (huit messages hors SPEC §5 validés), **D-045** (noms de SPEC §5, centièmes entiers), **D-046** (configuration publique de la manche), **D-047** (source de l'historique), **D-048** (précisions au contrat portefeuille), **D-049** (réponses du portefeuille tolérantes aux champs inconnus), **D-050** (refus du portefeuille → codes du joueur), **D-051** (annulation d'un débit inconnu, portefeuille simulé), **D-052** (« manche vérifiée »), **D-053** (qui construit chaque message serveur → client).

## 0.0.0 — 2026-11-28 — Fondations (jalon 0)

### Ajouté

- Monorepo npm workspaces, dix espaces de travail `@shivala/*` : `protocol`, `fairness`, `db`, `wallet-connector`, `bets`, `engine`, `gateway`, `game-client`, `simulation`, `tests`. Chacun ne contient qu'une constante de version et un test trivial.
- Configuration commune : TypeScript strict, ESLint, Vitest, `.editorconfig`, `.nvmrc` (Node 22), `.gitignore`, `.env.example` (valeurs fictives), `docker-compose.yml` (PostgreSQL et Redis de développement).
- Documentation : `README.md`, `docs/SPEC.md`, `docs/TEAM.md`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/DECISIONS.md` (D-001 à D-017), `docs/GAME-RULES.md`, `docs/PLAN.md`, `docs/JOURNAL.md`.

### Contrats

- Aucun contrat n'est encore défini. Ils arrivent au jalon 1 (J1-A1, J1-Y1, J1-M1).

### Non inclus

- Aucune logique métier, aucun service exécutable.
