# Protocole temps réel client ↔ serveur

Auteur : Yao (tâches J1-Y1, J1-CY1, J1-CY2, J2-Y1, J2-Y1b, J2-Y2, J3-Y1, J6-Y1). Référence : [`SPEC.md`](SPEC.md) §5 (fait foi), §3, §8, §10 ; [`DECISIONS.md`](DECISIONS.md) ; [`ARCHITECTURE.md`](ARCHITECTURE.md) §8.

Ce document décrit chaque message échangé entre le client de jeu et la passerelle : sens, moment d'envoi, champs, exemple. **Le code fait foi pour les champs** : `packages/protocol/src/client/`, exporté par `@shivala/protocol`. Un test valide tous les exemples JSON de ce document contre les schémas ; un exemple faux fait échouer `npm test`.

Version du protocole : **7** (`PROTOCOL_VERSION`). Ce que chaque version change : §3.1 (version 2), §3.2 (version 3), §3.3 (version 4), §3.4 (version 5), §3.5 (version 6), §3.6 (version 7).

> **Version 8 (J6-Y1), plateforme multi-opérateurs : §3.7 et §9.** Elle existe **à côté** de la version 7 : `protocolV8` dans `@shivala/protocol` (`PROTOCOL_VERSION` de la racine reste `7`, celui du client de jeu jusqu'à J6-I7). La passerelle parle les deux ; une session de version 7 est une session de l'opérateur par défaut de la passerelle, en XOF. La version 7 disparaît à J6-A2, quand la racine passe à la version 8. Le reste de ce document (§1 à §8) décrit la version 7 ; tout ce qui n'est pas dit au §9 vaut aussi pour la version 8.

> **Les versions 4 et 5 sont validées** (D-071 pour la version 4, D-077 pour la version 5) : leurs ajouts font partie du protocole au même titre que les autres. **La version 6 (J2-Y2, §3.5)** réalise les corrections que ces deux décisions demandaient ; elle ne contient aucun choix nouveau et passe, comme tout changement (§3), par la relecture d'Awa. **La version 7 (J3-Y1, §3.6)** ajoute un seul message, `session.open`, par lequel le client présente son jeton de session (D-096) ; elle est **à valider par la relecture d'Awa**.

## 1. Transport

- WebSocket, messages **texte**, un objet **JSON** par trame, encodé en UTF-8.
- Adresse : `ws://<hôte>:<port>/ws` en développement, `wss://` ailleurs. **L'adresse ne porte aucun paramètre** : ni jeton, ni joueur, ni version.
- La connexion est authentifiée par un jeton de session court délivré par Bet360 (SPEC §5) — en développement, par la plateforme simulée (`POST /sim/session`, `INTEGRATION-SIMULEE.md` §B.2). **Le jeton n'est jamais dans l'URL ni dans un en-tête** (une adresse finit dans des journaux) : il est transmis dans le **premier message** de la connexion, `session.open` (§6.17), avec la version du protocole que parle le client.
- **Ouverture, pas à pas (version 7).**
  1. Le client obtient un jeton **neuf** (un par connexion, la première comprise).
  2. Il ouvre la WebSocket. La passerelle n'envoie rien tant que la session n'est pas ouverte.
  3. Il envoie `session.open` dans les **5 secondes** (`SESSION_OPEN_TIMEOUT_MS`).
  4. La passerelle vérifie le jeton, interroge le portefeuille (`POST /session/validate`), applique « un compte, une session », puis envoie `state.sync`, suivi de `history.rounds`. À partir de `state.sync`, le client reçoit la diffusion et peut envoyer ses demandes ; **il n'envoie rien d'autre avant**.
  5. Refus : §6.17. En bref, `error` / `UNAUTHENTICATED` puis fermeture **4002** (jeton absent, illisible, refusé, périmé, ou tout autre message que `session.open` en premier) ; fermeture **4005** sans message si la version annoncée n'est pas celle de la passerelle.
- Le jeton est vérifié **une fois**, à l'ouverture : une connexion ouverte n'est pas fermée quand il expire (D-096).
- Aucun message ne porte de `playerId` : la passerelle le tire de la session authentifiée.
- À la connexion et à chaque reconnexion, le serveur envoie `state.sync`, puis `history.rounds`. Ce second message ne contient que des manches terminées, jamais la manche en cours (§2.4).
- Contrôle de l'origine : la passerelle refuse (HTTP 403, avant l'ouverture de la WebSocket) une page dont l'origine n'est pas dans sa liste (`GATEWAY_ALLOWED_ORIGINS`).
- Les fermetures décidées par la passerelle portent un code WebSocket de la plage 4000-4999 : §6.16.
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
| Heure | `closesAt`, `startedAt`, `serverTime`, `openedAtMs`, `voidedAtMs`, `announcedAtMs`, `effectiveAtMs`, `asOfMs` | Heure murale, en millisecondes depuis le 1er janvier 1970 UTC, entier. `announcedAtMs`, `effectiveAtMs` et `asOfMs` sont lus à l'horloge de la base (D-055) ; `openedAtMs` à l'horloge du moteur (définition ci-dessous) |
| Durée | `noticeMs` | Entier de millisecondes |
| Rang | `chainIndex`, `beforeChainIndex` | Entier ≥ 0 : rang de la graine de la manche dans la chaîne de graines, sans trou, manches invalidées comprises (D-056, D-071). Porté par les manches **terminées** seulement (`history.rounds`, `voided.rounds`) |
| Empreinte, graine | `seedHash`, `seed` | 64 caractères hexadécimaux minuscules |

**Forme des multiplicateurs côté client (D-045).** Les noms de SPEC §5 sont conservés (`autoCashout`, `multiplier`, `crashPoint`) et leur valeur est un entier de centièmes, comme dans les contrats internes (`autoCashoutCents`, `multiplierCents`, `crashPointCents`). Il n'y a donc **aucune conversion**, ni à la passerelle ni ailleurs, et aucun nombre à virgule ne circule. Le client divise par 100 pour l'affichage seulement. Les deux paramètres du tirage gardent le nom et l'unité de `@shivala/fairness` (`houseEdgeBps`, `maxMultiplierCents`) : le joueur les passe tels quels à la fonction de vérification. Règle générale (D-045) : un champ que SPEC §5 nomme garde son nom ; tout autre champ porte son unité dans son nom.

Risque connu de ces noms sans unité : `autoCashout: 250` signifie 2,50x, pas 250x. Le schéma refuse un multiplicateur non entier et une cible inférieure à `101` ; le client convertit dans un seul module (J4-I2) et affiche la cible **renvoyée par `bet.accepted`**, pas la saisie locale (J4-I4).

**Heures.** Elles servent à l'affichage (compte à rebours, animation de la courbe). Aucune décision d'argent ne s'appuie sur elles : la fermeture des mises et l'instant d'arrêt sont jugés par le moteur sur sa propre horloge (D-013, D-035). Le client estime son décalage avec le serveur à partir de `serverTime` (`state.sync`, `sync.heartbeat`).

**`openedAtMs` — une seule définition (D-071, point 2).** C'est **l'heure murale du moteur, en millisecondes Unix entières, à l'instant de son horloge monotone où la manche entre en `BETTING`** ; la configuration de la manche est figée à ce même instant. Le moteur la calcule **une fois** par manche : le même nombre est dans `round.betting`, dans `round` de `state.sync` et, une fois la manche terminée, dans `history.rounds` (le service de mises l'archive tel quel). Ce n'est jamais l'horloge de la base, ni l'heure à laquelle un service a lu un événement. C'est l'instant auquel le préavis d'une manche se contrôle (§6.13) ; les heures du calendrier étant lues à l'horloge de la base, la comparaison vaut à l'écart près des deux horloges, que l'exploitation tient sous 5 secondes (D-071, point 6).

### 2.3 Idempotence

Deux des trois demandes du client portent un `requestId` généré par le client, que la réponse reprend : `bet.place` et `bet.cashout`. **`bet.cancel` n'en porte pas : c'est une exception voulue** à SPEC §1 (D-062, EC-28), expliquée ci-dessous. Sans réponse (coupure, `error` / `SERVICE_UNAVAILABLE`), le client **rejoue la même demande** : avec le même `requestId` pour `bet.place` et `bet.cashout`, avec le même `betId` pour `bet.cancel`. Il ne génère jamais un nouveau `requestId` pour la même intention.

- **`bet.place`.** Le `requestId` est la clé d'idempotence : rejouer la même demande (même `requestId`, même contenu) donne la même réponse, sans second effet. `REQUEST_ID_CONFLICT` refuse un `requestId` déjà utilisé pour une autre demande : par le même joueur avec un contenu différent, ou par un autre joueur. Dans ce second cas, la réponse ne donne aucune information sur l'autre demande. **`REQUEST_ID_CONFLICT` ne concerne que `bet.place`** (D-062, EC-29).
- **`bet.cashout`.** La clé d'un encaissement est **la mise** : une décision par mise (D-036), jamais un second gain. Son `requestId` sert à relier la réponse à la demande (`bet.cashed` de nature `MANUAL`, `bet.cashout_rejected`) et il est tracé dans la décision ; il n'est pas soumis à l'unicité. Un `requestId` réutilisé pour un encaissement n'est donc jamais refusé pour ce motif : `REQUEST_ID_CONFLICT` ne fait pas partie de `CashoutRejectionCode`.
- **`bet.cancel`.** Pas de `requestId`, comme dans SPEC §5. **La mise est la clé d'idempotence** : une mise ne s'annule qu'une fois, et le `txId` de l'annulation du débit dérive de la mise. Réponse à un rejeu (D-062) :
  - une fois l'annulation du joueur **réussie**, tout rejeu de `bet.cancel` pour cette mise reçoit de nouveau `bet.cancelled`, avec la même mise, et aucune seconde annulation n'est émise ;
  - un **refus n'est pas mémorisé** : `bet.cancel_rejected` reflète l'état de la mise à chaque appel. Une annulation refusée une fois peut donc réussir au rejeu si l'état de la mise le permet, et inversement le code peut changer d'un appel à l'autre ;
  - une mise `CANCELLED` **pour une autre raison** que l'annulation du joueur (mise refusée) reçoit `bet.cancel_rejected` / `BET_NOT_ACTIVE`.

  Les réponses `bet.cancelled` et `bet.cancel_rejected` désignent la demande par leur `betId`. Un `error` qui répond à un `bet.cancel` a un `requestId` `null` (§6.6) : le client qui le reçoit rejoue l'annulation de chaque mise dont il attend encore la réponse, ce qui est sans risque puisque la mise est la clé.

**Demandes de lecture (version 4).** `state.request`, `parameters.request` et `voided.request` ne déplacent pas d'argent et ne portent pas de `requestId` : les rejouer est sans effet. Elles comptent dans la limite de demandes par seconde.

**Portée d'un `requestId` (D-062, EC-29).** Un `requestId` de `bet.place` est **unique pour tout le jeu**, pas seulement pour un joueur (SPEC §7). Le client le tire d'un **générateur cryptographique** (UUID version 4) : deviner ou bloquer l'identifiant d'un autre joueur est alors impraticable. Un compteur, une heure ou tout identifiant prévisible sont exclus.

### 2.4 Secret du point d'arrêt

`round.crashed` est le premier message d'une manche qui porte son point d'arrêt et sa graine ; pour une manche invalidée, c'est `round.voided`. **Aucun message qui peut partir avant la fin d'une manche ne porte ni ne laisse déduire son point d'arrêt ou sa graine.**

- **Messages sans résultat.** `round.betting`, `round.started`, `feed.*`, `bet.*`, `balance.updated`, `parameters.announced`, `parameters.schedule`, `sync.heartbeat`, `error`, `session.replaced` sont des objets stricts **sans aucun champ capable de porter un point d'arrêt ou une graine**. `state.sync` non plus, pour une manche en `BETTING` ou `RUNNING`, ni dans ses listes de mises.
- **Rien qui laisse déduire l'arrêt.** Un statut de mise peut dire qu'une manche est finie : `LOST` (arrêt) ou `REFUNDED` (invalidation). `state.sync` **refuse** donc une mise `LOST` ou `REFUNDED` dans une manche en `BETTING` ou `RUNNING`, et toute mise de `bets` qui n'est pas une mise de `round` (§5.12). `balance.updated` ne porte jamais une mise `LOST` : il ne suit qu'un crédit ou un remboursement abouti (§6.9).
- **Messages qui portent un résultat.** Cinq messages ont les champs `crashPoint` et `seed` : `round.crashed` et `round.voided` (émis par le moteur à la fin de la manche, jamais avant), `state.sync` dans ses seules formes `CRASHED` et `SETTLED`, `history.rounds` et `voided.rounds`.
- **`history.rounds` et `voided.rounds` partent alors qu'une manche peut être en cours** (le premier suit `state.sync` à chaque connexion, le second répond à une demande faite à n'importe quel moment). Règle (EC-25, `ARCHITECTURE.md` §8.7) : ils portent **uniquement des manches dont l'arrêt ou l'invalidation est enregistré** en base (D-047, D-056), **jamais l'identifiant de la manche en cours**. Le schéma l'impose aux deux : le message nomme la manche dont le résultat est encore secret (`openRoundId`), et **une liste qui contient cette manche, ou deux fois la même manche, n'est pas un message valide** (§6.8, §6.15). Une entrée du journal des manches invalidées ne peut en outre pas exister sans le motif, l'état et l'instant de son invalidation. Qui construit le message le valide avant de l'émettre (D-053) ; le client le valide à la réception et vérifie que la liste ne contient aucune manche qu'il sait en cours.
- **Ce que ces deux listes disent d'une manche terminée ne dit rien de la manche en cours ni d'une manche à venir** (version 6 : `chainIndex` et `openedAtMs` dans `history.rounds`). Le raisonnement, champ par champ :
  - **`seed` d'une manche terminée.** La chaîne est jouée vers les antécédents : la graine de rang *i* est le SHA-256 de la graine de rang *i* + 1 (`FAIRNESS.md` §3). Une graine révélée donne donc toutes les graines **antérieures**, déjà publiques, et aucune graine **suivante** : il faudrait inverser SHA-256. La graine de la dernière manche terminée **est** l'empreinte (`seedHash`) de la manche en cours, que `round.betting` a déjà publiée : la liste ne dit rien de plus.
  - **`chainIndex` d'une manche terminée : est-ce une information sur la graine suivante ? Non.** Le rang dit **laquelle** des graines de la chaîne a servi, pas ce qu'elle vaut. Il n'entre pas dans le tirage (le point d'arrêt se calcule avec la graine, le sel public et les deux paramètres de la manche, `FAIRNESS.md` §4). Il révèle une seule chose sur la manche en cours : **son rang**, celui de la dernière manche terminée plus un, s'il ne manque aucune manche. C'est un compteur, que chacun obtient déjà en comptant les `round.betting`, et que `voided.rounds` publiait depuis la version 4. Connaître le rang d'une graine secrète n'aide pas à la trouver : l'attaquant sait déjà qu'il cherche l'antécédent de l'empreinte publiée. Le rang ne dit pas non plus combien de graines il reste (la longueur de la chaîne est publique, `FAIRNESS.md` §8).
  - **`openedAtMs` d'une manche terminée.** C'est le nombre que son `round.betting` a publié. Avec `crashPoint`, il date des faits passés (durée des manches terminées). L'instant d'ouverture de la manche en cours est lui-même public ; aucun instant de son arrêt n'existe dans un message.
  - **Aucun champ d'une entrée ne nomme ni ne décrit une autre manche** : objets stricts, pas de « suivante » ni de « précédente ». **Aucun message qui peut partir avant la fin d'une manche ne porte de `chainIndex`** : la manche en cours n'est située dans la chaîne par aucun message.
  - **Ce que le schéma ne peut pas voir.** Il refuse la manche en cours par son identifiant (`openRoundId`). Il ne peut pas refuser une manche « à venir » d'après son rang, puisque le rang de la manche en cours n'est pas publié. Le client, lui, le peut sans faire confiance au serveur : **aucune entrée ne doit porter le `seedHash` de la manche en cours** (ce serait elle, sous un autre nom), **ni un `seedHash` dont le SHA-256 est celui de la manche en cours** (ce serait la suivante). Les sources ne peuvent de toute façon pas fournir une telle entrée : le service de mises n'apprend une graine que par l'événement de fin de manche du moteur (D-047).

Des tests parcourent les schémas pour le prouver (`packages/protocol/src/client/secrecy.test.ts` ; pour `chainIndex` et `openedAtMs`, `version-6.test.ts`, qui rejoue le raisonnement ci-dessus sur une petite chaîne réelle). Ce qu'un schéma ne peut pas voir — un serveur qui mentirait à la fois sur `openRoundId` et sur l'état de la manche, ou qui placerait une graine dans un champ d'une autre forme — relève de l'observation d'un serveur réel (`secrecy-monitor.ts` de `@shivala/tests`, J2-S1 et J3-S2).

### 2.5 Erreurs

Un refus porte un **code stable en anglais** (`ErrorCode` de `@shivala/protocol`), jamais un message interne ni une trace. Le texte montré au joueur est choisi par le client à partir du code.

### 2.6 Emplacements

Un joueur a deux emplacements de mise par manche (`slot` : `1` ou `2`). **Seule une mise en attente ou active occupe son emplacement** pendant les mises. Une mise refusée (`bet.rejected`) ou annulée (`bet.cancelled`) le libère : le joueur peut remiser aussitôt sur le même emplacement, dans la même manche, tant que les mises sont ouvertes (décision produit D-054 ; Q-17, EC-24).

- **Une nouvelle mise est une mise neuve** : le client génère un **nouveau `requestId`** et reçoit un nouveau `betId`. Rejouer l'ancien `requestId` redonne l'ancienne réponse (le refus) et ne crée rien.
- **`SLOT_TAKEN`** signifie : une mise en attente ou en jeu du joueur occupe cet emplacement. Il ne refuse jamais une mise au motif qu'une mise précédente du même emplacement a été refusée ou annulée.
- **Instant de libération.** L'emplacement est libre quand le joueur a reçu `bet.rejected` ou `bet.cancelled`, pas avant. Tant qu'une annulation attend la confirmation du moteur, la mise occupe encore l'emplacement : une nouvelle mise envoyée avant `bet.cancelled` reçoit `SLOT_TAKEN`.
- **Solde.** Le service n'attend pas que le portefeuille ait rendu la première mise pour accepter la suivante. Si ce remboursement n'est pas encore revenu, la nouvelle mise peut être refusée `INSUFFICIENT_FUNDS` : c'est une réponse normale, le joueur réessaie (avec un nouveau `requestId`).
- **Dans `state.sync`**, une mise `CANCELLED` (refusée ou annulée) n'est jamais listée : `bets` et `previousRoundBets` ne portent que les mises qui occupent un emplacement, une au plus par manche et par emplacement (§5.12).
- La règle « deux mises au plus par manche et par joueur » (SPEC §5) reste vraie à tout instant.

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
| `bet.cancel` | Ajout de `requestId` (EC-28). **Retiré par la version 3** (§3.2) |
| `bet.cancelled`, `bet.cancel_rejected` | Ajout de `requestId`. **Retiré par la version 3** (§3.2) |
| `history.rounds` | Ajout de `openRoundId` ; liste refusée si elle contient cette manche ou deux fois la même (EC-25) |

Aucun champ n'est retiré ni renommé par la version 2.

### 3.2 Version 3 (J1-CY2)

| Message | Changement par rapport à la version 2 |
| --- | --- |
| `bet.cancel` | **Retrait de `requestId`** : la mise est la clé, exception voulue à SPEC §1 (D-062, EC-28). Le message retrouve la forme de SPEC §5 |
| `bet.cancelled`, `bet.cancel_rejected` | **Retrait de `requestId`** : la réponse désigne la demande par `betId` (`ARCHITECTURE.md` §8.8) |
| `state.sync` | Mêmes champs. `bets` et `previousRoundBets` ne listent que les mises qui occupent un emplacement : jamais une mise `CANCELLED`, une mise au plus par manche et par emplacement, comme leur source `playerState` (D-054, D-062) |

Aucun champ n'est ajouté. `protocolVersion` vaut `3`. Le reste de J1-CY2 ne change que des textes et des commentaires.

### 3.3 Version 4 (J2-Y1) — validée (D-071)

| Message | Changement par rapport à la version 3 |
| --- | --- |
| `balance.updated` | **Nouveau**, serveur → joueur : solde rendu par le portefeuille après un crédit ou un remboursement abouti, avec la mise concernée (réserve 1 de D-044, EC-27, EC-42) |
| `state.request` | **Nouveau**, client → serveur : demander `state.sync` sans se reconnecter (EC-27) |
| `state.sync` | Ajout de `openedAtMs` dans les quatre formes de `round`. Envoyé aussi en réponse à `state.request`. **États impossibles refusés** (EC-38) : mise de `bets` d'une autre manche que `round` ; statut que l'état de `round` n'admet pas (`LOST` ou `REFUNDED` dans une manche `RUNNING`…) ; `previousRoundBets` sur plusieurs manches ou sur `round` ; même mise deux fois ; mises sans manche. `publicConfig` cohérent (EC-48) |
| `round.betting` | Ajout de `openedAtMs` (EC-46). `publicConfig` refusé si `minBet` > `maxBet` ou `maxBet` > `maxPayoutPerBet` (EC-48) |
| `round.voided` | Ajout de `reason` (D-056) |
| `parameters.announced` | **Nouveau**, serveur → tous : un changement d'un paramètre soumis au préavis vient d'être annoncé (D-055) |
| `parameters.request`, `parameters.schedule` | **Nouveaux** : valeurs en vigueur, tous les changements en attente, derniers changements appliqués (D-055, EC-46) |
| `voided.request`, `voided.rounds` | **Nouveaux** : journal public des manches invalidées, par pages (D-056, EC-47) |
| Codes de fermeture | 4002, 4003, 4004, 4005 à côté de 4001 (réserve 2 de D-044) : §6.16 |

Aucun champ n'est retiré ni renommé. `protocolVersion` vaut `4`.

### 3.4 Version 5 (J2-Y1b) — validée (D-077)

Alignement sur les décisions D-063 et D-068, prises pendant que la version 4 était intégrée.

| Message | Changement par rapport à la version 4 |
| --- | --- |
| `parameters.schedule` | **Ajout de `currentLimits`** (obligatoire) : valeurs en vigueur de `maxPayoutPerBet`, `maxBet` et `maxRoundExposure`, les trois limites soumises au préavis depuis D-063. Deux contrôles de plus : la valeur en vigueur de chacune des **cinq** clés est celle de son dernier changement appliqué ; `maxBet` ≤ `maxPayoutPerBet` |
| `parameters.announced` | **Même forme.** `change.key` prend l'une des cinq clés (le schéma partagé, réutilisé tel quel, en liait deux) |
| `state.sync` | **Même forme, mêmes contrôles.** Le sens de `previousRoundBets` est corrigé d'après D-068 : la liste n'est pas vide du seul fait que `round` est `CRASHED` ou `SETTLED` (§5.12) |

Aucun message n'est ajouté ; aucun champ n'est retiré ni renommé. `protocolVersion` vaut `5`.

### 3.5 Version 6 (J2-Y2)

Corrections demandées par D-071 et D-077 à la validation des versions 4 et 5. Un seul message change de forme.

| Message | Changement par rapport à la version 5 |
| --- | --- |
| `history.rounds` | **Ajout de `chainIndex` et de `openedAtMs`** (obligatoires) dans chaque manche : ce sont les champs de la source (`archivedRoundViewSchema`), repris tels quels. **Ordre imposé** : `chainIndex` strictement décroissant. Le préavis devient vérifiable sur une manche archivée (§6.13) |
| `parameters.schedule` | **Même forme.** `pending` porte au plus 20 changements (`NOTICE_BOUND_PENDING_CHANGES_MAX`) et au plus 4 par clé (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`) : c'est le plafond que la base impose (D-071, point 4). L'ancienne borne de 49 (`SCHEDULE_MAX_PENDING_CHANGES`) est retirée du code |
| `parameters.announced` | **Même forme.** Émis **après la validation** de l'insertion, pas dès l'insertion (D-072) |
| `state.sync` | **Même forme, mêmes contrôles.** La manche de `previousRoundBets` est désignée par l'ordre de la réponse de `playerState` (D-077, point 2 ; §5.12) ; fonction `splitPlayerStateBets` |

Aucun message n'est ajouté ; aucun champ n'est retiré ni renommé. `protocolVersion` vaut `6`.

### 3.6 Version 7 (J3-Y1) — à valider

Transmission du jeton de session, laissée ouverte jusqu'à la levée de Q-13 par simulation (D-096). Un seul message est ajouté ; aucun autre ne change.

| Message | Changement par rapport à la version 6 |
| --- | --- |
| `session.open` | **Nouveau**, client → serveur : premier message de toute connexion. Il porte `protocolVersion` (version du client) et `token` (jeton de session, opaque). Attendu 5 secondes (§1, §6.17) |
| `state.sync` | **Même forme.** Il n'est plus envoyé dès l'ouverture de la WebSocket, mais en réponse à un `session.open` accepté |
| Codes de fermeture | **Mêmes codes.** 4002 et 4005 ont maintenant un déclencheur précis à l'ouverture (§6.16, §6.17) |

**Ce qu'un client écrit pour la version 6 doit changer :** (1) envoyer `session.open` dès l'événement d'ouverture de la WebSocket, avant toute autre trame ; (2) annoncer `protocolVersion: 7` ; (3) n'attendre `state.sync` qu'après ce message ; (4) ne mettre le jeton ni dans l'adresse ni dans un sous-protocole. Aucun message serveur → client ne change de forme. `protocolVersion` vaut `7`.

### 3.7 Version 8 (J6-Y1) — à relire par Awa avec la version 7

Plateforme multi-opérateurs (D-101, D-107, D-111, D-114, Q-36). Détail, message par message, et exemples : §9.

| Message | Changement par rapport à la version 7 |
| --- | --- |
| `session.open` | **Remplace `token` par `operatorId` et `credential`** : le ticket de lancement (`TICKET`, 43 caractères, à usage unique, 60 secondes) ou le jeton de l'opérateur (`TOKEN`, remis à la page par `postMessage`) |
| `bet.place` | **Même forme.** `amount` en **unités mineures** de la devise de la session (centimes pour EUR et USD) |
| `state.sync` | **Ajout de `currency`, `currencyExponent`, `operatorConfig`** (devise, `minBet`, `maxBet`, `maxPayoutPerBet` de l'opérateur du joueur) **et `gameState`** (salle, opérateur, joueur). `publicConfig` de `round` réduit à la salle (`growthRatePerMs`) |
| `round.betting` | `publicConfig` **réduit à la salle** (`growthRatePerMs`) : les limites sont celles de chaque opérateur, données par `state.sync` |
| `feed.bet`, `feed.cashout` | **Ajout de `currency`** : le fil d'une salle est commun à ses opérateurs, pseudos masqués, sans nom d'opérateur |
| `bet.rejected`, `error` | Codes **`GAME_SUSPENDED`** et **`PLAYER_EXCLUDED`** en plus (D-107) |
| `game.state` | **Nouveau**, serveur → joueurs concernés : pause de la salle, suspension de l'opérateur, exclusion du joueur, et leur fin |
| Tous les autres | **Même forme.** Chaque montant (`amount`, `payout`, `balance`, limites de `parameters.schedule`) est en unités mineures de la devise de la session |

`protocolVersion` vaut `8`. Codes de fermeture inchangés.

## 4. Vue d'ensemble

| Sens | Message | Origine | Destinataire | Quand |
| --- | --- | --- | --- | --- |
| Serveur → client | `round.betting` | SPEC §5 + D-039, D-046 | Tous | Ouverture des mises |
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
| Serveur → client | `state.sync` | SPEC §5 | Le joueur | Connexion, reconnexion, réponse à `state.request` |
| Serveur → client | `bet.cancelled` | Ajout | Le joueur | Réponse à `bet.cancel` |
| Serveur → client | `bet.cancel_rejected` | Ajout | Le joueur | Réponse à `bet.cancel` |
| Serveur → client | `bet.cashout_rejected` | Ajout | Le joueur | Réponse à `bet.cashout` |
| Serveur → client | `round.voided` | Ajout | Tous | Manche invalidée |
| Serveur → client | `sync.heartbeat` | Ajout | Tous | Toutes les secondes |
| Serveur → client | `error` | Ajout | Le joueur | Demande impossible à traiter |
| Serveur → client | `session.replaced` | Ajout | Le joueur | Session évincée |
| Serveur → client | `history.rounds` | Ajout | Le joueur | Après `state.sync` |
| Serveur → client | `balance.updated` | Ajout (J2-Y1, D-071) | Le joueur | Crédit ou remboursement abouti au portefeuille |
| Client → serveur | `state.request` | Ajout (J2-Y1, D-071) | — | À tout moment |
| Serveur → client | `parameters.announced` | Ajout (J2-Y1, D-071) | Tous | Annonce d'un changement de l'une des cinq clés soumises au préavis |
| Client → serveur | `parameters.request` | Ajout (J2-Y1, D-071) | — | À tout moment |
| Serveur → client | `parameters.schedule` | Ajout (J2-Y1, D-071) | Le joueur | Réponse à `parameters.request` |
| Client → serveur | `voided.request` | Ajout (J2-Y1, D-071) | — | À tout moment |
| Serveur → client | `voided.rounds` | Ajout (J2-Y1, D-071) | Le joueur | Réponse à `voided.request` |
| Client → serveur | `session.open` | Ajout (J3-Y1, D-096, version 7) | — | Premier message de la connexion, une fois |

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
| `openedAtMs` | heure | **Heure murale du moteur à l'instant où la manche entre en `BETTING`**, calculée une fois ; sa configuration est figée à ce même instant (définition : §2.2 ; D-071, EC-46). Le même nombre revient dans `state.sync` et dans `history.rounds` |
| `closesAt` | heure | Fin indicative des mises ; l'horloge du moteur décide |

`publicConfig` (`publicGameConfigSchema`, objet strict : aucune autre clé n'est acceptée ; refusé s'il se contredit : `minBet` ≤ `maxBet` ≤ `maxPayoutPerBet`, EC-48) :

| Champ | Type | Sens |
| --- | --- | --- |
| `growthRatePerMs` | nombre > 0 | Coefficient `k` de la courbe `m(t) = exp(k × t)`, `t` en millisecondes (SPEC §3). Pour l'animation seulement |
| `minBet` | montant | Mise minimale |
| `maxBet` | montant | Mise maximale |
| `maxPayoutPerBet` | montant | Gain maximal par mise : une mise dont le gain l'atteint est encaissée d'office (`bet.cashed`, `kind` `MAX_PAYOUT`) |

> **Ajout à SPEC §5, décidé par le produit (D-039, 2026-11-28).** SPEC §5 ne donne à `round.betting` que `roundId`, `seedHash` et `closesAt`. `houseEdgeBps` et `maxMultiplierCents` y sont ajoutés par décision du décideur produit, à la suite de l'écart EC-11 de `TEST-REPORT.md` : la marge et le multiplicateur maximal applicables à une manche sont **publiés avant l'ouverture des mises**, pour que le joueur puisse les inclure dans sa vérification. Avec la graine révélée et le sel public, ce sont les paramètres de `computeCrashPoint` de `@shivala/fairness`, dans ses unités.

> **Ajout à SPEC §5, décision technique (D-046, 2026-11-28 ; écart EC-35).** `publicConfig` porte les quatre paramètres configurables dont le client a besoin pour animer la courbe et borner la saisie. Ils voyagent **avec la manche** : une configuration est figée pour la durée d'une manche et peut changer à la suivante. Le client ne code en dur aucune de ces valeurs et prend celles de la manche à laquelle il mise. C'est une aide à l'affichage et à la saisie : le service de mises contrôle chaque mise contre la configuration complète de la manche, quoi qu'affiche le client. Ne sont pas publiés avec la manche : le plafond d'exposition par manche (`maxRoundExposure`, publié par `parameters.schedule` seulement, D-063, §6.13), les délais techniques, la limite de demandes.

> **Préavis de 24 heures (décision produit D-055).** Un paramètre soumis au préavis ne change jamais sans annonce : tout changement est publié (`parameters.announced`, §6.11), et ne s'applique **au plus tôt que 24 heures après son annonce**. Le préavis est imposé par la machine ; personne ne peut le raccourcir. La liste des paramètres soumis au préavis est celle du code (`NOTICE_BOUND_GAME_CONFIG_KEYS`, `src/shared/`), **cinq clés** : `houseEdgeBps` et `maxMultiplierCents` (D-055), `maxPayoutPerBet`, `maxBet` et `maxRoundExposure` (D-063), à la hausse comme à la baisse. Quatre d'entre elles voyagent avec la manche (`houseEdgeBps`, `maxMultiplierCents`, et dans `publicConfig` `maxBet` et `maxPayoutPerBet`) ; **`maxRoundExposure` n'est publié avec aucune manche**, seulement par `parameters.schedule`. Les valeurs qu'une manche porte sont donc soit celles de la veille, soit des valeurs annoncées depuis au moins 24 heures. **`openedAtMs` permet de le contrôler de l'extérieur** : une manche ouverte avant l'`effectiveAtMs` d'un changement annoncé ne doit pas porter la valeur annoncée (procédure : §6.13).

```json
{
  "type": "round.betting",
  "roundId": "r-000042",
  "seedHash": "abababababababababababababababababababababababababababababababab",
  "houseEdgeBps": 300,
  "maxMultiplierCents": 100000,
  "publicConfig": {
    "growthRatePerMs": 6e-05,
    "minBet": 100,
    "maxBet": 100000,
    "maxPayoutPerBet": 5000000
  },
  "openedAtMs": 1795000000000,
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

Le client demande alors son résultat personnel **sans se reconnecter** : il envoie `state.request` (§6.10) et reçoit `state.sync`. La mise y figure avec son statut, et son gain si elle est encaissée, dans `bets` tant que la manche est la manche courante, puis dans `previousRoundBets` pendant la manche suivante (§5.12). Si la mise y est encore `ACTIVE` ou `PENDING` alors que la manche est finie, le service de mises n'a pas encore enregistré son sort : le client garde « à confirmer » et redemande au battement suivant. Un `balance.updated` reçu entre-temps pour cette mise la confirme aussi (§6.9). Dans tous les autres cas, une mise encore active à `round.crashed` est perdue.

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

> **Pas de `requestId` : exception voulue à SPEC §1 (D-062, EC-28).** SPEC §1 demande que toute opération d'argent porte une clé d'idempotence ; pour l'annulation, cette clé est la mise elle-même. Rejouer la demande, c'est renvoyer le même message. La règle de réponse à un rejeu est au §2.3.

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

La mise est refusée et **tout prélèvement fait pour elle est annulé**. **L'emplacement n'est pas occupé par la mise refusée** : le joueur peut remiser aussitôt sur le même emplacement, dans la même manche, avec un nouveau `requestId` (§2.6, D-054).

**`WALLET_UNAVAILABLE` (D-057, règle W-3 ; EC-21).** Ce refus part dès la fermeture des mises quand le portefeuille n'a pas répondu, **sans attendre la fin de l'annulation du débit**. Le message ne promet donc pas « rien n'est débité » : au moment où le joueur le lit, un prélèvement peut encore figurer sur son compte, et son annulation est en cours ; elle est rejouée jusqu'à une réponse définitive du portefeuille. Le texte affiché par le client dit exactement cela : **la mise est refusée, tout prélèvement est annulé**. Il n'écrit ni « aucun débit », ni « rien n'a été prélevé ». `balance` est le dernier solde connu (ou `null`) : il peut ne pas encore tenir compte de l'annulation.

| Champ | Type | Sens |
| --- | --- | --- |
| `requestId` | identifiant | Celui du `bet.place` |
| `roundId`, `slot` | — | Repris de la demande |
| `code` | `BetRejectionCode` | Motif : `BETTING_CLOSED`, `ROUND_NOT_FOUND`, `SLOT_TAKEN`, `AMOUNT_BELOW_MIN`, `AMOUNT_ABOVE_MAX`, `AUTO_CASHOUT_OUT_OF_RANGE`, `ROUND_EXPOSURE_EXCEEDED`, `INSUFFICIENT_FUNDS`, `PLAYER_BLOCKED`, `WALLET_UNAVAILABLE`, `REQUEST_ID_CONFLICT`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR` |
| `betId` | identifiant ou `null` | Mise refusée, si elle a été enregistrée |
| `balance` | solde ou `null` | Dernier solde connu |

`SLOT_TAKEN` : une mise en attente ou en jeu du joueur occupe l'emplacement ; une mise refusée ou annulée ne l'occupe pas (§2.6). `REQUEST_ID_CONFLICT` : §2.3.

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
| `balance` | solde ou `null` | **Dernier solde rendu par le portefeuille** que le service de mises connaît pour ce joueur, ou `null` (D-062, EC-42). Il n'attend pas le crédit du gain (R-11) et peut donc ne pas l'inclure |

Le jeu ne tient et ne calcule aucun solde (SPEC §6) : `balance` n'est **jamais un solde augmenté du gain** par le jeu, et **le client n'y ajoute pas `payout` lui-même**. Dans l'exemple, le solde est celui lu après le débit de la mise (24 000) ; le gain de 1 370 y apparaîtra quand le portefeuille l'aura crédité. Le solde après crédit arrive par `balance.updated` (§6.9), dès que le portefeuille a répondu au crédit.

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

État complet : il suffit à reconstruire l'écran (SPEC §9, §10). Il est envoyé à la connexion, à chaque reconnexion, et **en réponse à `state.request`** (version 4, §6.10). Après une connexion il est suivi de `history.rounds` ; après `state.request`, non.

| Champ | Type | Sens |
| --- | --- | --- |
| `protocolVersion` | entier ≥ 1 | Version du protocole parlée par le serveur (§3) |
| `serverTime` | heure | Heure du serveur à la construction du message |
| `round` | objet ou `null` | Manche en cours (ci-dessous) ; `null` s'il n'y en a pas (démarrage ou bascule du moteur) |
| `bets` | liste | Mises du joueur **qui occupent un emplacement dans `round`**, et dans aucune autre manche : une au plus par emplacement, jamais une mise `CANCELLED`. Vide s'il n'y en a pas ; toujours vide quand `round` vaut `null` |
| `previousRoundBets` | liste | Mises du joueur qui occupent un emplacement dans **une** autre manche : la première manche, autre que `round`, de la réponse de `playerState`, qui rend les deux manches les plus récentes, la plus récente d'abord (D-068, D-077). Même forme que `bets`. Vide si la réponse ne porte aucune autre manche ; **l'état de `round` ne la vide pas** |
| `balance` | solde ou `null` | Dernier solde qu'une réponse du portefeuille a donné au service de mises pour ce joueur, ou `null` s'il n'en détient pas (D-073). Un `null` ne remplace pas le solde affiché |

**Sources (D-053).** `round` est l'état public de la manche tenu par le moteur (`PublicRoundSnapshot`) : la passerelle le recopie en renommant les champs (§7.1), sans `configVersion` ni les heures internes autres que `openedAtMs`. `bets`, `previousRoundBets` et `balance` viennent de la route `playerState` du service de mises, qui rend les mises du joueur dans **les deux manches les plus récentes que le service de mises a enregistrées, quel que soit leur état** (D-062 précisée par D-068 ; `PLAYER_STATE_ROUNDS`), sans les mises `CANCELLED` (D-054).

**Solde (D-073).** La route `playerState` **n'appelle jamais le portefeuille** : `balance` est le dernier solde qu'une réponse du portefeuille a donné au service de mises pour ce joueur, ou `null`. Un `state.request` ne coûte donc aucun appel au portefeuille, même envoyé à chaque manche. À la connexion seulement, la passerelle peut lire le solde une fois auprès du portefeuille (choix de J3-Y1) ; jamais pour répondre à `state.request`.

**Répartition entre les deux listes (D-077, point 2).** La réponse de `playerState` est ordonnée : **les mises de la manche la plus récente d'abord** (rang le plus haut dans la chaîne), puis celles de la manche d'avant ; dans une manche, par emplacement croissant. Une mise porte `roundId` et pas de rang : **c'est l'ordre de la liste qui dit quelle manche est la plus récente**. La passerelle applique une règle, sans rien calculer (fonction `splitPlayerStateBets`) :

1. `bets` = les mises dont le `roundId` est celui de `round` ; aucune si `round` vaut `null` ;
2. `previousRoundBets` = les mises de **la première manche de la liste qui n'est pas `round`**.

Quand `round` vaut `null`, ou désigne une manche que le service de mises n'a pas encore enregistrée, `previousRoundBets` porte donc la manche la plus récente où le joueur a une mise ; les mises de l'autre manche rendue ne sont alors pas transmises.

**`previousRoundBets` (EC-27, D-062, D-068).** Un joueur qui se reconnecte, ou qui envoie `state.request`, après la fin d'une manche y trouve le sort de ses mises : un encaissement confirmé y est `CASHED`, avec son multiplicateur et son gain, même si `bet.cashed` s'est perdu. La liste ne couvre qu'**une** manche : le sort d'une mise plus ancienne n'est pas dans le protocole (historique des mises du joueur : hors de cette version).

| `round` | Réponse de `playerState` (dans l'ordre) | `bets` | `previousRoundBets` |
| --- | --- | --- | --- |
| Manche N en `BETTING` ou `RUNNING`, enregistrée par le service de mises | N, puis N−1 | Mises de N | Mises de N−1 |
| Manche N en `CRASHED` ou `SETTLED` (invalidée ou non) | N, puis N−1 | Mises de N | **Mises de N−1, encore rendues** |
| Manche N, où le joueur n'a pas misé | N−1 | Vide | Mises de N−1 |
| Manche N+1 que le service de mises n'a pas encore enregistrée | N, puis N−1 | Vide | Mises de N ; celles de N−1 ne sont pas transmises |
| Manche N, alors que le service de mises a déjà enregistré N+1 (état public lu en retard) | N+1, puis N | Mises de N | Mises de N+1 |
| `null` | N, puis N−1 | Vide | Mises de N, la plus récente où le joueur a une mise |

**Conséquence assumée (D-077).** La route rend les deux manches les plus récentes **enregistrées** : si le joueur n'a misé que dans la plus ancienne des deux, c'est elle qui arrive dans `previousRoundBets`, même si elle n'est pas la manche qui précède immédiatement `round`. C'est plus d'information, jamais une information fausse : chaque mise porte son `roundId`. Le schéma de la source refuse une réponse où deux manches s'entrelacent ; l'ordre lui-même se vérifie contre la base (J2-S1, puis J3-S1 à travers la passerelle).

**La liste n'est donc pas vide quand `round` est `CRASHED` ou `SETTLED`** (D-068 ; les versions précédentes de ce document disaient le contraire). Sans cela, un joueur dont le `bet.cashed` de la manche N−1 s'est perdu et qui se reconnecte pendant les secondes où la manche N est arrêtée ne verrait plus jamais le sort de sa mise. Le client n'en déduit rien sur l'état de `round`, et ne suppose pas que la manche de `previousRoundBets` est celle qui précède immédiatement `round` : il lit le `roundId` de chaque mise.

**États impossibles refusés par le schéma (version 4 ; EC-38, D-062).** Un `state.sync` qui contient l'un de ces cas n'est pas un message valide : la passerelle ne peut pas l'émettre, le client ne l'accepte pas.

1. Une mise de `bets` dont le `roundId` n'est pas celui de `round` ; une mise dans `bets` quand `round` vaut `null`.
2. Une mise de `bets` dont le statut n'est pas admis par l'état de `round` (tableau ci-dessous, fonction `betStatusesAllowedIn`).
3. Dans `previousRoundBets` : des mises de deux manches différentes, ou une mise de `round`.
4. La même mise (`betId`) deux fois, dans une liste ou dans les deux.
5. Comme avant : une mise `CANCELLED` ; deux mises de la même manche sur le même emplacement ; `multiplier` et `payout` renseignés autrement que si et seulement si `status` vaut `CASHED`.

| État de `round` | Statuts admis dans `bets` | Refusés, et pourquoi |
| --- | --- | --- |
| `BETTING` | `PENDING`, `ACTIVE` | `CASHED`, `LOST`, `REFUNDED` : aucun résultat avant le départ |
| `RUNNING` | `PENDING`, `ACTIVE`, `CASHED` | `LOST`, `REFUNDED` : ils diraient que la manche est finie avant que le message le dise (§2.4) |
| `CRASHED` | `PENDING`, `ACTIVE`, `CASHED`, `LOST` | `REFUNDED` : la manche s'est arrêtée, elle n'est pas invalidée |
| `SETTLED`, `voided` faux | `PENDING`, `ACTIVE`, `CASHED`, `LOST` | `REFUNDED` |
| `SETTLED`, `voided` vrai | `PENDING`, `ACTIVE`, `CASHED`, `REFUNDED` | `LOST` : une manche invalidée ne fait perdre aucune mise. `CASHED` aussi si `startedAt` vaut `null` (invalidée avant le départ) |

**Un statut peut être en retard sur la manche, jamais en avance.** Les deux lectures ne sont pas simultanées. Règle pour la passerelle (J3-Y1, J3-Y2) : elle lit `playerState` **d'abord**, l'état de la manche **ensuite** ; un statut peut alors dater de quelques millisecondes (`ACTIVE` dans une manche déjà `CRASHED` : admis, le client affiche « à confirmer » et redemande, §5.3), mais ne peut pas devancer l'état publié. Si le message obtenu n'est pas valide (mises de trois manches, statut en avance), elle **relit les deux sources** au lieu d'émettre ; après des échecs répétés elle répond `error` / `SERVICE_UNAVAILABLE`. `previousRoundBets` n'a pas de tableau de statuts : sa manche n'est pas `round`, le message n'en publie pas l'état, et un statut en retard y est admis (les cinq statuts qui occupent un emplacement).

`round` a une forme par état. Les formes `BETTING` et `RUNNING` n'ont aucun champ pour le point d'arrêt ou la graine.

| `state` | Champs |
| --- | --- |
| `BETTING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `openedAtMs`, `closesAt` |
| `RUNNING` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `openedAtMs`, `startedAt` |
| `CRASHED` | les mêmes que `RUNNING`, plus `crashPoint`, `seed` |
| `SETTLED` | `roundId`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `publicConfig`, `openedAtMs`, `startedAt` (ou `null` si la manche a été invalidée pendant `BETTING`), `voided`, `crashPoint`, `seed` |

`publicConfig` et `openedAtMs` ont la forme décrite au §5.1 : ce sont la configuration publique et l'instant d'ouverture **de cette manche** (D-046). Un joueur qui se connecte en pleine course a donc le coefficient de la courbe en cours.

Chaque élément de `bets` et de `previousRoundBets` :

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId`, `slot`, `amount` | — | Mise |
| `autoCashout` | centièmes ≥ 101, ou `null` | Cible automatique |
| `status` | `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `REFUNDED` | Statut (SPEC §7). `CANCELLED` existe (mise refusée ou annulée) mais n'apparaît jamais dans ces listes (D-054) |
| `multiplier` | centièmes ou `null` | Multiplicateur d'encaissement si `CASHED`, sinon `null` |
| `payout` | montant ou `null` | Gain si `CASHED`, sinon `null` |

Pendant `RUNNING`, le client reprend l'animation à `exp(growthRatePerMs × (heure serveur estimée − startedAt))`.

```json
{
  "type": "state.sync",
  "protocolVersion": 7,
  "serverTime": 1795000009500,
  "round": {
    "state": "RUNNING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 6e-05,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "openedAtMs": 1795000000000,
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
  "protocolVersion": 7,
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
      "growthRatePerMs": 6e-05,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "openedAtMs": 1795000000000,
    "closesAt": 1795000006000
  }
}
```

Après l'arrêt :

```json
{
  "type": "state.sync",
  "protocolVersion": 7,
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
      "growthRatePerMs": 6e-05,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "openedAtMs": 1795000000000,
    "startedAt": 1795000006000,
    "crashPoint": 250,
    "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
  }
}
```

Reconnexion (ou `state.request`) pendant la manche suivante, après un encaissement confirmé dans la manche qui vient de finir :

```json
{
  "type": "state.sync",
  "protocolVersion": 7,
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
      "growthRatePerMs": 6e-05,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "openedAtMs": 1795000025000,
    "closesAt": 1795000031000
  }
}
```

Manche invalidée pendant la course : l'encaissement confirmé reste acquis, la mise encore active est remboursée :

```json
{
  "type": "state.sync",
  "protocolVersion": 7,
  "serverTime": 1795000020000,
  "bets": [
    {
      "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
      "roundId": "r-000042",
      "slot": 1,
      "amount": 1000,
      "autoCashout": 250,
      "status": "REFUNDED",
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
  "balance": 24370,
  "round": {
    "state": "SETTLED",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 6e-05,
      "minBet": 100,
      "maxBet": 100000,
      "maxPayoutPerBet": 5000000
    },
    "openedAtMs": 1795000000000,
    "startedAt": 1795000006000,
    "voided": true,
    "crashPoint": 250,
    "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
  }
}
```

## 6. Ajouts hors SPEC §5

> **Ajouts hors SPEC §5, validés (D-044, 2026-11-28).** Les huit messages des §6.1 à §6.8 sont absents du tableau de SPEC §5 mais nécessaires : sans eux, une demande resterait sans réponse ou une règle de SPEC §8 n'aurait pas de message. Ils font partie du protocole au même titre que les autres ; SPEC §5 n'est pas amendée et reste la liste minimale. Dans le code, ils sont marqués `inSpec: false` (`SERVER_MESSAGE_CATALOG`) : la mention dit d'où vient un message, pas qu'il est provisoire.

> **Ajouts de J2-Y1, validés (D-071, D-077).** Les sept messages des §6.9 à §6.15 et les codes de fermeture du §6.16 font partie du protocole depuis la version 4, validée par D-071 ; `currentLimits` (version 5) par D-077.

### 6.1 `bet.cancelled` — serveur → joueur

Réponse à `bet.cancel` : la mise est annulée et son débit annulé, après confirmation du moteur (D-035). **Son emplacement est libre** : le joueur peut remiser aussitôt dessus, dans la même manche (§2.6). Rejouer `bet.cancel` pour cette mise redonne ce message, avec la même mise, sans seconde annulation (§2.3, D-062). Pas de `requestId` : `betId` désigne la demande.

| Champ | Type | Sens |
| --- | --- | --- |
| `betId`, `roundId` | identifiants | Mise annulée et sa manche |
| `balance` | solde ou `null` | Dernier solde lu au portefeuille |

```json
{
  "type": "bet.cancelled",
  "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
  "roundId": "r-000042",
  "balance": 25000
}
```

### 6.2 `bet.cancel_rejected` — serveur → joueur

Réponse à `bet.cancel` : annulation refusée, la mise est inchangée. **Un refus n'est pas mémorisé** : il reflète l'état de la mise à chaque appel (§2.3, D-062). `BET_NOT_ACTIVE` est aussi la réponse pour une mise `CANCELLED` autrement que par l'annulation du joueur (mise refusée). Pas de `requestId` : `betId` désigne la demande.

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

Manche invalidée (SPEC §8, « Pannes » ; D-037) : les encaissements déjà confirmés restent acquis, les mises en attente ou actives sont remboursées. La graine est révélée quand même. Il n'y a pas de `round.crashed` pour cette manche, ni de message par mise remboursée à cet instant : le client déduit que ses mises encore en attente ou actives sont remboursées et les affiche « remboursement en cours ».

**Ce que le joueur resté connecté reçoit ensuite (version 4 ; réserve 1 de D-044).** Pour chaque mise remboursée, un `balance.updated` (§6.9) arrive quand le portefeuille a répondu à l'annulation du débit : il porte la mise au statut `REFUNDED` et le solde rendu par le portefeuille. Le joueur peut aussi demander l'état complet (`state.request`, §6.10) : ses mises y sont `REFUNDED` dès que le service de mises a enregistré l'invalidation, que le remboursement soit arrivé ou non.

**Motif (version 4, D-056).** `reason` est le motif déclaré par le moteur, le même que celui inscrit au journal public : `ENGINE_FAILOVER` (bascule ou arrêt du moteur) ou `ENGINE_ABORT` (le moteur renonce à la manche). Aucune commande ne permet d'invalider une manche : seul le moteur le fait, pour l'un de ces deux motifs.

**Journal public des manches invalidées (décision produit D-056).** Chaque manche invalidée est inscrite dans un journal **public, complet et permanent**, consultable par les joueurs par `voided.request` / `voided.rounds` (§6.14, §6.15). Une manche n'y entre qu'une fois son invalidation enregistrée, jamais avant.

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId` | identifiant | Manche invalidée |
| `reason` | `ENGINE_FAILOVER` ou `ENGINE_ABORT` | Motif de l'invalidation |
| `voidedInState` | `BETTING` ou `RUNNING` | État de la manche à l'invalidation |
| `crashPoint` | centièmes, ≥ 100 | Point d'arrêt que la manche aurait eu, pour qu'elle reste vérifiable |
| `seed` | graine | Graine révélée |

```json
{
  "type": "round.voided",
  "roundId": "r-000042",
  "reason": "ENGINE_FAILOVER",
  "voidedInState": "RUNNING",
  "crashPoint": 250,
  "seed": "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd"
}
```

### 6.5 `sync.heartbeat` — serveur → tous

Battement de synchronisation (SPEC §5 : « heure serveur », toutes les secondes — `syncIntervalMs`). SPEC §5 l'exige sans lui donner de nom ni de forme. Le client y recale son estimation de l'heure du serveur. `roundId` et `state` lui permettent de voir qu'il a manqué un message `round.*` (la diffusion peut en perdre) : dans ce cas il se reconnecte et reçoit `state.sync`. Le battement ne signale pas la perte d'un message adressé au joueur (`bet.cashed`, `bet.cashout_rejected`, `balance.updated`) : pour ceux-là, la règle est au §5.3 et le client demande `state.request` (§6.10).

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
| `requestId` | identifiant ou `null` | Celui de la demande en cause, s'il a pu être lu. Toujours `null` quand la demande est un `bet.cancel`, qui n'en porte pas (§2.3) |

Après `SERVICE_UNAVAILABLE`, l'issue de la demande est **inconnue** : le client la rejoue, avec le même `requestId` (`bet.place`, `bet.cashout`) ou le même `betId` (`bet.cancel`).

```json
{
  "type": "error",
  "code": "RATE_LIMITED",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70"
}
```

### 6.7 `session.replaced` — serveur → joueur

Éviction (R-6, D-024) : le même compte a ouvert une autre connexion, qui remplace celle-ci. C'est le dernier message de la connexion ; le serveur la ferme ensuite avec le code WebSocket 4001 (§6.16). Les mises du joueur ne sont pas touchées. **Le client évincé ne se reconnecte pas de lui-même** (sinon deux onglets s'évinceraient sans fin) : il affiche un écran « session ouverte ailleurs » et attend une action du joueur.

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

**Source (D-047, D-071).** La passerelle appelle la route `recentRounds` du service de mises, qui lit la table `rounds` : seules les manches dont l'arrêt ou l'invalidation est **enregistré** y figurent, avec leurs propres paramètres de tirage (D-039), leur rang dans la chaîne et leur instant d'ouverture. La passerelle renomme `crashPointCents` en `crashPoint`, **recopie tous les autres champs tels quels** (`historyRoundSchema` est construit sur `archivedRoundViewSchema`) et peut garder la réponse en mémoire le temps d'une manche.

**Ordre et trous (version 6, D-071 point 3).** Les manches sont listées par `chainIndex` **strictement décroissant** ; le schéma refuse tout autre ordre. Deux voisines dont les rangs diffèrent de 1 se suivent dans la chaîne, manches invalidées comprises : le `seedHash` de la plus récente est alors la `seed` de la plus ancienne, ce qui se contrôle par simple comparaison. Un écart supérieur à 1 n'est pas refusé : il se **lit** (une manche manque dans la liste). La liste reste une déclaration du serveur ; ce qui ne dépend pas de lui est le chaînage, graine par graine (`FAIRNESS.md` §5).

**Préavis sur une manche archivée (version 6, D-071).** `openedAtMs` est le nombre publié par le `round.betting` de la manche (§2.2). Avec lui, l'étape 4 du §6.13 se fait sur une manche de l'historique comme sur une manche observée en direct, pour `houseEdgeBps` et `maxMultiplierCents` : une manche dont l'`openedAtMs` est antérieur à l'`effectiveAtMs` d'un changement ne doit pas en porter la valeur (`mayRoundUseNoticeBoundChange`).

**Secret (§2.4).** `chainIndex` et `openedAtMs` décrivent une manche dont le résultat est public. Ils ne disent rien de la manche en cours ni d'une manche à venir : le raisonnement, champ par champ, est au §2.4.

**Jamais la manche en cours (EC-25).** Ce message porte des points d'arrêt et des graines alors qu'une manche peut être en `BETTING` ou `RUNNING`. Quatre règles, dont les deux premières sont dans le schéma :

1. `openRoundId` est obligatoire : c'est l'identifiant de la manche en `BETTING` ou `RUNNING` au moment où la liste est construite, ou `null` s'il n'y en a pas (pas de manche, ou manche déjà en `CRASHED` ou `SETTLED`). La passerelle y met la manche du `state.sync` qu'elle vient d'envoyer sur la même connexion (`openRoundIdOf(sync)`).
2. Un message dont `rounds` contient la manche `openRoundId`, ou deux fois la même manche, **est refusé par le schéma** : la passerelle ne peut pas l'émettre (elle valide avant d'émettre, D-053), le client ne l'accepte pas.
3. Le client vérifie que `openRoundId` égale `openRoundIdOf` du `state.sync` reçu juste avant. Un écart est une faute de protocole : il ignore la liste et se reconnecte.
4. Le client vérifie qu'aucune entrée ne porte le `seedHash` de la manche en cours, ni un `seedHash` dont le SHA-256 est celui de la manche en cours (§2.4). Même conduite en cas d'écart.

| Champ | Type | Sens |
| --- | --- | --- |
| `openRoundId` | identifiant ou `null` | Manche dont le résultat est encore secret ; elle n'est jamais dans `rounds` |
| `rounds` | liste, 50 au plus | Manches terminées, par `chainIndex` strictement décroissant (la plus récente d'abord) |

Chaque élément de `rounds` :

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId`, `seedHash` | — | Manche et empreinte annoncée |
| `chainIndex` | rang | Rang de la graine de la manche dans la chaîne (version 6). Il ne dit rien de la graine suivante (§2.4) |
| `openedAtMs` | heure | Instant d'ouverture de la manche, tel que publié par son `round.betting` (version 6 ; définition : §2.2) |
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
      "chainIndex": 41,
      "seedHash": "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef",
      "openedAtMs": 1794999988000,
      "houseEdgeBps": 300,
      "maxMultiplierCents": 100000,
      "seed": "abababababababababababababababababababababababababababababababab",
      "voided": false,
      "crashPoint": 100
    }
  ]
}
```

### 6.9 `balance.updated` — serveur → joueur

> **Ajout de J2-Y1, validé (D-071).** Répond à la réserve 1 de D-044 et aux écarts EC-27 et EC-42.

Un crédit ou un remboursement du joueur **a abouti au portefeuille**. Le message porte le solde que le portefeuille a rendu **dans cette réponse même**, et la mise à laquelle le mouvement appartient. **Aucun appel supplémentaire au portefeuille** n'est fait pour lui : `credit` et `rollback` rendent déjà le solde (SPEC §6). Le jeu ne calcule rien.

| Champ | Type | Sens |
| --- | --- | --- |
| `balance` | solde | Solde rendu par le portefeuille dans sa réponse au mouvement. Jamais `null` : sans réponse du portefeuille, il n'y a pas de message |
| `cause` | `CREDIT` ou `ROLLBACK` | Mouvement abouti : gain crédité ; débit annulé |
| `bet` | mise | La mise concernée, dans la forme des mises de `state.sync` (§5.12), telle qu'enregistrée à la réponse du portefeuille |

Le schéma lie `cause` et le statut de la mise, d'après la table des transitions (`BET_STATUS_TRANSITIONS`) :

| `cause` | Statut de `bet` | Cas |
| --- | --- | --- |
| `CREDIT` | `CASHED` (avec `multiplier` et `payout`) | Le gain d'un encaissement confirmé est crédité |
| `ROLLBACK` | `REFUNDED` | Mise d'une manche invalidée, remboursée |
| `ROLLBACK` | `CANCELLED` | Mise refusée ou annulée dont le débit est rendu (le solde de `bet.rejected` ou `bet.cancelled` pouvait ne pas encore en tenir compte) |

Tout autre couple est refusé : le message ne peut pas porter une mise `LOST`, `ACTIVE` ou `PENDING`.

**Ce que le client en fait.** Il affiche `balance`. Il met à jour la mise `bet.betId` avec le statut reçu : c'est ainsi qu'il apprend le statut `REFUNDED` sans se reconnecter, et, une seconde fois, un encaissement dont le `bet.cashed` s'est perdu. **Il n'ajoute jamais un gain à un solde lui-même.**

**Perte et ordre.** Le message part par la diffusion, au joueur : il peut se perdre, et deux messages peuvent arriver dans le désordre (le dernier reçu n'est pas forcément le solde le plus récent). L'argent n'en dépend pas. `state.sync`, à la reconnexion ou sur `state.request`, donne le dernier solde connu du service de mises et fait foi pour l'affichage. Un crédit rejoué par le service (D-049) peut produire le message deux fois : il est sans effet la seconde fois.

**Secret.** Le message peut partir pendant une manche (crédit d'un encaissement pendant `RUNNING`, annulation pendant `BETTING`). Il n'a aucun champ pour un point d'arrêt ou une graine. Une mise `REFUNDED` n'y figure qu'après `engine.round_voided`, donc après `round.voided`.

```json
{
  "type": "balance.updated",
  "balance": 25370,
  "cause": "CREDIT",
  "bet": {
    "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
    "roundId": "r-000042",
    "slot": 1,
    "amount": 1000,
    "autoCashout": 250,
    "status": "CASHED",
    "multiplier": 137,
    "payout": 1370
  }
}
```

### 6.10 `state.request` — client → serveur

> **Ajout de J2-Y1, validé (D-071).** Répond à EC-27 (résultat personnel sans reconnexion) et au point « resynchronisation sans reconnexion ».

Demander l'état complet sans se reconnecter. Réponse : `state.sync` (§5.12), construit comme à la connexion mais **non suivi de `history.rounds`**, ou `error`. Le solde est le dernier que le service de mises connaît : la demande ne déclenche **aucun appel au portefeuille**, jamais (D-073).

Aucun champ. Pas de `requestId` : la demande ne déplace rien et se rejoue sans risque.

**Quand le client l'envoie.** À `round.crashed` ou `round.voided`, pour une mise « à confirmer » (§5.3) ; quand `sync.heartbeat` montre qu'il a manqué un message `round.*` ; jamais en boucle : une demande au plus par battement, et la limite de demandes par seconde s'applique.

```json
{
  "type": "state.request"
}
```

### 6.11 `parameters.announced` — serveur → tous

> **Ajout de J2-Y1, validé (D-071).** Annonce publique de D-055.

Un changement de l'une des **cinq clés soumises au préavis** (D-055, D-063) vient d'être enregistré. Le service de mises diffuse ce message à tous les joueurs connectés **après la validation de l'insertion** de la ligne dans `game_config`, jamais depuis la transaction qui l'insère (D-072) : une annonce ne compte que lisible. Une ligne validée plus de 5 secondes après son insertion n'est ni appliquée ni annoncée (D-072).

| Champ | Type | Sens |
| --- | --- | --- |
| `change` | changement | Le changement annoncé (ci-dessous) |

`change` est le schéma unique de `src/shared/` (`drawParameterChangeSchema`), tel quel :

| Champ | Type | Sens |
| --- | --- | --- |
| `key` | nom du paramètre | L'une des cinq clés soumises au préavis (`NOTICE_BOUND_GAME_CONFIG_KEYS`) : `houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`. Toute autre clé est refusée |
| `value` | selon `key` | **Valeur à venir**, dans l'unité du paramètre (`houseEdgeBps` : points de base ; `maxMultiplierCents` : centièmes ; `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` : francs entiers). Une hausse est annoncée comme une baisse |
| `announcedAtMs` | heure | Instant de l'annonce : l'insertion de la ligne (`game_config.created_at`), à l'horloge de la base. Le sens du champ ne change pas avec D-072 : l'écart avec l'instant où l'annonce devient lisible est borné à 5 secondes sur 24 heures |
| `effectiveAtMs` | heure | **Instant d'application** : une manche créée à partir de cet instant utilise la valeur |

Le schéma refuse un changement dont `effectiveAtMs` est à moins de 24 heures de `announcedAtMs` : un tel changement ne peut pas être annoncé. Le message peut se perdre (diffusion) ; `parameters.schedule` liste tous les changements en attente (§6.13).

```json
{
  "type": "parameters.announced",
  "change": {
    "key": "maxMultiplierCents",
    "value": 50000,
    "announcedAtMs": 1795000000000,
    "effectiveAtMs": 1795086400000
  }
}
```

### 6.12 `parameters.request` — client → serveur

> **Ajout de J2-Y1, validé (D-071).**

Demander les valeurs en vigueur et les changements annoncés des cinq clés soumises au préavis (D-055, D-063). Réponse : `parameters.schedule`, ou `error`. Aucun champ ; pas de `requestId`.

```json
{
  "type": "parameters.request"
}
```

### 6.13 `parameters.schedule` — serveur → joueur

> **Ajout de J2-Y1, validé (D-071, D-077).** Calendrier public de D-055 et D-063, conçu pour que le préavis soit **vérifiable de l'extérieur** (EC-46), et honnête sur ce qui ne l'est pas.

Réponse à `parameters.request`. Source : la route `drawParameterSchedule` du service de mises ; la passerelle recopie `current` et `currentLimits`, répartit les changements en deux listes d'après `asOfMs`, sans rien calculer d'autre, et peut garder la réponse en mémoire le temps d'une manche.

| Champ | Type | Sens |
| --- | --- | --- |
| `asOfMs` | heure | Horloge de la base quand la source a répondu |
| `noticeMs` | `86400000` | Durée du préavis : constante du code (`DRAW_PARAMETER_NOTICE_MS`), pas un paramètre. Toute autre valeur est refusée |
| `current` | objet | Valeur en vigueur des deux paramètres du tirage, `houseEdgeBps` et `maxMultiplierCents` : celle qu'une manche créée à `asOfMs` utiliserait. Même schéma que la source |
| `currentLimits` | objet | Valeur en vigueur des trois limites soumises au préavis depuis D-063, en francs entiers : `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` (version 5). Même schéma que la source (`noticeBoundLimitsSchema`). **`maxRoundExposure` n'est publié qu'ici** |
| `pending` | liste, 20 au plus, 4 au plus par clé | **Tous** les changements annoncés et pas encore en vigueur à `asOfMs`, pour les cinq clés. Forme de `change` (§6.11) |
| `applied` | liste | Derniers changements déjà en vigueur à `asOfMs`. Même forme |

`current` et `currentLimits` portent ensemble une valeur pour chacune des cinq clés de `NOTICE_BOUND_GAME_CONFIG_KEYS`, et rien d'autre.

**Secret du point d'arrêt (§2.4).** Ce message peut partir pendant une manche. Les trois limites ont été examinées comme les autres champs : ce sont des montants de configuration, les mêmes pour toute manche créée à cet instant et annoncés 24 heures à l'avance. `maxRoundExposure` est un **plafond**, pas l'exposition reçue par une manche ni la place qu'il y reste ; aucun champ ne nomme une manche. Rien ici ne dépend du tirage d'une manche en cours.

Ce que le schéma impose (un message qui y manque n'est pas valide : la passerelle ne l'émet pas, le client ne l'accepte pas) :

1. chaque changement respecte le préavis (`effectiveAtMs` ≥ `announcedAtMs` + `noticeMs`), pour les cinq clés, hausse ou baisse ;
2. un changement de `pending` prend effet après `asOfMs` et a été annoncé au plus tard à `asOfMs` : **une annonce datée dans le futur de la réponse qui la publie est refusée** ;
3. un changement de `applied` est en vigueur à `asOfMs` ;
4. une clé n'a pas deux changements au même instant d'application (D-055, règle 6) ;
5. **`current` et `currentLimits` sont liés aux changements** : la valeur en vigueur de chacune des cinq clés est celle de son dernier changement de `applied`, quand il y en a un ;
6. **`pending` est complet, par un plafond** (version 6 ; D-071, point 4) : une clé soumise au préavis ne peut pas avoir plus de **4** changements en attente à la fois (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`), soit **20** pour les cinq clés (`NOTICE_BOUND_PENDING_CHANGES_MAX`) ; la base l'impose à l'insertion et le service de mises le recontrôle. Une réponse de la source (50 changements) contient donc toujours tous les changements en attente, sans curseur. Le schéma refuse un message qui en porte davantage, au total ou pour une clé, et toujours plus de 50 changements avec `applied` ;
7. les limites en vigueur sont cohérentes : `maxBet` ≤ `maxPayoutPerBet` (D-063, règle 5).

**Vérifier le préavis de l'extérieur.** Un joueur, ou un tiers qui garde une connexion ouverte, n'a besoin de faire confiance à aucune heure déclarée par le serveur. Les étapes 1 à 3 valent pour les **cinq** clés ; l'étape 4 pour **quatre** ; `maxRoundExposure` s'arrête à l'étape 3.

1. **Dater l'annonce soi-même.** Il note **à sa propre horloge** l'instant où il voit un changement pour la première fois : à la réception de `parameters.announced`, ou dans le `pending` d'un `parameters.schedule` demandé régulièrement (une fois par heure donne une certitude à une heure près).
2. **Contrôler le délai.** `effectiveAtMs` est au moins 24 heures après cet instant, à la précision de sa propre écoute. Un changement qui apparaît avec un `announcedAtMs` antérieur à un calendrier où il ne figurait pas est **antidaté** : `pending` étant complet, c'est une preuve.
3. **Contrôler que le calendrier ne se contredit pas.** D'une réponse à la suivante, pour chacune des cinq clés : la valeur de `current` ou de `currentLimits` ne change que par un changement qu'il a vu dans `pending` et dont l'`effectiveAtMs` est passé ; un changement vu dans `pending` n'en disparaît pas avant son échéance (pas de retrait, D-055) et se retrouve ensuite dans `applied` avec les mêmes valeurs et les mêmes instants ; `maxBet` ≤ `maxPayoutPerBet` reste vrai à chaque échéance annoncée.
4. **Comparer chaque manche au calendrier** (quatre clés). À chaque `round.betting`, il compare `houseEdgeBps`, `maxMultiplierCents` et, dans `publicConfig`, `maxBet` et `maxPayoutPerBet`, au calendrier à l'instant `openedAtMs` de la manche : **une manche ouverte avant l'`effectiveAtMs` d'un changement ne doit pas porter sa valeur** (`mayRoundUseNoticeBoundChange`) ; une valeur qui n'est ni l'ancienne ni une valeur annoncée et échue est une violation. Une manche ouverte juste après `effectiveAtMs` qui porte encore l'ancienne valeur n'en est pas une (la nouvelle s'applique à la prochaine manche créée ; le service de mises ne la remet au moteur que 5 secondes après l'échéance, D-071 point 6). **Depuis la version 6, le même contrôle se fait sur une manche archivée** (`history.rounds`, §6.8), pour `houseEdgeBps` et `maxMultiplierCents` : l'historique porte `openedAtMs` et ces deux valeurs, pas `publicConfig`. `openedAtMs` est lu à l'horloge du moteur, les instants du calendrier à celle de la base : la comparaison vaut à l'écart près des deux horloges (moins de 5 secondes, condition d'exploitation).

| Clé | Publiée avec la manche | Ce qu'un tiers contrôle | Ce qu'il ne contrôle pas |
| --- | --- | --- | --- |
| `houseEdgeBps`, `maxMultiplierCents` | Oui (`round.betting`, `state.sync`) | Étapes 1 à 4 ; et, la graine révélée, que le point d'arrêt a bien été tiré avec ces deux valeurs (`FAIRNESS.md`) | — |
| `maxBet`, `maxPayoutPerBet` | Oui, dans `publicConfig` | Étapes 1 à 4 sur la valeur **publiée** avec la manche | Que le service de mises **applique** cette valeur : `publicConfig` est une aide à la saisie (D-046). Seul le joueur concerné voit l'effet réel, sur sa propre mise (`bet.rejected` / `AMOUNT_ABOVE_MAX` ; `bet.cashed` de `kind` `MAX_PAYOUT`) ; un gain de `feed.cashout` supérieur au `maxPayoutPerBet` de la manche est le seul écart visible de tous |
| `maxRoundExposure` | **Non** | Étapes 1 à 3 : l'annonce, le délai, la continuité du calendrier | **Tout ce qui touche une manche** (ci-dessous) |

**Ce qui reste invérifiable de l'extérieur.**

- **`maxRoundExposure` appliqué à une manche.** Il n'est publié avec aucune manche, et c'est une décision, pas un oubli (D-071 point 5, D-077 point 3) : un joueur ne voit ni l'exposition d'une manche ni les refus opposés aux autres, la publier manche par manche afficherait une vérification qui n'en est pas une. Un tiers ne peut pas non plus recalculer l'exposition d'une manche : `feed.bet` porte les montants, pas les cibles d'encaissement automatique dont l'exposition dépend. Un joueur refusé (`bet.rejected` / `ROUND_EXPOSURE_EXCEEDED`) ne peut donc pas contrôler que le plafond appliqué était celui du calendrier. Pour cette clé, le préavis publié est une **déclaration datée et cohérente**, pas une preuve d'application ; le contrôle manche par manche est interne (configuration de chaque manche archivée par le service de mises). Question posée au décideur (Q-24).
- **L'application réelle de `maxBet` et de `maxPayoutPerBet`** au-delà de sa propre mise (tableau ci-dessus).
- **`maxBet` et `maxPayoutPerBet` d'une manche archivée** : `history.rounds` ne porte pas `publicConfig`. Pour ces deux clés, l'étape 4 ne se fait que sur une manche observée en direct. (Pour `houseEdgeBps` et `maxMultiplierCents`, une manche archivée se contrôle depuis la version 6.)
- **L'annonce n'est pas opposable à l'opérateur.** `announcedAtMs` n'est attesté que par la base de l'opérateur : rien n'est signé ni chaîné, et aucun tiers ne date l'annonce. Un tiers contrôle le préavis **à la précision de sa propre écoute**, pas au-delà : un changement inséré puis appliqué pendant que personne n'écoutait, ou déjà dans `applied` à sa première lecture, ne lui offre que des heures déclarées par le serveur. Qui administre la base peut en outre désactiver ses garde-fous (D-072, D-075). Une preuve opposable (publication datée par un tiers) est une question produit ouverte (Q-24, R-10).
- **Les changements appliqués anciens** : `applied` ne porte que les derniers (pour chaque clé, au moins son dernier changement en vigueur). C'est décidé (D-071, point 4) : les manches auxquelles les changements plus anciens s'appliquaient ne sont pas servies non plus (`history.rounds` rend les 50 dernières).
- **Une réécriture du calendrier entre deux lectures** d'un observateur absent : rien n'est signé ni chaîné.
- **La première valeur d'une clé** : elle n'est pas un changement (D-055) et ne figure dans aucune liste ; seule sa valeur en vigueur est publiée.

Sont sortis de cette liste avec la version 6 : **la manche archivée** pour les deux paramètres du tirage (`openedAtMs` et `chainIndex` dans `history.rounds`) et **le calendrier incomplet** (`pending` est complet par le plafond de la base, sans curseur).

```json
{
  "type": "parameters.schedule",
  "asOfMs": 1795003600000,
  "noticeMs": 86400000,
  "current": {
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000
  },
  "currentLimits": {
    "maxPayoutPerBet": 5000000,
    "maxBet": 100000,
    "maxRoundExposure": 50000000
  },
  "pending": [
    {
      "key": "maxMultiplierCents",
      "value": 50000,
      "announcedAtMs": 1795000000000,
      "effectiveAtMs": 1795086400000
    }
  ],
  "applied": [
    {
      "key": "houseEdgeBps",
      "value": 300,
      "announcedAtMs": 1794136000000,
      "effectiveAtMs": 1794222400000
    },
    {
      "key": "maxBet",
      "value": 100000,
      "announcedAtMs": 1792408000000,
      "effectiveAtMs": 1792494400000
    }
  ]
}
```

### 6.14 `voided.request` — client → serveur

> **Ajout de J2-Y1, validé (D-071).**

Demander une page du journal public des manches invalidées (D-056). Réponse : `voided.rounds`, ou `error`. Mêmes champs que la requête de la route `voidedRounds`. Pas de `requestId`.

| Champ | Type | Sens |
| --- | --- | --- |
| `limit` | entier, 1 à 50 | Taille de page demandée |
| `beforeChainIndex` | rang ou `null` | Curseur : `null` pour la page la plus récente ; ensuite, le plus petit `chainIndex` de la page qu'on vient de lire. Une page plus courte que `limit` est la dernière |

```json
{
  "type": "voided.request",
  "limit": 50,
  "beforeChainIndex": null
}
```

### 6.15 `voided.rounds` — serveur → joueur

> **Ajout de J2-Y1, validé (D-071).** Journal public de D-056.

Une page du journal des manches invalidées, **de la plus récente à la plus ancienne**, 50 au plus (`VOIDED_MAX_ROUNDS`, égal à `VOIDED_ROUNDS_PAGE_MAX`). Source : la route `voidedRounds` du service de mises ; la passerelle renomme `crashPointCents` en `crashPoint`. Le journal est complet et permanent : il se lit page par page jusqu'à la première manche.

| Champ | Type | Sens |
| --- | --- | --- |
| `openRoundId` | identifiant ou `null` | Manche en `BETTING` ou `RUNNING` quand la page est construite, ou `null`. **Elle n'est jamais dans `rounds`** |
| `beforeChainIndex` | rang ou `null` | Curseur de la demande à laquelle la page répond |
| `rounds` | liste, 50 au plus | Manches invalidées |
| `totals` | objet | `roundsRecorded` : manches enregistrées depuis la mise en service de la chaîne ; `roundsVoided` : manches invalidées. La proportion est donc publique |

Chaque élément de `rounds` (`voidedRoundViewSchema`, `crashPointCents` renommé) :

| Champ | Type | Sens |
| --- | --- | --- |
| `roundId`, `seedHash` | — | Manche et empreinte annoncée |
| `chainIndex` | rang | Rang de la manche dans la chaîne de graines |
| `houseEdgeBps`, `maxMultiplierCents` | — | Paramètres du tirage publiés à l'ouverture (D-039) |
| `reason` | `ENGINE_FAILOVER` ou `ENGINE_ABORT` | Motif |
| `voidedInState` | `BETTING` ou `RUNNING` | État à l'invalidation |
| `voidedAtMs` | heure | Instant de l'invalidation |
| `seed` | graine | Graine révélée |
| `crashPoint` | centièmes, ≥ 100 | Point d'arrêt que la manche aurait eu, recalculable |

**Jamais la manche en cours.** Ce message porte des graines et peut partir pendant une manche. Garanties du schéma : une entrée n'existe pas sans motif, état et instant d'invalidation ; **un message dont `rounds` contient la manche `openRoundId` est refusé**, comme pour `history.rounds` (§6.8). La passerelle met dans `openRoundId` la manche en `BETTING` ou `RUNNING` de l'état public qu'elle lit au moment de construire la page ; le client refuse une page qui contient une manche qu'il sait en cours.

**Cohérence de la page (EC-47).** Sont aussi refusés par le schéma : une manche deux fois ; un ordre autre que `chainIndex` strictement décroissant ; une entrée dont le `chainIndex` n'est pas inférieur à `beforeChainIndex` ; plus d'entrées que `totals.roundsVoided` ; `roundsVoided` supérieur à `roundsRecorded`. Reste hors de portée de ce message : contrôler qu'aucune manche ne manque **entre** l'historique et le journal, parce que `history.rounds` n'a pas de `chainIndex` (demande à Awa).

```json
{
  "type": "voided.rounds",
  "openRoundId": "r-000042",
  "beforeChainIndex": null,
  "rounds": [
    {
      "roundId": "r-000040",
      "chainIndex": 40,
      "seedHash": "3434343434343434343434343434343434343434343434343434343434343434",
      "houseEdgeBps": 300,
      "maxMultiplierCents": 100000,
      "reason": "ENGINE_FAILOVER",
      "voidedInState": "RUNNING",
      "voidedAtMs": 1794999950000,
      "seed": "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef",
      "crashPoint": 412
    }
  ],
  "totals": {
    "roundsRecorded": 42,
    "roundsVoided": 1
  }
}
```

### 6.16 Codes de fermeture WebSocket

> 4001 est validé par D-044 ; 4002 à 4005 (réserve 2 de D-044) par D-071.

Fermetures décidées par la passerelle (`WS_CLOSE_CODES`, `WS_CLOSE_CATALOG`). Tout autre code est une coupure de réseau : le client se reconnecte après un délai croissant et reçoit `state.sync`.

| Code | Nom | Quand | Dernier message avant la fermeture | Ce que fait le client |
| --- | --- | --- | --- | --- |
| **4001** | `sessionReplaced` | Le même compte a ouvert une autre connexion (D-024) | `session.replaced` | N'agit pas de lui-même : attend le joueur |
| **4002** | `unauthenticated` | Jeton de session absent, refusé ou expiré **à l'ouverture** (§6.17). Une connexion ouverte n'est pas fermée quand son jeton expire (D-096) | `error` / `UNAUTHENTICATED` (`PLAYER_BLOCKED` pour un compte bloqué) | Obtient un nouveau jeton auprès de Bet360, puis se reconnecte |
| **4003** | `rateLimited` | Le client continue de dépasser la limite de demandes après des `error` / `RATE_LIMITED` | `error` / `RATE_LIMITED` | Se reconnecte après un délai croissant |
| **4004** | `slowConsumer` | Le client ne lit pas assez vite : sa file d'envoi dépasse la borne de la passerelle | Aucun (il ne serait pas lu) | Se reconnecte après un délai croissant ; `state.sync` le remet à jour |
| **4005** | `protocolMismatch` | Le client annonce, dans `session.open`, une version du protocole que la passerelle ne parle pas | Aucun | Recharge l'application, puis se connecte |

Les mises du joueur ne sont touchées par aucune de ces fermetures. Le client annonce sa version et présente son jeton dans `session.open` (§6.17, version 7). Les seuils (nombre de dépassements avant 4003, taille de file avant 4004) sont des réglages de la passerelle (`services/gateway/README.md`).

### 6.17 `session.open` — client → serveur

> Ajout de la version 7 (J3-Y1, D-096), à valider par la relecture d'Awa.

Premier message de toute connexion : le client présente son jeton de session et la version du protocole qu'il parle. C'est le **seul** chemin du jeton vers la passerelle.

| Champ | Type | Sens |
| --- | --- | --- |
| `protocolVersion` | entier ≥ 1 | `PROTOCOL_VERSION` du client |
| `token` | texte, 1 à 4 096 caractères | Jeton de session, **opaque** pour le client et pour ce schéma. Obtenu juste avant la connexion ; un jeton neuf à chaque connexion (D-096). Jamais journalisé |

```json
{
  "type": "session.open",
  "protocolVersion": 7,
  "token": "opaque-session-token-issued-by-bet360"
}
```

Ce que répond la passerelle :

| Cas | Message | Fermeture | Ce que fait le client |
| --- | --- | --- | --- |
| Session ouverte | `state.sync`, puis `history.rounds` | — | Joue |
| `protocolVersion` différent de celui de la passerelle | Aucun | **4005** | Recharge l'application |
| Aucun `session.open` dans les 5 secondes ; premier message qui n'est pas un `session.open` valide ; jeton illisible, mal signé, périmé, refusé par le portefeuille, ou plus ancien que la session en cours du compte (D-096) | `error` / `UNAUTHENTICATED`, `requestId` `null` | **4002** | Demande un jeton neuf, puis se reconnecte |
| Compte bloqué (D-050) | `error` / `PLAYER_BLOCKED` | **4002** | Affiche le blocage ; ne se reconnecte pas en boucle |
| Portefeuille ou service de mises injoignable pendant l'ouverture | `error` / `SERVICE_UNAVAILABLE` | **1013** (code standard « réessayer plus tard ») | Se reconnecte après un délai croissant, avec un jeton neuf |

- **La passerelle ne dit jamais quel contrôle a échoué** : tous les refus du jeton donnent le même message et le même code. La raison est dans son journal, avec l'identifiant de la session Bet360, jamais avec le jeton.
- **Un jeton par connexion.** Après une éviction (4001), le client qui représente le jeton déjà utilisé est refusé (4002) : il lui faut un jeton neuf, donc une action du joueur (`INTEGRATION-SIMULEE.md` §B.1.5).
- **Un seul `session.open` par connexion.** Sur une session déjà ouverte, un second reçoit `error` / `INVALID_MESSAGE` et la connexion est conservée. Pendant que la passerelle vérifie le premier, toute autre trame ferme la connexion (4002).
- Le message ne porte ni `playerId` ni `requestId`, ne lit rien et ne déplace pas d'argent.

## 7. Utilisation dans le code

```ts
import { parseClientMessage, parseServerMessage } from '@shivala/protocol';

const parsed = parseClientMessage(frameText); // texte de la trame, ou valeur déjà décodée
if (parsed.ok) {
  switch (parsed.value.type) { /* 'bet.place' | 'bet.cancel' | 'bet.cashout' | 'state.request' | … */ }
} else {
  // parsed.error : { code: 'INVALID_MESSAGE', reason, type, requestId, issues }
}
```

- Les deux fonctions ne lèvent jamais d'exception. `reason` vaut `INVALID_JSON`, `NOT_AN_OBJECT`, `UNKNOWN_TYPE` ou `INVALID_FIELDS`. `issues` se journalise ; il n'est jamais envoyé au joueur.
- Schémas par message (`betPlaceMessageSchema`, `roundBettingMessageSchema`…), unions `clientMessageSchema` / `serverMessageSchema`, types `ClientMessage` / `ServerMessage`, catalogues `CLIENT_MESSAGE_CATALOG` / `SERVER_MESSAGE_CATALOG`, exemples `CLIENT_MESSAGE_EXAMPLES` / `SERVER_MESSAGE_EXAMPLES` / `STATE_SYNC_EXAMPLES`.
- `openRoundIdOf(sync)` : identifiant de la manche d'un `state.sync` dont le résultat est encore secret, ou `null` (§6.8).
- `splitPlayerStateBets(bets, roundId)` : répartition des mises rendues par `playerState` entre `bets` et `previousRoundBets` de `state.sync`, d'après l'ordre de la réponse (D-077, §5.12).
- Diffusion interne : le moteur et le service de mises publient des messages déjà formés, enveloppés par `broadcastEnvelopeSchema(serverMessageSchema)` ; la passerelle transmet `message` à `audience` sans le transformer. Les réponses à `bet.place` et `bet.cancel` ne passent pas par la diffusion (§7.1).
- `publicConfig` se construit par `toPublicGameConfig(config)` et par rien d'autre (D-046).
- `betStatusesAllowedIn(round)` : statuts qu'une mise de `bets` peut avoir d'après l'état de `round` (§5.12). `betStatusesAfterWalletMovement(cause)` : statuts admis dans `balance.updated` (§6.9).
- `WS_CLOSE_CODES`, `WS_CLOSE_CATALOG` : codes de fermeture et conduite du client (§6.16).

### 7.1 Qui construit chaque message (D-053)

Référence : D-053 et [`ARCHITECTURE.md`](ARCHITECTURE.md) §8.8. Qui construit un message fait le renommage depuis les noms internes (`autoCashoutCents` → `autoCashout`, `cashoutMultiplierCents` → `multiplier`, `crashPointCents` → `crashPoint`, `closesAtMs` → `closesAt`, `startedAtMs` → `startedAt`), **sans calcul**, et le valide contre son schéma (`parseServerMessage`) avant de l'émettre.

| Message | Construit par | À partir de | Chemin |
| --- | --- | --- | --- |
| `bet.accepted`, `bet.rejected` | Passerelle | Réponse HTTP de `placeBet` et `requestId` reçu | Connexion qui a fait la demande |
| `bet.cancelled`, `bet.cancel_rejected` | Passerelle | Réponse HTTP de `cancelBet` (ni la demande ni la réponse n'ont de `requestId` : la mise est la clé, D-062) | Idem |
| `state.sync` | Passerelle | `round` : état public de la manche (`PublicRoundSnapshot`, lu dans Redis ; `publicConfig` et `openedAtMs` recopiés tels quels). `bets`, `previousRoundBets`, `balance` : route `playerState` du service de mises, lue **avant** l'état de la manche, qui rend **les deux manches les plus récentes, la plus récente d'abord** (D-068, D-077) et n'appelle jamais le portefeuille (D-073) ; répartition par `splitPlayerStateBets` (§5.12) | Connexion concernée (connexion, ou réponse à `state.request`) |
| `history.rounds` | Passerelle | Route `recentRounds` du service de mises (D-047) : `crashPointCents` renommé, `chainIndex`, `openedAtMs` et les autres champs recopiés tels quels, dans l'ordre de la réponse ; `openRoundId` : la manche du `state.sync` qu'elle vient d'envoyer | Connexion concernée |
| `error`, `session.replaced` | Passerelle | — | Connexion concernée |
| `bet.cashed` | Service de mises, une fois le gain enregistré | Décision du moteur | Diffusion, au joueur |
| `feed.bet`, `feed.cashout` | Service de mises | — | Diffusion, à tous |
| `round.betting`, `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` | Moteur | `publicConfig` : `toPublicGameConfig(config)` et rien d'autre (D-046) | Diffusion, à tous |
| `bet.cashout_rejected` | Moteur | — | Diffusion, au joueur |
| `balance.updated` | Service de mises, à la réponse `OK` du portefeuille à un `credit` ou à un `rollback` | Solde de cette réponse ; mise telle qu'enregistrée | Diffusion, au joueur |
| `parameters.announced` | Service de mises, **après la validation de l'insertion** de la ligne dans `game_config` (D-072), jamais depuis la transaction qui l'insère | La ligne insérée (`created_at`, `valid_from`), une fois acceptée par son recontrôle (validée au plus 5 secondes après son insertion) | Diffusion, à tous |
| `parameters.schedule` | Passerelle | Route `drawParameterSchedule` ; `current` et `currentLimits` recopiés ; `changes` réparti en `pending` et `applied` d'après `asOfMs` | Connexion qui a fait la demande |
| `voided.rounds` | Passerelle | Route `voidedRounds` ; `openRoundId` : manche en `BETTING` ou `RUNNING` de l'état public lu à cet instant | Connexion qui a fait la demande |

Deux conséquences pour le client :

- La réponse à `bet.place` et à `bet.cancel` revient par le chemin de la demande : elle n'est émise qu'une fois et ne dépend pas d'un canal qui peut perdre. Si la passerelle n'obtient pas de réponse exploitable du service de mises, elle répond `error` / `SERVICE_UNAVAILABLE` et le client rejoue : avec le même `requestId` pour `bet.place`, avec le même `betId` pour `bet.cancel`.
- **Ce qui part par la diffusion peut se perdre** (`round.*`, `feed.*`, `bet.cashed`, `bet.cashout_rejected`, `balance.updated`, `parameters.announced`, `sync.heartbeat`). L'argent n'en dépend pas (le chemin d'argent est durable, D-014) ; l'affichage se rattrape par `state.sync`, à la reconnexion ou sur `state.request`, et par `parameters.schedule`. Les règles que le client applique pour ne pas afficher un résultat faux sont au §5.3.

## 8. Points ouverts

Les huit ajouts des §6.1 à §6.8 sont validés (D-044) ; les noms et unités (D-045), `publicConfig` (D-046), la source de `history.rounds` (D-047), l'auteur de chaque message (D-053), l'emplacement libéré (D-054), `bet.cancel` sans `requestId`, la portée d'un `requestId` et le sens de `balance` (D-062) sont décidés. **Les versions 4 et 5 sont validées** (D-071, D-077).

Décidé depuis, et retiré des points ouverts :

| Sujet | Décision |
| --- | --- |
| Ordre des deux manches de `playerState` | L'ordre de la liste le porte : manche la plus récente d'abord ; `previousRoundBets` = première manche de la liste qui n'est pas `round` (D-077, point 2 ; §5.12). Aucun champ ajouté |
| `state.request` sans appel au portefeuille | La route `playerState` n'appelle jamais le portefeuille ; `balance` est le dernier solde connu ou `null` (D-073) |
| Manche archivée, `chainIndex` dans l'historique | `archivedRoundViewSchema` porte `chainIndex` et `openedAtMs` (D-071, point 3) ; `history.rounds` les rend depuis la version 6 (§6.8) |
| Curseur du calendrier | Pas de curseur : plafond de 4 changements en attente par clé, imposé par la base (D-071, point 4 ; §6.13) |
| `maxRoundExposure` publié avec la manche | Non : il reste publié par le calendrier seul (D-071 point 5, D-077 point 3) |

Reste ouvert :

| Sujet | État |
| --- | --- |
| **Version 6 (J2-Y2)** : `chainIndex` et `openedAtMs` dans `history.rounds`, plafond de `pending`, textes | Rendue ; réalise D-071 et D-077 sans choix nouveau. Relecture d'Awa à consigner dans `DECISIONS.md`, comme pour tout changement de version (§3) |
| Preuve opposable du préavis (calendrier signé, chaîné ou daté par un tiers) ; `maxRoundExposure` vérifiable par un joueur | Questions produit Q-24 et R-10, ouvertes. Liste de ce qui reste invérifiable : §6.13 |
| `maxBet` et `maxPayoutPerBet` d'une manche archivée | `history.rounds` ne porte pas `publicConfig` ; la source non plus. À revoir avec la page de vérification (J4-I5) si le besoin apparaît |
| **Version 7 (J3-Y1)** : `session.open` (jeton et version du client dans le premier message) | Rendue ; à valider par la relecture d'Awa. Le jeton est celui de la simulation (D-096) : sa forme réelle attend Bet360 (Q-13), sans effet sur ce message, pour lequel il est opaque |
| **Version 8 (J6-Y1)** : multi-opérateurs (§3.7, §9) | Rendue ; à relire par Awa avec la version 7. Elle vit à côté de la version 7 (`protocolV8`) jusqu'à J6-I7 (client de jeu) ; la racine passe à 8 à J6-A2. Demandes de contrat à Awa : journal, entrée J6-Y1 |
| Format et source du pseudo masqué (`player`) | Question produit R-8, ouverte. Depuis la version 8, la source du pseudo est l'opérateur (D-111) ; le fil est commun à la salle |
| Sel public du tirage | Question produit R-10, ouverte. Il n'est dans aucun message : fixé une fois, publié hors protocole (`FAIRNESS.md`) |
| `error` en réponse à un `bet.cancel` | Il ne peut pas nommer la demande (`requestId` `null`, pas de `betId` dans `error`). Règle client : rejouer l'annulation de chaque mise en attente de réponse (§2.3). Sans effet sur l'argent ; signalé à Awa (journal, entrée J1-CY2) |
| Forme d'un `requestId` (EC-49) ; borne de `growthRatePerMs` (EC-48, seconde moitié) | Schémas de `src/shared/` et valeur à décider : à Awa |
| « Un compte, une session » entre plusieurs passerelles | Contrat interne D-092, amendé par D-095 et D-096 ; mis en œuvre par la passerelle (J3-Y1). EC-36 reste à clore par le testeur (J3-S1) |

## 9. Version 8 — plateforme multi-opérateurs (J6-Y1)

> Rendue par J6-Y1 ; à relire par Awa en même temps que la version 7 (§3.6, §3.7). Références : D-101 (un joueur = opérateur + identifiant), D-107 (pause, suspension, exclusion), D-111 (lancement par ticket), D-114 (montants en unités mineures), Q-36 et D-117 (fil commun). Code : `packages/protocol/src/client/v8/`, exporté sous l'espace de noms **`protocolV8`** (`protocolV8.parseClientMessage`, `protocolV8.stateSyncMessageSchema`, `protocolV8.SERVER_MESSAGE_EXAMPLES`…). Les exemples de cette section sont marqués `json v8` et validés contre la version 8 par `npm test`.

### 9.1 Ce qui change pour un client écrit pour la version 7 (J6-I7)

1. **Ouverture.** La page est chargée par l'URL de lancement que l'opérateur a obtenue (`POST /operator/v1/launch`, §9.7) : `https://<jeu>/?operator=<operatorId>[&embedOrigin=<origine>]#ticket=<ticket>` (`http://127.0.0.1:5273/…` en développement seulement, D-123 ; `embedOrigin` seulement si la demande de lancement l'a nommée : c'est l'origine de la page de l'opérateur à qui le jeu peut demander un nouveau ticket, `operator-page.ts`). Le ticket est dans le **fragment** (après `#`) : le navigateur ne l'envoie à aucun serveur. Le client lit `operator` et `ticket`, efface le fragment de la barre d'adresse (`history.replaceState`), puis envoie `session.open` avec `protocolVersion: 8`, `operatorId` et `credential: { kind: 'TICKET', ticket }`. **Un ticket sert une fois** : pour se reconnecter, le client demande un nouveau ticket à la page de l'opérateur (message de page), jamais le même ticket. Un opérateur qui ne peut pas appeler de serveur remet son jeton à la page ; le client envoie alors `credential: { kind: 'TOKEN', token }`.
2. **Montants.** Tout montant reçu ou envoyé est un **entier d'unités mineures** de la devise de la session : `amount: 1234` vaut 12,34 € ; `amount: 1000` vaut 1 000 F CFA. Affichage : `montant / 10^currencyExponent`, avec le symbole de `CURRENCY_SYMBOLS` (« F CFA », « € », « $ »). Saisie : `parseDecimalAmount(texte, currency)` (refuse « 12,345 » en EUR et « 100,50 » en XOF). Aucune décimale n'est envoyée. Les boutons de mise rapide s'expriment dans la devise (100 F ne valent pas 100 €).
3. **Limites.** Les bornes de saisie (`minBet`, `maxBet`) et le gain maximal par mise (`maxPayoutPerBet`) viennent de `state.sync.operatorConfig`, plus de `round.publicConfig`, qui ne porte que `growthRatePerMs`. Elles changent avec préavis (`parameters.schedule`) : le client les relit à chaque `state.sync`.
4. **État du jeu.** `state.sync.gameState` et `game.state` disent si la salle est en pause, l'opérateur suspendu, le joueur exclu. Pendant une suspension ou une exclusion, le client affiche le message et ne propose plus de miser ; les mises déjà acceptées vont au bout de leur manche.
5. **Fil.** `feed.bet` et `feed.cashout` portent `currency` : un même fil mêle des montants de plusieurs devises ; chacun s'affiche dans la sienne. Aucun nom d'opérateur n'y figure.
6. **Codes.** `GAME_SUSPENDED` (« le jeu est suspendu par votre opérateur ») et `PLAYER_EXCLUDED` (« vous ne pouvez plus miser à ce jeu ») peuvent arriver dans `bet.rejected` et `error`. **Ils sont dans `ERROR_CODES`** depuis J6-A3 (D-119), avec les libellés du client ; `BET_REJECTION_CODES` (liste de la version 7, §5.10) ne change pas : la version 8 accepte cette liste plus les deux codes.
7. **Pseudo.** Le client apprend son propre pseudo par `state.sync.displayName` (D-124), et non plus par le jeton simulé.

Tout le reste est inchangé : ordre d'ouverture (§1), idempotence (§2.3), secret (§2.4), emplacements (§2.6), codes de fermeture (§6.16), forme des autres messages.

### 9.2 `session.open` (version 8) — client → serveur

| Champ | Type | Sens |
| --- | --- | --- |
| `protocolVersion` | entier | `8` |
| `operatorId` | identifiant d'opérateur (1 à 32 caractères `a-z 0-9 -`) | L'opérateur de l'URL de lancement |
| `credential` | `{ kind: 'TICKET', ticket }` ou `{ kind: 'TOKEN', token }` | Ticket de lancement (43 caractères base64url) ou jeton de l'opérateur (texte opaque, 1 à 4 096 caractères). Jamais journalisé, jamais écrit dans Redis |

Jeton de l'opérateur (`TOKEN`, et `operatorPlayerToken` du lanceur) : la passerelle ne le lit pas ; elle le fait valider par le `session/validate` du portefeuille **de l'opérateur nommé** (contrat 1.1), qui seul dit le joueur et la devise. Hors de la forme du contrat (16 à 4 096 caractères ASCII imprimables, sans espace) : refusé sans appeler le portefeuille. Le pseudo est celui que donne le portefeuille, sinon « Joueur » (D-124). Seul un jeton commençant par `shsim1.` est lu par la passerelle (jeton simulé, protocole 7, D-129), et seulement en mode simulé (D-097).

```json v8
{
  "type": "session.open",
  "protocolVersion": 8,
  "operatorId": "demo-eur",
  "credential": {
    "kind": "TICKET",
    "ticket": "Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk"
  }
}
```

```json v8
{
  "type": "session.open",
  "protocolVersion": 8,
  "operatorId": "demo-xof",
  "credential": {
    "kind": "TOKEN",
    "token": "opaque-session-token-issued-by-the-operator"
  }
}
```

Réponses : celles de la version 7 (§6.17). En plus : un ticket **inconnu, déjà utilisé, expiré, émis pour un autre opérateur**, un opérateur inconnu, un jeton dont le portefeuille de l'opérateur répond une autre devise que la sienne → `error` / `UNAUTHENTICATED` puis **4002**, comme tout refus : la passerelle ne dit pas quel contrôle a échoué. Un client de version 7 (`{ protocolVersion: 7, token }`) est encore accepté pendant la transition, pour l'opérateur par défaut de la passerelle (XOF) ; il reçoit des messages de version 7.

### 9.3 `state.sync` (version 8) — serveur → joueur

Mêmes champs et mêmes contrôles que la version 7 (§5.12), et en plus :

| Champ | Type | Sens |
| --- | --- | --- |
| `currency` | `XOF`, `EUR` ou `USD` | Devise de la session, celle de l'opérateur du joueur (D-104) |
| `currencyExponent` | entier | Nombre de décimales de la devise (`CURRENCY_EXPONENTS` : 0 pour XOF, 2 pour EUR et USD). Le schéma refuse un exposant qui n'est pas celui de `currency` |
| `operatorConfig` | `{ currency, minBet, maxBet, maxPayoutPerBet }` | Configuration publique **de l'opérateur du joueur**, en unités mineures de sa devise. Jamais celle d'un autre opérateur. Le schéma refuse une `operatorConfig` d'une autre devise que `currency`, et toute autre clé (`maxRoundExposure`…) |
| `gameState` | `{ room, operator, player }` | `room` : `OPEN`, `PAUSE_REQUESTED`, `PAUSED` ; `operator` : `ACTIVE`, `SUSPENDED` ; `player` : `ACTIVE`, `EXCLUDED` |
| `displayName` | texte (1 à 32 caractères, sans espace aux bords ni caractère de contrôle) | **Pseudo du joueur lui-même** (D-124) : celui que son opérateur donne (`displayName` de `session/validate` 1.1, ou du jeton), sinon « Joueur » (`DISPLAY_NAME_FALLBACK`). Jamais l'identifiant du joueur. Toujours envoyé par la passerelle ; **facultatif dans le schéma jusqu'à J6-A2** (un client ou une doublure écrits avant lui compilent encore), obligatoire ensuite |

`round.publicConfig` ne porte plus que `growthRatePerMs`. `balance`, `amount`, `payout` des mises : unités mineures. Joueur de `demo-eur` pendant une montée :

```json v8
{
  "type": "state.sync",
  "protocolVersion": 8,
  "serverTime": 1795000009500,
  "round": {
    "state": "RUNNING",
    "roundId": "r-000042",
    "seedHash": "abababababababababababababababababababababababababababababababab",
    "houseEdgeBps": 300,
    "maxMultiplierCents": 100000,
    "publicConfig": {
      "growthRatePerMs": 0.00006
    },
    "openedAtMs": 1795000000000,
    "startedAt": 1795000006000
  },
  "bets": [
    {
      "betId": "3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11",
      "roundId": "r-000042",
      "slot": 1,
      "amount": 1234,
      "autoCashout": 250,
      "status": "ACTIVE",
      "multiplier": null,
      "payout": null
    }
  ],
  "previousRoundBets": [],
  "balance": 498766,
  "currency": "EUR",
  "currencyExponent": 2,
  "operatorConfig": {
    "currency": "EUR",
    "minBet": 10,
    "maxBet": 15000,
    "maxPayoutPerBet": 750000
  },
  "gameState": {
    "room": "OPEN",
    "operator": "ACTIVE",
    "player": "ACTIVE"
  },
  "displayName": "Jane D."
}
```

Joueur de `demo-xof` entre deux manches, son opérateur suspendu :

```json v8
{
  "type": "state.sync",
  "protocolVersion": 8,
  "serverTime": 1795000000000,
  "round": null,
  "bets": [],
  "previousRoundBets": [],
  "balance": 5000000,
  "currency": "XOF",
  "currencyExponent": 0,
  "operatorConfig": {
    "currency": "XOF",
    "minBet": 100,
    "maxBet": 100000,
    "maxPayoutPerBet": 5000000
  },
  "gameState": {
    "room": "OPEN",
    "operator": "SUSPENDED",
    "player": "ACTIVE"
  }
}
```

### 9.4 `round.betting`, `feed.bet`, `feed.cashout` (version 8) — serveur → tous

`round.betting` : `publicConfig` réduit à la salle. Le moteur ne connaît pas les limites des opérateurs (D-106).

```json v8
{
  "type": "round.betting",
  "roundId": "r-000042",
  "seedHash": "abababababababababababababababababababababababababababababababab",
  "houseEdgeBps": 300,
  "maxMultiplierCents": 100000,
  "publicConfig": {
    "growthRatePerMs": 0.00006
  },
  "openedAtMs": 1795000000000,
  "closesAt": 1795000006000
}
```

`feed.bet` et `feed.cashout` : ajout de `currency`. Le fil d'une salle est **commun** à tous ses opérateurs (Q-36, D-117) : pseudo masqué (format : R-8, ouvert), **aucun nom d'opérateur**, chaque montant dans sa devise. Un joueur de `demo-eur` voit passer la mise en francs d'un joueur d'un autre opérateur :

```json v8
{
  "type": "feed.bet",
  "roundId": "r-000042",
  "player": "K***i",
  "currency": "XOF",
  "amount": 5000
}
```

```json v8
{
  "type": "feed.cashout",
  "roundId": "r-000042",
  "player": "A***a",
  "currency": "EUR",
  "amount": 1234,
  "multiplier": 137,
  "payout": 1690
}
```

### 9.5 `bet.place`, `bet.rejected`, `error` (version 8)

`bet.place` garde sa forme ; `amount` est en unités mineures (1234 = 12,34 €). Un montant à virgule, nul ou négatif est refusé par le schéma (`error` / `INVALID_MESSAGE`).

```json v8
{
  "type": "bet.place",
  "roundId": "r-000042",
  "slot": 1,
  "amount": 1234,
  "autoCashout": 250,
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70"
}
```

`bet.rejected` et `error` acceptent `GAME_SUSPENDED` (l'opérateur du joueur est suspendu) et `PLAYER_EXCLUDED` (le joueur est exclu de ce jeu par le personnel de son opérateur, à distinguer de `PLAYER_BLOCKED`, blocage du compte par le portefeuille). La passerelle refuse elle-même une mise quand elle sait l'opérateur suspendu ou le joueur exclu, sans appeler le service de mises ; le service de mises refuse de toute façon (J6-M3).

```json v8
{
  "type": "bet.rejected",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70",
  "roundId": "r-000042",
  "slot": 1,
  "code": "GAME_SUSPENDED",
  "betId": null,
  "balance": null
}
```

```json v8
{
  "type": "error",
  "code": "PLAYER_EXCLUDED",
  "requestId": "c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70"
}
```

### 9.6 `game.state` (version 8) — serveur → joueurs concernés

Nouveau (D-107). Un niveau de l'état du jeu a changé. `scope` dit lequel et à qui le message va :

| `scope` | Destinataires | `state` | Effet |
| --- | --- | --- | --- |
| `ROOM` | Tous les joueurs de la salle | `PAUSE_REQUESTED`, `PAUSED`, `OPEN` | Pause demandée : la manche en cours va au bout, aucune ne s'ouvre ensuite (recommandation de Q-27, **provisoire**) |
| `OPERATOR` | Les joueurs **d'un** opérateur | `SUSPENDED`, `ACTIVE` | Suspendu : nouvelles mises refusées (`GAME_SUSPENDED`), mises acceptées jusqu'au bout. Les joueurs des autres opérateurs ne reçoivent rien |
| `PLAYER` | Un joueur | `EXCLUDED`, `ACTIVE` | Exclu : ses nouvelles mises refusées (`PLAYER_EXCLUDED`), ses mises acceptées vont au bout et ses gains lui sont crédités |

`sinceMs` : heure du changement. Le motif saisi par le personnel n'est **jamais** envoyé au joueur. Message de la diffusion : il peut se perdre ; `state.sync` porte les trois niveaux.

```json v8
{
  "type": "game.state",
  "scope": "OPERATOR",
  "state": "SUSPENDED",
  "sinceMs": 1795000012000
}
```

```json v8
{
  "type": "game.state",
  "scope": "ROOM",
  "state": "PAUSE_REQUESTED",
  "sinceMs": 1795000003000
}
```

```json v8
{
  "type": "game.state",
  "scope": "PLAYER",
  "state": "EXCLUDED",
  "sinceMs": 1795000004000
}
```

### 9.7 Lancement du jeu par un opérateur (D-111)

Ce n'est pas un message du protocole : c'est la route HTTP **`POST /operator/v1/launch`** de la passerelle (`OPERATOR_LAUNCH_API`, entrée `@shivala/protocol/multi-operator`), la seule qu'un opérateur appelle.

1. Le **serveur** de l'opérateur l'appelle, signé HMAC-SHA256 avec **sa** clé (en-têtes `x-operator-key-id`, `x-operator-timestamp`, `x-operator-nonce`, `x-operator-signature: v1=<64 hex>` ; texte signé `buildOperatorSigningText`), avec le jeton de session qu'il a émis pour son joueur, la langue et l'URL de retour (`launchRequestSchema`).
2. La passerelle vérifie la signature (clé connue, signature en temps constant, horloge à ±30 s, nonce jamais vu), que `operatorId` est celui de la clé, que l'opérateur est en service, puis fait valider le jeton par **le portefeuille de cet opérateur** (`session/validate` : joueur, devise, blocage).
3. Elle répond `LAUNCHED` avec `launchUrl` (`https://<jeu>/?operator=<operatorId>#ticket=<ticket>` ; si la demande porte `embedOrigin`, l'origine de la page de l'opérateur qui encadre le jeu, l'URL la reprend : `?operator=<operatorId>&embedOrigin=<origine>#ticket=<ticket>`, D-123 ; la page du jeu en `http` sur la boucle locale est admise en développement seulement, `GATEWAY_GAME_URL`, défaut `http://127.0.0.1:5273/`), `currency` et `ticketExpiresAtMs`, ou `REFUSED` avec un code (`TOKEN_REFUSED`, `CURRENCY_MISMATCH`, `OPERATOR_NOT_LIVE`, `PLAYER_BLOCKED`, `GAME_SUSPENDED`, `PLAYER_EXCLUDED`). Une signature fausse, une clé inconnue, un `operatorId` qui n'est pas celui de la clé : **401** sans détail. Portefeuille injoignable : **503**, l'opérateur réessaie.
4. Le ticket : 256 bits aléatoires, **à usage unique**, valable **60 secondes**. La passerelle n'en garde que l'empreinte SHA-256 (dans Redis, avec la session vérifiée, effacée à la première présentation) : ni le ticket ni le jeton de l'opérateur ne sont écrits dans Redis ou un journal.
