# @shivala/db — base de données

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §7, §1.

## Rôle

Schéma et migrations PostgreSQL : `rounds`, `bets`, `wallet_tx`, `game_config`, `audit_log`.

## À construire

- Outil de migration et migrations versionnées, rejouables sur une base vide.
- Contraintes d'unicité : (`round_id`, `player_id`, `slot`) et `request_id` sur `bets` ; `tx_id` sur `wallet_tx`.
- Montants en entiers (`BIGINT`), jamais de type flottant pour l'argent.
- Garde-fous « on ajoute, on ne modifie pas » sur les lignes d'argent.
- `crash_point` et `seed` absents tant que la manche n'est pas arrêtée.
- Valeurs par défaut de `game_config` (voir `docs/GAME-RULES.md`).

Base locale : `docker compose up -d` à la racine. Tâches : `docs/PLAN.md` (J1-M2, J2-M1, J2-M5). Commandes : `npm test -w @shivala/db`.
