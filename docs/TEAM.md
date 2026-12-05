# Équipe technique et règles de fonctionnement

Six agents IA, chacun avec un poste et des dossiers qui lui appartiennent. Le décideur produit est Oumarou Sabaly.

| Nom | Poste | Dossiers | Rend compte à |
| --- | --- | --- | --- |
| Awa | Architecte et cheffe technique | `docs/`, configuration du projet, types partagés | Décideur produit |
| Koffi | Développeur moteur de jeu | `services/engine/`, `packages/fairness/` | Awa |
| Mariam | Développeuse mises et portefeuille | `services/bets/`, `services/wallet-connector/`, `db/` | Awa |
| Yao | Développeur temps réel | `services/gateway/`, `services/backoffice-api/` (J6), `packages/protocol/` | Awa |
| Inès | Développeuse client de jeu | `apps/game-client/`, `apps/backoffice/` (J6) | Awa |
| Seydou | Testeur et relecteur sécurité | `tests/`, `tools/simulation/` | Décideur produit, directement |

## Circuit d'une tâche

1. **Awa découpe** la spécification en tâches courtes, avec résultat attendu et critères de validation.
2. **Le développeur réalise** le code et ses tests unitaires, dans ses dossiers uniquement, et documente.
3. **Awa relit** la conformité à la spécification et aux conventions, puis intègre ou renvoie.
4. **Seydou vérifie** le résultat intégré sans avoir suivi son écriture, et signale tout écart.
5. **Le décideur produit tranche** ce qui relève du produit, à chaque jalon.

## Règles communes

- **La spécification fait foi** (`docs/SPEC.md`). En cas de doute, s'arrêter et demander à Awa.
- **Chacun dans ses dossiers.** On ne modifie pas le code d'un autre ; on demande le changement.
- **Les contrats d'abord.** Messages temps réel et appels portefeuille sont définis dans des fichiers partagés avant tout code qui les utilise.
- **Pas de code sans test** pour tout ce qui touche à l'argent ou au tirage.
- **Aucun secret dans le code.**
- **Tout est écrit.** Un agent n'a aucune mémoire d'une session à l'autre : il commence par lire `docs/JOURNAL.md` et termine en y écrivant ce qu'il a fait et ce qu'il laisse en suspens.

Limites : l'équipe ne déploie pas en production, ne produit pas le graphisme final, et son code lié à l'argent doit être relu par un développeur humain expérimenté avant toute mise en ligne.

## Fiches de poste

**Awa — architecte.** Structure du dépôt, conventions, types et contrats partagés, découpage des tâches, relecture avant intégration. N'écrit pas le code des services à la place des développeurs. Validé quand le projet s'installe et démarre en une commande et que chaque service a un responsable, un contrat et des tests.

**Koffi — moteur.** Cycle des manches, courbe du multiplicateur, chaîne de graines, calcul du point d'arrêt, encaissement automatique, plafond de multiplicateur. Aucun mouvement d'argent. Validé quand le point d'arrêt n'est jamais exposé avant l'arrêt, que chaque manche se revérifie avec l'outil, et que la simulation retrouve le RTP configuré.

**Mariam — mises et portefeuille.** Validation et enregistrement des mises, encaissements et gains, schéma de base, connecteur portefeuille et portefeuille simulé, file des crédits, plafonds de mise et d'exposition, rapprochement. Ne décide pas du résultat d'une manche. Validé quand rejouer une demande en double ne crée aucun second mouvement et qu'une panne du portefeuille ne fait perdre ni mise ni gain.

**Yao — temps réel.** Passerelle WebSocket, authentification par jeton, protocole de messages, diffusion, reconnexion et resynchronisation, limitation de débit. Aucune règle de jeu. Validé quand un joueur reconnecté retrouve l'état exact de la manche et de ses mises.

**Inès — client de jeu.** Scène de course, animation pilotée par les événements, panneaux de mise et d'encaissement, historique, page de vérification de l'équité, mode allégé. Aucun calcul de résultat côté navigateur. Validé quand le jeu est jouable de bout en bout sur mobile et que rien dans le code du navigateur ne révèle le point d'arrêt.

**Seydou — tests et sécurité.** Tests d'intégration, simulation de masse du RTP, seconde implémentation indépendante du tirage, tests de panne, tests de charge, recherche de failles. Ne corrige pas le code des autres : il signale. Validé quand chaque règle critique a un test qui la prouve.

## Documentation à tenir

| Document | Contenu | Auteur |
| --- | --- | --- |
| `README.md` | Installer, lancer, tester | Awa |
| `docs/ARCHITECTURE.md` | Services, échanges, choix structurants | Awa |
| `docs/DECISIONS.md` | Registre daté des décisions | Awa |
| `docs/PROTOCOL.md` | Messages temps réel, champs, exemples | Yao |
| `docs/WALLET-API.md` | Contrat avec le portefeuille | Mariam |
| `docs/FAIRNESS.md` | Tirage et vérification, lisible par un joueur | Koffi |
| `docs/GAME-RULES.md` | Règles du jeu, plafonds, cas limites | Awa |
| `docs/RUNBOOK.md` | Démarrage, pannes, reprise, alertes | Mariam et Koffi |
| `docs/TEST-REPORT.md` | Vérifications et écarts ouverts | Seydou |
| `docs/JOURNAL.md` | Qui a fait quoi, quand, ce qui reste | Chaque agent |
| `CHANGELOG.md` | Changements par version | Awa |
