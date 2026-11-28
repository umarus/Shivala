# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## 0.1.0 — préparée le 2026-11-28, non publiée — Contrats et tirage (jalon 1)

**État : version préparée.** Elle sera publiée (numéros de version des paquets, étiquette) à la clôture du jalon 1 : quand les trois corrections demandées à la relecture (J1-CY1, J1-CM1, J1-CK1) seront intégrées, puis J1-CY2 (Yao) et J1-CS1 (Seydou). La vérification des contrats (J1-S2) est rendue ; chacun de ses 22 écarts a une réponse (journal, entrée « Awa — J1-A3 »). Les constantes `VERSION` des paquets valent encore `0.0.0`.

Ce que la version contient : tous les contrats (messages client ↔ serveur, échanges entre services, API du portefeuille), la bibliothèque de tirage et sa seconde implémentation indépendante, l'outil de migration. **Aucun service ne tourne encore.**

### Contrats

**Messages client ↔ serveur — `@shivala/protocol`, `src/client/`, protocole version 1 (J1-Y1, Yao).**

- Messages de SPEC §5 : `round.betting`, `round.started`, `round.crashed`, `feed.bet`, `feed.cashout`, `bet.place`, `bet.cancel`, `bet.cashout`, `bet.accepted`, `bet.rejected`, `bet.cashed`, `state.sync`. Schémas Valibot, objets stricts, `parseClientMessage` / `parseServerMessage`, catalogues, exemples. Document : `docs/PROTOCOL.md`.
- Ajout à SPEC §5 décidé par le produit (D-039) : `round.betting`, `state.sync` et `history.rounds` portent `houseEdgeBps` et `maxMultiplierCents`.
- Huit messages hors SPEC §5, **validés (D-044)** : `bet.cancelled`, `bet.cancel_rejected`, `bet.cashout_rejected`, `round.voided`, `sync.heartbeat`, `error`, `session.replaced` (fermeture WebSocket 4001), `history.rounds`.
- Unités (D-045) : les champs nommés par SPEC §5 gardent leur nom (`autoCashout`, `multiplier`, `crashPoint`) ; leur valeur est un **entier de centièmes** (2,37x → 237). Aucun nombre à virgule pour un montant ou un multiplicateur.
- **Changement annoncé, pas encore fait (J1-CY1) :** `round.betting` et `state.sync` porteront `publicConfig` (D-046), ce qui fera passer le protocole à la **version 2**. Qui écrit du code contre la version 1 doit s'y attendre.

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

**API du portefeuille — `@shivala/wallet-connector`, `src/contract/`, contrat `1.0.0-draft.1` (J1-M1, Mariam).**

- Requêtes et réponses des cinq appels de SPEC §6, codes de refus et de requête rejetée, interface `WalletClient` (issues `OK`, `REFUSED`, `ERROR`, `UNKNOWN`), signature HMAC-SHA256 (`signWalletRequest`, `verifyWalletSignature`), délais de départ, exemples. Document à remettre à l'équipe portefeuille Bet360 : `docs/WALLET-API.md`, avec douze questions (P-1 à P-12).
- Précisions apportées à SPEC §6, validées (D-048) : refus métier en `200` ; `balance` dans les réponses aux mouvements ; `rollback` avec son propre `txId` et `originalTxId` ; codes propres au portefeuille.
- **Transmis à l'équipe du portefeuille Bet360 le 2026-11-28** (décision produit, D-057) ; ses réponses sont attendues, P-3 en tête.
- **Changements annoncés, pas encore faits (J1-CM1, contrat `1.0.0-draft.2`) :** les réponses du portefeuille ignoreront un champ inconnu au lieu de le refuser (D-049) ; `rollback` portera `playerId` (D-048) ; `debit` pourra être refusé `DEBIT_ROLLED_BACK` (D-051).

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

- **Quatre tests de `tests/src/contracts/` échouent** tant que J1-CS1 n'est pas faite : ils figent des listes de champs et de routes que J1-A2 et J1-A3 ont étendues (`publicConfig`, `recentRounds`, `voidedRounds`, `drawParameterSchedule`, `engineEpoch`, `seq`). Leur auteur les réexamine ; personne d'autre ne les modifie.
- **Un débit arrivé au portefeuille après son annulation** peut prélever un joueur pour une mise qui n'existe pas si le portefeuille réel ne l'empêche pas (question P-3, sans réponse). Le comportement d'attente du jeu est fixé (D-057) ; le point bloque la mise en ligne.
- La règle d'ordre des événements du moteur (D-058) est prouvée sur un modèle, pas sur du code de service : il n'en existe pas encore.

- `npm run verify-round` sans `--crash-point` conclut « manche vérifiée » sur le seul chaînage, même avec une marge fausse (EC-20). Règle fixée par D-052 ; correction : J2-K4.
- `docs/FAIRNESS.md` est en retard sur D-039, D-020, D-022, D-041 et D-043 (EC-19). Correction : J1-CK1. Le calcul et son §6 ne sont pas en cause.
- Un joueur resté connecté n'apprend ni son solde après un crédit ou un remboursement, ni le statut de ses mises après une manche invalidée : le protocole version 1 ne le prévoit qu'à la reconnexion. Proposition attendue : J2-Y1.
- `npm run migrate` n'a pas été exécuté sur l'image PostgreSQL 17 du dépôt (vérifié sur un PostgreSQL 16.15 local seulement). À refaire avec J2-A1.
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
