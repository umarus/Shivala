# API portefeuille — contrat entre le jeu crash et le portefeuille Bet360

| | |
| --- | --- |
| Version du contrat | `1.0.0-draft.1` — **proposition**, à valider par l'équipe portefeuille Bet360 |
| Auteur | Équipe du jeu crash (connecteur portefeuille) |
| Destinataire | Équipe qui gère le portefeuille interne de Bet360 |
| Statut | Les règles ci-dessous sont celles que le jeu attend. Les points que nous ne pouvons pas fixer seuls sont au §10, sous forme de questions. |

Ce document se lit seul. Il décrit les cinq appels que le jeu fait au portefeuille, la forme exacte des requêtes et des réponses, les codes d'erreur, la règle d'idempotence, la signature des appels et les délais d'attente.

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
- **Objets stricts** : le jeu n'envoie aucun autre champ que ceux décrits, et **refuse une réponse qui contient un champ inconnu ou à laquelle il manque un champ**. Il n'y a pas de champ facultatif. Tout ajout passe par une nouvelle version de ce contrat.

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

Refus possibles : `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `PLAYER_NOT_FOUND`. Un débit refusé ne prélève rien.

<!-- exemple: debit.response -->
```json
{ "outcome": "REFUSED", "code": "INSUFFICIENT_FUNDS" }
```

Le débit est tout ou rien : jamais de prélèvement partiel.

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

Refus possibles, **tous anormaux** (ils déclenchent une alerte côté jeu) : `DEBIT_NOT_FOUND` (le portefeuille ne connaît aucun débit réussi pour cette mise), `DEBIT_ROLLED_BACK` (le débit de cette mise a été annulé).

<!-- exemple: credit.response -->
```json
{ "outcome": "REFUSED", "code": "DEBIT_NOT_FOUND" }
```

Le jeu retente un crédit sans réponse **jusqu'au succès**, pendant des heures s'il le faut, toujours avec le même `txId` (§8).

### 3.5 `POST /rollback` — annuler un débit

Le jeu annule un débit quand le joueur annule sa mise avant le départ de la manche, quand la mise n'a pas pu être confirmée avant la fermeture des mises, ou quand la manche est invalidée. L'annulation rend au joueur le montant exact du débit.

Requête :

| Champ | Type | Description |
| --- | --- | --- |
| `txId` | Chaîne | `<betId>:rollback`. Identifiant propre à l'annulation ; clé d'idempotence de cet appel |
| `originalTxId` | Chaîne | `<betId>:debit`. Le `txId` du débit à annuler |

<!-- exemple: rollback.request -->
```json
{
  "txId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:rollback",
  "originalTxId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11:debit"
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

Refus possibles : `DEBIT_ALREADY_CREDITED` (un gain a déjà été versé pour cette mise) et `DEBIT_NOT_FOUND`.

<!-- exemple: rollback.response -->
```json
{ "outcome": "REFUSED", "code": "DEBIT_ALREADY_CREDITED" }
```

**Point ouvert — annulation d'un débit que le portefeuille ne connaît pas.** Ce cas arrive réellement : le jeu envoie un débit, n'obtient pas de réponse à temps, et doit l'annuler sans savoir s'il a été appliqué. La requête de débit peut même arriver au portefeuille **après** son annulation. La réponse à donner (`OK` sans effet, ou refus `DEBIT_NOT_FOUND`) et ce que devient un débit arrivé après son annulation ne sont pas fixés par ce document : voir §10, P-3. Le code `DEBIT_NOT_FOUND` est réservé dans l'attente de la réponse.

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
| `DEBIT_NOT_FOUND` | `credit`, `rollback` (réservé, P-3) | Aucun débit réussi connu pour cette mise |
| `DEBIT_ROLLED_BACK` | `credit` | Le débit de cette mise a été annulé |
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
4. Le couple (clé, nonce) n'a pas déjà été accepté pendant les **60 dernières secondes** (deux fois la fenêtre). Sinon : `401 REPLAYED_REQUEST`.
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
- Les réponses du portefeuille ne sont pas signées : leur intégrité repose sur HTTPS et le réseau interne. Un TLS mutuel peut s'ajouter à la signature ; il ne la remplace pas dans cette version (§10, P-7).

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

Quand le jeu n'obtient pas de réponse exploitable (délai dépassé, connexion coupée, statut `5xx` ou inattendu, corps illisible), **il ne sait pas si le mouvement a été fait**. Il ne suppose rien :

- il **rejoue la même requête avec le même `txId`** jusqu'à obtenir `OK`, `REFUSED` ou `ERROR` ;
- le portefeuille doit donc répondre au rejeu par sa première réponse si le mouvement avait été fait, ou traiter la requête normalement s'il ne l'avait jamais reçue.

Ce que le jeu fait ensuite, appel par appel :

| Appel | Sans réponse exploitable |
| --- | --- |
| `session/validate` | La connexion du joueur est refusée ; il réessaie |
| `balance` | Le solde n'est pas affiché ; aucun autre effet |
| `debit` | Rejeu du même `txId` tant que les mises sont ouvertes. **Sans réponse à la fermeture des mises : la mise est refusée au joueur et le jeu envoie un `rollback`**, qu'il rejoue jusqu'à réponse. Le portefeuille peut donc recevoir l'annulation d'un débit qu'il a appliqué, ou qu'il n'a jamais reçu, ou qu'il recevra plus tard (§10, P-3) |
| `credit` | Rejeu du même `txId` **jusqu'au succès**, à intervalles croissants ; alerte interne au bout de quelques minutes. Un gain n'est jamais abandonné |
| `rollback` | Rejeu du même `txId` jusqu'à réponse |

### 8.3 Ce que le jeu attend du portefeuille

- Une réponse `5xx` ou une absence de réponse peut survenir **après** que le mouvement a été appliqué : c'est précisément le cas que l'idempotence couvre.
- Une requête ne doit jamais être appliquée à moitié.
- Si le portefeuille limite le débit des appels (`429`), le jeu le traite comme une issue inconnue et rejoue.

## 9. Rapprochement quotidien

Le jeu conserve une ligne par mouvement (`txId`, type, montant, statut, nombre d'essais) et doit la rapprocher chaque jour des mouvements du portefeuille. Le moyen d'obtenir la liste des mouvements côté portefeuille n'est pas défini par ce contrat : voir §10, P-9.

## 10. Questions à l'équipe portefeuille Bet360

Ces points ne sont pas tranchés par ce document. Le jeu ne code aucune règle qui en dépende avant d'avoir une réponse écrite.

| N° | Question | Pourquoi elle compte |
| --- | --- | --- |
| P-1 | **Contenu de `limits`** renvoyé par `session/validate`. Quels champs : limites de mise propres au joueur ? plafonds de dépense ou de perte (jeu responsable) ? durée de session ? Qui les applique : le portefeuille en refusant le débit, ou le jeu ? Si c'est le portefeuille, avec quel code de refus ? | Conformité. Aujourd'hui le jeu transporte l'objet sans le lire |
| P-2 | **Bonus et freebets.** Une mise peut-elle être financée par un solde bonus ou un freebet ? Si oui : `balance` renvoie-t-il un ou plusieurs soldes ? le débit choisit-il lui-même la source ? le gain d'une mise financée par un freebet est-il crédité en entier, net de la mise, sur quel solde ? une annulation rend-elle le freebet ? | Aucun champ de ce contrat ne distingue les soldes. La décision appartient au produit Bet360 |
| P-3 | **Annulation d'un débit inconnu.** Que répond le portefeuille à un `rollback` dont `originalTxId` lui est inconnu (jamais reçu, ou reçu et refusé) : `OK` sans mouvement, ou refus `DEBIT_NOT_FOUND` ? Et que devient un `debit` qui arrive **après** l'annulation de son `txId` : est-il refusé, ou appliqué ? | Si ce débit tardif est appliqué, le joueur est débité d'une mise qui n'existe pas. Le jeu a besoin qu'un débit annulé ne puisse plus jamais être appliqué |
| P-4 | **Jeton de session.** Format (opaque, JWT ?), longueur maximale, durée de vie, usage unique ou non. Que doit faire le jeu d'une connexion ouverte quand le jeton expire ? Comment le joueur obtient-il un nouveau jeton pour se reconnecter après une coupure réseau ? `session/validate` doit-il renvoyer une heure d'expiration ? | Reconnexion sur réseau mobile ; un joueur déconnecté garde ses mises en cours |
| P-5 | **`playerId`.** Format exact, longueur, stabilité dans le temps. Peut-il contenir des caractères à encoder dans une URL ? | Paramètre de `GET /balance` ; clé de toutes nos tables |
| P-6 | **Conservation des `txId`.** Pendant combien de temps un `txId` rejoué renvoie-t-il sa première réponse ? | Les crédits sont retentés jusqu'au succès, parfois longtemps |
| P-7 | **Sécurité.** La signature HMAC décrite au §7 convient-elle, seule ou avec un TLS mutuel ? Procédure d'échange et de rotation des clés ? Fenêtre de 30 secondes acceptable ? | À figer avant tout test d'intégration |
| P-8 | **Temps de réponse et capacité.** Temps de réponse garanti (99 % des appels) pour `debit` et `credit` ? Limite d'appels par seconde ? Fenêtres de maintenance ? | Un débit doit aboutir en bien moins de 6 secondes ; toutes les mises d'une manche arrivent dans la même fenêtre |
| P-9 | **Rapprochement.** Comment le jeu obtient-il la liste des mouvements d'une journée (appel, export, fichier) ? Avec quels champs ? | Rapprochement quotidien exigé avant mise en ligne |
| P-10 | **Autres refus.** Le portefeuille refuse-t-il un débit ou un crédit pour d'autres motifs que ceux du §6 (auto-exclusion, limite atteinte, compte en cours de vérification, plafond de gain soumis à contrôle) ? Un crédit pour une mise débitée est-il bien **toujours** accepté ? | Chaque motif doit avoir un code stable ; un crédit refusé bloque un gain |
| P-11 | **Champs et évolution.** Le portefeuille a-t-il besoin d'autres champs (identifiant du jeu, canal, devise dans chaque mouvement, `playerId` dans `rollback`) ? Y a-t-il un environnement de test, et à quelle adresse ? | Le jeu refuse tout champ inconnu : un ajout se décide ensemble, par une nouvelle version du contrat |
| P-12 | **Annulation après crédit, crédit après annulation.** Le jeu ne les envoie jamais. Le portefeuille confirme-t-il les refus `DEBIT_ALREADY_CREDITED` et `DEBIT_ROLLED_BACK` ? | Garde-fou contre un défaut du jeu |

## 11. Pour l'équipe du jeu

- Types, schémas de validation, interface `WalletClient`, signature et exemples : `services/wallet-connector/src/contract/`, exportés par `@shivala/wallet-connector`.
- Les exemples JSON de ce document et le texte à signer du §7.5 sont validés contre les schémas par un test (`wallet-api-doc.test.ts`) : un exemple modifié ici sans le contrat, ou l'inverse, fait échouer `npm test`.
- Correspondance avec les questions internes : P-1 = R-9, P-2 = « bonus et freebets » de la spécification §6, P-4 = Q-13, P-5 et la documentation réelle = Q-3.
- Précisions apportées à la spécification §6, à relire par l'architecte : refus métier en `200` ; champ `balance` dans les réponses aux mouvements ; `rollback` portant son propre `txId` en plus de celui du débit d'origine ; codes propres au portefeuille (§6).
- Tant que la documentation réelle du portefeuille n'est pas reçue, un portefeuille simulé implémente ce contrat. Le portefeuille réel peut différer : l'écart sera absorbé dans le seul connecteur.
