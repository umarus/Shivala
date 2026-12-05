# API portefeuille — contrat entre le jeu crash et le portefeuille Bet360

| | |
| --- | --- |
| Version du contrat | `1.0.0-draft.2` — **proposition**, à valider par l'équipe portefeuille Bet360. Remplace `1.0.0-draft.1` (historique ci-dessous) |
| Version suivante | `1.1.0` — **proposition**, plateforme multi-opérateurs (XOF, EUR, USD) : §12. Les §1 à §11 décrivent la version `1.0.0-draft.2`, telle que transmise à Bet360, sans changement |
| Auteur | Équipe du jeu crash (connecteur portefeuille) |
| Destinataire | Équipe qui gère le portefeuille interne de Bet360 |
| Statut | Les règles ci-dessous sont celles que le jeu attend. Les points que nous ne pouvons pas fixer seuls sont au §10, sous forme de questions. |

Ce document se lit seul. Il décrit les cinq appels que le jeu fait au portefeuille, la forme exacte des requêtes et des réponses, les codes d'erreur, la règle d'idempotence, la signature des appels et les délais d'attente.

**Notre première question est au §10.1** (un débit reçu après son annulation) : c'est la seule dont dépend la justesse des soldes des joueurs.

## Historique des versions

| Version | Date | Ce qui change |
| --- | --- | --- |
| `1.0.0-draft.1` | 2026-11-28 | Première version transmise |
| `1.0.0-draft.2` | 2026-11-28 | Voir la liste ci-dessous |
| `1.1.0` | 2026-12-05 | Plateforme multi-opérateurs (D-111, D-114) : **nouvelle version, au §12**. `currency` obligatoire dans `debit`, `credit`, `rollback` et répétée par la réponse `OK` ; `amount` en unités mineures de `currency` ; `session/validate` et `balance` répondent la devise du compte (`XOF`, `EUR` ou `USD`) ; une clé par opérateur et par environnement ; `session/validate` peut donner le pseudo du joueur (`displayName`, facultatif, D-124) ; forme provisoire du relevé des mouvements (§12.8, D-128). La version `1.0.0-draft.2` (§1 à §11) reste celle transmise à Bet360 |

De `1.0.0-draft.1` à `1.0.0-draft.2` :

1. **`POST /rollback` : nouveau champ obligatoire `playerId` dans la requête** (§3.5). Le portefeuille peut ainsi répondre, solde compris, à l'annulation d'un débit qu'il n'a jamais reçu.
2. **`POST /debit` : nouveau refus `DEBIT_ROLLED_BACK`** pour un débit reçu après son annulation (§3.3, §6.1). Le comportement que nous demandons pour l'annulation d'un débit inconnu est désormais écrit (§3.5) : réponse `OK` sans mouvement, annulation mémorisée. La draft.1 laissait ce point entièrement ouvert ; il reste soumis à votre réponse (§10.1, P-3).
3. **Réponses : le jeu ignore un champ qu'il ne connaît pas** (§2.1). La draft.1 disait qu'il refusait la réponse. Les champs décrits restent tous obligatoires, et seul `outcome` porte l'issue.
4. **Réponses `OK` de `debit`, `credit` et `rollback` : elles doivent reprendre le `txId` de la requête** (et `originalTxId` pour `rollback`). Les champs existaient déjà ; ce qui est nouveau, c'est que le jeu refuse une réponse dont l'identifiant diffère (§2.4).
5. **Réponse illisible à un appel d'argent** : le jeu continue de rejouer, et alerte désormais dès la première occurrence (§2.4, §8.2).
6. **Crédit refusé** : ce que le jeu fait alors est écrit (§3.4).
7. **Mémoire des nonces** : 90 secondes au lieu de 60 (§7.3). Avec 60 secondes, un nonce pouvait être oublié à l'instant même où sa requête cessait d'être valable.
8. **Questions (§10)** : P-3 reformulée et placée en tête (§10.1) ; P-7, P-10 et P-11 mises à jour ; deux questions nouvelles, P-13 (signature des réponses) et P-14 (crédit qui ne peut pas aboutir). Les numéros des questions de la draft.1 sont conservés.

Inchangé : les cinq chemins, les autres champs des requêtes et des réponses, la signature des requêtes (§7.1, §7.2), les délais (§8.1), la règle d'idempotence (§5, points 1 à 7).

## 1. En bref

- **Le jeu ne détient aucun solde.** Le portefeuille Bet360 est la seule source de vérité sur l'argent d'un joueur. Le jeu demande un débit quand un joueur mise, un crédit quand il gagne, une annulation quand une mise est annulée ou qu'une manche est invalidée.
- **Le jeu appelle, le portefeuille répond.** Le portefeuille n'appelle jamais le jeu.
- **Cinq appels** :

| Appel | Rôle | Quand |
| --- | --- | --- |
| `POST /session/validate` | Vérifier le jeton de session d'un joueur | À chaque connexion d'un joueur au jeu |
| `GET /balance` | Lire le solde | Affichage uniquement |
| `POST /debit` | Prélever une mise | Pendant les 6 secondes d'ouverture des mises d'une manche |
| `POST /credit` | Verser un gain | Après un encaissement gagnant |
| `POST /rollback` | Annuler un débit | Mise annulée, ou manche invalidée |

- **Montants** : francs CFA (XOF), **nombres entiers JSON**, sans décimale, sans guillemets. `500` est valide ; `500.0`, `"500"` et `499.5` ne le sont pas.
- **Idempotence** : chaque mouvement d'argent porte un `txId`. Le même `txId` reçu deux fois renvoie la première réponse, sans second mouvement (§5).
- **Appels signés** (HMAC-SHA256), sur le réseau interne, en HTTPS (§7).

## 2. Règles communes

### 2.1 Transport

- HTTPS, réseau interne uniquement. L'URL de base est une donnée de configuration, propre à chaque environnement ; les chemins ci-dessous lui sont relatifs.
- Corps des requêtes et des réponses : JSON, UTF-8, en-tête `Content-Type: application/json; charset=utf-8`.
- Noms de champs en `camelCase`.
- **Requêtes strictes** : le jeu n'envoie aucun autre champ que ceux décrits. Tout champ à ajouter à une requête passe par une nouvelle version de ce contrat.
- **Réponses : un champ inconnu est ignoré.** Si le portefeuille ajoute à une réponse un champ que ce document ne décrit pas, le jeu ne le lit pas et traite la réponse comme si ce champ n'existait pas.
- **Les champs décrits sont tous obligatoires.** Il n'y a pas de champ facultatif. Une réponse à laquelle il manque un champ décrit, ou dont un champ n'a pas le type attendu, est illisible pour le jeu (§2.4).
- **Seul `outcome` porte l'issue.** Aucun champ que le jeu ne lit ne doit changer le sens d'une réponse. `"outcome": "OK"` veut dire que le mouvement est fait, définitivement : un `OK` « en attente » ou « sous réserve », signalé par un autre champ, serait pris par le jeu pour un mouvement fait. Un nouveau sens demande une nouvelle version de ce contrat.

### 2.2 Identifiants

| Champ | Forme | Émis par |
| --- | --- | --- |
| `playerId` | Chaîne de 1 à 128 caractères ASCII imprimables, sans espace. Forme réelle à confirmer (§10, P-5) | Portefeuille |
| `roundId` | 1 à 64 caractères parmi `A-Z a-z 0-9 _ -` | Jeu |
| `betId` | 1 à 64 caractères parmi `A-Z a-z 0-9 _ -` (un UUID convient) | Jeu |
| `txId` | `<betId>:debit`, `<betId>:credit` ou `<betId>:rollback` ; 72 caractères au plus | Jeu |

Le `txId` est construit par le jeu à partir de la mise et du type de mouvement : il ne change jamais d'une relance à l'autre, même après un redémarrage du jeu. **Pour le portefeuille, c'est une clé opaque** : il la compare à l'identique et n'a pas à la décomposer.

Une mise (`betId`) donne lieu à **un débit** au plus, puis à **un crédit** au plus (si le joueur gagne) **ou** à **une annulation** au plus (mise annulée, manche invalidée). Jamais les deux.

### 2.3 Les trois familles de réponses

| Réponse | Statut HTTP | Corps | Sens |
| --- | --- | --- | --- |
| Succès | `200` | `"outcome": "OK"` | L'opération est faite (ou l'avait déjà été : rejeu) |
| Refus métier | `200` | `"outcome": "REFUSED"` et un `code` | Réponse définitive du portefeuille : l'opération n'est pas faite et ne le sera pas |
| Requête rejetée | `400`, `401` ou `409` | `"outcome": "ERROR"` et un `code` | La requête elle-même est inacceptable. **Rien n'a été fait, rien n'est mémorisé** |
| Tout le reste | `5xx`, `429`, autre statut, corps illisible, pas de réponse | Sans importance | **Issue inconnue** pour le jeu (§8) |

Un refus métier est une réponse normale, pas une erreur HTTP : c'est pourquoi il porte le statut `200`.

### 2.4 Réponse illisible, réponse qui ne correspond pas à la requête

- **La réponse `OK` à un `debit`, un `credit` ou un `rollback` reprend le `txId` de la requête**, à l'identique ; celle d'un `rollback` reprend aussi `originalTxId`.
- **Le jeu refuse une réponse `OK` dont le `txId` (ou `originalTxId`) n'est pas celui de sa requête.** Il ne la prend ni pour un succès ni pour un échec : c'est une issue inconnue (§8.2).
- Sont illisibles de la même façon, avec le statut `200` : un corps qui n'est pas du JSON, un champ décrit absent ou mal typé, un `outcome` autre que `OK` ou `REFUSED`, un `code` de refus qui n'est pas dans la liste de l'appel (§6.1).
- Devant une réponse illisible à un appel d'argent, le jeu rejoue la même requête avec le même `txId`, comme après un délai dépassé, **et alerte son équipe d'exploitation dès la première occurrence** : rejouer ne corrige pas une réponse mal formée, il faut qu'une personne regarde.
- Cette comparaison relie la réponse à la requête ; elle ne prouve pas que la réponse vient du portefeuille. Les réponses ne sont pas signées dans cette version : voir §7.7 et la question P-13.

## 3. Les cinq appels

### 3.1 `POST /session/validate` — vérifier un jeton de session

Le joueur arrive dans le jeu avec un jeton de session court délivré par Bet360. Le jeu le fait vérifier par le portefeuille à chaque connexion.

Requête :

| Champ | Type | Description |
| --- | --- | --- |
| `token` | Chaîne, 1 à 4 096 caractères | Jeton de session présenté par le joueur. Format à préciser (§10, P-4). Transmis dans le corps, jamais dans l'URL ; jamais journalisé par le jeu |

<!-- exemple: sessionValidate.request -->
```json
{ "token": "example-session-token-not-a-real-one" }
```

Réponse en cas de succès :

| Champ | Type | Description |
| --- | --- | --- |
| `outcome` | `"OK"` | |
| `playerId` | Chaîne | Identifiant du joueur, repris dans tous les autres appels |
| `currency` | `"XOF"` | Devise du compte. Le jeu refuse toute autre valeur |
| `limits` | Objet JSON | Limites du joueur. **Contenu à définir** (§10, P-1). En attendant, un objet vide `{}` est valide ; le jeu n'en lit aucun champ |

<!-- exemple: sessionValidate.response -->
```json
{ "outcome": "OK", "playerId": "player-1001", "currency": "XOF", "limits": {} }
```

Refus possibles : `SESSION_INVALID`, `SESSION_EXPIRED`, `PLAYER_BLOCKED`.

<!-- exemple: sessionValidate.response -->
```json
{ "outcome": "REFUSED", "code": "SESSION_EXPIRED" }
```

Cet appel ne modifie rien et peut être répété sans effet.

### 3.2 `GET /balance` — lire le solde

Le solde sert **uniquement à l'affichage**. Le jeu ne s'en sert jamais pour décider d'accepter une mise : seul le résultat du débit compte.

Requête : pas de corps. Le `playerId` est passé en paramètre d'URL, encodé en pourcent (RFC 3986).

```http
GET /balance?playerId=player-1001
```

Réponse en cas de succès :

| Champ | Type | Description |
| --- | --- | --- |
| `outcome` | `"OK"` | |
| `balance` | Entier ≥ 0 | Solde disponible pour miser, en XOF |

<!-- exemple: balance.response -->
```json
{ "outcome": "OK", "balance": 12500 }
```

Refus possible : `PLAYER_NOT_FOUND`.

<!-- exemple: balance.response -->
```json
{ "outcome": "REFUSED", "code": "PLAYER_NOT_FOUND" }
```

### 3.3 `POST /debit` — prélever une mise

Une mise n'est confirmée au joueur qu'après un débit réussi.

Requête :

| Champ | Type | Description |
| --- | --- | --- |
| `txId` | Chaîne | `<betId>:debit`. Clé d'idempotence |
| `playerId` | Chaîne | Joueur à débiter |
| `roundId` | Chaîne | Manche concernée |
| `betId` | Chaîne | Mise concernée |
| `amount` | Entier ≥ 1 | Montant de la mise, en XOF |

<!-- exemple: debit.request -->
```json
{
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit",
  "playerId": "player-1001",
  "roundId": "r-000042",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "amount": 500
}
```

Réponse en cas de succès :

| Champ | Type | Description |
| --- | --- | --- |
| `outcome` | `"OK"` | |
| `txId` | Chaîne | Le `txId` de la requête |
| `balance` | Entier ≥ 0 | Solde du joueur juste après le débit, en XOF |

<!-- exemple: debit.response -->
```json
{ "outcome": "OK", "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit", "balance": 12000 }
```

Refus possibles : `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `PLAYER_NOT_FOUND`, `DEBIT_ROLLED_BACK`. Un débit refusé ne prélève rien.

<!-- exemple: debit.response -->
```json
{ "outcome": "REFUSED", "code": "INSUFFICIENT_FUNDS" }
```

Le débit est tout ou rien : jamais de prélèvement partiel.

**Débit reçu après son annulation.** Si le portefeuille a déjà reçu un `rollback` visant ce `txId` (§3.5), nous demandons que le débit soit **refusé définitivement**, sans mouvement, avec le code `DEBIT_ROLLED_BACK`. C'est une demande, pas un fait acquis : voir §10.1 (P-3).

### 3.4 `POST /credit` — verser un gain

**Un crédit est toujours accepté pour une mise débitée**, quel que soit l'état du joueur à ce moment-là (compte bloqué depuis, session expirée, joueur déconnecté) : le gain est acquis. Le montant crédité est le gain total (mise comprise), pas le bénéfice net.

Requête : mêmes champs que le débit.

| Champ | Type | Description |
| --- | --- | --- |
| `txId` | Chaîne | `<betId>:credit`. Clé d'idempotence |
| `playerId` | Chaîne | Joueur à créditer |
| `roundId` | Chaîne | Manche concernée |
| `betId` | Chaîne | Mise gagnante ; c'est elle qui relie le crédit à son débit |
| `amount` | Entier ≥ 1 | Gain, en XOF |

<!-- exemple: credit.request -->
```json
{
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:credit",
  "playerId": "player-1001",
  "roundId": "r-000042",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "amount": 1185
}
```

Réponse en cas de succès : `outcome`, `txId` de la requête, `balance` après le crédit.

<!-- exemple: credit.response -->
```json
{ "outcome": "OK", "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:credit", "balance": 13185 }
```

Refus possibles : `DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`. Les deux sont **anormaux** : `DEBIT_NOT_FOUND` dit que le portefeuille ne connaît aucun débit réussi pour cette mise, `DEBIT_ROLLED_BACK` que le débit de cette mise a été annulé. Le jeu n'envoie un crédit que pour une mise dont le débit a reçu `OK` et n'a pas été annulé.

<!-- exemple: credit.response -->
```json
{ "outcome": "REFUSED", "code": "DEBIT_NOT_FOUND" }
```

Le jeu retente un crédit sans réponse **jusqu'au succès**, pendant des heures s'il le faut, toujours avec le même `txId` (§8).

**Quand un crédit ne peut pas aboutir.** Le joueur a déjà vu son gain à l'écran : le gain est dû, quoi que réponde le portefeuille.

| Réponse au crédit | Ce que fait le jeu |
| --- | --- |
| Pas de réponse, `5xx`, `429`, délai dépassé | Rejeu du même `txId` jusqu'au succès, à intervalles croissants ; alerte au bout de quelques minutes |
| Réponse `200` illisible (§2.4) | Rejeu, comme ci-dessus, **et alerte immédiate** |
| Refus (`DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`) ou requête rejetée (`400`, `401`, `409`) | **Alerte immédiate.** Le jeu ne rejoue pas : un refus est définitif pour ce `txId` (§5). Le mouvement reste « non abouti » dans les registres du jeu et ressort au rapprochement quotidien (§9). Le jeu ne retire pas le gain au joueur et n'essaie pas de le verser par un autre `txId` |

Dans le dernier cas, le jeu ne peut plus rien faire seul : le versement demande une intervention des deux équipes. Cette procédure n'existe pas encore ; c'est la question P-14.

### 3.5 `POST /rollback` — annuler un débit

Le jeu annule un débit quand le joueur annule sa mise avant le départ de la manche, quand la mise n'a pas pu être confirmée avant la fermeture des mises, ou quand la manche est invalidée. L'annulation rend au joueur le montant exact du débit.

Requête :

| Champ | Type | Description |
| --- | --- | --- |
| `txId` | Chaîne | `<betId>:rollback`. Identifiant propre à l'annulation ; clé d'idempotence de cet appel |
| `originalTxId` | Chaîne | `<betId>:debit`. Le `txId` du débit à annuler |
| `playerId` | Chaîne | Joueur dont le débit est annulé : le même que dans la requête de débit. Permet au portefeuille de répondre, solde compris, même s'il n'a jamais reçu ce débit |

<!-- exemple: rollback.request -->
```json
{
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:rollback",
  "originalTxId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit",
  "playerId": "player-1001"
}
```

Réponse en cas de succès :

| Champ | Type | Description |
| --- | --- | --- |
| `outcome` | `"OK"` | |
| `txId` | Chaîne | Le `txId` de la requête |
| `originalTxId` | Chaîne | Le `txId` du débit annulé |
| `balance` | Entier ≥ 0 | Solde du joueur juste après l'annulation, en XOF |

<!-- exemple: rollback.response -->
```json
{
  "outcome": "OK",
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:rollback",
  "originalTxId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit",
  "balance": 12500
}
```

Refus possibles : `DEBIT_ALREADY_CREDITED`, `DEBIT_NOT_FOUND`. Le premier dit qu'un gain a déjà été versé pour cette mise ; le second n'est prévu que si le portefeuille ne peut pas appliquer la règle ci-dessous.

<!-- exemple: rollback.response -->
```json
{ "outcome": "REFUSED", "code": "DEBIT_ALREADY_CREDITED" }
```

**Point ouvert — annulation d'un débit que le portefeuille ne connaît pas.** Ce cas arrive réellement : le jeu envoie un débit, n'obtient pas de réponse à temps, et doit l'annuler sans savoir s'il a été appliqué. La requête de débit peut même arriver au portefeuille **après** son annulation. Ce que nous demandons au portefeuille :

| Le portefeuille reçoit un `rollback` dont `originalTxId`… | Réponse demandée |
| --- | --- |
| …désigne un débit appliqué | `OK` : le montant est rendu au joueur |
| …lui est inconnu (débit jamais reçu) | `OK`, **sans mouvement**, avec le solde actuel du joueur `playerId`. **L'annulation est mémorisée** |
| …désigne un débit qu'il a refusé | `OK`, sans mouvement, avec le solde actuel. L'annulation est mémorisée |

Puis, pour toujours : **un `debit` qui arrive avec un `txId` déjà annulé est refusé**, sans mouvement, avec `DEBIT_ROLLED_BACK` (§3.3). Un débit annulé ne peut plus jamais être appliqué. Le rejeu du même `rollback` renvoie la même réponse ; le rejeu du même débit tardif renvoie le même refus (§5).

Cette règle est une demande. Tant que l'équipe portefeuille ne l'a pas confirmée par écrit, elle n'est pas acquise : voir §10.1 (P-3), qui dit aussi ce que fait le jeu en attendant.

### 3.6 Requête rejetée (commune aux cinq appels)

<!-- exemple: error -->
```json
{ "outcome": "ERROR", "code": "INVALID_SIGNATURE" }
```

## 4. Enchaînements

| Situation | Appels du jeu |
| --- | --- |
| Mise perdue | `debit` |
| Mise gagnée (encaissement avant l'arrêt) | `debit`, puis `credit` |
| Mise annulée par le joueur avant le départ | `debit`, puis `rollback` |
| Mise non confirmée à la fermeture des mises (débit sans réponse) | `debit` (issue inconnue), puis `rollback` |
| Manche invalidée (panne du jeu) | Pour chaque mise encore en jeu : `rollback`. Les gains déjà encaissés restent acquis (`credit`) |

## 5. Idempotence par `txId`

C'est la règle la plus importante de ce contrat.

1. **Un `txId` déjà traité renvoie la première réponse.** Si le portefeuille reçoit un `txId` auquel il a déjà répondu `OK` ou `REFUSED`, il renvoie **exactement le même corps** (même `outcome`, même `code`, même `balance` qu'à l'époque, même si le solde a changé depuis) et **ne fait aucun mouvement**.
2. **Un refus est mémorisé comme un succès.** Un débit refusé pour `INSUFFICIENT_FUNDS` reste refusé si le même `txId` est rejoué, même si le joueur a rechargé son compte entre-temps. Une nouvelle tentative du joueur est une nouvelle mise, avec un nouveau `betId`, donc un nouveau `txId`.
3. **Une requête rejetée (`ERROR`, statut `400`, `401`, `409`) n'est pas mémorisée** : elle n'a eu aucun effet, et la même requête corrigée peut réussir.
4. **Deux requêtes simultanées portant le même `txId`** produisent un seul mouvement ; les deux reçoivent la même réponse.
5. **Même `txId`, contenu différent** (autre montant, autre joueur, autre mise) : le portefeuille ne fait rien et répond `409` avec le code `TX_ID_CONFLICT`. Cela signale un défaut du jeu.
6. **Durée de conservation.** Le jeu peut rejouer un crédit pendant des heures, et rapproche ses mouvements chaque jour. Il attend que les `txId` soient conservés sans limite de durée ; à défaut, la durée garantie doit être connue (§10, P-6).
7. L'idempotence porte sur le `txId` et non sur la requête HTTP : une relance est une nouvelle requête, avec un nouvel horodatage, un nouveau nonce et une nouvelle signature (§7), et le même `txId`.
8. **Une annulation est mémorisée même si son débit est inconnu** (comportement demandé, §3.5 ; à confirmer, P-3) : c'est ce qui permet de refuser ce débit s'il arrive plus tard. Sa durée de conservation est celle des `txId` (point 6).

## 6. Codes

Les codes sont stables : jamais renommés, jamais réutilisés avec un autre sens.

### 6.1 Refus métier (statut `200`, `outcome` = `REFUSED`)

| Code | Appels | Sens |
| --- | --- | --- |
| `SESSION_INVALID` | `session/validate` | Jeton inconnu, mal formé ou révoqué |
| `SESSION_EXPIRED` | `session/validate` | Jeton valide mais expiré |
| `PLAYER_BLOCKED` | `session/validate`, `debit` | Le joueur n'a pas le droit de jouer (compte bloqué, suspendu, exclu) |
| `PLAYER_NOT_FOUND` | `balance`, `debit` | Aucun joueur ne porte ce `playerId` |
| `INSUFFICIENT_FUNDS` | `debit` | Solde inférieur au montant demandé |
| `DEBIT_NOT_FOUND` | `credit`, `rollback` | Aucun débit réussi connu pour cette mise. Pour `rollback` : seulement si le portefeuille ne répond pas `OK` à l'annulation d'un débit inconnu (§3.5, P-3) |
| `DEBIT_ROLLED_BACK` | `debit`, `credit` | Le débit de cette mise a été annulé. Pour `debit` : le débit est arrivé après son annulation et n'est pas appliqué (§3.3) |
| `DEBIT_ALREADY_CREDITED` | `rollback` | Un gain a déjà été versé pour cette mise |

### 6.2 Requêtes rejetées (`outcome` = `ERROR`)

| Code | Statut HTTP | Sens |
| --- | --- | --- |
| `INVALID_REQUEST` | `400` | Corps ou paramètre non conforme : champ manquant, champ inconnu, montant non entier ou ≤ 0, identifiant mal formé |
| `INVALID_SIGNATURE` | `401` | En-tête de signature absent ou mal formé, clé inconnue, signature fausse |
| `REQUEST_EXPIRED` | `401` | Horodatage hors de la fenêtre acceptée |
| `REPLAYED_REQUEST` | `401` | Nonce déjà vu pour cette clé dans la fenêtre |
| `TX_ID_CONFLICT` | `409` | `txId` déjà reçu avec un contenu différent |

Une requête rejetée est un défaut d'intégration : le jeu alerte et ne la rejoue pas telle quelle.

## 7. Signature des appels (HMAC-SHA256)

### 7.1 En-têtes

Chaque requête, `GET /balance` compris, porte quatre en-têtes :

| En-tête | Contenu | Exemple |
| --- | --- | --- |
| `X-Game-Key-Id` | Identifiant de la clé utilisée (1 à 64 caractères parmi `A-Z a-z 0-9 _ -`). Permet de changer de clé sans coupure | `game-crash-example` |
| `X-Game-Timestamp` | Heure d'émission, en millisecondes depuis le 1er janvier 1970 UTC, en chiffres décimaux | `1795000000000` |
| `X-Game-Nonce` | Valeur aléatoire à usage unique (16 à 64 caractères parmi `A-Z a-z 0-9 _ -` ; le jeu envoie 128 bits aléatoires en base64url, soit 22 caractères) | `q3J5kZ0mXv8sT1yB4nA7cw` |
| `X-Game-Signature` | `v1=` suivi de la signature en hexadécimal minuscule (64 caractères) | `v1=<64 caractères hexadécimaux>` |

### 7.2 Contenu signé

La signature est `HMAC-SHA256(clé = secret partagé, message = texte à signer)`. Le texte à signer est formé de **sept lignes séparées par un saut de ligne `\n`** (octet `0x0A`), sans saut de ligne final, encodé en UTF-8 :

| Ligne | Contenu |
| --- | --- |
| 1 | `v1` (version du format de signature) |
| 2 | Valeur de `X-Game-Key-Id` |
| 3 | Valeur de `X-Game-Timestamp` |
| 4 | Valeur de `X-Game-Nonce` |
| 5 | Méthode HTTP en majuscules : `GET` ou `POST` |
| 6 | Cible de la requête : chemin et paramètres **exactement tels qu'envoyés**, préfixe éventuel compris, sans schéma ni nom d'hôte (`/debit`, `/balance?playerId=player-1001`) |
| 7 | SHA-256 des **octets exacts du corps**, en hexadécimal minuscule. Sans corps (`GET`) : SHA-256 de la chaîne vide, soit `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

L'empreinte du corps se calcule sur les octets reçus, **avant** toute lecture du JSON : deux corps JSON équivalents mais écrits différemment (espaces, ordre des champs) n'ont pas la même empreinte.

### 7.3 Vérification attendue du portefeuille

Dans cet ordre :

1. Les quatre en-têtes sont présents, une seule fois chacun, et bien formés ; la clé `X-Game-Key-Id` est connue. Sinon : `401 INVALID_SIGNATURE`.
2. La signature recalculée est égale à la signature reçue, **comparaison en temps constant**. Sinon : `401 INVALID_SIGNATURE`.
3. L'écart entre `X-Game-Timestamp` et l'heure du portefeuille est d'au plus **30 secondes** (valeur de départ, à convenir). Sinon : `401 REQUEST_EXPIRED`. Les horloges des deux côtés sont synchronisées par NTP.
4. Le couple (clé, nonce) n'a pas déjà été accepté pendant les **90 dernières secondes** (trois fois la fenêtre). Sinon : `401 REPLAYED_REQUEST`. Une requête acceptée au tout début de sa fenêtre reste valable 60 secondes : la mémoire des nonces doit durer plus longtemps que cela.
5. Seulement ensuite : lecture du corps et traitement.

### 7.4 Protection contre le rejeu

- Une requête interceptée ne peut plus être présentée au-delà de la fenêtre de 30 secondes (horodatage signé).
- À l'intérieur de la fenêtre, elle est refusée parce que son nonce a déjà servi.
- Aucun élément ne peut être modifié sans invalider la signature : méthode, chemin, paramètres, corps, horodatage, nonce.
- En dernier rempart, un mouvement d'argent rejoué n'a de toute façon aucun effet : le `txId` est déjà traité (§5).

### 7.5 Exemple de texte à signer

Pour la requête `POST /debit` du §3.3, envoyée avec ce corps exact (159 octets, sans espace ni saut de ligne) :

```text
{"txId":"3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit","playerId":"player-1001","roundId":"r-000042","betId":"3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11","amount":500}
```

et les en-têtes d'exemple du §7.1, le texte à signer est :

<!-- exemple: signature.signing-string -->
```text
v1
game-crash-example
1795000000000
q3J5kZ0mXv8sT1yB4nA7cw
POST
/debit
8fca601783a4e04403657e6049e5e2a1b4de79ee5cdd3b72e8ea3832376b21b6
```

Ce document ne contient volontairement **aucune clé**, même d'exemple, donc aucune signature calculée. Des vecteurs de test complets (clé de test, requête, signature) seront échangés hors de ce document avec la clé de l'environnement de test.

### 7.6 Clés

- Secret d'au moins **32 octets** (256 bits) tirés d'un générateur aléatoire cryptographique, propre à chaque environnement.
- Transmis par un canal sûr convenu entre les deux équipes ; jamais dans un dépôt de code, un courriel, un journal ou un message d'erreur.
- Rotation : la nouvelle clé reçoit un nouvel `X-Game-Key-Id` ; le portefeuille accepte l'ancienne et la nouvelle pendant la bascule.
- Un TLS mutuel peut s'ajouter à la signature ; il ne la remplace pas dans cette version (§10, P-7).

### 7.7 Réponses du portefeuille : non signées dans cette version

Dans cette version, **les réponses ne sont pas signées**. Leur intégrité repose sur HTTPS, sur le réseau interne, et sur la comparaison du `txId` (§2.4). Cette comparaison écarte une réponse croisée ; elle n'écarterait pas une réponse fabriquée par quelqu'un qui connaît le `txId`.

**Nous proposons de signer aussi les réponses**, avec le même secret partagé. Ce n'est pas acquis et rien dans le jeu ne le suppose : c'est la question P-13. Forme proposée, à discuter :

- un en-tête de réponse `X-Wallet-Signature` : `v1=` suivi d'un HMAC-SHA256 en hexadécimal minuscule ;
- texte signé, cinq lignes séparées par `\n` : `v1` ; la valeur de `X-Game-Key-Id` de la requête ; la valeur de `X-Game-Nonce` de la requête ; le statut HTTP de la réponse ; le SHA-256 des octets exacts du corps de la réponse ;
- reprendre le nonce de la requête lie la réponse à **cette** requête : une réponse ancienne ne peut pas être présentée à nouveau.

Si l'équipe portefeuille préfère authentifier le serveur par un TLS mutuel plutôt que signer les réponses, cela nous convient aussi : dites-le en réponse à P-13.

## 8. Délais d'attente et issue inconnue

### 8.1 Délais du jeu

Le jeu abandonne l'attente d'une réponse au bout de ces délais (valeurs de départ, configurables, à ajuster avec les temps de réponse réels du portefeuille — §10, P-8) :

| Appel | Délai d'attente du jeu |
| --- | --- |
| `POST /session/validate` | 2 000 ms |
| `GET /balance` | 1 000 ms |
| `POST /debit` | 1 500 ms |
| `POST /credit` | 3 000 ms |
| `POST /rollback` | 3 000 ms |

Le débit est le plus contraint : les mises d'une manche ne sont ouvertes que 6 secondes, et un débit lent fait refuser la mise du joueur.

### 8.2 Un délai dépassé n'est ni un succès ni un échec

Quand le jeu n'obtient pas de réponse exploitable (délai dépassé, connexion coupée, statut `5xx` ou inattendu, réponse illisible ou qui ne reprend pas le `txId` de la requête — §2.4), **il ne sait pas si le mouvement a été fait**. Il ne suppose rien :

- il **rejoue la même requête avec le même `txId`** jusqu'à obtenir `OK`, `REFUSED` ou `ERROR` ;
- le portefeuille doit donc répondre au rejeu par sa première réponse si le mouvement avait été fait, ou traiter la requête normalement s'il ne l'avait jamais reçue.

Ce que le jeu fait ensuite, appel par appel :

| Appel | Sans réponse exploitable |
| --- | --- |
| `session/validate` | La connexion du joueur est refusée ; il réessaie |
| `balance` | Le solde n'est pas affiché ; aucun autre effet |
| `debit` | Rejeu du même `txId` tant que les mises sont ouvertes. **Sans réponse à la fermeture des mises : la mise est refusée au joueur et le jeu envoie un `rollback`**, qu'il rejoue jusqu'à réponse. Le portefeuille peut donc recevoir l'annulation d'un débit qu'il a appliqué, ou qu'il n'a jamais reçu, ou qu'il recevra plus tard (§3.5, §10.1) |
| `credit` | Rejeu du même `txId` **jusqu'au succès**, à intervalles croissants ; alerte interne au bout de quelques minutes. Un gain n'est jamais abandonné (§3.4) |
| `rollback` | Rejeu du même `txId` jusqu'à réponse |

Pour `debit`, `credit` et `rollback`, une réponse `200` illisible (§2.4) est rejouée de la même façon et déclenche en plus une **alerte immédiate** côté jeu.

### 8.3 Ce que le jeu attend du portefeuille

- Une réponse `5xx` ou une absence de réponse peut survenir **après** que le mouvement a été appliqué : c'est précisément le cas que l'idempotence couvre.
- Une requête ne doit jamais être appliquée à moitié.
- Si le portefeuille limite le débit des appels (`429`), le jeu le traite comme une issue inconnue et rejoue.

## 9. Rapprochement quotidien

Le jeu conserve une ligne par mouvement (`txId`, type, montant, statut, nombre d'essais) et doit la rapprocher chaque jour des mouvements du portefeuille. Le moyen d'obtenir la liste des mouvements côté portefeuille n'est pas défini par ce contrat : voir §10, P-9.

## 10. Questions à l'équipe portefeuille Bet360

Ces points ne sont pas tranchés par ce document. Le jeu ne code aucune règle qui en dépende avant d'avoir une réponse écrite, à une exception près, dite au §10.1.

### 10.1 Question prioritaire — P-3 : un débit reçu après son annulation

**Le cas.** Les mises d'une manche sont ouvertes 6 secondes. Le jeu envoie un `debit` ; il n'obtient pas de réponse avant la fermeture des mises. Il refuse alors la mise au joueur et envoie un `rollback` pour ce débit. Trois situations sont possibles côté portefeuille, et le jeu ne peut pas les distinguer :

1. le débit avait été appliqué : le `rollback` le rembourse. Aucun problème ;
2. le débit n'arrivera jamais : le `rollback` vise un débit inconnu ;
3. **le débit arrive après le `rollback`** (requête ralentie sur le réseau, file d'attente, reprise après une panne).

**Le risque.** Dans la situation 3, si le portefeuille applique ce débit tardif, **le joueur est débité d'une mise qui n'existe pas** : la mise lui a été refusée, il ne peut rien gagner, et plus aucune annulation ne viendra (celle du jeu est déjà passée, avant le débit). Le jeu n'en est pas informé.

**Ce que nous demandons** (détail au §3.5) :

- **(a)** Un `rollback` dont `originalTxId` est inconnu du portefeuille, ou désigne un débit refusé, reçoit **`OK`, sans mouvement**, et **le portefeuille mémorise que ce `txId` de débit est annulé**.
- **(b)** Un `debit` dont le `txId` a déjà été annulé est **refusé définitivement**, sans mouvement : `"outcome": "REFUSED"`, `"code": "DEBIT_ROLLED_BACK"`. Il reste refusé à chaque rejeu.
- **(c)** Si un `debit` et le `rollback` qui le vise sont traités au même instant, le résultat est l'un des deux ordres ci-dessus, jamais un débit appliqué et non remboursé.

**Nos questions.**

1. Le portefeuille peut-il garantir **(b)** et **(c)** ? C'est le point dont nous ne pouvons pas nous passer.
2. Peut-il garantir **(a)** ? S'il préfère répondre `REFUSED` / `DEBIT_NOT_FOUND` à l'annulation d'un débit inconnu, le jeu sait le traiter, **à condition que (b) reste vrai** : le débit doit être refusé s'il arrive ensuite.
3. Pendant combien de temps une annulation est-elle mémorisée (voir aussi P-6) ?
4. Si **(b)** n'est pas possible : que fait exactement le portefeuille d'un débit qui arrive après son annulation, et par quel moyen le jeu peut-il l'apprendre sans attendre le rapprochement du lendemain ?

**Ce que nous faisons en attendant votre réponse.**

- Le portefeuille simulé, sur lequel le jeu est développé et testé, applique (a), (b) et (c). C'est la seule règle de ce §10 que nous codons avant d'avoir une réponse, parce que le simulateur doit bien se comporter d'une façon ou d'une autre.
- Le jeu est écrit pour rester juste dans les deux réponses possibles à (a) : `OK` sans mouvement, ou `DEBIT_NOT_FOUND`.
- Le jeu ne peut pas rester juste si un débit tardif est appliqué. Nos tests vérifient alors seulement que le rapprochement quotidien (§9) détecte l'écart et nomme le mouvement.
- Chaque débit annulé sans issue connue garde sa ligne dans les registres du jeu et passe au rapprochement quotidien.
- Nous avons besoin de votre réponse écrite avant la mise en ligne : sans la garantie (b), un joueur peut être débité à tort à chaque lenteur du portefeuille.

### 10.2 Toutes les questions

Les numéros sont ceux de la version `1.0.0-draft.1` ; P-13 et P-14 sont nouvelles.

| N° | Question | Pourquoi elle compte |
| --- | --- | --- |
| P-3 | **Débit reçu après son annulation ; annulation d'un débit inconnu.** Question prioritaire, posée en entier au §10.1 | Si un débit tardif est appliqué, le joueur est débité d'une mise qui n'existe pas |
| P-1 | **Contenu de `limits`** renvoyé par `session/validate`. Quels champs : limites de mise propres au joueur ? plafonds de dépense ou de perte (jeu responsable) ? durée de session ? Qui les applique : le portefeuille en refusant le débit, ou le jeu ? Si c'est le portefeuille, avec quel code de refus ? | Conformité. Aujourd'hui le jeu transporte l'objet sans le lire |
| P-2 | **Bonus et freebets.** Une mise peut-elle être financée par un solde bonus ou un freebet ? Si oui : `balance` renvoie-t-il un ou plusieurs soldes ? le débit choisit-il lui-même la source ? le gain d'une mise financée par un freebet est-il crédité en entier, net de la mise, sur quel solde ? une annulation rend-elle le freebet ? | Aucun champ de ce contrat ne distingue les soldes. La décision appartient au produit Bet360 |
| P-4 | **Jeton de session.** Format (opaque, JWT ?), longueur maximale, durée de vie, usage unique ou non. Que doit faire le jeu d'une connexion ouverte quand le jeton expire ? Comment le joueur obtient-il un nouveau jeton pour se reconnecter après une coupure réseau ? `session/validate` doit-il renvoyer une heure d'expiration ? | Reconnexion sur réseau mobile ; un joueur déconnecté garde ses mises en cours |
| P-5 | **`playerId`.** Format exact, longueur, stabilité dans le temps. Peut-il contenir des caractères à encoder dans une URL ? | Paramètre de `GET /balance` ; clé de toutes nos tables |
| P-6 | **Conservation des `txId`.** Pendant combien de temps un `txId` rejoué renvoie-t-il sa première réponse ? Même question pour une annulation mémorisée (P-3) | Les crédits sont retentés jusqu'au succès, parfois longtemps |
| P-7 | **Sécurité des requêtes.** La signature HMAC décrite au §7 convient-elle, seule ou avec un TLS mutuel ? Procédure d'échange et de rotation des clés ? Fenêtre de 30 secondes et mémoire des nonces de 90 secondes acceptables ? | À figer avant tout test d'intégration |
| P-8 | **Temps de réponse et capacité.** Temps de réponse garanti (99 % des appels) pour `debit` et `credit` ? Limite d'appels par seconde ? Fenêtres de maintenance ? | Un débit doit aboutir en bien moins de 6 secondes ; toutes les mises d'une manche arrivent dans la même fenêtre |
| P-9 | **Rapprochement.** Comment le jeu obtient-il la liste des mouvements d'une journée (appel, export, fichier) ? Avec quels champs ? Les débits refusés et les annulations sans mouvement y figurent-ils ? | Rapprochement quotidien exigé avant mise en ligne ; c'est lui qui révèle un débit tardif appliqué (P-3) ou un crédit non abouti (P-14) |
| P-10 | **Autres refus d'un débit.** Le portefeuille refuse-t-il un débit pour d'autres motifs que ceux du §6 (auto-exclusion, limite atteinte, compte en cours de vérification) ? Avec quels codes ? | Chaque motif doit avoir un code stable. Un code que ce contrat ne liste pas rend la réponse illisible pour le jeu (§2.4). Pour les crédits : P-14 |
| P-11 | **Champs et évolution.** Cette version ajoute `playerId` à la requête `rollback` : cela vous convient-il ? Le portefeuille a-t-il besoin d'autres champs dans les requêtes (identifiant du jeu, canal, devise dans chaque mouvement) ? Confirmez-vous qu'un champ ajouté à une réponse ne change jamais le sens de `outcome` (§2.1) ? Y a-t-il un environnement de test, et à quelle adresse ? | Le jeu ignore un champ inconnu dans une réponse ; un champ en plus dans une requête, ou un nouveau sens, se décide ensemble, par une nouvelle version du contrat |
| P-12 | **Annulation après crédit, crédit après annulation.** Le jeu ne les envoie jamais. Le portefeuille confirme-t-il les refus `DEBIT_ALREADY_CREDITED` et `DEBIT_ROLLED_BACK` ? | Garde-fou contre un défaut du jeu |
| P-13 | **Signature des réponses.** Le portefeuille peut-il signer ses réponses comme proposé au §7.7, ou authentifier le serveur par un TLS mutuel ? Confirmez-vous que chaque réponse `OK` reprend le `txId` de la requête (§2.4) ? | Sans cela, une réponse fabriquée sur le réseau interne peut confirmer un débit qui n'a pas eu lieu : une mise sans débit |
| P-14 | **Crédit qui ne peut pas aboutir.** (1) Un crédit pour une mise débitée est-il **toujours** accepté, y compris si le compte est bloqué, fermé, auto-exclu ou en cours de vérification depuis le débit ? (2) Un gain élevé peut-il être retenu pour contrôle ? Si oui, que répond le portefeuille — nous avons besoin que `OK` veuille toujours dire « versé » (§2.1) ? (3) Si un crédit est refusé ou ne peut pas être versé : quelle procédure verse son gain au joueur, qui contacter, dans quel délai ? | Le joueur a vu son gain : il lui est dû. Aujourd'hui le jeu alerte et s'arrête là (§3.4) |

## 11. Pour l'équipe du jeu

- Types, schémas de validation, interface `WalletClient`, signature et exemples : `services/wallet-connector/src/contract/`, exportés par `@shivala/wallet-connector`.
- Les exemples JSON de ce document et le texte à signer du §7.5 sont validés contre les schémas par un test (`wallet-api-doc.test.ts`) : un exemple modifié ici sans le contrat, ou l'inverse, fait échouer `npm test`.
- Correspondance avec les questions internes : P-1 = R-9, P-2 = « bonus et freebets » de la spécification §6, P-4 = Q-13, P-5 et la documentation réelle = Q-3.
- Correspondance avec les écarts du rapport de test : EC-21 = P-3 (§10.1), EC-31 = §2.4 et P-13, EC-39 = §2.1, §3.4 et P-14, EC-37 = §7.3.
- Précisions apportées à la spécification §6, validées par D-048 : refus métier en `200` ; champ `balance` dans les réponses aux mouvements ; `rollback` portant son propre `txId` en plus de celui du débit d'origine ; codes propres au portefeuille (§6) ; signature HMAC-SHA256. **Ajout à la spécification §6 : `playerId` dans la requête `rollback`** (D-048 ; la spécification ne cite que le `txId` du débit d'origine).
- Réponses du portefeuille (D-049) : champs inconnus ignorés, `txId` comparé à celui de la requête, réponse illisible = issue inconnue et alerte immédiate. Tout passe par `readWalletResponse` ; les noms des champs ignorés (jamais leurs valeurs) sont à journaliser et à compter (J2-M2).
- Correspondance des refus du portefeuille vers les codes vus par le joueur : D-050. Aucun code propre au portefeuille ne sort du connecteur.
- Portefeuille simulé (D-051) : `OK` sans mouvement pour l'annulation d'un débit inconnu, `DEBIT_ROLLED_BACK` pour le débit tardif ; deux réglages pour les tests (`DEBIT_NOT_FOUND` ; débit tardif appliqué).
- Tant que la documentation réelle du portefeuille n'est pas reçue, un portefeuille simulé implémente ce contrat. Le portefeuille réel peut différer : l'écart sera absorbé dans le seul connecteur.
- **Intégration simulée (2026-12-02, D-096 à D-098).** En attendant vos réponses, l'équipe du jeu développe contre une plateforme Bet360 simulée et un compte de démonstration « Jon Do » : [`INTEGRATION-SIMULEE.md`](INTEGRATION-SIMULEE.md). Ce document-là contient des **hypothèses de simulation** (jeton de session, réponses provisoires à P-1, P-2 et P-3) ; il ne modifie pas ce contrat, dont la version reste `1.0.0-draft.2`, et aucune de ses hypothèses ne vaut réponse à une question du §10.

## 12. Version `1.1.0` — plusieurs opérateurs, plusieurs devises

| | |
| --- | --- |
| Version | `1.1.0` — **proposition**, à valider par chaque opérateur avec son équipe portefeuille |
| Remplace | Rien : la version `1.0.0-draft.2` (§1 à §11) reste celle transmise à Bet360 et reste lisible telle quelle. La `1.1.0` s'en déduit par les seuls changements de ce §12 |
| Décisions | D-111 (lancement chez un opérateur, contrat `1.1.0`), D-114 (devises, unités mineures), D-116 (pas de kit de conformité dans cette version) |

La plateforme sert désormais plusieurs opérateurs. Chacun a **son** portefeuille, à **son** adresse, avec **sa** clé, et **une seule devise** (`XOF`, `EUR` ou `USD`), fixée une fois pour toutes. Le jeu n'appelle jamais le portefeuille d'un opérateur pour le joueur d'un autre, et ne convertit jamais une devise en une autre.

**Tout ce que les §1 à §11 disent reste vrai en `1.1.0`**, sauf les points du §12.1 : les cinq appels et leurs chemins, la règle d'idempotence (§5), les codes de refus et d'erreur (§6), la signature (§7), les délais (§8), les questions (§10).

### 12.1 Ce qui change par rapport à `1.0.0-draft.2`

| Point | `1.0.0-draft.2` | `1.1.0` |
| --- | --- | --- |
| Montants (`amount`, `balance`) | Francs CFA entiers | **Entiers d'unités mineures** de `currency` (§12.2) |
| `currency` dans `debit`, `credit`, `rollback` | Absente (XOF implicite) | **Obligatoire** : la devise du compte du joueur, donc celle de l'opérateur |
| Réponse `OK` de `debit`, `credit`, `rollback` | Reprend `txId` (et `originalTxId`) | Reprend aussi **`currency`**, à l'identique (§12.3) |
| `session/validate` | `currency` vaut `XOF`, rien d'autre | `currency` vaut la devise du compte : `XOF`, `EUR` ou `USD` |
| Pseudo du joueur | — | `session/validate` peut répondre **`displayName`**, **facultatif** (§12.4, D-124) |
| `balance` | `balance` seul | `balance` **et** `currency` |
| Mouvement dans une autre devise que le compte | — | **Rejeté** : `400`, `INVALID_REQUEST`, rien n'est fait ni mémorisé (§12.3) |
| Clés de signature | Une clé par environnement | **Une clé par opérateur et par environnement** (§12.5) |

Pour un portefeuille en francs CFA, le passage de `1.0.0-draft.2` à `1.1.0` se résume à lire `"currency": "XOF"` dans les mouvements et à la répéter dans les réponses : l'unité mineure du franc CFA est le franc, les montants ne changent pas.

### 12.2 Montants en unités mineures

Un montant est un **nombre entier JSON** d'unités mineures de la devise (norme ISO 4217) : jamais un nombre à virgule, jamais une chaîne.

| Devise | Exposant | Unité mineure | Exemple : le montant… | …s'écrit |
| --- | --- | --- | --- | --- |
| `XOF` | 0 | le franc | 5 000 F CFA | `5000` |
| `EUR` | 2 | le centime | 12,34 € | `1234` |
| `USD` | 2 | le cent | 0,01 $ | `1` |

- Le plus petit montant d'un mouvement est **une unité mineure** (1 F, 0,01 €) : `amount` ≥ 1.
- `12.34`, `"1234"` et `0` sont refusés : `400`, `INVALID_REQUEST`.
- Un gain est calculé par le jeu en unités mineures et **arrondi à l'unité mineure inférieure** : une mise de 12,34 € encaissée à 1,37x rapporte ⌊ 1234 × 137 / 100 ⌋ = `1690`, soit 16,90 €. Le portefeuille crédite le montant reçu, sans le recalculer.
- Un portefeuille qui tient ses comptes autrement (en unités principales, en décimal) convertit chez lui, sans arrondi : un montant reçu est toujours exact.

### 12.3 La devise, vérifiée des deux côtés

- **Le jeu** envoie dans chaque mouvement la devise de l'opérateur du joueur, et refuse avant tout envoi un mouvement dans une autre devise. Il refuse aussi une session dont `session/validate` répond une autre devise que celle de l'opérateur : le joueur n'entre pas dans le jeu.
- **Le portefeuille** rejette un mouvement dont `currency` n'est pas la devise du compte du joueur, ou qui n'a pas de `currency` : `400`, `"outcome": "ERROR"`, `"code": "INVALID_REQUEST"`. Comme toute requête rejetée (§2.3), **rien n'est fait, rien n'est mémorisé**. C'est un garde-fou contre un mouvement envoyé au mauvais opérateur.
- **La réponse `OK`** d'un `debit`, d'un `credit` ou d'un `rollback` reprend `currency` à l'identique, comme `txId` (§2.4). Une réponse `OK` dans une autre devise est illisible pour le jeu : ni un succès ni un échec, une issue inconnue, rejouée avec le même `txId`, et une alerte dès la première occurrence.

### 12.4 Les cinq appels en `1.1.0`

Les tableaux des §3.1 à §3.5 restent valables ; s'y ajoutent les champs ci-dessous. Exemples pour un compte en euros.

**`POST /session/validate`.** Requête inchangée. Réponse `OK` : `currency` vaut la devise du compte (`XOF`, `EUR` ou `USD`), et, si l'opérateur le souhaite, `displayName`. Refus inchangés.

| Champ ajouté | Type | Description |
| --- | --- | --- |
| `displayName` | texte, **facultatif** | Pseudo du joueur, tel que l'opérateur veut qu'il apparaisse dans le jeu (D-124) : 1 à 32 caractères, sans caractère de contrôle ni espace au début ou à la fin. **Seul champ facultatif du contrat.** Absent, le jeu affiche « Joueur ». Le jeu ne fabrique jamais de pseudo à partir de `playerId` et ne montre jamais `playerId`. Un `displayName` mal formé est ignoré comme un champ inconnu (§2.1) : la session reste valable, le joueur apparaît « Joueur » |

<!-- exemple-1.1: sessionValidate.request -->
```json v1.1
{ "token": "example-session-token-not-a-real-one" }
```

<!-- exemple-1.1: sessionValidate.response -->
```json v1.1
{ "outcome": "OK", "playerId": "player-2002", "currency": "EUR", "limits": {}, "displayName": "Awa K." }
```

<!-- exemple-1.1: sessionValidate.response -->
```json v1.1
{ "outcome": "REFUSED", "code": "SESSION_EXPIRED" }
```

**`GET /balance`.** Requête inchangée : `GET /balance?playerId=player-2002`. Réponse `OK` : `balance` en unités mineures, et `currency`.

<!-- exemple-1.1: balance.response -->
```json v1.1
{ "outcome": "OK", "balance": 500000, "currency": "EUR" }
```

<!-- exemple-1.1: balance.response -->
```json v1.1
{ "outcome": "REFUSED", "code": "PLAYER_NOT_FOUND" }
```

**`POST /debit`.** Requête : les champs du §3.3, `amount` en unités mineures, et `currency` (obligatoire). Réponse `OK` : `txId`, `balance` en unités mineures, `currency` répétée.

| Champ ajouté | Type | Description |
| --- | --- | --- |
| `currency` | `"XOF"`, `"EUR"` ou `"USD"` | Devise du compte, celle de l'opérateur. Requête et réponse `OK` |

<!-- exemple-1.1: debit.request -->
```json v1.1
{
  "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit",
  "playerId": "player-2002",
  "roundId": "r-000042",
  "betId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34",
  "amount": 1234,
  "currency": "EUR"
}
```

<!-- exemple-1.1: debit.response -->
```json v1.1
{ "outcome": "OK", "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit", "balance": 498766, "currency": "EUR" }
```

<!-- exemple-1.1: debit.response -->
```json v1.1
{ "outcome": "REFUSED", "code": "INSUFFICIENT_FUNDS" }
```

Le même débit pour un opérateur en francs CFA : les montants du §3.3, et `"currency": "XOF"`.

<!-- exemple-1.1: debitXof.request -->
```json v1.1
{
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit",
  "playerId": "player-1001",
  "roundId": "r-000042",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "amount": 500,
  "currency": "XOF"
}
```

<!-- exemple-1.1: debitXof.response -->
```json v1.1
{ "outcome": "OK", "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit", "balance": 12000, "currency": "XOF" }
```

**`POST /credit`.** Comme le débit : `amount` (le gain, arrondi au centime inférieur par le jeu) et `currency` dans la requête ; `currency` répétée dans la réponse `OK`.

<!-- exemple-1.1: credit.request -->
```json v1.1
{
  "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:credit",
  "playerId": "player-2002",
  "roundId": "r-000042",
  "betId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34",
  "amount": 1690,
  "currency": "EUR"
}
```

<!-- exemple-1.1: credit.response -->
```json v1.1
{ "outcome": "OK", "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:credit", "balance": 500456, "currency": "EUR" }
```

<!-- exemple-1.1: credit.response -->
```json v1.1
{ "outcome": "REFUSED", "code": "DEBIT_NOT_FOUND" }
```

**`POST /rollback`.** Les champs du §3.5 et `currency`, la devise du débit annulé ; `currency` répétée dans la réponse `OK`.

<!-- exemple-1.1: rollback.request -->
```json v1.1
{
  "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:rollback",
  "originalTxId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit",
  "playerId": "player-2002",
  "currency": "EUR"
}
```

<!-- exemple-1.1: rollback.response -->
```json v1.1
{ "outcome": "OK", "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:rollback", "originalTxId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit", "balance": 500000, "currency": "EUR" }
```

<!-- exemple-1.1: rollback.response -->
```json v1.1
{ "outcome": "REFUSED", "code": "DEBIT_ALREADY_CREDITED" }
```

**Mouvement sans `currency`, dans une autre devise, ou avec un montant décimal** : rejeté.

<!-- exemple-1.1: error -->
```json v1.1
{ "outcome": "ERROR", "code": "INVALID_REQUEST" }
```

### 12.5 Une clé par opérateur et par environnement

- Chaque opérateur reçoit, pour chaque environnement (recette, production), **sa** clé : un `X-Game-Key-Id` et un secret qui ne servent qu'à lui. Deux opérateurs ne partagent jamais un identifiant de clé ni un secret ; la plateforme refuse de démarrer hors développement si c'est le cas, ou si un opérateur actif n'a pas sa clé.
- L'adresse de base du portefeuille est propre à chaque opérateur et à chaque environnement (§2.1).
- La signature est celle du §7, inchangée : mêmes en-têtes, même texte signé, même fenêtre de 30 secondes, même mémoire des nonces. Les règles du §7.6 (taille, transmission, rotation) s'appliquent à chaque clé.
- La clé du lanceur (`POST /operator/v1/launch`, D-111) est une autre clé, dans l'autre sens : c'est l'opérateur qui signe. Elle n'est pas décrite ici.

### 12.6 Questions et recette

- **Les questions P-1 à P-14 du §10 se posent à chaque opérateur**, P-3 en tête ; ses réponses sont rangées dans sa fiche. P-9 (relevé des mouvements pour le rapprochement quotidien) compte davantage avec plusieurs opérateurs : le rapprochement se fait opérateur par opérateur, dans sa devise.
- **Pas de kit de conformité dans cette version** (D-116, question Q-38 ouverte) : la liste de `BACKOFFICE.md` §8.4 sert de fiche de recette manuelle du portefeuille de recette d'un opérateur.

### 12.7 Pour l'équipe du jeu

- Schémas `1.1.0` : `services/wallet-connector/src/contract/schemas-v1-1.ts` (`WALLET_CALLS_V1_1`, `WALLET_CONTRACT_VERSION_V1_1`), lecture des réponses `readWalletResponseV11` (`txId`, `originalTxId` et `currency` comparés à la requête), exemples `WALLET_API_EXAMPLES_V1_1`. Les blocs `json v1.1` de ce §12 sont validés contre ces schémas par `wallet-api-doc.test.ts`.
- Client par opérateur : `createOperatorWallets` ; portefeuilles simulés `demo-xof` (Jon Do, 5 000 000 F) et `demo-eur` (Jane Doe, 5 000,00 € = `500000`), qui appliquent ce §12, refus `INVALID_REQUEST` compris.
- Pseudo (D-124) : `displayName` de `sessionValidateResponseSchemaV11` ; un pseudo mal formé est retiré de la réponse lue (`listIgnoredResponseFields` le nomme). Les opérateurs simulés donnent celui de leurs comptes (« Jane Doe », « Jon Do »).
- Relevé (§12.8) : `walletStatementSchema` et `WALLET_STATEMENT_EXAMPLE` (`services/wallet-connector/src/statement.ts`) ; le bloc `json v1.1` du §12.8 est validé par `wallet-api-doc.test.ts`.

### 12.8 Relevé des mouvements — forme provisoire (P-9)

Le rapprochement quotidien (§9) compare, opérateur par opérateur et dans sa devise, les mouvements que le jeu a enregistrés à ceux que le portefeuille a **réellement appliqués**. La façon dont un portefeuille donne cette liste est la question **P-9**, encore ouverte (§10) : fichier, export ou appel. En attendant la réponse de chaque opérateur, voici la forme que le jeu lit (D-128). Elle est **provisoire** : elle sera adaptée à la réponse de chaque opérateur, sans changer les cinq appels.

| Champ | Type | Description |
| --- | --- | --- |
| `operatorId` | texte | Opérateur du relevé ; un relevé d'un autre opérateur est refusé avant toute comparaison |
| `currency` | `"XOF"`, `"EUR"` ou `"USD"` | Devise de l'opérateur ; chaque mouvement est dans cette devise |
| `fromMs`, `toMs` | entiers (ms depuis 1970, UTC) | Période couverte, `[fromMs, toMs[` ; `fromMs` < `toMs`. Un mouvement du jeu hors de cette période n'est pas déclaré absent |
| `movements` | liste | **Chaque mouvement appliqué à un solde** pendant la période, et seulement ceux-là : ni refus, ni requête rejetée, ni rejeu sans effet |
| `movements[].txId` | texte | Le `txId` reçu dans la requête (§2.2) |
| `movements[].type` | `"DEBIT"`, `"CREDIT"` ou `"ROLLBACK"` | Le type du mouvement |
| `movements[].playerId` | texte | Le joueur |
| `movements[].amount` | entier ≥ 1 | Montant en unités mineures de `currency` (§12.2) |
| `movements[].currency` | devise | Égale à `currency` |
| `movements[].appliedAtMs` | entier (ms, UTC) | Instant où le portefeuille a appliqué le mouvement ; dans `[fromMs, toMs[` |
| `manualPayouts` | liste, ou `null` | Gains versés à la main par le service client pour un crédit refusé (§3.4), par leur référence ; `null` si le relevé ne les porte pas (le jeu dit alors qu'il ne peut pas les vérifier) |
| `manualPayouts[].reference` | texte (1 à 200 caractères) | Référence du versement, celle que le service client a saisie |
| `manualPayouts[].playerId`, `amount`, `currency` | | Le joueur, le montant en unités mineures, la devise |

<!-- exemple-1.1: statement -->
```json v1.1
{
  "operatorId": "demo-eur",
  "currency": "EUR",
  "fromMs": 1796425200000,
  "toMs": 1796511600000,
  "movements": [
    { "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit", "type": "DEBIT", "playerId": "player-2002", "amount": 1234, "currency": "EUR", "appliedAtMs": 1796462102120 },
    { "txId": "8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:credit", "type": "CREDIT", "playerId": "player-2002", "amount": 1690, "currency": "EUR", "appliedAtMs": 1796462111480 }
  ],
  "manualPayouts": [{ "reference": "PAY-2026-12-05-0001", "playerId": "player-2003", "amount": 2500, "currency": "EUR" }]
}
```

Ce que le jeu en fait : chaque écart (mouvement absent d'un côté, appliqué deux fois, montant, joueur ou devise différents, mouvement non abouti, versement manuel absent du relevé) est nommé avec la mise, le joueur, le montant et le `txId`, et lève l'alerte `RECONCILIATION_DISCREPANCY` ; un débit appliqué après son annulation garde son alerte propre (`LATE_DEBIT_REPORTED`, §10.1).
