# @shivala/game-client — client de jeu

**Propriétaire : Inès** · Spécification : `docs/SPEC.md` §10, §5, §9 (poids, 3G).

## Rôle

Écran de jeu web mobile : la course dans la jungle (un aventurier adulte poursuivi par des animaux). Affiche ce que le serveur annonce ; ne calcule aucun résultat.

## À construire

- Connexion WebSocket, reconnexion, reprise par `state.sync`.
- Scène pilotée par les événements ; multiplicateur animé depuis `startedAt` ; paliers 2x, 10x, 100x.
- Panneaux de mise (deux emplacements) et d'encaissement en HTML par-dessus la scène.
- Historique, page publique de vérification de l'équité.
- Mode allégé, son coupé par défaut, moins de 1 Mo au premier chargement.

## Interdits

- Aucun calcul de résultat ; rien dans le code ou l'animation ne peut trahir le point d'arrêt.
- Univers, personnage et nom originaux : aucune reprise d'un jeu existant. Visuels provisoires en attendant le designer.

Le choix du moteur de rendu et de l'outil de construction est une tâche du jalon 4. Tâches : `docs/PLAN.md` (J4-I*). Commandes : `npm test -w @shivala/game-client`.
