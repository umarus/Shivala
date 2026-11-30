# @shivala/bets — service de mises

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §2, §6, §7, §8 (encaissement, plafonds d'exposition), §9 · Contrats : `docs/ARCHITECTURE.md` §8.

## Rôle

Valide et enregistre les mises, applique les décisions du moteur, tient les écritures `bets` et `wallet_tx`. Aucun état de jeu en mémoire : la base fait foi, le service est fait pour être répliqué.

## État

| Tâche | Contenu | État |
| --- | --- | --- |
| J2-M3 | Placement et annulation des mises, API HTTP interne (`placeBet`, `cancelBet`, `playerState`), reprise après arrêt | Fait |
| J2-M4 | Encaissements, gains, file des crédits, clôture et invalidation d'une manche | À faire |
| J2-M5 | Configuration du jeu, recontrôle du préavis | À faire |
| J3-M1 | Processus (lecture des flux Redis, journal, alertes, mesures), routes `recentRounds`, `voidedRounds`, `drawParameterSchedule`, authentification interne, publication de `feed.bet` | À faire |

## Ce que J2-M3 livre

| Fichier (`src/`) | Rôle |
| --- | --- |
| `service.ts` | `BetsService` : `placeBet`, `cancelBet`, `playerState`, `applyEngineEvent`, `recover`, `start` / `stop`. La réponse à une demande est la **valeur de retour** ; rien n'est publié vers un joueur (D-053) |
| `http.ts` | `createBetsHttpServer` : les trois routes de `BETS_INTERNAL_API` de cette tâche, corps et réponses validés par les schémas de `@shivala/protocol` |
| `validation.ts` | Règles vérifiées avant tout enregistrement, sur la configuration de la manche (D-030) |
| `money.ts` | Exposition d'une mise (D-031) et seuil d'encaissement d'office (`forcedCashoutCents`), en entiers |
| `wallet-outcomes.ts` | Table de données de D-050 corrigée par D-067 : ce que chaque réponse du portefeuille fait de la mise, du mouvement et du joueur |
| `engine-events.ts` | Application des événements du moteur dans l'ordre de `seq` (§8.9), par `resolveEngineEvent`, effet par `ENGINE_EVENT_BET_EFFECTS` |
| `rollbacks.ts` | Envoi et rejeu des annulations enregistrées dans `wallet_tx`, jusqu'à une réponse définitive (W-2, W-4) |
| `store.ts` | Le SQL du service, et lui seul |
| `redis-events.ts` | `RedisBetsEventSink` : écriture dans le flux Redis `REDIS_STREAMS.betsEvents` |
| `ports.ts` | Ce que le service attend de l'extérieur (flux, journal, alertes, horloge) et ses réglages |
| `testing/` | Doublure du moteur en mémoire (`EngineDouble`, exportée) et banc d'essai des tests d'intégration |

### Chemin d'une mise

1. **Validation**, puis **une transaction** : la mise `PENDING` et son débit à envoyer. La base arbitre seule l'emplacement (index partiel, D-054), le `requestId` (unicité globale) et le plafond de la manche (compteur, D-061).
2. **Débit**, rejoué avec le même `txId` tant que son issue est inconnue et que les mises sont ouvertes. Chaque tentative est comptée **avant** son envoi, dans une transaction qui tient la manche en lecture partagée : après l'application de `engine.round_started`, aucune tentative n'est comptée, donc aucune n'est envoyée (W-1).
3. **Soumission au moteur en deux écritures (D-064)** : la marque « soumise » en base, sous le verrou partagé avec le départ de la manche (S-1), **puis** `bets.bet_placed` dans le flux (S-2). La marque tient lieu de boîte d'envoi : l'événement est réécrit au démarrage et toutes les `resubmitAfterMs` tant que la mise le doit (S-4).
4. **Réponse** : la demande attend ce que les événements du moteur font de la mise, appliqués par cette réplique ou par une autre. `ACCEPTED` n'est rendu qu'une fois la mise `ACTIVE` (débit réussi **et** `engine.bet_registered`).

### Idempotence

- `placeBet` : la clé est `requestId`. Un rejeu rend la réponse de la mise enregistrée, reconstruite depuis la base (statut, cause, code du débit) : même réponse depuis n'importe quelle réplique, après n'importe quel redémarrage. Un `requestId` connu avec un autre joueur ou un autre contenu : `REQUEST_ID_CONFLICT`, sans rien révéler. Un refus prononcé **avant** tout enregistrement (validation, emplacement pris, plafond) n'est pas mémorisé : le rejeu est réévalué.
- `cancelBet` : la clé est la mise (D-062). Une annulation réussie répond `ACCEPTED` à chaque rejeu ; un refus reflète l'état de la mise, ou le refus que le moteur a enregistré pour elle.
- Mouvements : `txId` dérivé de la mise (`deriveTxId`) ; une ligne `wallet_tx` par mouvement, donc au plus un débit et une annulation par mise, quel que soit le nombre de tentatives.

### Réponses HTTP

| Statut | Sens |
| --- | --- |
| `200` | Réponse de la route, refus attendu compris (`outcome: 'REJECTED'` et un code stable) |
| `400` | Corps non conforme au schéma de la route |
| `503` | Issue pas encore connue : la passerelle rejoue la même demande (même `requestId`) |
| `500` | Défaillance inattendue ; même conduite pour la passerelle |

Aucune réponse ne porte un message interne ni un code du portefeuille (D-050).

### Portefeuille : qui décide quoi

`wallet-outcomes.ts` est la seule source. Résumé : `OK` → la mise est soumise au moteur ; `REFUSED` → mise `CANCELLED`, aucun mouvement, aucune annulation ; `ERROR` (requête rejetée) → traitée comme une issue inconnue : refus `INTERNAL_ERROR`, plus aucun débit, annulation envoyée et rejouée (D-067) ; sans réponse à la fermeture → refus `WALLET_UNAVAILABLE` immédiat (W-3), annulation envoyée après la fin locale de la tentative de débit (W-2) et rejouée sans limite de durée (W-4), ligne `audit_log`, alerte `DEBIT_CANCELLED_UNRESOLVED`, débit `UNRESOLVED` sur la liste à surveiller (W-5). Le service ne renvoie jamais un débit « pour voir » et n'émet aucun crédit de compensation (W-6).

### Réglages (`DEFAULT_BETS_SETTINGS`)

| Réglage | Valeur | Règle |
| --- | --- | --- |
| `resubmitAfterMs` | 2 000 ms | S-4 : écart entre deux écritures de `bets.bet_placed` d'une mise sans réponse |
| `submissionUnansweredAlertMs` | 30 000 ms | S-7 : alerte `BET_SUBMISSION_UNANSWERED` |
| `debitAttemptBoundMs` | délai d'un appel de débit + 500 ms | W-2 : attente avant l'annulation d'un débit dont une autre réplique a pu lancer une tentative |
| `debitRetryDelayMs` | 150 ms | Pause avant le rejeu d'un débit sans réponse |
| `answerTimeoutMs` | 15 000 ms | Attente d'une demande avant `503` |
| `rollbackRetryInitialMs`, `rollbackRetryMaxMs` | 200 ms, 30 000 ms | Pause croissante entre deux essais d'une même annulation |

Les deux premières valeurs sont celles que D-064 demandait de fixer ici ; elles sont à mesurer en charge (J5).

## Limites connues

- **Événements de fin de manche.** `engine.cashout_decided`, `engine.round_crashed`, `engine.round_voided` et `engine.round_settled` ne sont pas appliqués (J2-M4) : le service **s'arrête** devant eux, sans les acquitter ni les sauter. Une manche ne se clôt donc pas encore.
- **Aucun processus.** Rien ne lit encore `REDIS_STREAMS.engineEvents` : `applyEngineEvent` attend d'être branché sur le lecteur du flux (J2-M4 pour le mode de lecture, J3-M1 pour le processus). Seule l'écriture de `bets-events` existe côté Redis.
- **`feed.bet`.** Le service signale la mise devenue `ACTIVE` (`BetActivationListener`), mais ne publie pas le message : il lui faut le pseudo masqué, dont le format et la source restent une question produit (R-8, J3-M1).
- **W-2 entre répliques.** Une réplique ne sait pas si une autre a une tentative de débit en cours : elle attend alors `debitAttemptBoundMs` avant d'annuler. L'intervalle entre le comptage d'une tentative et son envoi sur le réseau n'est couvert que par cette marge.
- **Authentification interne.** Aucune (D-060 : exigée avant la mise en ligne, J3-M1).

## Interdits

- Ne décide jamais du résultat d'une manche et ne connaît pas le point d'arrêt avant `CRASHED`.
- Aucune ligne d'argent modifiée ou supprimée : on ajoute.
- Aucun `bets.bet_placed` avant la marque validée en base ; aucun débit après la fermeture des mises.

## Commandes

- `npm test -w @shivala/bets` : tests unitaires (tables de données, validation, calculs).
- `npm run test:integration` (racine, `DATABASE_URL` et `REDIS_URL`) : le service réel sur PostgreSQL, le vrai client signé contre le portefeuille simulé, le flux Redis, le moteur doublé. Chaque test a sa propre base, clonée de celle du fichier.

Tâches : `docs/PLAN.md` (J2-M*, J3-M*).
