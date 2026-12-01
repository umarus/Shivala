# RUNBOOK — exploitation du jeu

Procédures d'exploitation. **Document en cours** : sa rédaction complète est la tâche J5-K1 (Koffi : moteur, chaîne de graines) et J5-M1 (Mariam : mises, portefeuille, base). Cette première version, écrite avec J2-M5 (2026-12-01), ne couvre que la part de Mariam, pour ce qui existe au jalon 2 ; chaque procédure dit ce qui a été réellement exécuté et ce qui ne l'a pas été.

**À lire d'abord.** Aucun back-office n'existe dans cette version (D-033) : un réglage se change et un versement s'inscrit par une **insertion contrôlée** en base, faite par une personne nommée, avec un compte qui ne peut faire que cela. Aucune commande ne permet d'invalider une manche, de modifier une mise ou de corriger un mouvement d'argent : on ajoute, on ne réécrit pas (SPEC §7).

Les exemples ci-dessous portent des valeurs **fictives**. Aucun mot de passe ne figure dans le dépôt : ceux des comptes viennent du coffre de secrets de l'environnement.

## 1. Comptes de la base (D-075)

La migration `0010` crée quatre rôles de groupe sans connexion (`db/README.md`, « Rôles »). Au déploiement, l'administrateur du serveur crée un compte de connexion par usage, membre d'**un seul** rôle :

```sql
-- Noms d'exemple. Le mot de passe vient du coffre, jamais d'un fichier du dépôt.
CREATE ROLE jeu_migrations LOGIN PASSWORD :'secret' IN ROLE shivala_owner;    -- npm run migrate, rien d'autre
CREATE ROLE jeu_mises      LOGIN PASSWORD :'secret' IN ROLE shivala_bets;     -- le service de mises
CREATE ROLE jeu_reglages   LOGIN PASSWORD :'secret' IN ROLE shivala_config;   -- la personne qui change un réglage ou inscrit un versement
CREATE ROLE jeu_lecture    LOGIN PASSWORD :'secret' IN ROLE shivala_readonly; -- rapprochement, états
REVOKE CREATE, TEMPORARY ON DATABASE nom_de_la_base FROM PUBLIC;
```

- Le serveur PostgreSQL tourne avec `track_commit_timestamp = on` (redémarrage nécessaire pour l'activer).
- La première application des migrations se fait avec un compte qui peut créer les rôles (super-utilisateur ou `CREATEROLE`) ; les suivantes avec `jeu_migrations`.
- **Qui détient `shivala_owner` et le compte d'administration peut retirer tous les garde-fous** : ces deux comptes ne servent à aucun service et leur usage est à faire vérifier par un humain (Q-5).

Exécuté : création de comptes membres de chacun des quatre rôles et essai de ce que chacun ne peut pas faire (essais d'intégration de `db/`), migration lancée par un compte membre de `shivala_owner`. Non exécuté : un déploiement réel, Docker, PostgreSQL 17.

## 2. Démarrage du service de mises

Ordre : PostgreSQL et Redis, migrations (`npm run migrate -w @shivala/db`), service de mises, puis moteur. Le moteur ne démarre pas tant que le service de mises n'a pas publié la configuration (`GAME_CONFIG_MISSING`).

Hors développement (`NODE_ENV` autre que `development` ou `test`), le service **refuse de démarrer** et dit pourquoi :

| Code | Cause | Que faire |
| --- | --- | --- |
| `GAME_CONFIG_KEY_MISSING` | Une ou plusieurs clés de `game_config` n'ont aucune valeur en vigueur ; le message les nomme | Insérer leur première valeur (§3.1) ; les limites de `GAME-RULES.md` §5.2 sont des décisions produit |
| `GAME_CONFIG_INCOHERENT` | Les valeurs en vigueur se contredisent (`minBet > maxBet`, `maxBet > maxPayoutPerBet`, garde de fin de mises ≥ durée des mises) | Insérer la valeur qui rétablit la cohérence (§3) |
| `DATABASE_SUPERUSER`, `DATABASE_TABLE_OWNER`, `DATABASE_EXCESSIVE_RIGHTS` | Le compte du service a trop de pouvoir | Le connecter avec un compte membre de `shivala_bets` seulement (§1) |
| `COMMIT_TIMESTAMPS_NOT_TRACKED` | Serveur sans `track_commit_timestamp = on` | L'activer et redémarrer PostgreSQL |

Au jalon 2 aucun processus n'assemble encore le service (J3-M1) : ces refus sont ceux de `GameConfigService.start()`, exécutés par les essais.

## 3. Changer un réglage

Un réglage est une ligne de `game_config` : `key`, `value` (JSON), `valid_from`, `changed_by`. On n'en modifie ni n'en supprime jamais ; une erreur se corrige par une nouvelle ligne. Chaque insertion laisse d'elle-même une ligne dans `audit_log` (`game_config.inserted`) avec le compte de connexion : écrire dans `changed_by` **qui** demande le changement et **pourquoi** (référence de la demande).

Se connecter avec le compte membre de `shivala_config`.

### 3.1 Clé sans préavis

`bettingDurationMs`, `crashedDurationMs`, `growthRatePerMs`, `slotsPerPlayer`, `syncIntervalMs`, `currency`, `betIntakeGuardMs`, `creditAlertAfterMs`, `engineFailoverMaxMs`, `minBet`, `requestsPerSecondLimit`.

```sql
INSERT INTO game_config (key, value, valid_from, changed_by)
VALUES ('minBet', '200', now(), 'A. Exemple, demande 123 : mise minimale');
```

Effet : publiée au moteur dans la seconde, appliquée **à la prochaine manche créée** ; la manche en cours garde l'ancienne valeur. Contrôle : `SELECT id, config_version, config->>'minBet' FROM rounds ORDER BY chain_index DESC LIMIT 2;`

Attention : `minBet` ne doit pas dépasser le `maxBet` en vigueur. Sinon la configuration n'est plus publiée (alerte `GAME_CONFIG_NOT_PUBLISHED`), le jeu continue avec la précédente, et il faut insérer une valeur correcte.

### 3.2 Clé soumise au préavis de 24 heures

`houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` (D-055, D-063). Le préavis est imposé par la machine : personne ne peut le raccourcir.

```sql
-- Une instruction seule, validée aussitôt (pas de transaction laissée ouverte).
INSERT INTO game_config (key, value, valid_from, changed_by)
VALUES ('maxPayoutPerBet', '4000000', now() + interval '24 hours 5 minutes', 'A. Exemple, demande 124 : gain maximal');
```

Règles, toutes vérifiées par la base puis par le service :

1. `valid_from` au moins 24 heures après l'insertion (sinon refus `game_config_draw_parameter_notice`). Prendre quelques minutes de marge.
2. **Quatre changements en attente au plus par clé** : le cinquième est refusé (`game_config_pending_changes_cap`) jusqu'à l'entrée en vigueur de l'un d'eux.
3. L'insertion est validée dans les 5 secondes : en `psql`, laisser l'autocommit ; ne pas ouvrir de `BEGIN`.
4. `maxBet` ne dépasse jamais `maxPayoutPerBet`, à aucun instant futur. **Deux changements qui dépendent l'un de l'autre s'annoncent ensemble, dans cet ordre :** pour monter les deux, `maxPayoutPerBet` d'abord, puis `maxBet` avec un `valid_from` égal ou postérieur ; pour baisser les deux, `maxBet` d'abord, puis `maxPayoutPerBet`.
5. Une annonce ne se retire pas. Pour l'annuler, annoncer la valeur précédente (elle aussi à 24 heures). Si la valeur annoncée par erreur est dangereuse, suspendre le jeu avant son entrée en vigueur (procédure de suspension : à écrire, J5-K1).

Après l'insertion, vérifier que le service a accepté le changement (il le lit dans la seconde) :

```sql
SELECT g.id, g.key, g.value, g.valid_from, v.verdict, v.reason
  FROM game_config g LEFT JOIN game_config_notice_verdicts v ON v.config_id = g.id
 WHERE g.key = 'maxPayoutPerBet' ORDER BY g.id DESC LIMIT 3;
```

- `ACCEPTED` : annoncé aux joueurs (`parameters.announced`), visible dans le calendrier public, appliqué aux manches créées 5 secondes après `valid_from`.
- `REJECTED` (alerte `DRAW_PARAMETER_NOTICE_VIOLATED`) : **jamais appliqué**. Motifs : `NOTICE_TOO_SHORT`, `COMMITTED_TOO_LATE` (règle 3), `PENDING_CAP_EXCEEDED` (règle 2), `LIMITS_INCOHERENT` (règle 4), `COMMIT_INSTANT_UNKNOWN` (serveur sans horodatage de validation), `VALUE_INVALID`. Corriger la cause et réannoncer : le préavis repart de la nouvelle insertion.
- Pas de ligne de verdict après une minute : aucun service de mises ne lit la base. Le changement n'est ni annoncé ni appliqué tant qu'un service ne l'a pas lu.

**Conséquence à connaître (D-063).** Le plafond par manche et la mise maximale ne sont pas des leviers d'urgence : pour réduire le risque en moins de 24 heures, il n'y a que la suspension du jeu.

Exécuté (essais d'intégration, PostgreSQL 16 et Redis réels, horloge de la base avancée pour les 24 heures) : chaque règle ci-dessus, le refus et l'acceptation, la publication au vrai moteur. Non exécuté : une attente réelle de 24 heures.

## 4. Gain dont le crédit est refusé (D-066)

Un gain dont le portefeuille refuse définitivement le crédit est **versé par le service client de Bet360 sous 24 heures**. Le jeu n'émet aucun second crédit.

1. **Alerte.** Deux alertes à la première occurrence : `WALLET_MOVEMENT_REFUSED` (exploitation) et `CREDIT_REFUSED_PAYOUT_DUE` (service client), qui porte la mise, la manche, le joueur, le `txId` du crédit, le montant dû, le code du portefeuille, l'instant du refus et l'échéance. Le canal qui porte ces alertes jusqu'au service client n'est pas décidé (Q-23).
2. **État.** Les gains encore dus, du plus ancien au plus récent (compte membre de `shivala_config` ou `shivala_readonly`) :

```sql
SELECT r.tx_id, r.player_id, r.round_id, r.amount, r.wallet_refusal_code, r.refused_at, r.payout_due_at
  FROM refused_credits r LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id
 WHERE p.tx_id IS NULL ORDER BY r.refused_at;
```

3. **Versement.** Le service client crédite le joueur dans le portefeuille Bet360 par ses propres moyens, du montant exact de `amount`, et note la référence de ce versement.
4. **Inscription.** Une ligne par gain, une seule fois (compte membre de `shivala_config`) ; elle est tracée d'elle-même dans `audit_log` :

```sql
INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference)
VALUES ('identifiant-de-la-mise:credit', 'B. Exemple, service client', 'REF-BET360-0001');
```

Un second enregistrement pour le même gain est refusé. Ni la mise ni la ligne `wallet_tx` ne changent.

5. **Échéance.** Un gain encore dû 24 heures après son refus lève `REFUSED_CREDIT_PAYOUT_OVERDUE`. Le rapprochement quotidien (J3-M2) liste ces gains à part.

Exécuté : refus, entrée dans l'état, les deux alertes, alerte de retard (horloge avancée), inscription et refus d'une seconde inscription. Non exécuté : un versement dans un portefeuille réel ; le canal vers le service client.

## 5. Reprise après une panne

Le service de mises ne garde aucun état de jeu en mémoire : la base fait foi.

| Panne | Ce qui se passe au redémarrage | À contrôler |
| --- | --- | --- |
| Service de mises arrêté, puis relancé | `recover()` : réécrit les `bets.bet_placed` dus, reprend les débits des mises en attente d'une manche encore ouverte, rejoue les annulations et les crédits en attente (même `txId` : un mouvement au plus), réécrit `bets.round_closed` pour les manches qui l'attendent ; `config.start()` republie la configuration | `SELECT count(*) FROM wallet_tx WHERE status = 'PENDING';` doit revenir à 0 |
| Redis vidé | La file des crédits est reconstruite depuis `wallet_tx` ; la configuration est republiée au démarrage du service de mises | Le moteur ne redémarre qu'après cette publication |
| Portefeuille indisponible | Les mises sont refusées (`WALLET_UNAVAILABLE`) ; les crédits et annulations restent `PENDING` et sont rejoués sans limite de durée ; `CREDIT_PENDING_TOO_LONG` au-delà du seuil | Les gains sont dus et versés au retour du portefeuille, une fois |
| PostgreSQL indisponible | Rien n'est accepté ; le moteur n'ouvre pas de manche tant que la clôture de la précédente n'est pas écrite | — |
| **Moteur tué pendant une manche** | **Non couvert au jalon 2 (EC-52) :** la manche interrompue n'est pas invalidée, ses mises restent débitées jusqu'à la correction prévue en J3-K1 | Ne pas mettre en ligne dans cet état |

Débits à surveiller (annulés alors que leur issue n'a jamais été connue) : `SELECT * FROM wallet_tx WHERE type = 'DEBIT' AND status = 'UNRESOLVED';` — à rapprocher avec le portefeuille.

Exécuté : arrêt et redémarrage du service entre chaque étape du chemin d'une mise et d'un gain (essais de `services/bets` et du testeur). Non exécuté : une panne de PostgreSQL en cours de manche, une restauration de sauvegarde.

## 6. À écrire (J5)

Suspension du jeu ; panne et bascule du moteur, reprise de la chaîne de graines (Koffi, J5-K1) ; rapprochement quotidien et traitement de ses écarts (J3-M2, J5-M1) ; entrées de flux illisibles ou en conflit ; sauvegardes et restauration ; surveillance de l'écart entre l'horloge du moteur et celle de la base (moins de 5 secondes, D-071).
