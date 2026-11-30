# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## 0.2.0 — en préparation — Moteur, mises, portefeuille simulé, base (jalon 2)

**État : en cours.** Le jalon 2 a démarré le 2026-11-28 au soir. Cette entrée s'allonge à chaque tâche intégrée ; elle sera datée à la clôture (J2-A2).

### Contrats

**Décisions d'ouverture du jalon 2 — `@shivala/protocol`, `src/shared/` et `src/internal/` (Awa, 2026-11-28 au soir).** Réponses aux réserves 1 à 5 du testeur (`TEST-REPORT.md` §8) et inscription de deux décisions produit. Aucun message client ↔ serveur ne change : le **protocole reste en version 3**, le contrat portefeuille en `1.0.0-draft.2`. Changements **incompatibles** signalés par ◆.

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

**Protocole client ↔ serveur version 5 (Yao, J2-Y1b), validé par D-077.** ◆ `parameters.schedule` : champ obligatoire `currentLimits` (`maxPayoutPerBet`, `maxBet`, `maxRoundExposure`), valeur en vigueur des cinq clés liée au dernier changement appliqué, `maxBet` ≤ `maxPayoutPerBet`. `parameters.announced` : même forme, cinq clés. `state.sync` : même forme, `previousRoundBets` décrit selon D-068. À venir, version 6 (J2-Y2) : `chainIndex` et `openedAtMs` dans `history.rounds`.

**Protocole client ↔ serveur version 4 (Yao, J2-Y1), validé par D-071.** Nouveaux : `balance.updated`, `state.request`, `parameters.announced`, `parameters.request`, `parameters.schedule`, `voided.request`, `voided.rounds`, codes de fermeture 4002 à 4005 et `WS_CLOSE_CATALOG`. ◆ Modifiés : `round.betting` et `round` de `state.sync` (champ obligatoire `openedAtMs`), `round.voided` (champ obligatoire `reason`), `state.sync` (états impossibles refusés). `currentLimits` est venu avec la version 5.

**Schéma de base (Mariam, J2-M1), accepté avec réserves par D-070.** Migrations `0002` à `0006` : `rounds`, `round_exposure`, `bets`, `bet_status_history`, `wallet_tx`, `wallet_tx_history`, `game_config`, `audit_log`, `engine_event_cursor`, `engine_events_applied`. Unicité de l'emplacement parmi les mises non annulées (D-054) ; plafond par manche tenu par déclencheur et contrainte (D-061) ; préavis de 24 heures imposé par déclencheur **pour deux clés sur cinq** ; curseur des événements du moteur avancé par la seule insertion de l'événement appliqué (D-058, D-065) ; identité et montants immuables, statuts limités aux transitions du protocole (D-027). À venir par migration : cinq clés et plafond des changements en attente, marque « soumise », rôles (D-075), état des gains à verser (D-066).

### Ajouté

- **Machine à états de la manche (J2-K1, Koffi)**, `services/engine/` : cycle complet, tirage en une seule fonction, secret scellé jusqu'à l'arrêt, manche invalidée. **Sans arbitrage des encaissements (J2-K2) : à ne brancher sur rien.**
- **Connecteur portefeuille et portefeuille simulé (J2-M2, Mariam)**, `services/wallet-connector/` : client HTTP signé, quatre issues par appel, simulateur avec ses pannes (réponse perdue, débit tardif, requête rejouée, réponses croisées).
- `track_commit_timestamp = on` dans `docker-compose.yml` et `scripts/dev-infra-local.sh` (D-072).
- **`npm run test:integration` (J2-A1, Awa).** Fichiers `*.integration.test.ts`, exclus de `npm test` ; configuration `vitest.integration.config.ts` ; préparation dans `scripts/integration/` (contrôle de PostgreSQL et de Redis avec message explicite, une base migrée et une base logique Redis par fichier de test). Dix tests de contrôle, dont le critère resté ouvert de J1-M2 (`applyMigrations` deux fois, deux lancements simultanés, fichier appliqué modifié).
- **`npm run dev:infra:local` et `npm run dev:infra:local:down`** (`scripts/dev-infra-local.sh`) : PostgreSQL et Redis locaux jetables quand Docker est absent, mêmes identifiants que `docker-compose.yml`.
- Dépendances de développement à la racine : `pg`, `@types/pg`, `ioredis` (versions déjà présentes dans le fichier de verrouillage, utilisées par `scripts/integration/`).

### Modifié

- `vitest.config.ts` exclut `**/*.integration.test.ts` ; `tsconfig.json` de la racine couvre `scripts/` et `vitest.integration.config.ts`.
- `docs/DECISIONS.md` : D-063 à D-069 ; **la ligne « `debit` / `ERROR` » de D-050 est corrigée** (D-067). `docs/ARCHITECTURE.md` : §5.6, §5.9, §8.1 à §8.3, §8.7, §8.9. `docs/GAME-RULES.md`, `docs/CONVENTIONS.md` §8, `docs/PLAN.md`, `README.md`.

### Défauts connus et limites

- **État de la branche d'intégration au 2026-11-30 : le dépôt entier ne compile pas.** `services/engine` n'émet ni `openedAtMs` (`round.betting`) ni `reason` (`round.voided`) : réparé par Koffi sur sa branche, pas encore intégré. `@shivala/protocol` est vert (1 135 tests). **42 tests de `tests/src/contracts/` échouent**, dont 38 avant cette relecture (listes figées, versions 4 et 5) et **quatre de plus** depuis D-071 (liste : `docs/JOURNAL.md`, entrée « Awa — relecture de la vague 1 de J2 ») ; leur auteur les réexamine, personne d'autre ne les modifie.
- **Le préavis n'est imposé par la base que pour deux clés sur cinq** tant que la migration suivante de Mariam n'est pas livrée (D-063, D-070).
- **EC-50 (a) ouvert (D-076) :** un refus du portefeuille ne répète pas le `txId` ; un refus croisé serait lu comme le refus d'un débit appliqué. Condition de mise en ligne.
- Le client du portefeuille n'a jamais tourné en HTTPS ; les réponses du portefeuille ne sont pas authentifiées (D-067).
- Tous les essais contre PostgreSQL tournent avec un rôle super-utilisateur : les rôles restreints de D-075 n'existent pas encore.
- **Six tests de `tests/src/contracts/` échouent** depuis ces changements : trois figent des listes que les décisions étendent (clés liées par le préavis, champs de `drawParameterSchedule`, codes d'alerte), trois sont des écarts attendus qui sont fermés (EC-45, EC-41 point 6, EC-48). Leur auteur les réexamine ; personne d'autre ne les modifie. Détail : `docs/JOURNAL.md`, entrée « Awa — J2-A1 ».
- Les tests d'intégration ont été exécutés sur PostgreSQL 16.15 et Redis 7.0.15 locaux, **pas sur les images de `docker-compose.yml`** (PostgreSQL 17) : il n'y a pas de Docker dans l'environnement des agents.
- La révision du contrat de `drawParameterSchedule` et de l'historique annoncée par D-069 est faite côté contrats internes (D-071, sans curseur) ; `history.rounds` ne porte pas encore `chainIndex` ni `openedAtMs` (version 6, J2-Y2).

### Décisions

- Décisions produit du 2026-11-28 au soir : **D-063** (préavis étendu à trois limites), **D-066** (gain dont le crédit est refusé : service client sous 24 heures), et la remise de `WALLET-API.md` `1.0.0-draft.2` au décideur pour transmission (**D-069**).
- Relecture de la vague 1 (Awa) : **D-070** (verdicts ; choix de Mariam ; statuts de `wallet_tx`), **D-071** (protocole version 4 validé ; `openedAtMs` ; préavis vérifiable manche par manche ; `maxRoundExposure` hors de `publicConfig`), **D-072** (`track_commit_timestamp`), **D-073** (`playerState` sans appel au portefeuille), **D-074** (réponses au moteur), **D-075** (rôles PostgreSQL), **D-076** (EC-50 a), **D-077** (protocole version 5 validé ; ordre des deux manches de `playerState` ; limites en vigueur cohérentes).
- Décisions techniques : **D-064** (ordre des deux écritures d'une soumission de mise), **D-065** (identité d'un événement à une position appliquée ; toutes les positions gardées), **D-067** (débit rejeté traité comme une issue inconnue), **D-068** (réponses aux trois ambiguïtés du protocole version 3), **D-069** (réponses aux écarts EC-46 à EC-51).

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
