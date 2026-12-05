# @shivala/db — base de données

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §7, §1.

## Rôle

Schéma et migrations PostgreSQL : `rounds`, `bets`, `wallet_tx`, `game_config`, `audit_log`.

## État

| Tâche | Contenu | État |
| --- | --- | --- |
| J1-M2 | Outil de migration, commandes, migration de contrôle | Fait |
| J2-M1 | Tables métier de SPEC §7 et ce que les décisions de clôture y ajoutent (migrations `0002` à `0006`), requêtes de référence, jeu de données de développement | Fait |
| J2-M1, ajout J2-A1 | Décisions d'ouverture du jalon 2 : préavis sur cinq clés (D-063), marque « soumise au moteur » (D-064), événements en conflit conservés (D-065), état des gains dont le crédit est refusé (D-066) — migration `0007` | Fait |
| J2-M3 | Index de recherche d'un événement appliqué par son `eventId` — migration `0008` | Fait |
| J2-M4 | Garde « gain ≤ exposition » sur `bets` ; commentaire corrigé des statuts de `wallet_tx` (D-070) — migration `0009` | Fait |
| J2-M5 | Plafond de quatre changements en attente par clé liée (EC-46 a), trace de chaque insertion dans `audit_log`, verdicts du recontrôle du préavis (D-072), quatre rôles dont un seul propriétaire (D-075) — migration `0010` | Fait |
| J6-M1 | Schéma multi-opérateurs (opérateurs, salles, argent en unités mineures avec sa devise, exposition par (manche, opérateur), configuration par portée, joueurs) — migration `0012` ; tables du back-office, journal d'audit chaîné, rôle `shivala_backoffice` et sécurité au niveau des lignes — migration `0013` | Fait |

## Schéma (J2-M1)

Les fichiers SQL de `migrations/` font foi ; chaque contrainte y est commentée avec la décision qui la demande.

| Migration | Tables | Ce que la base garantit elle-même |
| --- | --- | --- |
| `0002_create-rounds.sql` | `rounds`, `round_exposure` | `seed` et `crash_point` nuls tant que la manche n'est ni arrêtée ni invalidée ; graine révélée contrôlée contre l'empreinte (SHA-256 des 32 octets) ; `house_edge_bps` et `max_multiplier_cents` archivés, égaux à ceux de `config`, immuables (D-039) ; états limités à `ROUND_STATE_TRANSITIONS` ; marqueur `voided` avec motif, état et date d'invalidation (D-037, D-056) ; `chain_index` et `seed_hash` uniques ; compteur d'exposition plafonné par un `CHECK` (D-061) |
| `0003_create-bets.sql` | `bets`, `bet_status_history` | Unicité de (`round_id`, `player_id`, `slot`) **parmi les lignes non `CANCELLED`** (index partiel, D-054) ; `request_id` unique ; montants `BIGINT` > 0 ; gain ≤ `floor(amount × cashout_multiplier / 100)` ; identité et montants immuables ; statut limité à `BET_STATUS_TRANSITIONS`, chaque changement tracé par déclencheur (D-027) ; exposition ajoutée à l'insertion, retirée au passage à `CANCELLED`, dans la transaction de la mise |
| `0004_create-wallet-tx.sql` | `wallet_tx`, `wallet_tx_history` | `tx_id` unique et égal à `<bet_id>:<type>` (D-034) ; montant > 0 et immuable ; cinq statuts ; un statut définitif ne change plus ; un débit `UNRESOLVED` n'est jamais rejoué (D-057) ; `attempts` ne diminue pas ; chaque changement tracé ; à la validation de la transaction, un mouvement concorde avec sa mise (débit et annulation = mise ; annulation seulement si `CANCELLED` ou `REFUNDED` ; crédit seulement si `CASHED`, égal au gain) |
| `0005_create-game-config-and-audit-log.sql` | `game_config`, `audit_log` | Ajout seul : `UPDATE`, `DELETE` et `TRUNCATE` refusés ; `created_at` fixé par la base ; préavis de 24 heures pour `houseEdgeBps` et `maxMultiplierCents`, sauf première ligne de la clé (D-055) ; pas deux lignes d'une clé au même `valid_from` |
| `0006_create-engine-event-ledger.sql` | `engine_event_cursor`, `engine_events_applied` | Une seule ligne de curseur ; elle n'avance que par l'insertion d'un événement appliqué, de `seq` = curseur + 1 et d'époque non inférieure (D-058, D-059) ; mémoire de chaque position (`seq`, `event_id`, époque), événement entier obligatoire pour une anomalie ou un gain en litige |
| `0007_opening-decisions-of-milestone-2.sql` | `engine_event_conflicts`, `refused_credits`, `refused_credit_payouts` ; colonnes `bets.submitted_at`, `bets.submission_last_sent_at` | Préavis de 24 heures étendu aux **cinq** clés liées (D-063) ; marque « soumise au moteur » posée une fois, à l'horloge de la base, refusée après le départ ou l'invalidation de la manche et avant un débit réussi, réponse du moteur refusée sur une mise non marquée (D-064, S-1, S-3, S-6) ; événements écartés en `CONFLICT` gardés en entier, une ligne par (`seq`, époque, `eventId`) (D-065) ; état des gains dont le crédit est refusé, écrit par la base à l'instant du refus avec son échéance à 24 heures, et inscription du versement par ajout, tracée dans `audit_log` (D-066) |
| `0008_engine-event-lookup-by-event-id.sql` | index sur `engine_events_applied (event_id)` | Rien de plus : permet au service de mises de retrouver, depuis n'importe quelle réplique, le refus d'annulation (`engine.cancel_refused`) d'une mise sans parcourir une table jamais purgée (J2-M3) |
| `0009_payout-within-exposure.sql` | contrainte `bets_payout_within_exposure` ; commentaire de `wallet_tx.status` | Un gain ne dépasse jamais l'exposition comptée pour la mise dans le plafond de la manche (D-031, D-070) ; le commentaire dit ce que `REFUSED` veut dire depuis D-070 point 6, l'en-tête de `0004` ne se modifiant pas (J2-M4) |
| `0010_config-notice-cap-audit-and-roles.sql` | `game_config_notice_verdicts` ; rôles `shivala_owner`, `shivala_bets`, `shivala_config`, `shivala_readonly` | **Au plus quatre changements en attente par clé liée** (le cinquième est refusé, contrainte `game_config_pending_changes_cap`, D-071) ; `valid_from` ramené à la milliseconde avant le contrôle du préavis ; **chaque insertion dans `game_config` laisse sa ligne `audit_log`** (`game_config.inserted` : clé, valeur, les deux instants, compte de connexion), écrite par la base ; un verdict par changement, donné une fois, jamais accepté pour un changement qui laisse moins de 24 heures, tracé dans `audit_log` ; tous les objets appartiennent à `shivala_owner`, les droits des autres rôles sont donnés colonne par colonne |
| `0011_bets-service-reads-the-migration-ledger.sql` | — | `GRANT SELECT ON migrations TO shivala_bets` : le processus du service de mises vérifie, avant de servir, que le schéma est celui de son code (J3-M1). Lecture seule : il ne peut ni écrire le registre ni appliquer une migration |

| `0012_multi-operator-money-and-scopes.sql` | `rooms`, `operators`, `players` ; colonnes `operator_id` et `currency` sur `bets`, `wallet_tx`, `round_exposure`, `refused_credits`, `refused_credit_payouts` ; `rounds.room_id` ; portée de `game_config` (`room_id` ou `operator_id`) ; `audit_log.operator_id` | Devise d'un opérateur (XOF, EUR, USD), fuseau et salle fixés à sa création ; **la devise d'une ligne d'argent est celle de son opérateur** (une mise EUR d'un opérateur XOF est refusée : `bets_currency_of_operator`) ; opérateur et devise d'une ligne immuables ; un emplacement par (manche, **opérateur**, joueur, emplacement) ; **un compteur d'exposition par (manche, opérateur)**, créé à la première mise de l'opérateur avec son `maxRoundExposure` en vigueur à l'ouverture de la manche (même contrainte `round_exposure_within_cap`) ; une clé de configuration a exactement une portée (`game_config_key_scope`) ; préavis de 24 heures, « première ligne » et quatre changements en attente au plus **par (portée, clé)** ; indice de chaîne unique par salle |
| `0013_backoffice-tables-audit-chain-and-row-security.sql` | plages autorisées, pourcentage de la plateforme, portefeuilles et références de clés des opérateurs ; état du jeu, blocages, notes ; demandes à deux personnes et leurs décisions ; utilisateurs, rôles, codes de secours, sessions ; taux, journées closes, ajustements, relevés mensuels, exports ; `audit_log_head` ; rôle `shivala_backoffice` | Voir « Multi-opérateurs et back-office » ci-dessous |

Aucune ligne n'est jamais supprimée : `DELETE` et `TRUNCATE` sont refusés sur toutes les tables.

**Unités.** Les colonnes nommées par SPEC §7 gardent leur nom : `crash_point`, `auto_cashout` et `cashout_multiplier` sont des **centièmes entiers** (2,37x → 237) ; `amount`, `payout`, `exposure` sont, depuis J6-M1, des **entiers d'unités mineures de la devise de la ligne** (`currency` : le franc pour XOF, le centime pour EUR et USD, D-114). Aucune colonne de montant n'est `NUMERIC` ni flottante. Les colonnes ajoutées portent leur unité (`house_edge_bps`, `max_multiplier_cents`, `forced_cashout_cents`). Le pilote `pg` rend un `BIGINT` sous forme de chaîne : l'appelant valide et convertit.

**Statuts de `wallet_tx`** (`WALLET_TX_STATUSES`) : `PENDING` (à envoyer ou à rejouer), `SUCCEEDED` (abouti), `REFUSED` (réponse `REFUSED` du portefeuille, et elle seule ; définitif, plus rejoué : D-062, D-070 point 6 — une requête rejetée `ERROR` laisse un crédit ou une annulation `PENDING` et rend un débit `UNRESOLVED`), `NOT_APPLICABLE` (sans objet : annulation d'un débit que le portefeuille dit ne pas connaître, D-050), `UNRESOLVED` (débit annulé sans que son issue ait jamais été connue, D-057 ; liste à surveiller).

**Plafond par manche (D-061).** Le service n'écrit pas le compteur : il insère la mise avec son exposition (D-031), et la base l'ajoute à `round_exposure`. Si le plafond serait dépassé, l'insertion échoue sur la contrainte `round_exposure_within_cap` et rien n'est enregistré : c'est le refus `ROUND_EXPOSURE_EXCEEDED`. Le compteur ne peut pas diverger des mises.

**Curseur des événements du moteur (D-058).** Appliquer un événement, c'est, dans une même transaction : insérer sa ligne dans `engine_events_applied` (ce qui verrouille et avance le curseur), puis écrire son effet. Un `seq` hors tour est refusé par la contrainte `engine_events_applied_in_order` ; une époque destituée par `engine_events_applied_epoch_not_stale`. Le verrou de la ligne du curseur est le verrou commun aux répliques.

### Rôles (D-075, migration `0010`)

Quatre rôles de groupe, **sans connexion et sans mot de passe** (aucun secret dans le dépôt). Les comptes de connexion, membres d'un seul de ces rôles, sont créés au déploiement (J3-A1, J5-A1 ; `docs/RUNBOOK.md`).

| Rôle | Usage | Peut | Ne peut pas (essayé avec un vrai compte, `config-notice-and-roles.integration.test.ts`) |
| --- | --- | --- | --- |
| `shivala_owner` | Migrations seulement | Tout sur le schéma | — Un service qui se voit propriétaire refuse de démarrer |
| `shivala_bets` | Service de mises | `SELECT`, `INSERT` sur `rounds`, `bets`, `wallet_tx`, `engine_events_applied`, `engine_event_conflicts`, `audit_log`, `refused_credit_payouts`, `game_config_notice_verdicts` ; `UPDATE` des seules colonnes d'état (`rounds` : état, dates, issue ; `bets` : statut, gain, marque ; `wallet_tx` : `status`, `attempts`, `wallet_code`) ; `SELECT` sur le reste | Désactiver ou supprimer un déclencheur (`ALTER TABLE … DISABLE TRIGGER`, `session_replication_role`), `DELETE`, `TRUNCATE` (droits, sur toutes les tables), changer un montant, un joueur, un identifiant ou la configuration d'une manche (droits), changer un statut définitif (déclencheur, qu'il ne peut pas désactiver), écrire `round_exposure`, les historiques, le curseur, `game_config`, créer ou supprimer un objet, prendre le rôle propriétaire |
| `shivala_config` | Insertion contrôlée de la configuration (D-033) et inscription des versements (D-066) | `SELECT`, `INSERT` sur `game_config`, `audit_log`, `refused_credit_payouts` ; `SELECT` sur `refused_credits` et les verdicts | Raccourcir le préavis, donner un verdict, modifier ou supprimer une annonce, lire ou écrire `bets`, `wallet_tx`, `rounds` |
| `shivala_readonly` | Rapprochement, états | `SELECT` sur toutes les tables | Toute écriture |

- Les fonctions de déclencheur qui écrivent une table que le service ne peut que lire (`round_exposure`, historiques, curseur, `refused_credits`) ou qui tracent dans `audit_log` sont `SECURITY DEFINER`, avec `search_path` fixé. Une fonction de déclencheur ne s'appelle pas directement.
- **Qui lance les migrations.** Un super-utilisateur, ou un compte membre de `shivala_owner` : la commande prend alors ce rôle (`SET ROLE`) pour que tout objet créé lui appartienne, puis appelle `shivala_adopt_schema_objects()`, qui remet au propriétaire ce qui ne lui appartiendrait pas, retire tout droit à `PUBLIC` et donne la lecture à `shivala_readonly`. **Une migration qui crée une table écrit elle-même les droits de `shivala_bets` et de `shivala_config`** : sans cela le service n'y a pas accès.
- La première application de `0010` crée les rôles s'ils manquent : il faut alors le droit `CREATEROLE` (ou un super-utilisateur), ou les avoir créés avant, sans attribut (la migration refuse un rôle qui en porte).
- **Hors de la migration** (propre à chaque base, à faire au déploiement) : `REVOKE CREATE, TEMPORARY ON DATABASE … FROM PUBLIC`.

### Ce que `src/` exporte pour les services

- `DB_CONSTRAINTS` : nom des contraintes dont la violation est une réponse métier attendue (`SLOT_TAKEN`, rejeu d'un `requestId`, plafond de manche, préavis, ordre des événements).
- `WALLET_TX_STATUSES`, `FINAL_WALLET_TX_STATUSES`, et le miroir des énumérations de `@shivala/protocol` écrites dans les contraintes (`DB_BET_STATUSES`, `DB_BET_STATUS_TRANSITIONS`…). `db/` ne dépend pas de `@shivala/protocol` (`ARCHITECTURE.md` §5.8) : `schema.test.ts` contrôle le miroir contre le SQL, et le service de mises le contrôlera contre le protocole.
- Requêtes de référence : `RECENT_ROUNDS_SQL` (historique, D-047 : une manche sans graine révélée n'en sort pas), `VOIDED_ROUNDS_SQL` et `ROUND_TOTALS_SQL` (journal des manches invalidées, D-056), `DEBITS_TO_WATCH_SQL` (D-057, W-5), `PENDING_WALLET_TX_SQL` (reconstruction de la file des crédits).
- `seedDevelopmentGameConfig` : voir ci-dessous.

### Jeu de données de développement

`npm run seed:dev -w @shivala/db` insère dans `game_config` les seize clés avec les **valeurs de test, fictives** de `GAME-RULES.md` §5.1 et §5.2 (`seeds/dev-game-config.sql`, auteur `dev-seed: TEST VALUES - FICTITIOUS (D-038)`). Ce n'est pas une migration : la commande refuse de s'exécuter si `NODE_ENV=production`, et ne touche pas une clé qui a déjà une ligne.

### Configuration de DÉMONSTRATION du jeu (J3-M1)

`npm run seed:demo -w @shivala/db` installe dans `game_config` les seize clés avec des **valeurs de démonstration** (`seeds/demo-game-config.sql`, auteur `demo-seed: DEMONSTRATION VALUES - NOT PRODUCT DECISIONS (D-038, D-098)`), pour que le joueur de démonstration « Jon Do » puisse jouer en développement. **Ce ne sont pas des décisions produit** : les limites du jeu ne sont pas tranchées (D-038).

| Paramètre | Valeur de démonstration |
| --- | --- |
| Mise | de **100** à **100 000** XOF (`minBet`, `maxBet`) |
| Emplacements par joueur | **2** (`slotsPerPlayer`) |
| Gain maximal par mise | **5 000 000** XOF (`maxPayoutPerBet`) |
| Multiplicateur maximal | **1 000,00x** (`maxMultiplierCents` = 100 000) |
| Exposition maximale d'une manche | **50 000 000** XOF (`maxRoundExposure`) |
| Marge de la maison | **3 %** (`houseEdgeBps` = 300) |
| Rythme | **6 s** de mises, **3 s** de pause après l'arrêt ; 2,00x atteint en 11,6 s environ (`bettingDurationMs`, `crashedDurationMs`, `growthRatePerMs` = 0,00006) |
| Technique | `syncIntervalMs` 1 000, `betIntakeGuardMs` 200, `engineFailoverMaxMs` 10 000, `creditAlertAfterMs` 180 000, `requestsPerSecondLimit` 10, `currency` XOF |

Ce sont, exprès, les valeurs de `TEST_GAME_CONFIG` (celles avec lesquelles tournent tous les essais du moteur et du service de mises) ; un essai contrôle que les deux fichiers de données portent les mêmes valeurs.

La commande **refuse de s'exécuter**, avant toute connexion, hors `NODE_ENV=development|test` **et** `BET360_INTEGRATION_MODE=simulated`. C'est une insertion ordinaire : les déclencheurs de `game_config` s'appliquent, aucun rôle ni préavis n'est contourné (la première ligne d'une clé n'est pas un changement) ; une clé qui a déjà une ligne n'est pas touchée. Hors développement, la configuration s'installe par l'insertion contrôlée (rôle `shivala_config`, préavis de 24 heures sur les cinq clés liées), jamais par cette commande.

### Tests

- `npm test -w @shivala/db` : tests sans base (nommage des migrations, miroir des énumérations contre le SQL, jeu de données).
- Tests d'intégration : fichiers `src/*.integration.test.ts`. Ils demandent `DATABASE_URL` vers un serveur PostgreSQL où le rôle peut créer des bases : chaque fichier crée sa propre base jetable, y applique les migrations, puis la supprime. **Sans `DATABASE_URL`, ils sont ignorés** (`describe.skipIf`) ; ils attendent la commande `npm run test:integration` de J2-A1. Lancement direct : `DATABASE_URL=postgres://… npx vitest run db/src/`.

## Outil de migration

[`postgres-migrations`](https://www.npmjs.com/package/postgres-migrations) 5.3.0 (version figée), piloté par une fine surcouche dans `src/`. Raisons du choix : voir « Décision » plus bas.

Ce que l'outil garantit :

- **Fichiers SQL bruts**, lus tels quels, exécutés par le pilote `pg`. Aucun ORM, aucun générateur de schéma.
- **Avance seule** : pas de migration « down ». Une correction est une nouvelle migration.
- **Une transaction par migration**, qui contient aussi l'inscription dans le registre : une migration qui échoue ne laisse rien derrière elle, et les suivantes ne sont pas lancées.
- **Verrou consultatif PostgreSQL** : deux lancements simultanés ne s'appliquent pas en double ; le second attend le premier (sans limite de durée), puis constate qu'il n'y a rien à faire.
- **Empreinte de chaque fichier appliqué** (SHA-1 du nom et du contenu) conservée dans le registre : un fichier modifié, renommé ou supprimé après application est détecté et bloque tout.

Le registre est la table `migrations` (`id`, `name`, `hash`, `executed_at`), créée par l'outil au premier lancement sous le numéro 0. Elle n'est jamais modifiée à la main.

## Commandes

Depuis la racine du dépôt :

| Commande | Effet |
| --- | --- |
| `npm run migrate -w @shivala/db` | Applique, dans l'ordre, les migrations en attente. Ne fait rien si la base est à jour. |
| `npm run migrate:status -w @shivala/db` | Liste chaque migration : `applied`, `pending`, `MODIFIED`, `MISSING FILE`. Lecture seule : ne crée rien. |
| `npm run seed:dev -w @shivala/db` | Insère le jeu de données de développement de `game_config` (valeurs de test). Refuse `NODE_ENV=production`. |
| `npm run seed:demo -w @shivala/db` | Insère la configuration de **démonstration** de `game_config`. Refuse hors `NODE_ENV=development\|test` avec `BET360_INTEGRATION_MODE=simulated`. |
| `npm run seed:demo-operators -w @shivala/db` | Insère le second opérateur de démonstration `demo-eur` et ses limites en centimes (J6-M1). Mêmes refus. |
| `npm test -w @shivala/db` | Tests unitaires (sans base). |

Codes de sortie : `0` réussite ; `1` échec d'exécution ou conflit (migration appliquée modifiée ou supprimée) ; `2` configuration absente ou invalide.

Les commandes compilent d'abord l'espace de travail (`dist/`, ignoré par git), puis lancent `dist/cli.js`.

### Connexion

La connexion vient de la variable d'environnement **`DATABASE_URL`** (`postgres://utilisateur:motdepasse@hôte:port/base`), et de rien d'autre. Aucun identifiant de connexion n'est écrit dans ce dossier.

- En développement : `cp .env.example .env` à la racine, puis `npm run dev:infra`. Les commandes lisent `.env` à la racine s'il existe (`node --env-file-if-exists`) ; une variable déjà présente dans l'environnement l'emporte sur le fichier.
- Ailleurs : la variable est injectée par l'environnement d'exécution (coffre de secrets).
- La valeur n'est jamais affichée, y compris dans les messages d'erreur.

## Écrire une migration

1. Créer `migrations/NNNN_nom-en-kebab-case.sql`, où `NNNN` est le numéro suivant sur quatre chiffres (`0002_create-rounds.sql`). Les numéros se suivent sans trou à partir de `0001`.
2. Écrire du SQL PostgreSQL ordinaire, en anglais, tables et colonnes en `snake_case`. Ne pas écrire `BEGIN` ni `COMMIT` : l'outil ouvre la transaction.
3. Lancer `npm run migrate -w @shivala/db`, puis `npm run migrate:status -w @shivala/db`.
4. Un changement de schéma est un changement de contrat : commit séparé, relu par Awa (`CONVENTIONS.md` §9).

Tout autre fichier dans `migrations/` (JavaScript, nom mal formé, numéro en double ou manquant) fait échouer les commandes et les tests.

Cas particulier : une instruction qui ne peut pas s'exécuter dans une transaction (`CREATE INDEX CONCURRENTLY`) demande le commentaire `-- postgres-migrations disable-transaction` dans le fichier. La migration n'est alors plus atomique : à réserver à ce seul cas, seule dans son fichier, avec l'accord d'Awa.

## Règle : une migration appliquée n'est jamais modifiée

**Dès qu'une migration a été appliquée sur une base, quelle qu'elle soit (poste d'un agent, base de test, production), son fichier n'est plus jamais modifié, renommé ni supprimé.** Même pour une faute de frappe dans un commentaire : l'empreinte couvre tout le fichier.

- Pour corriger ou compléter : écrire une **nouvelle** migration, avec le numéro suivant.
- Une migration fusionnée dans `main` est considérée comme appliquée.
- La règle est vérifiée par la machine : `migrate` refuse de s'exécuter et `migrate:status` sort en erreur si l'empreinte d'un fichier ne correspond plus au registre, ou si un fichier appliqué a disparu.
- On ne « répare » pas le registre à la main (`UPDATE` ou `DELETE` sur `migrations`) pour faire taire l'erreur : on rétablit le fichier d'origine (`git checkout`), puis on écrit la correction dans une nouvelle migration.
- Seule exception : une migration encore jamais fusionnée, appliquée sur la seule base jetable de son auteur, peut être réécrite à condition de recréer cette base.

C'est la même règle que pour les lignes d'argent (SPEC §7) : on ajoute, on ne réécrit pas.

## API pour les autres espaces de travail

`src/index.ts` exporte notamment :

- `applyMigrations({ connectionString, directory? })` : applique les migrations en attente ; renvoie celles appliquées par cet appel. Prévu pour la commande de tests d'intégration (J2-A1), qui applique les migrations sur une base de test.
- `readMigrationStatus({ connectionString, directory? })` : état de chaque migration, en lecture seule.
- `readDatabaseUrl(env)` : lit et valide `DATABASE_URL` ; renvoie une valeur typée, sans jamais recopier la valeur dans un message.

## Décision (à inscrire par Awa dans `DECISIONS.md`, D-005)

- **Contexte.** D-005 laisse à J1-M2 le choix de l'outil de migration. Besoins : SQL lisible et relisible par un humain, pilote `pg`, aucun ORM, et une règle « une migration appliquée n'est jamais modifiée » garantie par la machine.
- **Choix.** `postgres-migrations` 5.3.0, version figée, derrière une surcouche de `db/src/` (commandes, lecture de `DATABASE_URL`, nommage strict `NNNN_nom.sql`, état des migrations, refus si un fichier appliqué a été modifié ou supprimé).
- **Raison.** C'est l'outil le plus petit qui réunit fichiers SQL bruts, transaction par migration incluant le registre, verrou consultatif et contrôle d'empreinte. `node-pg-migrate` (9.0.0) a verrou et transactions mais aucun contrôle d'empreinte, et il est conçu d'abord autour de migrations écrites en JavaScript ; Postgrator (8.0.1) contrôle les empreintes mais n'a ni verrou ni transaction englobant le registre (constats faits sur le code publié des deux paquets) ; un outil maison aurait dû réécrire et prouver verrou et transaction.
- **Risque assumé.** La bibliothèque n'a plus de publication depuis 2021. Elle est courte (quelques centaines de lignes), n'a que `pg` et `sql-template-strings` pour dépendances, et tout le dépôt passe par la surcouche : la remplacer ne toucherait que `db/src/migrator.ts`, le registre étant une simple table. Pas de migration « down » : voulu.

## Limites connues

- Le verrou de migration attend sans limite : un `migrate` bloqué par un autre resté ouvert doit être interrompu à la main.
- **Version de PostgreSQL.** Toutes les vérifications réelles (J1-M2, J2-M1) ont été faites sur PostgreSQL 16.15 local, faute de Docker dans l'environnement de l'agent ; l'image de développement est PostgreSQL 17. À rejouer avec `npm run test:integration` (J2-A1).
- **Les garde-fous sont des déclencheurs.** Le propriétaire des tables (`shivala_owner`) et l'administrateur du serveur peuvent les désactiver : depuis `0010` aucun service n'a ce pouvoir, et le service de mises refuse de démarrer s'il l'a (D-075). Qui détient ces deux comptes reste à faire vérifier par un humain (Q-5).
- **Rôles partagés par le serveur.** Les quatre rôles existent une fois par serveur PostgreSQL, pas par base : deux environnements sur un même serveur partagent leurs noms. Les comptes de connexion, eux, sont propres à chaque environnement.
- **Préavis de D-055 : la base voit l'instant de l'insertion, pas celui de la validation.** Une transaction qui insère un changement puis reste ouverte le rendrait public plus tard que `created_at`. Un contrôle différé refuse la validation plus de 5 secondes après l'insertion, mais une session ayant un accès SQL direct peut le déclencher tôt (`SET CONSTRAINTS`). Le recontrôle du service de mises (J2-M5, fait) lit l'instant réel de validation (`pg_xact_commit_timestamp(xmin)`, serveur lancé avec `track_commit_timestamp = on`) et écarte la ligne ; son verdict est inscrit dans `game_config_notice_verdicts`. PostgreSQL purge ces horodatages avec les anciennes transactions (reproduit : après un gel de toutes les bases, la fonction rend `NULL`) : c'est pourquoi le verdict est inscrit une fois et fait foi ensuite.
- `ROUND_TOTALS_SQL` compte les lignes de `rounds` à chaque appel : à mesurer quand la table aura grossi (J3-M1).
- `engine_events_applied` garde une ligne par événement du moteur, sans purge : volume à mesurer, partitionnement à prévoir avant la mise en ligne.
- Le miroir des énumérations n'est comparé à `@shivala/protocol` par aucun test de `db/` (dépendance non autorisée) : le contrôle est dans `services/bets/src/schema-mirror.test.ts` (J2-M3).

## Multi-opérateurs et back-office (J6-M1, migrations `0012` et `0013`)

Référence : `docs/BACKOFFICE.md` §3.5, §4, §6, §10.2 ; D-101 à D-118.

### Les lignes d'avant J6, et le code mono-opérateur

- **Migration des données existantes, sans perte** : toutes les mises, mouvements, compteurs d'exposition, crédits refusés et versements appartiennent à l'opérateur de démonstration **`demo-xof`** (XOF), créé par `0012` ; toutes les manches à la salle **`main`** ; les seize lignes de configuration se répartissent entre la salle `main` (neuf clés) et `demo-xof` (sept clés) selon `GAME_CONFIG_KEY_SCOPES` ; les joueurs sont tirés des mises ; les lignes d'audit sont chaînées dans leur ordre d'écriture. Essai : `multi-operator-migration.integration.test.ts` (schéma 0001–0011, données, puis 0012–0013 : chaque ligne inchangée).
- **Transition (D-118)** : le service de mises écrit encore pour un seul opérateur. `bets.operator_id` vaut par défaut l'opérateur « hérité » (`shivala_legacy_operator_id()` = `demo-xof`) ; les autres tables d'argent prennent l'opérateur et la devise de leur mise ; une ligne de configuration insérée sans portée prend celle de sa clé ; une manche dont la configuration porte encore `maxRoundExposure` (configuration mono-opérateur de D-030) ouvre aussitôt le compteur de `demo-xof`, comme avant ; `GAME_CONFIG_ROWS_SQL` ne lit que la salle `main` et `demo-xof`. Ces défauts disparaissent quand le service nomme l'opérateur (J6-M3, J6-A2).
- `npm run seed:demo-operators -w @shivala/db` (après `seed:demo`, mêmes refus hors développement) installe le second opérateur de démonstration **`demo-eur`** (EUR, limites en centimes : `seeds/demo-operators.sql`, valeurs de `TEST_OPERATOR_GAME_CONFIGS`). `seed:demo` reste inchangé : les seize clés de `demo-xof`.

### Le mur entre opérateurs : sécurité au niveau des lignes (D-105)

- Rôle **`shivala_backoffice`** (sans connexion, sans `BYPASSRLS`) : lit les tables de salle (`rooms`, `rounds` **sans** `rounds.config`) et toutes les tables d'opérateur **sous des politiques** ; n'écrit que ses tables (demandes, décisions, blocages, notes, état du jeu, utilisateurs, rôles, sessions, codes, audit, opérateurs et leurs portefeuilles et clés, taux, exports) ; **jamais** `bets`, `wallet_tx`, `rounds`, `game_config` (un changement validé s'applique par le service de mises sous `shivala_config`), ni le registre du moteur ; aucun droit de suppression ; ne peut ni désactiver ni remplacer une politique (il ne possède rien) ; `row_security = off` fait échouer la requête au lieu de la montrer.
- **Chaque transaction du back-office fixe sa portée** : `SELECT set_config('shivala.scope_operator_ids', $1, true)` (`SET_BACKOFFICE_SCOPE_SQL`, valeur `backofficeScopeSettingValue`) — des identifiants d'opérateurs séparés par des virgules, ou `*` pour la plateforme. Sans portée, ou mal formée : **aucune ligne d'opérateur**. Une ligne sans opérateur (journal d'une action de plateforme, utilisateur de plateforme, demande de plateforme, taux) n'est visible que de la plateforme ; les lignes de salle (configuration de la salle, pause) le sont de tous.
- Les services (`shivala_bets`, `shivala_config`, `shivala_readonly`) voient et écrivent toutes les lignes, comme avant (politique « services »).
- L'authentification lit le haché du mot de passe et le second facteur chiffré par `backoffice_user_credentials(email)` et `backoffice_user_credentials_by_id(id)` seulement ; les colonnes ne sont pas lisibles autrement.
- Essai : `multi-operator.integration.test.ts` — avec la portée de A, aucune ligne de B par aucune table ni vue que le rôle peut lire (la liste est tirée des droits de la base, pas écrite à la main), même par une requête écrite pour B.

### Ce que la base impose encore

| Règle | Où |
| --- | --- |
| Deux personnes : l'auteur d'une demande ne la valide ni ne la refuse ; seul l'auteur la retire ; décision unique, avant 72 heures, l'expiration seulement après | `change_request_decisions` (`change_request_decisions_four_eyes`, `…_within_ttl`) |
| Un déblocage exige la demande `PLAYER_UNBLOCK` validée de **ce** joueur ; blocages et suspensions alternent | `player_blocks`, `game_state_events` |
| Deux super-administrateurs actifs au moins dès qu'il y en a deux (`MIN_PLATFORM_SUPER_ADMINS`) | contrôle à la validation de la transaction |
| Deux clés valides au plus par (opérateur, environnement, usage) ; une empreinte de clé n'est jamais partagée, entre aucun opérateur | `operator_keys` |
| Relevé mensuel : `net`, `base`, report et part de la plateforme selon D-117, exactement ; `ggr = mises − gains` d'une journée close | `monthly_statements`, `accounting_days` |
| Aucun secret : références au coffre et empreintes courtes seulement ; mot de passe haché (scrypt), second facteur chiffré, codes et sessions hachés | `operator_keys`, `backoffice_*` |

### Journal d'audit chaîné (D-108)

Chaque ligne porte `sequence`, `previous_hash` et `hash`, calculés par la base à l'insertion (l'appelant ne choisit ni sa place ni son empreinte) ; la tête de la chaîne (`audit_log_head`) sérialise les écrivains. `hash` = SHA-256 du texte : empreinte précédente puis chaque champ écrit `<longueur en caractères>:<texte>` (ou `-` si NULL), joints par `|` (`audit_log_line_hash()`, recopié en TypeScript : `auditLineHash`). **`audit_log_verify_chain(de, à)`** (`AUDIT_CHAIN_CHECK_SQL`) recalcule la plage et donne la première séquence rompue : ligne modifiée, supprimée ou réécrite avec sa propre empreinte. Genèse : 64 zéros (`AUDIT_CHAIN_GENESIS`).
