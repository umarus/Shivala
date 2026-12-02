# Intégration Bet360 simulée — jeton de session, plateforme simulée, compte « Jon Do »

| | |
| --- | --- |
| Statut | **Simulation de développement.** Rien de ce document n'engage Bet360 |
| Décision d'origine | Propriétaire du produit, 2026-12-02 : « simuler un contrat d'intégration avec un compte Jon Do qui à 5 000 000 de FCFA dans son compte pour ne pas que cela soit un point bloquant » |
| Décisions | D-096 (jeton), D-097 (garde-fous), D-098 (plateforme, compte, réponses provisoires), D-095 (sessions entre passerelles) — `DECISIONS.md` |
| Tenu par | Awa. Mise en œuvre : Mariam (J3-M0), Yao (J3-Y1) |
| Document voisin | `WALLET-API.md`, le contrat transmis à l'équipe du portefeuille Bet360 (`1.0.0-draft.2`). **Il n'est pas modifié par la simulation** |

Ce document a deux parties qu'il ne faut pas confondre :

- **Partie A — ce que nous proposons et demandons à Bet360.** C'est ce qui vaudra en production, une fois confirmé.
- **Partie B — les hypothèses de simulation.** C'est ce que l'équipe a choisi **à la place de Bet360, en attendant**, pour pouvoir construire. Chacune peut être contredite par la réponse de Bet360.

La partie C dit ce qu'il faudra obtenir de Bet360, et ce qui changera chez nous ce jour-là.

## En bref

Bet360 n'a pas encore dit comment un joueur connecté sur son site est reconnu par le jeu (le « jeton de session »), ni répondu aux questions du contrat du portefeuille. Plutôt que d'attendre, l'équipe construit un **faux Bet360 de développement** :

1. une **plateforme simulée** qui remet un jeton de session à un joueur de démonstration, **Jon Do** ;
2. le **portefeuille simulé**, déjà en place, qui tient le compte de Jon Do : **5 000 000 F CFA** d'argent fictif.

La passerelle et le client du jeu se construisent contre cette simulation. Elle ne peut ni tourner ni être acceptée ailleurs qu'en développement (§B.5). Le jour où Bet360 répond, on remplace une pièce de la passerelle et le simulateur, sans toucher au reste (§C).

**Ce que la simulation ne lève pas :** les conditions de mise en ligne. Le vrai jeton (Q-13), le débit appliqué après son annulation (P-3, EC-21) et les autres questions du contrat attendent toujours la réponse de Bet360.

---

## Partie A — Ce que nous proposons et demandons à Bet360

### A.1 Le contrat du portefeuille : inchangé

`WALLET-API.md`, version `1.0.0-draft.2`, remis pour transmission à l'équipe du portefeuille Bet360 : cinq appels, quatorze questions (P-1 à P-14), **P-3 en tête**. La simulation l'implémente tel quel ; elle n'y ajoute ni appel, ni champ, ni code.

### A.2 Le jeton de session : ce dont le jeu a besoin

Quelle que soit la forme du vrai jeton, la passerelle doit pouvoir en tirer **six informations**. C'est la liste à présenter à Bet360 (question P-4, Q-13) :

| Information | Pourquoi le jeu en a besoin | Si Bet360 ne la fournit pas |
| --- | --- | --- |
| Identifiant du joueur | Clé de toutes nos écritures ; ne vient jamais d'un message du client | Bloquant |
| Devise du compte | Le jeu refuse tout autre devise que le franc CFA (XOF) | Lue dans `session/validate`, comme aujourd'hui |
| Instant d'expiration | Refuser un jeton périmé sans interroger le portefeuille | Le portefeuille le dit (`SESSION_EXPIRED`) : un appel de plus par connexion refusée |
| Instant d'émission | Empêcher un client évincé de revenir avec son ancien jeton (§B.1.5) | Il faut une autre parade, côté Bet360 : un jeton à usage unique, ou une seule session par compte |
| Identifiant de la session Bet360 | Nommer une session dans nos journaux sans jamais y écrire le jeton | Nos journaux nomment la connexion seulement |
| Pseudo affiché | Fil public des mises (sous forme masquée : R-8) | Un identifiant anonyme par manche |

Nos demandes sur le mécanisme :

1. **Vérifiable par le jeu sans appel réseau** (jeton signé), ou à défaut par `POST /session/validate` seulement — dans ce cas, que la réponse **répète le jeton ou son empreinte**, pour qu'une réponse ne puisse pas être attribuée à un autre joueur (EC-50 d).
2. **Durée de vie courte** (quelques minutes) : le jeton sert à ouvrir une connexion, pas à la garder.
3. **Une connexion ouverte n'est pas coupée quand le jeton expire** : un joueur en pleine manche doit pouvoir encaisser.
4. **Un jeton neuf à chaque connexion**, remis au jeu par la page Bet360 qui l'héberge, sans nouvelle saisie du joueur tant que sa session Bet360 vit.
5. **Jamais dans une adresse** (URL) : une adresse finit dans des journaux.
6. Comment la page Bet360 **remet** le jeton au jeu (paramètre d'intégration, message entre fenêtres, appel d'une route) : à nous dire.

### A.3 Ce que chaque réponse de Bet360 changerait

| Réponse de Bet360 | Conséquence chez nous |
| --- | --- |
| Jeton signé portant les six informations | Un module de la passerelle à réécrire (§C) ; rien d'autre |
| Jeton opaque, validé seulement par `session/validate` | Même module ; la règle du §B.1.5 doit être remplacée par une garantie de Bet360 ; un appel au portefeuille par tentative de connexion, donc une limite de fréquence à l'entrée |
| La connexion doit être coupée à l'expiration | Décision produit à prendre : que devient l'encaissement d'un joueur coupé en pleine manche ? Le code 4002 existe déjà dans le protocole |
| Limites du joueur à appliquer par le jeu (P-1) | Nouveau travail dans le service de mises ; nouvelle version du contrat |
| Bonus ou freebets (P-2) | Nouveaux champs au contrat du portefeuille ; nouvelle version ; décision produit |
| Un débit annulé peut encore être appliqué (P-3) | Voir `DECISIONS.md` D-057, cas B et C : contrat à changer, ou décision du propriétaire du produit avant mise en ligne |

---

## Partie B — Hypothèses de simulation (à confirmer par Bet360)

> Tout ce qui suit est **provisoire**. Ce sont des choix de l'équipe, pas des faits sur Bet360.

### B.1 Le jeton de session simulé

#### B.1.1 Forme

Trois parties séparées par un point, 2 048 caractères au plus, alphabet `A-Z a-z 0-9 _ - .` :

```text
shsim1 . <contenu> . <signature>
```

| Partie | Ce que c'est |
| --- | --- |
| `shsim1` | Mot fixe. Il rend le jeton **reconnaissable comme simulé** au premier regard, par une personne comme par une machine |
| Contenu | Le JSON ci-dessous, encodé en base64url sans remplissage. **Lisible par tous : il ne cache rien** |
| Signature | HMAC-SHA256 du texte `shsim1.<contenu>`, 64 caractères hexadécimaux minuscules |

Ce n'est volontairement pas un JWT : pas d'en-tête, pas de choix d'algorithme.

#### B.1.2 Contenu

<!-- exemple: jeton.contenu -->
```json
{
  "issuer": "bet360-simulator",
  "keyId": "dev-sim-bet360-1",
  "sessionId": "sim-session-0001",
  "playerId": "sim-jon-do",
  "displayName": "Jon Do",
  "currency": "XOF",
  "issuedAtMs": 1796200000000,
  "expiresAtMs": 1796200300000
}
```

| Champ | Sens |
| --- | --- |
| `issuer` | Toujours `bet360-simulator` |
| `keyId` | Clé qui a signé. Toujours de la forme `dev-sim-…` |
| `sessionId` | Session du joueur chez Bet360 (une connexion au site). C'est elle que nos journaux nomment |
| `playerId` | Identifiant du joueur |
| `displayName` | Pseudo affiché, 1 à 32 caractères |
| `currency` | `XOF` |
| `issuedAtMs`, `expiresAtMs` | Émission et expiration, en millisecondes |

Les clés sont écrites dans cet ordre, sans espace : un contenu donne un seul texte, donc un seul jeton.

#### B.1.3 Le jeton de référence

Ce contenu, signé avec la clé de développement (§B.5), donne exactement :

```text
shsim1.eyJpc3N1ZXIiOiJiZXQzNjAtc2ltdWxhdG9yIiwia2V5SWQiOiJkZXYtc2ltLWJldDM2MC0xIiwic2Vzc2lvbklkIjoic2ltLXNlc3Npb24tMDAwMSIsInBsYXllcklkIjoic2ltLWpvbi1kbyIsImRpc3BsYXlOYW1lIjoiSm9uIERvIiwiY3VycmVuY3kiOiJYT0YiLCJpc3N1ZWRBdE1zIjoxNzk2MjAwMDAwMDAwLCJleHBpcmVzQXRNcyI6MTc5NjIwMDMwMDAwMH0.33ea9ae304b6b32b4944e13b8715db9593e70e78a292646c991123673681b873
```

La plateforme simulée doit produire ce texte à l'identique ; la passerelle doit l'accepter à tout instant de sa vie. Un essai du contrat le recalcule.

#### B.1.4 Durée de vie, expiration, renouvellement

| Question | Hypothèse de simulation |
| --- | --- |
| Durée de vie | **5 minutes** (réglable de 1 seconde à 1 heure) |
| À quoi sert le jeton | À **ouvrir** une connexion. Il est vérifié une fois, à l'ouverture |
| Connexion ouverte quand il expire | **Elle reste ouverte.** Un joueur en pleine manche peut encaisser |
| Obtenir un nouveau jeton | Le client en demande un **neuf avant chaque connexion**, la première comprise, à la plateforme simulée (§B.2) |
| Jeton refusé à l'ouverture | Fermeture 4002, message `UNAUTHENTICATED`, sans dire quel contrôle a échoué ; le client demande un jeton neuf et réessaie |
| Écart d'horloge toléré | Un jeton « émis dans le futur » de moins de 5 secondes est accepté |

#### B.1.5 Le client évincé qui revient avec le même jeton

Un compte n'a qu'une session : une seconde connexion remplace la première, qui est évincée. Sans précaution, le client évincé pourrait se reconnecter avec son jeton et évincer son remplaçant, qui ferait de même, sans fin.

**Règle : un jeton émis avant l'ouverture de la session en cours du compte ne peut pas la remplacer.**

| Instant | Ce qui se passe | Résultat |
| --- | --- | --- |
| 10 h 00 min 00 s | Le téléphone de Jon Do reçoit un jeton et se connecte | Session ouverte à 10 h 00 min 01 s |
| 10 h 02 min 00 s | Son ordinateur reçoit un jeton neuf et se connecte | Il remplace le téléphone, qui est évincé. Session ouverte à 10 h 02 min 01 s |
| 10 h 02 min 05 s | Le téléphone représente son jeton de 10 h 00 | **Refusé** : ce jeton est plus ancien que la session en cours |
| 10 h 03 min 00 s | Jon Do reprend son téléphone ; la page Bet360 lui remet un jeton neuf | Accepté : le téléphone remplace l'ordinateur. C'est le joueur qui l'a voulu |

Limites : deux horloges sont comparées (plateforme, passerelle) ; un client qui redemande un jeton neuf en boucle peut encore évincer son remplaçant à chaque fois — seul Bet360, qui connaît les connexions d'un compte, peut l'empêcher.

#### B.1.6 Ordre des contrôles à la passerelle

| N° | Contrôle | Refus (au journal seulement) |
| --- | --- | --- |
| 0 | Le service est en mode simulé ; sinon tout jeton `shsim1.` est refusé d'emblée, avec une alerte | `SIMULATED_TOKEN_FORBIDDEN` |
| 1 | Forme du jeton | `TOKEN_MISSING`, `TOKEN_MALFORMED` |
| 2 | La clé nommée est connue de la passerelle | `TOKEN_KEY_UNKNOWN` |
| 3 | Signature, comparée en temps constant | `TOKEN_SIGNATURE_INVALID` |
| 4 | Instants : durée de vie, émission, expiration | `TOKEN_LIFE_TOO_LONG`, `TOKEN_NOT_YET_VALID`, `TOKEN_EXPIRED` |
| 5 | `POST /session/validate` : même joueur et même devise que le jeton ; compte non bloqué | `SESSION_ANSWER_MISMATCH` ; refus du portefeuille (D-050) |
| 6 | Le jeton n'est pas plus ancien que la session en cours (§B.1.5) ; puis règle « un compte, une session » | `TOKEN_OLDER_THAN_SESSION` |

Le jeton n'est jamais écrit dans un journal ni dans Redis.

### B.2 La plateforme simulée

Tenue par Mariam, à côté du portefeuille simulé, dans le même processus. Une seule route, qui tient lieu de « la page Bet360 remet un jeton au jeu ».

**`POST /sim/session`**

Nouvelle session Bet360 (une connexion au site) :

<!-- exemple: plateforme.requete -->
```json
{ "playerId": "sim-jon-do", "sessionId": null }
```

Jeton neuf de la même session, avant une reconnexion :

<!-- exemple: plateforme.requete -->
```json
{ "playerId": "sim-jon-do", "sessionId": "sim-session-0001" }
```

Réponse (statut 200). Le client lit les champs à côté du jeton ; il n'a jamais à lire le jeton lui-même. Aucun solde ici : le solde vient du jeu.

<!-- exemple: plateforme.reponse -->
```json
{
  "token": "shsim1.eyJpc3N1ZXIiOiJiZXQzNjAtc2ltdWxhdG9yIiwia2V5SWQiOiJkZXYtc2ltLWJldDM2MC0xIiwic2Vzc2lvbklkIjoic2ltLXNlc3Npb24tMDAwMSIsInBsYXllcklkIjoic2ltLWpvbi1kbyIsImRpc3BsYXlOYW1lIjoiSm9uIERvIiwiY3VycmVuY3kiOiJYT0YiLCJpc3N1ZWRBdE1zIjoxNzk2MjAwMDAwMDAwLCJleHBpcmVzQXRNcyI6MTc5NjIwMDMwMDAwMH0.33ea9ae304b6b32b4944e13b8715db9593e70e78a292646c991123673681b873",
  "playerId": "sim-jon-do",
  "displayName": "Jon Do",
  "currency": "XOF",
  "sessionId": "sim-session-0001",
  "issuedAtMs": 1796200000000,
  "expiresAtMs": 1796200300000
}
```

Refus :

| Statut | `code` | Cas |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Corps qui n'est pas l'objet attendu |
| 404 | `UNKNOWN_DEMO_PLAYER` | Aucun compte de démonstration de ce nom |
| 404 | `UNKNOWN_SESSION` | `sessionId` inconnu de la plateforme pour ce joueur |

<!-- exemple: plateforme.refus -->
```json
{ "code": "UNKNOWN_DEMO_PLAYER" }
```

La route n'est pas signée et n'écoute que sur la machine locale (`127.0.0.1`).

### B.3 Le compte de démonstration « Jon Do »

| | |
| --- | --- |
| Pseudo affiché | **Jon Do** |
| Identifiant | **`sim-jon-do`** — stable ; tout compte de démonstration commence par `sim-` |
| Devise | XOF (franc CFA), montants entiers |
| Solde de départ | **5 000 000 F CFA**, argent fictif |
| Où il vit | Dans la mémoire du portefeuille simulé, nulle part ailleurs |
| Création | Au démarrage du portefeuille simulé. **Idempotente** : s'il existe déjà, son solde n'est pas touché |
| Remise à zéro | Par une fonction du simulateur (jamais une route) : le solde revient à 5 000 000, **la mémoire des mouvements est gardée** — un mouvement rejoué reçoit toujours sa première réponse |
| Redémarrage du simulateur | Remet aussi le compte à 5 000 000, mais **efface** la mémoire des mouvements : à faire entre deux manches, sur une base de développement réinitialisée |

Exemple chiffré, que les essais de la fiche J3-M0 reproduisent :

| Action de Jon Do | Mouvement au portefeuille | Solde après |
| --- | --- | --- |
| Départ | — | 5 000 000 |
| Mise de 10 000, encaissée à 2,00x | Débit 10 000, puis crédit 20 000 | 5 010 000 |
| Mise de 5 000, perdue | Débit 5 000 | 5 005 000 |
| Mise de 2 000, annulée avant la fermeture | Débit 2 000, puis annulation 2 000 | 5 005 000 |
| Mise de 3 000 sur une manche invalidée | Débit 3 000, puis remboursement 3 000 | 5 005 000 |
| La même demande de mise envoyée deux fois | Un seul débit | — |

### B.4 Réponses provisoires aux questions P-1, P-2 et P-3

Le simulateur doit bien répondre quelque chose. Chaque réponse est un **réglage** : la valeur par défaut est l'hypothèse de l'équipe.

<!-- exemple: reglages -->
```json
{
  "tokenLifeMs": 300000,
  "sessionLimits": {},
  "stakeFunding": "SINGLE_REAL_BALANCE",
  "unknownDebitRollback": "OK_WITHOUT_MOVEMENT",
  "lateDebit": "REFUSED"
}
```

| Question | Hypothèse (valeur par défaut) | Autre réglage possible | Ce qu'il faut retenir |
| --- | --- | --- | --- |
| **P-1** — limites du joueur (`limits`) | Objet **vide**. Les limites sont appliquées par le portefeuille, qui refuse le débit ; le jeu n'en lit aucun champ | N'importe quel objet JSON | Si Bet360 veut que le jeu applique des limites, c'est un travail nouveau |
| **P-2** — bonus et freebets | **Un seul solde, d'argent réel** ; ni bonus ni freebet | Aucun | Toute autre réponse demande une nouvelle version du contrat du portefeuille |
| **P-3** — débit reçu après son annulation | Annulation d'un débit inconnu : acceptée sans mouvement et **mémorisée** ; le débit qui arrive ensuite est **refusé** (D-051) | Annulation refusée (`DEBIT_NOT_FOUND`) ; débit tardif **appliqué** | **EC-21 reste ouvert.** Avec le réglage « appliqué », Jon Do perd sa mise pour une mise qui n'existe pas : c'est le cas que seul Bet360 peut écarter |

### B.5 Garde-fous : jamais hors développement

La clé qui signe les jetons simulés est **publiée dans le dépôt** : n'importe qui peut fabriquer un jeton « Jon Do ». Un jeton simulé ne doit donc rien valoir ailleurs qu'en développement.

| | |
| --- | --- |
| Identifiant de la clé de développement | `dev-sim-bet360-1` |
| Valeur | `dev-only-not-a-secret:shivala-simulated-bet360-platform:v1` — **ce n'est pas un secret** |

| N° | Verrou |
| --- | --- |
| 1 | Il faut **deux réglages** pour allumer la simulation : `BET360_INTEGRATION_MODE=simulated` **et** `NODE_ENV` valant `development` ou `test`. Variable absente : mode réel. `simulated` ailleurs qu'en développement : **le service refuse de démarrer** |
| 2 | La plateforme simulée **refuse d'être créée** hors développement, hors mode simulé, avec une clé qui n'est pas de développement, ou avec un compte qui n'est pas de démonstration. Elle n'écoute que sur la machine locale |
| 3 | Tout est **reconnaissable** : jeton `shsim1.…`, clé `dev-sim-…`, secret `dev-only-not-a-secret…`, compte `sim-…` |
| 4 | La simulation ne signe qu'avec une clé de développement : un vrai secret collé là par erreur est refusé |
| 5 | Un service en mode réel **refuse tout jeton `shsim1.`** avant tout autre contrôle et lève l'alerte `SIMULATED_TOKEN_PRESENTED` |
| 6 | Hors développement, un service **refuse de démarrer** si l'une de ses clés s'appelle `dev-sim-…` ou si l'un de ses secrets commence par `dev-only-not-a-secret` |
| 7 | Tant que Bet360 n'a pas répondu, la passerelle n'a pas de vérificateur de jeton réel : **en mode réel elle refuse de démarrer** |

Ce que ces verrous ne font pas : protéger contre quelqu'un qui peut changer le code ou les réglages d'un service de production. La relecture humaine avant mise en ligne vérifie `NODE_ENV` et `BET360_INTEGRATION_MODE` de chaque service.

---

## Partie C — Remplacer la simulation

### C.1 Ce qu'il faut obtenir de Bet360

1. **Le jeton de session** (P-4, Q-13) : sa forme, comment le vérifier, sa durée de vie, les six informations du §A.2, et comment la page Bet360 le remet au jeu.
2. **Ce que le jeu doit faire d'une connexion ouverte quand le jeton expire**, et comment un joueur obtient un jeton neuf après une coupure de réseau.
3. **Une garantie contre le va-et-vient entre deux appareils** d'un même compte (§B.1.5).
4. **Les réponses à P-1, P-2 et surtout P-3** (`WALLET-API.md` §10), et à la demande Q-25 (identifiant du mouvement répété dans chaque refus).
5. **Un environnement de test** de Bet360 et un compte d'essai, avec ses clés (P-7, P-11).
6. **Le format réel de l'identifiant d'un joueur** (P-5).

### C.2 Ce qui change chez nous ce jour-là

| Pièce | Changement |
| --- | --- |
| Passerelle : le module qui vérifie un jeton | Réécrit pour le vrai jeton. C'est la **seule** pièce de la passerelle qui change : tout le reste lit une « session vérifiée » |
| Connecteur portefeuille | Pointé vers le portefeuille réel ; ajusté si les réponses à P-1 à P-14 l'exigent |
| Client du jeu | Demande son jeton à la page Bet360 au lieu de `POST /sim/session` |
| Plateforme simulée, portefeuille simulé, Jon Do | Restent pour les essais ; jamais déployés |
| Réglage | `BET360_INTEGRATION_MODE=real` (ou variable absente) partout hors développement |

### C.3 Où est le contrat

| Fichier | Contenu |
| --- | --- |
| `packages/protocol/src/internal/session-admission.ts` | Contrat de production : session vérifiée, règle du §B.1.5, mode d'intégration, reconnaissance de la simulation |
| `packages/protocol/src/internal/simulated/` (`@shivala/protocol/simulated`) | Contrat simulé : jeton, route, compte Jon Do, clé de développement, réglages, garde-fous. Entrée à part : la racine du paquet ne l'exporte pas |
| `packages/protocol/src/internal/gateway-sessions.ts` | « Un compte, une session » entre plusieurs passerelles (D-092, D-095) |

Les exemples JSON et le jeton de référence de ce document sont validés contre le contrat par un essai (`simulated/integration-doc.test.ts`) : un exemple modifié ici sans le contrat, ou l'inverse, fait échouer `npm test`.
