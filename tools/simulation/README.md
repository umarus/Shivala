# @shivala/simulation — simulation et charge

**Propriétaire : Seydou** · Spécification : `docs/SPEC.md` §9, §4.

## Rôle

Outils en ligne de commande pour mesurer ce que les tests unitaires ne montrent pas : RTP sur un grand nombre de manches, comportement sous charge.

## À construire

- Simulation de 10 millions de manches : RTP mesuré conforme à la marge, distribution des points d'arrêt, part des manches à 1,00x.
- Stratégies de joueur simulées (encaissement automatique à cible fixe, cibles variées).
- Générateur de charge WebSocket à trois fois le pic attendu, réseau mobile dégradé.
- Résultats consignés dans `docs/TEST-REPORT.md`.

Tâches : `docs/PLAN.md` (J1-S3, J2-S2, J5-S1, J5-S4). Commandes : `npm test -w @shivala/simulation`.
