# @shivala/tests — tests transverses

**Propriétaire : Seydou** · Spécification : `docs/SPEC.md` §9 (tests à passer), §8 (règles critiques).

## Rôle

Vérifier le résultat intégré, sans avoir suivi son écriture : tests d'intégration bout en bout, de panne, de rejeu, de sécurité. Chaque règle critique de SPEC §8 doit avoir un test qui la prouve.

## À construire

- Matrice « règle critique → test » tenue dans `docs/TEST-REPORT.md`.
- Seconde implémentation indépendante du tirage (sans lire le code de `@shivala/fairness`).
- Rejeu en double de chaque demande d'argent ; coupure du moteur à chaque état ; portefeuille lent ou indisponible.
- Recherche de fuites du point d'arrêt (réseau, Redis, journaux, client).

## Ce qui existe (J1-S1)

| Fichier | Rôle |
| --- | --- |
| `src/fairness/reference.ts` | Oracle : seconde implémentation du tirage de SPEC §4, en arithmétique entière exacte (`BigInt`), écrite et figée avant toute lecture de `@shivala/fairness`. Exportée par `src/index.ts` |
| `vectors/reference-vectors.json` | Vecteurs figés de l'oracle (graine → point d'arrêt, tirage → point d'arrêt, chaînage), cas limites compris |
| `vectors/cross_check.py` | Troisième calcul des vecteurs en Python (`python3 tests/vectors/cross_check.py`), hors `npm test` |
| `src/fairness/interpretations.ts` | Autres lectures possibles de SPEC §4 (clé en texte, sel décodé, flottants) : preuves des écarts et diagnostic d'une divergence |
| `src/fairness/fairness-adapter.ts` | Seul point de contact avec `@shivala/fairness` : import statique, conversion exacte des unités (marge décimale → points de base, tirage `bigint` → `number`) |
| `src/fairness/vectors.ts` | Lecture stricte des vecteurs des deux côtés ; un fichier ou un cas incompris est une erreur, jamais un cas sauté |
| `src/fairness/comparison.test.ts` | Comparaison avec `@shivala/fairness` : vecteurs des deux côtés, 1 000 000 de graines, paramètres variés, toutes les frontières de centième et les pièges à flottants par `crashPointFromDraw`, chaînage et `verifyRound`. Aucun test ignoré ; environ 15 s |

## Ce qui existe (J1-S2, réexaminé en J1-CS1) : vérification des contrats

Dans `src/contracts/`. Les paquets sont importés par leur nom public (`@shivala/protocol`, `@shivala/wallet-connector`), comme le ferait un utilisateur.

| Fichier | Rôle |
| --- | --- |
| `schema-walk.ts` | Parcourt un schéma Valibot de l'extérieur : tous les champs à toute profondeur, objets lâches, valeurs opaques ; échoue sur un type inconnu. Exporté |
| `spec.ts` | Lit les tableaux de `docs/SPEC.md` (§5, §6) et les blocs de code des documents |
| `spec-coverage.test.ts` | Chaque message de SPEC §5, chaque appel de SPEC §6, chaque règle de SPEC §8 a ses éléments de contrat |
| `secrecy.test.ts` | Aucun message antérieur à la fin d'une manche ne peut porter le point d'arrêt ni la graine : liste relue des champs, noms, champs plantés à toute profondeur ; clients et internes |
| `secrecy-monitor.ts` | **Oracle d'exécution** : audite ce qu'un client a reçu (graine vue trop tôt, manche en cours dans l'historique, encaissement annoncé en avance…). Exporté, à brancher sur les tests d'intégration de J2, J3 et J4 |
| `idempotency.test.ts` | Clé d'idempotence obligatoire de chaque demande d'argent ; `txId` lié à sa mise ; usurpation |
| `draw-parameters.test.ts` | D-039 : marge et multiplicateur maximal publiés en entiers ; détection après coup d'un tirage fait avec d'autres paramètres |
| `wallet-contract.test.ts` | Signature recalculée indépendamment ; réponses ; cas d'argent sans chemin |
| `event-order.test.ts` | Contrôle indépendant de la règle d'ordre des événements du moteur (D-058, D-059, `ARCHITECTURE.md` §8.9) : classement, table des effets, modèle d'un moteur et d'un service de mises, recherche d'un ordre d'arrivée qui perde un gain (J1-CS1 ; remplace le modèle de l'ancienne règle) |
| `closing-decisions.test.ts` | D-054 (emplacement libéré), D-055 (préavis de 24 heures), D-056 (journal des manches invalidées), vus de l'extérieur : ce que le contrat impose, et ce qu'il n'impose pas (J1-CS1) |
| `documents.test.ts` | `PROTOCOL.md`, `WALLET-API.md`, `FAIRNESS.md` contre le code et les décisions |

**Écarts attendus.** Un défaut constaté d'un contrat ou d'un document est un test `it.fails` dont le nom commence par le numéro de l'écart (`EC-xx`, `docs/TEST-REPORT.md` §4.6 à §4.8). Un écart auquel une décision répond, mais dont la preuve demande un service qui n'existe pas encore, est un `it.todo` qui porte son numéro et la tâche attendue. La suite reste verte ; le test devient rouge quand le défaut est corrigé : il faut alors le transformer en test ordinaire et clore l'écart. Ne jamais supprimer un tel test pour « faire passer » la suite.

Les choix d'encodage et d'arithmétique de l'oracle, et les écarts trouvés, sont dans `docs/TEST-REPORT.md` §2 et §4.

Seydou signale les écarts, il ne corrige pas le code des autres. Tâches : `docs/PLAN.md` (J*-S*). Commandes : `npm test -w @shivala/tests`.

## Ce qui existe (J2-S1) : vérification par l'exécution

Dans `src/integration/`, exécutés par `npm run test:integration` (PostgreSQL et Redis requis). Le vrai moteur et le vrai service de mises, sans doublure ; rien n'est repris des essais ni des bancs des développeurs. Résultats et volumes : `docs/TEST-REPORT.md` §9.

| Fichier | Rôle |
| --- | --- |
| `bench.ts` | Banc : moteur réel (horloge manuelle ou réelle), un ou plusieurs services de mises réels, portefeuille simulé, observation de tout ce qui sort (flux, diffusion, journaux) |
| `play.ts`, `verify.ts` | Jeu aléatoire et comptabilité indépendante du testeur ; comparaison au franc près avec la base et le portefeuille |
| `money-conservation.integration.test.ts` | Conservation de l'argent (`SHIVALA_S1_ROUNDS`, `SHIVALA_S1_SEED`) |
| `idempotency.integration.test.ts` | Rejeux en parallèle sur trois instances, événements relivrés, plafond par manche sous concurrence |
| `wallet-faults.integration.test.ts` | Pannes du portefeuille (`SHIVALA_S1_FAULT_ROUNDS`), EC-21, EC-31, EC-50 |
| `secrecy.integration.test.ts` | Secret du point d'arrêt à l'exécution et canal temporel (`SHIVALA_S1_SECRECY_ROUNDS`) |
| `service-process.ts`, `processes.ts`, `service-crashes.exclusive.integration.test.ts`, `takeover.exclusive.integration.test.ts` (seconde passe, en série) | Services en processus réels, tués (`SIGKILL`) ou figés (`SIGSTOP`) ; deux moteurs ; EC-52, EC-53 |
| `event-order.integration.test.ts` | Événements du moteur livrés dans le désordre à deux instances (`SHIVALA_S1_ORDER_ROUNDS`) |
| `opening-race.integration.test.ts` | EC-54 ; coût de l'attente de D-083 et EC-57 (afflux de mises sur des manches inexistantes) |
| `takeover.exclusive.integration.test.ts` (J3-S0) | Attaques de la reprise après panne du moteur : moteur tué pendant sa propre reprise, deux moteurs à la fois (époques fournies ; trois candidats et le verrou), mises et encaissements après la révélation de la graine (D-094 point 2), graines surveillées dans chaque clé, soldes au franc près. Service de mises sous un compte membre de `shivala_bets` |
| `config-notice-roles.integration.test.ts` (J3-S0) | Vérification indépendante de J2-M5, en SQL : préavis et plafond de quatre changements par clé (EC-46 a), droits réels de `shivala_config` et de `shivala_bets` (D-085) |

Les fichiers `*.exclusive.integration.test.ts` tournent seuls, dans la seconde passe (D-088) : ils lancent des processus réels et mesurent des durées réelles. Depuis J3-S0 le banc n'attend plus que le serveur Redis soit « calme » (contournement de EC-55 retiré).

