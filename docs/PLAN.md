# Plan de tâches par jalons

Auteur : Awa. Référence : [`SPEC.md`](SPEC.md) (fait foi), [`TEAM.md`](TEAM.md) (circuit d'une tâche), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`CONVENTIONS.md`](CONVENTIONS.md), [`GAME-RULES.md`](GAME-RULES.md).

Ce plan découpe la spécification en tâches courtes. Il ne fixe aucune durée : il fixe un **ordre**, des **propriétaires** et des **critères de validation vérifiables**. Il est tenu à jour par Awa à chaque clôture de jalon.

## 1. Mode d'emploi

### 1.1 Identifiants

`J<jalon>-<initiale><numéro>` : `K` = Koffi, `M` = Mariam, `Y` = Yao, `I` = Inès, `S` = Seydou, `A` = Awa. Exemple : `J2-M3` est la troisième tâche de Mariam au jalon 2. Un identifiant ne change plus une fois publié ; une tâche abandonnée est marquée « retirée », jamais renumérotée.

### 1.2 Circuit (rappel de `TEAM.md`)

1. Le propriétaire lit `JOURNAL.md`, réalise la tâche **dans ses dossiers uniquement**, avec ses tests, et écrit son entrée de journal.
2. Awa relit (tâche de relecture du jalon) : conformité à la spécification et aux conventions ; elle intègre ou renvoie.
3. Seydou vérifie le résultat intégré (tâches `S` du jalon) sans avoir suivi son écriture, et consigne les écarts dans `TEST-REPORT.md`. Il ne corrige pas.
4. Le décideur produit tranche les questions ouvertes du jalon (§10).

### 1.3 Critères communs à toute tâche

Ils ne sont pas répétés dans les fiches ; une tâche qui n'y satisfait pas est renvoyée.

- `npm run typecheck && npm test && npm run lint && npm run build` passent depuis la racine.
- Aucun fichier modifié hors des dossiers du propriétaire (contrôle : `git diff --stat`).
- Tout code qui touche à l'argent ou au tirage a ses tests, dont un test de rejeu pour chaque chemin d'argent.
- Aucun secret, aucune graine, aucun jeton dans le code, les tests ou les journaux.
- Le `README.md` de l'espace de travail et `JOURNAL.md` sont à jour.

### 1.4 Tâches bloquées par une décision produit

Une tâche marquée **« Décision requise : R-x / Q-x »** dépend d'une règle que la spécification ne tranche pas (`GAME-RULES.md` §6.2 pour les `R-`, `JOURNAL.md` pour les `Q-`). Le développeur peut construire tout ce qui ne dépend pas de la règle ; **la règle elle-même n'est ni codée ni testée avant la décision, et la tâche ne peut pas être close sans elle.** Les paramètres chiffrés non décidés (`GAME-RULES.md` §5.2) ne bloquent pas le développement : il utilise les valeurs de test, fictives ; ils bloquent la mise en ligne.

Une mention **« Décision prise : R-x (D-nnn) »** signale une règle tranchée par le décideur produit : elle se code et se teste telle qu'énoncée dans `GAME-RULES.md` §6.2. État au 2026-11-28 : §10.

### 1.5 Environnement des tests

- `npm test` : tests unitaires, déterministes, sans réseau, sans PostgreSQL ni Redis.
- `npm run test:integration` : tests qui demandent PostgreSQL et Redis, dans des fichiers `*.integration.test.ts` (**J2-A1, faite** ; règles : `CONVENTIONS.md` §8). La commande lit `DATABASE_URL` et `REDIS_URL` ; l'infrastructure vient de `npm run dev:infra` (Docker) ou, sans Docker, de `npm run dev:infra:local` (PostgreSQL et Redis locaux jetables). Chaque fichier a sa base migrée et sa base logique Redis. Un agent qui n'a ni l'un ni l'autre l'écrit dans le journal : un test non exécuté n'est jamais déclaré « vérifié ».
- `npm run dev` : lancement complet en une commande, fourni par **J3-A1**.

## 2. Vue d'ensemble et ordre imposé

```mermaid
flowchart LR
    J0[J0 Fondations<br/>fait] --> J1[J1 Contrats<br/>et tirage<br/>fait]
    J1 --> J2[J2 Moteur, mises,<br/>portefeuille simulé, base<br/>relu, clôture proposée]
    J2 --> J3[J3 Passerelle<br/>et bout en bout]
    J1 --> J4a[J4 Client<br/>sur serveur scripté]
    J3 --> J4b[J4 Client<br/>sur pile réelle]
    J4a --> J4b
    J2 --> J6[J6 Back-office et<br/>multi-opérateurs<br/>validé, en construction]
    J3 --> J5[J5 Vérification<br/>complète]
    J4b --> J5
    J6 --> J5
```

Règles d'ordre :

1. **Les contrats avant tout code qui les utilise.** Aucune tâche de J2, J3 ou J4 ne commence avant que le contrat dont elle dépend soit relu et intégré par Awa (J1-A1, J1-Y1, J1-M1, clôturés par J1-A2).
2. **Un changement de contrat après J1** passe par Awa : commit séparé, entrée dans `CHANGELOG.md`, information de tous les utilisateurs du contrat dans le journal.
3. **J4 commence dès la fin de J1**, en parallèle de J2 et J3, contre un serveur scripté (J4-I1 à J4-I5). Seule la validation sur la pile réelle (J4-I6, J4-S1) attend J3.
4. **Au sein d'un jalon**, les tâches de propriétaires différents sont parallélisables sauf dépendance explicite ; les « vagues » de chaque jalon donnent l'ordre.
5. **Un jalon est clos** quand ses tâches `S` sont passées, que les écarts ouverts sont soit corrigés soit acceptés par écrit, et qu'Awa a fait sa relecture de clôture.
6. **Jalon 6 (ajouté le 2026-12-04, D-099, D-100 ; porte franchie le même jour, D-113).** Le back-office et le multi-opérateurs touchent le cœur du jeu. Le dossier `BACKOFFICE.md` est validé et la construction lancée ; **J6 se construit en parallèle de la fin de J3** (le propriétaire veut avancer : la condition « après la clôture de J3 » est levée, ce qui reste de J3 est listé au §8 bis), et **J5 vérifie la version multi-opérateurs, donc passe après J3, J4 et J6** (§8 bis, placé avant le §8 pour suivre l'ordre d'exécution).

---

## 3. Jalon 0 — Fondations (fait)

Structure du dépôt, dix espaces de travail, configuration TypeScript stricte, ESLint, Vitest, conventions, architecture, registre des décisions, règles du jeu, plan, journal. Détail : `JOURNAL.md`, entrée du 2026-11-28. Aucune logique métier.

---

## 4. Jalon 1 — Contrats et bibliothèque de tirage

But : à la fin de J1, tout message, tout appel et tout événement échangé entre deux composants a un type, un schéma de validation et un exemple ; le tirage est implémenté, documenté et recalculé par une seconde implémentation indépendante.

### État au 2026-11-28 (relecture de clôture J1-A2, puis décisions de clôture J1-A3)

| Tâche | Propriétaire | État | Verdict de relecture (détail : `JOURNAL.md`, entrée J1-A2) |
| --- | --- | --- | --- |
| J1-A1 | Awa | **Faite** | Contrats internes complétés à la clôture : `publicConfig` (D-046), route `recentRounds` (D-047) |
| J1-K1 | Koffi | **Faite** | Acceptée |
| J1-K2 | Koffi | **Faite** | Acceptée avec réserves : `FAIRNESS.md` en retard sur les décisions (J1-CK1) ; libellé « manche vérifiée » (J2-K4) |
| J1-K3 | Koffi | **Faite** | Acceptée |
| J1-M1 | Mariam | **Faite** | Acceptée avec réserves : contrat `1.0.0-draft.2` attendu (J1-CM1) |
| J1-M2 | Mariam | **Faite** | Acceptée avec une réserve : jamais exécutée sur l'image PostgreSQL 17 (à faire avec J2-A1) |
| J1-Y1 | Yao | **Faite** | Acceptée avec réserves : protocole version 2 attendu (J1-CY1) ; solde et statuts d'un joueur resté connecté (J2-Y1) |
| J1-S1 | Seydou | **Faite** | T-2 prouvé : 0 écart entre les deux implémentations du tirage |
| J1-S3 | Seydou | **Faite** | RTP conforme sur 2 × 1 000 000 de manches |
| J1-S2 | Seydou | **Faite** | 22 écarts ouverts (EC-21 à EC-42). Chacun a une réponse écrite : `JOURNAL.md`, entrée « Awa — J1-A3 » |
| J1-A2 | Awa | **Faite** | Jalon fusionné dans `main` le 2026-11-28 ; `CHANGELOG.md` et README de `@shivala/protocol` mis à jour en J2-A1 (EC-41, point 6). Constantes `VERSION` et étiquette : à la clôture de J2 |
| J1-CY1, J1-CM1, J1-CK1 | Yao, Mariam, Koffi | **Faites**, intégrées | Protocole version 2, contrat portefeuille `1.0.0-draft.2`, `FAIRNESS.md` aligné |
| J1-A3 | Awa | **Faite** | Décisions produit du 2026-11-28 au soir inscrites (D-054 à D-057), décisions techniques D-058 à D-062, contrats internes complétés, réponse à chaque écart EC-21 à EC-42 |
| J1-CS1 | Seydou | **Faite** | Suite verte (1 585 réussis) ; avis sur la clôture : « oui, sous réserves » ; neuf écarts nouveaux EC-43 à EC-51, chacun avec une réponse (D-063 à D-069) |
| J1-CY2 | Yao | **Faite** | Protocole version 3 ; trois ambiguïtés adressées à Awa, tranchées par D-068 |

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 1 | J1-A1, J1-K1, J1-K2, J1-K3, J1-M2, J1-S1 (écriture), J1-S3 | Oui, toutes entre elles (J1-K2 et J1-S3 démarrent sur l'interface de J1-K1) |
| 2 | J1-Y1, J1-M1 | Oui, entre elles ; **après J1-A1** |
| 3 | J1-S1 (comparaison), J1-S2 | Oui, entre elles ; après J1-K1 et après J1-Y1 + J1-M1 |
| 4 | J1-A2 | Non : clôture |
| 5 | J1-CY1, J1-CM1, J1-CK1 (corrections de relecture) ; J1-A3 (décisions de clôture) | Oui, toutes entre elles ; **avant le démarrage de J2 et de J4** |
| 6 | J1-CY2 (après J1-CY1), J1-CS1 (après l'intégration de J1-A3, J1-CY1, J1-CM1, J1-CK1 ; J1-CY2 peut suivre) | Oui, entre elles ; **avant le démarrage de J2 et de J4** |

### J1-A1 — Types transverses et contrats internes

- **Propriétaire :** Awa. **Dossiers :** `packages/protocol/src/shared/`, `packages/protocol/src/internal/` (dans le dossier de Yao, sur autorisation du décideur produit — D-016), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/GAME-RULES.md`.
- **À produire :**
  - le choix de la bibliothèque de schémas de validation (légère, utilisable dans le navigateur), consigné dans `DECISIONS.md`, ajoutée à `@shivala/protocol` ;
  - les énumérations transverses : `RoundState` (4 états), `BetStatus` (6 statuts), types de mouvement (`DEBIT`, `CREDIT`, `ROLLBACK`), codes d'erreur stables (`INSUFFICIENT_FUNDS`, `BETTING_CLOSED`…), types de base (`AmountXof` entier, `MultiplierCents` entier, identifiants) ;
  - la table des transitions de statut d'une mise et celle des états de manche, sous forme de données typées (pas de logique) ;
  - les événements internes moteur → mises (cycle de manche, décision d'encaissement, invalidation) et mises → moteur (mise acceptée, annulée), avec identifiant d'événement pour la consommation idempotente ; la commande passerelle → moteur (demande d'encaissement) ; l'API HTTP interne passerelle → mises (placer, annuler, état d'un joueur) ;
  - la règle de dérivation déterministe des `txId` ;
  - le protocole de fermeture des mises (qui a le dernier mot, quelle marge de temps) ;
  - le chemin par lequel le moteur reçoit la configuration du jeu et sa position dans la chaîne de graines sans requête SQL (Q-9) ;
  - les clés de `game_config` typées, avec leur schéma ;
  - la confirmation ou le remplacement de D-013, D-014, D-016 dans `DECISIONS.md`.
- **Dépendances :** aucune. **Décision prise (2026-11-28) :** Q-1 — le moteur horodate (D-013) ; Q-2 — Awa écrit `shared/` et `internal/` sur autorisation du décideur (D-016).
- **Validation :**
  - `npm test -w @shivala/protocol` : chaque schéma accepte son exemple valide et refuse au moins un exemple invalide ;
  - un test prouve qu'aucun événement émis avant `CRASHED` n'a de champ `crashPoint` ni `seed` (vérification sur les schémas) ;
  - `ARCHITECTURE.md` §3 ne contient plus de mention « à figer en J1-A1 » ; D-013, D-014 et D-016 ne sont plus « Proposée ».

### J1-Y1 — Messages temps réel et `PROTOCOL.md`

- **Propriétaire :** Yao. **Dossiers :** `packages/protocol/src/client/`, `packages/protocol/src/index.ts`, `docs/PROTOCOL.md`.
- **À produire :** types (unions discriminées sur `type`) et schémas de tous les messages de SPEC §5 ; fonctions `parseClientMessage` / `parseServerMessage` qui renvoient une valeur typée ou une erreur typée ; version du protocole et règle de compatibilité ; `docs/PROTOCOL.md` avec, pour chaque message, champs, sens, moment d'envoi et un exemple JSON. Les messages absents de SPEC §5 mais nécessaires (liste Q-8 du journal : réponse à `bet.cancel`, refus d'encaissement, manche invalidée, battement, erreur générique, éviction de session, historique des manches) sont **proposés** dans une section distincte de `PROTOCOL.md`, marqués « ajout hors SPEC §5, validé par Awa ».
- **Dépendances :** J1-A1. **Décision prise (2026-11-28) :** D-039 — `round.betting` porte, en plus des champs de SPEC §5, `houseEdgeBps` et `maxMultiplierCents` (entiers, mêmes noms que les contrats internes : `roundDrawParametersSchema`) ; `state.sync` et l'historique des manches les portent aussi, pour qu'une manche se revérifie avec ses propres paramètres.
- **Validation :**
  - `npm test -w @shivala/protocol` : un test par message (exemple valide accepté, champ manquant refusé, champ inconnu refusé ou ignoré selon la règle écrite) ;
  - un test extrait tous les blocs JSON de `PROTOCOL.md` et les valide contre les schémas ;
  - `amount` refuse un non-entier, zéro, un négatif, une valeur au-delà de `Number.MAX_SAFE_INTEGER` ; `slot` refuse autre chose que 1 ou 2 ;
  - le paquet n'importe aucun module Node (`node:*`) : il doit fonctionner dans le navigateur.

### J1-M1 — Contrat de l'API portefeuille et `WALLET-API.md`

- **Propriétaire :** Mariam. **Dossiers :** `services/wallet-connector/src/contract/`, `docs/WALLET-API.md`.
- **À produire :** types et schémas des cinq appels de SPEC §6 (requête, réponse, erreurs) ; interface `WalletClient` que le service de mises et la passerelle utiliseront ; règle d'idempotence par `txId` (même `txId` → première réponse) ; format de la signature HMAC des appels (en-têtes, contenu signé, protection contre le rejeu) ; délais d'attente et sémantique d'un délai dépassé (ni succès ni échec) ; `docs/WALLET-API.md`, rédigé pour être remis tel quel à l'équipe du portefeuille Bet360, avec exemples. Les points que SPEC §6 ne précise pas (contenu des « limites », R-9 ; bonus et freebets ; code de réponse d'un `rollback` d'un débit inconnu) sont listés comme questions, pas tranchés.
- **Dépendances :** J1-A1.
- **Validation :**
  - `npm test -w @shivala/wallet-connector` : un test par appel (exemple valide, exemples invalides) ;
  - les blocs JSON de `WALLET-API.md` sont validés contre les schémas par un test ;
  - un test de signature : même requête + même clé → même signature ; un octet modifié → signature refusée (clé de test fictive, générée dans le test).

### J1-M2 — Outil de migration et squelette de `db/`

- **Propriétaire :** Mariam. **Dossiers :** `db/`.
- **À produire :** choix de l'outil de migration (à faire consigner par Awa dans `DECISIONS.md`, D-005) ; commandes `npm run migrate -w @shivala/db` et `npm run migrate:status -w @shivala/db` ; une migration initiale vide ou de contrôle ; règle écrite : une migration appliquée n'est jamais modifiée.
- **Dépendances :** aucune. **Décision prise (2026-11-28) :** `postgres-migrations` 5.3.0 derrière une surcouche ; base en UTF8 exigée (D-005, compléments).
- **Validation :** sur l'infrastructure locale (`npm run dev:infra`), `npm run migrate -w @shivala/db` réussit deux fois de suite (la seconde ne fait rien) ; `migrate:status` liste la migration appliquée. **État au 2026-11-28 :** vérifié par Mariam sur un PostgreSQL 16.15 local, pas sur l'image `postgres:17-alpine` (Docker indisponible) ; à refaire tel qu'écrit avant la clôture de J1 ou, au plus tard, avec J2-A1.

### J1-K1 — Calcul et vérification du point d'arrêt

- **Propriétaire :** Koffi. **Dossiers :** `packages/fairness/`.
- **À produire :** fonctions pures, sans entrée/sortie : empreinte d'une graine (SHA-256), `computeCrashPoint(seed, publicSalt, houseEdgeBps, maxMultiplierCents)` — marge en points de base entiers (300 pour 3 %), plafond en centièmes entiers (unités fixées par D-040, le 2026-11-28 ; la fiche d'origine écrivait `houseEdge, maxMultiplier` sans unité) — selon la formule exacte de SPEC §4 (HMAC-SHA256, 13 caractères hexadécimaux = 52 bits, arrondi inférieur à 2 décimales, plancher 1,00, plafond), résultat en **centièmes entiers** ; `verifyRound(seed, previousSeed, publicSalt, …)` qui redonne le point d'arrêt et contrôle le chaînage. L'arithmétique doit être décrite pas à pas (ordre des opérations, type numérique) pour qu'une autre implémentation donne **exactement** le même résultat. Le code doit s'exécuter dans Node **et dans le navigateur** (page de vérification, J4-I5). Fichier de vecteurs figés `packages/fairness/vectors/*.json` (graine, sel, marge, plafond → point d'arrêt), exporté.
- **Dépendances :** aucune.
- **Validation :**
  - `npm test -w @shivala/fairness` : vecteurs figés, dont les cas limites U = 0, U maximal, brut < 1,00, brut dans [1,00 ; 1,01), plafond atteint ;
  - test de propriété sur 100 000 graines aléatoires à graine fixe : résultat toujours ≥ 100 et ≤ plafond, entier ;
  - sur 1 000 000 de tirages, la fréquence de « point d'arrêt ≥ 2,00x » vaut 0,485 à ± 0,002 près ;
  - aucun import de service ; aucun accès fichier ou réseau.

### J1-K2 — Chaîne de graines et `FAIRNESS.md`

- **Propriétaire :** Koffi. **Dossiers :** `packages/fairness/`, `docs/FAIRNESS.md`.
- **À produire :** génération d'une chaîne de N graines (chaque graine est le SHA-256 de la suivante) à partir d'une graine d'origine de 256 bits fournie par l'appelant ; parcours dans l'ordre inverse de la génération ; accès à la graine d'indice donné sans garder N graines en mémoire (points de reprise) ; proposition chiffrée et justifiée de N (« plusieurs années de manches », clé `seedChainLength`) ; outil en ligne de commande de vérification d'une manche ; `docs/FAIRNESS.md`, lisible par un joueur : ce qui est publié avant, ce qui est révélé après, comment vérifier soi-même, et le chiffre exact de la part des manches à 1,00x (R-5).
- **Dépendances :** J1-K1.
- **Validation :**
  - `npm test -w @shivala/fairness` : sur une chaîne de test de 10 000 graines, `sha256(graine[i])` égale `graine[i-1]` pour tout i ; l'accès par indice redonne la même graine que le parcours ;
  - l'outil de vérification, lancé sur une manche de test, affiche le point d'arrêt attendu et « chaîne valide » ; avec une graine altérée, il échoue avec un code de sortie non nul ;
  - aucune graine d'origine n'est écrite sur disque par les tests ; `git status` reste propre après `npm test`.

### J1-K3 — Courbe du multiplicateur

- **Propriétaire :** Koffi. **Dossiers :** `packages/fairness/` (emplacement proposé : D-017).
- **À produire :** fonctions pures partagées par le moteur et le client : `multiplierAt(elapsedMs, growthRatePerMs)` et son inverse `elapsedMsToReach(multiplierCents, growthRatePerMs)`, avec la règle d'arrondi du multiplicateur d'un encaissement manuel **laissée en paramètre** tant que R-3 n'est pas tranchée.
- **Dépendances :** aucune. **Décision prise (2026-11-28) :** R-3 — arrondi à l'inférieur à deux décimales (D-021) ; le paramètre peut être figé sur cette règle.
- **Validation :** `npm test -w @shivala/fairness` : repères de SPEC §3 retrouvés (2x à 11 552 ms, 10x à 38 376 ms, 100x à 76 753 ms, à ± 1 ms) ; `multiplierAt(0)` = 1,00 ; fonction croissante ; aller-retour `elapsedMsToReach` → `multiplierAt` cohérent au centième.

### J1-S1 — Seconde implémentation indépendante du tirage

- **Propriétaire :** Seydou. **Dossiers :** `tests/`.
- **À produire :** une implémentation du calcul de SPEC §4 écrite **à partir de la spécification seule, sans lire le code de `packages/fairness/src/`**, et quelques vecteurs calculés indépendamment ; puis un test de comparaison avec `@shivala/fairness`. Ouverture de `docs/TEST-REPORT.md` avec la matrice « règle critique de SPEC §8 et test de SPEC §9 → test qui la prouve » (vide au départ).
- **Dépendances :** aucune pour l'écriture ; J1-K1 pour la comparaison.
- **Validation :** `npm test -w @shivala/tests` : résultats identiques aux vecteurs figés de Koffi et sur 1 000 000 de graines pseudo-aléatoires à graine fixe ; tout écart est consigné dans `TEST-REPORT.md` avec la graine en cause. Seydou atteste dans le journal ne pas avoir lu le code de Koffi avant d'écrire le sien.

### J1-S2 — Vérification des contrats

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** tests qui contrôlent, de l'extérieur : chaque message de SPEC §5 et chaque appel de SPEC §6 a un schéma exporté ; aucun message serveur → client antérieur à `round.crashed` ne peut porter le point d'arrêt ou la graine ; chaque demande d'argent porte un identifiant d'idempotence (`requestId` ou `txId`) obligatoire ; relecture critique de `PROTOCOL.md`, `WALLET-API.md`, `FAIRNESS.md` contre SPEC.
- **Dépendances :** J1-A1, J1-Y1, J1-M1, J1-K2.
- **Validation :** `npm test -w @shivala/tests` passe ; `TEST-REPORT.md` liste les écarts entre documents et spécification, chacun avec sa référence de section.

### J1-S3 — Simulateur de RTP, première version

- **Propriétaire :** Seydou. **Dossiers :** `tools/simulation/`.
- **À produire :** outil en ligne de commande qui tire n manches avec `@shivala/fairness` (`--source fairness`) ou avec l'oracle indépendant de `tests/` (`--source reference`, source par défaut de la première version ; dépendance `tools/simulation → tests` autorisée par D-042) sur une chaîne jetable et mesure : RTP pour des stratégies d'encaissement automatique à cible fixe (1,01x ; 2x ; 10x ; 100x), distribution des points d'arrêt, part des manches à 1,00x ; sortie lisible et sortie JSON.
- **Dépendances :** J1-K1 (interface), J1-K2.
- **Validation :** `npm run simulate -w @shivala/simulation -- --rounds 1000000` se termine et affiche, pour chaque cible, un RTP dont l'intervalle de confiance à 99 % contient 97 % (ordre de grandeur sur 1 million de manches : ± 0,3 point à 2x, ± 0,8 point à 10x, ± 2,5 points à 100x ; l'outil calcule et affiche l'intervalle) ; la part mesurée des manches à 1,00x est consignée dans `TEST-REPORT.md` et comparée au chiffre de R-5 (3,96 %, D-023 ; l'ancien « environ 3 % » de la spécification est corrigé).

### J1-A2 — Relecture et clôture de J1

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`.
- **À produire :** relecture de chaque tâche de J1 (spécification, conventions, périmètre des dossiers) ; intégration ou renvoi motivé ; mise à jour de `ARCHITECTURE.md`, `DECISIONS.md`, `GAME-RULES.md`, de ce plan ; version `0.1.0` dans `CHANGELOG.md` ; note de jalon au décideur produit (R-1 à R-4 et R-7 sont tranchées depuis le 2026-11-28 ; restent à rappeler les questions encore ouvertes du §10).
- **Dépendances :** toutes les tâches de J1.
- **Validation :** les trois commandes passent sur `main` ; `TEST-REPORT.md` n'a aucun écart ouvert non attribué ; le journal contient l'entrée de clôture.
- **État au 2026-11-28 : en cours.** Fait : relecture des livrables, décisions D-044 à D-053, note de jalon, version `0.1.0` préparée. Reste, pour clore : les écarts de J1-S2 (attribués ou acceptés par écrit), la réception de J1-CY1, J1-CM1 et J1-CK1, puis la publication de `0.1.0`.

### Corrections issues de la relecture J1-A2 — à faire avant de démarrer J2

Courtes, sans dépendance entre elles, nommées comme les corrections du jalon 5 (`J<jalon>-C<initiale><numéro>`). Chacune change un contrat ou un document que J2 et J4 utilisent dès leur première tâche : c'est pourquoi elles passent avant.

#### J1-CY1 — Protocole version 2 et `PROTOCOL.md` aligné sur les décisions

- **Propriétaire :** Yao. **Dossiers :** `packages/protocol/src/client/`, `packages/protocol/tsconfig.build.json`, `docs/PROTOCOL.md`.
- **À produire :**
  - `round.betting` et les quatre formes de `round` dans `state.sync` portent `publicConfig` (`publicGameConfigSchema` de `src/shared/`, sans le redéfinir) : D-046 ; `PROTOCOL_VERSION` passe à 2 ; exemples, catalogue et liste relue de `secrecy.test.ts` mis à jour ;
  - les paramètres du tirage viennent de `roundDrawParametersSchema.entries` (une seule définition) ; `HISTORY_MAX_ROUNDS` reprend `RECENT_ROUNDS_MAX` ;
  - `PROTOCOL.md` : retrait des mentions « à valider par Awa » (§6, §8) au profit d'un renvoi à D-044 ; §2.2 cite D-045 ; nouveau paragraphe « qui construit chaque message » renvoyant à D-053 et à `ARCHITECTURE.md` §8.8 ; sources de `state.sync` (`PublicRoundSnapshot`, `playerState`) et de `history.rounds` (`recentRounds`, D-047) ; §6.4 corrigé (le « `state.sync` suivant » n'arrive qu'à une reconnexion : renvoyer à J2-Y1) ; §8 mis à jour ;
  - `test-helpers.ts` exclu de la compilation.
- **Dépendances :** décisions D-044 à D-047, D-053 (prises).
- **Validation :** `npm test -w @shivala/protocol` ; les blocs JSON de `PROTOCOL.md` valident ; `round.betting` sans `publicConfig`, ou avec une clé interne (`maxRoundExposure`) dans `publicConfig`, est refusé ; aucun fichier `test-helpers` dans `dist/` après `npm run build`.

#### J1-CM1 — Contrat portefeuille `1.0.0-draft.2`

- **Propriétaire :** Mariam. **Dossiers :** `services/wallet-connector/src/contract/`, `docs/WALLET-API.md`.
- **À produire :**
  - D-049 : les schémas des **réponses** des cinq appels ignorent un champ inconnu (les champs connus restent obligatoires et validés) ; les requêtes restent strictes ; `WALLET-API.md` §2.1 et P-11 réécrits en conséquence, avec la phrase « seul `outcome` porte l'issue » ;
  - D-048 : `playerId` dans la requête `rollback` ; §3.5 et exemple mis à jour ; ajout à SPEC §6 signalé au §11 ;
  - D-051 : `DEBIT_ROLLED_BACK` parmi les refus de `debit` (débit arrivé après son annulation) ; §3.5, §6.1 et P-3 disent ce que le jeu demande (annulation d'un débit inconnu : `OK` sans effet ; débit annulé jamais appliqué) et que la réponse du portefeuille reste attendue ;
  - §11 : renvoi aux décisions D-048 à D-051 à la place de « à relire par l'architecte » ; `WALLET_CONTRACT_VERSION` = `1.0.0-draft.2`.
- **Dépendances :** décisions D-048 à D-051 (prises).
- **Validation :** `npm test -w @shivala/wallet-connector` : une réponse `OK` de chaque appel avec un champ en plus est **acceptée** et le champ absent de la valeur typée ; la même réponse sans un champ attendu est refusée ; une requête avec un champ en plus est refusée ; `rollback` sans `playerId` refusé ; les blocs JSON de `WALLET-API.md` valident.

#### J1-CK1 — `FAIRNESS.md` aligné sur les décisions (EC-17, EC-18, EC-19)

- **Propriétaire :** Koffi. **Dossiers :** `docs/FAIRNESS.md`, `packages/fairness/` (commentaires et README seulement ; **aucun changement de calcul, aucun vecteur modifié**).
- **À produire :**
  - en-tête : SPEC §4 donne la formule ; le §6 de ce document fait foi pour le calcul exact (D-040) ;
  - §2 : la marge et le multiplicateur maximal sont publiés **avec chaque manche**, dans `round.betting` (D-039), et archivés avec elle ; une manche invalidée révèle sa graine par `round.voided` ; la première empreinte doit être publiée **avant** que le sel soit connu (EC-12 ; les modalités restent R-10) ;
  - §5 : où le joueur lit les paramètres de **sa** manche (`round.betting`, puis `history.rounds`) ; une manche ancienne se vérifie avec ses propres valeurs ; `crashPoint` est transmis en centièmes ;
  - §6.1 : la configuration ne contient plus de fraction (`houseEdgeBps`, D-040) ; `houseEdgeToBps` n'est qu'une aide à la saisie ; forme du sel mis en service (D-041) ; même correction dans le commentaire de `houseEdgeToBps` ;
  - §8 : longueur de la chaîne actée (D-043) ; forme du sel (D-041) ;
  - §10 : R-2 et R-4 sont tranchées (D-020, D-022) ; ne garder que ce qui est réellement ouvert.
- **Dépendances :** aucune.
- **Validation :** `npm test -w @shivala/fairness` et la comparaison de Seydou passent sans qu'un vecteur ait changé (`git diff --stat` : aucun fichier de `vectors/`) ; Seydou reporte EC-17, EC-18 et EC-19 comme clos dans `TEST-REPORT.md`.

### Décisions de clôture et suites de la vérification des contrats (J1-A3, J1-CS1, J1-CY2)

#### J1-A3 — Décisions de clôture et réponse aux écarts de J1-S2 (faite le 2026-11-28)

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `README.md`, `CHANGELOG.md`, `packages/protocol/src/shared/`, `packages/protocol/src/internal/`, `packages/protocol/README.md`.
- **Produit :** décisions produit D-054 (emplacement libéré), D-055 (préavis de 24 heures), D-056 (journal public des manches invalidées), D-057 (contrat portefeuille transmis ; comportement en attendant P-3) ; décisions techniques D-058 (ordre d'application des événements du moteur), D-059 (époque du moteur), D-060 (recoupement des décisions, cloisonnement), D-061 (arbitre du plafond par manche), D-062 (précisions) ; contrats correspondants et leurs tests ; `ARCHITECTURE.md` §8.9 ; réponse écrite à chaque écart EC-21 à EC-42 (`JOURNAL.md`).
- **Validation :** les quatre commandes passent, à l'exception des tests de Seydou qui figent des listes de champs et de routes (quatre tests, à réexaminer par lui : J1-CS1).

#### J1-CS1 — Réexamen des tests de contrat après les changements de clôture

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :**
  - relecture, champ par champ, de ce que J1-A2 et J1-A3 ont ajouté aux contrats, puis mise à jour de ses listes figées : `publicConfig` dans `PublicRoundSnapshot` ; `engineEpoch` et `seq` dans les dix événements du moteur ; routes `recentRounds`, `voidedRounds`, `drawParameterSchedule` ; ce que J1-CY1 et J1-CM1 ajoutent de leur côté. Les quatre tests rouges redeviennent verts **par relecture**, pas par copie de la liste ;
  - `event-order.test.ts` : le modèle de l'ancienne règle est remplacé par un contrôle indépendant de la nouvelle (D-058, `ARCHITECTURE.md` §8.9) : invariants O-1 à O-9, table des effets, et les deux scénarios de EC-22 ; le test `it.fails` « EC-22 » devient un test ordinaire ;
  - contrôle, de l'extérieur, des contrats ajoutés : un changement de paramètre du tirage à moins de 24 heures est refusé par le schéma (D-055) ; une entrée du journal des manches invalidées ne peut exister sans graine ni motif (D-056) ; un `CANCELLED` n'occupe pas d'emplacement (D-054) ;
  - `TEST-REPORT.md` : état de EC-21 à EC-42 d'après les réponses du journal (clos, tranché à vérifier, ouvert), sans reprendre le verdict d'Awa sans l'avoir contrôlé.
- **Dépendances :** J1-A3, J1-CY1, J1-CM1, J1-CK1 intégrées.
- **Validation :** `npm test` entièrement vert ; chaque `it.fails` restant porte un écart encore ouvert ; `TEST-REPORT.md` §4.6 à jour.

#### J1-CY2 — `PROTOCOL.md` : corrections issues des écarts de J1-S2

- **Propriétaire :** Yao. **Dossiers :** `docs/PROTOCOL.md`, `packages/protocol/src/client/` (commentaires et exemples seulement ; aucun champ ajouté ni retiré).
- **À produire :**
  - §2.3 : `REQUEST_ID_CONFLICT` ne concerne que `bet.place` (D-062, EC-29) ; portée d'un `requestId` : unique globalement, tiré d'un générateur cryptographique ; `bet.cancel` sans `requestId` est une exception voulue, avec la règle de réponse à un rejeu (D-062, EC-28) ;
  - §2.4 : la liste des messages antérieurs à `round.crashed` cite `history.rounds` et `round.voided`, avec la règle « uniquement des manches dont l'arrêt ou l'invalidation est enregistré, jamais l'identifiant de la manche en cours » (EC-25) ;
  - §5.10 : le refus `WALLET_UNAVAILABLE` ne promet plus « rien ne reste débité » ; il dit que la mise est refusée et que tout prélèvement est annulé (D-057, W-3, EC-21) ;
  - §5.11 : `balance` de `bet.cashed` est le dernier solde rendu par le portefeuille, jamais un solde augmenté du gain ; exemple corrigé (D-062, EC-42) ;
  - `SLOT_TAKEN` : une mise refusée ou annulée libère l'emplacement ; une nouvelle mise demande un nouveau `requestId` (D-054).
- **Dépendances :** J1-CY1.
- **Validation :** `npm test -w @shivala/protocol` ; les tests `it.fails` de Seydou sur EC-25, EC-28, EC-29 deviennent rouges, signal qu'il peut clore ces écarts (J1-CS1 ou J2-S1).

---

## 5. Jalon 2 — Moteur, mises, connecteur avec portefeuille simulé, schéma de base

But : à la fin de J2, une manche complète se déroule entre le moteur, le service de mises, le portefeuille simulé et la base, pilotée par des tests (sans passerelle ni navigateur), et aucune demande d'argent rejouée ne produit un second mouvement.

### État au 2026-11-28 au soir (ouverture du jalon)

Le jalon 1 est fusionné dans `main`. Les réserves 1 à 5 du testeur (`TEST-REPORT.md` §8.3) ont une réponse écrite : D-064 (EC-44), D-065 (EC-43), D-067 (EC-50 b), EC-41 (6) fait, D-068 (ambiguïtés de Yao). **J2-M3 et J2-M4 peuvent démarrer à la vague 2 et à la vague 3.** Deux décisions produit du soir sont inscrites : D-063 (préavis étendu) et D-066 (gain dont le crédit est refusé).

| Tâche | Propriétaire | État | Remarque |
| --- | --- | --- | --- |
| J2-A1 | Awa | **Faite** | `npm run test:integration` : 3 fichiers, 10 tests, exécutés sur PostgreSQL 16.15 et Redis 7.0.15 locaux. Non exécuté sur l'image PostgreSQL 17 (pas de Docker) : voir la fiche |
| J2-M1, J2-M2 | Mariam | **En cours** (vague 1) | Compléments demandés par D-063 à D-067 : « Ajout J2-A1 » dans les fiches. S'ils arrivent après la remise, ils passent dans la tâche suivante de Mariam |
| J2-K1 | Koffi | **En cours** (vague 1) | — |
| J2-K4 | Koffi | **Faite par avance** (pendant la clôture de J1) | Reste EC-51 (fiche) |
| J2-Y1 | Yao | **En cours** (vague 1) | Compléments : « Ajout J2-A1 » dans la fiche |
| J2-M3, J2-K2, J2-K3 | Mariam, Koffi | À faire (vague 2) | Fiches complétées |
| J2-M4, J2-M5 | Mariam | À faire (vague 3) | Fiches complétées |
| J2-S1, J2-S2 | Seydou | À faire (vague 4) | Avant cela : réexamen des six tests de contrat que les décisions d'ouverture font échouer (liste : `JOURNAL.md`, entrée « Awa — J2-A1 ») |
| J2-A2 | Awa | À faire (vague 5) | Fiche complétée |

### État au 2026-11-30 (reprise après la pause ; relecture de la vague 1 terminée, D-070 à D-077)

Le tableau d'ouverture ci-dessus est gardé pour mémoire ; **celui-ci le remplace pour l'état des tâches.** La vague 1 est intégrée sur `j2/integration` et relue ; le travail de Yao J2-Y1b (protocole version 5) y est intégré aussi. **La branche d'intégration ne compile pas en entier** : `services/engine` n'y émet ni `openedAtMs` ni `reason` (réparé par Koffi sur sa branche, pas encore intégré), et 42 tests à listes figées de `tests/src/contracts/` attendent leur auteur. `@shivala/protocol` est vert. Ce qui est dit « sur sa branche » n'a été ni intégré ni relu : c'est ce que le journal et le coordinateur en rapportent, pas un constat d'Awa.

| Tâche | Propriétaire | État | Verdict de relecture et suite |
| --- | --- | --- | --- |
| J2-A1 | Awa | **Faite** | Vérifiée sur la branche intégrée : `npm test` n'exécute aucun fichier `*.integration.test.ts`, `DATABASE_URL` défini ou non ; `npm run test:integration` réexécutée le 2026-11-30 : 9 fichiers, 101 tests réussis (les six fichiers de Mariam compris), sur PostgreSQL 16.15 local lancé avec `track_commit_timestamp = on`. Jamais exécutée sur PostgreSQL 17 ni sous Docker |
| J2-K1 | Koffi | Rendue, intégrée, **acceptée avec réserves** (D-070, D-074) | `openedAtMs` et `reason` : réparés sur sa branche, à intégrer ; doublures de test sous `@shivala/engine/testing` ; règles d'écriture de J2-K3 (fiche) |
| J2-M1 | Mariam | Rendue, intégrée, **acceptée avec réserves** (D-070) | Migration suivante : préavis sur cinq clés, plafond des changements en attente, marque « soumise », garde « gain ≤ exposition » (J2-M3) ; rôles (J2-M5) ; commentaire de `REFUSED` |
| J2-M2 | Mariam | Rendue, intégrée, **acceptée avec réserves** (D-070, D-076) | HTTPS jamais essayé ; EC-50 (a) : condition de mise en ligne ; portefeuille simulé sous une entrée séparée du paquet |
| J2-Y1, J2-Y1b | Yao | Rendues, intégrées, **acceptées avec réserves** : versions 4 et 5 validées (D-071, D-077) | Reste J2-Y2 (fiche) |
| J2-K4 | Koffi | Faite par avance | Reste EC-51 |
| J2-K2 | Koffi | **Faite sur sa branche, non intégrée, non relue** | À vérifier avant intégration (son agent a été arrêté avant son rapport, note de pause) |
| J2-K3 | Koffi | **En cours** | Fiche complétée par « Ajout relecture vague 1 » |
| J2-M3 | Mariam | **En cours, en fin de tâche** (non intégrée) | Fiche complétée par « Ajout relecture vague 1 » et « Ajout D-077 » |
| J2-Y2 | Yao | **À faire** (nouvelle, avant J3-Y2) | Protocole version 6 : `history.rounds`, plafond des changements en attente, textes |
| J2-M4, J2-M5 | Mariam | À faire (vague 3) | Fiches ajustées |
| J2-S1, J2-S2 | Seydou | À faire (vague 4) | Fiches ajustées ; **avant cela**, réexamen des 42 tests de contrat en échec (38 dus aux décisions d'ouverture et aux versions 4 et 5 ; 4 dus à D-071, listés dans l'entrée de journal d'Awa du 2026-11-30) |
| J2-A2 | Awa | À faire (vague 5) | Fiche ajustée ; relit aussi J2-K2 et J2-M3, que cette relecture n'a pas vus |

### État au 2026-12-01 (relecture de clôture J2-A2, D-078 à D-089)

**Ce tableau remplace les deux précédents pour l'état des tâches.** Tout le développement du jalon est intégré sur `j2/integration` et vérifié par le coordinateur : `typecheck`, `lint`, `build` réussis ; `npm test` 2 279 réussis, 6 échecs attendus ; `npm run test:integration` 346 réussis, 4 échecs attendus (PostgreSQL 16.15 et Redis 7.0.15 locaux). **Rien n'a tourné sous Docker ni sur PostgreSQL 17.** Verdicts : D-070 (vague 1) et D-089 (clôture).

| Tâche | Propriétaire | État | Verdict et suite |
| --- | --- | --- | --- |
| J2-A1 | Awa | **Faite** | Critère « PostgreSQL 17 » jamais tenu : reporté en tête de J3-A1, bloque la clôture du jalon 3 (D-089) |
| J2-K1 | Koffi | **Faite**, acceptée avec réserves (D-070) | Réparation `openedAtMs` / `reason` intégrée. Reste : entrée `@shivala/engine/testing` (J3-K2) |
| J2-K2 | Koffi | **Faite**, acceptée avec réserves (D-086, D-089) | Critère de 5 ms redéfini ; cibles identiques : J3-K2 (mesure), J5-S4 |
| J2-K3 | Koffi | **Faite**, acceptée avec réserves (D-086, D-089) | **Une panne réelle du moteur n'est pas reprise (EC-52, EC-53) : J3-K1.** Suites à isoler : J3-CK1 |
| J2-K4 | Koffi | **Faite** par avance | Reste EC-51 (J3-K2) |
| J2-M1, J2-M2 | Mariam | **Faites**, acceptées avec réserves (D-070) | « Ajout J2-A1 » livré (migrations `0007`, `0008`) ; portefeuille simulé sous `@shivala/wallet-connector/simulated`, encore réexporté par l'entrée principale |
| J2-M3 | Mariam | **Faite**, acceptée avec réserves (D-084, D-089) | Marge de W-1 entre répliques ; EC-21 dépend du portefeuille (P-3) |
| J2-M4 | Mariam | **Faite**, acceptée avec réserves (D-084, D-089) | Recoupement au point d'arrêt, crochets d'essai : J3-M1 |
| J2-M5 | Mariam | **Faite**, acceptée avec réserves (D-085, D-089) | Livrée après le passage du testeur : **vérifiée par les seuls essais de son auteure** ; J3-S1 |
| J2-Y1, J2-Y1b | Yao | **Faites**, acceptées (réserves levées par J2-Y2) | — |
| J2-Y2 | Yao | **Faite**, acceptée (D-087) | Protocole version 6 |
| J2-S1, J2-S2 | Seydou | **Faites**, acceptées (D-089) | Avis du testeur : « oui, sous réserves » (`TEST-REPORT.md` §12). Deux `it.fails` passés en `it` par le coordinateur, un troisième rendu vert par cette clôture (EC-41 (6)) : à confirmer par Seydou |
| J2-A2 | Awa | **Faite** (cette relecture) | Avis : clôture proposée, avec les réserves de la note de jalon |

### État des écarts à la clôture (J2-A2)

« Vérifié par le testeur » : par un essai que Seydou a écrit et exécuté. « Affirmé par le développeur » : essais de l'auteur du code seulement.

| Écart | Sujet | État à la clôture | Suite : qui, quand |
| --- | --- | --- | --- |
| EC-12 | Preuve datée que l'empreinte initiale précède le sel | Ouvert | **Décideur produit (R-10)** ; mise en ligne |
| EC-21 | Débit appliqué après son annulation : 5 000 F perdus dans l'essai | **Ouvert, bloque la mise en ligne.** Notre côté (W-1 à W-6) vérifié par le testeur ; le défaut dépend du portefeuille | **Équipe du portefeuille Bet360 (P-3)** ; filet : rapprochement, **J3-M2** (l'écart doit être détecté, nommé, alerté) |
| EC-25 | `history.rounds` ne contient jamais la manche en cours | Clos au schéma ; rien à observer sans passerelle | **J3-S2** (Seydou) |
| EC-27 | Encaissement confirmé jamais vu par le joueur | Contrats faits (versions 4 à 6) ; non vérifiable sans passerelle | **J3-Y2** (Yao), **J3-S1** (Seydou) |
| EC-30 | Décision d'encaissement falsifiée dans le flux | Recoupement de D-060 affirmé par le développeur (essais et mutation de Mariam) ; **non vérifié par le testeur** ; flux non authentifiés | **J3-S2** (injection sur les services réels) ; comptes Redis : **J3-A1** ; complément D-084 point 7 : **J3-M1** |
| EC-22, EC-26, EC-28, EC-31, EC-40 | — | Clos, vérifiés par le testeur à l'exécution (`TEST-REPORT.md` §11.1) | — |
| EC-38, EC-45, EC-47 (a), EC-48, EC-50 (b), EC-50 (c) | — | Clos par les contrats, contrôlés par le testeur sur les schémas. EC-45 : le déclencheur de la base sur les cinq clés a été lu, pas exécuté par lui | EC-45 : **J3-S1** (avec la vérification de J2-M5) |
| EC-32 | Deux moteurs en même temps | Clos pour l'écriture conditionnelle (processus réels). Verrou et secours livrés (J3-K1, 2026-12-01) : affirmé par le développeur, dans un seul processus | **J3-S1** : deux candidats dans deux processus, l'actif tué puis figé ; **J3-K2** : un seul chemin vers le rôle actif (D-094 point 4) |
| EC-33 | Paramètres et invalidations choisis par qui connaît les graines | Préavis sur cinq clés imposé par la base, plafond de quatre changements en attente : affirmé par le développeur. Fréquence des changements : non décidée | **J3-S1** (vérification) ; **décideur produit (Q-19)** |
| EC-34 | Valeur publiée = valeur du tirage | Clos pour le moteur, vérifié par le testeur (4 105 manches). Non comparé : l'archive servie par `recentRounds` | **J3-S1** |
| EC-36 | Une session entre plusieurs passerelles | **Contrat écrit** (J3-A0, D-092), **amendé le 2026-12-02** : compteur perdu → plus jamais deux sessions sans fin (D-095) ; même jeton qui se reconnecte → refusé, son jeton est plus ancien que la session en cours (D-096, **en simulation** : dépend de l'instant d'émission du jeton, à confirmer par Bet360). Reste **ouvert à l'exécution** jusqu'à l'essai à deux passerelles | **J3-Y1**, **J3-Y2** (Yao) ; **J3-S1** (Seydou) ; Bet360 (Q-13) |
| EC-39 | Crédit refusé | Comportement vérifié par le testeur. Qui verse, par quel canal : ouvert | **Décideur produit (Q-23)** ; procédure : **J5-M1** |
| EC-41 (5) | `SPEC.md` sans renvois | Ouvert | **Décideur produit (Q-18)** |
| EC-41 (6) | `CHANGELOG.md` et README du protocole en retard | **Clos par cette clôture** (version 6). Son `it.fails` réussit : à retourner par Seydou | Seydou, tête de **J3-S1** |
| EC-41 (7) | Commentaires de deux alertes | Clos (commentaires de `alerts.ts` : « `seq` is global ») | — |
| EC-43 | `classifyEngineEvent` répond « doublon » sans preuve | Clos pour le service : il applique par `resolveEngineEvent` seule (constaté dans `engine-events.ts`) ; **non vérifié par le testeur** | **J3-S1** (événement étranger à une position appliquée, sur le service réel) ; son `it.fails` sur la fonction de base devient un constat |
| EC-44 | Arrêt entre les deux écritures d'une soumission | Partiel : deux arrêts réels à un instant quelconque (testeur) ; les deux points exacts, par simulation (développeur) | **J3-S1** (arrêts répétés pendant les placements) |
| EC-46 | Préavis vérifiable de l'extérieur | (a) plafond imposé par la base (`0010`) : affirmé par le développeur ; (b), (d), (e), (f) clos ; (c) instant d'annonce non opposable à l'opérateur | (a) **J3-S1** ; (c) **décideur produit (Q-24)** |
| EC-47 (b) | `voidedRounds` accepte une manche en double | **Clos par le contrat** (J3-A0, D-090) : une page refuse un doublon, un ordre non décroissant, plus d'entrées que le total. Son `it.fails` réussit donc : à retourner | Seydou, tête de **J3-S1** |
| EC-49 | Forme du `requestId` | **Clos, risque accepté** (D-087) | Critère ajouté à J4-I2 ; `it.fails` à transformer en constat (Seydou) |
| EC-50 (a) | Refus croisé : 6 000 F restés débités | **Clos par le code** (annulation de sûreté, D-081) ; essai du testeur passé en `it` par le coordinateur | Seydou confirme, tête de **J3-S1** ; **Q-25** décide si la sûreté reste |
| EC-50 (d) | Réponse de session non liée au jeton | Ouvert ; avant mise en ligne. **En simulation**, la passerelle compare le joueur et la devise de la réponse à ceux du jeton signé (D-096) ; avec le vrai jeton, dépend de sa forme | **J3-Y1** (Yao) ; équipe du portefeuille (P-13, Q-13) |
| EC-51 | `verify-round --help` en position de valeur | Ouvert, mineur | **J3-K2** (Koffi), avant J4-I5 |
| **EC-52** | **Moteur tué en `BETTING` ou `RUNNING` : manche jamais invalidée, 30 000 F et 25 000 F restés débités** | **Corrigé par le code** (J3-K1, 2026-12-01) : les deux essais du testeur réussissent tels qu'écrits, passés en `it` par le coordinateur. Relecture : D-094, sans constat bloquant. **Non clos** tant que Seydou ne l'a pas confirmé | Seydou, tête de **J3-S1** (confirmation, puis deux processus réels) ; alerte `ROUND_LEFT_OPEN` : **J3-M1** ; réserves de D-094 : **J3-K2** |
| EC-53 | Moteur tué en `CRASHED` : manche jamais `SETTLED` | **Corrigé par le code** (J3-K1) ; essai du testeur passé en `it` par le coordinateur | Seydou confirme, tête de **J3-S1** |
| EC-54 | Mise refusée `ROUND_NOT_FOUND` à l'instant de l'annonce | **Clos par le code** (attente de 400 ms, D-083) ; essai passé en `it` par le coordinateur | Seydou confirme, tête de **J3-S1** ; mesure par WebSocket (J3-S1) et en charge (J5-S4) |
| EC-55 | Suite d'intégration instable | **Ouvert.** J3-CK1 livrée (2026-12-01) : suites du moteur isolées, seconde passe de 16 essais. Dix exécutions chez Koffi : neuf vertes, une avec un échec de `services/bets/src/event-order.integration.test.ts` (essai sensible au temps). Le contournement du banc n'est pas encore retiré **Mise à jour Seydou, 2026-12-05 (J6, vague 1) :** trois passages complets sous la charge des autres agents (charge 4 à 16 sur 2 processeurs) : **aucun entièrement vert**. Essais du testeur corrigés (sept causes, voir journal) ; passe exclusive verte aux passages 1 et 3. Restent rouges, hors `tests/` : `engine-redis.adapters.suite.ts` « a series of rounds » (Koffi, 30 s dépassées 3 fois sur 3), `db/src/bets.integration.test.ts` « accepts every transition » (Mariam, 1 sur 3 ; 2 sur 3 la veille) ; vus une fois : `placement.integration.test.ts` « activation listener » et `engine-stream.integration.test.ts` (Mariam), `session-registry.integration.test.ts` « COUNTER AND HOLDER LOST » (Yao) | **J3-M1** (Mariam : cet essai) ; Seydou, tête de **J3-S1** (retrait du contournement, dix exécutions) |
| EC-56 | README de `@shivala/protocol` en retard sur J3-A0 | **Corrigé le 2026-12-02** (vingt codes d'alerte, `gateway-sessions.ts`, `internal-auth.ts`, `session-admission.ts`, entrée `simulated`). Son `it.fails` porte aussi « dix-neuf codes » : il reste donc en échec attendu, pour cette seule ligne, jusqu'au passage de Seydou | Seydou confirme et met ses listes à jour, avant la vague 1 |
| EC-57 | Afflux de mises sur des manches inconnues : une mise réelle retardée ou refusée | Ouvert (disponibilité, aucun argent) | **J3-M1** (Mariam : attendre l'événement, borner les attentes) ; **J3-Y1** (Yao : refuser à la passerelle une mise sur une manche qu'elle n'a pas annoncée) |

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 0 | J1-CY1, J1-CM1, J1-CK1, puis J1-CY2 et J1-CS1 (corrections et suites de la clôture de J1, §4) | Oui ; **préalable** : J2-M2 attend J1-CM1, J2-K1 et J2-K3 attendent J1-CY1, **tout J2 attend J1-CS1** (`npm test` doit être vert avant de construire dessus) |
| 1 | J2-A1, J2-M1, J2-M2, J2-K1, J2-K4, J2-Y1 | Oui, toutes entre elles |
| 2 | J2-M3 (après J2-M1, J2-M2), J2-K2 et J2-K3 (après J2-K1) | Oui : Mariam et Koffi en parallèle ; J2-K2 et J2-K3 entre elles aussi |
| 3 | J2-M4 (après J2-M3 et J2-K2 intégrées), J2-M5 (après J2-M1), J2-Y2 (indépendante) | Oui, entre elles |
| 4 | J2-S1, J2-S2 | Oui, entre elles ; après les tâches de développement |
| 5 | J2-A2 | Non : clôture |

Koffi et Mariam ne s'attendent jamais l'un l'autre en J2 : chacun développe contre les contrats de J1-A1 et des doublures en mémoire de l'autre côté. Leur première rencontre réelle est le test d'intégration de J2-S1.

Tâches ajoutées ou modifiées à la clôture de J1 (2026-11-28) : **nouvelles** J2-K4 et J2-Y1 ; **modifiées** J2-A1, J2-M1, J2-M2, J2-M3, J2-M4, J2-K1, J2-K2, J2-K3, J2-S1, J2-A2 (les ajouts sont signalés par « Ajout J1-A2 » dans chaque fiche). Tâches modifiées par les décisions de clôture D-054 à D-062 : J2-M1, J2-M2, J2-M3, J2-M4, J2-M5, J2-K1, J2-K2, J2-K3, J2-Y1, J2-S1, J2-A2 (« Ajout J1-A3 »). Tâches modifiées par les décisions d'ouverture D-063 à D-069 (2026-11-28 au soir) : J2-A1, J2-M1, J2-M2, J2-M3, J2-M4, J2-M5, J2-K2, J2-K3, J2-K4, J2-Y1, J2-S1, J2-A2, et en J3 et J5 : J3-M1, J3-M2, J5-M1 (« Ajout J2-A1 »).

### J2-A1 — Commande de tests d'intégration (faite le 2026-11-28)

- **Propriétaire :** Awa. **Dossiers :** configuration racine (`package.json`, `vitest.config.ts`), `docs/CONVENTIONS.md`.
- **À produire :** `npm run test:integration` (fichiers `*.integration.test.ts`, exclus de `npm test`), qui attend PostgreSQL et Redis de `npm run dev:infra`, applique les migrations sur une base de test et l'isole entre les fichiers ; convention de nommage écrite.
- **Dépendances :** J1-M2.
- **Validation :** avec l'infrastructure lancée, `npm run test:integration` passe (au moins un test de contrôle : connexion PostgreSQL et Redis) ; sans infrastructure, la commande échoue avec un message explicite ; `npm test` n'exécute aucun test d'intégration.
- **Ajout J1-A2.** Le premier test d'intégration rejoue le critère resté ouvert de J1-M2 sur l'image `postgres:17-alpine` : `applyMigrations` deux fois de suite (la seconde ne fait rien), deux lancements simultanés (un seul applique), fichier appliqué modifié (refus). Si Docker manque aussi dans cet environnement, l'écrire : le critère reste ouvert et bloque J2-M1.
- **Réalisé (2026-11-28).** `npm run test:integration` (`vitest.integration.config.ts`, `scripts/integration/`) : lit `DATABASE_URL` et `REDIS_URL` (environnement, puis `.env`) ; contrôle PostgreSQL et Redis avant le premier test et s'arrête avec un message qui nomme ce qui manque ; donne à chaque fichier une base créée vide puis migrée et une base logique Redis vidée ; supprime tout à la fin. `npm run dev:infra:local` (`scripts/dev-infra-local.sh`) démarre un PostgreSQL et un Redis locaux jetables quand Docker est absent. Convention : `CONVENTIONS.md` §8. Tests de contrôle : connexion et isolation (deux fichiers jumeaux qui créent la même table et la même clé), et le critère de J1-M2 (`applyMigrations` deux fois, deux lancements simultanés, fichier appliqué modifié).
- **Validation constatée.** Infrastructure lancée : 3 fichiers, 10 tests réussis. Sans infrastructure : arrêt avant tout test, code de sortie 1, message explicite (essayé : PostgreSQL absent, Redis absent, variables absentes). `npm test` n'exécute aucun fichier d'intégration.
- **Critère resté ouvert.** Docker manque dans l'environnement des agents : le critère de J1-M2 est prouvé sur **PostgreSQL 16.15**, pas sur l'image `postgres:17-alpine`. **Décision d'Awa sur la fiche d'origine :** cela ne bloque plus J2-M1 (les trois comportements sont automatisés et rejoués à chaque exécution) ; l'exécution sur PostgreSQL 17 reste due et **bloque la clôture du jalon 2** (J2-A2), sur la première machine qui a Docker.

### J2-M1 — Schéma de base

- **Propriétaire :** Mariam. **Dossiers :** `db/`.
- **À produire :** migrations créant `rounds`, `bets`, `wallet_tx`, `game_config`, `audit_log` selon SPEC §7 : montants en `BIGINT` avec contrainte > 0 ; unicité sur (`round_id`, `player_id`, `slot`) et sur `request_id` ; `tx_id` unique ; statuts et états contraints aux valeurs des énumérations de J1-A1 ; `crash_point` et `seed` nuls tant que la manche n'est pas arrêtée ; `game_config` et `audit_log` en ajout seul, garanti par la base (droits ou déclencheur) ; jeu de données de développement pour `game_config` avec les **valeurs de test** de `GAME-RULES.md` §5.2, nommées comme telles.
- **Dépendances :** J1-M2, J1-A1. **Décision prise (2026-11-28) :** Q-4 — identité et montants immuables ; statut et compteur d'essais évoluent, chaque changement tracé (D-027). Le schéma prévoit aussi un marqueur de manche invalidée (D-037), et `rounds` archive la marge et le multiplicateur maximal de chaque manche (`houseEdgeBps`, `maxMultiplierCents`, entiers, lus dans `engine.round_opened.config` : D-039). La clé de `game_config` pour la marge est `houseEdgeBps` (300), plus `houseEdge` (D-040). **Ajout J1-A2 :** `rounds` doit pouvoir servir la route `recentRounds` (D-047) : dernières manches dont l'arrêt ou l'invalidation est enregistré, par ordre décroissant, avec `seed_hash`, `seed`, `crash_point`, les deux paramètres de tirage et le marqueur d'invalidation ; prévoir l'index correspondant. `wallet_tx.status` doit distinguer un mouvement abouti, en attente, refusé par le portefeuille, et sans objet (annulation d'un débit que le portefeuille dit ne pas connaître : D-050).
- **Validation (`npm run test:integration`) :** migrations appliquées sur base vide ; insertion d'une seconde mise sur le même (`round_id`, `player_id`, `slot`) refusée ; même `request_id` refusé ; même `tx_id` refusé ; `UPDATE` et `DELETE` sur `game_config` et `audit_log` refusés ; montant nul ou négatif refusé ; une manche sans graine révélée ne sort pas de la requête de l'historique.
- **Ajout J1-A3 (2026-11-28).** (D-054) l'unicité (`round_id`, `player_id`, `slot`) est un index unique **restreint aux lignes dont le statut n'est pas `CANCELLED`** ; plusieurs lignes `CANCELLED` peuvent partager un emplacement. (D-055) `game_config` a `created_at`, fixé par la base ; un déclencheur refuse, pour `houseEdgeBps` et `maxMultiplierCents`, une ligne qui n'est pas la première de sa clé et dont `valid_from < created_at + 24 h` ; pas deux lignes de la même clé au même `valid_from`. (D-056) `rounds` archive `chain_index`, le motif et l'état d'invalidation, et sert la route `voidedRounds` (pages par indice de chaîne décroissant, totaux). (D-058, D-059) une ligne de curseur des événements du moteur (époque, dernier `seq` appliqué) et la mémoire des événements appliqués (`seq`, `eventId`, événement entier pour une anomalie ou un gain en litige). (D-061) compteur d'exposition par manche, mis à jour sous condition. (D-057, D-062) `wallet_tx.status` distingue en plus « issue jamais connue » (débit annulé sans réponse) ; la liste des débits à surveiller est une requête sur ces lignes. **Validation ajoutée :** mise `CANCELLED` puis nouvelle ligne sur le même emplacement acceptée, seconde ligne non `CANCELLED` refusée ; changement de `houseEdgeBps` à 23 h 59 min 59 s refusé, à 24 h accepté, première ligne de la clé acceptée sans préavis ; `created_at` fourni par l'appelant ignoré ; deux incréments simultanés du compteur d'exposition au bord du plafond : un seul passe.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-063) le déclencheur du préavis porte sur les **cinq** clés de `NOTICE_BOUND_GAME_CONFIG_KEYS` (`houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`), liste lue dans `@shivala/protocol` ; les essais « appliqué à la manche suivante » se font sur `minBet`. (D-064) la mise porte la marque « soumise au moteur » avec son instant, pris par la base, et de quoi espacer les réémissions (instant du dernier envoi). (D-065) la mémoire des événements appliqués a une ligne **par position**, clé `seq`, avec au moins `engine_epoch` et `event_id` ; aucune purge. (D-069, EC-46 b) `rounds` archive l'instant d'ouverture de la manche. **Validation ajoutée :** changement de `maxBet` à 23 h 59 min 59 s refusé, à 24 h accepté ; deux lignes de même `seq` dans la mémoire des événements refusées. Si J2-M1 est remise avant d'avoir lu cet ajout, ces points passent dans une migration de J2-M3 (marque, mémoire) et de J2-M5 (déclencheur, instant d'ouverture).

### J2-M2 — Connecteur portefeuille et portefeuille simulé

- **Propriétaire :** Mariam. **Dossiers :** `services/wallet-connector/`.
- **À produire :** client HTTP implémentant `WalletClient` (signature HMAC, délai d'attente sur chaque appel, erreurs typées, mesure du délai des appels) ; portefeuille simulé Fastify implémentant le contrat de J1-M1 : soldes en mémoire, idempotence par `txId`, refus pour solde insuffisant ou joueur bloqué, `session/validate` sur des jetons de test ; **injection de pannes** pilotable par les tests : latence, délai dépassé, erreur 5xx, réponse perdue après effet, indisponibilité totale. **Ajout J1-A2 :** (D-049) le client ignore un champ inconnu d'une réponse, journalise son nom et le compte ; il vérifie que le `txId` renvoyé est celui de la requête ; une réponse `200` illisible rend `UNKNOWN` / `INVALID_RESPONSE` et l'appelant doit pouvoir la distinguer d'un délai dépassé ; pannes à ajouter au simulateur : champ en plus dans une réponse, champ attendu manquant, `txId` renvoyé faux. (D-051) annulation d'un débit inconnu : `OK` sans mouvement par défaut, et un débit qui arrive ensuite avec ce `txId` est refusé `DEBIT_ROLLED_BACK` ; deux réglages pilotés par les tests (réponse `DEBIT_NOT_FOUND` ; débit tardif appliqué). Mémoire des nonces côté simulateur (`REPLAYED_REQUEST`).
- **Dépendances :** J1-M1, **J1-CM1**.
- **Validation (`npm test -w @shivala/wallet-connector`) :** même `txId` envoyé deux fois → un seul mouvement et deux réponses identiques, pour `debit`, `credit` et `rollback` ; débit au-delà du solde refusé ; `rollback` rétablit le solde une seule fois ; requête mal signée refusée ; « réponse perdue après effet » puis rejeu du même `txId` → solde débité une seule fois ; le simulateur refuse de démarrer si `NODE_ENV=production` ; réponse `OK` avec un champ en plus → `OK` ; réponse `OK` sans `balance` → `UNKNOWN` / `INVALID_RESPONSE`, jamais un succès ; débit sans réponse, annulé, puis délivré en retard → refusé, solde intact (mode par défaut) ; même scénario en mode « débit tardif appliqué » → le solde du simulateur est débité (ce mode sert aux tests de rapprochement) ; même nonce deux fois → `REPLAYED_REQUEST`.
- **Ajout J1-A3 (2026-11-28).** (D-057) le simulateur sait **retenir une requête de débit et la délivrer après l'annulation**, dans chacun de ses modes ; le client garantit qu'une tentative dont le délai est dépassé est terminée de son côté (connexion fermée) avant de rendre `UNKNOWN`, pour que l'appelant puisse respecter W-2. (EC-31) la comparaison du `txId` et de l'`originalTxId` de la réponse à ceux de la requête, déjà demandée, est le critère de clôture de cet écart. (EC-37) la mémoire des nonces du simulateur dépasse la fenêtre de validité : un nonce est retenu au moins 90 s après sa première réception ; `WALLET-API.md` §7.3 est précisé à la prochaine version du contrat. **Validation ajoutée :** débit retenu, annulation `OK`, débit délivré → refusé `DEBIT_ROLLED_BACK`, solde intact ; requête rejouée 59 s après sa première réception avec le même nonce → `REPLAYED_REQUEST`.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-067, EC-50) le portefeuille simulé sait **rejouer une requête déjà reçue** (la seconde copie est rejetée `REPLAYED_REQUEST` alors que la première est appliquée) et **croiser deux réponses** ; le client recoupe le code d'un `ERROR` avec son statut HTTP (EC-50 c). **Validation ajoutée :** débit appliqué dont l'appelant ne reçoit que le rejet `REPLAYED_REQUEST` → l'issue rendue est `ERROR`, et une annulation envoyée ensuite rétablit le solde une seule fois.

### J2-M3 — Placement et annulation des mises

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`.
- **À produire :** logique de placement : validation (manche en `BETTING`, emplacement 1 ou 2, mise minimale et maximale, plafond d'exposition de la manche), enregistrement `PENDING`, débit, passage à `ACTIVE` seulement après débit réussi **et** prise en compte par le moteur (protocole de fermeture de J1-A1) ; sinon refus et `rollback` ; annulation pendant `BETTING` avec `rollback` ; idempotence par `requestId` ; `txId` déterministes ; émission des événements « mise acceptée / annulée » vers le moteur ; reprise après redémarrage des mises restées `PENDING`. **Ajout J1-A2 :** la correspondance des issues du portefeuille vers les codes du joueur est une **table de données** conforme à D-050, pas des conditions dispersées ; la réponse à `bet.place` et à `bet.cancel` est la valeur de retour de la logique (future réponse HTTP), **jamais** une publication `bet.accepted` sur la diffusion (D-053) ; seul `feed.bet` est publié.
- **Dépendances :** J2-M1, J2-M2, J1-A1. **Décision prise (2026-11-28) :** Q-10 — le plus petit de `maxPayoutPerBet`, `amount × multiplicateur maximal` et `amount × cible` (D-031).
- **Validation (`npm test -w @shivala/bets`, portefeuille simulé et moteur doublé) :** même `bet.place` deux fois → une mise, un débit, même réponse ; débit refusé → aucune mise `ACTIVE` ; portefeuille muet jusqu'à la fermeture → mise refusée et `rollback` émis (SPEC §6) ; mise hors `BETTING` refusée avec `BETTING_CLOSED` ; troisième mise ou emplacement déjà pris refusé ; montant hors bornes refusé ; plafond de manche atteint → nouvelle mise refusée ; annulation → `CANCELLED` et solde rétabli, rejouée → aucun second `rollback` ; un test par ligne `debit` et `rollback` de la table D-050 (dont `PLAYER_NOT_FOUND` → `INTERNAL_ERROR` et alerte ; `rollback` refusé `DEBIT_NOT_FOUND` après un débit sans issue → rien à annuler, mise marquée pour le rapprochement).
- **Ajout J1-A3 (2026-11-28).** (D-054) une mise `CANCELLED` libère son emplacement ; la nouvelle mise est neuve (`requestId`, `betId`, `txId`) et n'attend pas la fin de l'annulation précédente. (D-057) règles W-1 à W-6 : aucun débit après la fermeture ni après l'envoi de l'annulation ; annulation envoyée après la fin locale de la tentative de débit ; refus immédiat au joueur ; alerte `DEBIT_CANCELLED_UNRESOLVED` et ligne `audit_log` à chaque cas. (D-058, O-7) soumettre une mise au moteur et appliquer `engine.round_started` ou `engine.round_voided` se font sous le même verrou. (D-061) plafond par manche par mise à jour conditionnelle du compteur. (D-062) annulation rejouée après un succès : même réponse `ACCEPTED`, aucune seconde annulation ; `requestId` déjà utilisé par un autre joueur : `REQUEST_ID_CONFLICT`, sans rien révéler. **Validation ajoutée :** les cinq cas de D-054 ; débit retenu par le simulateur jusqu'après la fermeture → aucune nouvelle tentative, annulation envoyée après la fin du délai du débit, alerte levée, mise sur la liste à surveiller ; 50 placements simultanés au bord du plafond sur deux instances → total jamais dépassé.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-064, réserve 1 levée) soumission en deux écritures dans l'ordre fixé : marque en base sous le verrou de la manche (S-1), puis `bets.bet_placed` (S-2) ; réémission au démarrage et toutes les `resubmitAfterMs` tant que `owesBetPlacedEvent` est vrai (S-4) ; alerte `BET_SUBMISSION_UNANSWERED` (S-7) ; les deux seuils sont fixés ici et consignés dans `ARCHITECTURE.md` §8.9. (D-067, réserve 3 levée) un débit rejeté (`ERROR`) se traite comme une issue inconnue : refus `INTERNAL_ERROR`, plus aucun débit, annulation envoyée et rejouée ; la table de données de D-050 suit `ROLLBACK_DUTY_BY_DEBIT_OUTCOME`. (D-068) l'état d'un joueur rend ses mises des **deux manches les plus récentes** enregistrées, quel que soit leur état. **Validation ajoutée :** arrêt simulé entre S-1 et S-2 puis redémarrage → l'événement est écrit ; mises ouvertes : la mise joue ; mises fermées : refusée par le moteur doublé, `CANCELLED`, solde rétabli ; aucun `bets.bet_placed` sans marque validée (ordre observé sur la base et le flux) ; un test par issue de débit (`OK`, `REFUSED`, `ERROR`, `UNKNOWN`) ; débit appliqué puis rejeté `REPLAYED_REQUEST` → annulation, solde rétabli, alerte `DEBIT_CANCELLED_UNRESOLVED`.
- **Ajout relecture vague 1 (2026-11-28, D-070 à D-076).** (D-070) la transaction qui insère une mise ne contient ni appel au portefeuille ni attente (elle tient le verrou d'exposition de la manche) ; `ROUND_EXPOSURE_EXCEEDED` et `SLOT_TAKEN` se lisent sur le **nom** de la contrainte ; test du miroir : listes `DB_*` de `@shivala/db` égales à celles de `@shivala/protocol` (statuts de `wallet_tx` compris) ; statut de `wallet_tx` par issue selon D-070 point 6 (`ERROR` sur un débit → `UNRESOLVED`, jamais `REFUSED`), un test par couple type × issue. **Migration de cette tâche :** marque « soumise » (D-064), que la base refuse de poser si le débit de la mise n'est pas `SUCCEEDED` ; déclencheur du préavis étendu aux **cinq** clés et plafond de quatre changements en attente par clé (D-071) ; contrainte « gain ≤ exposition » sur `bets`. (D-071) `rounds.opened_at` et `closes_at` sont ceux de `engine.round_opened`, au millième. (D-074) une seconde réponse de refus du moteur pour une même mise arrive avec le même `eventId` à un autre `seq` : aucune unicité sur `event_id`. (D-076) un débit `REFUSED` ne déclenche pas d'annulation en J2 ; garder le test `OPEN GAP EC-50 (a)`.
- **Ajout D-077 (2026-11-30).** L'état d'un joueur est rendu **manche la plus récente d'abord** (`rounds.chain_index` décroissant), puis par emplacement croissant : c'est le seul changement à reprendre si l'état d'un joueur est déjà écrit dans cette tâche (le schéma refuse deux manches entrelacées). `betViewSchema` et les réponses de `placeBet` et `cancelBet` ne changent pas. Corriger le commentaire de `REFUSED` dans `db/src/schema.ts` (D-070 point 6 ; la migration `0004`, déjà appliquée, ne se modifie pas : le commentaire juste va dans la migration suivante ou dans `db/README.md`).

### J2-M4 — Encaissements, gains, file des crédits, clôture de manche

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`.
- **À produire :** consommation idempotente des décisions du moteur ; calcul du gain **en un seul endroit**, en entiers ; écriture `wallet_tx` puis crédit ; file BullMQ des crédits à retenter jusqu'au succès, reconstruite depuis `wallet_tx` si Redis l'a perdue ; alerte au-delà de `creditAlertAfterMs` (valeur à proposer) ; **ajout J1-A2 :** alerte **immédiate** quand un crédit ou une annulation reçoit un refus, une requête rejetée ou une réponse illisible (D-049, D-050), sans arrêter les rejeux ; publication de `bet.cashed` et `feed.cashout` par la diffusion (D-053) ; choix écrit du mode de consommation du flux du moteur par un service répliqué (`ARCHITECTURE.md` §8.2) ; à l'arrêt : mises encore actives → `LOST`, persistance de la manche (`crash_point`, `seed`) ; manche invalidée : mises actives → `REFUNDED` avec `rollback`, encaissements confirmés conservés ; passage à `SETTLED`.
- **Dépendances :** J2-M3, J1-A1. **Décision prise (2026-11-28) :** R-3 — gain arrondi à l'inférieur au franc (D-021) ; R-7 — `SETTLED` dès que les crédits sont enregistrés dans `wallet_tx` (D-025) ; Q-11 — exactement le plafond (D-032).
- **Validation (`npm test -w @shivala/bets` et `npm run test:integration`) :** même décision d'encaissement consommée deux fois → un seul crédit ; crédit en échec dix fois puis succès → gain versé une fois, `attempts` = 11 ; portefeuille indisponible pendant toute la manche → aucun gain perdu une fois revenu ; file vidée de force → reconstruite depuis `wallet_tx` ; manche invalidée en `RUNNING` → encaissées intactes, actives remboursées une fois ; invalidée en `BETTING` → toutes remboursées ; `crash_point` absent de la base avant l'événement d'arrêt (contrôle SQL pendant une manche de test) ; crédit refusé `DEBIT_NOT_FOUND` → alerte levée au premier refus, mise toujours `CASHED`, ligne `wallet_tx` non aboutie ; crédit dont la réponse porte un champ inconnu → abouti, aucun rejeu.
- **Ajout J1-A3 (2026-11-28).** (D-058, D-059) les événements du moteur sont appliqués selon `classifyEngineEvent` et `ENGINE_EVENT_BET_EFFECTS` de `@shivala/protocol`, et selon rien d'autre : curseur en base, avancé dans la transaction de l'effet ; invariants O-1 à O-9 et E-5 ; le « choix écrit du mode de consommation » demandé plus haut n'est plus qu'un choix de performance, à consigner dans `ARCHITECTURE.md` §8.9 avec le seuil de `ENGINE_EVENT_GAP`. (D-060) recoupement de chaque décision d'encaissement avant tout mouvement ; gain en litige et alerte `ENGINE_DECISION_REJECTED` sinon. (D-056) alerte `ROUND_VOIDED` et ligne `audit_log` à chaque invalidation. (D-062) un crédit **refusé** n'est plus rejoué (statut « refusé », alerte `WALLET_MOVEMENT_REFUSED`) ; un crédit sans réponse ou illisible l'est toujours ; `balance` de `bet.cashed` est le dernier solde rendu par le portefeuille. `bets.round_closed` n'est écrit que lorsqu'aucune mise de la manche n'est `PENDING`. **Validation ajoutée :** `engine.round_crashed` livré avant `engine.cashout_decided` → mise `CASHED`, un crédit ; `engine.round_started` livré avant `engine.bet_registered` → mise `ACTIVE`, aucune annulation ; mêmes événements livrés à deux instances dans des ordres différents → un seul effet chacun ; événement d'une époque destituée → aucun effet, alerte ; décision `AUTO` à un multiplicateur différent de la cible, ou au-dessus du multiplicateur maximal, ou pour un autre joueur → aucun crédit, alerte.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-065, réserve 2 levée) le service applique par **`resolveEngineEvent`**, avec l'enregistrement de la position lu dans la transaction, et jamais par `classifyEngineEvent` seule ; il écrit une ligne par position appliquée ; un `CONFLICT` est conservé en entier, signalé une fois, non acquitté, et n'arrête pas les positions suivantes. (D-066) crédit refusé : entrée dans l'état des gains à verser avec son échéance (refus + 24 h, horloge de la base), alertes `WALLET_MOVEMENT_REFUSED` et `CREDIT_REFUSED_PAYOUT_DUE` (contenu : `refusedCreditSchema`), alerte `REFUSED_CREDIT_PAYOUT_OVERDUE` à l'échéance, inscription du versement par ajout, aucun second crédit ; la migration nécessaire fait partie de cette tâche. **Validation ajoutée :** relivraison d'un événement appliqué → acquittée, aucun effet ; autre événement à la même position (même époque, autre `eventId`) → aucun effet, conservé, alerte `ENGINE_SEQUENCE_CONFLICT`, les positions suivantes s'appliquent ; crédit refusé `DEBIT_NOT_FOUND` → une entrée due valide pour `refusedCreditsReportSchema`, deux alertes, aucun rejeu ; horloge de base avancée de 24 h → alerte de retard ; versement inscrit → l'entrée sort de la liste.
- **Ajout relecture vague 1 (2026-11-28, D-070 à D-076).** (D-070) le passage d'une mise à `CASHED` et l'insertion de sa ligne de crédit sont dans **la même transaction** (la base ne l'impose pas) ; l'essai est écrit : arrêt simulé entre les deux → ni mise `CASHED` sans crédit, ni crédit sans mise `CASHED`. Le compteur `attempts` est incrémenté **avant** l'envoi de chaque requête, jamais après. Un crédit ou une annulation rejetés (`ERROR`) restent `PENDING` et sont rejoués avec alerte immédiate ; seul `REFUSED` est définitif. (D-071) en appliquant `engine.round_opened` : archivage de `openedAtMs` tel quel, et recoupement des cinq clés liées de `config` avec `game_config` à cet instant (`mayRoundUseNoticeBoundChange`) ; valeur en avance → alerte `DRAW_PARAMETER_NOTICE_VIOLATED`, la manche n'est pas arrêtée. (D-074) `bets.round_closed` d'une manche invalidée n'attend pas `SETTLED` de l'état public, qui est déjà écrit. Publication de `balance.updated` à chaque réponse `OK` d'un crédit ou d'une annulation (protocole 4), validé par `parseServerMessage` avant émission. **Validation ajoutée :** `engine.round_opened` portant une valeur liée dont l'entrée en vigueur est postérieure à `openedAtMs` → alerte, manche archivée ; transaction d'application d'un événement interrompue → curseur et effet tous deux absents.
- **Ajout D-077 (2026-11-30).** Le protocole est en version 5 : `balance.updated` et `bet.cashed` se valident contre `serverMessageSchema` de cette version (forme inchangée depuis la version 4). Dépend de J2-K2 **intégrée** : tant que l'arbitrage des encaissements n'est pas sur la branche d'intégration, les essais d'encaissement de cette tâche tournent sur un moteur doublé seulement, et la fiche n'est pas close.

### J2-M5 — Configuration du jeu et journal d'audit

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`, `db/`.
- **À produire :** lecture typée et validée de `game_config` (dernière ligne valide par clé) ; refus de démarrer hors développement si un paramètre de `GAME-RULES.md` §5.2 manque ; un changement ne s'applique qu'à la manche suivante ; diffusion de la configuration de la manche au moteur par le chemin fixé en J1-A1 ; écriture dans `audit_log` de tout changement de configuration.
- **Dépendances :** J2-M1, J1-A1.
- **Validation :** paramètre manquant avec `NODE_ENV=production` → arrêt avec message nommant la clé ; changement inséré pendant une manche → la manche en cours garde l'ancienne valeur, la suivante prend la nouvelle ; chaque changement a sa ligne `audit_log`.
- **Ajout J1-A3 (2026-11-28).** (D-055) le service recontrôle le préavis de 24 heures sur chaque ligne de `houseEdgeBps` et `maxMultiplierCents` avant de l'appliquer, avec l'horloge de la base ; une ligne non conforme n'est jamais appliquée (alerte `DRAW_PARAMETER_NOTICE_VIOLATED`, valeur précédente conservée) ; il publie une nouvelle configuration au moteur à l'instant d'entrée en vigueur ; il sait rendre les valeurs en vigueur et les changements annoncés (future route `drawParameterSchedule`, J3-M1), chaque réponse validée par `drawParameterScheduleResponseSchema`. **Validation ajoutée :** changement annoncé, non encore en vigueur → les manches créées gardent l'ancienne valeur et le changement figure comme « à venir » ; à l'instant d'entrée en vigueur (horloge simulée) → la manche suivante prend la nouvelle valeur ; ligne insérée en contournant le déclencheur avec un préavis de 1 h → jamais appliquée, alerte. L'essai « changement inséré pendant une manche » de la fiche se fait sur une clé sans préavis.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-063) le recontrôle du préavis et la publication à l'instant d'entrée en vigueur portent sur les cinq clés liées ; la réponse de la future route `drawParameterSchedule` porte `currentLimits` et les changements des cinq clés, les changements en attente d'abord (EC-46 a) ; une configuration complète incohérente (`maxBet > maxPayoutPerBet` à un instant futur) n'est pas publiée. (D-069, EC-46 c, f) chaque insertion a sa ligne `audit_log` ; le service ne publie une valeur liée qu'à son entrée en vigueur. **Validation ajoutée :** changement de `maxPayoutPerBet` annoncé → inchangé pendant 24 h, appliqué ensuite ; l'essai « changement inséré pendant une manche » se fait sur `minBet`.
- **Ajout relecture vague 1 (2026-11-28, D-070 à D-076).** (D-072) recontrôle du préavis avec l'instant de validation de la ligne (`pg_xact_commit_timestamp(xmin)`, `isAnnouncementCommittedPromptly`) ; hors développement, refus de démarrer sans `track_commit_timestamp = on`. **Le verdict de ce recontrôle est rendu une fois, à la première lecture de la ligne encore en attente, et enregistré en ajout seul** (PostgreSQL purge les horodatages de validation des anciennes transactions) : une ligne acceptée n'est jamais écartée plus tard parce que son horodatage a disparu ; essai « horodatage absent, verdict enregistré » → la valeur reste appliquée après redémarrage. (D-071) une nouvelle valeur liée n'est remise au moteur qu'à `effectiveAtMs` + 5 s de l'horloge de la base (`earliestPublicationToEngineAtMs`) ; la réponse de `drawParameterSchedule` contient tous les changements en attente, puis le dernier changement en vigueur de chaque clé, puis les autres ; le plafond de quatre changements en attente par clé est recontrôlé. `parameters.announced` est publié **après** validation de l'insertion. (D-075) migration des rôles de groupe `shivala_owner`, `shivala_bets`, `shivala_config`, `shivala_readonly` et de leurs droits, fonctions de déclencheur `SECURITY DEFINER` à `search_path` fixé ; hors développement, refus de démarrer en super-utilisateur ou en propriétaire des tables. **Validation ajoutée :** ligne insérée dans une transaction gardée ouverte 6 s (contrôle différé forcé tôt) → jamais appliquée, alerte ; cinquième changement en attente d'une clé → refusé par la base ; toute la suite d'intégration du service passe sous le rôle `shivala_bets` ; sous ce rôle, `ALTER TABLE … DISABLE TRIGGER`, `DELETE` et `TRUNCATE` sont refusés par les droits, pas seulement par les déclencheurs.
- **Ajout D-077 (2026-11-30).** `drawParameterSchedule` rend un `currentLimits` cohérent (`maxBet` ≤ `maxPayoutPerBet`), ce que le schéma de la réponse impose désormais : une configuration qui violerait la règle 5 de D-063 à un instant futur est refusée à l'insertion ou jamais publiée, et l'essai le montre. `parameters.announced` (version 5, cinq clés) n'est émis qu'après la validation de l'insertion (D-072). Si le déclencheur du préavis sur cinq clés et le plafond de quatre changements en attente ne sont pas venus avec la migration de J2-M3, ils viennent ici : **la fiche n'est pas close tant que la base n'impose le préavis que sur deux clés**.

### J2-K1 — Machine à états de la manche

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** cycle `BETTING → RUNNING → CRASHED → SETTLED` avec durées configurables, horloge **injectée** (interface `Clock`, monotone) ; à la création de la manche : graine suivante, point d'arrêt tiré par `@shivala/fairness`, gardé dans un objet non sérialisable ; instant d'arrêt calculé par `elapsedMsToReach` ; arrêt d'office au multiplicateur maximal ; émission des événements par des interfaces de sortie (doublures en mémoire dans les tests) ; révélation de la graine à `CRASHED`.
- **Dépendances :** J1-A1, J1-K1, J1-K2, J1-K3, J1-CY1. **Décision prise (2026-11-28) :** R-1 — les mises encore actives sont encaissées d'office au multiplicateur maximal (D-019) ; D-039 — le point d'arrêt est tiré avec `houseEdgeBps` et `maxMultiplierCents` de la configuration de la manche, et ce sont ces valeurs que le moteur publie à l'ouverture des mises et dans l'état public de la manche. **Ajout J1-A2 :** D-046 — le moteur publie aussi la configuration publique de la manche, obtenue par `toPublicGameConfig(config)` et par rien d'autre ; D-053 — les messages `round.*` qu'il émet sont validés contre `serverMessageSchema` (protocole version 2, J1-CY1) ; au chargement, un sel qui ne satisfait pas `publicSaltSchema` est refusé (D-041).
- **Validation (`npm test -w @shivala/engine`, horloge simulée, aucune attente réelle) :** les quatre états se suivent toujours dans l'ordre, sur 10 000 manches simulées ; `BETTING` dure 6 000 ms et `CRASHED` 3 000 ms avec la configuration par défaut ; `JSON.stringify` et `util.inspect` de l'objet manche avant `CRASHED` ne contiennent ni le point d'arrêt ni la graine ; aucun événement émis avant `CRASHED` ne les contient ; `round.crashed` porte le point d'arrêt et la graine, et `verifyRound` les valide avec les paramètres publiés dans le `round.betting` de la même manche (verdict `VERIFIED`, D-052) ; `round.betting` porte `publicConfig` égal à `toPublicGameConfig` de la configuration de la manche ; la règle ESLint `Date.now()` ne signale rien.
- **Ajout J1-A3 (2026-11-28).** (D-062, EC-26) `roundId` et tout identifiant fabriqué par le moteur viennent d'un compteur ou d'un tirage indépendant de la chaîne, jamais de la graine, de son empreinte ni du point d'arrêt ; la manche suivante n'est ni créée, ni écrite, ni annoncée avant la révélation de la graine courante. (EC-34) une seule fonction reçoit la configuration de la manche et rend à la fois le tirage et les valeurs publiées : il n'existe pas de second chemin par lequel une marge ou un plafond atteindrait le tirage. **Validation ajoutée :** sur 10 000 manches, aucun identifiant émis ne contient ni ne se déduit de la graine (contrôle par `auditServerMessages` de `@shivala/tests`) ; aucune empreinte de la manche N+1 n'apparaît avant la graine de la manche N.

### J2-K2 — Arbitrage des encaissements

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** registre en mémoire des mises actives de la manche (alimenté par les événements du service de mises) ; encaissement manuel : heure prise à la réception, avant tout `await`, multiplicateur calculé à cette heure, refus si l'heure est postérieure à l'instant d'arrêt ; encaissement automatique au multiplicateur exact demandé ; encaissement d'office quand `amount × multiplicateur` atteint le gain maximal ; idempotence par `requestId` (même décision rendue) ; refus typés (mise inconnue, déjà encaissée, manche non `RUNNING`).
- **Dépendances :** J2-K1. **Décision prise (2026-11-28) :** R-2 — gagné si point d'arrêt ≥ cible (D-020) ; R-3 — multiplicateur arrondi à l'inférieur à deux décimales (D-021) ; R-4 — manche à 1,00x : tout est perdu, cible minimale 1,01x (D-022).
- **Validation (`npm test -w @shivala/engine`) :** demande reçue 1 ms avant l'instant d'arrêt acceptée, 1 ms après refusée (SPEC §8) ; multiplicateur retenu = `multiplierAt(heure de réception)` ; encaissement automatique à 2,00x décidé à 200 centièmes exactement, même sans connexion du joueur ; même `requestId` deux fois → une décision ; gain maximal atteint → décision d'office émise une fois ; 10 000 mises actives : traitement d'un battement d'horloge sans dépasser 5 ms (mesure consignée au journal). **Ajout J1-A2 :** test de propriété sur 100 000 manches et instants de réception aléatoires, fractions de milliseconde comprises : le multiplicateur d'un encaissement manuel accepté n'est jamais supérieur au point d'arrêt de la manche ni à `maxMultiplierCents` (la courbe est en nombres à virgule : `FAIRNESS.md` §7) ; un refus `CASHOUT_TOO_LATE` n'est émis qu'après l'arrêt.
- **Ajout J1-A3 (2026-11-28).** (D-054) le registre est indexé par `betId` et n'impose aucune unicité par joueur et emplacement : après un retrait (`engine.bet_unregistered`), une autre mise du même joueur sur le même emplacement s'inscrit. **Validation ajoutée :** inscription, retrait, nouvelle inscription du même joueur sur le même emplacement dans la même manche → la seconde joue et peut être encaissée.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-064, S-5) un `bets.bet_placed` répété pour une mise qui a déjà sa réponse dans la manche est acquitté **sans seconde réponse**. **Validation ajoutée :** même `bets.bet_placed` lu trois fois → une seule réponse ; lu une première fois après le départ → `engine.bet_refused`, une fois.
- **Ajout relecture vague 1 (2026-11-28, D-074).** Une demande d'encaissement visant une autre manche que la manche courante est refusée `ROUND_NOT_RUNNING` ; comme pour les mises, ce refus n'est pas mémorisé d'une manche à l'autre. Tant que cette tâche n'est pas rendue, la machine n'est branchée sur rien (une mise avec cible irait jusqu'au multiplicateur maximal).

### J2-K3 — Adaptateurs Redis du moteur

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** publication Pub/Sub des événements de manche et du battement (toutes les 1 000 ms, heure serveur) ; écriture et lecture des flux durables moteur ↔ mises avec accusé de réception ; réception de la commande d'encaissement ; état public de la manche dans Redis (identifiant, état, heures, paramètres du tirage, `publicConfig` : D-039, D-046) ; publication de `bet.cashout_rejected` au seul joueur concerné (D-053) ; aucune autre entrée/sortie (pas de SQL, pas de portefeuille).
- **Dépendances :** J2-K1, J1-A1.
- **Validation (`npm run test:integration`) :** pendant une manche de test, un balayage de toutes les clés, de tous les flux et de tous les messages Redis ne trouve ni le point d'arrêt ni la graine avant `CRASHED` ; un consommateur arrêté puis relancé reçoit tous les événements durables manqués, une seule fois chacun après déduplication ; le battement part à 1 000 ms ± 50 ms.
- **Ajout J1-A3 (2026-11-28).** (D-058, D-059) chaque événement porte `engineEpoch` et `seq` ; l'écriture d'un événement est **une opération atomique** qui vérifie l'époque (`REDIS_KEYS.engineEpoch`) et le curseur (`REDIS_KEYS.engineEventCursor` à `seq − 1`), ajoute au flux et avance le curseur ; même condition d'époque pour le curseur de chaîne et l'état public ; curseur absent alors que des manches existent → le moteur ne démarre pas. La prise du verrou et l'incrément de l'époque restent en J3-K1 : en J2 l'époque est fournie au démarrage. **Validation ajoutée :** les `seq` d'une suite de manches sont 1, 2, 3… sans trou ni doublon ; après changement de l'époque dans Redis, toute écriture de l'ancien moteur échoue et rien n'apparaît dans le flux ; un moteur relancé continue à `lastSeq + 1`.
- **Ajout J2-A1 (2026-11-28 au soir).** Les essais d'intégration suivent `CONVENTIONS.md` §8 : fichiers `*.integration.test.ts`, `REDIS_URL` lu dans l'environnement (base logique propre au fichier). (D-064, S-5) un `bets.bet_placed` lu hors de `BETTING` ou pour une autre manche que la manche courante reçoit `engine.bet_refused`.
- **Ajout relecture vague 1 (2026-11-28, D-071, D-074).** (1) **Une écriture qui échoue arrête le moteur.** La machine change d'état avant d'écrire ses sorties : si l'adaptateur ne peut pas écrire un événement durable, le processus s'arrête sans rien émettre d'autre, et la manche est invalidée par la reprise ; il ne continue jamais avec un état que le flux ne reflète pas. (2) **Le durable d'abord :** pour une même transition, l'événement durable est acquis dans Redis avant l'état public et la diffusion ; `round.crashed` ne part pas si `engine.round_crashed` n'est pas écrit. (3) `openedAtMs` : un seul nombre pour `engine.round_opened`, l'état public et `round.betting` (D-071) ; `reason` dans `round.voided`. (4) Doublures de test déplacées sous l'entrée `@shivala/engine/testing`. (5) État public d'une manche invalidée : variante `SETTLED` avec `voided: true` dès l'invalidation, réécrite à `engine.round_settled` (D-074). **Validation ajoutée :** adaptateur dont l'écriture échoue au milieu d'une transition → arrêt, aucune sortie postérieure, aucun message de diffusion sans son événement durable.

### J2-K4 — Verdict de vérification d'une manche (EC-20)

- **Propriétaire :** Koffi. **Dossiers :** `packages/fairness/`, `docs/FAIRNESS.md`. **Nouvelle tâche (J1-A2).**
- **À produire :** D-052. `verifyRound` rend en plus un verdict à trois valeurs (`VERIFIED`, `CHAIN_ONLY`, `FAILED`) ; `valid` garde son sens et sa documentation dit qu'il ne signifie pas « vérifiée ». Outil `verify-round` : sans `--crash-point`, libellé « chaînage vérifié ; point d'arrêt recalculé, non comparé » et code de sortie 3 ; dans tous les cas, rappel des paramètres utilisés (sel, marge, multiplicateur maximal). `FAIRNESS.md` §5.1 et README du paquet mis à jour. Aucun changement du calcul ni des vecteurs.
- **Dépendances :** aucune. À rendre avant J4-I5 (page de vérification).
- **Validation (`npm test -w @shivala/fairness`) :** l'essai de `TEST-REPORT.md` EC-20 (graines de l'exemple, marge 500, sans `--crash-point`) n'affiche plus « manche vérifiée » et sort avec le code 3 ; avec `--crash-point 24.51` et la bonne marge : « manche vérifiée », code 0 ; avec la marge fausse : échec, code 1 ; la comparaison de Seydou sur `valid` passe sans modification.
- **Ajout J2-A1 (2026-11-28 au soir).** Tâche rendue pendant la clôture de J1. **Reste EC-51** : `-h` ou `--help` en position de **valeur** d'une option ne doit ni afficher l'aide ni rendre le code 0 ; la fonction d'entrée de l'outil est exportée pour être testée. À livrer avant J4-I5.

### J2-Y1 — Solde et statuts d'un joueur resté connecté ; codes de fermeture

- **Propriétaire :** Yao. **Dossiers :** `packages/protocol/src/client/`, `docs/PROTOCOL.md`. **Nouvelle tâche (J1-A2).**
- **À produire :** une **proposition**, validée par Awa avant d'entrer dans le protocole (même circuit que D-029), pour qu'un joueur resté connecté apprenne, sans se reconnecter : son solde après un crédit abouti ou un remboursement ; le statut `REFUNDED` de ses mises après `round.voided`. Contraintes : aucun appel supplémentaire au portefeuille (le solde est celui que rendent `credit` et `rollback`) ; aucun champ capable de porter le point d'arrêt avant l'arrêt ; perte tolérée (diffusion), rattrapée par `state.sync`. Dans la même proposition : la liste des codes de fermeture WebSocket décidés par la passerelle (jeton refusé, limite de débit, client lent, version de protocole) à côté de 4001.
- **Dépendances :** J1-CY1. À rendre avant J3-Y2 et J4-I4.
- **Validation :** proposition écrite dans `PROTOCOL.md`, marquée « proposition » ; schémas, exemples et tests comme pour J1-Y1 ; relecture d'Awa consignée dans `DECISIONS.md`.
- **Ajout J1-A3 (2026-11-28).** La proposition couvre aussi, sur les sources écrites dans `src/internal/` : (D-055) comment le client reçoit les valeurs en vigueur et les changements annoncés des paramètres du tirage (`drawParameterSchedule`) ; (D-056) comment il consulte le journal des manches invalidées par pages (`voidedRounds`), et l'ajout de `reason` et `voidedInState` à `round.voided` ; (D-054, D-062, EC-27) `state.sync` porte les mises qui occupent un emplacement dans la manche en cours et dans la dernière manche terminée ; un joueur resté connecté qui n'a pas reçu `bet.cashed` ne voit pas sa mise « perdue » à `round.crashed` : il reçoit ou peut demander son résultat personnel sans se reconnecter ; (EC-38) le schéma de `state.sync` refuse les états impossibles (mise `LOST` ou `REFUNDED` dans une manche `RUNNING`, mise d'une autre manche que les deux admises). Tout nouveau message est relu pour le secret du point d'arrêt avant validation. **À rendre avant J3-M1** (qui sert ces routes) en plus de J3-Y2 et J4-I4.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-068) `bet.cancelled` et `bet.cancel_rejected` sans `requestId` : confirmé ; contrôles de `state.sync` : conservés ; **`previousRoundBets` à réécrire** dans `PROTOCOL.md` §5.12 et dans le commentaire du schéma : `playerState` rend les deux manches les plus récentes, donc `previousRoundBets` n'est plus vide quand `round` est lui-même arrêté. (D-063) la proposition couvre la publication des cinq clés soumises au préavis (`current`, `currentLimits`, changements). (D-069) à proposer aussi : `chainIndex` et instant d'ouverture dans `history.rounds` (EC-46 b, EC-47), forme imposée du `requestId` (EC-49, protocole version 4), borne haute de `growthRatePerMs` (EC-48). La révision correspondante des contrats internes (`drawParameterSchedule`, `archivedRoundViewSchema`) est faite par Awa à la validation (J2-A2).
- **Ajout relecture vague 1 (2026-11-28, D-071, D-073).** La version 4 est validée. Corrections avant J3 : `currentLimits` dans `parameters.schedule`, lien « valeur en vigueur = dernier changement appliqué » sur les cinq clés ; `chainIndex` et `openedAtMs` dans `history.rounds`, ordre strictement décroissant ; `SCHEDULE_MAX_PENDING_CHANGES` remplacé par `NOTICE_BOUND_PENDING_CHANGES_MAX` ; `PROTOCOL.md` §2.2, §5.1, §5.12, §6.8, §6.13, §7.1, §8 (définition de `openedAtMs`, deux manches les plus récentes, `playerState` sans appel au portefeuille, `maxRoundExposure` non vérifiable manche par manche, plus de « proposition »).

### J2-Y2 — Protocole version 6 : historique vérifiable et textes validés (nouvelle, D-077)

- **Propriétaire :** Yao. **Dossiers :** `packages/protocol/src/client/`, `docs/PROTOCOL.md`. **Nouvelle tâche (relecture de la vague 1, 2026-11-30).** J2-Y1 et J2-Y1b sont rendues et validées (versions 4 et 5).
- **À produire :** `history.rounds` avec `chainIndex` et `openedAtMs` par manche (source : `archivedRoundViewSchema`), ordre strictement décroissant de `chainIndex`, `PROTOCOL_VERSION = 6` ; `pending` de `parameters.schedule` plafonné par `NOTICE_BOUND_PENDING_CHANGES_MAX` et par clé (`SCHEDULE_MAX_PENDING_CHANGES` retiré) ; `parameters.announced` décrit comme émis après la validation de l'insertion (D-072) ; `PROTOCOL.md` : « proposition » retiré, §8 à jour, §5.1 et §2.2 (définition de `openedAtMs`, D-071), §5.12 (règle de répartition de D-077 point 2 ; solde selon D-073), §6.13 (ce qui reste invérifiable après D-071 : `maxRoundExposure` appliqué à une manche, annonce non opposable à l'opérateur).
- **Dépendances :** aucune. À rendre avant J3-Y2 et J4-I5.
- **Validation :** `npm test -w @shivala/protocol` vert ; un test par contrôle ajouté ; les blocs JSON de `PROTOCOL.md` valident ; la liste pour Seydou des tests de `tests/src/contracts/` touchés est dans son entrée de journal.

### J2-S1 — Vérification de J2 : argent et secret du point d'arrêt

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** tests d'intégration moteur + mises + portefeuille simulé + base, sans passerelle : manche complète ; **rejeu en double de chaque demande d'argent** (placement, annulation, encaissement, crédit, remboursement) ; portefeuille lent, muet, en erreur, à réponse perdue ; contrôle comptable de fin de manche (somme des débits − annulations − crédits = variation des soldes du simulateur) ; recherche du point d'arrêt dans les journaux, Redis et la base avant `CRASHED`. **Ajout J1-A2 :** portefeuille qui ajoute un champ à ses réponses (aucun effet attendu), qui rend une réponse illisible sur un crédit (alerte, gain non perdu), qui délivre un débit après son annulation dans les deux modes du simulateur (D-051) ; chaque manche jouée se revérifie avec les paramètres de son propre `round.betting`.
- **Dépendances :** J2-M3, J2-M4, J2-M5, J2-K1, J2-K2, J2-K3, J2-A1.
- **Validation :** `npm run test:integration` passe ; la matrice de `TEST-REPORT.md` est remplie pour SPEC §6 (quatre règles) et SPEC §8 « Encaissement » et « Plafonds » ; chaque écart a un propriétaire.
- **Ajout J1-A3 (2026-11-28).** Essais des décisions de clôture, sur le code réel : (D-058) invariants O-1 à O-9 — événements du moteur redistribués dans le désordre et en double à deux instances du service de mises, résultat identique à l'ordre du moteur, aucun gain perdu, aucune mise jouée remboursée ; (D-059) écriture d'un moteur destitué ; (D-057) W-1 à W-6 avec le débit retenu par le simulateur, dans ses trois modes ; (D-054) les cinq cas ; (D-055) préavis au niveau de la base et du service ; (D-060) décisions d'encaissement falsifiées injectées dans le flux ; (D-061) concurrence au bord du plafond ; (EC-34) chaque manche se revérifie avec son `round.betting` ; (EC-26) aucun identifiant ne porte la graine.
- **Ajout J2-A1 (2026-11-28 au soir).** Avant tout, réexamen des six tests de `tests/src/contracts/` que les décisions d'ouverture font échouer (liste dans l'entrée de journal « Awa — J2-A1 »). Essais ajoutés, sur le code réel : (D-064) service de mises tué entre les deux écritures d'une soumission, aux deux points possibles → aucune mise jouée remboursée, aucune manche non close ; (D-065) événement étranger à une position appliquée → jamais acquitté comme doublon ; (D-067) débit rejeté `REPLAYED_REQUEST` ou `TX_ID_CONFLICT` après une première copie appliquée → annulé ; (D-066) crédit refusé → alerte et état ; (D-063) préavis sur les cinq clés, à la base et au service. Les tests d'intégration suivent `CONVENTIONS.md` §8.
- **Ajout relecture vague 1 (2026-11-28, D-070 à D-076).** Avant tout : quatre tests de contrat de plus à réexaminer (entrée de journal « Awa — relecture de la vague 1 de J2 »), en plus de ceux que la version 4 fait échouer. **Le service de mises tourne sous le rôle `shivala_bets`** dans ces essais (D-075). Essais ajoutés : contrôle permanent de la diffusion du moteur par `auditServerMessages`, découpé par tranches de manches (D-074) ; préavis manche par manche — sur une longue série avec changements programmés, aucune manche archivée ne porte une valeur dont l'`effectiveAtMs` dépasse son `openedAtMs`, avec une horloge du moteur décalée de ±4 s (D-071) ; annonce validée en retard jamais appliquée (D-072) ; `rounds.opened_at` égal à `engine.round_opened.openedAtMs` ; arrêt du service entre `CASHED` et l'insertion du crédit (D-070) ; adaptateur du moteur dont l'écriture échoue (fiche J2-K3) ; refus du moteur répété pour une mise d'une autre manche → aucun mouvement ; `state.request` en rafale → aucun appel au portefeuille simulé (D-073) ; refus croisé (EC-50 a) : le comportement fautif actuel est constaté et chiffré, pas corrigé (D-076). **Contrôle comptable de fin de manche étendu :** pour chaque mise, au plus un mouvement de chaque type, et jamais crédit et annulation ensemble.
- **Ajout D-077 (2026-11-30).** Les tests de contrat à réexaminer sont **42** au 2026-11-30 (38 avant la relecture, 4 de plus : liste dans l'entrée de journal d'Awa) ; `PROTOCOL_VERSION` vaut 5. Essai ajouté : l'état d'un joueur ayant des mises dans les deux manches les plus récentes est rendu dans l'ordre décroissant de `rounds.chain_index`, vérifié contre la base, y compris quand le moteur doublé a déjà ouvert une manche que le service n'a pas enregistrée. Ces essais ne commencent qu'une fois J2-K2 et J2-K3 **intégrées** : la fiche ne se contente pas d'un moteur doublé pour l'argent.

### J2-S2 — RTP à travers le moteur

- **Propriétaire :** Seydou. **Dossiers :** `tools/simulation/`.
- **À produire :** simulation qui fait tourner la machine à états réelle du moteur sur horloge simulée, avec des joueurs simulés (cibles automatiques fixes, encaissements manuels à instants aléatoires), et mesure le RTP par stratégie.
- **Dépendances :** J2-K1, J2-K2, J1-S3.
- **Validation :** sur 1 000 000 de manches, l'intervalle de confiance à 99 % du RTP de chaque stratégie contient 97 % ; les plafonds (gain maximal, multiplicateur maximal) désactivés puis activés, avec l'effet mesuré consigné dans `TEST-REPORT.md`.
- **Ajout relecture vague 1 (2026-11-28).** Dépend de J2-K2 : sans arbitrage, une mise avec cible est encaissée au multiplicateur maximal et le RTP mesuré serait faux. Les doublures du moteur s'importent de `@shivala/engine/testing` (D-074). La simulation fait varier les cinq clés liées en cours de série (changements programmés) et contrôle que chaque manche se revérifie avec les paramètres de son propre `round.betting` ; l'effet du gain maximal par mise sur le RTP est consigné à part, puisqu'il ne peut plus changer en moins de 24 heures (D-063).
- **Ajout D-077 (2026-11-30).** J2-K2 existe sur la branche de Koffi mais n'est ni intégrée ni relue : la mesure ne démarre qu'après son intégration, et le rapport nomme le commit du moteur mesuré. Tant que les doublures n'ont pas leur entrée `@shivala/engine/testing`, elles s'importent de l'entrée principale ; le changement d'import est mécanique.

### J2-A2 — Relecture et clôture de J2

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`.
- **À produire :** relecture de chaque tâche ; contrôle particulier : un seul endroit calcule un gain, aucun `Date.now()` dans une durée, aucune écriture SQL dans le moteur, dépendances entre espaces de travail conformes à `ARCHITECTURE.md` §5.8 ; arbitrage des demandes de changement de contrat ; version `0.2.0` ; note de jalon au décideur (questions à trancher avant J3 : Q-13, R-8, et les réponses du portefeuille à P-3 et P-4 ; R-6 et R-11 sont tranchées depuis le 2026-11-28). **Ajout J1-A2 :** validation de la proposition J2-Y1 ; contrôle que le service de mises ne publie aucune réponse à `bet.place` ou `bet.cancel` sur la diffusion (D-053) et qu'aucun code propre au portefeuille n'atteint un message client (D-050).
- **Dépendances :** toutes les tâches de J2.
- **Validation :** les trois commandes et `npm run test:integration` passent sur `main` ; journal et plan à jour.
- **Ajout J1-A3 (2026-11-28).** Contrôles ajoutés : le service de mises n'applique un événement du moteur que par `classifyEngineEvent` et la table (aucun test de statut à la place) ; aucune tentative de débit possible après la fermeture (W-1) ; validation de la proposition J2-Y1 étendue ; point sur la réponse de l'équipe portefeuille à P-3 (D-057).
- **Ajout J2-A1 (2026-11-28 au soir).** (D-069) révision des contrats internes à la validation de J2-Y1 : `drawParameterSchedule` (curseur, tous les changements en attente lisibles, `current` lié, unicité clé et instant), `archivedRoundViewSchema` (`chainIndex`, instant d'ouverture), contrôles d'une page de `voidedRounds` ; examen d'un second rempart côté moteur pour l'instantané de configuration (EC-46 f). Contrôles ajoutés : aucun acquittement d'un événement du moteur sur `classifyEngineEvent` seule ; aucune écriture de `bets.bet_placed` avant la marque. **`npm run test:integration` exécuté sur l'image PostgreSQL 17** (critère resté ouvert de J2-A1). Constantes `VERSION` et étiquettes des versions `0.1.0` et `0.2.0`.
- **Ajout relecture vague 1 (2026-11-28, D-070 à D-076).** La révision des contrats annoncée par D-069 est **faite** (D-071), sans curseur. Restent pour la clôture : forme du `requestId` (EC-49) et borne de `growthRatePerMs`, à décider ici ; contrôle que les corrections demandées à Koffi, Mariam et Yao sont livrées (journal) ; aucune transaction de mise ne contient d'appel au portefeuille ; `CASHED` et crédit dans une même transaction ; service sous rôle non propriétaire ; liste « à faire vérifier par un humain » du journal remise au décideur avec la note de jalon. **Ajout D-077 (2026-11-30) :** relecture de J2-K2 et de J2-M3, que la relecture de la vague 1 n'a pas vues ; J2-Y2 rendue ; décider si `playerState` doit nommer ses deux manches (champ `rounds`) d'après le besoin réel de la passerelle.
- **Réalisé (2026-12-01).** Relecture de J2-K2, J2-K3, J2-M3, J2-M4, J2-M5, J2-Y2, J2-S1, J2-S2 : D-078 à D-089, verdicts en D-089. Contrôles de la fiche, faits par lecture du code : un seul endroit calcule un gain (`services/bets/src/payout.ts`) ; aucun `Date.now()` dans une durée (règle ESLint verte ; quatre lectures d'heure murale, toutes derrière une horloge injectée) ; aucun SQL ni portefeuille dans le moteur ; aucun fichier de production d'un service n'importe un autre service (D-088) ; le service de mises ne publie que `bet.cashed`, `feed.cashout` et `balance.updated` (D-053) ; aucun code du portefeuille n'atteint un message client (table de données, D-050) ; événements du moteur appliqués par `resolveEngineEvent` seule ; `CASHED` et crédit dans la même transaction ; aucune transaction de mise ne contient d'appel au portefeuille ; aucun `bets.bet_placed` avant la marque ; service sous rôle non propriétaire (essais de Mariam). Décidés : forme du `requestId` (inchangée, EC-49 clos), borne de `growthRatePerMs` (J4-I1), pas de champ `rounds` dans `playerState` (D-087). Version `0.2.0` : `CHANGELOG.md`, `package.json` racine. **Non tenus :** exécution sur PostgreSQL 17 (reportée, D-089) ; « les commandes passent sur `main` » — la relecture s'est faite sur la branche d'intégration, la fusion est au coordinateur ; constantes `VERSION` des paquets et étiquettes (D-089). Note de jalon et liste de relecture humaine : journal, entrée « Awa — J2-A2 ».

---

## 6. Jalon 3 — Passerelle temps réel et intégration de bout en bout

But : à la fin de J3, `npm run dev` lance toute la pile et un joueur scripté joue une manche complète par WebSocket ; un joueur reconnecté retrouve l'état exact.

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 0 | **J3-A0** (Awa), **J3-CK1** (Koffi), confirmations de Seydou (tête de J3-S1) | Oui, entre elles ; **préalable** : `npm test` et `npm run test:integration` verts et stables avant de construire dessus |
| 1 | **J3-M0**, J3-Y1, J3-M1, J3-K1, J3-K2, J3-M2, J3-M3 | Oui, toutes entre elles (Yao développe contre des doublures des services et contre le jeton de référence du contrat simulé). **J3-K1 d'abord chez Koffi** : c'est le seul défaut d'argent ouvert qui dépende de l'équipe. **J3-M0 d'abord chez Mariam** (2026-12-02) : c'est elle qui débloque l'essai de bout en bout de la passerelle |
| 2 | J3-Y2 (après J3-Y1, J3-M1), J3-Y3 (après J3-Y1) | Oui, entre elles |
| 3 | J3-A1 (après J3-Y2, J3-M1, J3-K2) | Non |
| 4 | J3-S1, J3-S2 | Oui, entre elles ; après J3-A1 |
| 5 | J3-A2 | Non : clôture |

Tâches ajoutées ou modifiées à la clôture de J2 (2026-12-01, D-078 à D-089) : **nouvelles** J3-A0 et J3-CK1 ; **modifiées** J3-Y1, J3-Y2, J3-Y3, J3-M1, J3-M2, J3-K1, J3-K2, J3-A1, J3-S1, J3-S2, J3-A2 (« Ajout J2-A2 » dans chaque fiche), et hors du jalon : J4-I1, J4-I2, J5-S3, J5-S4, J5-K1 et J5-M1.

### État au 2026-12-02 (vague 0 : J3-A0 faite ; J3-CK1 et J3-K1 livrées et relues, D-090 à D-094)

| Tâche | Qui | État | Reste |
| --- | --- | --- | --- |
| J3-A0 | Awa | **Faite** (D-090 à D-093) | Seydou met à jour ses listes figées : cinq essais et une erreur de typage de `tests/src/contracts/` (liste exacte au journal, entrée du 2026-12-02). **Tant que ce n'est pas fait, `npm run typecheck` et `npm test` sont rouges à la racine, pour cette seule raison** |
| J3-CK1 | Koffi | **Livrée, acceptée avec réserve** (D-094) | Critère « dix exécutions vertes de suite » **non tenu** : 9 sur 10, l'échec restant est chez Mariam (J3-M1) ; retrait du contournement du banc par Seydou (J3-S1) |
| J3-K1 | Koffi | **Livrée, acceptée avec réserves** (D-094) | Confirmation de EC-52 et EC-53 par Seydou ; secours sur deux processus réels (J3-S1, après J3-K2) ; réserves 3, 4 et 5 de D-094 (J3-K2) ; `ROUND_LEFT_OPEN` (J3-M1) ; `RUNBOOK.md` §5 (Mariam et Koffi, après la confirmation de Seydou) |
| Confirmations de Seydou | Seydou | **À faire, maintenant** | EC-41 (6), EC-50 (a), EC-54, EC-52, EC-53 (cinq essais passés en `it` par le coordinateur) ; EC-47 (b) et EC-36 (deux `it.fails` qui réussissent depuis J3-A0) ; listes figées |

**Ordre conseillé.** Seydou d'abord (courte passe sur `tests/src/contracts/` et confirmations), pour que la racine redevienne verte ; puis la vague 1 (Yao J3-Y1, Mariam J3-M1, Koffi J3-K2), en parallèle.

### État au 2026-12-02, soir (décision produit : intégration Bet360 simulée ; D-095 à D-098)

Le propriétaire du produit a décidé de **simuler l'intégration Bet360** avec un compte de démonstration « Jon Do » (5 000 000 F CFA), pour que l'absence de réponse de Bet360 ne bloque rien. Document : `docs/INTEGRATION-SIMULEE.md`.

| Sujet | État | Reste |
| --- | --- | --- |
| Q-13 (jeton de session) | **Levée par simulation, à confirmer par Bet360** (D-096). Ne bloque plus J3-Y1 | Bloque toujours la mise en ligne |
| Contrat simulé | **Écrit** (Awa) : jeton, plateforme, compte Jon Do, garde-fous, réponses provisoires à P-1, P-2, P-3 | Mise en œuvre : **J3-M0** (Mariam), **J3-Y1** (Yao) |
| D-092, compteur perdu | **Amendée** (D-095) | Mise en œuvre : J3-Y1 |
| EC-56 | **Corrigé** | Confirmation de Seydou |
| Listes figées du testeur | **De nouveau dépassées** : un code d'alerte de plus (`SIMULATED_TOKEN_PRESENTED`) | Seydou : `spec-coverage.test.ts`, deux essais ; `documents.test.ts`, l'`it.fails` EC-56 (liste exacte au journal). **`npm test` est rouge à la racine pour cette seule raison** |

**Ordre conseillé.** Seydou (courte passe sur ses listes) ; puis Mariam **J3-M0** et Yao **J3-Y1** en parallèle — Yao n'attend pas Mariam : le contrat donne un jeton de référence à accepter ; l'essai commun (un jeton de la vraie plateforme simulée accepté par la vraie passerelle) clôt les deux tâches.

### J3-M0 — Plateforme Bet360 simulée et compte de démonstration « Jon Do » (nouvelle, 2026-12-02, D-096 à D-098)

- **Propriétaire :** Mariam. **Dossiers :** `services/wallet-connector/` (`src/simulated/`, `README.md`).
- **But, en une phrase.** Un faux Bet360 de développement : il remet un jeton de session à Jon Do et tient son compte de 5 000 000 F CFA, pour que la passerelle et le client se construisent sans attendre Bet360.
- **À lire d'abord :** `docs/INTEGRATION-SIMULEE.md` ; `packages/protocol/src/internal/simulated/` (`@shivala/protocol/simulated`) ; D-096, D-097, D-098.
- **À produire.**
  1. **Plateforme simulée**, à côté du portefeuille simulé et dans le même processus, exportée par `@shivala/wallet-connector/simulated` seulement : la route `POST /sim/session` de `SIMULATED_PLATFORM_API` (nouvelle session avec `sessionId: null` ; jeton neuf d'une session connue ; trois refus). Jeton construit par `buildSimulatedSessionTokenSigningText` et `assembleSimulatedSessionToken`, signé HMAC-SHA256 avec `node:crypto`. Horloge et générateur de `sessionId` injectables.
  2. **`POST /session/validate` reconnaît un jeton simulé** : forme, signature (comparaison en temps constant), instants (`judgeSimulatedSessionTokenTimes`) ; réponse `OK` avec le joueur du jeton, `XOF`, et `limits` = réglage `sessionLimits` ; refus `SESSION_INVALID`, `SESSION_EXPIRED`, `PLAYER_BLOCKED`. `ledger.setSession` reste pour les essais existants.
  3. **Compte Jon Do** (`JON_DO_DEMO_ACCOUNT`) : créé au démarrage, de façon **idempotente** (un compte existant garde son solde) ; fonction de remise à zéro (jamais une route) qui ramène le solde à 5 000 000 **sans effacer la mémoire des `txId`**. D'autres comptes `sim-…` configurables.
  4. **Réglages** lus et validés par `simulatedIntegrationSettingsSchema` (P-1 : `sessionLimits` ; P-2 : `stakeFunding` ; P-3 : `unknownDebitRollback`, `lateDebit`, qui existent déjà dans `ledger.settings`) ; les listes de valeurs du simulateur viennent du contrat, ou un essai prouve qu'elles lui sont égales.
  5. **Garde-fous (D-097).** La plateforme **et le portefeuille simulé** refusent d'être créés si `listSimulationStartRefusals` rend un motif ; l'erreur nomme les motifs. Le portefeuille simulé ne refuse aujourd'hui que `NODE_ENV=production` : il refuse désormais tout ce qui n'est pas `development` ou `test`. Écoute sur `127.0.0.1` par défaut. Aucun jeton, aucune signature dans un journal.
  6. `README.md` du connecteur : la plateforme simulée, Jon Do, les réglages, les garde-fous.
- **Dépendances :** J2-M2 (portefeuille simulé) ; le contrat simulé (fait). **Aucune décision produit requise.** **Première tâche de Mariam dans la vague 1**, avant J3-M1.
- **Validation (`npm test -w @shivala/wallet-connector`, puis `npm run test:integration` pour le point 7).**
  1. **Jeton de référence.** Horloge et `sessionId` fixés aux valeurs de `SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE` : la réponse de `POST /sim/session` porte **exactement** `SIMULATED_SESSION_TOKEN_EXAMPLE` et valide `simulatedSessionResponseSchema`.
  2. **La route.** Jeton neuf d'une session connue : même `sessionId`, `issuedAtMs` plus récent ; joueur inconnu → 404 `UNKNOWN_DEMO_PLAYER` ; session inconnue → 404 `UNKNOWN_SESSION` ; corps mal formé ou champ en trop → 400 `INVALID_REQUEST`.
  3. **`session/validate`.** Jeton valide → `sim-jon-do`, `XOF`, `limits` égal au réglage ; un caractère de la signature changé, ou un champ du contenu changé sans resigner → `SESSION_INVALID` ; horloge avancée de 5 minutes → `SESSION_EXPIRED` ; compte bloqué → `PLAYER_BLOCKED`.
  4. **Compte.** Au démarrage, `GET /balance` de `sim-jon-do` rend **5 000 000** ; après un débit de 1 000, la création rejouée laisse **4 999 000** ; la remise à zéro rend 5 000 000 ; le débit de 1 000 rejoué après la remise à zéro reçoit sa première réponse et **ne débite pas une seconde fois**.
  5. **Garde-fous.** Création refusée, chaque cas par un essai : `NODE_ENV` valant `production`, `staging`, ou absent ; mode absent ou `real` ; clé qui ne s'appelle pas `dev-sim-…` ; secret qui ne commence pas par `dev-only-not-a-secret` ; compte qui ne s'appelle pas `sim-…`. Aucun essai ni journal ne contient un jeton entier (recherche de `shsim1.` dans les sorties capturées).
  6. **P-3 réglable.** Avec `lateDebit: 'APPLIED'`, le scénario de EC-21 sur Jon Do laisse son solde **inférieur d'exactement la mise** à ce que dit le jeu, et `movements()` marque le débit `appliedAfterRollback` ; avec le réglage par défaut, le solde est juste.
  7. **Critère du propriétaire du produit — « Jon Do peut miser et encaisser de bout en bout et son solde est juste au franc près ».** Essai d'intégration avec le moteur et le service de mises réels (banc du jalon 2), joueur `sim-jon-do` muni d'un jeton délivré par la plateforme et validé par `session/validate`. Scénario de `INTEGRATION-SIMULEE.md` §B.3, soldes lus au portefeuille après chaque étape : départ **5 000 000** ; mise de 10 000 encaissée à 2,00x → **5 010 000** ; mise de 5 000 perdue → **5 005 000** ; mise de 2 000 annulée avant la fermeture → **5 005 000** ; mise de 3 000 sur une manche invalidée → **5 005 000** ; une demande de mise envoyée deux fois → un seul débit. À la fin : solde du portefeuille = 5 000 000 − débits + crédits + annulations, calculé **deux fois** — depuis `wallet_tx` en base et depuis `movements()` du simulateur — et les trois nombres sont **égaux au franc**. La même chose par WebSocket, à travers la passerelle : J3-S1.
- **Ce que la tâche ne fait pas.** Elle ne lève ni P-3 ni EC-21 (le portefeuille réel peut différer) ; elle ne décide rien du vrai jeton.

### J3-A0 — Contrats d'ouverture du jalon 3 (nouvelle, J2-A2)

- **Propriétaire :** Awa. **Dossiers :** `packages/protocol/src/shared/`, `src/internal/`, `docs/`.
- **À produire :** les quatre codes d'alerte réservés par D-080 dans `OPERATIONAL_ALERTS` (`STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED`, `ROUND_LEFT_OPEN`) ; une page de `voidedRounds` refuse une manche en double (EC-47 b) ; contrat interne du signal « ce joueur s'est connecté ailleurs » sur la proposition de Yao (EC-36) ; mécanisme d'authentification des appels internes consigné (D-060), avec Mariam et Yao. Chaque changement : commit séparé, `CHANGELOG.md`, liste exacte des tests de `tests/src/contracts/` touchés remise à Seydou **avant** l'intégration.
- **Dépendances :** aucune. **Avant** J3-M1 et J3-Y1.
- **Validation :** `npm test -w @shivala/protocol` vert ; `npm test` du dépôt vert après le passage de Seydou sur ses listes, dans la même vague.
- **Réalisé (2026-12-02).** Cinq changements de contrat, un commit chacun, tous au `CHANGELOG.md` : les quatre codes d'alerte (D-090) ; page de `voidedRounds` (D-090, EC-47 b) ; `REDIS_KEYS.engineActiveLock` et tableau des droits Redis (D-091, demande de Koffi) ; session entre passerelles (D-092, EC-36 — ma proposition, faute de celle de Yao) ; en-têtes et texte signé des appels internes (D-093). Plus : les deux passes de `test:integration` tournent toujours (D-094) ; relecture de J3-CK1 et J3-K1 (D-094). `npm test -w @shivala/protocol` : 1 224 réussis. Racine : cinq essais de `tests/src/contracts/` et une erreur de typage attendent Seydou.

### J3-CK1 — Isoler les essais du moteur qui agissent sur tout le serveur Redis (nouvelle, J2-A2, EC-55)

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** les suites qui emploient `MONITOR`, `PSUBSCRIBE *` ou `CLIENT KILL` sortent de `engine-redis.integration.test.ts` vers un fichier `*.exclusive.integration.test.ts` (seconde passe en série, `CONVENTIONS.md` §8, D-088) ; une connexion n'est coupée que par son identifiant ; chaque moteur d'essai porte un nom de connexion propre.
- **Dépendances :** aucune. **Première tâche de Koffi au jalon 3.**
- **Validation :** `npm run test:integration` réussit **dix fois de suite** sur une machine à 2 processeurs, les fichiers du testeur compris, **sans** le contournement de son banc (Seydou le retire et le constate) ; le nombre d'essais exécutés ne baisse pas.

### J3-Y1 — Passerelle : connexions, authentification, routage

- **Propriétaire :** Yao. **Dossiers :** `services/gateway/`.
- **À produire :** serveur WebSocket (`ws`) ; authentification par jeton de session via `POST /session/validate` à chaque connexion ; un compte, une session active ; validation de chaque message entrant contre les schémas de J1-Y1 ; routage de `bet.place` et `bet.cancel` vers le service de mises, de `bet.cashout` vers le moteur **sans traitement asynchrone préalable**, avec horodatage de réception pour la mesure du transit ; `playerId` toujours tiré de la session, jamais du message ; point d'entrée du processus et arrêt propre.
- **Dépendances :** J1-Y1, J1-CY1, J1-A1, J2-M2, J2-Y1. **Décision prise (2026-11-28) :** R-6 — la nouvelle connexion remplace l'ancienne, qui est évincée (D-024) ; D-050 — refus de `session/validate` traduits en `UNAUTHENTICATED`, `PLAYER_BLOCKED` ou `SERVICE_UNAVAILABLE`, jamais transmis tels quels ; D-053 — la passerelle construit `bet.accepted`, `bet.rejected`, `bet.cancelled` et `bet.cancel_rejected` à partir de la réponse HTTP du service de mises. **Décision requise :** ~~Q-13~~ — **levée par simulation le 2026-12-02 (D-096), à confirmer par Bet360** : la tâche se fait contre le jeton simulé.
- **Validation (`npm test -w @shivala/gateway`, services doublés) :** connexion sans jeton ou avec jeton invalide fermée avec un code documenté ; message mal formé → réponse d'erreur typée, connexion conservée ; message bien formé → routé une fois ; un `betId` d'un autre joueur ne peut être ni annulé ni encaissé ; aucune règle de jeu dans le code de la passerelle (relecture).
- **Ajout J1-A3 (2026-11-28).** (D-060) chaque appel de la passerelle à l'API interne des mises et au connecteur est authentifié ; choix du mécanisme avec Mariam, consigné à la clôture de J3. (EC-36) « un compte, une session » entre plusieurs passerelles : proposition de Yao pour le signal « ce joueur s'est connecté ailleurs » (contrat interne écrit par Awa sur cette proposition, dans `src/internal/`), y compris le cas d'une session évincée qui se reconnecte avec le même jeton (dépend de Q-13).
- **Ajout relecture vague 1 (2026-11-28, D-073).** Solde du premier `state.sync` : lecture `GET /balance` une fois par connexion acceptée, au choix de Yao ; jamais pour `state.request`.
- **Ajout J2-A2 (2026-12-01).** (D-078) `gateway.cashout_requested` s'écrit dans `engine-commands` avec le seul champ `STREAM_PAYLOAD_FIELD`. (D-080) un `bet.cashout` sans décision ni refus après 2 000 ms (valeur de départ) reçoit `error` / `SERVICE_UNAVAILABLE` avec son `requestId`. (D-083) la passerelle **ne rejoue ni ne retarde** une mise refusée `ROUND_NOT_FOUND`. (D-084) `PROTOCOL.md` : `SLOT_TAKEN` couvre aussi un emplacement que la manche n'offre pas ; un refus prononcé avant tout enregistrement n'est pas mémorisé (§2.3). (EC-50 d) la réponse de `session/validate` est liée au jeton envoyé, ou la limite est écrite et portée à l'équipe du portefeuille (P-13). **Validation ajoutée :** commande d'encaissement illisible écrite dans le flux → le joueur reçoit `SERVICE_UNAVAILABLE` dans le délai, puis sa décision en rejouant.
- **Ajout J3-A0 (2026-12-02).** (D-092) « un compte, une session » suit le contrat `gateway-sessions.ts` : acceptation en un geste atomique (compteur, titulaire, signal), éviction par `sessionIsReplacedBy`, relecture du titulaire toutes les 5 s, suppression conditionnelle à la fermeture ; rien de dérivé du jeton dans Redis. Yao peut faire amender le contrat avant d'écrire son code. (D-093) chaque appel à l'API interne des mises est signé selon `internal-auth.ts` ; la passerelle refuse de démarrer sans secret hors développement. (D-094 point 3) pendant une bascule du moteur, un encaissement reçoit `SERVICE_UNAVAILABLE` au bout du délai, puis un refus `ROUND_NOT_RUNNING` : rien à faire de plus, la manche est remboursée. **Validation ajoutée :** deux passerelles — la seconde connexion d'un compte évince la première sur l'autre passerelle ; signal perdu (canal coupé) → éviction en moins de 6 s ; appel non signé à l'API interne refusé (avec Mariam).
- **Ajout du 2026-12-02 au soir — vérification du jeton, contre l'intégration simulée (D-095 à D-098 ; `docs/INTEGRATION-SIMULEE.md`).**
  1. **Un seul module lit un jeton.** Il rend une `SessionVerification` : une `VerifiedSession` (`session-admission.ts`) ou une raison de refus. Tout le reste de la passerelle lit la `VerifiedSession`, jamais le jeton ; ce module est le **seul** fichier de `services/gateway/` qui importe `@shivala/protocol/simulated`. C'est lui, et lui seul, qu'on remplacera quand Bet360 aura décrit son jeton.
  2. **Démarrage.** `resolveIntegrationMode` : un refus arrête le processus. Mode `simulated` : `listSimulationStartRefusals` doit rendre une liste vide. Mode `real` : aucun vérificateur réel n'existe encore, **la passerelle refuse de démarrer** et le dit. Hors développement : refus de démarrer si une clé s'appelle `dev-sim-…` ou si un secret (session, appels internes) commence par `dev-only-not-a-secret`.
  3. **Ordre des contrôles** de `INTEGRATION-SIMULEE.md` §B.1.6, de 0 à 6 : mode ; forme (`parseUnverifiedSimulatedSessionToken`) ; clé connue ; signature HMAC-SHA256 comparée en temps constant ; instants (`judgeSimulatedSessionTokenTimes`) ; `POST /session/validate` — **même joueur et même devise que le jeton**, sinon refus (EC-50 d) ; admission (point 5).
  4. **Refus.** Toujours `error` / `UNAUTHENTICATED` puis fermeture 4002, sans dire quel contrôle a échoué ; la raison (`SESSION_REFUSAL_REASONS`) et `sessionId` au journal ; **jamais le jeton**, ni dans un journal ni dans Redis. Les refus de `session/validate` gardent la traduction de D-050.
  5. **Geste atomique d'acceptation, complété** (un script Redis) : lire le titulaire du compte ; si `sessionMayReplaceHolder` dit non, **ne rien écrire** et refuser (`TOKEN_OLDER_THAN_SESSION`) ; sinon prendre `nextSessionGeneration`, réécrire le compteur s'il a été dépassé, écrire le titulaire, publier le signal.
  6. **Relecture toutes les 5 s** par `judgeHolderReread` : `RENEW`, `REWRITE` (si l'écriture « seulement si absent » échoue : relire et juger aussitôt), `EVICT`, `EVICT_COUNTER_REGRESSED` — ce dernier est journalisé et compté. Le signal reste jugé par `sessionIsReplacedBy`.
  7. **Expiration.** Le jeton est vérifié une fois, à l'ouverture ; une connexion ouverte **n'est pas fermée** quand il expire.
  8. **Jeton simulé hors mode simulé** (à prouver par un essai qui construit la passerelle avec un vérificateur factice en mode `real`) : tout jeton `shsim1.` est refusé avant tout autre contrôle, et l'alerte `SIMULATED_TOKEN_PRESENTED` est levée, au plus une par minute et par processus, avec le compte.
  9. **Transmission du jeton.** Jamais dans l'URL. Le moyen est à écrire par Yao dans `PROTOCOL.md` (recommandation : un premier message, attendu 5 secondes, avec la version du client) ; s'il ajoute un message client, c'est une version 7 du protocole, à faire valider.
  10. `displayName` est gardé avec la session ; son emploi dans le fil public attend R-8.
  11. (EC-57) refuser à la passerelle une mise sur une manche qu'elle n'a pas annoncée.
- **Validation ajoutée (2026-12-02 au soir).** `SIMULATED_SESSION_TOKEN_EXAMPLE` est accepté à tout instant de sa vie et rend la `VerifiedSession` de Jon Do ; refusés, chacun par un essai, avec la bonne raison au journal et le même message au client : jeton absent, mal formé, clé inconnue, signature fausse (un caractère changé ; contenu changé sans resigner), expiré d'une milliseconde, émis plus de 5 s dans le futur, durée de vie de plus d'une heure, réponse de `session/validate` pour un autre joueur. **Client évincé qui revient avec son jeton : refusé, et son remplaçant reste connecté** ; avec un jeton neuf : accepté, le remplaçant est évincé. **Compteur perdu** (clé `sessionGeneration` supprimée pendant qu'une connexion vit) : une seconde connexion du compte, puis une seule session en moins de 6 s. Recherche du jeton dans tout Redis et dans les journaux capturés : absent. Un essai d'imports prouve le point 1. **Essai commun avec Mariam (J3-M0)** : un jeton délivré par la plateforme simulée réelle ouvre une connexion sur la passerelle réelle ; `GET /balance` rend 5 000 000 dans le premier `state.sync` si Yao lit le solde (D-073).

### J3-Y2 — Diffusion, battement, `state.sync`

- **Propriétaire :** Yao. **Dossiers :** `services/gateway/`.
- **À produire :** abonnement Pub/Sub et diffusion à tous de `round.*` et `feed.*` ; remise au seul joueur concerné de `bet.accepted`, `bet.rejected`, `bet.cashed` ; battement d'heure serveur chaque seconde ; `state.sync` à la connexion et à la reconnexion (manche en cours, mises actives du joueur, solde), construit à partir de l'état public Redis (`PublicRoundSnapshot`, dont les paramètres du tirage et `publicConfig`) et de l'API du service de mises ; `history.rounds` construit à partir de la route `recentRounds`, gardée en mémoire le temps d'une manche (D-047) ; gestion des clients lents (file d'envoi bornée). Les réponses à `bet.place` et `bet.cancel` ne viennent pas de la diffusion (D-053).
- **Dépendances :** J3-Y1, J3-M1, J2-K3.
- **Validation (`npm run test:integration`) :** un joueur déconnecté en `RUNNING` puis reconnecté reçoit un `state.sync` identique à l'état lu en base et dans Redis (manche, mises, solde) ; deux passerelles : un événement publié une fois est reçu une fois par chaque client, quel que soit son rattachement ; `bet.cashed` d'un joueur n'est jamais reçu par un autre ; un client qui ne lit plus est déconnecté sans retarder les autres.

- **Ajout J2-A2 (2026-12-01).** La répartition se fait par `splitPlayerStateBets` de `@shivala/protocol` (D-087), pas par une seconde écriture de la règle. L'état public `SETTLED` d'une manche non invalidée n'est jamais lisible (D-078 point 6) : ne pas l'attendre. (EC-27) **Validation ajoutée :** joueur resté connecté dont `bet.cashed` est perdu → il apprend son gain sans se reconnecter (`state.request`) ; joueur reconnecté après la fin de la manche → `previousRoundBets` porte sa mise `CASHED` et son gain.
- **Ajout D-077 (2026-11-30).** Répartition de `state.sync` : `bets` = mises de la manche de l'état public ; `previousRoundBets` = mises de **la première manche de la liste de `playerState` qui n'est pas celle de l'état public** (la liste est rendue manche la plus récente d'abord). Dépend aussi de J2-Y2 (version 6). **Validation ajoutée :** état public absent, ou en avance d'une manche sur le service de mises → `previousRoundBets` porte la manche la plus récente où le joueur a une mise.

### J3-Y3 — Limitation de débit et durcissement

- **Propriétaire :** Yao. **Dossiers :** `services/gateway/`.
- **À produire :** limite de demandes par seconde et par joueur ; taille maximale des messages ; limite de connexions par adresse ; contrôle de l'origine ; délai d'inactivité ; mesure « nombre de connexions » ; proposition technique chiffrée pour `requestsPerSecondLimit`.
- **Dépendances :** J3-Y1.
- **Validation :** au-delà de la limite, les demandes sont refusées avec un code typé et la connexion fermée après récidive ; message de 1 Mo refusé sans être analysé ; la mesure des connexions suit les ouvertures et fermetures.
- **Ajout J2-A2 (2026-12-01, D-083).** La limite de débit borne aussi les mises visant une manche inexistante, dont chacune occupe une requête du service de mises jusqu'à 400 ms : essai « rafale de mises sur des manches inconnues » → le nombre de requêtes ouvertes vers le service de mises reste borné.

### J3-M1 — API interne des mises, flux public, mesures

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`.
- **À produire :** serveur Fastify interne (placer, annuler, état d'un joueur pour `state.sync`, historique des manches arrêtées : route `recentRounds`, D-047) selon J1-A1 ; publication Pub/Sub de `bet.cashed`, `feed.bet`, `feed.cashout` (D-053 : les réponses à une mise et à une annulation sont les réponses HTTP) ; mesures : exposition de la manche en cours, RTP glissant, crédits en attente, délai des appels portefeuille ; point d'entrée du processus, plusieurs instances sans état.
- **Dépendances :** J2-M3, J2-M4, J2-M5. **Décision requise :** R-8 (pseudo masqué : format et source).
- **Validation (`npm run test:integration`) :** deux instances traitant la même demande rejouée → une seule mise ; l'état d'un joueur renvoyé égale le contenu de la base ; l'historique ne contient que des manches arrêtées ; les mesures sont exposées et varient pendant une manche de test.
- **Ajout J1-A3 (2026-11-28).** Routes `voidedRounds` (D-056) et `drawParameterSchedule` (D-055), six routes en tout ; `playerState` selon D-054 et D-062 ; appels authentifiés (D-060) ; mesures ajoutées : manches invalidées (nombre, proportion glissante), mises annulées par joueur et par manche, débits sur la liste à surveiller. **Validation ajoutée :** le journal des manches invalidées, lu page par page, rend toutes les manches invalidées de la base et aucune autre ; ni lui ni l'historique ne contiennent la manche en cours (EC-25).
- **Ajout J2-A1 (2026-11-28 au soir).** (D-066) l'état des gains dont le crédit est refusé est servi au service client par un accès d'exploitation authentifié, hors des routes de la passerelle ; chaque réponse est validée par `refusedCreditsReportSchema` ; mesures « gains à verser » et « gains en retard ». (D-063) `drawParameterSchedule` rend `currentLimits` et les changements des cinq clés. (D-068) `playerState` rend les deux manches les plus récentes.
- **Ajout relecture vague 1 (2026-11-28).** (D-073) `playerState` ne lit jamais le portefeuille ; emplacement et durée de garde du dernier solde connu à proposer. (D-070) totaux du journal des manches invalidées mis en cache quelques secondes. **Ajout D-077 (2026-11-30) :** la route `playerState` rend les mises manche la plus récente d'abord, puis par emplacement ; `recentRounds` rend `chainIndex` et `openedAtMs` (D-071).
- **Ajout J2-A2 (2026-12-01).** Déjà livré en J2 et à ne pas refaire : les six routes, `recentRounds`, `voidedRounds`, `drawParameterSchedule`, lecteur du flux, file des crédits. **Reste pour cette tâche :** le processus (il appelle `config.start()` avant de servir, crée le groupe de lecture avant `recover()` — D-078, D-085), l'authentification interne, les mesures, `feed.bet`, l'accès du service client. **Corrections issues de la relecture, avec leur essai :** (D-084 point 7) `ENGINE_EVENT_ANOMALY` quand une mise `CASHED` porte un multiplicateur supérieur au point d'arrêt révélé ; (D-084 point 10) hors développement, `clockAdvanceMs` non nul et `beforeEngineEventStep` renseigné font échouer l'appel ou le démarrage, et aucune route ne les expose ; (D-085 point 3) refus **à l'insertion** de `maxBet > maxPayoutPerBet` et de `minBet > maxBet` à un instant futur, le verdict restant le second rempart ; (D-080) alerte `ROUND_LEFT_OPEN` quand une manche s'ouvre alors qu'une autre n'est ni close ni invalidée, et `STREAM_ENTRY_REJECTED` ; codes d'alerte lus dans le contrat (après J3-A0), `BETS_LOCAL_ALERTS` vidée ; (D-078) constantes de flux lues dans le contrat ; (D-085 point 6) réglages d'argent de `BetsSettings` obligatoires, avec Seydou ; (D-088) les deux essais sensibles au temps (`cashout`, `event-order`) affirment un ordre ou un état, pas une durée ; (D-084 point 11) retrait de la réexportation du portefeuille simulé quand `tests/` importe la nouvelle entrée.
- **Ajout J3-A0 (2026-12-02).** Les quatre codes sont au contrat (D-090) : `BETS_LOCAL_ALERTS` se vide maintenant. (D-090) `findVoidedRounds` garde son ordre de lecture — la page, puis les totaux — ou passe à un seul instantané : le schéma refuse désormais une page de plus d'entrées que le total. (D-093) vérification de la signature des appels entrants selon `internal-auth.ts`, avant lecture du corps ; 401 sans détail ; refus de démarrer sans secret hors développement. (D-094 point 5) avec Koffi : dire qui alerte quand il n'y a plus de moteur actif (une manche ouverte sans événement du moteur depuis un délai est visible du service de mises) — proposition attendue avant J3-A1, sans code d'alerte nouveau d'ici là. (D-088) l'essai « the transaction that applies an event is interrupted… » de `event-order.integration.test.ts` est tombé une fois sur dix chez Koffi : c'est le dernier obstacle connu au critère de J3-CK1.

### J3-M2 — Rapprochement quotidien

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`, `services/wallet-connector/`.
- **À produire :** commande de rapprochement `wallet_tx` / portefeuille pour une journée : mouvements absents d'un côté, montants différents, crédits non aboutis ; rapport lisible et code de sortie non nul en cas d'écart. Le moyen d'obtenir le relevé du portefeuille réel est une question pour `WALLET-API.md` (non prévu par SPEC §6).
- **Dépendances :** J2-M4.
- **Validation :** sur le simulateur, une journée saine → aucun écart ; un mouvement supprimé à la main du simulateur → écart détecté et nommé.
- **Ajout J1-A3 (2026-11-28).** (D-057) le rapprochement traite d'abord la liste des débits à surveiller, peut être lancé sur elle seule sans attendre la journée, et lève `LATE_DEBIT_REPORTED` pour un débit appliqué sans mise ; (D-062) il liste les crédits refusés. **Validation ajoutée :** simulateur en mode « débit tardif appliqué » → l'écart est détecté, nommé (mise, joueur, montant) et l'alerte levée.
- **Ajout J2-A1 (2026-11-28 au soir).** (D-066) le rapprochement liste à part les gains dont le crédit a été refusé : dus, versés à la main (avec leur référence), en retard ; un gain inscrit « versé » doit se retrouver côté portefeuille.
- **Ajout relecture vague 1 (2026-11-28, D-076).** Le rapprochement liste à part, avec alerte, tout débit `REFUSED` de notre côté que le portefeuille déclare appliqué : c'est un montant dû à un joueur.
- **Ajout J2-A2 (2026-12-01, EC-21, D-081).** Le rapprochement est le **seul** constat de deux défauts que le jeu ne voit pas : un débit appliqué après son annulation (EC-21 : 5 000 F dans l'essai du testeur) et un refus croisé que l'annulation de sûreté a réparé sans le détecter (D-081). **Validation ajoutée :** l'essai du testeur `EC-21 … lateDebit=APPLIED` est suivi d'un rapprochement qui nomme la mise, le joueur et le montant, et lève `LATE_DEBIT_REPORTED` ; une annulation de sûreté qui a réellement rendu de l'argent (débit `REFUSED` chez nous, mouvements débit puis annulation chez le portefeuille) est listée à part.

### J3-M3 — Détection des encaissements systématiques juste avant l'arrêt

- **Propriétaire :** Mariam (attribution proposée, Q-6). **Dossiers :** `services/bets/`.
- **À produire :** requête ou tâche périodique qui signale les comptes dont les encaissements manuels tombent anormalement près de l'instant d'arrêt ; seuils configurables ; signalement dans `audit_log`, sans action automatique sur le compte.
- **Dépendances :** J2-M4. **Décision prise (2026-11-28) :** Q-6 — Mariam en est propriétaire ; signalement seul, aucune action automatique sur le compte (D-028). **Décision requise :** Q-6, partie ouverte (seuils ; suite donnée par Bet360 à un signalement).
- **Validation :** un joueur simulé qui encaisse toujours dans les 50 ms avant l'arrêt est signalé ; un joueur à cible fixe ne l'est pas.

### J3-K1 — Moteur actif et secours

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** verrou à durée limitée dans Redis ; reprise par le secours en moins de 10 s ; à la reprise : manche interrompue invalidée (événement durable), graine de la manche invalidée révélée quand même, position dans la chaîne reprise sans réutiliser ni sauter de graine, nouvelle manche ouverte ; protection contre deux moteurs actifs.
- **Dépendances :** J2-K3.
- **Validation (`npm run test:integration`) :** moteur actif tué en `BETTING`, en `RUNNING`, en `CRASHED` : le secours publie l'invalidation et ouvre une manche en moins de 10 s (mesuré) ; la graine révélée de la manche invalidée se vérifie avec `verifyRound` ; jamais deux manches ouvertes en même temps ; l'indice de chaîne est strictement monotone à travers la bascule.
- **Ajout J1-A3 (2026-11-28).** (D-059) la prise du verrou incrémente l'époque ; la « protection contre deux moteurs actifs » est l'écriture conditionnelle de J2-K3, sans changement de contrat ; le moteur qui reprend continue la numérotation à `lastSeq + 1` et son premier événement sur la manche interrompue est `engine.round_voided`. **Validation ajoutée :** ancien moteur figé pendant la bascule puis relâché → aucune de ses écritures n'aboutit ; une décision d'encaissement écrite avant la bascule reste acquise, la manche est invalidée ensuite.
- **Ajout J2-A2 (2026-12-01, EC-52, EC-53, D-086 point 3) — c'est le cœur de la tâche, et il passe avant le verrou.** Aujourd'hui un moteur relancé après une panne **réelle** ouvre une manche neuve et ne dit rien de la manche interrompue : elle n'est jamais invalidée, sa graine jamais révélée, ses mises restent `ACTIVE` et débitées (30 000 F et 25 000 F dans les essais du testeur). À livrer, **en deux temps** :
  1. **La reprise, dans le démarrage du moteur assemblé** (`createEngineRuntime`, puis `start()` ou `startManual()`), quelle que soit l'origine de l'époque. Manche laissée en `BETTING` ou `RUNNING` : le **premier** événement du nouveau moteur est `engine.round_voided` (`reason: 'ENGINE_FAILOVER'`, `voidedInState` = l'état laissé, graine et point d'arrêt de la manche révélés), avec l'état public et `round.voided` dans le même lot ; puis `engine.round_settled` à la réception de `bets.round_closed` ; puis une nouvelle manche à l'indice de chaîne suivant. Manche laissée en `CRASHED` : pas d'invalidation, le résultat est acquis ; `engine.round_settled` à la réception de `bets.round_closed`. Manche déjà invalidée et pas encore archivée : `engine.round_settled` avec `voided: true`. L'état laissé se lit dans l'état public **et** le dernier événement du flux, écrits dans le même lot ; s'ils se contredisent, le moteur refuse de démarrer. Les entrées non acquittées de l'ancien moteur sont relues et reçoivent leur refus.
  2. **Le verrou et le secours** (fiche d'origine), par-dessus. Lire la configuration avant de prendre l'époque, ou écrire qu'une époque peut être « brûlée » (D-078 point 5).
  - **Validation ajoutée, non négociable :** les essais `EC-52 OPEN` (deux) et `EC-53 OPEN` de `tests/src/integration/service-crashes.integration.test.ts` réussissent **tels qu'ils sont écrits** — ils tuent le processus du moteur (`SIGKILL`), relancent un moteur à l'époque 2 par `createEngineRuntime`, attendent la durée des mises plus 2,5 secondes, puis exigent : la manche interrompue invalidée par un événement durable, **aucune mise `ACTIVE`**, **soldes égaux à ceux d'un remboursement complet** (encaissement confirmé avant la panne conservé), manche `SETTLED` en base. Koffi ne modifie pas ces essais ; ils sont des `it.fails` : dès qu'ils réussissent ils comptent en échec, et c'est **Seydou** qui les retourne en confirmant la correction. Les essais voisins du même fichier (« what holds today ») restent verts : numérotation sans trou, époques croissantes, indices de chaîne 0, 1, 2… sans saut ni réemploi, rien payé deux fois.
  - **Aussi :** essai du moteur lui-même pour chacun des cinq états laissés (aucune manche, `BETTING`, `RUNNING`, `CRASHED`, invalidée non archivée) contre Redis ; graine révélée vérifiée par `verifyRound` ; une décision d'encaissement écrite avant la panne reste acquise et payée une fois ; `ROUND_LEFT_OPEN` ne se lève plus dans ces scénarios (avec Mariam, J3-M1).
  - **Tant que le point 1 n'est pas intégré et confirmé par Seydou, `RUNBOOK.md` §5 garde sa ligne « non couvert » et rien n'est mis devant un joueur.**

### J3-K2 — Processus du moteur et mesures

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`.
- **À produire :** point d'entrée du processus (chaîne jetable si `SEED_CHAIN_SOURCE=ephemeral`, interface de lecture du coffre de secrets sinon, sans implémentation de coffre réel) ; journalisation de tout accès à la chaîne ; mesures de délai de traitement d'un encaissement et de retard de la boucle d'événements ; arrêt propre.
- **Dépendances :** J2-K2, J2-K3.
- **Validation :** le moteur démarre seul contre Redis et enchaîne des manches ; `SEED_CHAIN_SOURCE=ephemeral` refusé si `NODE_ENV=production` ; les journaux d'une manche complète ne contiennent ni graine non révélée ni point d'arrêt avant `CRASHED` (recherche automatisée).
- **Ajout J2-A2 (2026-12-01).** (D-086 point 1) mesure du retard de la boucle d'événements et du délai entre la lecture d'une demande d'encaissement et sa décision ; nouveau critère de J2-K2 : 99e centile d'un battement ≤ 5 ms, aucune demande retardée de plus de 50 ms — le cas des 10 000 cibles identiques est mesuré et consigné, l'étalement des décisions automatiques n'est mis en œuvre que si J5-S4 le demande. (D-086 point 2) borne de la mémoire des réponses d'encaissement documentée et dimensionnée. (D-080) compteur des entrées de flux écartées, par flux. (D-074, D-086 point 5) entrée `@shivala/engine/testing` pour les doublures, retirées de l'entrée principale, avec Seydou et Mariam pour leurs imports. (D-078) constantes de flux lues dans `@shivala/protocol`. (D-071) mesure de l'écart entre l'horloge du moteur et celle de la base. (EC-51) `verify-round` : `-h` en position de valeur. `VERSION` du paquet.
- **Ajout J3-A0 (2026-12-02, D-091, D-094) — ce qui reste de J3-K1 arrive ici.** (1) Le processus passe **toujours** par `createEngineCandidate` ; l'époque fournie (`takeEpochAndReadPosition`) est réservée aux essais et refusée hors développement (D-094 point 4). (2) Avant de demander le verrou, le candidat vérifie **à blanc, en lecture seule**, tout ce que le démarrage vérifiera (position, cohérence des curseurs, chaîne et sel contre la manche laissée) ; le contrôle est refait après la prise ; le processus sort en erreur avec le code du refus (D-094 point 5). (3) Demande d'encaissement lue pendant qu'une manche reprise est la manche vivante : `ROUND_NOT_RUNNING` (laissée en `BETTING`, `RUNNING` ou invalidée) ou `CASHOUT_TOO_LATE` (laissée en `CRASHED`), jamais `BET_NOT_FOUND` (D-094 point 3). (4) `active-lock.ts` lit `REDIS_KEYS.engineActiveLock` (D-091). (5) Mesure « verrou tenu / rôle du candidat / époque », et proposition avec Mariam pour l'alerte « plus de moteur actif ». (6) Arrêt propre : comportement actuel conservé (la manche en cours est laissée au successeur, qui l'invalide) **jusqu'à la réponse à Q-27**. **Validation ajoutée :** deux processus candidats réels — l'actif tué (`SIGKILL`), puis figé (`SIGSTOP`) plus de 3 s puis relâché : une seule invalidation, aucune écriture de l'ancien, bascule en moins de 10 s (avec Seydou) ; candidat à la chaîne de graines erronée lancé à côté d'un moteur sain : il ne prend jamais le verrou.

### J3-A1 — Lancement en une commande

- **Propriétaire :** Awa. **Dossiers :** configuration racine, `README.md`.
- **À produire :** `npm run dev` : infrastructure, migrations, configuration de test, portefeuille simulé, moteur, mises, passerelle ; `npm run dev:down` ; jetons de session de test documentés ; script de joueur minimal en ligne de commande pour constater une manche.
- **Dépendances :** J3-Y2, J3-M1, J3-K2.
- **Validation :** sur un dépôt fraîchement cloné : `npm install && cp .env.example .env && npm run dev` puis, en moins de 60 s, un client WebSocket de test reçoit `round.betting`, `round.started`, `round.crashed` dans l'ordre.
- **Ajout J1-A3 (2026-11-28).** (D-060) Redis démarre avec un compte par service et des droits limités à ses canaux ; fichier de droits dans la configuration d'infrastructure, sans mot de passe réel dans le dépôt.
- **Ajout J2-A2 (2026-12-01).** **En tête de tâche, sur la première machine qui a Docker (donc avec une personne) : `npm run dev:infra` puis `npm run test:integration` sur l'image PostgreSQL 17 de `docker-compose.yml`** — critère reporté deux fois (J2-A1, J2-A2), qui **bloque la clôture du jalon 3** ; le résultat, ou l'impossibilité, est écrit au journal. (D-085 point 8) `REVOKE CREATE, TEMPORARY ON DATABASE … FROM PUBLIC` ; un serveur PostgreSQL par environnement (les rôles de groupe sont communs au serveur). (D-060) comptes Redis par service : le moteur seul écrit `engine-events`, le service de mises seul `bets-events`, les passerelles seules `engine-commands`. Redis configuré pour ne rien évincer (`noeviction`, D-007) et pour persister les flux : réglages écrits, à faire relire. **Ajout J3-A0 (2026-12-02) :** le fichier de droits Redis suit le tableau de D-091 (le verrou et l'époque au seul compte du moteur ; les noms de session au seul compte des passerelles) ; secrets des appels internes (D-093) fournis par l'environnement, valeurs de développement publiques et marquées comme telles.
- **Ajout relecture vague 1 (2026-11-28, D-072, D-075).** Le lancement crée les comptes de connexion membres des rôles de groupe et démarre le service de mises sous `shivala_bets` ; PostgreSQL démarre avec `track_commit_timestamp = on` (déjà dans `docker-compose.yml` et `scripts/dev-infra-local.sh`) ; mesure de l'écart d'horloge entre le moteur et la base (D-071).
- **Ajout du 2026-12-02 au soir (D-096 à D-098).** `npm run dev` lance la plateforme simulée avec le portefeuille simulé, en `BET360_INTEGRATION_MODE=simulated` ; « jetons de session de test documentés » devient : `README.md` dit comment obtenir un jeton de Jon Do (`POST /sim/session`) et le script de joueur en ligne de commande s'en sert. **Validation ajoutée :** le script joue une manche avec Jon Do et affiche un solde de départ de 5 000 000 ; la même pile lancée avec `NODE_ENV=production` refuse de démarrer et nomme le motif.

### J3-S1 — Tests de bout en bout par WebSocket

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** joueurs scriptés contre la pile lancée : manche complète (mise, encaissement manuel, encaissement automatique, perte) avec contrôle des soldes ; chaque demande rejouée en double au niveau WebSocket ; coupure et reconnexion à chaque état avec comparaison de `state.sync` à l'état réel ; joueur déconnecté dont l'encaissement automatique s'exécute ; seconde session du même compte ; écart d'affichage entre deux clients (cible < 200 ms).
- **Dépendances :** J3-A1, J3-Y3, J3-K1.
- **Validation :** `npm run test:e2e` (commande ajoutée par Seydou dans `tests/`) passe ; matrice de `TEST-REPORT.md` remplie pour SPEC §5 et « Reprise après coupure réseau ».
- **Ajout J2-A2 (2026-12-01).** **En tête de tâche (vague 0), confirmations dans `TEST-REPORT.md` :** les deux `it.fails` passés en `it` par le coordinateur (EC-50 a, EC-54) et celui que la clôture rend vert (EC-41 (6)) — clôture confirmée ou contestée ; EC-46 (a) et EC-49 : leurs `it.fails` deviennent des constats de la règle retenue (plafond de quatre changements ; forme libre du `requestId`) ; retrait du contournement du banc après J3-CK1 et verdict sur EC-55. **Vérification de J2-M5, livrée après J2-S1 :** service de mises du banc sous un compte membre de `shivala_bets` (D-085) ; préavis au niveau de la base et du service sur les cinq clés, plafond de quatre changements, annonce validée en retard, verdict rendu une fois ; `rounds.opened_at` et l'archive de `recentRounds` comparés à `round.betting` (EC-34). **Essais ajoutés :** EC-52 et EC-53 retournés après J3-K1 ; EC-43 (événement étranger à une position appliquée, sur le service réel) ; EC-44 (arrêts répétés pendant les placements) ; file BullMQ avec deux répliques ; ordre de `playerState` (D-077) ; EC-27 par WebSocket ; EC-54 : sur 1 000 manches, une mise envoyée à la réception de `round.betting` n'est jamais refusée `ROUND_NOT_FOUND` (D-083).
- **Ajout J3-A0 (2026-12-02).** **En tête, avant la vague 1 :** mise à jour des listes figées de `tests/src/contracts/` après J3-A0 (cinq essais et une erreur de typage, liste exacte au journal du 2026-12-02), en examinant ce que chaque nom nouveau peut porter : `engineActiveLock`, `sessionGeneration`, le canal `sessions`, et **les clés par joueur `shivala:session:owner:*`, qui ne sont pas dans `REDIS_KEYS`** ; confirmation de EC-52, EC-53, EC-47 (b). **Essais ajoutés :** deux candidats au rôle de moteur dans deux processus, l'actif tué puis figé (après J3-K2) ; deux passerelles, éviction d'une session, signal perdu (D-092).
- **Ajout du 2026-12-02 au soir (D-095 à D-098).** **En tête, avant la vague 1 :** listes figées après le vingtième code d'alerte (`spec-coverage.test.ts`, deux essais ; `documents.test.ts`, l'`it.fails` EC-56 — liste exacte au journal) ; confirmation de EC-56 ; l'essai « EC-36 — FACTS » reste vrai pour le signal, son commentaire est à revoir (D-095). **Dans la tâche :** le critère du propriétaire du produit **par WebSocket** — Jon Do, muni d'un jeton de la plateforme simulée, mise, encaisse, perd, annule, à travers la passerelle, et son solde au portefeuille est juste au franc près à chaque étape (scénario de `INTEGRATION-SIMULEE.md` §B.3) ; client évincé qui revient avec le même jeton ; compteur de générations supprimé en cours de session.

### J3-S2 — Sécurité de la passerelle

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** capture de toutes les trames reçues par un client pendant 1 000 manches et preuve qu'aucune ne permet de connaître le point d'arrêt avant `round.crashed` (contenu, mais aussi cadence et taille des messages) ; encaissement après l'arrêt ; `betId` d'autrui ; jeton expiré ou rejoué ; messages hors protocole, surdimensionnés, en rafale ; `playerId` ou montant falsifié.
- **Dépendances :** J3-A1, J3-Y3.
- **Validation :** chaque tentative est refusée et consignée ; tout succès d'une attaque est un écart bloquant dans `TEST-REPORT.md`.
- **Ajout J2-A2 (2026-12-01).** (EC-30) décisions d'encaissement falsifiées injectées dans `engine-events` sur les services réels — autre joueur, multiplicateur au-dessus du maximum, `AUTO` hors cible, `MAX_PAYOUT` hors seuil, manche non `RUNNING` — : aucun crédit, alerte, événement conservé ; et décision **plausible mais fausse** (multiplicateur sous la cible mais au-dessus du point d'arrêt) : signalée à l'arrêt (D-084 point 7). (D-087) aucune entrée de `history.rounds` ne porte le `seedHash` de la manche en cours.
- **Ajout J3-A0 (2026-12-02).** (D-094 point 2) reprise après panne, sur les services réels : une mise placée **entre** l'écriture de l'invalidation dans Redis et son application par le service de mises est remboursée ou annulée, jamais gagnante, jamais remboursée deux fois ; une décision d'encaissement injectée après l'invalidation ne paie rien. (D-091) suppression du verrou ou écriture de l'époque avec le compte du service de mises ou d'une passerelle : refusées. (D-093) appel à l'API interne non signé, mal signé, rejoué, périmé, ou signé avec le secret du portefeuille : refusés. (D-092) un signal de session forgé avec le compte d'un autre service : refusé.
- **Ajout du 2026-12-02 au soir (D-097).** Les sept verrous de la simulation, un essai chacun : passerelle en mode réel à qui l'on présente le jeton de référence et un jeton fraîchement signé avec la clé de développement publiée — refusés, alerte `SIMULATED_TOKEN_PRESENTED` ; chaque service lancé hors développement avec `BET360_INTEGRATION_MODE=simulated`, avec une clé `dev-sim-…`, avec un secret `dev-only-not-a-secret…` — refus de démarrer ; plateforme simulée injoignable depuis une autre interface que `127.0.0.1` ; jeton jamais présent dans un journal ni dans Redis.
- **Ajout J1-A3 (2026-11-28).** (D-060) écriture étrangère dans un flux avec le compte d'un autre service, appel non authentifié à l'API interne : refusés. (EC-25) `history.rounds` et le journal des manches invalidées observés pendant 1 000 manches avec `secrecy-monitor.ts` : jamais la manche en cours.

### J3-A2 — Relecture et clôture de J3

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`.
- **À produire :** relecture ; `ARCHITECTURE.md` conforme au code réel ; version `0.3.0` ; note de jalon au décideur.
- **Dépendances :** toutes les tâches de J3.
- **Validation :** les commandes de vérification, `test:integration` et `test:e2e` passent sur `main`.
- **Ajout J2-A2 (2026-12-01).** Conditions de clôture du jalon 3 fixées d'avance : EC-52 et EC-53 clos **et confirmés par Seydou** ; EC-55 clos (suite stable dix fois de suite) ; suite d'intégration exécutée sur PostgreSQL 17 ; crochets d'essai verrouillés hors développement (D-084 point 10) ; J2-M5 vérifiée par le testeur. Rouvrir si J3-Y2 le demande : champ `rounds` de `playerState` (D-087).

---

## 7. Jalon 4 — Client de jeu

But : à la fin de J4, le jeu est jouable de bout en bout sur mobile avec des visuels provisoires originaux, et rien dans le code du navigateur ne révèle ni ne calcule le point d'arrêt.

J4-I1 à J4-I5 commencent **dès la clôture de J1**, en parallèle de J2 et J3, contre un serveur scripté qui rejoue des séquences de messages conformes à `PROTOCOL.md`.

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 1 | J4-I1 | Non : socle (une seule développeuse sur ce jalon) |
| 2 | J4-I2, J4-I3 | Indépendantes l'une de l'autre ; même propriétaire, donc à la suite |
| 3 | J4-I4, J4-I5 | Idem ; après J4-I2 |
| 4 | J4-I6 | Non ; **après J3-A1** |
| 5 | J4-S1 | Non ; après J4-I6 |
| 6 | J4-A1 | Non : clôture |

### J4-I1 — Socle du client et serveur scripté

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** proposition motivée du moteur de rendu (Canvas 2D, PixiJS ou Phaser) et de l'outil de construction, avec le poids mesuré de chaque option, à faire consigner par Awa dans `DECISIONS.md` ; application minimale ; `npm run dev -w @shivala/game-client` et `npm run build -w @shivala/game-client` ; script de contrôle du poids ; serveur WebSocket scripté pour le développement (séquences : manche normale, arrêt à 1,00x, reconnexion, refus).
- **Dépendances :** J1-Y1, J1-CY1 (protocole version 2).
- **Validation :** `npm run build -w @shivala/game-client` produit un lot ; `npm run size -w @shivala/game-client` échoue au-delà de 1 Mo au premier chargement (SPEC §9) ; la page se charge sur une largeur de 360 px et affiche les messages du serveur scripté.
- **Ajout J2-A2 (2026-12-01, D-087).** Le client parle le protocole **version 6**. Proposer, avec Yao, la borne haute de `growthRatePerMs` qu'une animation supporte (reste de EC-48) ; Awa l'inscrit.

### J4-I2 — Connexion, reprise et état local

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** client WebSocket avec jeton ; reconnexion automatique avec attente croissante ; reprise par `state.sync` ; estimation du décalage d'horloge à partir du battement ; génération des `requestId` et renvoi de la même demande (même `requestId`) après coupure ; état local dérivé **uniquement** des messages du serveur ; **un seul module** convertit entre l'affichage et les centièmes du fil (D-045).
- **Dépendances :** J4-I1, J1-Y1.
- **Validation (`npm test -w @shivala/game-client`) :** séquence scriptée avec coupure en `RUNNING` → l'état local après `state.sync` égale celui du script ; une demande sans réponse est renvoyée avec le même `requestId` ; aucun message entrant n'est utilisé sans passer par `parseServerMessage` ; conversion testée dans les deux sens (« 2,5 » → `250` ; `237` → « 2,37x » ; `100000` → « 1 000,00x »), et aucun autre fichier ne divise ni ne multiplie par 100.
- **Ajout J1-A3 (2026-11-28).** (D-062) les `requestId` sont des UUID version 4 tirés de `crypto.getRandomValues` ; une nouvelle mise après un refus ou une annulation porte un nouvel identifiant (D-054).
- **Ajout J2-A2 (2026-12-01, D-087, EC-49).** Le schéma n'impose aucune forme au `requestId` : c'est le client qui garantit l'aléa. **Validation ajoutée :** aucun `requestId` n'est construit autrement que par `crypto.randomUUID()` ou `crypto.getRandomValues` (recherche automatisée dans le code du client) ; après `REQUEST_ID_CONFLICT`, la demande repart avec un identifiant neuf.

### J4-I3 — Scène de la course dans la jungle

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** scène pilotée par les événements (tableau de SPEC §10) : aventurier adulte à l'arrêt et compte à rebours en `BETTING` ; départ et décor en parallaxe à `round.started`, multiplicateur calculé depuis `startedAt` avec la fonction partagée de J1-K3 et le `growthRatePerMs` de la manche (`publicConfig`, D-046), jamais une valeur codée en dur ; changement de décor et d'animal aux paliers 2x, 10x, 100x ; capture à `round.crashed`, multiplicateur figé, graine affichée ; mode allégé ; son coupé par défaut. **Visuels provisoires entièrement originaux** (formes et couleurs simples), aucun nom, personnage ni visuel repris d'un jeu existant.
- **Dépendances :** J4-I1, J1-K3.
- **Validation :** sur le serveur scripté, chaque ligne du tableau de SPEC §10 est observable ; l'animal poursuivant et le moment de la capture ne dépendent que de `round.crashed` et des paliers franchis (test : deux manches de points d'arrêt différents produisent des images identiques jusqu'à l'instant du premier arrêt) ; le mode allégé tient 30 images par seconde avec le processeur bridé ×4 dans les outils du navigateur (mesure consignée).

### J4-I4 — Panneaux de mise et d'encaissement

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** deux panneaux HTML par-dessus la scène : montant, cible d'encaissement automatique, miser, annuler, encaisser ; solde ; gain affiché à `bet.cashed` ; message clair pour chaque code de refus ; montants en francs CFA entiers ; boutons désactivés hors de l'état qui les autorise (confort d'affichage seulement : le serveur reste l'arbitre) ; bornes de saisie lues dans `publicConfig` de la manche (D-046) ; la cible affichée après la mise est celle de `bet.accepted` (D-045).
- **Dépendances :** J4-I2.
- **Validation (`npm test -w @shivala/game-client` et serveur scripté) :** le gain affiché est celui de `bet.cashed`, jamais un calcul local ; un double appui sur « Miser » n'envoie qu'une demande ou deux demandes au même `requestId` ; chaque code d'erreur de `packages/protocol` a un libellé ; saisie d'un montant non entier impossible.
- **Ajout J1-A3 (2026-11-28).** (D-054) après `bet.rejected` ou `bet.cancelled`, le panneau redevient libre dans la même manche ; pendant qu'une annulation est en attente, il reste occupé. (D-057) le libellé de `WALLET_UNAVAILABLE` ne promet pas plus que l'annulation du prélèvement. (D-062) le solde affiché est celui des messages du serveur, jamais augmenté d'un gain par le client.

### J4-I5 — Historique et page de vérification de l'équité

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** liste des dernières manches (point d'arrêt, graine) ; page publique de vérification : le joueur saisit ou sélectionne une manche, la page recalcule le point d'arrêt et le chaînage **dans le navigateur** avec `@shivala/fairness` et affiche chaque étape ; lien vers `FAIRNESS.md` et vers le code de calcul.
- **Dépendances :** J4-I2, J1-K1, J1-K2, J2-K4, J3-M1 (source de l'historique ; scriptée en attendant). **Décision prise (2026-11-28) :** D-039 — la page recalcule chaque manche avec la marge et le multiplicateur maximal publiés pour **cette** manche (lus dans l'historique), jamais avec des valeurs codées en dur ; D-040 — même arithmétique entière que le serveur (`FAIRNESS.md` §6) ; D-052 — la page compare toujours au point d'arrêt publié et n'écrit « vérifiée » que sur le verdict `VERIFIED` de J2-K4 ; elle affiche les paramètres utilisés.
- **Validation :** la page redonne le point d'arrêt des vecteurs figés de J1-K1 ; une graine altérée affiche un échec explicite ; la page fonctionne sans connexion au serveur de jeu une fois chargée.
- **Ajout J1-A3 (2026-11-28).** (D-056) la page publique présente le journal des manches invalidées (manche, motif, état, graine, point d'arrêt qu'elle aurait eu, proportion) et permet de vérifier chacune ; (D-055) elle affiche les paramètres du tirage en vigueur et les changements annoncés avec leurs deux instants. Sources scriptées en attendant J3-M1.

### J4-I6 — Jouable de bout en bout sur mobile

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** branchement sur la pile réelle (`npm run dev`) ; corrections d'intégration ; contrôle sur gabarits mobiles (360 px et 414 px de large), réseau 3G simulé, coupures.
- **Dépendances :** J3-A1, J4-I2 à J4-I5.
- **Validation :** contre `npm run dev`, un joueur de test mise, encaisse, perd, se reconnecte, vérifie une manche ; premier chargement < 1 Mo et jeu utilisable en profil « 3G lente » des outils du navigateur ; aucune erreur dans la console sur dix manches.

### J4-S1 — Vérification du client

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** tests de bout en bout dans un navigateur sans interface ; inspection du lot livré et des trames : rien ne contient, ne calcule ni ne laisse deviner le point d'arrêt avant `round.crashed` (code, animation, cadence) ; le client n'envoie jamais de multiplicateur ni de gain ; poids ; 3G ; reconnexion ; recherche de ressemblance avec un jeu existant (noms, personnages) dans les textes et ressources.
- **Dépendances :** J4-I6.
- **Validation :** `npm run test:e2e` étendu passe ; matrice de `TEST-REPORT.md` remplie pour SPEC §10 et les lignes « client » de SPEC §9.

### J4-A1 — Relecture et clôture de J4

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`.
- **À produire :** relecture ; décision de rendu consignée ; version `0.4.0` ; liste de ce que le designer devra fournir (ressources, formats, poids) ; note de jalon au décideur.
- **Dépendances :** toutes les tâches de J4.
- **Validation :** toutes les commandes de vérification passent sur `main`.

---

## 8 bis. Jalon 6 — Back-office et plateforme multi-opérateurs

But : à la fin de J6, deux opérateurs de démonstration, **`demo-xof` (XOF) et `demo-eur` (EUR, avec des centimes)**, jouent la même salle, chacun avec son portefeuille simulé, ses limites et ses joueurs ; leur personnel suit le direct, change une limite à deux personnes avec préavis, suspend son jeu, sort ses chiffres et ses exports CSV, traite un joueur ; aucun ne voit les données de l'autre ; les livres de chaque opérateur sont justes **à l'unité mineure près** (le franc, le centime). Référence : [`BACKOFFICE.md`](BACKOFFICE.md) (validé le 2026-12-04) ; décisions D-099 à D-118.

**Porte d'entrée (D-100) : franchie le 2026-12-04 (D-113).** Dossier validé, Q-28 à Q-31 et Q-33 à Q-37 tranchées, Q-32 retirée, construction lancée. **La condition « après la clôture de J3 » est levée** : le propriétaire veut avancer (ce qui reste ouvert de J3 est ci-dessous). **J5 passe toujours après J6** et vérifie la version multi-opérateurs. Une seule salle partagée (D-102) : les trois tâches conditionnelles J6-K2, J6-M6, J6-Y3 sortent de la V1.

**Ampleur.** 21 tâches en 6 vagues (0 à 5), dont J6-A3 ajoutée le 2026-12-05. Par personne : Awa 3, Mariam 5, Koffi 1, Yao 2, Inès 7, Seydou 3.

### Ce qui reste ouvert du jalon 3, et pourquoi cela ne bloque pas J6 (2026-12-04)

| Reste de J3 | Qui | Effet sur J6 |
| --- | --- | --- |
| **J3-M2** — rapprochement quotidien (débit tardif de EC-21, annulation de sûreté qui a rendu de l'argent) | Mariam | Ne bloque que **J6-M4** (rapprochement par opérateur) : Mariam le fait d'abord en mono-opérateur, puis l'étend en J6-M4, ou directement par opérateur si J6-M3 est intégrée avant. Aucune autre tâche J6 n'en dépend |
| **J3-M3** — détection des encaissements systématiques (signalement seul, D-028 ; seuils : Q-6) | Mariam | Aucun. Le signalement apparaîtra dans la fiche joueur (D2) quand il existera ; l'écran affiche « aucun signalement » en attendant |
| **J3-S2** — sécurité de la passerelle (injection dans les flux, EC-30 ; archive servie, EC-25, EC-34 ; appels internes forgés) | Seydou | Aucun pour construire. Seydou la fait sur la passerelle mono-opérateur ou la reprend sur la version 8 ; à faire avant J6-S1 de préférence (même terrain) |
| Validation de la **version 7** du protocole par Awa (« à valider par la relecture d'Awa », trois mentions dans `PROTOCOL.md`) ; `CHANGELOG.md` et README du protocole à la version 7 (EC-58) | Awa | Aucun : la version 8 part de la version 7 telle qu'elle tourne ; la relecture de la 7 se fait avec celle de la 8 (J6-Y1), au plus tard en J6-A2 |
| **EC-55** — essais d'intégration qui tombent encore (trois essais du service de mises et de la base) ; dix exécutions vertes de suite non démontrées | Mariam, Seydou | Aucun pour construire ; mais toute tâche J6 qui touche `services/bets` ou `db` hérite du risque : ses essais d'intégration tournent au moins trois fois de suite avant livraison |
| **EC-57** côté service de mises ; **EC-36** à l'exécution (essai à deux passerelles) ; EC-21 (P-3), EC-50 (d), EC-12, EC-51, EC-43 | Mariam, Yao, Seydou ; Bet360 pour P-3 | Aucun pour construire. EC-36 se rejoue en J6-S1 avec la clé de session (opérateur, joueur) |
| **J3-A1** — la suite d'intégration sur l'image `postgres:17-alpine` (Docker, D-089) | Coordinateur | Aucun pour construire ; reste une condition de clôture, de J3 comme de J6 |
| **J3-A2** — relecture et clôture de J3 ; **J4-A1** — clôture de J4 | Awa | Se font en parallèle de J6 ; J6-A2 ne clôt pas J6 avant J3-A2 |

**Ordre conseillé par personne**, pour que les deux jalons ne se marchent pas dessus : Mariam termine J3-M2 avant J6-M3 (même fichiers du service de mises) ; Yao relit avec Awa la version 7 au début de J6-Y1 ; Seydou fait J3-S2 avant J6-S1.

### Devises à centimes : ce que chaque service doit migrer (D-114)

Tout le code d'argent actuel suppose des **francs entiers**. Après J6, un montant est un **entier d'unités mineures de la devise de son opérateur** (franc pour XOF, centime pour EUR et USD) et voyage avec sa `currency`. Les formules ne changent pas (gain = ⌊ mise × multiplicateur en centièmes / 100 ⌋ ; exposition et seuil d'encaissement d'office idem) : elles s'appliquent en unités mineures, donc le gain est arrondi au centime inférieur en EUR et en USD. Ce qui doit changer, propriétaire par propriétaire (détail dans chaque fiche) :

| Où | Aujourd'hui | Après J6 | Tâche |
| --- | --- | --- | --- |
| Base (`db/`) | `BIGINT` de francs ; devise implicite | `BIGINT` d'unités mineures ; `operators.currency` ; colonne `currency` sur `bets`, `wallet_tx`, crédits refusés et versements, égale à celle de l'opérateur (déclencheur) ; limites de configuration en unités mineures | J6-M1 |
| Connecteur portefeuille | `amount` en francs, `currency` absente des mouvements, `session/validate` refuse tout sauf XOF | Contrat `1.1.0` : `amount` en unités mineures, `currency` obligatoire et vérifiée dans `debit`, `credit`, `rollback` ; devise de l'opérateur acceptée dans `session/validate` ; plateforme simulée : comptes `demo-xof` (5 000 000 F) et `demo-eur` (5 000,00 € = `500000`) | J6-M2, J6-M5 |
| Service de mises | `amountXofSchema`, configuration globale, limites en francs | Limites de l'opérateur en unités mineures ; refus d'une mise dont la `currency` n'est pas celle de l'opérateur ; gain, exposition, seuil d'encaissement d'office calculés en unités mineures (`BigInt` si le produit dépasse l'entier sûr) ; fil public et mesures avec la devise | J6-M3 |
| Rapports | — | Chiffres par devise ; relevé mensuel dans la devise de l'opérateur ; consolidé indicatif seulement (D-115) ; CSV avec unités mineures, `currency` et unités principales | J6-M4 |
| Moteur | Aucun montant hormis la mise et le seuil en multiplicateur | **Rien à migrer** pour l'argent : il reçoit `amount` (opaque pour lui) et `forcedCashoutCents` ; il ne connaît plus que la configuration de salle | J6-K1 |
| Passerelle et protocole | `amount` en francs dans `bet.place`, `bet.*`, `feed.*`, `state.sync` | Version 8 : même champ `amount`, entier d'unités mineures de la devise de la session ; la session et `state.sync` portent `currency` et son exposant ; aucune décimale dans une trame | J6-Y1 |
| Client de jeu | Affiche des francs | Affiche et saisit en unités principales selon l'exposant (« 12,50 € ») ; convertit avec `parseDecimalAmount` ; refuse une saisie XOF avec des centimes | J6-I7 |
| Back-office | — | Montants en unités mineures avec `currency` ; affichage selon l'exposant ; consolidé marqué « indicatif » | J6-Y2, J6-I1 à J6-I6 |
| Essais du testeur | Comptes au franc près | Comptes à l'unité mineure près ; un opérateur en EUR dans chaque essai à deux opérateurs | J6-S1, J6-S3 |

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 0 | **J6-A1** (contrats) — **faite le 2026-12-04** ; **J6-A3** (lot des demandes de contrat) — **faite le 2026-12-05** | Non : tout en dépend |
| 1 | J6-M1 (schéma), J6-M2 (portefeuilles), J6-K1 (salle, pause), J6-Y1 (passerelle, protocole 8, lanceur), J6-I1 (socle de l'application, contre des doublures) | Oui, entre elles |
| 2 | J6-M3 (mises multi-opérateurs, après J6-M1, J6-M2, J6-K1), J6-Y2 (API du back-office, après J6-M1), J6-M5 (contrat portefeuille 1.1) | Oui, entre elles |
| 3 | J6-M4 (rapports, clôtures, exports ; après J6-M3 et J3-M2), J6-I2, J6-I3, J6-I4, J6-I5, J6-I6 (écrans, branchés sur J6-Y2 au fil de l'eau), J6-I7 (client de jeu, après J6-Y1) | Oui, sauf au sein des tâches d'Inès (une développeuse : I2 → I3 → I5 → I4 → I6, I7 quand J6-Y1 est intégrée) |
| 4 | J6-S1, J6-S2, J6-S3 | Oui, entre elles ; après l'intégration des vagues 1 à 3 |
| 5 | J6-A2 | Non : clôture |

**Règle de migration (D-118).** Chaque service passe des contrats mono-opérateurs de la racine de `@shivala/protocol` à ceux de l'entrée **`@shivala/protocol/multi-operator`**, qui portent les mêmes noms : changer l'import, puis suivre le compilateur. Les contrats mono-opérateurs restent jusqu'à J6-A2, pour qu'aucun service ne casse celui d'un autre en route. Les codes réservés (`RESERVED_MULTI_OPERATOR_ERROR_CODES`, `RESERVED_MULTI_OPERATOR_ALERTS`) entrent dans `ERROR_CODES` et `OPERATIONAL_ALERTS` — par un commit d'Awa — au moment où la tâche qui les lève est intégrée. **Fait le 2026-12-05 (J6-A3, D-119) pour les deux codes du joueur ; les alertes entrent toutes ensemble à J6-A2**, avec les listes figées du testeur. Une route ou une version nouvelle d'après J6-A1 vit dans un catalogue `…_ADDITIONS` ou sous un nom `…V2` jusqu'à J6-A2 (D-119). Les données de développement (base, Redis) sont effacées au passage.

### J6-A1 — Contrats du multi-opérateurs et du back-office (faite le 2026-12-04)

- **Propriétaire :** Awa. **Dossiers :** `packages/protocol/src/shared/`, `src/internal/multi-operator/` (nouveau), `src/backoffice/` (nouveau), `docs/`.
- **Produit (D-118).** *Racine, ajouts seulement* : `operatorIdSchema`, `roomIdSchema`, `DEFAULT_ROOM_ID` (`main`), `playerRefSchema` ; `CURRENCIES` = XOF, EUR, USD, `CURRENCY_EXPONENTS` (0, 2, 2), `operatorCurrencySchema` ; montants en unités mineures (`minorUnitsSchema`, `moneySchema`, `signedMoneySchema`…), `parseDecimalAmount`, `formatMinorUnits` ; répartition des seize clés (`GAME_CONFIG_KEY_SCOPES`, `ROOM_GAME_CONFIG_KEYS`, `OPERATOR_GAME_CONFIG_KEYS`), configurations de salle et d'opérateur, cinq clés liées réparties, plages autorisées, entrée de configuration avec sa portée (`scopedGameConfigEntrySchema`) ; codes `GAME_SUSPENDED`, `PLAYER_EXCLUDED` et alertes nouvelles, réservés. *Entrée `multi-operator`* : contrats internes avec (`operatorId`, `playerId`) sous les mêmes noms qu'à la racine (API interne des mises `/internal/v2`, événements avec `roomId`, commande d'encaissement, diffusion, session vérifiée, titulaire de session, crédits refusés) ; noms Redis par salle ; commandes durables **pause** et **reprise** de la salle ; état de jeu d'un opérateur, blocage d'un joueur ; lanceur `POST /operator/v1/launch` (ticket de 60 s) ; routes d'exploitation appelées par le back-office. *Entrée `backoffice`* : rôles et portées, actions avec droits, nombre de validations, réauthentification et audit ; routes `/bo/v1` avec leurs schémas ; codes d'erreur ; préavis de 30 jours aux opérateurs (D-117) ; relevé mensuel (D-117) ; taux et consolidé indicatif (D-115) ; exemples.
- **Pas fait dans J6-A1, et pourquoi.** Le protocole client version 8 (`src/client/`, Yao) : il se propose en J6-Y1 avec Awa, sur la base de ces contrats. `ARCHITECTURE.md` §10 : décrit le contrat ; l'état réel s'écrira en J6-A2.
- **Validation (faite).** Essais de contrat : un joueur sans opérateur est refusé par chaque schéma interne multi-opérateurs qui nomme un joueur ; un montant EUR ou USD en centimes passe, un montant décimal ou flottant est refusé, un montant XOF avec des centimes est refusé ; aucune clé de configuration sans portée ni dans les deux ; chaque route `/bo/v1` déclare ses droits ; exemples valides pour chaque schéma ; `npm test` (liste des essais du testeur à reprendre au journal).

### J6-A3 — Lot des demandes de contrat (faite le 2026-12-05)

- **Propriétaire :** Awa. **Dossiers :** `packages/protocol/src/` hors `client/`, `docs/`, `CHANGELOG.md`.
- **Produit (D-119 à D-129).** Les 25 demandes de contrat notées au journal depuis J6-A1 (Inès J6-I1 et J6-I7 ; Koffi J6-K1 ; Mariam J6-M1/M2, J6-M3, J3-M2 ; Yao J6-Y1 et J6-Y2), en un lot : 20 traitées par un changement de contrat (dont deux en double), 2 refusées avec leur raison (D-127, D-129), 3 renvoyées à leur propriétaire (liste et réponses : entrée « Awa — J6-A3 » du journal). Codes du joueur vivants ; enrôlement du second facteur ; `playerState` v2 ; `drawParameterSchedule` v2 ; messages du moteur d'une salle et publication de `game.state` ; noms Redis de la plateforme ; URL de lancement, nouveau ticket par la page de l'opérateur, pseudo ; routes d'exploitation pour le back-office ; types des réponses du back-office ; portée d'une transaction ; `RECONCILIATION_DISCREPANCY` réservée.
- **Validation (faite).** Essais de contrat pour chaque ajout (`contracts-j6a3.test.ts`, `backoffice-j6a3.test.ts`, `operator-page.test.ts`, `reserved-codes.test.ts`) ; `typecheck`, `lint`, `build`, `npm test` verts ; aucun essai d'un autre propriétaire modifié.

### État de J6 au 2026-12-05 (après J6-A3)

**Fait et intégré.** J6-A1 ; vague 1 (J6-M1, J6-M2, J6-K1, J6-Y1, J6-I1) ; J6-I7 ; J6-Y2 (39 routes servies sur 47) ; J6-M5 ; J3-M2 (rapprochement par opérateur) ; première partie de J6-M3 ; J6-A3.

**En cours.** Fin de J6-M3 et J6-M4 (Mariam) ; écrans J6-I2 à J6-I6 (Inès) ; adaptations du testeur au protocole 8 (Seydou).

**Suites de J6-A3, par personne** (à intégrer avec la tâche en cours de chacun ; aucune ne bloque une autre tâche, sauf mention) :

| Qui | Quoi | Contrat | Bloque |
| --- | --- | --- | --- |
| **Yao** (J6-Y2 suite) | Servir `issueInvitation`, `startEnrollment`, `confirmEnrollment` (`BACKOFFICE_API_ADDITIONS`, D-120) ; ne jamais garder le jeton d'invitation dans le magasin de rejeu (`invitationToken: null` au rejeu) ; refus de connexion d'un compte non enrôlé | `enrollment.ts` | **Oui** : sans elles, aucun compte créé ne se connecte (J6-I6, J6-S2) |
| Yao (J6-Y2 suite) | Validation de `OPERATOR_CREATION` → `initializeOperatorConfig` ; `playerBalance` et `wallet/test` → routes d'exploitation des mises au lieu de `503` ; `KEY_ROTATION` validée sans appel (D-127) ; publier `game.state` `OPERATOR`/`PLAYER` selon `gameStateBroadcastSchema` | `BETS_OPS_API_ADDITIONS`, `engine-broadcast.ts` | Les routes `503` de l'API |
| Yao (passerelle) | Lire `playerStateV2` (limites et état du jeu durables) dès que Mariam la sert ; `drawParameterScheduleV2` pour `parameters.schedule` en version 8 (changement de forme de ce message : à proposer) ; `displayName` dans `state.sync` v8 (D-124) ; `embedOrigin` dans l'URL de lancement si la demande le porte ; préfixes Redis importés du contrat (`launchTicketKey`, `gatewayPresenceKey`) ; dans `PROTOCOL.md`, dire que les deux codes sont dans `ERROR_CODES` | `bets-api-v2.ts`, `launcher.ts`, `platform-keys.ts` | — |
| **Mariam** (J6-M3 fin) | Servir `playerStateV2` et `drawParameterScheduleV2` (`BETS_INTERNAL_API_ADDITIONS`) ; `initializeOperatorConfig`, `playerBalance`, `testOperatorWallet` (`BETS_OPS_API_ADDITIONS`) | `bets-api-v2.ts`, `ops-api.ts` | Les suites de Yao ci-dessus |
| Mariam (J3-M2 suite) | Lever `RECONCILIATION_DISCREPANCY` pour chaque écart autre qu'un débit tardif (D-128) | `alerts.ts` | — |
| Mariam (portefeuille 1.1) | `displayName` facultatif dans la réponse `session/validate` 1.1 (D-124) ; décrire `walletStatementSchema` dans `WALLET-API.md` §12 comme forme provisoire de P-9 (D-128) ; miroir des constantes de portée (`DB_BACKOFFICE_SCOPE_SETTING` = `BACKOFFICE_DB_SCOPE_SETTING`…) dans un essai de `db/` | `WALLET-API.md`, `scope.ts` | — |
| **Koffi** | Publier `game.state` `ROOM` à chaque écriture de `playState` ; remplacer `validateRoomEngineMessage` par `roomEngineBroadcastSchema` | `engine-broadcast.ts` | — |
| **Inès** (J6-I6, J6-I1) | Écrans d'invitation et d'enrôlement (secret et codes montrés une fois, QR code tiré de `otpauthUri` dans la page) ; doublures des trois routes depuis `BACKOFFICE_ADDITION_EXAMPLES` ; remplacer la double dérivation des types par `BackofficeResponse<…>` | `enrollment.ts`, `routes.ts` | — |
| Inès (J6-I7 suite) | Demande d'un nouveau ticket à la page de l'opérateur quand `embedOrigin` est donné (`operator-page.ts`, `readLaunchLocation`) ; afficher `displayName` de `state.sync` quand Yao l'aura ajouté | `operator-page.ts` | — |
| **Seydou** (J6-S1) | Relire la clé `playState` et les noms de `platform-keys.ts` (hors de la liste figée de `secrecy.test.ts`) ; à J6-A2, avec Awa, faire entrer les huit alertes réservées dans `OPERATIONAL_ALERTS` et ses listes figées | — | J6-A2 |
| **Awa** (J6-A2) | Relecture des versions 7 et 8 du protocole (demande de Yao, J6-Y1 point 7) ; fusion des catalogues `…_ADDITIONS` et des versions `…V2` ; retrait de `RESERVED_MULTI_OPERATOR_ERROR_CODES` ; procédure de rotation des clés dans `RUNBOOK.md` (D-127) | — | — |

**Ce qui reste avant la clôture (J6-A2).** J6-M3 (mode salle, routes d'exploitation, fil et mesures avec devise), J6-M4, J6-I2 à J6-I6, les suites ci-dessus, J6-S1 à J6-S3, puis J6-A2.

### J6-M1 — Schéma multi-opérateurs et rôle du back-office

- **Propriétaire :** Mariam. **Dossiers :** `db/`.
- **À produire :** migrations nouvelles (`BACKOFFICE.md` §10.2) : opérateurs (devise fixée à la création, fuseau, pourcentage de la plateforme daté) et leurs portefeuilles (sans secret) ; `operator_id` obligatoire et immuable sur les tables d'argent ; unicité des emplacements par opérateur ; exposition par (manche, opérateur) avec le plafond de l'opérateur en vigueur à l'ouverture ; configuration par portée, préavis et plafond des changements en attente par (portée, clé) ; `rounds.room_id` ; joueurs, blocages, suspensions, notes ; demandes de changement ; utilisateurs, rôles, secrets du second facteur chiffrés ; `audit_log` enrichi et chaîné ; taux (ajout seul, datés), clôtures, relevés mensuels, exports ; rôle `shivala_backoffice` ; politiques de sécurité au niveau des lignes.
- **Devises à centimes (D-114).** Tous les montants en unités mineures (`BIGINT`) ; `currency` sur chaque table d'argent, égale à celle de l'opérateur (déclencheur), jamais modifiable ; `operators.currency` dans `CURRENCIES` (contrainte), jamais modifiable ; les limites d'opérateur de `game_config` en unités mineures de sa devise ; aucune colonne `NUMERIC` ni flottante pour un montant. Les taux de consolidation sont du texte décimal (ou `NUMERIC` exact), jamais lus par une règle d'argent.
- **Migration attendue.** Les lignes existantes (développement seulement) sont effacées ou rattachées à `demo-xof` ; la configuration globale actuelle se répartit entre la salle `main` et l'opérateur `demo-xof` (`GAME_CONFIG_KEY_SCOPES`).
- **Dépendances :** J6-A1.
- **Validation (`npm run test:integration`) :** sous `shivala_backoffice` avec la portée de l'opérateur A, aucune ligne de B n'est lisible, par aucune table, même par une requête écrite à la main ; `shivala_backoffice` ne peut ni écrire dans `bets`, `wallet_tx`, `rounds`, ni supprimer, ni désactiver une politique ; deux mises de A et de B au bord de leur plafond respectif dans la même manche : chaque plafond tient seul (essai de concurrence) ; une mise EUR dont la `currency` n'est pas celle de son opérateur est refusée par la base ; un changement de `maxBet` de A annoncé à 23 h 59 min 59 s est refusé, à 24 h accepté, et ne touche pas B ; un cinquième changement en attente de (A, `maxBet`) est refusé ; une ligne d'`audit_log` modifiée hors droits rompt la chaîne d'empreintes et la vérification le dit ; toute la suite existante passe, trois fois de suite (EC-55).

### J6-M2 — Connecteur multi-portefeuilles et plateforme simulée à deux opérateurs

- **Propriétaire :** Mariam. **Dossiers :** `services/wallet-connector/`.
- **À produire :** un client de portefeuille par opérateur (URL, clé, délais, mesures), choisi par `operatorId` ; aucun appel sans opérateur ; refus de démarrer hors développement si un opérateur actif n'a pas sa clé ou partage un secret avec un autre ; plateforme simulée : deux opérateurs de démonstration, **`demo-xof`** avec Jon Do (5 000 000 F) et **`demo-eur`** avec un second compte de 5 000,00 € (`500000` centimes) ; le lanceur simulé (D-111) ; garde-fous de D-097 inchangés.
- **Devises à centimes.** Le connecteur passe à `operatorCurrencySchema` pour la devise de la session, vérifie qu'elle est celle de l'opérateur, et envoie `amount` en unités mineures avec `currency` (contrat `1.1.0`, J6-M5). Le portefeuille simulé tient ses soldes en unités mineures.
- **Dépendances :** J6-A1.
- **Validation :** un débit de A part vers l'URL de A, signé avec la clé de A, jamais vers B (doublure qui enregistre) ; une réponse de B à une requête de A est illisible (`txId` ou devise différente) ; un débit EUR de `1` (0,01 €) passe et se retrouve au centime dans le solde simulé ; une session `demo-eur` dont `session/validate` répond `XOF` est refusée ; une panne du portefeuille de A ne retarde aucun appel de B ; les essais existants du connecteur passent.

### J6-K1 — Salle, configuration de salle, pause et reprise

- **Propriétaire :** Koffi. **Dossiers :** `services/engine/`, `docs/FAIRNESS.md` (si la page publique change), `docs/RUNBOOK.md` (sa part).
- **À produire :** le moteur ne lit plus que la configuration de salle (`roomGameConfigSchema`, `bets.room_config_published`) ; `roomId` dans ses événements, son état public, ses clés Redis (`roomRedisKeys`, `roomRedisStreams`, `roomPubSubChannels` de l'entrée `multi-operator`) et ses mesures ; `publicConfig` réduite à la salle (`roomPublicConfigSchema`) ; commandes durables `ops.room_pause_requested` et `ops.room_resume_requested` : la pause laisse finir la manche en cours puis n'en ouvre plus (recommandation de Q-27, **provisoire** tant que Q-27 n'est pas tranchée) ; l'état de la salle (`roomPlayStateSchema`) est public ; la reprise ouvre la manche suivante à l'indice de chaîne suivant.
- **Devises à centimes.** Rien à migrer : `amount` reste un entier opaque pour le moteur ; `forcedCashoutCents` arrive tout calculé.
- **Migration attendue.** Noms Redis `shivala:room:main:…` au lieu des noms globaux (données de développement effacées) ; `engine.round_opened.config` = configuration de salle.
- **Dépendances :** J6-A1.
- **Validation (`npm test -w @shivala/engine`, horloge simulée) :** pause reçue pendant `BETTING` ou `RUNNING` → la manche va au bout, aucune manche n'est ouverte ensuite, aucune graine n'est consommée ; reprise → manche suivante à l'indice suivant ; pause rejouée deux fois (même `requestId`) → un seul effet ; pause puis panne du moteur → le secours reste en pause ; les 10 000 manches de l'essai d'ordre des états passent ; aucun point d'arrêt ni graine dans l'état « en pause ».

### J6-Y1 — Passerelle multi-opérateurs, protocole version 8, lanceur

- **Propriétaire :** Yao. **Dossiers :** `services/gateway/`, `packages/protocol/src/client/`, `docs/PROTOCOL.md`.
- **À produire :** protocole version 8 (D-111), proposé avec Awa, qui relit en même temps la version 7 ; `POST /operator/v1/launch` signé par opérateur (`OPERATOR_LAUNCH_API`, en-têtes `x-operator-*`), tickets à usage unique de 60 s ; session vérifiée avec `operatorId` (entrée `multi-operator`) ; vérification auprès du portefeuille de l'opérateur ; clé de session (opérateur, joueur) ; envoi à chaque joueur de la configuration et de l'état de son opérateur ; refus `GAME_SUSPENDED`, `PLAYER_EXCLUDED` ; connexions comptées par opérateur ; fil commun de la salle, pseudos masqués, sans nom d'opérateur, devise de chaque montant (Q-36, D-117).
- **Devises à centimes.** Tous les `amount` des trames deviennent des entiers d'unités mineures de la devise de la session ; l'ouverture et `state.sync` portent `currency` et l'exposant ; aucune trame ne porte de décimale. Les codes `GAME_SUSPENDED` et `PLAYER_EXCLUDED` entrent dans `ERROR_CODES` dans le même lot que les libellés de J6-I7 (commit d'Awa), sinon le client de jeu ne compile plus.
- **Dépendances :** J6-A1 ; J6-M2 pour l'essai commun.
- **Validation :** ticket rejoué, expiré, d'un autre opérateur, mal signé → refusé, sans détail au joueur ; deux joueurs `12345` de A et de B connectés en même temps ne s'évincent pas ; un joueur de `demo-eur` reçoit les limites de `demo-eur` en centimes, jamais celles de `demo-xof` ; suspension de A → les joueurs de A reçoivent le message, ceux de B rien ; aucun ticket ni jeton dans Redis, les journaux ou une URL ; essais de la passerelle existants passés ou réécrits en version 8 avec la liste au journal.

### J6-M3 — Mises multi-opérateurs

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`.
- **À produire :** configuration résolue par opérateur et par salle (préavis, verdicts) ; validation contre les limites de l'opérateur ; exposition par opérateur ; refus de suspension et de blocage ; routage des mouvements ; API interne `/internal/v2` de l'entrée `multi-operator` (servie à côté de `v1` le temps que la passerelle migre) ; fil public avec devise ; mesures par opérateur ; routes d'exploitation de `BETS_OPS_API` (appliquer un changement validé sous `shivala_config`, mesures et gains à verser par opérateur).
- **Devises à centimes.** Montants en unités mineures partout ; une demande dont la `currency` n'est pas celle de l'opérateur est refusée (`INVALID_MESSAGE` côté passerelle, rien de débité) ; gain = ⌊ mise × multiplicateur / 100 ⌋ en unités mineures, exposition et `forcedCashoutCents` idem ; produits calculés en `BigInt` au-delà de l'entier sûr.
- **Dépendances :** J6-M1, J6-M2, J6-K1 ; J3-M2 fait avant (mêmes fichiers).
- **Validation (`npm run test:integration`) :** **essai de bout en bout à deux opérateurs** : une même manche, mises de A en XOF et de B en EUR (dont des montants à centimes : 0,01 €, 12,34 €), encaissements à 1,37x et à la cible, une manche invalidée ; pour chaque opérateur, le solde de chaque compte du portefeuille simulé est égal au compte fait depuis `wallet_tx` de cet opérateur, **à l'unité mineure près** ; un gain EUR est arrondi au centime inférieur (12,34 € à 1,37x → 16,90 €, `1690`) ; une mise de A au-dessus de `maxBet` de A mais sous celui de B est refusée ; un joueur bloqué ne mise plus et sa mise active est payée ; rejeu en double de chaque demande d'argent : aucun second mouvement ; la suite existante passe.

### J6-Y2 — API du back-office

- **Propriétaire :** Yao (D-112, D-113). **Dossiers :** `services/backoffice-api/` (nouveau ; `TEAM.md` à compléter par le propriétaire).
- **À produire :** le service de D-110, conforme à l'entrée `@shivala/protocol/backoffice` (`BACKOFFICE_API`, `BACKOFFICE_ACTIONS`, `mayPerform`) : comptes, mot de passe et second facteur, sessions, anti-falsification, réauthentification, verrouillage ; droits par rôle et portée sur chaque route ; au moins deux super-administrateurs actifs (`MIN_PLATFORM_SUPER_ADMINS`) ; portée fixée dans chaque transaction de base (`SET LOCAL`) ; double validation ; préavis de 30 jours aux opérateurs pour la marge et le multiplicateur maximal de la salle (`OPERATOR_NOTICE_TOO_SHORT`, D-117) ; journal d'audit de chaque action ; flux SSE du direct ; appels signés aux routes d'exploitation des mises ; commandes de pause au moteur ; exports CSV en tâche de fond.
- **Devises à centimes.** Montants en unités mineures avec `currency` dans chaque réponse ; aucun total entre devises hors des routes « consolidé », qui portent le taux, sa date et `indicative: true` (`consolidateIndicative`, D-115).
- **Dépendances :** J6-A1, J6-M1 ; J6-M3 et J6-K1 pour les routes qui les appellent.
- **Validation :** chaque route refuse sans session, sans second facteur, sans le droit, hors portée (`403` sans dire si l'objet existe) ; une personne ne valide jamais sa propre demande, même en rejouant la requête ; validation sans réauthentification → refusée ; désactiver l'avant-dernier super-administrateur → refusé ; marge de la salle à 29 jours → refusée, à 30 jours → acceptée ; chaque route qui écrit laisse exactement une ligne d'audit, et sa répétition avec le même `requestId` n'en laisse pas de seconde ; aucune réponse ne contient de secret, de mot de passe, de code ni de clé ; cinq échecs → verrouillage.

### J6-M4 — Rapports, clôtures journalières, exports, rapprochement par opérateur

- **Propriétaire :** Mariam. **Dossiers :** `services/bets/`, `db/`.
- **À produire :** calculs du `BACKOFFICE.md` §6, exactement, **par devise** ; journée comptable dans le fuseau de l'opérateur ; clôture 2 heures après la fin de la journée, en ajout seul, avec empreintes ; ajustements datés ; **relevé mensuel** avec report des mois négatifs (§6.7, D-117, `monthlyStatementSchema`) ; consolidé indicatif au taux saisi et daté (D-115) ; **exports CSV génériques** (journées, détail des mises, relevé mensuel, consolidé indicatif) avec empreinte ; rapprochement de J3-M2 par opérateur. ~~Format LONACI~~ : **hors périmètre (D-116)**.
- **Devises à centimes.** Chiffres en unités mineures de la devise de l'opérateur ; ratios en points de base ; CSV : montant en unités mineures, `currency`, et le même montant en unités principales (`formatMinorUnits`).
- **Dépendances :** J6-M3, J3-M2.
- **Validation :** sur un jeu de mises écrit à la main (manche invalidée avec un encaissement acquis, crédit refusé puis versé, manche à cheval sur minuit dans deux fuseaux, mises EUR à centimes), chaque chiffre est celui calculé à la main dans l'essai ; trois mois de relevé (positif, négatif, positif) donnent le report et la part attendus ; une journée close recalculée redonne les mêmes chiffres ; un versement inscrit après la clôture ne change pas le GGR ; aucun total n'additionne XOF et EUR ; un export rejoué donne le même fichier et la même empreinte.

### J6-M5 — Contrat portefeuille 1.1

- **Propriétaire :** Mariam. **Dossiers :** `docs/WALLET-API.md`, `services/wallet-connector/`.
- **À produire :** `WALLET-API.md` `1.1.0` (D-111, D-114) : `currency` obligatoire dans `debit`, `credit`, `rollback` ; **`amount` en unités mineures** de `currency` ; devise de l'opérateur acceptée dans `session/validate` (XOF, EUR, USD) ; une clé par opérateur et par environnement ; schémas et exemples du connecteur à jour. ~~Kit de conformité~~ : **hors périmètre de cette version (D-116)** ; question Q-38 ouverte (essai technique, pas réglementaire) ; la liste de `BACKOFFICE.md` §8.4 sert de fiche de recette manuelle.
- **Dépendances :** J6-A1, J6-M2.
- **Validation :** les exemples de `WALLET-API.md` 1.1 valident contre les schémas du connecteur ; un mouvement sans `currency` ou dans une autre devise que la session est refusé par le portefeuille simulé ; un `amount` décimal est refusé ; les essais existants passent (ceux du testeur qui exigent XOF seul dans `session/validate` sont à reprendre par Seydou : liste au journal).

### J6-I1 à J6-I6 — Application du back-office

- **Propriétaire :** Inès (D-112, D-113). **Dossiers :** `apps/backoffice/` (nouveau ; `TEAM.md` à compléter par le propriétaire).
- **J6-I1 — Socle.** Connexion et second facteur, navigation selon les droits (`mayPerform`), choix de l'opérateur (plateforme), tableaux paginés, **formats de montants par devise** (unités mineures → « 5 000 F CFA », « 12,34 € », « 3,00 $ » selon `CURRENCY_EXPONENTS` ; saisie par `parseDecimalAmount`), français ; développé contre une doublure de l'API générée depuis le contrat (`BACKOFFICE_API`, exemples). *Validation :* un utilisateur ne voit que les menus de ses droits ; aucune donnée en dur ; aucun secret stocké dans le navigateur hors du cookie de session ; une saisie XOF avec des centimes est refusée avant envoi.
- **J6-I2 — Direct et exposition** (module A, écrans A1 à A4). *Validation :* face à la pile réelle, le direct suit une manche de bout en bout ; l'exposition et le pire cas affichés égalent ceux calculés par l'essai ; un utilisateur de A ne voit aucun chiffre de B ; aucun point d'arrêt avant l'arrêt dans les trames reçues par la page.
- **J6-I3 — Réglages et validations** (module B). *Validation :* proposition, validation par une seconde personne, annonce visible ; l'auteur ne voit pas de bouton « valider » sur sa demande **et** l'API la refuse ; l'entrée en vigueur au plus tôt affichée est celle de la base (et 30 jours pour la marge de la salle) ; l'annonce aux opérateurs de la salle est visible.
- **J6-I4 — Rapports et exports** (module C). *Validation :* chiffres affichés égaux à ceux de J6-M4 sur le même jeu d'essai, par devise ; le consolidé porte « indicatif », le taux et sa date ; le relevé mensuel montre le report ; un export téléchargé a l'empreinte affichée.
- **J6-I5 — Joueurs et service client** (module D). *Validation :* recherche, fiche, historique, blocage et déblocage à deux, gain à verser inscrit, vérification d'une manche (`VERIFIED` sur une manche réelle, `FAILED` sur une manche falsifiée).
- **J6-I6 — Administration** (opérateurs, portefeuille, utilisateurs, taux, journal d'audit). *Validation :* création d'un opérateur (devise choisie parmi XOF, EUR, USD, puis figée) jusqu'à la production à deux personnes ; un secret n'est montré qu'une fois ; la vérification de la chaîne d'audit est affichée.
- **Dépendances :** J6-A1 pour I1 ; J6-Y2 pour brancher I2 à I6.

### J6-I7 — Client de jeu : devise, limites et état de l'opérateur

- **Propriétaire :** Inès. **Dossiers :** `apps/game-client/`.
- **À produire :** protocole version 8 ; devise, exposant et limites de l'opérateur reçus du serveur ; affichage de la pause, de la suspension, du blocage ; fil avec la devise de chaque montant ; lancement par ticket ; libellés de `GAME_SUSPENDED` et `PLAYER_EXCLUDED` (dans le même lot que leur entrée dans `ERROR_CODES`).
- **Devises à centimes.** Affichage selon l'exposant ; saisie en unités principales convertie par `parseDecimalAmount` ; boutons de mise rapide exprimés dans la devise (ce qui vaut 100 F ne vaut pas 100 €) ; aucune décimale envoyée au serveur.
- **Dépendances :** J6-Y1.
- **Validation :** un joueur `demo-eur` voit « € », des centimes et les limites EUR ; une saisie « 12,345 » est refusée, « 12,34 » part comme `1234` ; un joueur `demo-xof` ne peut pas saisir de centimes ; un message de suspension s'affiche sans recharger ; essais du client existants passés.

### J6-K2, J6-M6, J6-Y3 — Plusieurs salles en même temps (hors V1)

- **Sortent de la V1** : une seule salle partagée (Q-28, D-113) et aucune exigence réglementaire (D-116). Gardées pour plus tard : Koffi, une instance du moteur par salle, chaîne et sel par salle ; Mariam, consommation des flux de chaque salle, configuration et rapports par salle ; Yao, abonnement aux salles, rattachement d'un opérateur à sa salle. Les contrats de J6-A1 portent déjà `roomId` partout.

### J6-S1 — Cloisonnement et argent à deux opérateurs

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** vérification indépendante par la vraie porte : deux opérateurs (XOF et EUR), des joueurs aux mêmes identifiants, simulation de plusieurs centaines de manches avec pannes ; livres de chaque opérateur tenus depuis les messages reçus et comparés à son portefeuille ; tentatives de lecture croisée par chaque route `/bo/v1` et en SQL sous `shivala_backoffice` ; tickets et jetons d'un opérateur présentés pour l'autre ; **relecture des noms Redis et des constructeurs de clés de l'entrée `multi-operator`**, que la liste figée de `secrecy.test.ts` (racine seulement) ne voit pas (D-118).
- **Dépendances :** vagues 1 à 3 intégrées.
- **Validation :** écart 0 unité mineure pour chaque compte de chaque opérateur ; aucune donnée de B obtenue par A, par aucun chemin ; aucun ticket accepté hors de son opérateur.

### J6-S2 — Sécurité du back-office

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** attaques de l'authentification (second facteur contourné, session fixée ou volée, falsification de requête, force brute), des droits (élévation de rôle, double validation par la même personne, demande modifiée entre proposition et validation, dernier super-administrateur retiré), du journal d'audit (trou, modification), des exports (lien rejoué, expiré) ; secret du point d'arrêt dans tout ce que le back-office reçoit.
- **Validation :** chaque attaque est refusée et journalisée, ou devient un écart nommé.

### J6-S3 — Les chiffres recalculés par une seconde implémentation

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** une implémentation indépendante des définitions du `BACKOFFICE.md` §6 (dont le relevé mensuel du §6.7 et la conversion indicative de D-115), appliquée aux mises brutes de la simulation de J6-S1.
- **Validation :** mises, gains, GGR, marges, joueurs actifs, journées, relevés et exports égaux, à l'unité mineure et au point de base près, à ceux du service ; bande de fluctuation de la marge réelle calculée pour J6-I4.

### J6-A2 — Relecture et clôture de J6

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`, `packages/protocol/`.
- **À produire :** relecture de chaque tâche ; état des écarts ; retrait des contrats mono-opérateurs de la racine (`amountXofSchema`, `currencySchema` limité à XOF, routes `/internal/v1`…), la racine réexportant l'entrée `multi-operator` (D-118) ; mise à jour de `ARCHITECTURE.md`, `GAME-RULES.md`, `RUNBOOK.md` (demandes aux auteurs) ; liste de ce qui reste avant de brancher un vrai opérateur tiers (dont Q-38) ; dossier pour le propriétaire.
- **Validation :** critères communs (§1.3) ; tâches `S` passées ; écarts corrigés ou acceptés par écrit ; J3-A2 faite.

---

## 8. Jalon 5 — Vérification complète

But : chaque test « à passer avant mise en ligne » de SPEC §9 est exécuté, son résultat consigné, et chaque règle critique de SPEC §8 a un test qui la prouve. J5 ne produit pas de fonctionnalité.

### Ordre et parallélisme

| Vague | Tâches | En parallèle ? |
| --- | --- | --- |
| 1 | J5-S1, J5-S2, J5-S3, J5-K1, J5-M1 | Oui (J5-S2 et J5-S3 se partagent la pile : à la suite si une seule machine) |
| 2 | J5-S4 | Non : la charge se mesure seule sur la machine |
| 3 | J5-S5 | Non : la revue porte sur l'état final |
| 4 | Corrections J5-C* (par propriétaire), puis nouvelle passe des tests concernés | Oui, entre propriétaires |
| 5 | J5-A1 | Non : clôture |

### J5-S1 — Simulation de 10 millions de manches

- **Propriétaire :** Seydou. **Dossiers :** `tools/simulation/`, `docs/TEST-REPORT.md`.
- **À produire :** exécution et rapport : RTP par stratégie, probabilité d'atteindre x comparée à (1 − marge) / x pour x = 1,01 ; 2 ; 10 ; 100 ; part des manches à 1,00x ; intervalle de confiance et tolérance justifiés par écrit avant l'exécution ; comparaison des deux implémentations du tirage sur l'ensemble.
- **Dépendances :** J1-S1, J1-S3, J2-S2.
- **Validation :** `npm run simulate -w @shivala/simulation -- --rounds 10000000` se termine ; RTP mesuré dans la tolérance annoncée autour de 97 % ; zéro divergence entre les deux implémentations ; graine de la simulation et résultats bruts consignés pour rejouer.

### J5-S2 — Pannes du moteur

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** coupure brutale du moteur à chaque état (`BETTING`, `RUNNING`, `CRASHED`, pendant `SETTLED`), avec joueurs ayant des mises actives, encaissées et automatiques.
- **Dépendances :** J3-K1, J3-A1.
- **Validation :** `BETTING` → toutes les mises remboursées ; `RUNNING` → encaissements confirmés acquis, mises actives remboursées ; graine révélée quand même ; bascule < 10 s ; contrôle comptable exact sur le simulateur après chaque scénario ; aucun double remboursement après relance des services.

### J5-S3 — Pannes du portefeuille, de Redis et de la base

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** portefeuille indisponible, lent (au-delà de la fermeture des mises), à réponses perdues, pendant plusieurs manches ; redémarrage de Redis ; coupure de PostgreSQL ; redémarrage du service de mises en pleine manche ; rapprochement après chaque scénario.
- **Dépendances :** J3-M2, J3-A1.
- **Validation :** aucune mise `ACTIVE` sans débit confirmé ; aucun gain perdu une fois le portefeuille revenu ; aucun double mouvement ; rapprochement sans écart ; tout écart est bloquant.
- **Ajout J2-A2 (2026-12-01).** Redis indisponible plusieurs secondes, Redis **revenu à un état antérieur** (curseurs en arrière), file d'écriture du moteur quand Redis ralentit (D-086 point 4) ; troncature d'un flux avec une entrée encore en attente (D-079) ; file BullMQ avec plusieurs répliques et politique d'éviction de Redis (D-007) ; purge des horodatages de validation de PostgreSQL entre une annonce et son verdict (D-085 point 1).

### J5-S4 — Charge

- **Propriétaire :** Seydou. **Dossiers :** `tools/simulation/`, `docs/TEST-REPORT.md`.
- **À produire :** générateur de charge WebSocket à trois fois le pic attendu, avec réseau mobile dégradé (latence, pertes, coupures) ; mesures : traitement d'un encaissement (99e centile), écart d'affichage entre joueurs, retard de la boucle d'événements du moteur, délai des appels portefeuille.
- **Dépendances :** J3-A1, J4-I6. **Décision requise :** `expectedPeakPlayers` (sans lui, le test tourne sur la valeur de test et **ne vaut pas validation**). **Décision prise (2026-11-28) :** R-11 — la cible de 50 ms se mesure jusqu'à la décision du moteur (D-026).
- **Validation :** encaissement < 50 ms dans 99 % des cas ; écart d'affichage < 200 ms ; aucune erreur d'argent sous charge (contrôle comptable) ; description exacte de la machine de test, car un résultat obtenu sur un poste de développement n'est pas un résultat de production.
- **Ajout J2-A2 (2026-12-01).** (D-086 point 1) répartition **réaliste** des cibles automatiques, dont plusieurs milliers de mises à la même cible : délai d'une demande d'encaissement manuelle arrivée pendant leur décision ; si la cible de 50 ms n'est pas tenue, l'étalement des décisions automatiques est mis en œuvre (correction J5-CK). (D-082) chaque seuil de départ du service de mises confronté aux délais mesurés. (D-083) taux de refus `ROUND_NOT_FOUND` à l'ouverture d'une manche. (D-081) appels au portefeuille ajoutés par l'annulation de sûreté, rapportés à sa limite de débit (P-1). (D-079) croissance des flux.

### J5-S5 — Revue de sécurité

- **Propriétaire :** Seydou. **Dossiers :** `tests/`, `docs/TEST-REPORT.md`.
- **À produire :** revue écrite : secret du point d'arrêt sur toute la chaîne (mémoire, Redis, base, journaux, réseau, client) ; idempotence de chaque chemin d'argent ; signature des appels portefeuille ; jetons ; séparation des droits entre configuration et chaîne de graines ; anti-abus ; recherche de secrets dans le dépôt et son historique ; `npm audit` ; dépendances inutiles ; version finale de `TEST-REPORT.md` avec matrice complète et écarts classés (bloquant, majeur, mineur).
- **Dépendances :** J5-S1 à J5-S4.
- **Validation :** chaque règle de SPEC §8 et chaque test de SPEC §9 pointe vers un test nommé et son dernier résultat ; aucun écart bloquant ouvert. Le test d'intrusion par un tiers (SPEC §9) est **hors du périmètre de l'équipe** : la revue prépare son dossier.

### J5-K1 et J5-M1 — `RUNBOOK.md`

- **Propriétaires :** Koffi (moteur, chaîne de graines) et Mariam (mises, portefeuille, base). **Dossiers :** `docs/RUNBOOK.md`.
- **À produire :** démarrage et arrêt ; bascule du moteur ; manche invalidée ; crédits en attente et alerte ; rapprochement en écart ; perte de Redis ; procédure de génération de la chaîne de graines et de publication de la première empreinte et du sel (décrite, non exécutée) ; liste des alertes et de leur seuil.
- **Dépendances :** J3-K1, J3-M2.
- **Validation :** Seydou exécute chaque procédure du document sur la pile locale en ne suivant que le texte ; toute étape manquante est un écart.
- **Ajout J1-A3 (2026-11-28).** Procédures à écrire en plus : débit appliqué après son annulation et liste des débits à surveiller (D-057) ; crédit refusé, versement du gain hors du jeu (D-062, Q-20) ; gain en litige après une décision rejetée ou une anomalie d'événement (D-058, D-060) ; conflit de séquence et curseur d'événements perdu (D-058, D-059) ; annonce d'un changement de paramètre du tirage, erreur d'annonce et suspension du jeu (D-055) ; lecture du journal des manches invalidées et seuil d'alerte (D-056).
- **Ajout J2-A1 (2026-11-28 au soir).** `RUNBOOK.md` décrit aussi : (D-066) la procédure du service client pour un gain dont le crédit est refusé — réception de l'alerte, consultation de l'état, versement, inscription du versement, que faire à l'échéance ; (D-063) l'annonce groupée de changements de limites qui dépendent l'un de l'autre, et la suspension du jeu comme seul levier en moins de 24 heures ; (D-065) la décision à prendre devant un `ENGINE_SEQUENCE_CONFLICT` ; (D-064) une alerte `BET_SUBMISSION_UNANSWERED`.
- **Ajout J2-A2 (2026-12-01).** Une première version de la part de Mariam existe (`docs/RUNBOOK.md`, écrite avec J2-M5, acceptée par D-085 point 7) ; elle n'est pas la tâche faite. À écrire en plus : (D-079) troncature des flux — commandes, durée de garde, trace ; (D-084 point 9) arrêt que la base refuse : pièces à garder, relance du moteur ; (D-085 point 1) un service de mises doit tourner entre l'annonce d'un changement et la purge des horodatages ; (D-085 point 7) un serveur PostgreSQL par environnement ; (D-081) ce que signifie couper l'annulation de sûreté, et qui en décide ; (D-080) les quatre alertes nouvelles ; (D-086 point 3) panne et reprise du moteur, **après** J3-K1.

### J5-C* — Corrections

Créées par Awa à partir des écarts de `TEST-REPORT.md`, une par écart, attribuées au propriétaire du code (`J5-CK1`, `J5-CM1`…). Validation : le test de Seydou qui a révélé l'écart passe, relancé par Seydou.

### J5-A1 — Relecture finale et dossier de décision

- **Propriétaire :** Awa. **Dossiers :** `docs/`, `CHANGELOG.md`, `README.md`.
- **À produire :** relecture finale ; documentation conforme au code ; liste des fichiers liés à l'argent et au tirage à faire relire par un développeur humain expérimenté (`TEAM.md`) ; liste de ce qui reste hors du périmètre de l'équipe avant ouverture (intégration du portefeuille réel, coffre de secrets, génération réelle de la chaîne, test d'intrusion tiers, graphisme final, déploiement) ; version `1.0.0-rc.1` ; dossier de décision pour le décideur produit.
- **Dépendances :** toutes les tâches de J5.
- **Validation :** sur un dépôt fraîchement cloné, toutes les commandes de vérification passent ; `TEST-REPORT.md` sans écart bloquant ; chaque document de `TEAM.md` existe et est à jour.

---

## 9. Tableau de synthèse

| Jalon | Tâches | Propriétaires | Parallélisable |
| --- | --- | --- | --- |
| J0 Fondations | Structure, configuration, conventions, plan, journal | Awa | Fait |
| J1 Contrats et tirage (**fait**, fusionné dans `main` le 2026-11-28) | J1-A1, J1-Y1, J1-M1, J1-M2, J1-K1, J1-K2, J1-K3, J1-S1, J1-S2, J1-S3, J1-A2, J1-A3 ; corrections J1-CY1, J1-CM1, J1-CK1, J1-CY2, J1-CS1 | Awa, Yao, Mariam, Koffi, Seydou | **Oui** en vague 1 (J1-A1, J1-K1, J1-K2, J1-K3, J1-M2, J1-S1, J1-S3). **Non** pour J1-Y1 et J1-M1 (après J1-A1), J1-S2 (après les contrats), J1-A2 (clôture) |
| J2 Moteur, mises, portefeuille simulé, base (**relu le 2026-12-01, clôture proposée avec réserves** : D-078 à D-089 ; fusion dans `main` par le coordinateur) | J2-A1, J2-M1, J2-M2, J2-M3, J2-M4, J2-M5, J2-K1, J2-K2, J2-K3, J2-K4, J2-Y1, J2-Y2, J2-S1, J2-S2, J2-A2 | Awa, Mariam, Koffi, Yao, Seydou | **Oui** entre Mariam et Koffi, de bout en bout. **Non** au sein d'une même file (J2-M1/M2 → M3 → M4 ; J2-K1 → K2, K3), ni pour J2-S1, J2-S2 (après le développement), J2-A2 |
| J3 Passerelle et bout en bout | **J3-A0, J3-CK1, J3-M0**, J3-Y1, J3-Y2, J3-Y3, J3-M1, J3-M2, J3-M3, J3-K1, J3-K2, J3-A1, J3-S1, J3-S2, J3-A2 | Yao, Mariam, Koffi, Awa, Seydou | **Oui** entre Yao, Mariam et Koffi. **Non** pour J3-A1 (après J3-Y2, J3-M1, J3-K2), J3-S1 et J3-S2 (après J3-A1), J3-A2 |
| J4 Client de jeu | J4-I1, J4-I2, J4-I3, J4-I4, J4-I5, J4-I6, J4-S1, J4-A1 | Inès, Seydou, Awa | **Oui** par rapport à J2 et J3 (J4-I1 à J4-I5 démarrent dès la fin de J1). **Non** en interne (une seule développeuse) ; J4-I6 et J4-S1 attendent J3-A1 |
| J6 Back-office et multi-opérateurs (**validé le 2026-12-04, en construction** : D-099 à D-129 ; J6-A1 et J6-A3 faites) | J6-A1, J6-A3, J6-M1, J6-M2, J6-M3, J6-M4, J6-M5, J6-K1, J6-Y1, J6-Y2, J6-I1 à J6-I7, J6-S1, J6-S2, J6-S3, J6-A2 ; J6-K2, J6-M6, J6-Y3 hors V1 | Awa, Mariam, Koffi, Yao, Inès, Seydou | **Oui** entre propriétaires en vagues 1 à 3. **Non** pour J6-A1 (d'abord, faite), J6-S* (après intégration), J6-A2 ; les écrans d'Inès se suivent |
| J5 Vérification complète | J5-S1, J5-S2, J5-S3, J5-S4, J5-S5, J5-K1, J5-M1, J5-C*, J5-A1 | Seydou, Koffi, Mariam, Awa (corrections : tous) | **Oui** pour J5-S1, J5-K1, J5-M1 et les corrections. **Non** pour J5-S4 (charge seule sur la machine), J5-S5 (état final), J5-A1 |

## 10. Décisions produit qui bloquent un jalon

`R-x` : `GAME-RULES.md` §6.2 (tranchées) et §6.3 (ouvertes). `Q-x` : `JOURNAL.md`, entrée du 2026-11-28 et index. « Bloque » signifie : la tâche citée ne peut pas être close sans la réponse.

### 10.1 Tranchées le 2026-11-28 (ne bloquent plus)

Les trois dernières lignes du tableau sont les décisions du 2026-11-28 au soir, inscrites à l'ouverture du jalon 2.

| Jalon | Décision | Référence | Débloque |
| --- | --- | --- | --- |
| J1 | Q-1 — Le moteur horodate un encaissement | D-013 | J1-A1, puis tout J2 |
| J1 | Q-2 — Awa écrit les types transverses dans `packages/protocol` | D-016 | J1-A1 |
| J1 | R-5 — Formule conservée ; 3,96 % de manches à 1,00x | D-023 | J1-K2 (`FAIRNESS.md`) |
| J1 | R-3 — Multiplicateur arrondi à l'inférieur à deux décimales | D-021 | J1-K3 |
| J1 | Q-8 — Messages hors SPEC §5 proposés par Yao, validés par Awa | D-029 | J1-Y1 |
| J1 | Q-14 (EC-11) — Marge et multiplicateur maximal d'une manche publiés dans `round.betting` avant les mises | D-039 | J1-Y1, J1-S2, puis J2-K1, J2-M1, J4-I5 |
| J2 | R-1 — Mises actives encaissées d'office au multiplicateur maximal | D-019 | J2-K1 |
| J2 | R-2, R-4 — Égalité gagnante ; manche à 1,00x perdue ; cible minimale 1,01x | D-020, D-022 | J2-K2 |
| J2 | R-3 — Gain arrondi à l'inférieur au franc | D-021 | J2-M4 |
| J2 | R-7 — `SETTLED` dès que les crédits sont enregistrés | D-025 | J2-M4 |
| J2 | Q-4 — Identité et montants immuables ; statut et essais tracés | D-027 | J2-M1 |
| J2 | Q-9 — Configuration et position dans la chaîne sans SQL dans le moteur | D-030 | J2-M5, J2-K3 |
| J2 | Q-10, Q-11 — Exposition : le plus petit de trois montants ; encaissement d'office : exactement le plafond | D-031, D-032 | J2-M3, J2-M4 |
| J3 | R-6 — La nouvelle connexion remplace l'ancienne | D-024 | J3-Y1 |
| J3 | Q-6 (propriétaire et nature) — Mariam ; signalement seul | D-028 | J3-M3 (démarrage) |
| J5 | R-11 — La cible de 50 ms se mesure jusqu'à la décision du moteur | D-026 | J5-S4 |
| — | Q-12 — Back-office hors périmètre de cette version. **Remplacée le 2026-12-04 : le back-office entre dans le périmètre (D-099), jalon 6** | D-033, D-099 | J2-M5 ; J6 |
| J2 | Q-17 (EC-24) — Une mise refusée ou annulée libère son emplacement | D-054 | J2-M1, J2-M3 |
| J2 | Q-14, reste (EC-33) — Préavis de 24 heures, imposé par la machine, pour la marge et le multiplicateur maximal | D-055 | J2-M1, J2-M5, puis J4-I5 |
| J2 | Q-16 (EC-33) — Journal public des manches invalidées | D-056 | J2-M1, J2-M4, puis J3-M1, J4-I5 |
| J2 | Q-15 — `WALLET-API.md` transmis à l'équipe du portefeuille le 2026-11-28 ; version remise au décideur pour transmission : `1.0.0-draft.2` | D-057, D-069 | J2-M2, J2-M3 (comportement d'attente fixé) |
| J2 | Q-21 (EC-45) — Le préavis de 24 heures s'étend à `maxPayoutPerBet`, `maxBet` et `maxRoundExposure` (décision du 2026-11-28 au soir) | D-063 | J2-M1, J2-M5, puis J3-M1, J4-I5 |
| J2 | Q-20 (EC-39) — Un gain dont le crédit est refusé est versé par le service client de Bet360 sous 24 heures ; alerte immédiate et état consultable (décision du 2026-11-28 au soir) | D-066 | J2-M4, puis J3-M1, J3-M2, J5-M1 |

### 10.2 Encore attendues

| Jalon | Décision attendue | Bloque |
| --- | --- | --- |
| J2 | Réponses de l'équipe du portefeuille Bet360 (contrat transmis le 2026-11-28, D-057) à P-3 (débit annulé puis reçu en retard) et P-4 (jeton) | Rien en J2 (comportement d'attente et portefeuille simulé : D-051, D-057) ; **plus rien en J3 pour P-4** (simulation, D-096) ; **la mise en ligne pour P-3 et P-4**. Les réponses provisoires du simulateur à P-1, P-2 et P-3 (D-098) ne valent pas réponse |
| J2 → mise en ligne | Q-25 — Transmission à l'équipe du portefeuille d'une demande complémentaire : chaque refus et chaque rejet répètent le `txId` de la requête ; chaque réponse `OK` répète le montant (D-076, EC-50 a) | Rien en J2 ; **la mise en ligne**, au même rang que P-3 |
| Mise en ligne (n'est plus bloquante pour J3) | Q-13 — Jeton de session délivré par Bet360 : format, durée, renouvellement. **Levée par simulation le 2026-12-02 (D-096), à confirmer par Bet360** : la liste de ce qu'il faut obtenir est dans `INTEGRATION-SIMULEE.md` §A.2 et §C.1 | Plus rien dans J3 ; **la mise en ligne** |
| J3 | Une personne et une machine avec Docker pour exécuter la suite d'intégration sur PostgreSQL 17 (D-089) | Clôture du jalon 3 |
| J3 | R-8 — Pseudo masqué : format et source | J3-M1 |
| J3 | Q-6 (partie ouverte) — Seuils de détection ; suite donnée par Bet360 à un signalement | J3-M3 (clôture) |
| J4 | Q-7 — Nom du jeu affiché, langue de l'écran, animaux des paliers | J4-I3, J4-I4 (libellés) |
| J5 | `expectedPeakPlayers` — pic de joueurs simultanés | J5-S4 |
| J6 (porte d'entrée, D-100) | **Franchie le 2026-12-04 (D-113)** : dossier validé ; Q-28 à Q-31, Q-33 à Q-37 tranchées ; Q-32 retirée | Plus rien |
| J6 | Q-27 (arrêt volontaire du moteur) | J6-K1 (la pause en fin de manche est construite sur la recommandation, marquée provisoire, sans réponse) |
| J6 | Q-38 (le kit de conformité technique du portefeuille est-il retiré lui aussi ? D-116) | Rien en J6 (retiré en attendant) ; l'embarquement du premier opérateur tiers |
| J6 | R-8 (format du pseudo masqué) : la source du pseudo devient l'opérateur | J6-Y1 (fil commun) |
| J5 | Q-5 — Qui assure le déploiement, la relecture humaine du code d'argent, le test d'intrusion, le coffre de secrets | J5-A1 (dossier de décision) |
| Mise en ligne (hors jalons) | `minBet`, `maxBet`, `maxPayoutPerBet`, `maxMultiplierCents`, `maxRoundExposure`, `requestsPerSecondLimit` (D-038) ; bonus et freebets ; R-9 ; R-10 (sel public, et preuve datée de l'ordre de publication : EC-12) ; Q-19 (fréquence des changements des paramètres soumis au préavis : **non décidée**) ; Q-22 (le principe de D-063 couvre-t-il `minBet`, `bettingDurationMs`, `slotsPerPlayer` ?) ; Q-23 (canal de l'alerte et de l'état des gains à verser, inscription du versement, information du joueur : D-066) ; Q-24 (preuve du préavis opposable à l'opérateur : EC-46) ; documentation du portefeuille réel (Q-3) ; Q-18 (renvois à ajouter dans `SPEC.md`, que seul le décideur modifie ; numérotée Q-16 dans l'entrée J1-A2) | L'ouverture au public, pas le développement |

**Au 2026-12-01 (clôture de J2) :** rien de produit ne bloque le démarrage du jalon 3 ; Q-13 et R-8 bloquent la **fin** de J3-Y1 et de J3-M1. Les deux réponses qui ne dépendent pas de l'équipe et bloquent la mise en ligne sont celles de l'équipe du portefeuille : P-3 (EC-21) et Q-25 (EC-50 a, annulation de sûreté). Recommandations : note de jalon 2, journal, entrée « Awa — J2-A2 ».

Plus rien ne bloque J2 côté produit. La prochaine décision urgente est Q-13 (J3-Y1), puis R-8 (J3-M1). Le contrat du portefeuille est transmis (D-057) : la réponse à P-3 est le point à suivre, parce que son délai ne dépend pas de l'équipe et qu'elle bloque la mise en ligne. La recommandation de l'équipe pour chaque question ouverte est dans la note de jalon du 2026-11-28 et dans les entrées « Awa — J1-A3 » et « Awa — J2-A1 » (`JOURNAL.md`).

**Au 2026-12-02 au soir (décision produit : intégration simulée, D-096 à D-098) :** plus aucune réponse de Bet360 ne bloque le jalon 3 ni le jalon 4. Q-13 est levée par simulation ; R-8 (format du pseudo masqué) reste la seule décision produit qui pèse sur J3-M1. **Rien n'est levé pour la mise en ligne** : le vrai jeton (Q-13), P-3 (EC-21) et Q-25 attendent toujours Bet360.
