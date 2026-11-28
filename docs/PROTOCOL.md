# Protocole temps réel client ↔ serveur

Auteur : Yao (tâches J1-Y1, J1-CY1). Référence : [`SPEC.md`](SPEC.md) §5 (fait foi), §3, §8, §10 ; [`DECISIONS.md`](DECISIONS.md) ; [`ARCHITECTURE.md`](ARCHITECTURE.md) §8.

Ce document décrit chaque message échangé entre le client de jeu et la passerelle : sens, moment d'envoi, champs, exemple. **Le code fait foi pour les champs** : `packages/protocol/src/client/`, exporté par `@shivala/protocol`. Un test valide tous les exemples JSON de ce document contre les schémas ; un exemple faux fait échouer `npm test`.

Version du protocole : **2** (`PROTOCOL_VERSION`). Ce que la version 2 change : §3.1.

## 1. Transport

- WebSocket, messages **texte**, un objet **JSON** par trame, encodé en UTF-8.
- La connexion est authentifiée par un jeton de session court délivré par Bet360 (SPEC §5). **La façon de transmettre le jeton n'est pas fixée ici** : elle dépend de la question Q-13 (format, durée, renouvellement du jeton) et sera écrite en J3-Y1.
- Aucun message ne porte de `playerId` : la passerelle le tire de la session authentifiée.
- À la connexion et à chaque reconnexion, le serveur envoie `state.sync`, puis `history.rounds`. Ce second message ne contient que des manches terminées, jamais la manche en cours (§2.4).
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
| Montant | `amount`, `payout`, `balance`, `minBet`, `maxBet`, `maxPayoutPerBet` | Entier de francs CFA (XOF), au moins 1. `balance` : 0 ou plus, ou `null` si le solde n'a pas pu être lu |
| Multiplicateur | `autoCashout`, `multiplier`, `crashPoint`, `maxMultiplierCents` | **Entier de centièmes** : 2,37x s'écrit `237` ; 1,00x s'écrit `100`. Jamais de nombre à virgule |
| Marge | `houseEdgeBps` | Entier de points de base : 3 % s'écrit `300` |
| Coefficient de la courbe | `growthRatePerMs` | Nombre strictement positif, par milliseconde (`0.00006`). **Seul nombre à virgule du protocole** : il sert à animer la courbe, jamais à calculer un montant ni un multiplicateur retenu (D-046) |
| Heure | `closesAt`, `startedAt`, `serverTime` | Heure murale du serveur, en millisecondes depuis le 1er janvier 1970 UTC |
| Empreinte, graine | `seedHash`, `seed` | 64 caractères hexadécimaux minuscules |

**Forme des multiplicateurs côté client (D-045).** Les noms de SPEC §5 sont conservés (`autoCashout`, `multiplier`, `crashPoint`) et leur valeur est un entier de centièmes, comme dans les contrats internes (`autoCashoutCents`, `multiplierCents`, `crashPointCents`). Il n'y a donc **aucune conversion**, ni à la passerelle ni ailleurs, et aucun nombre à virgule ne circule. Le client divise par 100 pour l'affichage seulement. Les deux paramètres du tirage gardent le nom et l'unité de `@shivala/fairness` (`houseEdgeBps`, `maxMultiplierCents`) : le joueur les passe tels quels à la fonction de vérification. Règle générale (D-045) : un champ que SPEC §5 nomme garde son nom ; tout autre champ porte son unité dans son nom.

Risque connu de ces noms sans unité : `autoCashout: 250` signifie 2,50x, pas 250x. Le schéma refuse un multiplicateur non entier et une cible inférieure à `101` ; le client convertit dans un seul module (J4-I2) et affiche la cible **renvoyée par `bet.accepted`**, pas la saisie locale (J4-I4).

**Heures.** Elles servent à l'affichage (compte à rebours, animation de la courbe). Aucune décision d'argent ne s'appuie sur elles : la fermeture des mises et l'instant d'arrêt sont jugés par le moteur sur sa propre horloge (D-013, D-035). Le client estime son décalage avec le serveur à partir de `serverTime` (`state.sync`, `sync.heartbeat`).

### 2.3 Idempotence

Les trois demandes du client (`bet.place`, `bet.cancel`, `bet.cashout`) portent un `requestId` généré par le client, et la réponse le reprend. Sans réponse (coupure, `error` / `SERVICE_UNAVAILABLE`), le client **rejoue avec le même `requestId`** ; il n'en génère jamais un nouveau pour la même intention.

- **`bet.place`.** Le `requestId` est la clé d'idempotence : rejouer la même demande (même `requestId`, même contenu) donne la même réponse, sans second effet. Le même `requestId` avec un contenu différent est refusé (`REQUEST_ID_CONFLICT`).
- **`bet.cashout`.** Une mise ne s'encaisse qu'une fois : rejouer la demande ne donne jamais un second gain. `REQUEST_ID_CONFLICT` ne fait pas partie des refus d'un encaissement (`CashoutRejectionCode`) : la réponse à un `requestId` réutilisé pour une autre mise n'est pas fixée (EC-29, §8).
- **`bet.cancel`.** SPEC §5 ne lui donne pas de `requestId` ; la version 2 l'ajoute (EC-28), pour que toute demande d'argent en porte un (SPEC §1), que la réponse désigne la demande et qu'un `error` puisse la nommer. **La clé d'idempotence de l'annulation reste la mise** : une mise ne s'annule qu'une fois, et le `txId` du remboursement dérive de la mise, pas du `requestId`. Rejouer `bet.cancel` pour une mise déjà annulée, avec le même `requestId` ou un autre, donne de nouveau `bet.cancelled` (première réponse, règle de l'API interne des mises) et aucun second mouvement d'argent. La passerelle ne transmet pas ce `requestId` au service de mises : elle le recopie dans la réponse.

La portée d'un `requestId` (unique par joueur, ou pour tout le jeu) n'est pas fixée (EC-29, §8). Un UUID tiré au hasard par le client convient dans les deux cas.

### 2.4 Secret du point d'arrêt

`round.crashed` est le premier message d'une manche qui porte son point d'arrêt et sa graine ; pour une manche invalidée, c'est `round.voided`.

- **Messages sans résultat.** `round.betting`, `round.started`, `feed.*`, `bet.*`, `sync.heartbeat`, `error`, `session.replaced` sont des objets stricts **sans aucun champ capable de porter un point d'arrêt ou une graine**. `state.sync` non plus, pour une manche en `BETTING` ou `RUNNING`, ni dans ses listes de mises.
- **Messages qui portent un résultat.** Quatre messages ont les champs `crashPoint` et `seed` : `round.crashed` et `round.voided` (émis par le moteur à la fin de la manche, jamais avant), `state.sync` dans ses seules formes `CRASHED` et `SETTLED`, et `history.rounds`.
- **`history.rounds` part alors qu'une manche peut être en cours** (il suit `state.sync` à chaque connexion). Il ne liste que des manches **terminées** : celles dont l'arrêt ou l'invalidation est enregistré en base (D-047). Le schéma l'impose : le message nomme la manche dont le résultat est encore secret (`openRoundId`), et **une liste qui contient cette manche, ou deux fois la même manche, n'est pas un message valide** (§6.8). Qui construit le message le valide avant de l'émettre (D-053) ; le client le valide à la réception et vérifie que `openRoundId` désigne bien la manche du `state.sync` qu'il vient de recevoir.

Un test parcourt les schémas pour le prouver (`packages/protocol/src/client/secrecy.test.ts`). Ce qu'un schéma ne peut pas voir — un serveur qui mentirait à la fois sur `openRoundId` et sur l'état de la manche, ou qui placerait une graine dans un champ d'une autre forme — relève de l'observation d'un serveur réel (`secrecy-monitor.ts` de `@shivala/tests`, J2-S1 et J3-S2).

### 2.5 Erreurs

Un refus porte un **code stable en anglais** (`ErrorCode` de `@shivala/protocol`), jamais un message interne ni une trace. Le texte montré au joueur est choisi par le client à partir du code.

### 2.6 Emplacements

Un joueur a deux emplacements de mise par manche (`slot` : `1` ou `2`). **Seule une mise en attente ou active occupe son emplacement.** Une mise refusée (`bet.rejected`) ou annulée (`bet.cancelled`) le libère : le joueur peut remiser aussitôt sur le même emplacement, dans la même manche, avec un nouveau `requestId` (décision produit du 2026-11-28, réponse à Q-17 et à EC-24). `SLOT_TAKEN` ne refuse donc qu'une mise sur un emplacement où une autre mise du joueur est en attente ou joue. Conséquence : dans `state.sync`, plusieurs mises d'une même manche peuvent porter le même `slot`, dont une au plus est en attente, active, encaissée, perdue ou remboursée.

## 3. Version et compatibilité

- `PROTOCOL_VERSION` est un entier. Le serveur l'annonce dans `state.sync` (`protocolVersion`).
- Les objets étant stricts, **tout changement d'un message est incompatible** (champ ajouté, retiré, renommé, valeur élargie, nouveau type de message, nouveau code d'erreur) : il augmente la version de 1, passe par une relecture d'Awa et une entrée dans `CHANGELOG.md`.
- Le client et les services sont construits sur la même version de `@shivala/protocol` et déployés ensemble. Un client qui reçoit un `protocolVersion` différent du sien, ou un message qu'il ne sait pas valider, **n'envoie plus aucune demande** et recharge l'application.
- La passerelle répond `error` / `INVALID_MESSAGE` à un message qu'elle ne sait pas valider ; elle ne devine pas.

### 3.1 Version 2 (J1-CY1)

| Message | Changement par rapport à la version 1 |
| --- | --- |
| `round.betting` | Ajout de `publicConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet`) : D-046 |
| `state.sync` | Ajout de `publicConfig` dans les quatre formes de `round` (D-046) ; ajout de `previousRoundBets` (EC-27) ; dans une mise, `multiplier` et `payout` sont renseignés si et seulement si `status` vaut `CASHED` |
| `bet.cancel` | Ajout de `requestId` (EC-28) |
| `bet.cancelled`, `bet.cancel_rejected` | Ajout de `requestId` |
| `history.rounds` | Ajout de `openRoundId` ; liste refusée si elle contient cette manche ou deux fois la même (EC-25) |

Aucun champ n'est retiré ni renommé. `protocolVersion` vaut `2`.

## 4. Vue d'ensemble

| Sens | Message | Origine | Destinataire | Quand |
| --- | --- | --- | --- | --- |
| Serveur → client | `round.betting` | SPEC §5 + D-039, D-046 | Tous | Ouverture des mises |
| Serveur → client | `round.started` | SPEC §5 | Tous | Début de la montée |
| Serveur → client | `round.crashed` | SPEC §5 | Tous | Arrêt |
| Serveur → client | `feed.bet` | SPEC §5 | Tous | Une mise est acceptée |
| Serveur → client | `feed.cashout` | SPEC §5 | Tous | Un encaissement est confirmé |
| Client → serveur | `bet.place` | SPEC §5 | — | Pendant `BETTING` |
| Client → serveur | `bet.cancel` | SPEC §5 + `requestId` | — | Pendant `BETTING` |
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

Qui construit chaque message, à partir de quoi et par quel chemin : §7.1 (D-053).

## 5. Messages de SPEC §5

### 5.1 `round.betting` — serveur → tous

Ouverture des mises d'une nouvelle manche.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche |
| `seedHash` | empreinte | SHA-256 de la graine de la manche, publiée avant les mises |
| `houseEdgeBps` | entier, 0 à 9999 | Marge appliquée au tirage de cette manche, en points de base |
| `maxMultiplierCents` | entier ≥ 101 | Multiplicateur maximal de cette manche, en centièmes |
| `publicConfig` | objet | Partie publique de la configuration de cette manche (ci-dessous) |
| `closesAt` | heure | Fin indicative des mises ; l'horloge du moteur décide |

`publicConfig` (`publicGameConfigSchema`, objet strict : aucune autre clé n'est acceptée) :

| Champ | Type | Sens |
| --- | --- | --- |
| `growthRatePerMs` | nombre > 0 | Coefficient `k` de la courbe `m(t) = exp(k × t)`, `t` en millisecondes (SPEC §3). Pour l'animation seulement |
| `minBet` | montant | Mise minimale |
| `maxBet` | montant | Mise maximale |
| `maxPayoutPerBet` | montant | Gain maximal par mise : une mise dont le gain l'atteint est encaissée d'office (`bet.cashed`, `kind` `MAX_PAYOUT`) |

> **Ajout à SPEC §5, décidé par le produit (D-039, 2026-11-28).** SPEC §5 ne donne à `round.betting` que `roundId`, `seedHash` et `closesAt`. `houseEdgeBps` et `maxMultiplierCents` y sont ajoutés par décision du décideur produit, à la suite de l'écart EC-11 de `TEST-REPORT.md` : la marge et le multiplicateur maximal applicables à une manche sont **publiés avant l'ouverture des mises**, pour que le joueur puisse les inclure dans sa vérification. Avec la graine révélée et le sel public, ce sont les paramètres de `computeCrashPoint` de `@shivala/fairness`, dans ses unités.

> **Ajout à SPEC §5, décision technique (D-046, 2026-11-28 ; écart EC-35).** `publicConfig` porte les quatre paramètres configurables dont le client a besoin pour animer la courbe et borner la saisie. Ils voyagent **avec la manche** : une configuration est figée pour la durée d'une manche et peut changer à la suivante. Le client ne code en dur aucune de ces valeurs et prend celles de la manche à laquelle il mise. C'est une aide à l'affichage et à la saisie : le service de mises contrôle chaque mise contre la configuration complète de la manche, quoi qu'affiche le client. Ne sont pas publiés : le plafond d'exposition par manche, les délais techniques, la limite de demandes.

```json
{
  "type": "round.betting",
  "roundId": "r-000042",
  "seedHash": "abababababababababababababababababababababababababababababababab",
  "houseEdgeBps": 300,
  "maxMultiplierCents": 100000,
  "publicConfig": {
    "growthRatePerMs": 0.00006,
    "minBet": 100,
    "maxBet": 100000,
    "maxPayoutPerBet": 5000000
  },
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

Point d'arrêt atteint. Premier message de la manche qui porte le point d'arrêt et la graine. Les mises encore actives sont perdues ; il n'y a pas de message par mise perdue, le client le déduit.

**Ce que le client ne doit pas déduire à tort (EC-27).** `bet.cashed` voyage par la diffusion et peut se perdre (§7.1). À `round.crashed`, une mise que le client croit encore active est affichée **« à confirmer », pas « perdue »**, dans chacun de ces cas, où un encaissement a pu être confirmé sans que le client le voie :

- le client a envoyé `bet.cashout` pour cette mise et n'a reçu ni `bet.cashed` ni `bet.cashout_rejected` ;
- la mise a une cible automatique inférieure ou égale au point d'arrêt (`autoCashout` ≤ `crashPoint` : l'encaissement automatique est gagné, R-2) ;
- le point d'arrêt égale `maxMultiplierCents` (toutes les mises actives sont encaissées d'office, R-1) ;
- `amount × crashPoint / 100` atteint `maxPayoutPerBet` (encaissement d'office possible).

Le client se resynchronise alors (reconnexion, puis `state.sync`) : la mise y figure avec son statut, et son gain si elle est encaissée, dans `bets` tant que la manche est la manche courante, puis dans `previousRoundBets` pendant la manche suivante (§5.12). Dans tous les autres cas, une mise encore active à `round.crashed` est perdue. Un message qui donne au joueur resté connecté le statut final de ses mises et son solde, sans reconnexion, est l'objet de J2-Y1.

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
| `slot` | `1` ou `2` | Emplacement de la mise. Libre s'il ne porte aucune mise en attente ou active du joueur dans cette manche (§2.6) |
| `amount` | montant | Mise : entier, au moins 1, au plus `Number.MAX_SAFE_INTEGER`. Les bornes du jeu (`minBet`, `maxBet` de `publicConfig`) sont vérifiées par le service de mises |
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

Annuler une mise, pendant `BETTING`. Réponse : `bet.cancelled` ou `bet.cancel_rejected` (ou `error` si la demande n'a pas pu être traitée).

| Champ | Type | Sens |
| --- | --- | --- |
| `betId` | identifiant | Mise à annuler, reçue dans `bet.accepted`. C'est elle la clé d'idempotence de l'annulation (§2.3) |
| `requestId` | identifiant | Identifiant de la demande, généré par le client et repris dans la réponse |

> **Ajout à SPEC §5 (version 2, écart EC-28).** SPEC §5 ne donne à `bet.cancel` que `betId`. `requestId` est ajouté pour que les trois demandes d'argent aient la même forme (SPEC §1). Il ne change pas la règle d'idempotence : voir §2.3.

```json
{
  "type": "bet.cancel",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "requestId": "7e2f9a10-4c3b-4d8e-9f21-0b6c5d4e3f2a"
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

La mise est refusée ; rien ne reste débité. **L'emplacement n'est pas occupé par la mise refusée** : le joueur peut remiser aussitôt sur le même emplacement, dans la même manche, avec un nouveau `requestId` (§2.6).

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
| `balance` | solde ou `null` | Dernier solde **lu au portefeuille** et connu à la décision ; il n'attend pas le crédit du gain (R-11) et peut donc ne pas l'inclure |

Le jeu ne détient aucun solde (SPEC §6) : `balance` n'est jamais une somme calculée par le jeu, et **le client n'y ajoute pas `payout` lui-même**. Dans l'exemple, le solde est celui lu après le débit de la mise (24 000) ; le gain de 1 370 y apparaîtra quand le portefeuille l'aura crédité. Comment le joueur resté connecté voit son solde après le crédit : J2-Y1 (écart EC-42).

```json
{
  "type": "bet.cashed",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "requestId": "5b1e7c42-0c6d-4b4e-8f0a-6a1d2c3b4e5f",
  "kind": "MANUAL",
  "multiplier": 137,
  "payout": 1370,
  "balance": 24000
}
```

### 5.12 `state.sync` — serveur → joueur

État complet, envoyé à la connexion et à chaque reconnexion : il suffit à reconstruire l'écran (SPEC §9, §10). Il n'est envoyé à aucun autre moment.

| Champ | Type | Sens |
| --- | --- | --- |
| `protocolVersion` | entier ≥ 1 | Version du protocole parlée par le serveur (§3) |
| `serverTime` | heure | Heure du serveur à la construction du message |
| `round` | objet ou `null` | Manche en cours (ci-dessous) ; `null` s'il n'y en a pas (démarrage ou bascule du moteur) |
| `bets` | liste | Mises du joueur dans cette manche, **quel que soit leur statut** (une mise déjà encaissée, annulée ou refusée y figure). Vide s'il n'y en a pas |
| `previousRoundBets` | liste | Mises du joueur dans la manche **terminée juste avant** `round` (la dernière manche arrêtée ou invalidée qui n'est pas `round`), quel que soit leur statut. Vide s'il n'y en a pas |
| `balance` | solde ou `null` | Dernier solde lu au portefeuille |

**Sources (D-053).** `round` est l'état public de la manche tenu par le moteur (`PublicRoundSnapshot`) : la passerelle le recopie en renommant les champs (§7.1), sans les heures internes ni `configVersion`. `bets`, `previousRoundBets` et `balance` viennent de la route `playerState` du service de mises.

**`previousRoundBets` (version 2, écart EC-27).** Un joueur qui se reconnecte après la fin d'une manche y trouve le sort de ses mises : un encaissement confirmé y est `CASHED`, avec son multiplicateur et son gain, même si `bet.cashed` s'est perdu. Sans ce champ, `state.sync` ne portait que les mises de la manche en cours et rien ne disait au joueur si son encaissement avait réussi. La liste ne couvre qu'**une** manche : le sort d'une mise plus ancienne n'est pas dans le protocole (historique des mises du joueur : hors de cette version). Le contrat interne `playerState` ne rend aujourd'hui que les mises de la manche non close : la demande d'extension est faite à Awa (§8).

`round` a une forme par état. Les formes `BETTING` et `RUNNING` n'ont aucun champ pour le point d'arrêt ou la graine.

| `state` | Champs |
| --- | --- |
| `BETTING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `closesAt` |
| `RUNNING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `startedAt` |
| `CRASHED` | les mêmes que `RUNNING`, plus `crashPoint`, `seed` |
| `SETTLED` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `startedAt` (ou `null` si la manche a été invalidée pendant `BETTING`), `voided`, `crashPoint`, `seed` |

`publicConfig` a la forme décrite au §5.1 : c'est la configuration publique **de cette manche** (D-046). Un joueur qui se connecte en pleine course a donc le coefficient de la courbe en cours.

Chaque élément de `bets` et de `previousRoundBets` :

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId`, `slot`, `amount` | — | Mise |
| `autoCashout` | centièmes ≥ 101, ou `null` | Cible automatique |
| `status` | `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `CANCELLED`, `REFUNDED` | Statut (SPEC §7) |
| `multiplier` | centièmes ou `null` | Multiplicateur d'encaissement si `CASHED`, sinon `null` |
| `payout` | montant ou `null` | Gain si `CASHED`, sinon `null` |

`multiplier` et `payout` sont renseignés **si et seulement si** `status` vaut `CASHED` : le schéma refuse une mise encaissée sans son gain, et un gain sur une mise qui ne l'est pas. Le schéma ne vérifie pas la cohérence entre le statut d'une mise et l'état de `round` (les deux sont lus à des sources différentes, à quelques millisecondes d'écart) : écart EC-38, §8.

Pendant `RUNNING`, le client reprend l'animation à `exp(growthRatePerMs × (heure serveur estimée − startedAt))`.

```json
{
  "type": "state.sync",
  "protocolVersion": 2,
  "serverTime": 1795000009500,
  "round": {
    "state": "RUNNING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 0.00006,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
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
  "previousRoundBets": [],
  "balance": 24370
}
```

Pendant `BETTING`, sans mise :

```json
{
  "type": "state.sync",
  "protocolVersion": 2,
  "serverTime": 1795000000000,
  "bets": [],
  "previousRoundBets": [],
  "balance": 25000,
  "round": {
    "state": "BETTING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 0.00006,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "closesAt": 1795000006000
  }
}
```

Après l'arrêt :

```json
{
  "type": "state.sync",
  "protocolVersion": 2,
  "serverTime": 1795000022000,
  "bets": [],
  "previousRoundBets": [],
  "balance": 25000,
  "round": {
    "state": "CRASHED",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 0.00006,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "startedAt": 1795000006000,
    "crashPoint": 250,
    "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
  }
}
```

Reconnexion pendant la manche suivante, après un encaissement confirmé dans la manche qui vient de finir :

```json
{
  "type": "state.sync",
  "protocolVersion": 2,
  "serverTime": 1795000026000,
  "bets": [],
  "previousRoundBets": [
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
  "balance": 25370,
  "round": {
    "state": "BETTING",
    "roundId": "r-000043",
    "seedHash": "1212121212121212121212121212121212121212121212121212121212121212",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 0.00006,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "closesAt": 1795000031000
  }
}
```

## 6. Ajouts hors SPEC §5

> **Ajouts hors SPEC §5, validés (D-044, 2026-11-28).** Ces huit messages sont absents du tableau de SPEC §5 mais nécessaires : sans eux, une demande resterait sans réponse ou une règle de SPEC §8 n'aurait pas de message. Ils font partie du protocole au même titre que les autres ; SPEC §5 n'est pas amendée et reste la liste minimale. Dans le code, ils sont marqués `inSpec: false` (`SERVER_MESSAGE_CATALOG`) : la mention dit d'où vient un message, pas qu'il est provisoire.

### 6.1 `bet.cancelled` — serveur → joueur

Réponse à `bet.cancel` : la mise est annulée et son débit annulé, après confirmation du moteur (D-035). **Son emplacement est libre** : le joueur peut remiser aussitôt dessus, dans la même manche (§2.6). Rejouer `bet.cancel` pour cette mise redonne ce message (§2.3).

| Champ | Type | Sens |
| --- | --- | --- |
| `requestId` | identifiant | Celui du `bet.cancel` auquel ce message répond |
| `betId`, `roundId` | identifiants | Mise annulée et sa manche |
| `balance` | solde ou `null` | Dernier solde lu au portefeuille |

```json
{
  "type": "bet.cancelled",
  "requestId": "7e2f9a10-4c3b-4d8e-9f21-0b6c5d4e3f2a",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "balance": 25000
}
```

### 6.2 `bet.cancel_rejected` — serveur → joueur

Réponse à `bet.cancel` : annulation refusée, la mise est inchangée.

| Champ | Type | Sens |
| --- | --- | --- |
| `requestId` | identifiant | Celui du `bet.cancel` auquel ce message répond |
| `betId` | identifiant | Mise visée |
| `code` | `CancelRejectionCode` | `BETTING_CLOSED`, `BET_NOT_FOUND`, `BET_NOT_ACTIVE`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` |

```json
{
  "type": "bet.cancel_rejected",
  "requestId": "7e2f9a10-4c3b-4d8e-9f21-0b6c5d4e3f2a",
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

Manche invalidée (SPEC §8, « Pannes » ; D-037) : les encaissements déjà confirmés restent acquis, les mises en attente ou actives sont remboursées. La graine est révélée quand même. Il n'y a pas de `round.crashed` pour cette manche, ni de message par mise remboursée : le client déduit que ses mises encore en attente ou actives sont remboursées.

**Limite connue (réserve 1 de D-044).** `state.sync` n'est envoyé qu'à la connexion : un joueur **resté connecté** ne reçoit, dans cette version, ni le statut `REFUNDED` de ses mises ni son solde après remboursement. Il ne les obtient qu'en se reconnectant (`bets` ou `previousRoundBets` de `state.sync`). L'argent est juste ; c'est l'affichage qui manque. La correction, sans appel supplémentaire au portefeuille, est l'objet de J2-Y1.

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

Battement de synchronisation (SPEC §5 : « heure serveur », toutes les secondes — `syncIntervalMs`). SPEC §5 l'exige sans lui donner de nom ni de forme. Le client y recale son estimation de l'heure du serveur. `roundId` et `state` lui permettent de voir qu'il a manqué un message `round.*` (la diffusion peut en perdre) : dans ce cas il se reconnecte et reçoit `state.sync`. Le battement ne signale pas la perte d'un message adressé au joueur (`bet.cashed`, `bet.cashout_rejected`) : pour ceux-là, la règle est au §5.3.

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

Dernières manches **terminées**, la plus récente d'abord, 50 au plus (`HISTORY_MAX_ROUNDS`, égal à `RECENT_ROUNDS_MAX`). Envoyé une fois, juste après `state.sync`, pour l'historique et la page de vérification (SPEC §4, §10). La liste peut être vide. Le client la complète ensuite lui-même à chaque `round.crashed` ou `round.voided`.

**Source (D-047).** La passerelle appelle la route `recentRounds` du service de mises, qui lit la table `rounds` : seules les manches dont l'arrêt ou l'invalidation est **enregistré** y figurent, avec leurs propres paramètres de tirage (D-039). La passerelle renomme `crashPointCents` en `crashPoint` et peut garder la réponse en mémoire le temps d'une manche. La liste n'est pas à elle seule une preuve de l'ordre des manches : le chaînage se vérifie graine par graine (`FAIRNESS.md` §5).

**Jamais la manche en cours (EC-25).** Ce message porte des points d'arrêt et des graines alors qu'une manche peut être en `BETTING` ou `RUNNING`. Trois règles, dont les deux premières sont dans le schéma :

1. `openRoundId` est obligatoire : c'est l'identifiant de la manche en `BETTING` ou `RUNNING` au moment où la liste est construite, ou `null` s'il n'y en a pas (pas de manche, ou manche déjà en `CRASHED` ou `SETTLED`). La passerelle y met la manche du `state.sync` qu'elle vient d'envoyer sur la même connexion (`openRoundIdOf(sync)`).
2. Un message dont `rounds` contient la manche `openRoundId`, ou deux fois la même manche, **est refusé par le schéma** : la passerelle ne peut pas l'émettre (elle valide avant d'émettre, D-053), le client ne l'accepte pas.
3. Le client vérifie que `openRoundId` égale `openRoundIdOf` du `state.sync` reçu juste avant. Un écart est une faute de protocole : il ignore la liste et se reconnecte.

| Champ | Type | Sens |
| --- | --- | --- |
| `openRoundId` | identifiant ou `null` | Manche dont le résultat est encore secret ; elle n'est jamais dans `rounds` |
| `rounds` | liste, 50 au plus | Manches terminées, la plus récente d'abord |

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
  "openRoundId": "r-000042",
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
- `openRoundIdOf(sync)` : identifiant de la manche d'un `state.sync` dont le résultat est encore secret, ou `null` (§6.8).
- Diffusion interne : le moteur et le service de mises publient des messages déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)` ; la passerelle transmet `message` à `audience` sans le transformer. Les réponses à `bet.place` et `bet.cancel` ne passent pas par la diffusion (§7.1).
- `publicConfig` se construit par `toPublicGameConfig(config)` et par rien d'autre (D-046).

### 7.1 Qui construit chaque message (D-053)

Référence : D-053 et [`ARCHITECTURE.md`](ARCHITECTURE.md) §8.8. Qui construit un message fait le renommage depuis les noms internes (`autoCashoutCents` → `autoCashout`, `cashoutMultiplierCents` → `multiplier`, `crashPointCents` → `crashPoint`, `closesAtMs` → `closesAt`, `startedAtMs` → `startedAt`), **sans calcul**, et le valide contre son schéma (`parseServerMessage`) avant de l'émettre.

| Message | Construit par | À partir de | Chemin |
| --- | --- | --- | --- |
| `bet.accepted`, `bet.rejected` | Passerelle | Réponse HTTP de `placeBet` et `requestId` reçu | Connexion qui a fait la demande |
| `bet.cancelled`, `bet.cancel_rejected` | Passerelle | Réponse HTTP de `cancelBet` et `requestId` reçu | Idem |
| `state.sync` | Passerelle | `round` : état public de la manche (`PublicRoundSnapshot`, lu dans Redis ; `publicConfig` recopié tel quel). `bets`, `previousRoundBets`, `balance` : route `playerState` du service de mises | Connexion concernée |
| `history.rounds` | Passerelle | Route `recentRounds` du service de mises (D-047) ; `openRoundId` : la manche du `state.sync` qu'elle vient d'envoyer | Connexion concernée |
| `error`, `session.replaced` | Passerelle | — | Connexion concernée |
| `bet.cashed` | Service de mises, une fois le gain enregistré | Décision du moteur | Diffusion, au joueur |
| `feed.bet`, `feed.cashout` | Service de mises | — | Diffusion, à tous |
| `round.betting`, `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` | Moteur | `publicConfig` : `toPublicGameConfig(config)` et rien d'autre (D-046) | Diffusion, à tous |
| `bet.cashout_rejected` | Moteur | — | Diffusion, au joueur |

Deux conséquences pour le client :

- La réponse à `bet.place` et à `bet.cancel` revient par le chemin de la demande : elle n'est émise qu'une fois et ne dépend pas d'un canal qui peut perdre. Si la passerelle n'obtient pas de réponse exploitable du service de mises, elle répond `error` / `SERVICE_UNAVAILABLE` et le client rejoue avec le même `requestId`.
- **Ce qui part par la diffusion peut se perdre** (`round.*`, `feed.*`, `bet.cashed`, `bet.cashout_rejected`, `sync.heartbeat`). L'argent n'en dépend pas (le chemin d'argent est durable, D-014) ; l'affichage se rattrape par `state.sync` à la reconnexion. Les règles que le client applique pour ne pas afficher un résultat faux sont au §5.3.

## 8. Points ouverts

Les huit ajouts du §6 sont validés (D-044) ; les noms et unités (D-045), `publicConfig` (D-046), la source de `history.rounds` (D-047) et l'auteur de chaque message (D-053) sont décidés. Reste ouvert :

| Sujet | État |
| --- | --- |
| Transmission du jeton de session à l'ouverture de la connexion | Non fixée : attend Q-13 ; à écrire en J3-Y1 |
| Format et source du pseudo masqué (`player`) | Question produit R-8, ouverte |
| Sel public du tirage | Question produit R-10, ouverte. Il n'est dans aucun message : fixé une fois, publié hors protocole (`FAIRNESS.md`) |
| Solde et statuts d'un joueur **resté connecté** (après un crédit, un remboursement, une manche invalidée, une mise perdue) | Non couvert dans cette version (§5.3, §5.11, §6.4 ; réserve 1 de D-044 ; EC-27 pour sa partie « sans reconnexion », EC-42). Proposition attendue en J2-Y1, sans appel supplémentaire au portefeuille |
| Source de `previousRoundBets` | Le contrat interne `playerState` ne rend que les mises de la manche non close. **Demande à Awa** : qu'il rende aussi les mises du joueur dans la dernière manche terminée (journal, entrée J1-CY1) |
| Réponse à un `bet.cancel` rejoué | Écrite ici (§2.3 : `bet.cancelled` de nouveau). **À confirmer par Awa** dans le contrat interne : le commentaire de `BET_NOT_ACTIVE` cite encore « déjà annulée » (EC-28) |
| `requestId` réutilisé pour un autre encaissement ; portée d'un `requestId` (par joueur ou globale) | Non fixé (EC-29). **Demande à Awa** : `REQUEST_ID_CONFLICT` n'est pas dans `CashoutRejectionCode` |
| Cohérence entre le statut d'une mise et l'état de `round` dans `state.sync` | Non vérifiée par le schéma (EC-38, sauf la règle `CASHED` ⇔ gain) : les deux lectures ne sont pas simultanées. À traiter avec la construction de `state.sync` (J3-Y1) |
| Codes de fermeture WebSocket autres que 4001 (jeton refusé, limite de débit, client lent) | Réserve 2 de D-044 : J2-Y1 et J3-Y1 |
| « Un compte, une session » entre plusieurs passerelles | Aucun contrat interne ne le porte (EC-36) : J3-Y1 |
| Resynchronisation sans reconnexion | Non prévue : un client qui constate un écart (`sync.heartbeat`, règle du §5.3) se reconnecte. À revoir en J2-Y1 et J3-Y2 |
