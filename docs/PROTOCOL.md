# Protocole temps réel client ↔ serveur

Auteur : Yao (tâche J1-Y1). Référence : [`SPEC.md`](SPEC.md) §5 (fait foi), §3, §8, §10 ; [`DECISIONS.md`](DECISIONS.md) ; [`ARCHITECTURE.md`](ARCHITECTURE.md) §8.

Ce document décrit chaque message échangé entre le client de jeu et la passerelle : sens, moment d'envoi, champs, exemple. **Le code fait foi pour les champs** : `packages/protocol/src/client/`, exporté par `@shivala/protocol`. Un test valide tous les exemples JSON de ce document contre les schémas ; un exemple faux fait échouer `npm test`.

Version du protocole : **1** (`PROTOCOL_VERSION`).

## 1. Transport

- WebSocket, messages **texte**, un objet **JSON** par trame, encodé en UTF-8.
- La connexion est authentifiée par un jeton de session court délivré par Bet360 (SPEC §5). **La façon de transmettre le jeton n'est pas fixée ici** : elle dépend de la question Q-13 (format, durée, renouvellement du jeton) et sera écrite en J3-Y1.
- Aucun message ne porte de `playerId` : la passerelle le tire de la session authentifiée.
- À la connexion et à chaque reconnexion, le serveur envoie `state.sync`, puis `history.rounds`.
- Un compte, une session active : une seconde connexion du même compte **remplace** la première (R-6, D-024). L'ancienne reçoit `session.replaced`, puis est fermée avec le code WebSocket **4001** (`WS_CLOSE_CODES.sessionReplaced`). Les mises du joueur ne sont pas touchées.

## 2. Règles communes

### 2.1 Forme des messages

- Chaque message est un objet avec un champ `type` de la forme `domaine.action` (une exception : `error`).
- **Objets stricts.** Un champ inconnu fait refuser le message, dans les deux sens. Un type inconnu aussi.
- **Pas de champ optionnel.** Un champ sans valeur vaut `null` ; il n'est jamais omis.
- Les identifiants (`roundId`, `betId`, `requestId`) font 1 à 64 caractères parmi `A-Z a-z 0-9 _ -`. Un UUID convient.

### 2.2 Unités

| Grandeur | Champs | Forme |
| --- | --- | --- |
| Montant | `amount`, `payout`, `balance` | Entier de francs CFA (XOF). `amount` et `payout` : au moins 1. `balance` : 0 ou plus, ou `null` si le solde n'a pas pu être lu |
| Multiplicateur | `autoCashout`, `multiplier`, `crashPoint`, `maxMultiplierCents` | **Entier de centièmes** : 2,37x s'écrit `237` ; 1,00x s'écrit `100`. Jamais de nombre à virgule |
| Marge | `houseEdgeBps` | Entier de points de base : 3 % s'écrit `300` |
| Heure | `closesAt`, `startedAt`, `serverTime` | Heure murale du serveur, en millisecondes depuis le 1er janvier 1970 UTC |
| Empreinte, graine | `seedHash`, `seed` | 64 caractères hexadécimaux minuscules |

**Forme des multiplicateurs côté client (fixée ici).** Les noms de SPEC §5 sont conservés (`autoCashout`, `multiplier`, `crashPoint`) et leur valeur est un entier de centièmes, comme dans les contrats internes (`autoCashoutCents`, `multiplierCents`, `crashPointCents`). Il n'y a donc **aucune conversion**, ni à la passerelle ni ailleurs, et aucun nombre à virgule ne circule. Le client divise par 100 pour l'affichage seulement. Les deux paramètres du tirage gardent le nom et l'unité de `@shivala/fairness` (`houseEdgeBps`, `maxMultiplierCents`) : le joueur les passe tels quels à la fonction de vérification.

**Heures.** Elles servent à l'affichage (compte à rebours, animation de la courbe). Aucune décision d'argent ne s'appuie sur elles : la fermeture des mises et l'instant d'arrêt sont jugés par le moteur sur sa propre horloge (D-013, D-035). Le client estime son décalage avec le serveur à partir de `serverTime` (`state.sync`, `sync.heartbeat`).

### 2.3 Idempotence

`bet.place` et `bet.cashout` portent un `requestId` généré par le client. Rejouer la même demande (même `requestId`, même contenu) donne la même réponse, sans second effet. Le même `requestId` avec un contenu différent est refusé (`REQUEST_ID_CONFLICT`). `bet.cancel` n'a pas de `requestId` dans SPEC §5 : la mise elle-même sert de clé, une mise ne s'annule qu'une fois.

Sans réponse (coupure, `SERVICE_UNAVAILABLE`), le client **rejoue avec le même `requestId`** ; il n'en génère jamais un nouveau pour la même intention.

### 2.4 Secret du point d'arrêt

`round.crashed` est le premier message d'une manche qui porte son point d'arrêt et sa graine. Tout message qui peut partir avant lui (`round.betting`, `round.started`, `feed.*`, `bet.*`, `sync.heartbeat`, `error`, `session.replaced`, et `state.sync` pour une manche en `BETTING` ou `RUNNING`) est un objet strict **sans aucun champ capable de les porter**. Un test parcourt les schémas pour le prouver (`packages/protocol/src/client/secrecy.test.ts`).

### 2.5 Erreurs

Un refus porte un **code stable en anglais** (`ErrorCode` de `@shivala/protocol`), jamais un message interne ni une trace. Le texte montré au joueur est choisi par le client à partir du code.

## 3. Version et compatibilité

- `PROTOCOL_VERSION` est un entier. Le serveur l'annonce dans `state.sync` (`protocolVersion`).
- Les objets étant stricts, **tout changement d'un message est incompatible** (champ ajouté, retiré, renommé, valeur élargie, nouveau type de message, nouveau code d'erreur) : il augmente la version de 1, passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.
- Le client et les services sont construits sur la même version de `@shivala/protocol` et déployés ensemble. Un client qui reçoit un `protocolVersion` différent du sien, ou un message qu'il ne sait pas valider, **n'envoie plus aucune demande** et recharge l'application.
- La passerelle répond `error` / `INVALID_MESSAGE` à un message qu'elle ne sait pas valider ; elle ne devine pas.

## 4. Vue d'ensemble

| Sens | Message | Origine | Destinataire | Quand |
| --- | --- | --- | --- | --- |
| Serveur → client | `round.betting` | SPEC §5 + D-039 | Tous | Ouverture des mises |
| Serveur → client | `round.started` | SPEC §5 | Tous | Début de la montée |
| Serveur → client | `round.crashed` | SPEC §5 | Tous | Arrêt |
| Serveur → client | `feed.bet` | SPEC §5 | Tous | Une mise est acceptée |
| Serveur → client | `feed.cashout` | SPEC §5 | Tous | Un encaissement est confirmé |
| Client → serveur | `bet.place` | SPEC §5 | — | Pendant `BETTING` |
| Client → serveur | `bet.cancel` | SPEC §5 | — | Pendant `BETTING` |
| Client → serveur | `bet.cashout` | SPEC §5 | — | Pendant `RUNNING` |
| Serveur → client | `bet.accepted` | SPEC §5 | Le joueur | Réponse à `bet.place` |
| Serveur → client | `bet.rejected` | SPEC §5 | Le joueur | Réponse à `bet.place` |
| Serveur → client | `bet.cashed` | SPEC §5 | Le joueur | Encaissement confirmé |
| Serveur → client | `state.sync` | SPEC §5 | Le joueur | Connexion et reconnexion |
| Serveur → client | `bet.cancelled` | Ajout | Le joueur | Réponse à `bet.cancel` |
| Serveur → client | `bet.cancel_rejected` | Ajout | Le joueur | Réponse à `bet.cancel` |
| Serveur → client | `bet.cashout_rejected` | Ajout | Le joueur | Réponse à `bet.cashout` |
| Serveur → client | `round.voided` | Ajout | Tous | Manche invalidée |
| Serveur → client | `sync.heartbeat` | Ajout | Tous | Toutes les secondes |
| Serveur → client | `error` | Ajout | Le joueur | Demande impossible à traiter |
| Serveur → client | `session.replaced` | Ajout | Le joueur | Session évincée |
| Serveur → client | `history.rounds` | Ajout | Le joueur | Après `state.sync` |

Déroulé d'une manche vu du client : `round.betting` → (`bet.place` → `bet.accepted`) → `round.started` → (`bet.cashout` → `bet.cashed`) → `round.crashed` → `round.betting` de la manche suivante. `SETTLED` n'a pas de message propre : la manche suivante s'annonce par son `round.betting`.

## 5. Messages de SPEC §5

### 5.1 `round.betting` — serveur → tous

Ouverture des mises d'une nouvelle manche.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `seedHash` | empreinte | SHA-256 de la graine de la manche, publiée avant les mises |
| `houseEdgeBps` | entier, 0 à 9999 | Marge appliquée au tirage de cette manche, en points de base |
| `maxMultiplierCents` | entier ≥ 101 | Multiplicateur maximal de cette manche, en centièmes |
| `closesAt` | heure | Fin indicative des mises ; l'horloge du moteur décide |

> **Ajout à SPEC §5, décidé par le produit (D-039, 2026-11-28).** SPEC §5 ne donne à `round.betting` que `roundId`, `seedHash` et `closesAt`. `houseEdgeBps` et `maxMultiplierCents` y sont ajoutés par décision du décideur produit, à la suite de l'écart EC-11 de `TEST-REPORT.md` : la marge et le multiplicateur maximal applicables à une manche sont **publiés avant l'ouverture des mises**, pour que le joueur puisse les inclure dans sa vérification. Avec la graine révélée et le sel public, ce sont les paramètres de `computeCrashPoint` de `@shivala/fairness`, dans ses unités.

```json
{
  "type": "round.betting",
  "roundId": "r-000042",
  "seedHash": "abababababababababababababababababababababababababababababababab",
  "houseEdgeBps": 300,
  "maxMultiplierCents": 100000,
  "closesAt": 1795000006000
}
```

### 5.2 `round.started` — serveur → tous

Les mises sont fermées, la course part. Le client anime la courbe à partir de `startedAt` (SPEC §3) ; seule la valeur du serveur compte pour les gains.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `startedAt` | heure | Début de la montée, heure du serveur |

```json
{
  "type": "round.started",
  "roundId": "r-000042",
  "startedAt": 1795000006000
}
```

### 5.3 `round.crashed` — serveur → tous

Point d'arrêt atteint. Premier message de la manche qui porte le point d'arrêt et la graine. Les mises encore actives sont perdues ; le client le déduit, il n'y a pas de message par mise perdue.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `crashPoint` | centièmes, ≥ 100 | Point d'arrêt (`250` = 2,50x) |
| `seed` | graine | Graine révélée ; son SHA-256 égale le `seedHash` annoncé |

```json
{
  "type": "round.crashed",
  "roundId": "r-000042",
  "crashPoint": 250,
  "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
}
```

### 5.4 `feed.bet` — serveur → tous

Flux public : une mise vient d'être acceptée.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `player` | texte, 1 à 32 caractères | Pseudo masqué. **Format et source non décidés (R-8)** : le schéma ne borne que la longueur. Jamais un identifiant de joueur |
| `amount` | montant | Mise |

```json
{
  "type": "feed.bet",
  "roundId": "r-000042",
  "player": "A***a",
  "amount": 1000
}
```

### 5.5 `feed.cashout` — serveur → tous

Flux public : un encaissement vient d'être confirmé.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `player` | texte, 1 à 32 caractères | Pseudo masqué (R-8, voir `feed.bet`) |
| `amount` | montant | Mise |
| `multiplier` | centièmes, ≥ 100 | Multiplicateur de l'encaissement |
| `payout` | montant | Gain |

```json
{
  "type": "feed.cashout",
  "roundId": "r-000042",
  "player": "A***a",
  "amount": 1000,
  "multiplier": 137,
  "payout": 1370
}
```

### 5.6 `bet.place` — client → serveur

Placer une mise, pendant `BETTING`. Réponse : `bet.accepted` ou `bet.rejected` (ou `error` si la demande n'a pas pu être traitée).

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche visée, celle du dernier `round.betting` |
| `slot` | `1` ou `2` | Emplacement de la mise |
| `amount` | montant | Mise : entier, au moins 1, au plus `Number.MAX_SAFE_INTEGER`. Les bornes du jeu (`minBet`, `maxBet`) sont vérifiées par le service de mises |
| `autoCashout` | centièmes ≥ 101, ou `null` | Cible d'encaissement automatique (`250` = 2,50x) ; `null` : pas de cible. Minimum 1,01x (R-4) |
| `requestId` | identifiant | Clé d'idempotence générée par le client |

```json
{
  "type": "bet.place",
  "roundId": "r-000042",
  "slot": 1,
  "amount": 1000,
  "autoCashout": 250,
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70"
}
```

### 5.7 `bet.cancel` — client → serveur

Annuler une mise, pendant `BETTING`. Réponse : `bet.cancelled` ou `bet.cancel_rejected`.

| Champ | Type | Sens |
| --- | --- | --- |
| `betId` | identifiant | Mise à annuler, reçue dans `bet.accepted` |

```json
{
  "type": "bet.cancel",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11"
}
```

### 5.8 `bet.cashout` — client → serveur

Encaisser une mise, pendant `RUNNING`. Le multiplicateur retenu est celui de l'heure de réception **par le moteur** (D-013), arrondi au centième inférieur (R-3) : le client n'envoie ni multiplicateur ni heure. Réponse : `bet.cashed` ou `bet.cashout_rejected`.

| Champ | Type | Sens |
| --- | --- | --- |
| `betId` | identifiant | Mise à encaisser |
| `requestId` | identifiant | Clé d'idempotence générée par le client |

```json
{
  "type": "bet.cashout",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "requestId": "5b1e7c42-0c6d-4b4e-8f0a-6a1d2c3b4e5f"
}
```

### 5.9 `bet.accepted` — serveur → joueur

La mise est débitée **et** prise en compte par le moteur : elle joue (D-035).

| Champ | Type | Sens |
| --- | --- | --- |
| `requestId` | identifiant | Celui du `bet.place` |
| `betId` | identifiant | Mise créée |
| `roundId`, `slot`, `amount`, `autoCashout` | — | Repris de la demande |
| `balance` | solde ou `null` | Solde après débit |

```json
{
  "type": "bet.accepted",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "slot": 1,
  "amount": 1000,
  "autoCashout": 250,
  "balance": 24000
}
```

### 5.10 `bet.rejected` — serveur → joueur

La mise est refusée ; rien ne reste débité.

| Champ | Type | Sens |
| --- | --- | --- |
| `requestId` | identifiant | Celui du `bet.place` |
| `roundId`, `slot` | — | Repris de la demande |
| `code` | `BetRejectionCode` | Motif : `BETTING_CLOSED`, `ROUND_NOT_FOUND`, `SLOT_TAKEN`, `AMOUNT_BELOW_MIN`, `AMOUNT_ABOVE_MAX`, `AUTO_CASHOUT_OUT_OF_RANGE`, `ROUND_EXPOSURE_EXCEEDED`, `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `WALLET_UNAVAILABLE`, `REQUEST_ID_CONFLICT`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` |
| `betId` | identifiant ou `null` | Mise refusée, si elle a été enregistrée |
| `balance` | solde ou `null` | Solde connu |

```json
{
  "type": "bet.rejected",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70",
  "roundId": "r-000042",
  "slot": 1,
  "code": "INSUFFICIENT_FUNDS",
  "betId": null,
  "balance": 400
}
```

### 5.11 `bet.cashed` — serveur → joueur

Encaissement confirmé, qu'il soit demandé par le joueur, automatique ou d'office. Un joueur peut donc le recevoir sans avoir envoyé `bet.cashout`. La course continue (SPEC §10).

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId` | identifiants | Mise et manche |
| `requestId` | identifiant ou `null` | Celui du `bet.cashout` si `kind` vaut `MANUAL`, sinon `null` |
| `kind` | `MANUAL`, `AUTO`, `MAX_PAYOUT`, `MAX_MULTIPLIER` | Demande du joueur ; cible automatique atteinte ; gain maximal par mise atteint ; multiplicateur maximal atteint (R-1) |
| `multiplier` | centièmes, ≥ 100 | Multiplicateur de l'encaissement |
| `payout` | montant | Gain, en francs entiers |
| `balance` | solde ou `null` | Solde connu à la décision ; il n'attend pas le crédit du portefeuille (R-11) |

```json
{
  "type": "bet.cashed",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "requestId": "5b1e7c42-0c6d-4b4e-8f0a-6a1d2c3b4e5f",
  "kind": "MANUAL",
  "multiplier": 137,
  "payout": 1370,
  "balance": 25370
}
```

### 5.12 `state.sync` — serveur → joueur

État complet, envoyé à la connexion et à chaque reconnexion : il suffit à reconstruire l'écran (SPEC §9, §10).

| Champ | Type | Sens |
| --- | --- | --- |
| `protocolVersion` | entier ≥ 1 | Version du protocole parlée par le serveur (§3) |
| `serverTime` | heure | Heure du serveur à la construction du message |
| `round` | objet ou `null` | Manche en cours (ci-dessous) ; `null` s'il n'y en a pas (démarrage ou bascule du moteur) |
| `bets` | liste | Mises du joueur dans cette manche, **quel que soit leur statut** (une mise déjà encaissée y figure). Vide s'il n'y en a pas |
| `balance` | solde ou `null` | Solde connu |

`round` a une forme par état. Les formes `BETTING` et `RUNNING` n'ont aucun champ pour le point d'arrêt ou la graine.

| `state` | Champs |
| --- | --- |
| `BETTING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `closesAt` |
| `RUNNING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `startedAt` |
| `CRASHED` | les mêmes que `RUNNING`, plus `crashPoint`, `seed` |
| `SETTLED` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `startedAt` (ou `null` si la manche a été invalidée pendant `BETTING`), `voided`, `crashPoint`, `seed` |

Chaque élément de `bets` :

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId`, `slot`, `amount` | — | Mise |
| `autoCashout` | centièmes ≥ 101, ou `null` | Cible automatique |
| `status` | `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `CANCELLED`, `REFUNDED` | Statut (SPEC §7) |
| `multiplier` | centièmes ou `null` | Multiplicateur d'encaissement si `CASHED` |
| `payout` | montant ou `null` | Gain si `CASHED` |

Pendant `RUNNING`, le client reprend l'animation à `exp(k × (heure serveur estimée − startedAt))`.

```json
{
  "type": "state.sync",
  "protocolVersion": 1,
  "serverTime": 1795000009500,
  "round": {
    "state": "RUNNING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "startedAt": 1795000006000
  },
  "bets": [
    {
      "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
      "roundId": "r-000042",
      "slot": 1,
      "amount": 1000,
      "autoCashout": 250,
      "status": "ACTIVE",
      "multiplier": null,
      "payout": null
    },
    {
      "betId": "9d1b6c0f-2a4e-4f7b-8c3d-5e6f7a8b9c0d",
      "roundId": "r-000042",
      "slot": 2,
      "amount": 1000,
      "autoCashout": null,
      "status": "CASHED",
      "multiplier": 137,
      "payout": 1370
    }
  ],
  "balance": 24370
}
```

Pendant `BETTING`, sans mise :

```json
{
  "type": "state.sync",
  "protocolVersion": 1,
  "serverTime": 1795000000000,
  "round": {
    "state": "BETTING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "closesAt": 1795000006000
  },
  "bets": [],
  "balance": 25000
}
```

Après l'arrêt :

```json
{
  "type": "state.sync",
  "protocolVersion": 1,
  "serverTime": 1795000022000,
  "round": {
    "state": "CRASHED",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "startedAt": 1795000006000,
    "crashPoint": 250,
    "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
  },
  "bets": [],
  "balance": 25000
}
```

## 6. Ajouts hors SPEC §5

> **Ajouts hors SPEC §5, à valider par Awa (D-029).** Ces messages sont absents du tableau de SPEC §5 mais nécessaires : sans eux, une demande resterait sans réponse ou une règle de SPEC §8 n'aurait pas de message. Ils sont proposés ici ; ils ne sont pas dans la spécification tant qu'Awa ne les a pas validés. Dans le code, ils sont marqués `inSpec: false` (`SERVER_MESSAGE_CATALOG`).

### 6.1 `bet.cancelled` — serveur → joueur

Réponse à `bet.cancel` : la mise est annulée et son débit annulé, après confirmation du moteur (D-035).

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId` | identifiants | Mise annulée et sa manche |
| `balance` | solde ou `null` | Solde connu |

```json
{
  "type": "bet.cancelled",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "balance": 25000
}
```

### 6.2 `bet.cancel_rejected` — serveur → joueur

Réponse à `bet.cancel` : annulation refusée, la mise est inchangée.

| Champ | Type | Sens |
| --- | --- | --- |
| `betId` | identifiant | Mise visée |
| `code` | `CancelRejectionCode` | `BETTING_CLOSED`, `BET_NOT_FOUND`, `BET_NOT_ACTIVE`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` |

```json
{
  "type": "bet.cancel_rejected",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "code": "BETTING_CLOSED"
}
```

### 6.3 `bet.cashout_rejected` — serveur → joueur

Réponse à `bet.cashout` : encaissement refusé par le moteur (D-036). `CASHOUT_TOO_LATE` n'est jamais envoyé avant que le moteur ait lui-même constaté l'arrêt de la manche : ce refus ne peut pas annoncer l'arrêt en avance.

| Champ | Type | Sens |
| --- | --- | --- |
| `betId` | identifiant | Mise visée |
| `requestId` | identifiant | Celui du `bet.cashout` |
| `code` | `CashoutRejectionCode` | `BET_NOT_FOUND`, `BET_NOT_ACTIVE`, `ROUND_NOT_RUNNING`, `CASHOUT_TOO_LATE` |

```json
{
  "type": "bet.cashout_rejected",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "requestId": "5b1e7c42-0c6d-4b4e-8f0a-6a1d2c3b4e5f",
  "code": "CASHOUT_TOO_LATE"
}
```

### 6.4 `round.voided` — serveur → tous

Manche invalidée (SPEC §8, « Pannes » ; D-037) : les encaissements déjà confirmés restent acquis, les mises en attente ou actives sont remboursées. La graine est révélée quand même. Il n'y a pas de `round.crashed` pour cette manche, ni de message par mise remboursée : le client le déduit, et retrouve statuts et solde au `state.sync` suivant.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche invalidée |
| `voidedInState` | `BETTING` ou `RUNNING` | État de la manche à l'invalidation |
| `crashPoint` | centièmes, ≥ 100 | Point d'arrêt que la manche aurait eu, pour qu'elle reste vérifiable |
| `seed` | graine | Graine révélée |

```json
{
  "type": "round.voided",
  "roundId": "r-000042",
  "voidedInState": "RUNNING",
  "crashPoint": 250,
  "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
}
```

### 6.5 `sync.heartbeat` — serveur → tous

Battement de synchronisation (SPEC §5 : « heure serveur », toutes les secondes — `syncIntervalMs`). SPEC §5 l'exige sans lui donner de nom ni de forme. Le client y recale son estimation de l'heure du serveur. `roundId` et `state` lui permettent de voir qu'il a manqué un message `round.*` (la diffusion peut en perdre) : dans ce cas il se reconnecte et reçoit `state.sync`.

| Champ | Type | Sens |
| --- | --- | --- |
| `serverTime` | heure | Heure du serveur à l'émission |
| `roundId` | identifiant ou `null` | Manche en cours |
| `state` | `BETTING`, `RUNNING`, `CRASHED`, `SETTLED` ou `null` | État de la manche en cours |

```json
{
  "type": "sync.heartbeat",
  "serverTime": 1795000007000,
  "roundId": "r-000042",
  "state": "RUNNING"
}
```

### 6.6 `error` — serveur → joueur

Erreur générique : la demande n'a pas pu être traitée et aucune réponse propre ne s'applique (message invalide, limite de débit, service interne indisponible…).

| Champ | Type | Sens |
| --- | --- | --- |
| `code` | `ErrorCode` | En pratique : `INVALID_MESSAGE`, `UNAUTHENTICATED`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` |
| `requestId` | identifiant ou `null` | Celui de la demande en cause, s'il a pu être lu |

Après `SERVICE_UNAVAILABLE`, l'issue de la demande est **inconnue** : le client la rejoue avec le même `requestId`.

```json
{
  "type": "error",
  "code": "RATE_LIMITED",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70"
}
```

### 6.7 `session.replaced` — serveur → joueur

Éviction (R-6, D-024) : le même compte a ouvert une autre connexion, qui remplace celle-ci. C'est le dernier message de la connexion ; le serveur la ferme ensuite avec le code WebSocket 4001. Les mises du joueur ne sont pas touchées. **Le client évincé ne se reconnecte pas de lui-même** (sinon deux onglets s'évinceraient sans fin) : il affiche un écran « session ouverte ailleurs » et attend une action du joueur.

| Champ | Type | Sens |
| --- | --- | --- |
| `code` | `SESSION_REPLACED` | Code stable |

```json
{
  "type": "session.replaced",
  "code": "SESSION_REPLACED"
}
```

### 6.8 `history.rounds` — serveur → joueur

Dernières manches terminées, la plus récente d'abord, 50 au plus (`HISTORY_MAX_ROUNDS`). Envoyé une fois, juste après `state.sync`, pour l'historique et la page de vérification (SPEC §4, §10). La liste peut être vide. Le client la complète ensuite lui-même à chaque `round.crashed` ou `round.voided`.

Chaque élément de `rounds` :

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId`, `seedHash` | — | Manche et empreinte annoncée |
| `houseEdgeBps`, `maxMultiplierCents` | — | Paramètres du tirage publiés à l'ouverture (D-039) |
| `crashPoint` | centièmes, ≥ 100 | Point d'arrêt |
| `seed` | graine | Graine révélée |
| `voided` | booléen | `true` si la manche a été invalidée : `crashPoint` est celui qu'elle aurait eu |

```json
{
  "type": "history.rounds",
  "rounds": [
    {
      "roundId": "r-000041",
      "seedHash": "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef",
      "houseEdgeBps": 300,
      "maxMultiplierCents": 100000,
      "crashPoint": 100,
      "seed": "abababababababababababababababababababababababababababababababab",
      "voided": false
    }
  ]
}
```

## 7. Utilisation dans le code

```ts
import { parseClientMessage, parseServerMessage } from '@shivala/protocol';

const parsed = parseClientMessage(frameText); // texte de la trame, ou valeur déjà décodée
if (parsed.ok) {
  switch (parsed.value.type) { /* 'bet.place' | 'bet.cancel' | 'bet.cashout' */ }
} else {
  // parsed.error : { code: 'INVALID_MESSAGE', reason, type, requestId, issues }
}
```

- Les deux fonctions ne lèvent jamais d'exception. `reason` vaut `INVALID_JSON`, `NOT_AN_OBJECT`, `UNKNOWN_TYPE` ou `INVALID_FIELDS`. `issues` se journalise ; il n'est jamais envoyé au joueur.
- Schémas par message (`betPlaceMessageSchema`, `roundBettingMessageSchema`…), unions `clientMessageSchema` / `serverMessageSchema`, types `ClientMessage` / `ServerMessage`, catalogues `CLIENT_MESSAGE_CATALOG` / `SERVER_MESSAGE_CATALOG`, exemples `CLIENT_MESSAGE_EXAMPLES` / `SERVER_MESSAGE_EXAMPLES` / `STATE_SYNC_EXAMPLES`.
- Diffusion interne : le moteur et le service de mises publient des messages déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)` ; la passerelle transmet `message` à `audience` sans le transformer.

## 8. Points ouverts

| Sujet | État |
| --- | --- |
| Transmission du jeton de session à l'ouverture de la connexion | Non fixée : attend Q-13 ; à écrire en J3-Y1 |
| Format et source du pseudo masqué (`player`) | Question produit R-8, ouverte |
| Sel public du tirage | Question produit R-10, ouverte. Il n'est dans aucun message : fixé une fois, publié hors protocole (`FAIRNESS.md`) |
| Paramètres dont le client a besoin et qu'aucun message ne porte : coefficient de la courbe (`growthRatePerMs`), mise minimale et maximale, gain maximal par mise | **Non couvert.** Demande faite à Awa dans le journal : ils sont configurables, donc le client ne doit pas les figer dans son code |
| Source de `houseEdgeBps` / `maxMultiplierCents` pour `state.sync`, et de `history.rounds` | Demandes faites à Awa et à Mariam dans le journal (instantané public de la manche, route de l'API interne des mises) |
| Resynchronisation sans reconnexion | Non prévue : un client qui constate un écart par `sync.heartbeat` se reconnecte. À revoir en J3-Y2 si la mesure le demande |
| Validation des ajouts du §6 | Attend la relecture d'Awa (J1-A2) |
