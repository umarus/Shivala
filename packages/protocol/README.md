# @shivala/protocol — protocole

**Propriétaire : Yao** (messages temps réel) · types transverses et événements internes relus et arbitrés par **Awa** · Spécification : `docs/SPEC.md` §5, §3 (états), §7 (statuts d'une mise).

## Rôle

Source unique des types et des schémas de validation des messages, partagée par les services et par le client de jeu. Les contrats sont écrits ici **avant** tout code qui les utilise (`docs/TEAM.md`, « Les contrats d'abord »).

## À construire

- Types et schémas des messages client ↔ serveur de SPEC §5, avec `requestId`.
- Énumérations partagées : états de manche, statuts de mise, motifs de refus.
- Événements internes entre services (moteur ↔ mises ↔ passerelle).
- Version du protocole et règles de compatibilité ; `docs/PROTOCOL.md` avec exemples.

## Contraintes

- Aucune logique métier, aucune entrée/sortie ; doit fonctionner dans le navigateur.
- Tout changement de contrat passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.

Tâches : `docs/PLAN.md` (J1-Y*, J1-A*). Commandes : `npm test -w @shivala/protocol`.
