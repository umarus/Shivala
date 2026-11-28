# @shivala/gateway — passerelle temps réel

**Propriétaire : Yao** · Spécification : `docs/SPEC.md` §5, §8 (anti-abus), §9.

## Rôle

Tient les connexions WebSocket (`ws`), authentifie par le jeton de session, diffuse les événements de manche à tous, relaie les demandes des joueurs vers les services, resynchronise après reconnexion.

## À construire

- Authentification à la connexion (`POST /session/validate` via le connecteur portefeuille) ; un compte, une session active.
- Validation de chaque message entrant contre `@shivala/protocol`.
- Diffusion `round.*`, `feed.*`, battement de synchronisation ; réponses individuelles `bet.*`.
- `state.sync` à la connexion et à la reconnexion.
- Limite de demandes par seconde.

## Interdits

- Aucune règle de jeu, aucun calcul de gain, aucun accès direct à PostgreSQL.
- Ne voit jamais le point d'arrêt avant `round.crashed`.

Tâches : `docs/PLAN.md` (J3-Y*). Commandes : `npm test -w @shivala/gateway`.
