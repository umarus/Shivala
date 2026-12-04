# Rapport de tests et écarts ouverts

Auteur : Seydou (tests et sécurité, indépendant des développeurs). Référence : [`SPEC.md`](SPEC.md) §8 (règles critiques) et §9 (tests à passer avant mise en ligne).

Règle de ce document : une ligne n'est marquée « prouvé » que si le test cité a été **exécuté** et a réussi sur le code intégré. Une case vide veut dire « aucune preuve à ce jour ».

Dernière mise à jour : 2026-12-04 (**J4-S1** : le client de jeu en images vérifié dans Chrome sur la pile réelle — **§15**, écarts nouveaux EC-64 à EC-68). Avant : 2026-12-02 (J3-S1, §13 et §14). Avant : 2026-11-30 (**J2-S1 et J2-S2** : vérification du jalon 2 par l'exécution — **§9** preuves et volumes, **§10** RTP à travers le moteur, **§11** état de chaque écart et écarts nouveaux EC-52 à EC-55, **§12 : avis sur la clôture du jalon 2** ; §1 mis à jour ; réexamen des contrats des versions 4 à 6 du protocole : `tests/src/contracts/`). Mise à jour précédente : 2026-11-28 (J1-CS1 : §4.7, §4.8, §5.6, §5.7, §8).

## 1. Matrice « règle critique → test qui la prouve »

Statuts : *vide* = aucun test ; **contrat** = les éléments de contrat sans lesquels la règle ne pourrait pas être appliquée existent et sont contrôlés par un test exécuté (J1-S2), **mais l'application de la règle n'est pas prouvée** (aucun service n'existe) ; **en cours** = test écrit, preuve incomplète ; **prouvé** = test exécuté et réussi sur le code intégré.

Les tests de contrat cités sont dans `tests/src/contracts/` et s'exécutent par `npm test`.

### 1.1 Règles critiques (SPEC §8)

| N° | Règle (SPEC §8) | Ce qui est contrôlé à ce jour | Statut | Reste à prouver |
| --- | --- | --- | --- | --- |
| E-1 | Le multiplicateur d'un encaissement manuel est celui calculé à l'heure de réception par le serveur | `spec-coverage.test.ts` « E-1 » : `bet.cashout` ne porte que `betId` et `requestId` ; la commande au moteur ne porte aucune heure opposable ; `idempotency.test.ts` : un message client refuse tout champ `multiplier`, `payout`, heure **J2-S1 :** le multiplicateur de 1 921 encaissements manuels acceptés est celui de la courbe à l'instant où le test a envoyé la demande, arrondi à l'inférieur (§9.2 a) | **prouvé** (moteur et mises ; passerelle : J3-S1) | J2-S1, J3-S1 |
| E-2 | Une demande d'encaissement reçue après l'instant d'arrêt est refusée | « E-2 » : code `CASHOUT_TOO_LATE`, message `bet.cashout_rejected` **J2-S1 :** 2 614 demandes envoyées après l'instant d'arrêt, aucune payée ; aucune décision manuelle à l'instant d'arrêt ou après (§9.2 a) | **prouvé** (moteur et mises) | J2-S1, J3-S1 |
| E-3 | L'encaissement automatique est exécuté par le serveur au multiplicateur exact demandé | « E-3 » : la cible va du client au moteur (`autoCashout` → `autoCashoutCents` → `bets.bet_placed`), nature `AUTO` ; cible < 1,01x refusée **J2-S1 :** 3 813 encaissements automatiques, tous au multiplicateur exact de la cible, et 20 millions de mises simulées sur la machine du moteur sans désaccord (§9.2 a, §10) | **prouvé** | J2-S1, J2-S2 |
| E-4 | Un joueur déconnecté garde ses mises actives | « E-4 » : aucun contrat de mise ne porte de session ni de connexion | **contrat** | J3-S1 |
| P-1 | Moteur en panne pendant `RUNNING` : manche invalidée, encaissements confirmés acquis, mises actives remboursées | « P-1, P-2 » : `engine.round_voided`, transitions `ACTIVE → REFUNDED` avec annulation, `CASHED` définitif. J1-CS1 : la règle d'ordre qui protège ces encaissements (D-058) est vérifiée sur modèle, l'époque du moteur est dans ses dix événements (D-059). Réserves : EC-44 ; garantie principale de D-059 non écrite (EC-32) **J2-S1 :** manches invalidées en `RUNNING` par `ENGINE_ABORT` : encaissements confirmés payés, mises actives remboursées, au franc près (§9.2 a). Moteur réellement tué : rien n'est remboursé (§11.2) | **en cours** : prouvé pour l'abandon décidé par le moteur ; **non tenu** après une panne réelle (EC-52) | J5-S2 |
| P-2 | Moteur en panne pendant `BETTING` : toutes les mises remboursées | idem : `PENDING → REFUNDED` et `ACTIVE → REFUNDED` **J2-S1 :** manches invalidées en `BETTING` par `ENGINE_ABORT` : toutes les mises remboursées (§9.2 a). Moteur réellement tué : 30 000 F restent débités (§11.2) | **en cours** : idem (EC-52) | J5-S2 |
| P-3 | La graine d'une manche invalidée est révélée quand même | « P-3 » : `seed` dans `engine.round_voided` et `round.voided` **J2-S1 :** la graine de chaque manche invalidée par `ENGINE_ABORT` est révélée, chaînée et redonne le point d'arrêt (198 manches). Moteur tué : graine jamais révélée | **en cours** : idem (EC-52) | J5-S2 |
| L-1 | Mise minimale et maximale par mise | « L-1 » : clés `minBet`, `maxBet`, codes de refus. J1-CS1 : le client les reçoit avec chaque manche (`publicConfig`, D-046 ; EC-35 clos). Réserves : EC-45, EC-48 **J2-S1 :** 1 003 mises sous le minimum et 999 au-dessus du maximum refusées sans débit (§9.2 a) | **prouvé** | J2-S1 |
| L-2 | Gain maximal par mise : encaissement d'office quand `amount × multiplicateur` atteint le plafond | « L-2 » : `maxPayoutPerBet`, `forcedCashoutCents`, nature `MAX_PAYOUT` **J2-S1 :** 1 543 encaissements d'office au gain maximal, payés exactement au plafond, seuil recalculé par moi (§9.2 a, §10) | **prouvé** | J2-S1 |
| L-3 | Multiplicateur maximal : la manche s'arrête d'office | « L-3 » : `maxMultiplierCents` (publié, D-039), nature `MAX_MULTIPLIER` **J2-S1 :** manches arrêtées au multiplicateur maximal, mises encore actives encaissées à ce multiplicateur (49 mises ; 971 manches en simulation, §10) | **prouvé** | J2-S1, J2-S2 |
| L-4 | Plafond par manche : au-delà, nouvelles mises refusées | « L-4 » : `maxRoundExposure`, `ROUND_EXPOSURE_EXCEEDED`. Arbitre décidé : la base (D-061), à prouver en J2-S1 (EC-40). Le plafond n'est ni publié ni soumis au préavis (EC-45) **J2-S1 :** exposition jamais au-dessus du plafond sur 3 060 manches (1 929 refus) ; 60 mises simultanées au bord du plafond sur trois instances : 25 acceptées exactement (§9.2 a, c) | **prouvé** | J2-S1 |
| A-1 | Un compte, une session active | « A-1 » : `session.replaced`, `SESSION_REPLACED`, fermeture 4001. **Rien entre instances de passerelle : EC-36** | **contrat**, partiel | J3-S2 |
| A-2 | Limite de demandes par seconde | « A-2 » : `requestsPerSecondLimit`, `RATE_LIMITED` | **contrat** | J3-S2 |
| A-3 | Détection des encaissements systématiques juste avant l'arrêt | « A-3 » : les deux instants nécessaires existent (`elapsedMs` de la décision et de l'arrêt) | **contrat** | J5-S5 |

### 1.2 Tests à passer avant mise en ligne (SPEC §9)

| N° | Test exigé (SPEC §9) | Test qui le prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| T-1 | Simulation de 10 millions de manches : RTP mesuré conforme à la marge | `npm run simulate -w @shivala/simulation -- --source fairness --cross-check` (§3 : 2 × 1 million de manches sur `@shivala/fairness`, conformes ; les 10 millions restent à faire) **J2-S1 :** J2-S2 : 2 × 1 000 000 de manches sur la machine réelle du moteur, RTP conforme, 0 désaccord avec la simulation directe (§10) | **en cours** | J5-S1 |
| T-2 | Seconde implémentation indépendante du tirage, résultats identiques | `tests/src/fairness/comparison.test.ts` (21 tests, exécutés par `npm test` ; §2.4 : 0 écart) ; `tools/simulation` avec `--cross-check` (§3 : 0 écart sur 2 000 000 de manches) | **prouvé** | J1-S1 |
| T-3 | Rejeu en double de chaque demande d'argent : aucun double mouvement | `idempotency.test.ts` : chaque demande d'argent porte une clé obligatoire aux trois niveaux (client, interne, portefeuille), sauf `bet.cancel`, exception voulue et consignée avec sa règle de rejeu (D-062 ; EC-28 clos) ; un `txId` est lié à sa mise ; aucun chemin de la table des transitions ne donne deux mouvements après le débit. **Aucun rejeu réel** **J2-S1 :** placement, annulation, encaissement rejoués en parallèle sur trois instances, événements relivrés et réécrits, 6 245 rejeux en cours de jeu : aucun second mouvement (§9.2 a, c) | **prouvé** pour le moteur et le service de mises (passerelle : J3-S2) | J2-S1 |
| T-4 | Coupure du moteur à chaque état : remboursements conformes | | **J2-S1 :** processus réellement tués. Service de mises à chaque état : conforme. Moteur : la manche interrompue n'est ni invalidée ni remboursée (§9.2 f, §11.2) | **non tenu au jalon 2** (EC-52) ; service de mises : **prouvé**
| T-5 | Portefeuille indisponible ou lent : aucune mise sans débit, aucun gain perdu | `wallet-contract.test.ts` : issue inconnue distincte du succès et de l'échec ; réponse illisible ou qui ne reprend pas le `txId` de la requête jamais prise pour un succès (`readWalletResponse`, 22 réponses forgées) ; un débit arrivé après son annulation a un code de refus. Restent : la réponse du portefeuille à P-3 (EC-21), les refus et erreurs sans écho (EC-50), la procédure pour un crédit refusé (EC-39) **J2-S1 :** 864 pannes sur 430 manches et sept cas ciblés : aucune mise sans débit, aucun débit sans mise ni annulation, aucun gain perdu (§9.2 d) | **prouvé** dans le mode par défaut du simulateur ; **deux défauts ouverts** : EC-21, EC-50 (a) | J5-S3 |
| T-6 | Charge à trois fois le pic, réseau mobile dégradé | | | J5-S4 |
| T-7 | Rapprochement quotidien `wallet_tx` / portefeuille | Aucun : le moyen d'obtenir les mouvements du portefeuille n'est pas défini (`WALLET-API.md` §9, question P-9) | | J5-S3 |

### 1.3 Exigences de sécurité vérifiables (SPEC §9, §4)

| N° | Exigence | Test qui la prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| S-1 | Le client ne reçoit jamais le point d'arrêt avant l'arrêt | `secrecy.test.ts` (38 tests, 2 écarts attendus) : prouvé **sur les schémas** (§5.2), ajouts de la clôture compris après examen un par un (§5.6). Ce qu'un schéma ne peut pas prouver (EC-25, EC-26, EC-34, EC-38) est couvert par l'oracle d'exécution `secrecy-monitor.ts`, sept règles, essayé sur des séquences écrites à la main (18 tests) ; **aucun serveur réel observé** **J2-S1 :** 185 manches en temps réel, 4 945 captures de tout ce qui sort (Redis, diffusion, HTTP, base, journaux), aucune graine avant la fin de sa manche ; canal temporel mesuré (§9.2 e) | **prouvé** pour le moteur et le service de mises ; passerelle et client : J3-S2, J4-S1 | J2-S1, J3-S2, J4-S1 |
| S-2 | Chaque manche se revérifie : SHA-256 de la graine révélée = graine précédente, et le calcul redonne le point d'arrêt | Bibliothèque : `comparison.test.ts` (§2.4). Contrat : `draw-parameters.test.ts` — la marge et le multiplicateur maximal de la manche sont publiés en entiers (D-039), et un point d'arrêt tiré avec d'autres paramètres que ceux publiés est détecté par `verifyRound`. Verdict à trois valeurs : « vérifiée » exige les deux contrôles faits et réussis (EC-20 clos pour la bibliothèque et l'outil, §4.5). **Pas de bout en bout** : aucune manche réelle ; EC-34 ouvert **J2-S1 :** chacune des 4 105 manches jouées se revérifie avec les paramètres de sa propre ouverture : empreinte, chaînage, point d'arrêt recalculé par l'oracle | **prouvé** sur le moteur réel | J2-S1, J4-S1 |
| S-3 | Séparation des droits entre configuration et chaîne de graines | | | J5-S5 |

### 1.4 Décisions de clôture du jalon 1 (D-054 à D-062)

Même échelle. **règle vérifiée** = la règle écrite a été exécutée par un modèle indépendant de son auteur ; ce n'est pas une preuve du code, qui n'existe pas.

| Décision | Ce qui est contrôlé à ce jour (J1-CS1) | Statut | Reste à prouver |
| --- | --- | --- | --- |
| D-054 — une mise refusée ou annulée libère son emplacement | `closing-decisions.test.ts` : `CANCELLED` seul libère ; les quatre causes de refus ou d'annulation y mènent ; `playerState` et `state.sync` refusent une mise `CANCELLED` et deux mises sur un emplacement d'une manche ; modèle de l'index partiel | **contrat** | J2-S1 (index de J2-M1, deux mises simultanées sur un emplacement libéré) |
| D-055 — préavis de 24 heures | Constante du code (86 400 000 ms), deux clés liées ; un changement à moins de 24 h de son annonce (jusqu'à 1 ms près) n'est pas valide, ni seul ni dans le calendrier publié. **Contournable : EC-45, EC-46** | **contrat**, avec écarts | J2-S1 (déclencheur de la base, recontrôle du service) |
| D-056 — journal public des manches invalidées | Une entrée exige ses dix champs, dont graine, motif (deux valeurs), état et instant d'invalidation ; aucune commande n'invalide une manche ; une entrée construite sur une vraie graine rend le verdict `VERIFIED`. Réserves : EC-47 | **contrat** | J3-S2 (jamais la manche en cours), J4-S1 |
| D-057 — débit sans issue à la fermeture (W-1 à W-6) | Code `DEBIT_ROLLED_BACK` ; règles écrites ; `PROTOCOL.md` §5.10 ne promet plus « rien n'est débité » | **contrat** ; P-3 sans réponse | J2-S1, J5-S3 ; réponse de l'équipe portefeuille |
| D-058 — événements du moteur appliqués dans l'ordre de `seq` | `event-order.test.ts` : classement comparé à ma lecture du document sur 1 575 cas ; table des effets relue case par case (56) ; **les 40 320 ordres d'arrivée** d'une manche à quatre sortes de mises et 2 400 livraisons de 400 histoires générées donnent le résultat du moteur, sans gain perdu ni mise jouée remboursée | **règle vérifiée** | J2-S1 sur le service réel ; EC-43, EC-44 |
| D-059 — époque du moteur | `engineEpoch` et `seq` obligatoires dans les dix événements ; classement `STALE` et `CONFLICT`. Le contrôle à la lecture dépend de l'ordre d'arrivée si deux moteurs écrivent la même position (démontré) : tout repose sur l'écriture conditionnelle E-3, non écrite | **contrat** | J2-S1, J3-S2 (Redis réel) |
| D-060 — recoupement d'une décision d'encaissement, cloisonnement | Rien : aucune donnée de contrat ne porte ces cinq contrôles | | J2-S1, J3-S2 |
| D-061 — plafond par manche arbitré par la base | Rien de plus que L-4 | | J2-S1 (concurrence) |
| D-062 — sept précisions | `bet.cancel` sans `requestId` et sa règle de rejeu, portée du `requestId`, `balance` de `bet.cashed` : contrats et documents concordent (`idempotency.test.ts`, `documents.test.ts`). Réserve : EC-49 | **contrat** | J2-S1 |

## 2. Seconde implémentation indépendante du tirage (J1-S1)

L'oracle et ses 62 vecteurs ont été écrits à partir de SPEC §4 seulement, puis figés et committés **avant** que je lise `packages/fairness/` (attestation : entrée du journal du 2026-11-28, première session). Ils n'ont pas été modifiés depuis : `git diff` vide sur `tests/src/fairness/reference.ts` et `tests/vectors/` pour la session de comparaison. Le code de Koffi a été lu seulement ensuite, pour écrire le raccord.

### 2.1 Ce que calcule l'oracle (`tests/src/fairness/reference.ts`)

| Étape | Choix de l'oracle |
| --- | --- |
| Graine | 256 bits, écrite en 64 caractères hexadécimaux **minuscules** ; toute autre forme est refusée |
| Clé HMAC | les **32 octets bruts** de la graine (hexadécimal décodé), pas ses 64 caractères ASCII |
| Message HMAC | les octets **UTF-8** de la chaîne du sel public, telle que publiée, sans décodage ni normalisation |
| h | HMAC-SHA256, 64 caractères hexadécimaux minuscules (`node:crypto`) |
| Tirage n | les 13 premiers caractères hexadécimaux de h lus comme un entier gros-boutiste, 0 ≤ n < 2^52 ; U = n / 2^52 |
| Marge | rationnel exact p/q ; une chaîne décimale « 0.03 » vaut 3/100 ; un `number` est lu par son écriture décimale la plus courte (`String(0.03)` = « 0.03 ») |
| Centièmes bruts | `floor(100 × (q − p) × 2^52 / (q × (2^52 − n)))`, en `BigInt` : une seule division entière, aucun flottant |
| Plancher | `max(100, centièmes bruts)` |
| Plafond | `min(·, maxMultiplierCents)`, appliqué en dernier, avant conversion en `number` (le brut de U maximal vaut 4,4 × 10^17 centièmes, au-delà de 2^53) |
| Résultat | entier en centièmes (237 pour 2,37x) |
| Chaînage | `SHA-256(32 octets bruts de la graine révélée)`, en hexadécimal minuscule, égal à la graine de la manche précédente |

### 2.2 Vérifications faites sur l'oracle lui-même

- `npm test` : HMAC contre les cas 1 et 2 de la RFC 4231 ; SHA-256 contre l'empreinte connue de 32 octets nuls ; encadrement `c ≤ 100 × brut < c + 1` sur 20 000 tirages ; accord avec un calcul flottant loin des frontières sur 100 000 tirages ; dénombrement exact vérifié exhaustivement sur un espace réduit à 12 bits ; fréquences sur 200 000 graines par le chemin HMAC complet.
- Vecteurs figés : `tests/vectors/reference-vectors.json` (32 vecteurs graine → point d'arrêt, 26 vecteurs tirage → point d'arrêt, 4 maillons de chaîne). Cas limites couverts : U = 0 ; U maximal ; brut < 1,00 ; brut dans [1,00 ; 1,01) ; plafond atteint (1 000x et plafond bas) ; plafond égal au plancher ; frontières exactes de centième (1,28 ; 1,94 ; 2,56 ; 3,88 ; 10,24 et leurs voisins immédiats) ; tirages « pièges à flottants » ; marges 0, 1 %, 3,5 %, 5 %, 50 % ; sel d'apparence hexadécimale ; sel non ASCII.
- Troisième calcul, dans un autre langage : `python3 tests/vectors/cross_check.py` (bibliothèque standard, `fractions.Fraction`) recalcule les 62 vecteurs. Exécuté le 2026-11-28 : **62/62 identiques**. Ce script n'est pas lancé par `npm test`.

### 2.3 Raccord entre les deux implémentations

Seul point de contact : `tests/src/fairness/fairness-adapter.ts` (import statique : si une fonction de `@shivala/fairness` est renommée ou retirée, la vérification de types et les tests échouent ; **plus aucun test n'est ignoré**).

| | Oracle | `@shivala/fairness` | Passage |
| --- | --- | --- | --- |
| Marge | rationnel exact (« 0.03 » = 3/100) | `houseEdgeBps`, entier de points de base (300) | conversion exacte en entiers dans le raccord (`houseEdgeToBasisPoints`), **sans** utiliser `houseEdgeToBps` de Koffi, qui est elle-même testée |
| Tirage | `bigint` dans [0 ; 2^52[ | `number` entier dans [0 ; 2^52[ | conversion exacte (tout tirage est inférieur à 2^53) |
| Plafond, résultat | centièmes entiers | centièmes entiers | aucun |

Fonctions de Koffi appelées : `computeCrashPoint`, `crashPointFromDraw`, `roundHmac`, `drawFromSeed`, `drawFromHmac`, `seedHash`, `verifyChainLink`, `verifyRound`, `buildSeedChain`, `houseEdgeToBps`. Ses trois fichiers de vecteurs sont lus par un analyseur écrit de mon côté (`tests/src/fairness/vectors.ts`) ; un test échoue si un fichier inconnu apparaît dans `packages/fairness/vectors/` (aucun fichier laissé de côté sans le savoir).

### 2.4 Résultats de la comparaison (exécutée le 2026-11-28, Node 22, `npm test`)

**Aucun écart : 0 résultat différent sur l'ensemble des cas ci-dessous.** Chaque test collecte les entrées exactes en désaccord et les affiche s'il échoue ; chaque test contrôle aussi le nombre de comparaisons réellement faites.

| Catégorie | Cas | Comparaisons | Écarts |
| --- | --- | --- | --- |
| Mes 62 vecteurs de référence contre le code de Koffi : 32 graines (`computeCrashPoint`, `roundHmac`, `drawFromSeed`, `drawFromHmac`), 26 tirages limites (`crashPointFromDraw`), 4 maillons (`seedHash`, `verifyChainLink`, maillon altéré refusé) | 62 | 166 | **0** |
| Vecteurs figés de Koffi recalculés par l'oracle : `crash-point.json` (42 : HMAC, tirage, point d'arrêt), `crash-point-from-draw.json` (34), `chain.json` (12 manches : ordre, maillons, empreinte initiale, points d'arrêt, `verifyRound`) | 88 | 309 | **0** |
| Exemple déroulé de `FAIRNESS.md` §6.4 recalculé par l'oracle (HMAC, tirage, 24,51x, empreinte) | 1 | 4 | **0** |
| Graines pseudo-aléatoires (mulberry32, graine fixe 20261128), marge 3 %, plafond 1 000x | 1 000 000 | 1 000 000 | **0** |
| Paramètres variés : 5 marges × 6 plafonds × 4 sels (dont sel d'apparence hexadécimale et sel non ASCII) × 1 000 graines | 120 000 | 120 000 | **0** |
| Tirages limites par `crashPointFromDraw` — **toutes** les frontières de centième de 1,01x à 1 000,00x pour 8 marges (0 ; 0,01 % ; 1 % ; 3 % ; 3,5 % ; 5 % ; 50 % ; 99,99 %) : tirage juste avant, sur, et juste après chaque frontière | 799 200 frontières | 2 397 600 | **0** |
| Tirages « pièges à flottants » (voir ci-dessous) | 435 | 435 | **0** |
| Tirages extrêmes (0 ; 1 ; 2^51 − 1 ; 2^51 ; 2^51 + 1 ; 2^52 − 2 ; 2^52 − 1) pour **chaque** marge de 0 à 9 999 points de base, plafonds 1 000x et 2^53 − 1 | 140 000 | 140 000 | **0** |
| Les 20 000 plus grands tirages (valeur brute au-delà de 2^53 centièmes) et les 20 000 plus petits, 3 marges × 3 plafonds | 360 000 | 360 000 | **0** |
| Tirages pseudo-aléatoires par `crashPointFromDraw` : 1 000 000 à 3 % ; 240 000 sur 8 marges × 6 plafonds | 1 240 000 | 1 240 000 | **0** |
| Chaînage : `seedHash` et `verifyChainLink` sur 10 000 graines (maillon valide, altéré d'un caractère, sans rapport, graine contre elle-même) | 10 000 | 50 000 | **0** |
| `verifyRound` contre `referenceVerifyRound` : 30 000 manches (honnête ; point d'arrêt annoncé faux ; maillon cassé ; les deux), avec et sans point d'arrêt annoncé ; champs `chainValid`, `crashPointCents`, `crashPointMatches`, `valid`, `seedHash` | 30 000 | 240 000 | **0** |
| `buildSeedChain` (5 000 graines de test) contre une chaîne reconstruite avec le SHA-256 de l'oracle : `seedAt`, `seedHashAt`, `seeds()`, `commitment` | 5 000 | 20 002 | **0** |
| `houseEdgeToBps(k / 10 000) = k` pour k de 0 à 9 999 | 10 000 | 10 000 | **0** |

Pièges à flottants. Sur les 199 800 tirages placés de part et d'autre d'une frontière de centième à 3 % (1,01x à 1 000,00x), un calcul en double précision donne un autre centième que le calcul exact pour **310** tirages avec `floor((1 − m) / (1 − U) × 100)` et **403** avec `floor(100 × (1 − m) / (1 − U))`, soit **435** tirages distincts (nombres figés dans le test). Le code de Koffi donne le résultat exact sur les 435. Le chiffre de 310 annoncé par `FAIRNESS.md` §6.3 est donc reproduit à l'unité, par un calcul écrit séparément.

Sensibilité du test (essai du 2026-11-28, non committé) : en remplaçant dans le raccord le calcul de Koffi par un calcul en double précision, les deux tests sur graines et tirages **aléatoires** (2 360 000 cas) réussissent quand même, et les cinq tests de tirages limites échouent (1 552 écarts sur les frontières, 310 sur les pièges, 3 de mes 26 vecteurs). C'est la confirmation mesurée de la note de l'écart EC-06 : sans `crashPointFromDraw`, une implémentation en flottants aurait passé T-2.

Domaines d'entrée où les deux implémentations ne se comportent pas pareil — **aucun résultat ne diffère**, l'une refuse ce que l'autre accepte (tests « input domains ») :

| Entrée | `@shivala/fairness` | Oracle | Référence |
| --- | --- | --- | --- |
| Graine en majuscules | acceptée, même résultat que la graine en minuscules ; sorties toujours en minuscules | refusée | `FAIRNESS.md` §6.1 ; EC-09 |
| Sel vide | refusé | accepté | `FAIRNESS.md` §6.1 ; EC-04 |
| Marge qui n'est pas un nombre entier de points de base (0,005 % par exemple) | inexprimable (`houseEdgeToBps` refuse) | acceptée | `FAIRNESS.md` §6.1 ; EC-05 |

Vérifications faites une fois, hors `npm test` (2026-11-28) :

- `python3 tests/vectors/cross_check.py` : 62/62 (inchangé).
- Le programme de vérification « sans notre code » de `FAIRNESS.md` §5.2, extrait du document et exécuté sous Node 22 (`crypto.subtle`) : 74 cas (les 42 vecteurs de Koffi et mes 32), 0 écart. Non exécuté dans un navigateur réel.
- `npm run verify-round -w @shivala/fairness` sur l'exemple de `FAIRNESS.md` §5.1 : sortie identique au document, code 0 ; point d'arrêt annoncé faux : code 1 ; empreinte précédente altérée : code 1 ; arguments invalides : code 2.
- Un objet `SeedChain` passé à `util.inspect` (champs cachés compris), `JSON.stringify` et `String` ne montre que sa longueur, son intervalle et son empreinte initiale.

Durée : `comparison.test.ts` environ 15 s ; `npm test` complet environ 31 s.

## 3. Simulation du RTP (J1-S3)

Commandes exécutées le 2026-11-28 depuis la racine (1 000 000 de manches chacune, même chaîne) :

```
npm run simulate -w @shivala/simulation -- --rounds 1000000 --chain-label j1-s3-report --source reference
npm run simulate -w @shivala/simulation -- --rounds 1000000 --chain-label j1-s3-report --source fairness
npm run simulate -w @shivala/simulation -- --rounds 1000000 --chain-label j1-s3-report --source fairness --cross-check
```

- **Les deux sources donnent des résultats identiques.** Les deux sorties JSON sont égales champ pour champ (hors nom de la source et durée). L'option `--cross-check`, ajoutée dans cette session, fait calculer chaque manche par les deux sources : **1 000 000 de manches comparées, 0 désaccord** (« identical round for round »). En cas de désaccord, l'outil affiche l'indice de la manche, sa graine jetable et les deux valeurs, et sort avec le code 1.
- Seconde chaîne, indépendante de la première (`--chain-label j1-s1-comparison-2 --source fairness --cross-check`) : 1 000 000 de manches, **0 désaccord** ; RTP 97,006 % à 1,01x ; 96,887 % à 2x ; 97,124 % à 10x ; 98,090 % à 100x (les quatre intervalles contiennent 97 %) ; 3,954 % de manches à 1,00x [3,905 % ; 4,005 %] ; khi-deux 6,93 pour 11 degrés de liberté, p ≈ 0,81.
- Le tableau ci-dessous vaut donc **pour le code de Koffi** comme pour l'oracle (chaîne `j1-s3-report`).
- Marge 3 % ; plafond 1 000,00x (**valeur de test** : D-038, non décidé par le produit) ; sel de test ; chaîne jetable de 1 000 000 de graines dérivée d'une étiquette publique (rejouable à l'identique), en mémoire seulement.
- Règle d'égalité : un point d'arrêt **égal** à la cible est gagnant (R-2, décision D-020).
- Intervalle de confiance à 99 % : intervalle de Wilson sur la fréquence de gain, multiplié par la cible. Durée : 7 s par source, 19 s avec `--cross-check`.

| Cible | Manches gagnées | RTP mesuré | Intervalle à 99 % | Demi-largeur | RTP attendu | 97 % dans l'intervalle |
| --- | --- | --- | --- | --- | --- | --- |
| 1,01x | 960 469 | 97,007 % | [96,956 % ; 97,058 %] | ± 0,051 pt | 97,000 % | oui |
| 2,00x | 484 567 | 96,913 % | [96,656 % ; 97,171 %] | ± 0,257 pt | 97,000 % | oui |
| 10,00x | 96 962 | 96,962 % | [96,202 % ; 97,727 %] | ± 0,762 pt | 97,000 % | oui |
| 100,00x | 9 629 | 96,290 % | [93,807 % ; 98,838 %] | ± 2,516 pt | 97,000 % | oui |

Part des manches arrêtées à 1,00x :

| | Valeur | Dans l'intervalle mesuré ? |
| --- | --- | --- |
| Mesurée | **3,953 %** (39 531 manches), intervalle à 99 % [3,903 % ; 4,004 %] | |
| Chiffre exact de la formule, retenu par la décision R-5 | 3,960 % (4/101) | **oui** |
| Ancien chiffre annoncé (« environ 3 % ») | 3,000 % | **non** : exclu sans ambiguïté |

Distribution des points d'arrêt (mesuré / attendu) : 1,00x : 3,953 % / 3,960 % ; 1,01–1,19x : 15,228 % / 15,206 % ; 1,20–1,49x : 16,158 % / 16,167 % ; 1,50–1,99x : 16,204 % / 16,167 % ; 2,00–2,99x : 16,192 % / 16,167 % ; 3,00–4,99x : 12,894 % / 12,933 % ; 5,00–9,99x : 9,675 % / 9,700 % ; 10,00–19,99x : 4,837 % / 4,850 % ; 20,00–49,99x : 2,901 % / 2,910 % ; 50,00–99,99x : 0,996 % / 0,970 % ; 100,00–999,99x : 0,870 % / 0,873 % ; plafond 1 000,00x : 0,093 % / 0,097 % (926 manches). Ajustement du khi-deux : 13,16 pour 11 degrés de liberté, p ≈ 0,28 : rien d'anormal.

Limites de lecture : chaque intervalle a 1 % de chances de manquer la vraie valeur ; avec quatre cibles, un intervalle qui exclut 97 % sur une exécution isolée n'est pas une preuve de défaut, il faut rejouer sur une autre chaîne. À 100x, 1 million de manches ne distingue pas 97 % de 95 % (± 2,5 points) : c'est la raison des 10 millions de SPEC §9 (J5-S1).

## 4. Écarts

Les tableaux 4.1, 4.2 et 4.4 gardent le texte d'origine des écarts (gravité au moment de l'ouverture) et le §4.3 leur état avant J1-S2. **L'état actuel de EC-01 à EC-20 est au §4.5 ; les écarts ouverts par la vérification des contrats (EC-21 à EC-42) sont au §4.6.**

Gravité : **bloquant** = deux implémentations honnêtes donnent des résultats différents, ou une règle critique est invérifiable ; **à préciser** = à écrire avant la clôture de J1 ; **information**.

### 4.1 Sous-spécifications de SPEC §4 pouvant faire diverger deux implémentations honnêtes

| N° | Sujet | Ce qui manque | Choix de l'oracle | Preuve de la divergence | Gravité |
| --- | --- | --- | --- | --- | --- |
| EC-01 | Clé HMAC | « clé = graine » ne dit pas si la clé est les 32 octets de la graine ou ses 64 caractères hexadécimaux | 32 octets bruts | `interpretations.test.ts` : la majorité des vecteurs change | **bloquant** |
| EC-02 | Empreinte de chaînage | SHA-256 des 32 octets, ou du texte hexadécimal ? Casse de l'hexadécimal publié ? | 32 octets bruts, sortie en minuscules | même cause que EC-01 | **bloquant** |
| EC-03 | Message HMAC (sel) | Le sel est-il un texte (UTF-8) ou des octets ? Pour « l'empreinte d'un bloc Bitcoin », les deux lectures sont naturelles ; s'il est décodé, dans quel ordre d'octets (affiché ou interne) ? | texte UTF-8, tel que publié | `interpretations.test.ts` : un sel d'apparence hexadécimale donne un autre point d'arrêt une fois décodé | **bloquant** |
| EC-04 | Forme du sel | Casse, espaces, saut de ligne final, normalisation Unicode, sel vide : rien n'est dit | aucun traitement ; le sel vide est accepté | — | à préciser (proposer : ASCII imprimable, non vide, comparé octet pour octet) |
| EC-05 | Représentation de la marge | 0,03 n'existe pas exactement en binaire. `game_config` stocke-t-il un nombre, un texte décimal, des points de base ? | rationnel exact (« 0.03 » = 3/100) | lié à EC-06 | à préciser (proposer : entier en points de base, ou texte décimal) |
| EC-06 | Type numérique et ordre des opérations | La formule est écrite en réels. En flottants double précision, le résultat dépend de l'ordre des opérations et diffère du résultat exact sur certains tirages | arithmétique entière exacte | `interpretations.test.ts` : tirage n = 262 345 609 361 388 → 1,02x exact, 1,03x en flottants ; n = 671 589 418 116 653 → 1,14x exact, 1,13x pour `floor((1−m)/(1−U)×100)` ; n = 343 131 400 180 609 → les deux ordres flottants se contredisent (1,04x et 1,05x). Balayage exploratoire (hors `npm test`) des tirages voisins des seuils de 0,98x à 2 000x : 348 à 455 écarts sur 999 515 tirages examinés, selon l'ordre | **bloquant** sur le principe ; voir note ci-dessous |
| EC-07 | Unité du plafond | La fiche J1-K1 écrit `maxMultiplier` sans unité (1000 ou 100000 ?) ; le résultat est en centièmes | centièmes entiers, ≥ 100 | une confusion d'unité ne change que les manches plafonnées (0,097 % à 1 000x) : invisible sur peu de vecteurs | à préciser |
| EC-08 | Bornes des paramètres | Rien sur marge = 0, marge ≥ 1, plafond < 1,00x | marge dans [0 ; 1[, plafond ≥ 1,00x, sinon erreur | — | à préciser |
| EC-09 | Casse de la graine | Graine en majuscules acceptée ou refusée ? | refusée | — | information |

Note sur EC-06. Ces tirages sont rarissimes : de l'ordre de quelques centaines sur 2^52, soit une probabilité d'environ 10^-13 par manche. **Une comparaison sur des graines aléatoires, même 10 millions, ne les rencontrera jamais** : le test T-2 peut donc réussir avec une implémentation en flottants qui n'est pourtant pas identique. On ne peut pas non plus fabriquer une graine qui tombe sur une frontière (il faudrait inverser HMAC). Conséquences : (1) la spécification doit fixer l'arithmétique (proposition : celle de l'oracle, §2.1, une division entière) ; (2) pour que les frontières soient testables, `@shivala/fairness` doit exposer le calcul à partir de l'empreinte (`computeCrashPointFromHash`), sinon U = 0, U maximal et les frontières de centième exigés par J1-K1 ne peuvent être vérifiés que par ses propres tests internes ; (3) la page publique de vérification (J4-I5) doit utiliser exactement la même arithmétique.

### 4.2 Autres écarts et remarques relevés en écrivant l'oracle et le simulateur

| N° | Sujet | Constat | Gravité |
| --- | --- | --- | --- |
| EC-10 | R-2 (égalité cible / point d'arrêt) et RTP | La phrase de SPEC §4 « le RTP reste de 97 % pour toute cible à partir de 1,01x » n'est vraie que si l'égalité est gagnante. Si l'égalité est perdante, le RTP attendu devient 96,05 % à 1,01x, 96,52 % à 2x, 96,90 % à 10x, 96,99 % à 100x (simulé avec `--tie-rule lose` sur la même chaîne : 96,076 % ; 96,417 % ; 96,859 % ; 96,290 %, tous dans leur intervalle). Chiffres à fournir au décideur pour R-2 | à décider (produit) |
| EC-11 | Paramètres du tirage non publiés | Pour refaire le calcul, le joueur doit connaître la marge et le plafond **de sa manche**. SPEC §5 ne les met dans aucun message (`round.betting` ne porte que `roundId`, `seedHash`, `closesAt`), alors que SPEC §7 les rend modifiables à chaud (`game_config`). L'opérateur connaît toutes les graines à venir : s'il peut changer marge ou plafond d'une manche à l'autre sans engagement public préalable, il peut modifier le résultat d'une manche choisie tout en restant « vérifiable ». La marge et le plafond applicables devraient être publiés avant les mises et archivés avec la manche | **bloquant** pour l'équité vérifiable (à traiter en J1-Y1 / J1-S2) |
| EC-12 | Ordre de publication du sel | L'équité repose sur le fait que le sel est fixé **après** la publication de la première empreinte de la chaîne (étapes 3 puis 4 de SPEC §4) : sinon l'opérateur peut essayer des chaînes jusqu'à en trouver une favorable. La spécification donne l'ordre mais aucune preuve datée n'est prévue ; R-10 est ouverte | à préciser avec R-10 |
| EC-13 | Portée de « P(atteindre x) = (1 − marge) / x » | Exact à 2^-52 près pour x sur la grille des centièmes et 1,00 < x ≤ plafond ; vaut 1 pour x = 1,00 ; vaut 0 au-delà du plafond. Avec un plafond de 1 000x, 0,097 % des manches s'arrêtent au plafond : leur traitement dépend de R-1 | information |
| EC-14 | Empreinte publiée pendant `BETTING` | `seedHash` de la manche k est, par construction, la graine révélée de la manche k − 1 : il n'apporte aucune information nouvelle, ce qui est normal. Pour la toute première manche, la vérification du chaînage se fait contre la « première empreinte » publiée avant le lancement : à dire dans `FAIRNESS.md` | information |
| EC-15 | Documents désaccordés sur R-5 | SPEC §4 porte déjà le chiffre 3,96 %, mais `GAME-RULES.md` R-5 dit encore « à confirmer » et l'index de `JOURNAL.md` « toutes ouvertes » | information (Awa) |
| EC-16 | Ordre de compilation | `tools/simulation` dépend de `tests` (l'oracle y vit) ; dans le tableau `workspaces` de la racine, `tools/simulation` est compilé avant `tests`, et cette dépendance n'est pas dans le graphe de `ARCHITECTURE.md` §5.8. Contourné dans mon dossier (le script `build` de la simulation compile `tests` d'abord) ; `npm run build` réussit | information (Awa) |

### 4.3 État des écarts au 2026-11-28, après relecture de `FAIRNESS.md` contre SPEC §4

`FAIRNESS.md` §6 se déclare normatif (« deux implémentations qui la suivent donnent le même résultat pour toute entrée »). Un écart est dit **clos** quand ce texte tranche la question **et** que la comparaison du §2.4 prouve que le code de Koffi et l'oracle appliquent la même lecture. Réserve commune à EC-01 à EC-09 : voir EC-17.

| N° | État | Tranché par | Reste à faire |
| --- | --- | --- | --- |
| EC-01 (clé HMAC) | **clos** | `FAIRNESS.md` §6.2 étape 1 : les 32 octets décodés. Lecture de l'oracle | — |
| EC-02 (empreinte de chaînage) | **clos** | `FAIRNESS.md` §3 (dernier alinéa) et §6.1 : SHA-256 des 32 octets, sortie en minuscules | — |
| EC-03 (message HMAC) | **clos** | `FAIRNESS.md` §6.2 étape 2 et §8 : texte encodé en UTF-8, jamais décodé, même s'il a la forme d'une empreinte | — |
| EC-04 (forme du sel) | **clos pour le calcul, ouvert pour la publication** | `FAIRNESS.md` §6.1 : non vide, utilisé tel que publié, sans normalisation | Le calcul prend la chaîne au caractère près : une espace finale, un saut de ligne ou une autre composition Unicode changent **tous** les points d'arrêt. La décision R-10 devra fixer les caractères exacts du sel publié (proposition inchangée : ASCII imprimable) |
| EC-05 (représentation de la marge) | **clos** | `FAIRNESS.md` §6.1 : entier de points de base, 0 à 9 999 | Voir EC-18 (la configuration reste une fraction) |
| EC-06 (arithmétique) | **clos** | `FAIRNESS.md` §6.2 étape 5 et §6.3 : une division entière, formule identique à celle de l'oracle ; `crashPointFromDraw` rend les frontières testables ; 0 écart sur 799 200 frontières et 435 pièges (§2.4) | La page publique (J4-I5) devra utiliser ce même code : à vérifier en J4-S1 |
| EC-07 (unité du plafond) | **clos** | `FAIRNESS.md` §6.1 : centièmes entiers | — |
| EC-08 (bornes) | **clos** | `FAIRNESS.md` §6.1 : marge de 0 à 9 999 points de base, plafond de 100 à 2^53 − 1 ; hors bornes : `FairnessInputError` (testé) | — |
| EC-09 (casse de la graine) | **clos** | `FAIRNESS.md` §6.1 : majuscules et minuscules acceptées en entrée, minuscules en sortie. L'oracle, lui, refuse les majuscules : différence de domaine d'entrée, sans effet sur un résultat (§2.4) | — |
| EC-10 (égalité cible / point d'arrêt) | **clos** | Décision produit D-020 (`GAME-RULES.md` R-2) : l'égalité est gagnante ; le RTP de 97 % dès 1,01x vaut donc tel quel. Le simulateur garde `--tie-rule lose` comme contre-hypothèse | — |
| EC-11 (marge et plafond d'une manche non publiés) | **tranché, mise en œuvre non vérifiée : reste ouvert** | Décision du décideur produit du 2026-11-28 (**D-039**, en cours d'inscription dans `DECISIONS.md`) : la marge et le multiplicateur maximal sont publiés dans le message `round.betting`, avant l'ouverture des mises | Vérification de la mise en œuvre dans **J1-S2** (non commencée) : présence dans le contrat de `round.betting`, valeurs entières (EC-18), archivage avec la manche. `FAIRNESS.md` §2 et §5 ne le disent pas encore (EC-19) |
| EC-12 (ordre de publication du sel) | **ouvert** | Rien : `FAIRNESS.md` §8 et §10 renvoient à R-10, non décidée | `FAIRNESS.md` §2 range la première empreinte et le sel dans la même ligne « avant le lancement », sans dire que l'empreinte doit être publiée **avant** que le sel soit connu, ni comment le prouver par une date. À écrire avec R-10 |
| EC-13 (portée de la formule de probabilité) | **clos** | `FAIRNESS.md` §4 : énoncée « pour x de 1,01 au multiplicateur maximal » ; manches au plafond : R-1, D-019 | — |
| EC-14 (empreinte de la première manche) | **clos** | `FAIRNESS.md` §3 : « pour la toute première manche, c'est l'empreinte initiale » ; vérifié sur `chain.json` (§2.4) | — |
| EC-15 (documents désaccordés sur R-5) | **clos** | `GAME-RULES.md` R-5 renvoie à D-023 ; index du journal à jour | — |
| EC-16 (ordre de compilation) | **ouvert** (information) | — | `workspaces` de la racine et graphe de `ARCHITECTURE.md` §5.8 inchangés (`sim --> tests` absent). Toujours contourné dans `tools/simulation` ; `npm run build` réussit |

Bilan sur 16 écarts : **12 clos** (EC-01 à EC-03, EC-05 à EC-10, EC-13 à EC-15) ; **EC-04 clos pour le calcul seulement** ; **ouverts : EC-04 (publication du sel), EC-11 (tranché, à vérifier en J1-S2), EC-12, EC-16**.

### 4.4 Écarts ouverts par la relecture de `FAIRNESS.md` (2026-11-28)

Aucun ne porte sur un résultat de calcul : le code de Koffi et son §6 concordent avec SPEC §4 sur tous les cas comparés.

| N° | Sujet | Constat | Gravité |
| --- | --- | --- | --- |
| EC-17 | Où est le texte normatif | `FAIRNESS.md` dit en tête que SPEC §4 « fait foi », puis que son propre §6 est normatif. SPEC §4 n'a pas changé : il reste ambigu sur tout ce que EC-01 à EC-09 relevaient, et aucune entrée de `DECISIONS.md` n'enregistre ces choix (clé en octets, sel en UTF-8, points de base, division entière). Une troisième implémentation qui ne lirait que SPEC §4 pourrait encore diverger. À enregistrer : une décision technique « l'arithmétique de référence est `FAIRNESS.md` §6 », ou un renvoi depuis SPEC §4 | à préciser (Awa) |
| EC-18 | Marge : fraction dans la configuration, points de base dans le calcul | `GAME-RULES.md` §5 et `DECISIONS.md` gardent la clé `houseEdge` = 0,03 ; le calcul prend `houseEdgeBps` = 300. `houseEdgeToBps` arrondit avec une tolérance de 10^-6 point de base : 0,03000000001 est accepté et vaut 300 (essayé), 0,0300000004 est refusé. Sans danger pour le calcul, mais la valeur **publiée** au joueur (D-039) doit être l'entier réellement utilisé (`houseEdgeBps`, `maxMultiplierCents`), pas la fraction de la configuration : sinon le joueur doit refaire un arrondi que rien ne lui décrit | à préciser (J1-S2, avec D-039) |
| EC-19 | `FAIRNESS.md` en retard sur les décisions | §2 : la marge et le multiplicateur maximal ne sont dits publiés qu'« avant le lancement » ; §5 ne dit pas où le joueur trouve ceux **de sa manche** (D-039 : `round.betting`). §10 présente encore R-2 et R-4 comme à venir, alors que D-020 et D-022 sont actées | information (Koffi) |
| EC-20 | « Manche vérifiée » sans point d'arrêt comparé | `verifyRound` sans `claimedCrashPointCents` rend `valid: true` dès que le chaînage tient, et l'outil `verify-round` sans `--crash-point` affiche « Résultat : manche vérifiée ». Essai : mêmes graines que l'exemple de §5.1 avec `--house-edge-bps 500` → « manche vérifiée », point d'arrêt recalculé 24,01x au lieu de 24,51x, code 0. Le comportement est documenté et cohérent, mais le mot « vérifiée » couvre alors moins que ce que le joueur croit ; il montre aussi concrètement pourquoi EC-11 compte. Proposition pour l'outil et la page J4-I5 : « chaînage vérifié ; point d'arrêt recalculé, non comparé » quand rien n'est comparé, et rappel des paramètres utilisés | à préciser (Koffi, J4-I5) |

### 4.5 État des écarts EC-11 à EC-20 après J1-S2 (2026-11-28)

Échelle de gravité utilisée à partir d'ici : **bloquant J2** = à trancher avant que la tâche citée du jalon 2 démarre ; **avant mise en ligne** = à corriger avant l'ouverture aux joueurs ; **mineur**.

| N° | État | Constat de J1-S2 | Gravité | Destinataire |
| --- | --- | --- | --- | --- |
| EC-11 (marge et plafond d'une manche non publiés) | **clos pour le contrat** | D-039 est mise en œuvre dans les contrats : `round.betting`, les quatre formes de `state.sync`, chaque entrée de `history.rounds`, les quatre formes de `PublicRoundSnapshot` et `engine.round_opened.config` exigent `houseEdgeBps` et `maxMultiplierCents`, entiers, bornés ; fraction, texte, `null`, champ omis et anciens noms sont refusés (`draw-parameters.test.ts`, 14 tests). Restent : l'exécution (EC-34), l'archivage dans `rounds` (J2-M1), le préavis (EC-33) | — | — |
| EC-12 (ordre de publication du sel) | **ouvert** | Inchangé : R-10 non décidée. D-041 fixe la **forme** du sel, pas l'événement ni la preuve datée que l'empreinte initiale a été publiée avant lui | avant mise en ligne | Décideur produit (R-10), puis Koffi |
| EC-13, EC-14, EC-15 | **clos** | Inchangé (§4.3) | — | — |
| EC-16 (ordre de compilation) | **clos** | D-042 : `tests` précède `tools/simulation` dans `workspaces` ; graphe d'`ARCHITECTURE.md` §5.8 à jour ; `npm run build` exécuté : réussite. Le contournement dans le script `build` de `tools/simulation` est devenu inutile, laissé en place | — | — |
| EC-17 (où est le texte normatif) | **clos** | D-040 : `FAIRNESS.md` §6 fait foi. L'en-tête de `FAIRNESS.md` dit encore que SPEC §4 « fait foi » : reporté dans EC-19 | — | — |
| EC-18 (marge en fraction dans la configuration) | **clos** | D-040 : clé `houseEdgeBps` (entier) dans `game_config` ; `gameConfigSchema` refuse 0,03 ; la valeur publiée est l'entier (`draw-parameters.test.ts`). Une phrase de `FAIRNESS.md` §6.1 décrit encore l'ancienne clé : EC-19 | — | — |
| EC-19 (`FAIRNESS.md` en retard sur les décisions) | **clos par J1-CK1 (constaté en J1-CS1)** : les cinq points sont corrigés, relus, et fixés par six tests ordinaires de `documents.test.ts`. État d'origine : ouvert, étendu | Quatre points, chacun fixé par un test `it.fails` de `documents.test.ts` : §2 ne dit pas que la marge et le multiplicateur maximal **de la manche** sont dans `round.betting` (D-039) ; §2 ne cite que `round.crashed` comme lieu de révélation (une manche invalidée révèle sa graine dans `round.voided`) ; §6.1 décrit une configuration `houseEdge` = 0,03 que D-040 a supprimée ; §10 présente R-2 et R-4 comme à venir (D-020, D-022). En plus : en-tête « SPEC §4, qui fait foi » contre D-040 | mineur | Koffi |
| EC-20 (« manche vérifiée » sans point d'arrêt comparé) | **clos pour la bibliothèque et l'outil (J1-CS1)** : `verifyRound` rend `verdict` (`VERIFIED`, `CHAIN_ONLY`, `FAILED`) ; contrôlé sur les sept combinaisons chaînage × point d'arrêt et sur 2 000 manches contre l'oracle ; outil essayé à la main (codes 0, 1, 3 conformes). Restent la page J4-I5 et EC-51. État d'origine : ouvert | Re-vérifié aujourd'hui : `verify-round` sans `--crash-point`, avec `--house-edge-bps 500` au lieu de 300, affiche « Résultat : manche vérifiée » et sort avec le code 0. Fixé par un test (`draw-parameters.test.ts`, « EC-20 ») | avant mise en ligne (outil et page J4-I5) | Koffi, Inès |

Bilan EC-01 à EC-20 après J1-CS1 : **18 clos** ; **ouvert : EC-12** (décision R-10) ; EC-04 clos pour le calcul et pour la forme (D-041), son reste (quel événement fixe le sel) est EC-12.

### 4.6 Écarts ouverts par la vérification des contrats (J1-S2, 2026-11-28)

Chaque écart marqué ◆ est fixé par un test `it.fails` portant son numéro : la suite reste verte, et le test devient rouge le jour où le contrat ou le document est corrigé — c'est le signal pour clore l'écart.

**Bloquants pour le jalon 2**

| N° | Sujet | Constat | Référence | Bloque | Destinataire |
| --- | --- | --- | --- | --- | --- |
| EC-21 ◆ | Débit arrivé après son annulation : débit sans mise | Quand un débit reste sans réponse à la fermeture des mises, le jeu refuse la mise et envoie un `rollback` (D-035 point 2). La requête de débit peut encore être en route et arriver **après**. Rien ne dit ce que fait alors le portefeuille (question P-3), et le contrat n'a **aucun code de refus** pour ce débit tardif : `DEBIT_REFUSAL_CODES` ne contient pas `DEBIT_ROLLED_BACK`, alors que le crédit l'a. Si le débit tardif est appliqué, le joueur est débité d'une mise qui n'existe pas, et le jeu ne l'apprend qu'au rapprochement (lui-même non défini, P-9). Par ailleurs `PROTOCOL.md` §5.10 promet au joueur « rien ne reste débité » à un moment où l'annulation peut encore être en cours | `WALLET-API.md` §3.5, §8.2, §10 P-3 ; `contract/codes.ts` ; `wallet-contract.test.ts` | J2-M2 (le portefeuille simulé doit choisir un comportement), J2-M3 | Mariam (contrat), Awa (règle), décideur produit (transmettre P-3 : Q-15) |
| EC-22 ◆ | Ordre de lecture des événements du moteur : un gain peut être perdu | `ARCHITECTURE.md` §8.2 laisse à J2-M4 le choix entre un lecteur unique et des répliques qui « tolèrent le désordre » avec une règle écrite. Exécutée telle qu'elle est écrite sur la table des transitions, cette règle **perd un gain** : si `engine.round_crashed` est consommé avant `engine.cashout_decided`, la mise passe à `LOST`, puis la décision d'encaissement vise un statut définitif et est « acquittée et ignorée ». De même, `engine.round_started` consommé avant `engine.bet_registered` rembourse une mise que le moteur fait jouer | `ARCHITECTURE.md` §8.2 « Ordre », §8.3 point 4 ; `event-order.test.ts` (modèle de la règle, 6 tests) | J2-M4 | Awa (trancher : lecture ordonnée par manche), Mariam |
| EC-24 | Emplacement (`slot`) après un refus ou une annulation | SPEC §7 impose l'unicité (`round_id`, `player_id`, `slot`). Une mise refusée (solde insuffisant, portefeuille muet, arrivée trop tard) ou annulée par le joueur est une ligne `CANCELLED`, jamais supprimée (D-027). Aucun document ne dit si cette ligne occupe l'emplacement : le joueur qui annule, ou dont la première tentative échoue, peut-il remiser sur le même emplacement dans la même manche, ou reçoit-il `SLOT_TAKEN` ? La contrainte d'unicité de la base en dépend | SPEC §7 ; `GAME-RULES.md` §3 ; `error-codes.ts` (`SLOT_TAKEN`) | J2-M1 (contrainte), J2-M3 | Awa (règle ; décideur produit si elle le juge nécessaire), Mariam |

**À corriger avant mise en ligne**

| N° | Sujet | Constat | Référence | Destinataire |
| --- | --- | --- | --- | --- |
| EC-25 ◆ | `history.rounds` part en cours de manche avec des champs `crashPoint` et `seed` | Le message est envoyé juste après `state.sync`, donc à toute connexion, y compris au milieu d'une manche. Son schéma a `crashPoint` et `seed`. Que la manche en cours n'y figure jamais est une règle d'exécution, écrite nulle part et impossible à prouver sur un schéma. `PROTOCOL.md` §2.4 énumère les messages « qui peuvent partir avant `round.crashed` » sans citer `history.rounds` ni `round.voided`, alors que §1 et §6.8 disent le contraire : le document se contredit. À écrire : « uniquement des manches `SETTLED`, jamais l'identifiant de la manche en cours », et à tester sur le serveur réel avec `secrecy-monitor.ts` (règle `OUTCOME_BEFORE_END`) | `PROTOCOL.md` §1, §2.4, §6.8 ; `secrecy.test.ts`, `documents.test.ts` | Yao (document), Mariam (source J3-M1), Seydou (J3-S2) |
| EC-27 | Encaissement confirmé mais jamais vu : `bet.cashed` perdu, ou reconnexion après la fin de la manche | `bet.cashed` passe par la diffusion Pub/Sub, qui peut perdre (D-014). Le battement ne signale que la perte d'un message `round.*` ; rien ne signale au client la perte d'un message qui lui est adressé. Or « il n'y a pas de message par mise perdue : le client le déduit » : un client qui a manqué `bet.cashed` affichera sa mise **perdue** à `round.crashed`. Et s'il se reconnecte après la fin de la manche, `state.sync` ne porte que les mises de la manche **en cours** : aucun message ne lui dira si son encaissement a réussi. L'argent est juste, l'affichage est faux, sur de l'argent. SPEC §9 exige « état complet restauré par `state.sync` » | `PROTOCOL.md` §5.3, §5.11, §5.12, §6.5 ; `bets-api.ts` (`playerStateResponseSchema`) | Yao, Awa |
| EC-30 | Confiance interne : une décision d'encaissement n'est ni bornée ni recoupée | `engine.cashout_decided.multiplierCents` n'a pas de borne supérieure, et le contrat dit que le service de mises « ne remet jamais la décision en cause ». Les flux Redis et l'API HTTP interne (qui reçoit `playerId` dans le corps) n'ont aucune authentification (`ARCHITECTURE.md` §8.7 : « à fixer en J3 »). Quiconque écrit dans le flux, ou un moteur défaillant, fait créditer un gain arbitraire (plafonné seulement par `maxPayoutPerBet`) ; quiconque atteint l'API interne mise au nom de n'importe quel joueur. Demandé : le service de mises refuse et alerte si le multiplicateur dépasse `maxMultiplierCents` de la manche, si `AUTO` ≠ cible, si `MAX_PAYOUT` ≠ `forcedCashoutCents`, si `playerId` ≠ propriétaire de la mise ; accès Redis et API interne authentifiés | `engine-events.ts` ; `ARCHITECTURE.md` §8.4, §8.7 | Awa, Mariam (J2-M4), Yao (J3-Y1) |
| EC-31 ◆ | Réponse du portefeuille prise pour un succès : mise sans débit | Les réponses ne sont pas signées (`WALLET-API.md` §7.6), et rien dans le contrat n'impose au connecteur de comparer le `txId` d'une réponse `OK` à celui de la requête : une réponse croisée ou forgée, valide pour le schéma, confirme un débit qui n'a pas eu lieu. Demandé dès J2-M2 : `txId` (et `originalTxId`) de la réponse ≠ requête → issue `UNKNOWN`. Signature ou TLS mutuel des réponses : à décider avec P-7 | `WALLET-API.md` §3.3, §7.6 ; `contract/client.ts` ; `wallet-contract.test.ts` | Mariam |
| EC-32 | Aucun jeton d'époque du moteur dans ses événements | Après une bascule, un ancien moteur encore vivant (pause longue, verrou perdu) peut continuer d'écrire dans le flux : décisions d'encaissement après l'invalidation de la manche, arrêt d'une manche déjà invalidée. Les événements ne portent ni identité ni époque du moteur ; `eventId` = type + manche + mise. Le seul garde-fou écrit est le refus d'un indice de chaîne déjà enregistré. À décider **avant J2-K3** si l'on veut éviter un changement de contrat en J3-K1 (« protection contre deux moteurs actifs ») | `engine-events.ts` ; D-030, D-037 ; PLAN J3-K1 | Awa, Koffi |
| EC-33 | L'opérateur connaît les graines : invalidation choisie, paramètres choisis | (1) Sans préavis (reste de Q-14, déjà à l'index), marge et multiplicateur maximal peuvent être changés juste avant une manche dont l'opérateur connaît la graine. (2) Une manche peut être invalidée pendant `BETTING` ou au début de `RUNNING` une fois les mises connues ; la graine est révélée, la manche est « vérifiable », et l'opérateur a évité une manche coûteuse. `round.voided` ne porte pas le motif (`reason` reste interne) et rien ne prévoit de publier ni de surveiller le nombre d'invalidations | D-039 (dernier alinéa), D-037 ; `PROTOCOL.md` §6.4 | Décideur produit (Q-14 reste ; publication et alerte sur les invalidations), Awa |
| EC-34 | « La valeur publiée est celle du tirage » (D-039, conséquence 2) : une intention, pas une garantie du contrat | Les deux valeurs existent en trois exemplaires (diffusion `round.betting`, `PublicRoundSnapshot`, `engine.round_opened.config`) qu'aucun contrat ne relie, et ce que le moteur passe réellement au tirage reste dans sa mémoire. Une manche publiée avec une marge et tirée avec une autre passe tous les schémas (test). Ce qui existe : **tout joueur le détecte après coup** en recalculant avec les valeurs publiées (test : `verifyRound` rend `valid: false`), à condition de comparer le point d'arrêt (EC-20). À prouver à l'exécution | D-039 ; `ARCHITECTURE.md` §5.6 ; `draw-parameters.test.ts` | Koffi (J2-K1), Seydou (J2-S1) |
| EC-35 | Paramètres dont le client a besoin et qu'aucun message ne porte | `growthRatePerMs` (courbe), `minBet`, `maxBet`, `maxPayoutPerBet` : configurables, donc à ne pas figer dans le client. Sans `maxPayoutPerBet`, un encaissement d'office `MAX_PAYOUT` surprend le joueur. Déjà demandé par Yao (journal) ; numéroté ici pour le suivi | `PROTOCOL.md` §8 | Awa ; avant J4-I4 |
| EC-39 | Crédit qui ne peut pas aboutir : alerte, mais aucun chemin | Deux cas. (1) Les réponses du portefeuille sont validées en objets stricts : si le portefeuille réel ajoute un champ, un crédit appliqué est lu `UNKNOWN` et rejoué sans fin (signalé par Mariam). (2) Un crédit refusé (`DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`) est « anormal, alerte » : le gain est dû et rien ne dit ce que devient la ligne `wallet_tx` ni qui paie le joueur | `WALLET-API.md` §2.1, §3.4 ; `contract/schemas.ts` | Awa (tolérance aux champs inconnus venant de l'extérieur), Mariam, `RUNBOOK.md` (J5-M1) |
| EC-40 | Plafond par manche : aucun arbitre unique | Le service de mises est « sans état, répliqué » et le moteur, seul à voir toutes les mises d'une manche, ne reçoit aucun montant d'exposition (`bets.bet_placed` porte la mise et les seuils, pas l'exposition) et ne fait « aucun calcul d'argent ». Deux répliques qui acceptent en même temps peuvent dépasser `maxRoundExposure`. La règle est exprimable, son atomicité ne repose sur aucun contrat | D-031 ; `bets-events.ts` | Mariam (J2-M3), Seydou (J2-S1 : test de concurrence) |

**Mineurs**

| N° | Sujet | Constat | Référence | Destinataire |
| --- | --- | --- | --- | --- |
| EC-23 ◆ | Refus du portefeuille sans code côté joueur | `PLAYER_NOT_FOUND` refuse un débit mais n'est pas un code du protocole joueur ; idem pour les refus de `session/validate`. Correspondance à fixer (signalé par Mariam) | `contract/codes.ts` ; `error-codes.ts` | Awa, Mariam (J2-M3), Yao (J3-Y1) |
| EC-26 ◆ | Rien dans un schéma n'empêche la graine de voyager sous un autre nom | `seed` et `seedHash` ont la même forme (64 hexadécimaux) : publier l'une à la place de l'autre passe tous les schémas. Les identifiants (`roundId`, `betId`, `requestId`, `eventId`) acceptent aussi 64 caractères hexadécimaux, et `roundId` est fabriqué par le moteur, seul détenteur de la graine, sans règle de fabrication écrite. Par ailleurs l'empreinte de la manche N+1 **est** la graine de la manche N : toute annonce anticipée de la manche suivante révèle la graine courante. Demandé : écrire « `roundId` ne dérive jamais de la graine » ; contrôle à l'exécution par `secrecy-monitor.ts` (règle `SEED_SEEN_BEFORE_REVEAL`) | `primitives.ts` ; `FAIRNESS.md` §3 ; `secrecy.test.ts` | Koffi (J2-K1), Seydou (J2-S1) |
| EC-28 ◆ | `bet.cancel` : demande d'argent sans `requestId` | SPEC §1 veut un identifiant unique par opération d'argent ; SPEC §5 n'en donne pas à `bet.cancel`. La mise sert de clé naturelle (une annulation au plus, `txId` dérivé), ce qui tient. Mais la réponse à un rejeu n'est pas définie : « première réponse » (`bets-api.ts`) ou `BET_NOT_ACTIVE` (mise déjà annulée) ? À écrire, et à consigner comme exception voulue | SPEC §1, §5 ; `PROTOCOL.md` §2.3 | Awa, Yao |
| EC-29 ◆ | `REQUEST_ID_CONFLICT` inexprimable pour un encaissement ; portée du `requestId` non dite | `PROTOCOL.md` §2.3 annonce le refus pour `bet.place` **et** `bet.cashout`, mais `CashoutRejectionCode` ne contient pas ce code. Non dit non plus : un `requestId` est-il unique par joueur ou globalement (SPEC §7 : unicité de `bets.request_id`, donc globale — un joueur pourrait alors sonder ou bloquer l'identifiant d'un autre) ? | `PROTOCOL.md` §2.3 ; `error-codes.ts` | Yao, Awa |
| EC-36 ◆ | « Un compte, une session » entre plusieurs passerelles | Aucun contrat interne ne porte « ce joueur s'est connecté ailleurs » : la règle n'est applicable que par une passerelle unique. Renvoyé à J3-Y1 par D-024. Lié : une session évincée qui se reconnecte avec le même jeton évince à son tour la nouvelle (dépend de Q-13) | D-024 ; `channels.ts` | Yao (J3-Y1) |
| EC-37 ◆ | Mémoire des nonces juste égale à la durée de validité | Requête horodatée T valable tant que l'horloge du portefeuille est dans [T − 30 s ; T + 30 s] ; nonce retenu « 60 secondes ». Une requête acceptée à T − 30 s est encore valable à T + 30 s, instant où son nonce peut être oublié : les deux bornes se touchent. Sans effet sur l'argent (le `txId` protège), utile pour `balance` et `session/validate`. Proposition : retenir le nonce jusqu'à T + 30 s + marge | `WALLET-API.md` §7.3 | Mariam |
| EC-38 ◆ | `state.sync` accepte des états impossibles | Une manche `RUNNING` avec une mise `LOST` ou `REFUNDED`, une mise d'une autre manche que `round.roundId` : acceptés par le schéma. Pas une fuite avant l'arrêt (le service de mises n'apprend la perte qu'après), mais un client ne peut pas s'y fier | `server-messages.ts` | Yao |
| EC-41 ◆ | Documents désaccordés | (1) `PROTOCOL.md` §6 : ajouts encore « à valider par Awa », alors que PLAN J1-Y1 les veut « validés » (J1-A2). (2) D-040, « État de la preuve », dit que la comparaison n'est pas faite et que quatre tests échouent : elle est faite, 0 écart (§2.4). (3) SPEC §3 : le point d'arrêt « n'est transmis à aucun autre service avant `CRASHED` » ; une décision `MAX_MULTIPLIER` (D-019), émise avant l'événement d'arrêt, apprend au service de mises que la manche s'arrête au maximum — quelques millisecondes avant, sans usage possible : à écrire comme exception. (4) `bets-api.ts` : « `playerId` jamais dans l'URL » ; `GET /balance?playerId=` l'y met (imposé par SPEC §6 ; question P-5). (5) SPEC §7 : la table `rounds` n'a ni les deux paramètres du tirage ni le marqueur d'invalidation (D-039, D-037 : J2-M1) | cités | Awa (J1-A2) |
| EC-42 | Sens de `balance` dans `bet.cashed` | « Solde connu à la décision ; il n'attend pas le crédit ». L'exemple du document (24 000 après la mise, puis 25 370 après un gain de 1 370) montre un solde qui **inclut** un gain pas encore crédité : c'est un solde calculé par le jeu, qui « ne détient aucun solde » (SPEC §6). Dernier solde lu au portefeuille, ou estimation ? | `PROTOCOL.md` §5.11 | Yao, Mariam |

### 4.7 État de EC-21 à EC-42 après J1-CS1 (2026-11-28)

Le §4.6 garde le texte d'origine. Chaque état ci-dessous est le résultat de **mon propre contrôle** du contrat ou du document corrigé, pas la reprise de la réponse du développeur. Vocabulaire : **clos** = corrigé, contrôlé, fixé par un test ordinaire ; **tranché, à prouver** = une décision répond à l'écart, mais sa preuve demande un service qui n'existe pas (un `it.todo` porte le numéro) ; **partiel** = une part corrigée, une part ouverte ; **ouvert** = inchangé (un `it.fails` porte le numéro).

| N° | État | Ce que j'ai contrôlé | Ce qui reste | Gravité du reste | Destinataire |
| --- | --- | --- | --- | --- | --- |
| EC-21 (débit après annulation) | **partiel** | `DEBIT_ROLLED_BACK` est un refus possible de `debit`, lu comme tel et jamais montré au joueur ; `PROTOCOL.md` §5.10 dit « tout prélèvement est annulé », plus « rien ne reste débité » ; W-1 à W-6 sont écrites ; P-3 est la question prioritaire du document | Le comportement est **demandé** au portefeuille, pas obtenu : sans réponse à P-3, un joueur peut être débité sans mise. W-1 et W-2 n'ont pas de code. À confirmer : que c'est bien la draft.2 qui a été retransmise | **bloquant mise en ligne** (plus bloquant J2) | Décideur produit, Mariam |
| EC-22 (ordre des événements) | **clos pour la règle** | Contrôle indépendant de D-058 (§5.7) : aucun ordre d'arrivée ne perd un gain ni ne rembourse une mise jouée ; les deux scénarios de l'écart donnent `CASHED` | Le code de J2-M4. Deux défauts trouvés à côté de la règle : EC-43, EC-44 | à prouver en J2-S1 | Mariam, Seydou |
| EC-23 (refus du portefeuille sans code joueur) | **clos pour la décision** | La table de D-050 a une ligne pour chacun des 12 refus des cinq appels, et tout code qu'elle montre au joueur est un code du protocole ; `PLAYER_NOT_FOUND` n'est jamais montré | La table n'existe qu'en texte | à prouver en J2-S1, J3-S2 | Mariam, Yao |
| EC-24 (emplacement après refus ou annulation) | **clos** | D-054, `holdsSlot`, contrôles de `playerState` et de `state.sync`, `PROTOCOL.md` §2.6 | L'index partiel de la base | à prouver en J2-S1 | Mariam |
| EC-25 (`history.rounds` en cours de manche) | **clos pour le schéma et le document** | `openRoundId` obligatoire ; une liste qui contient la manche nommée, ou deux fois la même manche, est refusée, y compris dans l'enveloppe de diffusion ; §2.4 cite les quatre messages porteurs et la règle | Un émetteur qui déclare une autre manche ouverte passe le schéma : règle d'exécution `OPEN_ROUND_MISSTATED`. Les réponses internes `recentRounds` et `voidedRounds` ne nomment pas la manche en cours | à observer en J3-S2 | Mariam, Seydou |
| EC-26 (graine sous un autre nom) | **tranché, à prouver** | D-062 fixe une règle de fabrication des identifiants. Les schémas sont inchangés : tout identifiant d'un message antérieur à l'arrêt accepte encore 64 caractères hexadécimaux (constaté) | Contrôle sur un moteur réel | à observer en J2-S1 | Koffi, Seydou |
| EC-27 (encaissement confirmé jamais vu) | **partiel** | `previousRoundBets` existe, strict, mêmes huit champs qu'une mise de `bets` ; une mise `CASHED` porte toujours son gain ; `playerState` annonce les deux manches | Le joueur resté connecté n'a toujours aucun message ; « dernière manche terminée » reste ambigu quand la manche courante est `CRASHED` (signalé par Yao) | avant J4-I4 | Yao (J2-Y1), Awa, Mariam |
| EC-28 (`bet.cancel` sans `requestId`) | **clos** | Exception consignée (D-062, `PROTOCOL.md` §2.3) avec la règle de rejeu ; la clé est la mise aux trois niveaux ; un rejeu tardif ne peut pas viser une autre mise | Comportement du service | à prouver en J2-S1 | Mariam |
| EC-29 (`REQUEST_ID_CONFLICT`, portée) | **clos** | La contestation d'Awa est fondée : c'était le document qui était faux, il est corrigé ; portée globale écrite | La forme d'un `requestId` n'est pas imposée : EC-49 | — | — |
| EC-30 (décision du moteur non recoupée, pas d'authentification interne) | **tranché, à prouver** | Rien n'est contrôlable : D-060 ne change aucun contrat (`multiplierCents` reste sans borne dans le schéma, par choix) | Les cinq contrôles (J2-M4) ; comptes Redis et API interne authentifiée (J3) | avant mise en ligne | Mariam, Yao, Awa |
| EC-31 (réponse prise pour un succès) | **partiel** | `readWalletResponse`, essayé de l'extérieur : 9 réponses `OK` croisées ou forgées et 13 autres réponses anormales sont toutes `UNKNOWN`, les croisées avec alerte immédiate | Rien n'appelle encore cette fonction (client HTTP : J2-M2). Refus, requêtes rejetées et réponse de session ne nomment rien : **EC-50**. Réponses non signées (P-13) | avant mise en ligne | Mariam |
| EC-32 (époque du moteur) | **tranché, à prouver** | `engineEpoch` et `seq` obligatoires, entiers ≥ 1, dans les dix événements du moteur et dans eux seuls | La garantie principale (écriture conditionnelle E-3) n'est pas écrite. Démontré : si deux moteurs écrivent la même position, c'est le premier arrivé qui est appliqué | avant J3-K1 ; à prouver en J2-S1, J3-S2 | Koffi, Mariam |
| EC-33 (invalidation choisie, paramètres choisis) | **partiel** | Préavis (D-055) et journal (D-056) : contrats contrôlés (§1.4) | Le préavis se contourne par d'autres clés (EC-45) et ne se vérifie pas de l'extérieur (EC-46) ; le journal a des trous de cohérence (EC-47) ; Q-19 | avant mise en ligne | Décideur produit, Awa |
| EC-34 (valeur publiée = valeur du tirage) | **ouvert**, accepté | Règle d'exécution ajoutée à l'oracle (`ROUND_PARAMETERS_CHANGED`) : les paramètres d'une manche ne varient pas d'un message à l'autre | Preuve sur le moteur | à prouver en J2-S1 | Koffi, Seydou |
| EC-35 (paramètres dont le client a besoin) | **clos** | `publicConfig` obligatoire dans `round.betting`, `state.sync` (quatre formes) et `PublicRoundSnapshot` ; quatre clés, toute autre clé de configuration refusée | EC-48 | — | — |
| EC-36 (une session entre plusieurs passerelles) | **ouvert**, accepté | Inchangé (`it.fails`) | Contrat interne | avant J3-S2 | Yao (J3-Y1), Awa |
| EC-37 (mémoire des nonces) | **clos** | `WALLET_NONCE_RETENTION_MS` = 90 s, trois fenêtres ; §7.3 corrigé | — | — | — |
| EC-38 (`state.sync` accepte des états impossibles) | **ouvert, étendu** | Fermé : `CASHED` ⇔ gain renseigné ; aucune mise `CANCELLED`. Toujours accepté : mise `LOST` dans une manche `RUNNING`, mise d'une autre manche dans `bets`, mise de la manche en cours dans `previousRoundBets`, même mise dans les deux listes | Refonte de `state.sync` ; règle d'exécution ajoutée à l'oracle en attendant | mineur | Yao (J2-Y1) |
| EC-39 (crédit qui ne peut pas aboutir) | **partiel** | (1) clos : un champ inconnu dans une réponse est ignoré et seul son nom est rapporté. (2) décidé : un crédit refusé n'est plus rejoué | La procédure de versement n'existe pas (Q-20, P-14, `RUNBOOK.md`) | avant mise en ligne | Décideur produit, Mariam |
| EC-40 (plafond par manche sans arbitre) | **tranché, à prouver** | Aucun contrat ne change | Test de concurrence | à prouver en J2-S1 | Mariam, Seydou |
| EC-41 (documents désaccordés) | **partiel** | (1) clos. (2) clos : la contestation d'Awa est fondée, le complément à D-040 existait hors de ma branche. (3) clos : exception écrite (D-062, `ARCHITECTURE.md` §8.4). (4) clos : commentaire corrigé | (5) SPEC §7 inchangé (Q-18). **(6) nouveau** : `CHANGELOG.md` et le README de `@shivala/protocol` décrivent encore le protocole version 1 et le contrat `draft.1`, avec des « changements annoncés, pas encore faits » qui sont faits. (7) `alerts.ts` décrit `ENGINE_EVENT_GAP` et `ENGINE_SEQUENCE_CONFLICT` « dans la manche », alors que `seq` est global | mineur ; (6) avant publication de `0.1.0` | Awa ; décideur produit pour (5) |
| EC-42 (`balance` de `bet.cashed`) | **clos** | §5.11 : dernier solde rendu par le portefeuille, jamais augmenté du gain ; l'exemple vaut le solde de `bet.accepted` | Message de solde après crédit (J2-Y1) | — | Yao |

Bilan EC-21 à EC-42 : **9 clos** (EC-22 pour la règle, EC-23, EC-24, EC-25, EC-28, EC-29, EC-35, EC-37, EC-42) ; **6 partiels** (EC-21, EC-27, EC-31, EC-33, EC-39, EC-41) ; **4 tranchés, à prouver sur des services** (EC-26, EC-30, EC-32, EC-40) ; **3 ouverts** (EC-34, EC-36, EC-38). Les deux réponses contestées par Awa (EC-29, EC-41 point 2) sont acceptées ; je n'en conteste aucune.

### 4.8 Écarts ouverts par J1-CS1 (2026-11-28)

Trouvés en réexaminant les ajouts et en cherchant à contourner les décisions de clôture. ◆ : fixé par un `it.fails` à son numéro. ○ : `it.todo` (rien dans un contrat ne permet de l'exprimer par un test aujourd'hui).

**À trancher avant la tâche citée du jalon 2**

| N° | Sujet | Constat | Référence | Avant | Destinataire |
| --- | --- | --- | --- | --- | --- |
| EC-44 ○ | Soumettre une mise, c'est deux écritures (base, flux) : un arrêt entre les deux n'est pas couvert par D-058 | O-7 dit que soumettre une mise et appliquer le départ se font sous le même verrou. Rien ne dit dans quel ordre s'écrivent « soumise » en base et `bets.bet_placed` dans Redis, ni ce que fait un service qui redémarre avec une mise prise entre les deux. Exécuté sur la table : **flux d'abord, arrêt avant la marque** → le moteur inscrit et fait jouer la mise, la table la rembourse au départ (`PENDING` non soumise) et classe son encaissement « gain en litige » ; si elle perd, le joueur est remboursé d'une mise perdue. **Marque d'abord, arrêt avant le flux** → aucun mouvement faux, mais la mise reste `PENDING` et la manche ne peut pas se clore tant que l'événement n'est pas réécrit. Demandé : écrire la marque avant le flux, réémettre au redémarrage tout `bets.bet_placed` d'une mise « soumise » sans réponse, et décider de l'effet de `engine.bet_registered` sur une mise non soumise (aujourd'hui « anomalie », la mise n'est pas touchée) | D-058 (O-6, O-7), `ARCHITECTURE.md` §8.3, §8.9 ; `event-order.test.ts` | **J2-M3, J2-M4** | Awa, Mariam |
| EC-43 ◆ | La fonction de référence répond « doublon » pour un événement qu'elle ne peut pas identifier | `classifyEngineEvent` ne reçoit que l'époque et `seq`. À une position déjà appliquée, elle répond `DUPLICATE` (« acquitter, sans effet ») aussi bien pour une relivraison que pour **un autre événement** de même époque ou d'époque inférieure (Redis restauré à un état antérieur, compteurs revenus en arrière). La distinction — comparer l'`eventId` gardé pour cette position — n'existe que dans un commentaire, alors que la consigne à J2-M4 est d'« appliquer par `classifyEngineEvent` ». Un service qui suit la fonction seule écarte ces événements en silence : des décisions d'encaissement peuvent y être. Demandé : que la fonction prenne l'`eventId` appliqué à la position, ou rende une disposition « à confirmer » ; et dire combien de positions le service garde en mémoire | `event-order.ts` ; D-058 (O-4), D-059 (E-5) | **J2-M4** | Awa, Mariam |
| EC-50 ◆ | Portefeuille : un refus, une requête rejetée et une réponse de session ne nomment rien | L'écho du `txId` ne couvre que les réponses `OK`. (a) Un refus croisé (`REFUSED` destiné à un autre débit) est lu comme le refus de celui-ci : si le débit a en réalité été appliqué, la mise est refusée, aucune annulation ne part, le joueur reste débité jusqu'au rapprochement. (b) D-050 dit d'un `ERROR` sur un débit « rien n'a été fait, pas d'annulation » ; c'est faux pour `REPLAYED_REQUEST`, qui signifie que **cette requête a déjà été reçue une fois** (réémission par une couche réseau), et douteux pour `TX_ID_CONFLICT`. (c) Le code d'un `ERROR` n'est pas recoupé avec son statut HTTP. (d) Une réponse `OK` de `session/validate` pour un autre joueur est un succès : rien ne la lie au jeton envoyé. Demandé : traiter `ERROR` sur un débit comme une issue inconnue pour l'annulation (une annulation de trop est sans effet, D-051) ; demander l'écho du `txId` dans les refus (P-13) ; signature ou TLS mutuel des réponses avant la mise en ligne | `response.ts`, D-050, `WALLET-API.md` §2.4, §7.7 ; `wallet-contract.test.ts` | **J2-M3** pour (b) ; mise en ligne pour le reste | Awa, Mariam |

**À corriger avant mise en ligne**

| N° | Sujet | Constat | Référence | Destinataire |
| --- | --- | --- | --- | --- |
| EC-45 ◆ | Le préavis de 24 heures se contourne par les clés qu'il ne lie pas | D-055 lie `houseEdgeBps` et `maxMultiplierCents`, « et eux seuls ». L'opérateur connaît les graines à venir. Baisser `maxPayoutPerBet` pour une manche force l'encaissement d'office de toute mise importante à un petit multiplicateur ; baisser `maxRoundExposure` (publié nulle part) ou `maxBet` écarte les joueurs de cette manche. C'est l'effet d'une baisse du multiplicateur maximal, applicable « à la prochaine manche », sans préavis (D-015). Trois de ces clés sont publiées avec la manche, six secondes avant ; le plafond d'exposition ne l'est pas du tout | D-055 règle 2, D-015, D-031, D-032 ; `closing-decisions.test.ts` | Décideur produit (étendre le préavis à ces clés, ou assumer et publier), Awa |
| EC-46 ◆ | Le préavis est imposé, mais personne ne peut le vérifier de l'extérieur | (a) `drawParameterSchedule` rend au plus 50 changements et sa requête n'a pas de curseur : un 51e changement **en attente** n'est montré à personne et entre en vigueur quand même. (b) Une manche archivée ne porte pas son instant d'ouverture : nul ne peut contrôler qu'elle a été tirée avec la marge alors en vigueur. (c) L'instant d'annonce est déclaré par l'émetteur : un changement antidaté, ou « annoncé » dans le futur de la réponse qui le publie, passe le schéma ; seule la base fait foi, et rien n'est signé ni chaîné. (d) `current` n'est lié à aucun changement. (e) Deux changements de la même clé au même instant passent le schéma (règle 6 de D-055). (f) L'instantané de configuration que lit le moteur ne porte aucun instant : le moteur applique ce qu'on lui publie | `bets-api.ts`, `draw-parameter-notice.ts`, `game-config.ts` | Awa, Mariam (J2-M5, J3-M1), Yao (J2-Y1) |

**Mineurs**

| N° | Sujet | Constat | Référence | Destinataire |
| --- | --- | --- | --- | --- |
| EC-47 ◆ | Journal des manches invalidées : « aucune manche ne manque » n'est pas contrôlable | La règle 4 de D-056 publie `chainIndex` pour que les indices de l'historique et du journal se suivent sans trou ; une manche de l'historique (`recentRounds`, `history.rounds`) n'a pas de `chainIndex`. Une page du journal accepte deux fois la même manche, un ordre quelconque, et plus d'entrées que le total publié de manches invalidées | `bets-api.ts` ; D-056 | Awa, Yao (J2-Y1) |
| EC-48 ◆ | La configuration publique d'une manche peut se contredire | `gameConfigSchema` refuse `minBet` > `maxBet` et `maxBet` > `maxPayoutPerBet` ; l'extrait publié (`publicConfig`) a perdu les deux contrôles. `growthRatePerMs` est le seul nombre à virgule qu'un client reçoit, borné seulement par « positif et fini » | `game-config.ts`, `server-messages.ts` | Awa, Yao |
| EC-49 ◆ | Un `requestId` est unique pour tout le jeu et pour toujours, mais sa forme n'est pas imposée | D-062 s'appuie sur des UUID version 4 tirés par le client. Le schéma accepte « 1 » : le premier joueur qui l'emploie le bloque pour tous les autres, à jamais. Sans gravité avec notre client ; à fermer par le format si un autre client existe un jour | `primitives.ts` ; D-062 | Awa, Yao, Inès |
| EC-51 ○ | L'outil `verify-round` sort avec le code 0 sans rien vérifier si un argument vaut `-h` ou `--help` | Le code 0 est réservé à « manche vérifiée ». Essai : `--salt -h` avec une marge fausse et un point d'arrêt faux → aide affichée, code 0. Une valeur n'est pas une option ; un script qui se fie au code de sortie conclut à tort | `cli/verify-round.ts` | Koffi |

Constats sans numéro (pas de changement demandé) : une réponse `OK` du portefeuille qui porte aussi un code de refus est lue comme un succès — c'est la règle « seul `outcome` porte l'issue » de D-049, écrite à l'attention du portefeuille, et le rapprochement en est le seul filet ; les exemples exportés d'une manche archivée et d'une manche invalidée ont une graine et une empreinte factices qui ne se vérifient pas entre elles.

## 5. Vérification des contrats (J1-S2, réexaminée en J1-CS1)

Faite le 2026-11-28 sur la branche où tout le jalon 1 est intégré. Les tests sont dans `tests/src/contracts/` ; ils importent `@shivala/protocol`, `@shivala/wallet-connector` et `@shivala/fairness` par leur nom public, comme le ferait n'importe quel autre espace de travail, et lisent les tableaux de `docs/SPEC.md` eux-mêmes (un message ajouté à SPEC §5 y apparaît sans retouche du test). Je n'ai repris aucun test des auteurs. J'avais lu le début du test de secret de Yao avant d'écrire le mien : la liste des champs relus, les mots surveillés, les noms et valeurs plantés et le classement des messages sont les miens.

État après J1-CS1 (exécuté le 2026-11-28 sur la branche `j1/seydou-cs1`, où sont intégrés J1-A3, J1-CY1, J1-CY2, J1-CM1 et J1-CK1) :

| Fichier | Objet | Tests réussis | Écarts attendus (`it.fails`) | À faire (`it.todo`) |
| --- | --- | --- | --- | --- |
| `spec-coverage.test.ts` | SPEC §5, §6, §3, §7, §8 contre les contrats exportés ; routes, alertes | 56 | 1 (EC-36) | 7 |
| `secrecy.test.ts` | Secret du point d'arrêt sur les schémas, clients et internes ; routes et clés Redis ajoutées | 38 | 2 (EC-38, EC-48) | 3 |
| `secrecy-monitor.test.ts` | Oracle d'exécution `secrecy-monitor.ts` (sept règles) sur des séquences écrites à la main | 18 | — | — |
| `idempotency.test.ts` | Clés d'idempotence, usurpation, lien `txId` ↔ mise, époque et position des événements | 24 | 1 (EC-49) | 1 |
| `draw-parameters.test.ts` | D-039 ; verdict de vérification (D-052) | 20 | — | 3 |
| `wallet-contract.test.ts` | Signature recalculée, réponses (D-049), écho du `txId`, cas d'argent | 23 | 1 (EC-50) | 8 |
| `event-order.test.ts` | **Réécrit** : contrôle indépendant de D-058 et D-059 (§5.7) | 26 | 1 (EC-43) | 2 |
| `closing-decisions.test.ts` | **Nouveau** : D-054, D-055, D-056 vus de l'extérieur | 19 | 5 (EC-45, EC-46 ×2, EC-47 ×2) | 4 |
| `documents.test.ts` | `PROTOCOL.md`, `WALLET-API.md`, `FAIRNESS.md` contre le code et les décisions | 21 | 1 (EC-41) | — |
| **Total** | | **245** | **12** | **28** |

Contrôle des écarts attendus : j'ai exécuté une fois les 12 tests `it.fails` comme des tests ordinaires ; chacun échoue sur l'assertion voulue, pour la raison décrite aux §4.7 et §4.8 (aucun n'échoue par une erreur du test). Les 17 `it.fails` de J1-S2 se répartissent ainsi : 13 sont devenus des tests ordinaires après contrôle de la correction (EC-19 ×4, EC-21, EC-22, EC-25 ×2, EC-28, EC-29, EC-31, EC-37, EC-41) ; 2 restent (EC-36, EC-38) ; 2 décrivaient un défaut auquel une décision répond sans changer le contrat (EC-23, EC-26) et sont remplacés par un test du fait et un `it.todo`. Aucun test n'a été adapté pour passer : les listes figées n'ont été étendues qu'après l'examen du §5.6.

Les §5.1 à §5.5 sont ceux de J1-S2, corrigés là où un nombre ou un constat a changé.

### 5.1 Chaque message de SPEC §5 et chaque appel de SPEC §6 a un schéma exporté — prouvé

- Les **12 messages** du tableau de SPEC §5 sont dans le catalogue de leur sens (`CLIENT_MESSAGE_CATALOG`, `SERVER_MESSAGE_CATALOG`), marqués `inSpec`, avec chacun des champs que SPEC §5 nomme ; aucun message ne se dit « de la spécification » sans y être. Le battement « heure serveur » de SPEC §5 a son message (`sync.heartbeat`).
- Les catalogues listent **exactement** les messages que les unions `clientMessageSchema` et `serverMessageSchema` acceptent (3 et 17, inchangé en version 3), et le catalogue interne exactement les 15 messages durables : aucun message n'existe hors catalogue, donc hors des contrôles ci-dessous.
- Les **5 appels** de SPEC §6 ont méthode, chemin, schéma de requête, schéma de réponse, délai et exemples ; le contrat n'en définit aucun autre ; `WalletClient` a une méthode par appel (contrôle à la compilation).
- Pour chaque règle de SPEC §8, les éléments de contrat nécessaires existent (matrice §1.1). Deux réserves : EC-36 (A-1 entre passerelles), EC-40 (L-4 : arbitre décidé par D-061, non prouvé).

### 5.2 Secret du point d'arrêt

**Prouvé sur les schémas** (trois angles indépendants, `secrecy.test.ts`) :

1. *Structure.* Les 13 messages serveur → client qui peuvent partir pendant `BETTING` ou `RUNNING`, plus `state.sync` dans ses formes « pas de manche », `BETTING` et `RUNNING`, portent exactement **106 champs** (86 en J1-S2 ; les 20 ajoutés sont `publicConfig` et `previousRoundBets`, examinés au §5.6), à toute profondeur, que j'ai relus un par un (liste figée dans le test : un champ ajouté fait échouer le test tant qu'il n'a pas été relu). Aucun objet lâche, aucun champ facultatif, aucune valeur opaque.
2. *Noms.* Aucun nom de champ ne désigne l'issue ou ce dont on la déduirait (29 mots surveillés : arrêt, graine, tirage, durée, fin, reste, suivant, indice…) ; seul `seedHash`, public, ressort. Le filtre est lui-même testé sur des déguisements (`bustAt`, `nextSeedHash`, `endsAt`, `durationMs`…).
3. *Boîte noire.* Un champ interdit planté sous **29 noms** et **5 formes de valeur**, dans **chaque objet à chaque profondeur** de chaque exemple valide, est refusé : 2 030 messages forgés pour les 13 messages, 1 885 pour `state.sync` en cours de manche (racine, `round`, `publicConfig`, chaque élément de `bets` et de `previousRoundBets`), et davantage encore à travers l'enveloppe de diffusion (l'enveloppe et l'audience sont visées aussi) ; 0 accepté. Une manche `BETTING` ou `RUNNING` ne peut pas emprunter les champs des formes `CRASHED` et `SETTLED`.

Même contrôle **à l'intérieur** : les 13 événements et commandes qui précèdent la fin d'une manche, les formes `BETTING` et `RUNNING` de `PublicRoundSnapshot` (ce que lit la passerelle), le curseur de chaîne, le curseur des événements, l'instantané de configuration et les requêtes et réponses de l'API interne qui ne doivent rien porter de l'issue. 0 champ pour l'issue, 0 forgé accepté. Deux routes portent des graines et des points d'arrêt **par conception** (`recentRounds`, `voidedRounds`) : §5.6.

**Recherche d'une fuite indirecte** — champ par champ :

| Champ ou comportement | Peut-on en déduire le point d'arrêt ? |
| --- | --- |
| `closesAt`, `startedAt`, `serverTime`, `emittedAtMs`, `openedAtMs` | Non : durée de `BETTING` fixe, identique pour toutes les manches. Aucun champ de durée prévue, d'heure de fin ni de temps restant n'existe (contrôlé : liste figée des champs numériques) |
| `seedHash` | Non : c'est la graine de la manche **précédente**, déjà publique |
| `houseEdgeBps`, `maxMultiplierCents` | Non : paramètres, pas le résultat. Mais choisis par qui connaît la graine : EC-33 |
| `multiplier` de `bet.cashed` / `feed.cashout`, `elapsedMs` et `multiplierCents` de `engine.cashout_decided` | Borne inférieure du point d'arrêt, **sans valeur si le message part quand la courbe y est déjà**. Fuite si un encaissement automatique est annoncé en avance (le moteur connaît le point d'arrêt et pourrait programmer ses décisions) : rien dans le contrat ne l'interdit ni ne le permet ; règle `CASHOUT_AHEAD_OF_CURVE` de l'oracle, à faire tourner en J2-S1 |
| `kind: MAX_MULTIPLIER` (D-019) | Annonce que la manche s'arrête au maximum, à l'instant où elle y est : pas d'avance exploitable (EC-41, point 3) |
| `CASHOUT_TOO_LATE`, `ROUND_NOT_RUNNING`, `state: CRASHED` du battement | Annoncent que la manche est finie, pas quand elle finira. Ordre d'émission à contrôler (règle `TOO_LATE_BEFORE_END`) |
| `ROUND_EXPOSURE_EXCEEDED`, `feed.bet` | Renseignent sur les mises des autres, pas sur le tirage |
| `chainIndex`, `chainWatermark`, curseur de chaîne | Rang de la graine. Sans valeur sans la chaîne, qui ne quitte pas le moteur |
| `forcedCashoutCents`, `registeredBetCount`, configuration | Non |
| **Empreinte de la manche suivante** | **Oui** : l'empreinte de la manche N+1 est la graine de la manche N. Aucun contrat n'annonce la manche suivante avant la fin de la courante ; le moteur ne doit ni la créer ni l'écrire avant (règle `SEED_SEEN_BEFORE_REVEAL`) |
| `roundId`, `betId`, `requestId`, `eventId` ; `player` | Les identifiants peuvent physiquement contenir 64 hexadécimaux ; `player` est le seul texte libre (32 caractères, R-8 ouverte) : EC-26 |

**Ce qu'un schéma ne peut pas prouver** (EC-25, EC-26) : que le serveur ne met jamais la graine courante dans un champ qui a la bonne forme, ne liste jamais la manche en cours dans l'historique, n'envoie jamais un `state.sync` de forme `CRASHED` pour une manche qui court. Pour cela j'ai écrit un oracle d'exécution, `tests/src/contracts/secrecy-monitor.ts` (exporté par `@shivala/tests`) : il prend les messages reçus par un client, avec leur heure, et rend les violations. Essayé sur 5 séquences honnêtes (aucune alerte, y compris un joueur qui arrive en cours de manche, un croisement légitime de quelques millisecondes et une reconnexion après la fin d'une manche) et 14 séquences fautives, **toutes valides pour les schémas**, toutes détectées. J1-CS1 lui ajoute deux règles : `OPEN_ROUND_MISSTATED` (l'historique nomme une autre manche ouverte que le `state.sync` qui le précède) et `ROUND_PARAMETERS_CHANGED` (empreinte, paramètres du tirage ou configuration publique d'une manche qui varient d'un message à l'autre) ; et un cas à `OUTCOME_BEFORE_END` (mise `LOST` ou `REFUNDED` d'une manche encore ouverte). Il n'a observé aucun serveur réel.

### 5.3 Identifiant d'idempotence obligatoire — prouvé, une exception

- `bet.place` et `bet.cashout` : `requestId` obligatoire (omis, `null`, vide, mal formé, trop long : refusé). **`bet.cancel` n'en a pas** : sa seule clé est `betId`, obligatoire. C'est une exception voulue, consignée avec sa règle de rejeu (D-062 ; EC-28 clos).
- Interne : `requestId` et `playerId` obligatoires pour placer ; `betId` et `playerId` pour annuler ; `requestId`, `betId`, `playerId` dans la commande d'encaissement ; `eventId` obligatoire dans les 13 événements liés à une manche (l'événement de configuration est idempotent par `configVersion`) ; `engineEpoch` et `seq` obligatoires, entiers à partir de 1, dans les dix événements du moteur et dans eux seuls (D-058, D-059).
- Portefeuille : `txId` obligatoire pour `debit`, `credit`, `rollback` ; un `txId` qui n'est pas celui dérivé de la mise est refusé **avant envoi** ; un `rollback` ne peut désigner que le débit de la même mise. Dérivation déterministe, injective, relisible.
- Table des transitions : après le débit, aucun chemin ne produit plus d'un mouvement (crédit **ou** annulation), et un crédit ne naît que d'une mise `ACTIVE`.
- Usurpation : aucun message client ne peut nommer un joueur, ni porter un multiplicateur, un gain ou une heure.

### 5.4 D-039 — mise en œuvre dans les contrats : prouvé ; « valeur publiée = valeur du tirage » : non garanti

- `round.betting`, `state.sync` (4 formes), `history.rounds`, `PublicRoundSnapshot` (4 formes), `engine.round_opened.config` : les deux champs sont **obligatoires et entiers** (0 à 9 999 points de base ; au moins 101 centièmes). Refusés : 0,03 ; 300,5 ; texte ; `null` ; omission ; 10 000 ; anciens noms (`houseEdge`, `maxMultiplier`).
- Mêmes noms et mêmes unités que `@shivala/fairness` : les valeurs de l'exemple passent telles quelles à `computeCrashPoint` et donnent le résultat de l'oracle.
- **Le contrat ne garantit pas que la valeur publiée est celle utilisée pour le tirage** : c'est une intention (D-039, `ARCHITECTURE.md` §5.6), invérifiable tant que le moteur n'existe pas, et qu'un contrat de messages ne peut de toute façon pas garantir. Démontré : une manche publiée à 3 % et tirée à 9 % passe tous les schémas. Ce que le contrat **rend possible** : tout joueur détecte cet écart après la révélation, en recalculant avec les valeurs publiées (démontré avec `verifyRound`). Suivi : EC-34 (preuve à l'exécution, J2-S1), EC-33 (préavis : décidé, contournable, EC-45 et EC-46). EC-20 est clos : sans point d'arrêt comparé le verdict est `CHAIN_ONLY`, jamais `VERIFIED`.

### 5.5 Contrat portefeuille

- Signature : recalculée ici à partir du seul texte de `WALLET-API.md` §7.2 (sept lignes, HMAC-SHA256), sans code du connecteur : identique à celle du connecteur pour un `POST` avec corps et un `GET` avec paramètre encodé. Une signature faite de mon côté est acceptée par `verifyWalletSignature` ; 12 altérations (montant, ordre des champs du JSON, chemin `/debit` → `/credit`, méthode, nonce, horodatage, clé…) sont refusées ; fenêtre de ± 30 s exacte à la milliseconde. L'exemple du §7.5 est juste (159 octets, empreinte recalculée). Clé de test tirée au hasard à chaque exécution.
- Réponses (draft.2, D-049) : les requêtes restent strictes ; les réponses **ignorent** un champ inconnu, qui est retiré de la valeur lue et dont seul le nom est rapporté (16 noms de 64 caractères au plus, jamais une valeur). Un champ manquant, un `outcome` approchant (`ok`, `SUCCESS`, `true`) ou un code de refus d'un autre appel ne sont jamais lus comme un succès. `UNKNOWN` n'est ni un succès ni un échec.
- Écho (EC-31) : `readWalletResponse` rend `UNKNOWN` avec alerte immédiate pour une réponse `OK` dont le `txId` ou l'`originalTxId` n'est pas celui de la requête ; rien d'autre ne devient un succès (statut `409` ou `500` avec un corps `OK`, corps `ERROR` sous un `200`, solde démesuré, prototype glissé dans le JSON).
- Écarts : EC-21 (partiel), EC-31 (partiel), EC-39 (partiel), EC-50 (nouveau). Clos : EC-23, EC-37.

### 5.6 Réexamen des ajouts de la clôture (J1-CS1)

Question posée à chaque ajout : **peut-il porter, ou laisser déduire, le point d'arrêt ou la graine d'une manche non terminée ?** Un ajout n'est entré dans une liste figée qu'après cette réponse.

| Ajout | Où | Examen | Verdict |
| --- | --- | --- | --- |
| `publicConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet`) | `round.betting`, `state.sync` (4 formes), `PublicRoundSnapshot` (4 formes) | Quatre valeurs de configuration, figées avant le tirage, aucune calculée depuis la graine. Objet strict : toute autre clé de configuration (`maxRoundExposure`, délais, limite de débit) est refusée, une clé manquante aussi. `growthRatePerMs` donne le multiplicateur à tout instant de la course, pas l'instant où elle s'arrête. C'est le seul nombre à virgule envoyé à un client : une valeur qui varierait d'un message à l'autre porterait 52 bits de n'importe quoi, ce qu'aucun schéma n'exclut | **Accepté**, avec une règle d'exécution (`ROUND_PARAMETERS_CHANGED`). Deux écarts qui ne touchent pas au secret : EC-45, EC-48 |
| `previousRoundBets` | `state.sync` | Mêmes huit champs qu'une mise de `bets`, aucun champ pour une graine ou un point d'arrêt (4 noms plantés refusés). `LOST` et `REFUNDED` disent que **leur** manche est finie : c'est l'objet. Le schéma ne lie pas une mise à une manche : une mise `LOST` de la manche en cours peut y être écrite. Ce n'est pas une avance sur l'arrêt (le service de mises n'apprend une perte que par l'arrêt) | **Accepté** ; EC-38 étendu ; cas ajouté à `OUTCOME_BEFORE_END` |
| `openRoundId` | `history.rounds` | Identifiant de la manche en cours, déjà public. Ne porte rien ; sert de garde | **Accepté** ; ferme EC-25 pour le schéma |
| `engineEpoch`, `seq` | Les dix événements `engine.*` | Deux compteurs entiers, fixés à l'écriture de l'événement, jamais avant. `seq` compte ce qui est déjà écrit ; aucun des deux ne dépend de la graine. Internes : aucun message client ne les porte (vérifié : ni nom ni champ) | **Accepté** |
| `EngineEventCursor`, clés Redis `engineEpoch` et `engineEventCursor` | Redis | Deux compteurs. Les cinq clés, trois flux et le canal de diffusion du contrat sont relus : seule `roundSnapshot` a des champs pour une graine et un point d'arrêt, dans ses formes `CRASHED` et `SETTLED` | **Accepté** sur le contrat. **Non vérifié** : ce qu'un moteur réel écrit dans Redis hors contrat (`it.todo`, J2-S1, J3-S2) |
| Route `recentRounds` (J1-A2) | API interne | Porte graine et point d'arrêt de manches terminées. Sept champs, stricts. La réponse **ne nomme pas** la manche en cours : qu'elle n'y figure jamais tient à ce que le service de mises ne connaît aucun point d'arrêt avant `engine.round_crashed` ou `engine.round_voided` | **Accepté sous condition d'exécution** (J3-S2) |
| Route `voidedRounds` | API interne | **Porte graine et point d'arrêt** de manches invalidées. (1) *Manche en cours* : une entrée exige l'instant, l'état (`BETTING` ou `RUNNING`) et le motif de l'invalidation, non nuls ; une manche n'y entre qu'à l'application de `engine.round_voided`, donc terminée chez le moteur. Même condition d'exécution que `recentRounds`, même absence de garde dans le schéma. (2) *Manche à venir* : aucun champ pour une autre manche (7 noms plantés refusés). La graine révélée d'une manche donne, par SHA-256, les graines des manches **précédentes**, déjà publiques ; l'empreinte annoncée pour la manche suivante **est** cette graine : rien de neuf ; la graine suivante reste une préimage (contrôlé sur une chaîne jetable). (3) `chainIndex` : un rang | **Accepté sous condition d'exécution** (J3-S2). Cohérence du journal : EC-47 |
| Route `drawParameterSchedule` | API interne | Valeurs et instants ; aucun champ pour une graine | **Accepté** pour le secret. EC-46 pour ce qu'il ne permet pas de vérifier |
| Réponses du portefeuille non strictes (D-049) | `@shivala/wallet-connector` | Un champ inconnu est retiré de la valeur typée et rien ne le lit ; seul son nom est rapporté, borné. Tout champ lu reste validé | **Accepté** ; limite assumée par D-049 (un `OK` dont le sens changerait par un champ nouveau) |
| `playerId` dans `rollback` (D-048) | `@shivala/wallet-connector` | Ajout à SPEC §6. Fixé par le service de mises, jamais par un client | **Accepté** |
| `bet.cancel` sans `requestId` (version 3) | Protocole | Retour à l'état de J1-S2, cette fois décidé et documenté | **Accepté** (EC-28 clos) |

Listes figées mises à jour après cet examen : champs antérieurs à l'arrêt (106), champs numériques des messages client (15) et des événements du moteur (12), formes `BETTING` et `RUNNING` de l'instantané (25 champs), routes de l'API interne (6, dont 2 marquées « portent une issue »), clés Redis (5), champs de `rollback` (3).

### 5.7 Contrôle indépendant de la règle d'ordre D-058 (remplace le modèle de EC-22)

`event-order.test.ts` est réécrit. Pris au contrat : `classifyEngineEvent`, `ENGINE_EVENT_BET_EFFECTS`, la table des transitions. Écrits de mon côté : ma lecture du tableau de classement d'`ARCHITECTURE.md` §8.9, ma table des effets, un modèle de moteur qui écrit une histoire, un modèle de service de mises qui la reçoit dans un ordre quelconque, et la vérité de chaque mise (ce que le moteur a décidé).

| Contrôle | Résultat |
| --- | --- |
| Classement : la fonction contre ma lecture du document, sur une grille de 35 curseurs × 45 événements | 1 575 cas, 0 différence |
| Table des effets : 56 cases contre ma table écrite avant comparaison | 56 identiques ; aucune case ne sort une mise d'un statut définitif ; une décision d'encaissement n'est jamais « sans effet » ; le départ ne touche qu'une mise jamais soumise |
| Les deux scénarios de EC-22 (arrêt avant la décision d'encaissement ; départ avant l'inscription) | Mise `CASHED`, un crédit, dans les deux cas |
| **Recherche exhaustive** : une manche à quatre sortes de mises (gagnante, perdante, lue trop tard et refusée après l'arrêt, jamais soumise), 8 événements | **40 320 ordres d'arrivée**, tous donnent le résultat du moteur, 0 anomalie |
| Relivraisons : chaque événement livré trois fois, 200 ordres | Chaque événement appliqué exactement une fois |
| Événement manquant | Rien n'est appliqué au-delà : l'arrêt ne passe aucune mise à `LOST` |
| Histoires générées : 400 histoires de 2 à 4 manches (inscriptions, annulations confirmées et refusées, refus tardifs, encaissements, arrêts, invalidations en `BETTING` et en `RUNNING`, changements d'époque), chacune livrée dans l'ordre et dans 5 ordres brouillés avec doublons | 2 400 livraisons : même résultat que l'ordre du moteur ; chaque mise finit dans le statut et avec le mouvement que le moteur a décidés ; **aucun gain perdu, aucune mise jouée remboursée, jamais deux mouvements** ; 0 anomalie |

**Conclusion.** Je n'ai trouvé aucun ordre d'arrivée, avec ou sans doublons, qui perde un gain ou rembourse une mise que le moteur fait jouer. La règle tient parce qu'elle ne regarde plus le statut des mises pour décider de l'ordre.

**Ce que la règle ne couvre pas, et que le modèle montre** :

1. *L'époque à la lecture est un second rempart seulement.* Un événement d'un moteur destitué à une position **ultérieure** est écarté quel que soit l'ordre. Mais si deux moteurs écrivent la **même** position, c'est le premier arrivé qui est appliqué : la décision d'encaissement du moteur destitué est créditée si elle arrive avant l'invalidation. Le lecteur ne peut pas faire mieux ; tout repose sur l'écriture conditionnelle du moteur (D-059, E-3), qui n'est pas écrite (EC-32).
2. *EC-43* : relivraison et événement étranger à une position appliquée reçoivent la même réponse de la fonction de référence.
3. *EC-44* : l'arrêt du service entre les deux écritures d'une soumission.
4. Le modèle place les actions propres du service de mises (enregistrer, soumettre) là où O-7 les autorise ; il ne prouve pas que le code les y placera.

## 6. Relecture critique des documents

### 6.1 Contradictions entre documents

| Entre | Contradiction | Écart |
| --- | --- | --- |
| `PROTOCOL.md` §2.4 et §1, §6.8 | Liste des messages antérieurs à `round.crashed` sans `history.rounds` ni `round.voided`, qui partent pourtant avant | EC-25 |
| `PROTOCOL.md` §2.3 et `error-codes.ts` | `REQUEST_ID_CONFLICT` annoncé pour `bet.cashout`, absent de ses codes de refus | EC-29 |
| SPEC §1 et SPEC §5 | Identifiant unique pour toute opération d'argent ; `bet.cancel` n'en a pas | EC-28 |
| `PROTOCOL.md` §5.10 et `WALLET-API.md` §8.2 | « Rien ne reste débité » ; l'annulation peut être en cours, et son effet n'est pas défini (P-3) | EC-21 |
| `ARCHITECTURE.md` §8.2 et SPEC §9 (« aucun gain perdu ») | La règle de tolérance au désordre perd un gain | EC-22 |
| `PROTOCOL.md` §5.11 et SPEC §6 | Solde incluant un gain non crédité ; « le jeu ne détient aucun solde » | EC-42 |
| `FAIRNESS.md` et D-039, D-040, D-020, D-022 | Quatre passages en retard | EC-19 |
| D-040 et ce rapport §2.4 ; PLAN J1-Y1 et `PROTOCOL.md` §6 ; SPEC §3 et D-019 ; `bets-api.ts` et `WALLET-API.md` §3.2 ; SPEC §7 et D-037, D-039 | Cinq désaccords de rédaction | EC-41 |

**État après J1-CS1.** Les sept premières lignes du tableau sont résolues dans les documents (contrôlé : §4.7 ; `documents.test.ts`, `idempotency.test.ts`), sauf la part de EC-21 qui dépend du portefeuille. De la dernière ligne restent SPEC §7 (Q-18) et un désaccord nouveau : `CHANGELOG.md` et le README de `@shivala/protocol` décrivent encore le protocole version 1 et le contrat `draft.1` (EC-41, point 6). Nouvelle contradiction relevée : D-050 (« `ERROR` sur un débit : rien n'a été fait, pas d'annulation ») contre le sens de `REPLAYED_REQUEST` dans `WALLET-API.md` §6.2 (EC-50).

Aucune contradiction trouvée entre `WALLET-API.md` et SPEC §6 au-delà des précisions que Mariam a elle-même listées (refus en `200`, `balance` dans les réponses, `rollback` avec son propre `txId`, codes propres) : elles complètent la spécification, elles ne la contredisent pas. Aucune entre `PROTOCOL.md` et les schémas : les exemples JSON, le tableau d'ensemble, les trois listes de codes et le numéro de version sont conformes au code (`documents.test.ts`).

### 6.2 Règles de SPEC §8 qu'aucun contrat ne permet d'appliquer

Toutes les règles sont **exprimables** (§1.1). Deux ne sont applicables qu'en partie : « un compte, une session » dès qu'il y a plus d'une passerelle (EC-36) ; le plafond par manche, faute d'arbitre unique (EC-40). Hors SPEC §8 mais du même ordre : les « limites » du joueur de SPEC §6 sont un objet que personne ne lit (R-9, P-1) ; le rapprochement quotidien n'a pas de source (P-9) ; les mesures de SPEC §9 (exposition, RTP glissant) n'ont pas de contrat (J3).

### 6.3 Cas d'argent : le chemin est-il défini ?

| Cas | Chemin | Verdict |
| --- | --- | --- |
| Portefeuille muet pendant un débit, mises encore ouvertes | Rejeu du même `txId` (`WALLET-API.md` §8.2) | Défini |
| Débit sans issue à la fermeture des mises | Mise refusée, `rollback` rejoué (D-035, transition `DEBIT_UNRESOLVED_AT_CLOSE`) | Défini côté jeu (W-1 à W-6) ; **demandé au portefeuille, sans réponse : EC-21** |
| Portefeuille muet pendant un crédit | Manche `SETTLED` dès l'enregistrement (D-025), crédit rejoué jusqu'au succès, alerte | Défini ; sans issue si le crédit est refusé ou sa réponse illisible : EC-39 |
| Portefeuille muet pendant une annulation | Rejeu jusqu'à réponse | Défini ; refus `DEBIT_NOT_FOUND` : P-3 (EC-21) |
| Double clic sur miser, même `requestId` | Même réponse, un seul débit | Défini |
| Double clic sur miser, deux `requestId`, même emplacement | `SLOT_TAKEN` (unicité en base) | Défini, y compris après un refus ou une annulation : l'emplacement est libre (D-054) |
| Double clic sur encaisser | Même `requestId` : même décision (D-036). Autre `requestId` : `BET_NOT_ACTIVE`, la première décision reste | Défini |
| Double clic sur annuler | Pas de `requestId` | Défini (D-062) : `bet.cancelled` de nouveau après une annulation réussie ; un refus n'est pas mémorisé |
| Reconnexion pendant un encaissement, demande déjà dans le flux | La commande est traitée même si le joueur est parti (E-4) ; `bet.cashed` va à la session courante ; `state.sync` montre la mise `CASHED` tant que la manche n'est pas close | Défini pendant la manche ; **après la fin de la manche, ou si `bet.cashed` est perdu : EC-27** |
| Reconnexion pendant un encaissement, demande non partie | Le client rejoue avec le même `requestId` | Défini |
| Annulation en toute fin de fenêtre | Le moteur confirme ou refuse ; le débit n'est annulé qu'après confirmation (D-035 point 3) : jamais « annulée et jouée » | Défini (ordre garanti par D-058) |
| Annulation demandée, moteur tombé | Manche invalidée : `ACTIVE → REFUNDED` | Défini |
| Encaissement décidé, moteur tombé avant l'arrêt | La décision est dans le flux durable avant l'invalidation : acquise | Défini (D-058) ; sous réserve de l'écriture conditionnelle du moteur (EC-32) |
| Joueur bloqué entre débit et crédit | Crédit toujours accepté (`WALLET-API.md` §3.4) | Défini ; à confirmer par le portefeuille (P-10, P-14) |
| **Service de mises arrêté entre « mise soumise » en base et `bets.bet_placed` dans le flux** (J1-CS1) | Non écrit | **Non défini : EC-44** |
| **Débit rejeté `REPLAYED_REQUEST` alors qu'une première copie est arrivée** (J1-CS1) | D-050 : « rien n'a été fait, pas d'annulation » | **Faux pour ce code : EC-50** |

### 6.4 Surfaces d'abus

| Abus | Ce qui le ferme dans les contrats | Ce qui reste ouvert |
| --- | --- | --- |
| Rejeu d'un message client | `requestId` ; un encaissement par mise | EC-28, EC-29 |
| Rejeu d'un appel au portefeuille | Horodatage et nonce signés ; `txId` en dernier rempart | EC-37 |
| Rejeu ou forge d'un événement interne | `eventId` dérivé du fait | Aucune authentification des flux : EC-30 ; ancien moteur : EC-32 |
| Usurpation d'un joueur par un client | Aucun message client ne nomme un joueur ; le moteur refuse une mise qui n'est pas au demandeur | Transmission et durée du jeton : Q-13 ; éviction en boucle : EC-36 |
| Usurpation par le réseau interne | — | `playerId` dans le corps d'une API interne sans authentification : EC-30 |
| Débit sans mise | Annulation systématique d'une mise non inscrite | **EC-21** |
| Mise sans débit | `bet.accepted` seulement après débit `OK` et inscription par le moteur | EC-31 |
| Crédit sans débit | Crédit seulement depuis `ACTIVE` ; refus `DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK` côté portefeuille (à confirmer, P-12) | EC-30 |
| Gain gonflé | Gain plafonné à `maxPayoutPerBet` (D-032) | Multiplicateur non recoupé : EC-30 |
| Tricherie de l'opérateur | Chaîne de graines, paramètres publiés (D-039) | EC-33, EC-12, EC-20 |

## 7. Non fait, non vérifié

- **Aucun service n'existe** : tout ce qui précède porte sur des schémas, des tables, des fonctions pures, des modèles et des documents. Aucune règle de SPEC §8 ni aucune décision D-054 à D-062 n'est prouvée en exécution ; « contrat » et « règle vérifiée » ne veulent pas dire « appliqué ».
- D-058 est vérifiée **sur mon modèle**, qui suppose un moteur et un service de mises respectant leurs contrats (une réponse par mise, soumission avant le départ, `seq` contigu). Ni l'écriture atomique du moteur (D-059, E-3), ni le verrou commun aux répliques (O-2, O-7), ni le déclencheur du préavis (D-055), ni l'index partiel (D-054), ni le compteur d'exposition (D-061) ne sont écrits : rien n'a tourné sur Redis ni sur PostgreSQL.
- D-060 (recoupement d'une décision d'encaissement) et D-061 n'ont aucun élément de contrat : je n'ai rien pu en contrôler.
- `readWalletResponse` n'a lu que des réponses fabriquées par moi ; le client HTTP qui doit l'appeler n'existe pas. Le contrat n'a été confronté ni au portefeuille Bet360 ni à une signature calculée par eux. **Je ne sais pas quelle version de `WALLET-API.md` l'équipe portefeuille a en main.**
- L'oracle `secrecy-monitor.ts` n'a jamais observé un serveur réel. Les journaux, les clés Redis hors contrat, les mesures et le client ne sont pas contrôlés (J2-S1, J3-S2, J4-S1).
- L'outil `verify-round` a été essayé **à la main** (huit commandes, 2026-11-28 : codes 0, 1, 2 et 3 conformes à `FAIRNESS.md` §5.1 ; défaut EC-51). Sa fonction d'entrée n'est pas exportée : aucun de ces essais n'est dans `npm test`. Le programme de `FAIRNESS.md` §5.2 n'a pas été réexécuté dans cette session.
- Les messages client du calendrier des paramètres et du journal des manches invalidées n'existent pas (J2-Y1) : seules leurs sources internes ont été examinées.
- Les trois ambiguïtés que Yao signale à Awa (forme des réponses de `bet.cancel`, sens de « dernière manche terminée », contrôles ajoutés à `state.sync`) ne sont pas tranchées ; mes tests fixent l'état actuel du code, pas un arbitrage.
- 28 tests sont posés en `it.todo`, chacun avec la tâche qui doit le fermer (J2-S1 pour la plupart).
- Reste de J1-S1 / J1-S3, inchangé : simulation de **10 millions** de manches non lancée (2 × 1 000 000 faits) ; le programme de `FAIRNESS.md` §5.2 n'a tourné que sous Node, pas dans un navigateur ; les chiffres de `FAIRNESS.md` §4, §7 et §8 n'ont pas été remesurés ; `nodeHashProvider` n'a pas été comparé à l'oracle ; marges qui ne sont pas un nombre entier de points de base : non comparables.

## 8. Avis du testeur sur la clôture du jalon 1

Question posée : **peut-on fusionner le jalon 1 dans `main` et démarrer le jalon 2 ?**

**Réponse : oui, sous réserves.** Aucune réserve n'empêche la fusion ; trois doivent être levées avant le démarrage des tâches de J2 qu'elles nomment.

### 8.1 Ce qui est prouvé (exécuté le 2026-11-28 sur `j1/seydou-cs1`)

- **Le tirage.** Deux implémentations indépendantes donnent le même point d'arrêt sur plus de 5,5 millions de comparaisons, dont toutes les frontières de centième (§2.4) ; aucun vecteur n'a changé pendant la clôture (`comparison.test.ts` : 21 tests, 0 écart). Le verdict de vérification ne dit « vérifiée » que si le chaînage **et** le point d'arrêt comparé sont bons.
- **Les contrats sont complets** pour SPEC §5 et §6, et cohérents avec leurs documents : `PROTOCOL.md` (version 3), `WALLET-API.md` (`draft.2`) et `FAIRNESS.md` disent ce que le code exporte.
- **Le secret du point d'arrêt, sur les schémas** : aucun message, événement, instantané, route ou clé qui peut exister avant la fin d'une manche n'a de champ pour sa graine ou son point d'arrêt, ajouts de la clôture compris (§5.6) ; 2 030 + 1 885 messages forgés, 0 accepté.
- **La règle d'ordre des événements du moteur** (D-058), qui remplace celle qui perdait un gain : aucun ordre d'arrivée ne perd un gain ni ne rembourse une mise jouée (§5.7).
- **Les deux écarts qui bloquaient J2 sont levés** : EC-22 (règle vérifiée) et EC-24 (décidé, dans les contrats). EC-21 ne bloque plus J2 : le comportement de notre côté et celui du portefeuille simulé sont fixés.
- **La suite est verte** : 1 585 tests réussis, 12 écarts attendus, 28 à faire ; vérification de types, lint et compilation réussis.

### 8.2 Ce qui ne l'est pas

- Rien de ce qui précède n'a tourné dans un service. Le jalon 1 livre des contrats et une bibliothèque ; toute règle d'argent reste à prouver en J2-S1 (§7).
- La garantie contre deux moteurs actifs repose sur une écriture conditionnelle qui n'est pas écrite (EC-32).
- Le portefeuille réel n'a répondu à rien. Tant que P-3 est sans réponse, un joueur peut être débité sans mise lors d'une lenteur du portefeuille (EC-21).
- Le préavis de 24 heures existe dans les contrats, mais il se contourne par d'autres clés et ne se vérifie pas de l'extérieur (EC-45, EC-46).

### 8.3 Réserves

**À lever avant la tâche citée (ne bloquent pas la fusion)**

| N° | Réserve | Avant | Qui |
| --- | --- | --- | --- |
| 1 | **EC-44** : fixer l'ordre des deux écritures d'une soumission de mise et la reprise après un arrêt ; sinon une mise jouée peut être remboursée | J2-M3, J2-M4 | Awa, Mariam |
| 2 | **EC-43** : `classifyEngineEvent` doit distinguer une relivraison d'un événement étranger, ou le service doit le faire avec l'`eventId` gardé ; dire combien de positions il garde | J2-M4 | Awa, Mariam |
| 3 | **EC-50 (b)** : un débit rejeté (`ERROR`, notamment `REPLAYED_REQUEST`) se traite comme une issue inconnue pour l'annulation ; corriger la ligne de D-050 | J2-M3 | Awa, Mariam |
| 4 | **EC-41 (6)** : `CHANGELOG.md` et le README de `@shivala/protocol` à mettre à jour (version 3, `draft.2`) | Publication de `0.1.0` (fin de J1-A2) | Awa |
| 5 | Les trois ambiguïtés signalées par Yao (réponses de `bet.cancel`, « dernière manche terminée », contrôles de `state.sync`) | J2-Y1, J2-M3 | Awa |

**Bloquants pour la mise en ligne, pas pour J2**

| N° | Point | Qui |
| --- | --- | --- |
| 6 | **EC-21** : réponse écrite de l'équipe portefeuille à P-3 ; confirmer que la `draft.2` leur a été transmise | Décideur produit |
| 7 | **EC-45, EC-46** : préavis contournable et invérifiable ; Q-19 | Décideur produit, Awa |
| 8 | **EC-30, EC-32, EC-31 / EC-50** : recoupement des décisions du moteur, écriture conditionnelle, authentification interne, réponses du portefeuille non signées | Mariam, Koffi, Yao, Awa |
| 9 | **EC-12** (sel public, R-10), **EC-39** (qui verse un crédit refusé, Q-20), **EC-27** (joueur resté connecté) | Décideur produit, Yao |

Mineurs, sans échéance imposée : EC-36, EC-38, EC-47, EC-48, EC-49, EC-51, EC-41 (5) et (7).

### 8.4 Ce que je demande pour J2

- Que J2-M3 et J2-M4 ne démarrent pas avant une réponse écrite aux réserves 1 à 3.
- Que chaque tâche de J2 qui ferme un `it.todo` de `tests/src/contracts/` le dise dans son entrée de journal, pour que je le remplace par un test du service.
- Que le portefeuille simulé (J2-M2) sache, en plus de retenir un débit, **croiser deux réponses** et **rejouer une requête déjà reçue** : ce sont les deux cas de EC-50 que je ne peux pas essayer sans lui.

## 9. Jalon 2 — vérification par l'exécution (J2-S1, 2026-11-30)

Code vérifié : branche `j2/seydou-s1`, services intégrés jusqu'au commit `31599ae` (J2-K1 à J2-K3, J2-M1 à J2-M4, protocole version 6). **J2-M5 n'existe pas** : pas de service de configuration, pas de rôles PostgreSQL ; le banc publie lui-même la configuration dans Redis, comme le premier essai de Mariam.

Tout ce qui suit a été **exécuté par moi**, avec mes propres tests (`tests/src/integration/`, neuf fichiers), sans réutiliser ni importer ceux des développeurs ni leurs bancs. Le vrai moteur (`createEngineRuntime`), le vrai service de mises (`BetsService`, son lecteur Redis, son écrivain, sa diffusion, son API HTTP), PostgreSQL 16.15, Redis 7.0.15, le vrai client HTTP signé et le portefeuille simulé. Deux rôles absents sont tenus par le banc : la passerelle (il écrit `gateway.cashout_requested`) et J2-M5.

### 9.1 Ma comptabilité, et ce à quoi elle est comparée

`tests/src/integration/play.ts` tient un modèle de chaque mise qui **ne lit rien des services pour décider d'un gain** : le point d'arrêt vient de la graine révélée passée dans mon oracle du jalon 1 (arithmétique entière) ; le multiplicateur d'un encaissement manuel vient de l'instant où **le test** a avancé l'horloge et envoyé la demande, par `m(t) = e^(kt)` ; cibles, encaissement d'office, multiplicateur maximal, arrondis (D-021) et plafonds (D-019, D-032) sont recalculés. `verify.ts` compare ensuite : chaque ligne `bets` (statut, multiplicateur, gain, seuil d'office), chaque décision du moteur, chaque mouvement réellement appliqué par le portefeuille (au plus un de chaque type par mise, jamais crédit et annulation ensemble, jamais crédit sans débit), le solde de chaque joueur **au franc près**, et `débits − crédits − annulations = mises jouées − gains`.

Épreuve du contrôle lui-même : un franc ajouté à mon calcul du gain à 1,50x fait échouer l'essai (une mise sur 395, nommée). Aucune mise n'a été écartée de la comparaison pour cause d'instant trop proche d'une frontière (compteur `ambiguous` : 0 partout).

### 9.2 Ce qui est prouvé, avec les volumes

| Lettre | Essai (fichier) | Volume exécuté | Résultat |
| --- | --- | --- | --- |
| **a, b** | Conservation de l'argent, horloge manuelle, 5 joueurs × 2 emplacements, cibles automatiques, encaissements manuels à instants aléatoires, annulations, rejeux, manches invalidées par le moteur (`ENGINE_ABORT`) en `BETTING` et en `RUNNING` (`money-conservation`) | **3 060 manches** (graines 1 et 2 : 1 500 chacune ; graine par défaut : 60). 24 439 demandes de mise, **20 508 mises acceptées**, 3 092 annulées, 198 manches invalidées, 7 878 demandes d'encaissement manuel dont 2 614 après l'arrêt, 6 245 rejeux. **163 482 711 F** misés et joués, 156 285 431 F de gains, 203 875 483 F de débits, 40 392 772 F remboursés | **0 écart.** Chaque solde égal à mes livres au franc près ; aucune décision au-dessus du point d'arrêt ; aucun encaissement manuel décidé à l'instant d'arrêt ou après ; aucune des 2 614 demandes tardives payée ; gain = `floor(mise × multiplicateur / 100)` ou le plafond exact (1 543 encaissements d'office au gain maximal, 49 au multiplicateur maximal) ; exposition d'une manche jamais au-dessus du plafond (1 929 mises refusées `ROUND_EXPOSURE_EXCEEDED`) ; aucune mise `PENDING` ou `ACTIVE` restante |
| **c** | Idempotence sous attaque, **trois services de mises** sur une base (`idempotency`) | Même placement × 12 en parallèle sur 3 instances ; 2 demandes rivales × 6 sur un emplacement ; même clé, autre montant ; annulation × 12 puis rejouée ; encaissement : même `requestId` × 12, 11 autres clés, demande d'un autre joueur ; tout rejoué après la fin de la manche ; **chaque événement du moteur relivré aux 3 instances dans le désordre, puis réécrit octet pour octet dans le flux** | 3 débits, 1 annulation, 2 crédits appliqués, pas un de plus ; soldes exacts. 60 mises simultanées au bord du plafond sur 3 instances : exactement 25 acceptées (plafond plein à 50 000 F), 25 débits ; une place libérée par annulation n'est reprise qu'une fois (EC-40). 300 lectures d'état en rafale : aucun appel au portefeuille (D-073) |
| **d** | Pannes du portefeuille pendant le jeu (`wallet-faults`) | **430 manches** avec **864 pannes** tirées au hasard sur débits, crédits et annulations (réponse perdue après effet ou sans effet, connexion coupée ou muette, 500/503/429, champ en trop, champ manquant, `txId` d'un autre, corps illisible, requête délivrée deux fois, lenteur) ; 2 471 mises acceptées ; 4 594 requêtes reçues par le portefeuille. Plus sept cas ciblés | Livres exacts au franc près, aucun mouvement en double, aucune mise acceptée sans son débit, aucun débit sans mise ni annulation, aucun gain perdu. Cas ciblés : débit muet à la fermeture (appliqué ou non) → refus `WALLET_UNAVAILABLE`, annulation rejouée, solde intact, mise jamais jouée ; requête délivrée deux fois (EC-50 b) → refus, annulation, solde intact ; deux réponses `OK` croisées (EC-31) → deux mises, deux débits ; crédit refusé pour de bon → jamais rejoué, mise `CASHED`, deux alertes, gain listé comme dû ; crédit perdu, illisible, en erreur, dupliqué → payé une fois ; portefeuille coupé toute une manche → la manche se clôt, gains versés une fois au retour. **Deux défauts d'argent montrés : EC-21 et EC-50 (a), §11** |
| **e** | Secret du point d'arrêt à l'exécution, temps réel (`secrecy`) | **185 manches** (160 + 25). 4 945 captures de **tout** ce qui existe : chaque clé Redis avec sa valeur et sa durée de vie, les trois flux, le canal de diffusion (2 549 messages), les réponses HTTP de `recentRounds`, `voidedRounds`, `playerState`, les 14 tables de la base, les journaux des deux services. 3,3 Go de texte fouillés ; 1 102 496 apparitions d'une graine de la chaîne, toutes examinées | **Aucune graine visible avant que la fin de sa manche soit dans les événements du moteur ; aucune graine d'une manche à venir, nulle part.** Aucun point d'arrêt en base ni dans l'état public d'une manche ouverte. `auditServerMessages` (mon oracle du jalon 1, étendu aux versions 4 à 6) : 0 violation sur la diffusion, pour tous et par joueur. Chaque manche se revérifie avec les paramètres de **son** `round.betting` (EC-34) ; aucun identifiant ne partage 16 caractères avec la graine ou ses empreintes (EC-26). Sensibilité prouvée dans le même essai : une graine future que le test plante lui-même dans une clé est signalée, et elle seule |
| **e** | Canal temporel | Mêmes 185 manches | Aucune clé du jeu n'a jamais de durée de vie ; `closesAtMs − openedAtMs` constant ; `startedAtMs − openedAtMs` constant à l'arrondi près ; corrélation entre le logarithme du point d'arrêt et le délai mesuré entre `round.betting` et `round.started` : −0,05 (160 manches) ; avec le nombre de battements reçus avant le départ : −0,11 ; aucun battement en retard sur 1 292 |
| **f** | Service de mises **réellement tué** (`SIGKILL` d'un processus) à chaque état (`service-crashes`) | 7 manches en temps réel, 6 meurtres : `BETTING` avec placements en vol (deux fois, dont une où le processus revient après la fermeture), `RUNNING` avec encaissements en vol (deux fois), `CRASHED` avant la clôture (deux fois) ; 42 demandes rejouées par leur `requestId` jusqu'à réponse définitive | Toutes les manches closes ; mises acceptées = mises inscrites par le moteur, exactement ; aucune mise jouée remboursée ; un débit, un crédit au plus par mise ; soldes exacts |
| **f** | Moteur **réellement tué** en `BETTING`, `RUNNING`, `CRASHED`, puis nouveau moteur à l'époque suivante | 6 scénarios | Tenu : numérotation sans trou ni doublon, indices de chaîne strictement croissants, encaissement confirmé avant la panne payé une fois, rien payé en trop. **Non tenu : SPEC §8 « Pannes » — EC-52, EC-53, §11** |
| **f** | Deux moteurs en même temps (EC-32) : le premier **figé** (`SIGSTOP`), un second prend l'époque 2, le premier est relâché | 1 scénario, processus réels | Aucune écriture du moteur destitué n'aboutit ; il s'arrête seul (`STALE_EPOCH`) ; une seule suite d'événements ; l'état public est celui du moteur en charge |
| **g** | Ordre des événements (D-058) sur le vrai service : le test est le seul porteur des événements, livrés **mélangés, en double, en avance, en parallèle à deux instances** (`event-order`) | **430 manches**, 5 404 événements, 40 977 livraisons (dont 32 479 doublons et 3 094 en avance sur le curseur) ; 2 452 mises | Livres exacts au franc près ; chaque position appliquée une fois, dans l'ordre ; aucun gain perdu, aucune mise jouée remboursée ; aucune alerte de conflit |

Total des essais d'argent à horloge manuelle : **3 920 manches, 25 431 mises acceptées, environ 204 millions de francs joués**, sans un franc d'écart.

### 9.3 Ce que ces essais ne prouvent pas

- **Rôle `shivala_bets` (D-075).** Il n'existe dans aucune migration : le service et mon observateur lisent la base comme propriétaire. « Ce que le service peut lire » est donc, ici, toute la base.
- **Préavis (D-055, D-063, D-071, D-072) au niveau de la base et du service** : non exécuté. J'ai lu que la migration `0007` étend le déclencheur aux cinq clés ; **aucune migration n'impose le plafond de quatre changements en attente par clé** dont dépend la réponse à EC-46 (a).
- **Décisions d'encaissement falsifiées injectées dans le flux (D-060, EC-30)**, événement étranger à une position appliquée (D-065, EC-43), adaptateur du moteur dont l'écriture échoue : non essayés par moi. Les développeurs disent les avoir essayés ; je ne l'ai pas vérifié.
- **EC-44** (arrêt entre les deux écritures d'une soumission) : vérifié seulement par deux meurtres réels à un instant quelconque des placements, pas à chacun des deux points.
- **File BullMQ** : mes essais utilisent le relanceur par défaut (en processus). Ordre de `playerState` (D-077) : non essayé.
- Canal temporel : contrôle statistique, résolution de quelques millisecondes ; un délai de traitement interne plus fin n'est pas mesuré. La passerelle n'existe pas : rien n'est dit de ce qu'un client reçoit réellement (J3-S2).
- HTTPS, PostgreSQL 17, Docker, charge, portefeuille réel : rien.

## 10. RTP à travers le moteur (J2-S2, 2026-11-30)

`npm run simulate:engine -w @shivala/simulation` (`tools/simulation/src/engine-rtp.ts`). La **vraie machine à états** du moteur (`RoundMachine` : tirage, arbitrage, encaissements automatiques et d'office, multiplicateur maximal ; commit `31599ae`) joue sur horloge simulée ; dix joueurs simulés tiennent chacun une stratégie fixe. Pour chaque manche, mon oracle et mes règles disent, à partir de la graine révélée, ce que chaque stratégie doit avoir gagné : c'est ma « simulation directe », comparée à la décision du moteur **mise par mise**.

Deux séries de **1 000 000 de manches** (10 000 000 de mises chacune, 17 millions d'événements du moteur, 82 et 85 s) : **0 désaccord** entre le moteur et la simulation directe, 0 point d'arrêt différent de l'oracle, 0 mise écartée. Manches à 1,00x : 39 575 (3,96 %, attendu 3,96 %).

| Stratégie | RTP mesuré, plafonds en service (1000x, 5 000 000 F) | Intervalle à 99 % | RTP prédit | Plafonds hors d'atteinte |
| --- | --- | --- | --- | --- |
| Cible 1,01x | 97,003 % | [96,952 ; 97,054] | 97 % | identique |
| Cible 1,50x | 96,971 % | [96,786 ; 97,155] | 97 % | identique |
| Cible 2,00x | 96,997 % | [96,739 ; 97,254] | 97 % | identique |
| Cible 10x | 96,759 % | [95,998 ; 97,521] | 97 % | identique |
| Cible 100x | 96,860 % | [94,337 ; 99,383] | 97 % | identique |
| N'encaisse jamais, mise 100 F | 97,100 % (971 manches au maximum, payées 1000x, D-019) | [89,08 ; 105,12] | 97 % | 1 gain sur 1 000 000 : non mesurable |
| Cible 100x, mise 100 000 F (gain maximal atteint à 50x) | 97,350 % (19 470 encaissements d'office, 5 000 000 F chacun) | [95,571 ; 99,130] | 97 % | 96,860 % (c'est la cible 100x) |
| N'encaisse jamais, mise 70 000 F (office à 71,43x) | 97,214 % | [95,083 ; 99,346] | 96,998 % | non mesurable |
| Manuel à l'instant où la courbe atteint 2,00x | **96,521 %** | [96,263 ; 96,778] | **96,517 %** | identique |
| Manuel à un instant aléatoire (courbe entre 1x et 20x) | **96,510 %** | [95,924 ; 97,096] | pas de forme simple | identique |

- **Toute stratégie à cible fixe a 97 % dans son intervalle à 99 %**, plafonds en service ou non.
- **Effet des plafonds.** Le multiplicateur maximal ne change rien aux cibles qu'il dépasse, et rend 97 % à qui n'encaisse jamais (D-019). Le gain maximal ne coûte rien quand `plafond / mise` tombe sur un centième (mise de 100 000 F) et au plus un centième de multiplicateur sinon (96,998 % pour 70 000 F).
- **Constat à connaître (ni défaut ni règle nouvelle).** Un encaissement **manuel** rend moins de 97 % : la demande reçue à l'instant où la courbe vaut 2,00x n'est acceptée que si la manche va strictement au-delà (SPEC §8), donc si le point d'arrêt est au moins 2,01x : `2,00 × 0,97 / 2,01 = 96,517 %`, mesuré 96,521 %. S'y ajoute l'arrondi à l'inférieur du multiplicateur (D-021). L'écart est de l'ordre d'un centième de multiplicateur ; il est maximal près de 1,00x. À dire dans `GAME-RULES.md` si le RTP annoncé aux joueurs est « 97 % » sans précision (Awa, décideur produit).
- **Non fait :** changements programmés des cinq clés en cours de série (pas de J2-M5) ; les 10 millions de manches de SPEC §9 (J5-S1).

## 11. État des écarts après J2-S1

« Vérifié » veut dire : par un essai que j'ai écrit et exécuté. Ce que seuls les rapports des développeurs affirment est marqué comme tel.

### 11.1 Écarts ouverts avant J2

| N° | État au 2026-11-30 | Preuve ou raison |
| --- | --- | --- |
| EC-21 | **OUVERT — bloque la mise en ligne.** Mode par défaut du simulateur : vérifié juste (débit tardif refusé `DEBIT_ROLLED_BACK`, solde intact, W-1, W-3, W-5 observées). Mode « débit tardif appliqué » : **le joueur perd 5 000 F pour une mise qui n'existe pas**, ligne de débit `UNRESOLVED`, annulation `SUCCEEDED`, aucune alerte après coup | `wallet-faults` : essai `EC-21 … lateDebit=APPLIED` (`it.fails`). Dépend de la réponse de l'équipe portefeuille à P-3 et du rapprochement (J3-M2) |
| EC-22 | **Clos**, vérifié | §9.2 (g) |
| EC-25 | Clos pour le schéma ; à l'exécution, rien à observer sans passerelle | J3-S2 |
| EC-26 | **Clos pour le moteur et le service de mises**, vérifié | §9.2 (e) |
| EC-27 | Non vérifiable sans passerelle | J3-S1 |
| EC-28 | **Clos**, vérifié (annulation rejouée : `ACCEPTED`, aucune seconde annulation) | §9.2 (a), (c) |
| EC-30 | **Non vérifié par moi.** Constat indirect : sur 25 431 mises, aucune décision au-dessus du point d'arrêt | §9.3 |
| EC-31 | **Clos**, vérifié (réponses `OK` croisées) | §9.2 (d) |
| EC-32 | **Clos pour l'écriture conditionnelle**, vérifié sur processus réels. La manche interrompue reste sans suite : EC-52 | §9.2 (f) |
| EC-33 | Partiel, inchangé : préavis sur cinq clés au contrat (EC-45 clos) ; EC-46 (a) ; Q-19 | — |
| EC-34 | **Clos pour le moteur**, vérifié (chaque manche revérifiée avec son propre `round.betting`, 3 920 + 185 manches). Non comparé : l'archive servie par `recentRounds` | §9.2 (a), (e) |
| EC-38 | **Clos** par le protocole version 4 | `secrecy.test.ts` |
| EC-39 | **Comportement vérifié** (pas de rejeu, alertes, état des gains dus). Qui paie et par quel canal : Q-20, Q-23, ouverts | §9.2 (d) |
| EC-40 | **Clos**, vérifié sur trois instances | §9.2 (c) |
| EC-43 | Ouvert au contrat (`it.fails` inchangé). Le service garde l'`eventId` (D-065) : dit par Mariam, non vérifié par moi | mineur |
| EC-44 | **Partiel** : deux meurtres réels pendant les placements, aucune mise jouée remboursée | §9.3 |
| EC-45 | **Clos** au contrat (D-063) ; déclencheur de la base lu, non exécuté | `closing-decisions.test.ts` |
| EC-46 | (b) **clos** (D-071). (a) **ouvert** : la réponse retenue (quatre changements en attente par clé) n'est imposée par aucune migration | J2-M5, Mariam |
| EC-47 | (a) **clos** (protocole 6). (b) ouvert, mineur : la route interne `voidedRounds` accepte encore une manche en double | Awa |
| EC-48 | **Clos** (protocole 4) | `secrecy.test.ts` |
| EC-49 | Ouvert, mineur, reporté à J2-A2 (D-071) | — |
| EC-50 | (a) **OUVERT — à corriger avant mise en ligne**, reproduit et chiffré : le joueur dont le débit est appliqué lit le refus de l'autre, `INSUFFICIENT_FUNDS`, **reste débité de 6 000 F**, aucune annulation n'est envoyée (D-076 l'assume jusqu'à la réponse du portefeuille). (b) **clos**, vérifié. (c) **clos**. (d) réponses non authentifiées : ouvert, avant mise en ligne | `wallet-faults` : essai `EC-50 (a) OPEN` (`it.fails`) |
| EC-12, EC-36, EC-41 (5)(6)(7), EC-51 | Inchangés, non réexaminés (EC-41 (6) : son `it.fails` échoue toujours comme attendu) | — |

### 11.2 Écarts ouverts par J2-S1

| N° | Gravité | Constat | Reproduction | Destinataire |
| --- | --- | --- | --- | --- |
| **EC-52** | **À corriger avant mise en ligne ; SPEC §8 « Pannes » et SPEC §9 « coupure du moteur à chaque état » ne sont pas tenus par le code du jalon 2.** Prévu en J3-K1 par le plan | Moteur tué en `BETTING` ou en `RUNNING`, nouveau moteur démarré à l'époque suivante : il ouvre une manche neuve et **ne dit rien de la manche interrompue**. Elle n'est jamais invalidée, sa graine jamais révélée (un indice de chaîne consommé sans preuve), elle reste `BETTING` ou `RUNNING` en base, ses mises restent `ACTIVE` : **30 000 F (tué en `BETTING`) et 25 000 F (tué en `RUNNING`) restent débités sans remboursement**, sans alerte. L'encaissement confirmé avant la panne, lui, est bien payé. Seule l'invalidation décidée par le moteur vivant (`ENGINE_ABORT`) rembourse, et elle est prouvée (198 manches, §9.2) | `service-crashes` : les deux essais `EC-52 OPEN` (`it.fails`) ; chiffres dans la ligne `[J2-S1 engine killed in …]` | Koffi (J3-K1) ; Mariam pour l'alerte d'une manche restée ouverte alors qu'une autre s'ouvre ; Awa : **dire dans la note de jalon que J2 ne couvre pas la panne du moteur** |
| **EC-53** | Mineur (aucun argent en jeu) | Moteur tué en `CRASHED`, avant la clôture : gains et pertes sont justes, mais la manche reste `CRASHED` pour toujours en base et n'a jamais d'`engine.round_settled` ; le service réécrit `bets.round_closed` sans fin | `service-crashes` : essai `EC-53 OPEN` | Koffi (J3-K1), Mariam |
| **EC-54** | Mineur (aucun argent en jeu), mais visible par les joueurs à chaque manche | Le moteur annonce la manche aux joueurs dans la même écriture que `engine.round_opened` ; le service de mises ne la connaît qu'après avoir lu cet événement. Une mise envoyée entre les deux est refusée `ROUND_NOT_FOUND` : **12 fois sur 12** pour un appelant local. Le refus n'est pas définitif (la même requête rejouée quelques millisecondes plus tard est acceptée) et rien n'est débité | `opening-race` | Awa (règle : attendre brièvement, ou rejouer côté passerelle), Mariam, Yao |
| **EC-55** | Mineur (essais), mais rend `npm run test:integration` instable | Deux essais du paquet moteur agissent sur **tout le serveur Redis**, pas sur leur base logique : `engine-redis.realtime.suite.ts` coupe (`CLIENT KILL`) « la » connexion bloquée nommée `shivala-engine`, et échoue s'il y en a deux ; `engine-redis.secrecy.suite.ts` écoute `MONITOR` et, à la fermeture, prend une ligne du trafic d'un autre fichier pour une réponse (`Command queue state error`). Tout autre fichier qui fait tourner un moteur en temps réel les fait échouer, ou se fait couper sa connexion. Contournement dans mes essais, qui ne corrige rien : mes moteurs portent un autre nom de connexion, et mon banc attend que le serveur soit calme (aucune connexion en `MONITOR`, aucun moteur du paquet moteur) avant de démarrer ; avec cela la commande entière a réussi deux fois de suite (29 fichiers, 294 essais, 6 échecs attendus), sans cela le fichier du moteur échouait sept fois sur huit. Par ailleurs, **sans mes fichiers**, la suite des développeurs a échoué sur 1 essai sur 275 dans deux exécutions sur deux sur cette machine (2 processeurs), un essai différent à chaque fois (`cashout.integration.test.ts`, puis `event-order.integration.test.ts`) : essais sensibles au temps | `npx vitest run --config vitest.integration.config.ts services db scripts`, plusieurs fois | Koffi, Mariam ; Awa pour la règle de `CONVENTIONS.md` §8 que Mariam demande déjà |

Constat sans numéro : un service de mises dont `recover()` est appelé avant que le groupe de lecture existe échoue (`NOGROUP`) ; le processus de J3-M1 doit créer le groupe d'abord (Mariam).

## 12. Avis du testeur sur la clôture du jalon 2

**Oui, sous réserves.**

**Ce qui me fait dire oui.** Le chemin de l'argent du jalon 2 tient : 3 920 manches, 25 431 mises, environ 204 millions de francs, avec pannes du portefeuille, rejeux, désordre des événements, trois instances et meurtres réels du service de mises, **sans un franc d'écart** avec une comptabilité tenue indépendamment. Le secret du point d'arrêt tient à l'exécution sur tout ce que les deux services laissent sortir. Le RTP mesuré à travers le moteur est celui de la formule, et le moteur décide comme ma simulation directe sur 20 millions de mises.

**Réserves, à lever avant la clôture ou à inscrire telles quelles dans la note de jalon.**

1. **EC-52 : le jalon 2 ne rembourse pas après une panne réelle du moteur.** C'est conforme au plan (J3-K1), mais la note de jalon ne doit pas laisser croire que SPEC §8 « Pannes » est tenu : seul l'abandon décidé par un moteur vivant l'est.
2. **J2-M5 n'est pas livré**, et avec lui rien de ce que j'avais à vérifier sur le préavis (D-055, D-063, D-071, D-072), les rôles de base (D-075) et EC-46 (a). Le jalon ne peut pas être dit clos sur ces points.
3. **`npm run test:integration` ne tient que par un contournement** de mon banc, et les essais des développeurs seuls échouent au hasard sur une petite machine (EC-55). Une suite d'argent qui échoue au hasard finit par ne plus être lue.
4. Ce que je n'ai pas vérifié moi-même et qui touche l'argent : EC-30 (décisions falsifiées), EC-43 (événement étranger), EC-44 aux deux points exacts, la file BullMQ.

**Bloquants pour la mise en ligne, pas pour J2** (inchangés, maintenant chiffrés) : **EC-21** (5 000 F perdus dans l'essai), **EC-50 (a)** (6 000 F), EC-50 (d), EC-52, EC-12, Q-20/Q-23.

**Ce que je demande pour J3.** Que J3-K1 rende verts les essais `EC-52` et `EC-53` de `service-crashes` tels qu'ils sont écrits. Que la passerelle rejoue ou retarde une mise refusée `ROUND_NOT_FOUND` dans l'instant qui suit `round.betting` (EC-54). Que les essais qui agissent sur tout le serveur Redis soient isolés (EC-55).

## 13. Ouverture du jalon 3 — listes figées, confirmations, attaques de la reprise après panne (J3-S0, 2026-12-02)

Passe courte, en tête de J3-S1, sur la branche `j3/seydou-s0`, après J3-CK1 et J3-K1 (Koffi) et J3-A0 (Awa). PostgreSQL 16.15 et Redis 7.0.15 locaux, machine à 2 processeurs, Node 22. « Vérifié » garde son sens du §11 : par un essai que j'ai écrit et exécuté. Je n'ai modifié que `tests/` et ce document.

### 13.1 Ajouts de contrat de J3-A0, jugés sur le fond

| Ajout | Peut-il porter un secret ? Est-il stable, couvert ? | Verdict | Essai |
| --- | --- | --- | --- |
| `REDIS_KEYS.engineActiveLock` (D-091) | **Écrit par le moteur, le seul processus qui tient la chaîne de graines, et le contrat ne donne aucun schéma à sa valeur** (« un identifiant opaque »). Ce qu'elle contient est donc une propriété du moteur, pas du contrat. À l'exécution : la clé est lue avec toutes les autres pendant les reprises (§13.3 d), aucune graine n'y est apparue | Accepté dans la liste, **avec cette réserve écrite** | `secrecy.test.ts` ; `takeover.exclusive…` |
| `REDIS_KEYS.sessionGeneration`, canal `sessions`, clés `shivala:session:owner:<joueur>` (D-092) | Écrits par les passerelles, qui ne détiennent jamais une graine avant qu'elle soit publique : elles ne peuvent pas divulguer ce qu'elles n'ont pas. Titulaire et signal ont un schéma strict (six champs, aucun champ libre, aucun nom d'issue ni de jeton ; champ interdit planté partout : refusé). **Limite :** `gatewayId` et `connectionId` acceptent 64 caractères hexadécimaux — un jeton ou une graine y tient ; « rien de dérivé du jeton n'est écrit dans Redis » est une règle pour la passerelle, à observer sur une vraie (J3-S2). La famille de clés par joueur n'est pas dans `REDIS_KEYS` : ma liste la nomme maintenant, et un second préfixe ou constructeur de clé exporté fait échouer l'essai | Accepté | `secrecy.test.ts` (deux essais) |
| Quatre codes d'alerte (D-090) | Stables (liste figée à dix-neuf, aucun n'est un code montré au joueur). **Couverts : deux sur quatre.** `WALLET_DEBIT_ANOMALY` et `GAME_CONFIG_NOT_PUBLISHED` sont levés par le service de mises ; **`ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` ne sont levés par aucun service** (recherche dans les sources de production des quatre services). `ROUND_LEFT_OPEN` est l'alerte de EC-52 : tant que personne ne la lève, une reprise qui n'a pas lieu est silencieuse | Accepté ; **alertes sur le papier seulement** pour deux codes (J3-M1, J3-K2) | `spec-coverage.test.ts` (liste, et essai des codes que personne ne lève) |
| Page de `voidedRounds` (D-090, EC-47 b) | Sans objet. Doublon, ordre non décroissant, plus d'entrées que le total : refusés ; essayé aussi : deux manches au même indice, une manche sous deux indices, page pleine avec un total trop court d'une unité, plus d'invalidées que d'enregistrées. Une page honnête passe. À l'exécution, le journal servi par le vrai service après quatre reprises est accepté par le schéma et liste exactement mes quatre manches | **EC-47 (b) : fermé, confirmé** | `closing-decisions.test.ts` ; `takeover.exclusive…` (a) |
| Contrat de session (D-092, EC-36) | La règle `sessionIsReplacedBy` est juste (même joueur, génération strictement supérieure, jamais d'égalité). **Trois points restent ouverts sur le papier même :** (a) le compteur est tout l'ordre — s'il est perdu (Redis redémarré sans ses données), les nouvelles connexions reprennent à 1 et une ancienne connexion de génération supérieure n'est remplacée par aucun des trois cas de la règle 3 : deux sessions, sans fin ; (b) `*`, `?`, `[` sont valides dans un identifiant de joueur : les droits de D-091 doivent porter sur le préfixe ; (c) le client évincé qui se reconnecte avec le même jeton (Q-13), déjà écrit par Awa | **EC-36 : fermé au contrat seulement, OUVERT à l'exécution** — aucune passerelle n'existe, rien n'est exécuté | `spec-coverage.test.ts` (deux essais, un `todo`) |
| Authentification interne (D-093) | Hors de mes listes figées ; contrat lu, rien d'exécuté (aucun appelant, aucun appelé) | Non vérifié : J3-S2 | — |

### 13.2 Confirmations demandées

| Écart | Ce que j'ai relu et ajouté | Verdict |
| --- | --- | --- |
| **EC-50 (a)** refus croisé, 6 000 F | Essai relu ; correctif relu (`debitRuleRequiresRollback`, réglage `safetyRollbackAfterRefusedDebit`). La preuve tenait à un solde : ajouté — un seul retour de 6 000 F, aucun crédit, le joueur sans provision n'est **pas** accepté alors qu'il lit le « OK » de l'autre, aucune mise refusée n'est jouée par le moteur, aucune mise laissée ouverte | **Fermé, confirmé.** Réserve : la sûreté est un réglage qui peut être coupé (défaut : active) ; Q-25 décide si elle reste |
| **EC-54** `ROUND_NOT_FOUND` à l'annonce | Essai relu (12 manches, 12 acceptées au premier envoi, deux exécutions) ; correctif relu (`#findRoundJustOpened`, attente de 400 ms). Ajouté : le coût de cette attente (§13.4, EC-57) | **Fermé, confirmé pour un service et un appelant local.** Reste dû : 1 000 manches par WebSocket (J3-S1), charge (J5-S4) |
| **EC-41 (6)** changelog et README | Relu : la version 6 est dite ; le changelog nomme chaque ajout de J3-A0 | **Fermé, confirmé** — mais le README du protocole est de nouveau en retard d'un changement : **EC-56** |
| **EC-52** moteur tué en `BETTING`, en `RUNNING` | Essais relus et réexécutés (30 000 F et 25 000 F remboursés, encaissement confirmé payé une fois) ; correctif relu (`redis/recovery.ts`, reprise dans `round-machine.ts`, `engine-candidate.ts`, `active-lock.ts`) ; mes attaques : §13.3 | **Fermé, confirmé** |
| **EC-53** moteur tué en `CRASHED` | Relu, réexécuté ; ajouté : la manche n'est jamais invalidée, aucun remboursement, les perdants restent perdants (25 500 F dans l'attaque (a)) | **Fermé, confirmé** |
| **EC-47 (b)** | §13.1 | **Fermé, confirmé** (contrat et exécution) |
| **EC-46 (a)** plafond de quatre changements en attente | Vérifié en SQL sous un compte membre de `shivala_config` : pour chacune des cinq clés, première ligne sans préavis, changement à 23 h 59 refusé, annonce antidatée refusée, quatre changements en attente acceptés, **le cinquième refusé** (`game_config_pending_changes_cap`) ; douze annonces simultanées : zéro passe sur une clé pleine, quatre exactement sur une clé vide ; une clé non liée n'a ni préavis ni plafond | **Fermé, confirmé** au niveau de la base |
| **EC-49** forme du `requestId` | Clos par décision (D-087), pas par le contrat : son `it.fails` devient un constat (« 1 » est un `requestId` valide) | Clos par décision ; à contrôler sur le vrai client (J4-S1) |
| **J2-M5** (rôles, préavis) | **Vérifié :** les droits de `shivala_config` (11 contournements) et de `shivala_bets` (25 : réécrire un montant, une identité, une empreinte ; supprimer ; tronquer ; couper un déclencheur ; mode `replica` ; devenir propriétaire) sont refusés **par les droits** (`42501`) ; chaque insertion de configuration laisse sa ligne dans `audit_log` avec le compte de connexion ; le service de mises de tous mes essais de reprise tourne sous un compte membre de `shivala_bets` et y fait tout son travail (remboursements, crédits, clôtures) ; `rounds.opened_at`, l'indice de chaîne, l'empreinte et l'archive de `recentRounds` sont ceux que le moteur a publiés (EC-34, 7 scénarios). **Non vérifié par moi :** le contrôle du préavis par le service lui-même (instant de validation, verdict rendu une fois, annonce validée en retard), la purge des horodatages ; le refus de démarrer hors développement | Réserve 2 du §12 **levée pour la base et les rôles**, maintenue pour le service de configuration (J3-S1) |

### 13.3 Reprise après panne : mes cinq attaques

Fichier `tests/src/integration/takeover.exclusive.integration.test.ts`, sept essais, moteurs en **processus réels** tués par `SIGKILL` ou figés par `SIGSTOP`, vrai service de mises sous `shivala_bets`, portefeuille simulé, quatre joueurs à 10 000 000 F. Un même jugement pour tous les scénarios, écrit par moi : numérotation, époques, indices de chaîne, une invalidation et un règlement par manche, graine révélée = graine de l'indice, point d'arrêt = celui du tirage (mon oracle), mouvements du portefeuille mise par mise, soldes, base. Exécuté cinq fois à part pendant la mise au point (une fois avec deux échecs qui venaient de mon banc et d'une attente fausse de ma part, corrigés), puis dans chaque exécution de la suite : **aucun écart imputable aux services**.

| Attaque | Ce qui a été fait | Résultat, en francs |
| --- | --- | --- |
| **(a) Moteur tué pendant sa propre reprise** | Manche interrompue en `BETTING`, en `RUNNING`, en `CRASHED` ; puis **cinq moteurs de suite** se tuent chacun à une étape de leur démarrage : époque prise et **rien écrit** ; juste **après l'invalidation** ; après le règlement et l'ouverture ; etc. Le sixième vit. Une mise est placée sur chaque manche ouverte par un moteur mourant | `BETTING` : 4 manches invalidées, **30 750 F remboursés**, soldes 10 000 000 partout. `RUNNING` : **25 500 F remboursés**, l'encaissement confirmé avant la panne payé **une fois** (5 302 à 5 355 F selon l'instant), rien d'autre. `CRASHED` : jamais invalidée, **25 500 F perdus** comme il se doit, 0 F remboursé à tort. Une seule invalidation par manche, jamais une seconde par le moteur suivant |
| **(b) Deux moteurs en même temps** | (b1) deux moteurs lancés au même instant sous les époques 2 et 3 ; (b2) **trois candidats dans trois processus** (le verrou de J3-K1) : l'actif tué en `RUNNING`, puis son successeur **figé** au-delà de la vie du verrou avec trois mises en cours, puis relâché | (b1) une invalidation, 25 500 F remboursés ; l'époque 2 est refusée au démarrage ou s'arrête seule (`STALE_EPOCH`), selon l'ordre d'arrivée — les deux ont été vus. (b2) un seul secours prend la main, en **3,2 s** puis **3,1 s** (critère : 10 s) ; **56 250 F remboursés** (25 500 + 30 750) ; le moteur figé n'écrit plus rien et sort seul (`LOCK_LOST`, code 3) |
| **(c) Affirmation de D-094 point 2** | Le service de mises ne lit plus le flux : je porte les événements et **je les retiens**. Moteur tué, nouveau moteur : l'invalidation est écrite — **graine et point d'arrêt publics dans l'état public** — alors que le service tient encore la manche pour `BETTING` (ou `RUNNING`). Dans cette fenêtre, un joueur qui connaît le point d'arrêt mise (dont 20 000 F avec une cible juste sous le point d'arrêt) et tout le monde encaisse, deux fois | **Affirmation prouvée.** `BETTING` : les trois mises de la panne et de la fenêtre sont **réellement débitées** (la fenêtre existe), puis refusées `BETTING_CLOSED` et **rendues une fois chacune** ; 7 encaissements refusés ; **0 décision d'encaissement après la révélation, 0 F payé** ; 30 750 F remboursés ; le joueur informé finit à 10 000 000 F. `RUNNING` : ses mises sont refusées par le service lui-même, sans débit ; 25 500 F remboursés |
| **(d) Secret** | Pendant chaque scénario, toutes les clés Redis (verrou compris) relues toutes les 12 ms (660 à 920 passes par scénario) ; à la fin, flux et diffusion jugés **dans l'ordre**, sorties des processus du moteur, journaux du service | **Aucune graine avant la fin de sa manche**, nulle part ; aucune graine de la manche en cours ni d'une manche à venir, y compris pendant qu'un moteur meurt entre la prise de l'époque et l'invalidation. Des graines ont bien été vues après leur révélation (456 à 822 fois par scénario). Sensibilité : une graine plantée dans une clé, puis dans la diffusion, est signalée |
| **(e) Soldes** | Mon propre livre, mise par mise | **Au franc près dans les sept scénarios.** Total remboursé sur une exécution : 194 250 F ; aucun remboursement en double, aucun crédit hors décision |

**Ce que ces essais ne prouvent pas.** (1) Les deux constats de la relecture d'Awa, non exercés : un secours qui prend le verrou puis **refuse de démarrer** laisse le jeu sans moteur et sans alerte (K-2, le plus sérieux) ; les deux chemins vers le rôle actif mélangés (K-1). (2) Une manche interrompue en `RUNNING` **après** l'instant où elle se serait arrêtée est remboursée, perdants compris : c'est la règle retenue (D-086), elle coûte à la maison, et elle s'ajoute à ce que peut faire qui sait arrêter le moteur. (3) Service de mises **et** moteur tués ensemble ; panne de Redis ou de PostgreSQL pendant une reprise. (4) Une reprise sur une manche de milliers de mises (durée de lecture du flux, K-7). (5) Un encaissement relu pendant une reprise répond toujours `BET_NOT_FOUND` (D-094 point 3, sans effet sur l'argent : constaté 7 fois sur 7). (6) Rien sur PostgreSQL 17.

### 13.4 Écarts nouveaux

| N° | Gravité | Constat | Reproduction | Propriétaire |
| --- | --- | --- | --- | --- |
| **EC-56** | Mineur (documentation) | Le README de `@shivala/protocol` dit encore « quinze codes » d'alerte et « réservés […] à l'ouverture du jalon 3 », et ne liste ni `gateway-sessions.ts` ni `internal-auth.ts` : le défaut de EC-41 (6), un changement de contrat plus tard, au moment où Yao et Mariam vont lire ces deux contrats | `documents.test.ts` : `it.fails` « EC-56 » | Awa |
| **EC-57** | **Moyen — disponibilité, aucun argent.** Conséquence du correctif de EC-54 (D-083) | Une mise sur une manche inconnue occupe le service pendant toute l'attente de 400 ms : il relit les événements et la base à chaque tour. Des mises sur des manches **inexistantes** ralentissent donc les vraies : mise réelle envoyée à l'annonce de la manche, seule sur la machine — 136 à 254 ms avec 150 mises fantômes, 585 à 729 ms avec 400, 609 à 850 ms **ou refusée** (`WALLET_UNAVAILABLE`, `BETTING_CLOSED`) avec 800 à 1 000 ; **refusée deux fois sur deux avec 150 seulement** quand toute la suite tourne à côté. Rien n'est débité à tort (le débit d'une mise refusée est rendu : vérifié). Mesuré avec une réserve de 4 connexions et un tour de 10 ms (réglages du banc ; 50 ms par défaut) : la pente change, pas la nature | `opening-race.integration.test.ts` : `it.fails` « EC-57 » (1 000 mises fantômes, mise réelle attendue en moins de 250 ms) et l'essai de mesure à 150 | Mariam (J3-M1 : attendre l'événement au lieu de relire ; borner les attentes simultanées) ; Yao (J3-Y1 : la passerelle refuse une mise sur une manche qu'elle n'a pas annoncée, avant d'appeler le service) |

### 13.5 Stabilité de la suite d'intégration (EC-55)

Ce qui a changé de mon côté : **le contournement du banc est retiré** (plus d'attente d'un serveur « calme ») ; mes deux fichiers qui lancent des processus réels et mesurent des durées réelles (`service-crashes`, `takeover`) passent en **seconde passe**, en série (D-088) ; `Tap.refresh` ne lit plus deux fois en parallèle (défaut de mon banc, trouvé par mes propres essais). La passe parallèle dure 60 s au lieu de 160 s, la seconde 255 s.

`npm run test:integration`, **cinq exécutions de suite** sur l'arbre final (les deux passes à chaque fois) :

| Exécution | Passe parallèle (34 fichiers, 361 essais) | Seconde passe (3 fichiers, 31 essais) | Code |
| --- | --- | --- | --- |
| 1 | 359 réussis, 2 échecs attendus — 60 s | 31 réussis — 256 s | 0 |
| 2 | 359 réussis, 2 échecs attendus — 68 s | 31 réussis — 256 s | 0 |
| 3 | 359 réussis, 2 échecs attendus — 57 s | 31 réussis — 257 s | 0 |
| 4 | 359 réussis, 2 échecs attendus — 58 s | 31 réussis — 259 s | 0 |
| 5 | 359 réussis, 2 échecs attendus — 58 s | 31 réussis — 253 s | 0 |

Les deux échecs attendus sont EC-21 et EC-57. Avant ces cinq-là : une exécution de référence à mon arrivée (verte : 361 réussis, 1 échec attendu ; 16 sur 16), et **deux exécutions rouges** pendant ma mise au point, quand mes fichiers à processus réels tournaient encore dans la passe parallèle et la chargeaient :

| Essai tombé | Fois | Cause | Propriétaire |
| --- | --- | --- | --- |
| `tests/…/opening-race` — ma mesure à 150 mises fantômes, qui exigeait alors que la mise réelle soit acceptée | 2 sur 2 | Pas une instabilité d'essai : **EC-57**. L'essai mesure désormais sans exiger, et l'écart a son `it.fails` | Seydou (essai), Mariam et Yao (écart) |
| `db/src/game-config.integration.test.ts` › « leaves the other keys without notice: a change applies to the next round (D-015) » | 1 sur 2 | **Cause identifiée, indépendante de la charge :** deux insertions de `bettingDurationMs` à `clock_timestamp()` dans la même milliseconde ; depuis la migration `0010`, `valid_from` est coupé à la milliseconde, donc violation de `game_config_key_valid_from_key`. L'essai tombera au hasard sur n'importe quelle machine, plus souvent sur une rapide | Mariam |
| `services/bets/src/cashout.integration.test.ts` › « the wallet is down for the whole round: every bet is cashed and the round closes… » | 1 sur 2 | Manche lue `CRASHED` quand l'essai attend `SETTLED` : sensible au temps, sous charge. Déjà tombé chez moi en J2 (§11.2) | Mariam |
| `services/bets/src/event-order.integration.test.ts` › « the transaction that applies an event is interrupted… » (l'essai soupçonné) | 0 sur 8 chez moi | Non reproduit dans mes huit exécutions ; tombé une fois sur dix chez Koffi et une fois sur deux chez Awa | Mariam |

**Verdict sur EC-55 : toujours ouvert.** Le contournement est retiré et la suite tient cinq fois de suite ; les suites du moteur n'ont plus fait tomber personne (J3-CK1 fait ce qu'elle annonce). Mais trois essais du service de mises et de la base restent capables de tomber, dont un pour une raison que la charge n'explique pas. La condition de clôture du jalon (dix exécutions vertes de suite) n'est pas démontrée : cinq ici, et les trois essais ci-dessus à corriger d'abord (J3-M1).

### 13.6 État des écarts au 2026-12-02

| État | Écarts |
| --- | --- |
| **Fermés, confirmés par moi** | EC-41 (6), EC-46 (a), EC-47 (b), EC-50 (a), EC-52, EC-53, EC-54 (pour un service, appelant local) ; EC-49 clos par décision |
| **Fermé au contrat, ouvert à l'exécution** | EC-36 (D-092 ; trois points ouverts sur le papier, §13.1) |
| **Toujours ouverts** | EC-21 (5 000 F, P-3) ; EC-55 (§13.5) ; EC-50 (d) ; EC-12 ; EC-51 ; EC-43 (au contrat) ; EC-30, EC-44, EC-27, EC-25, EC-33, EC-34 pour l'archive servie au joueur : non vérifiés ou partiels, inchangés |
| **Nouveaux** | EC-56 (mineur, Awa) ; EC-57 (moyen, Mariam et Yao) |
| **Alertes sans émetteur** | `ROUND_LEFT_OPEN`, `STREAM_ENTRY_REJECTED` (J3-M1, J3-K2) |

### 13.7 Avis

**On peut construire la vague 1 (J3-K2, J3-M1, J3-Y1) sur cette base.** La reprise après panne tient l'argent et le secret dans tout ce que je lui ai fait subir, sur des processus réellement tués, et l'affirmation d'Awa sur la fenêtre de révélation est prouvée, pas seulement lue. Trois choses ne doivent pas se perdre dans la vague : K-2 (plus aucun moteur, sans alerte) et les deux alertes sans émetteur, qui bloquent la mise en ligne ; EC-57, à traiter dans J3-M1 et J3-Y1 pendant que le code de placement est ouvert ; et le contrat de session, à amender par Yao **avant** de coder (compteur perdu). EC-36 ne sera fermé que par un essai à deux passerelles.


## 14. L'argent par la vraie porte — passerelle, simulation Bet360, lancement, client (J3-S1, J4-S1 ; 2026-12-02)

Branche `j3/seydou-s1`, après l'assemblage du chemin jouable (J3-K2, J3-M0, J3-M1, J3-Y1 à Y3, J4, `npm run play`). PostgreSQL 16.15 et Redis 7.0.15 locaux, machine à 2 processeurs, Node 22.23. « Vérifié » garde son sens : par un essai que j'ai écrit et exécuté. Je n'ai modifié que `tests/`, ce document et mon entrée au journal.

**Ce qui change dans la méthode.** Jusqu'ici mes essais appelaient le service de mises comme le ferait la passerelle. Ici ils entrent **comme un joueur** : un jeton demandé à `POST /sim/session`, une WebSocket vers la passerelle, des messages du protocole, rien d'autre. Le moteur, le service de mises et la passerelle tournent en **processus**, chacun depuis son point d'entrée (`main.ts`), réglés par variables d'environnement seulement (`tests/src/integration/stack.ts`) ; le Bet360 simulé est le vrai (`createSimulatedBet360`). Les appels internes sont signés (D-093).

**Mes livres.** Ils sont tenus **à partir de ce qu'un joueur reçoit**, message par message, selon les règles de `PROTOCOL.md` (§5.3, §6.9 : un `bet.cashed` peut arriver après `round.crashed` ; `balance.updated` et `state.sync` disent le sort d'une mise). Après chaque scénario, le solde de chaque compte est compté **cinq fois** et doit donner un seul nombre : (1) mes livres ; (2) le portefeuille, interrogé par son API signée ; (3) le portefeuille, lu dans sa mémoire ; (4) la base, depuis `bets` ; (5) la base, depuis `wallet_tx`. S'y ajoute le solde que `state.sync` affiche au joueur qui le demande.

### 14.1 Listes figées, réexaminées sur le fond

| Essai | Ce qui avait changé | Verdict | Ce que l'essai exige maintenant |
| --- | --- | --- | --- |
| `spec-coverage` — codes d'alerte | Vingtième code, `SIMULATED_TOKEN_PRESENTED` (D-097) | Accepté : un sens, un émetteur, `IMMEDIATE` | Vingt codes, et ce code immédiat |
| `spec-coverage` — codes que personne ne lève | `ROUND_LEFT_OPEN`, `STREAM_ENTRY_REJECTED` levés (J3-M1), le vingtième par la passerelle | Liste vide, **et durcie** : chacun des trois est le `code` d'une alerte levée par le service qui possède le fait, pas seulement un mot dans un fichier | Constat ajouté : le seul émetteur de `SIMULATED_TOKEN_PRESENTED` ne peut pas tourner aujourd'hui (verrou 7) |
| `closing-decisions` — aucune commande n'invalide une manche | Septième message client, `session.open` | Accepté : `protocolVersion`, `token`, rien qui nomme une manche | Sept messages ; les champs des quatre messages qui ne déplacent rien |
| `idempotency` — messages qui déplacent de l'argent | `session.open`, qui ne déplace rien | Accepté, **prouvé à l'exécution** (§14.2 : ouvrir, rouvrir, évincer ne bouge aucun solde) | Trois déplacent, trois lisent, un ouvre |
| `idempotency` — un message client ne nomme jamais un joueur | Un champ `token` | **Durci, pas assoupli.** `token` est permis dans `session.open` et nulle part ailleurs ; la famille de champs interdits est élargie (`name`, `bearer`, `auth`, `key`, `signature`) ; un `token` glissé dans tout autre message est refusé | Deux essais nouveaux : `session.open` ne peut rien porter à côté du jeton (joueur, session, manche, montant) ; aucun message serveur, aucun enregistrement de session, aucune demande interne n'a de champ où un jeton pourrait revenir |
| `documents` — version du protocole | Version 7 | Acceptée après examen (ci-dessus) | `7`, et la section 3.6 |
| `documents` — `CHANGELOG.md` et README disent la version courante | Ils disent « version 6 » | **Défaut réel : EC-58.** L'essai garde ce que J2-A2 avait corrigé ; la version courante devient un `it.fails` | — |
| `documents` — EC-56 | README corrigé par Awa | **EC-56 fermé, confirmé** | Vingt codes, les trois fichiers, l'entrée `simulated` |

**Deux réponses demandées.** *`session.open` peut-il nommer un autre joueur que celui du jeton ?* Non : au contrat, le message est strict et n'a que trois champs ; à l'exécution, un `session.open` qui ajoute `playerId`, `sessionId` ou `onBehalfOf` est refusé en entier (4002), et un second `session.open` sur une session ouverte — avec le jeton valide d'un autre compte — reçoit `INVALID_MESSAGE` sans changer le joueur de la session. Un contenu de jeton récrit pour un autre joueur sous la signature du premier est refusé. **Limite, voulue (D-097) :** en mode simulé, quiconque signe avec la clé publiée entre comme n'importe quel compte `sim-…` ; je l'ai fait. *Le jeton peut-il fuir ?* Je ne l'ai trouvé nulle part : §14.2. Il n'est pas à usage unique : §14.6.

**Constat.** La version 7 est employée par tous les clients et **n'est pas validée par Awa** ; le document le dit à trois endroits (« à valider par la relecture d'Awa »). L'essai de EC-41 (1), qui cherche les mots « à valider par Awa », ne le voit pas : un essai le dit désormais.

**Ligne de `bench.ts` (D-097) : confirmée.** `env: { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' }` est exactement ce que le verrou demande ; le banc ne crée que le portefeuille simulé, sans plateforme, et ses joueurs ne passent pas par le contrôle des comptes `sim-…`. Rien à reprendre.

### 14.2 Scénarios par WebSocket, sur la pile réelle

`front-door.exclusive.integration.test.ts` (24 essais dont un `it.fails`, 85 s), sept comptes (`sim-jon-do` et six comptes `sim-…` de 500 à 250 000 F), manches rapides (0,7 s de mises). Chaque essai finit par le compte à cinq voix de **tous** les comptes.

| Scénario | Résultat |
| --- | --- |
| Jon Do ouvre une session | `state.sync` : 5 000 000 F, lus au portefeuille ; aucun mouvement |
| Mise de 10 000, encaissement **automatique** à 1,01x | Solde annoncé à l'acceptation : avant − 10 000 ; `bet.cashed` `AUTO`, 1,01x, 10 100 F ; solde final + 100. Manche arrêtée sous la cible : mise perdue, rien d'autre |
| Encaissement **manuel**, demande envoyée trois fois (deux pendant la course, une après) | Multiplicateur décidé par le serveur, strictement sous le point d'arrêt ; gain = mise × multiplicateur arrondi vers le bas (ma formule) ; **un seul crédit** ; toutes les réponses disent le même gain |
| Mise non encaissée | Un débit, aucun crédit ; un encaissement après l'arrêt est refusé |
| Mise annulée avant la fermeture, annulation rejouée | `DEBIT` puis `ROLLBACK`, solde revenu ; second envoi sans effet ; une mise annulée ne s'encaisse pas |
| `bet.place` envoyé cinq fois (même `requestId`), puis une sixième après la manche | **Une mise, un débit**, cinq fois la même réponse ; autre demande sur l'emplacement : `SLOT_TAKEN` |
| Deux emplacements dans une manche | Deux mises, mouvements distincts |
| Montants et manches refusés | `AMOUNT_BELOW_MIN`, `AMOUNT_ABOVE_MAX`, `ROUND_NOT_FOUND` (manche inconnue : arrêtée à la passerelle, EC-57), mise pendant la course ou après : refusée ; solde inchangé |
| Compte de 500 F | 1 000 F : `INSUFFICIENT_FUNDS`, rien débité ; mise de 500 : solde 0 ; puis 100 F refusés |
| **Encaisser ou annuler la mise d'un autre joueur** | `BET_NOT_FOUND` aux deux (comme si elle n'existait pas) ; rien n'est envoyé à Jon sur la mise d'Awa ; Awa encaisse la sienne avec **le même `requestId`** que Jon venait d'employer : son refus à lui ne lui est pas servi à elle |
| 33 trames mal formées (pas du JSON, types faux, montant négatif, décimal, 1e30, `playerId` ajouté, `balance` et `payout` ajoutés, `__proto__`, clé en double, messages du serveur renvoyés, commande interne du moteur, binaire, 5 000 crochets…) | `INVALID_MESSAGE` à chacune, session conservée, **aucun franc bougé**, aucune trame hors protocole reçue |
| Trame de 17 Kio | Fermeture 1009, passerelle intacte |
| 120 mises d'un coup | `RATE_LIMITED`, puis fermeture 4003 ; au plus une mise prise, comptée juste |
| **Reconnexion en pleine course** | `state.sync` nomme la mise `ACTIVE` et le solde du portefeuille ; encaissement sur la nouvelle connexion : payé une fois |
| **Coupure juste après `bet.place`, avant toute réponse** (0, 2, 8, 25, 80 ms) | La mise est prise à chaque fois ; le joueur revenu en est informé ; son solde est juste. Voir le constat C-2 |
| **Deux connexions du même compte** | La première reçoit `session.replaced` puis 4001 ; la mise placée sur la première est annoncée à la seconde et encaissée par elle ; **le client évincé qui revient avec son jeton est refusé (4002), son remplaçant reste** |
| Dix connexions du même compte à la fois | Une survit, neuf fermées (4001 ou 4002), la survivante fonctionne |
| **38 jetons refusés** : périmé de dix minutes, d'une seconde, émis dans le futur, vie d'un jour, signé par une autre clé, par la clé du portefeuille, par une clé vide, signature modifiée d'un chiffre, en majuscules, absente, à zéros, contenu d'Awa sous la signature de Jon, champ ajouté, compte inexistant, joueur non `sim-…`, autre devise, autre émetteur, autre clé, sans expiration, jeton de référence de la documentation, deux ou quatre parties, autre préfixe, JWT `alg: none`, vide, nombre, `null`, objet, tableau, espace ou saut de ligne autour, doublé, 5 000 caractères | **Tous refusés de la même façon** : `error` / `UNAUTHENTICATED`, fermeture 4002. Le jeton témoin dont ils dérivent est accepté |
| Premier message qui n'est pas `session.open` ; silence ; autre version ; jeton dans l'adresse | 4002 ; 4002 après le délai ; 4005 sans message (versions 6, 8, 1, 999) ; refusé avant toute WebSocket |
| Compte bloqué | À l'ouverture : `PLAYER_BLOCKED`, 4002 ; bloqué en cours de session : mise refusée, rien débité |
| **Manche invalidée** (moteur arrêté en pleine course, puis relancé) | `round.voided` / `ENGINE_FAILOVER` ; mise de 30 000 F **remboursée au franc** ; un encaissement automatique décidé avant l'arrêt est conservé (+40 F) ; les clients restent connectés ; le jeu reprend |

**Le jeton ne laisse aucune trace.** À la fin du fichier, les 39 jetons obtenus ou fabriqués (texte entier, et signature seule) sont cherchés dans : toutes les clés de Redis, de tout type, flux compris ; tout ce qui a été publié sur **tous** les canaux Pub/Sub pendant le fichier ; la sortie de **tous** les processus, passerelle en niveau `debug` ; toutes les colonnes de toutes les tables. **Aucune occurrence**, et rien qui ait la forme `shsim1.…`. Le journal de la passerelle nomme en revanche la session, le joueur et le motif du refus, ce qui est son rôle.

**EC-36 à l'exécution : deux passerelles** (`relaunch-and-two-gateways.exclusive.integration.test.ts`). Deux processus de passerelle sur le même Redis : le téléphone est sur A, l'ordinateur se connecte à B → le téléphone est évincé (4001) sans délai mesurable ; son ancien jeton est refusé par A **et** par B ; la mise placée par A est encaissée et annoncée par B ; vingt connexions alternées entre A et B : une seule session vivante 6,5 s après. **EC-36 : fermé à l'exécution**, dans les limites écrites de D-096 (deux horloges ; un client qui redemande un jeton neuf en boucle).

### 14.3 Simulation par la passerelle

`front-door-simulation.exclusive.integration.test.ts`. Personne n'y connaît un point d'arrêt d'avance. Chaque compte, au hasard (graine 20261202, rejouable) : mise sur un ou deux emplacements, avec ou sans cible, annulation, encaissement manuel, demande envoyée deux fois, connexion perdue en pleine course, second écran. De temps en temps un service est **arrêté puis relancé en pleine manche**.

| | Exécution longue | Exécution de la suite (défaut) |
| --- | --- | --- |
| Manches jouées (dans la base) | **300** (588, dont 5 invalidées) | 25 (49, dont 1) |
| Comptes | 12 (Jon Do et onze `sim-p…`) | 8 |
| Durée | 984 s | 80 s |
| `bet.place` envoyés (+ rejeux du même `requestId`) | 4 321 (+ 1 106) | 245 (+ 77) |
| Mises acceptées ; refusées | **3 670** ; 651 `INSUFFICIENT_FUNDS` | 221 ; 24 |
| Sort des mises en base | 1 823 perdues, 1 468 encaissées, 1 010 annulées ou refusées, 20 remboursées | 111, 78, 55, 1 |
| Annulations ; encaissements demandés | 359 ; 2 346 | 31 ; 131 |
| Reconnexions en pleine course ; seconds écrans | 161 ; 106 | 5 ; 3 |
| Redémarrages en pleine manche : moteur, passerelle, mises | 5, 7, 3 | 1, 0, 1 |
| Débits ; crédits ; annulations de débit au portefeuille | **17 108 300 F ; 13 094 786 F ; 1 638 200 F** | 1 048 100 ; 426 325 ; 264 300 |
| Mises conservées ; gains ; net des joueurs | 15 470 100 F ; 13 094 786 F ; −2 375 314 F | 783 800 ; 426 325 ; −357 475 |
| **Écart entre les cinq comptes, et avec le solde affiché** | **0 F sur les 12 comptes** | 0 F sur les 8 |
| Manches vérifiées contre leur graine (SHA-256 = empreinte annoncée ; point d'arrêt recalculé) | 573 | 47 |
| `bet.cashed` reçu **après** `round.crashed` | 15 | 2 |
| Mises dont aucun message n'a dit le sort au joueur revenu | **62** (constat C-3) | 0 |

Aussi contrôlé sur chaque exécution : au plus un débit, un crédit, une annulation par mise, jamais crédit et annulation ensemble ; chaque gain en base = mise × multiplicateur arrondi vers le bas ; aucun encaissement au-dessus du point d'arrêt de sa manche ; aucune mise perdue dont la cible automatique était atteinte ; aucun message contradictoire sur une mise ; aucune trame hors protocole ; la somme des soldes = soldes de départ − débits + crédits + annulations.

**Le net des joueurs n'est pas un RTP** : les comportements sont tirés au hasard (un tiers des mises n'est jamais encaissé). Le RTP se mesure au §10.

### 14.4 Verrous de la simulation (D-097) : 57 tentatives réelles, aucun succès

`simulation-locks.exclusive.integration.test.ts`. Chaque tentative lance le **vrai point d'entrée**, avec un PostgreSQL et un Redis qui fonctionnent, pour que le verrou soit la seule chose qui puisse l'arrêter. Un refus doit : finir le processus avec un code non nul, ne rien laisser en écoute, nommer son motif, ne citer aucun secret.

| Verrou | Ce que j'ai essayé | Résultat |
| --- | --- | --- |
| 1 — deux réglages | **Simulateur** : `NODE_ENV` valant `production`, absent, vide, `staging`, `Development`, `development ` (espace), `dev`, `production,development` ; mode absent, `real`, `SIMULATED`, `simulated ` (espace), `true`. **Service de mises** : `simulated` en production, sans `NODE_ENV`, en `staging` ; mode `Simulated`. **Passerelle** : production entièrement et vraisemblablement réglée, puis `simulated` ; sans `NODE_ENV` | **Tous refusés** (17 + 4 + 2) |
| 2 — la plateforme n'écoute que la machine locale | Appel sur chaque autre adresse de la machine | Aucune réponse |
| 4 — seule une clé de développement signe | Simulateur et passerelle avec une clé de nom réel, un secret réel, l'un sans l'autre | Refusés (4 + 2) |
| 5 — un jeton `shsim1.` ne vaut rien en mode réel | Passerelle relancée en mode `real`, puis en production, sur le même Redis, le même service de mises et le même portefeuille simulé, et un jeton valide présenté | **Aucune porte** : la passerelle ne démarre pas, la WebSocket est refusée. Le refus du jeton lui-même en mode réel n'est donc atteignable que dans les essais de Yao (vérificateur factice) : je les ai lus, pas refaits |
| 6 — pas de clé ni de secret de développement hors développement | Service de mises en production : clé publiée du portefeuille (http puis https), secret publié de la passerelle, aucune clé interne ; passerelle en production : clé de session publiée, secret publié du portefeuille, secret interne publié, clé nommée `dev-sim-…`, aucun secret | Refusés (5 + 6) |
| 7 — pas de mode réel sans vérificateur réel | Passerelle : production réglée en mode `real` ; mode absent ; développement en mode `real` ; développement sans mode ; `test` sans mode | Refusés (5) : `REAL_SESSION_VERIFIER_MISSING` |
| Portefeuille simulé en mode réel | Service de mises en production ou en développement, mode `real`, pointé sur le portefeuille simulé (http) avec ses clés | Refusé : `INSECURE_WALLET_URL` |
| Autour | Moteur en production avec une chaîne en fichier, jetable, ou le coffre (inexistant) ; réglages de démonstration écrits en production, en mode réel, sans mode | Refusés (5 + 4) ; `game_config` reste vide |

**Aucun verrou ne cède.** Trois choses à savoir, qui ne sont pas des contournements :
- `NODE_ENV=test` vaut « développement » (voulu, D-085) : un environnement d'essai hébergé qui porterait cette valeur accepterait la simulation.
- **`scripts/play.sh` tourne lui-même les deux clés** (`NODE_ENV=development`, mode simulé), quel que soit l'environnement du terminal, et travaille sur le `DATABASE_URL` et le `REDIS_URL` qu'il y trouve : **EC-62**.
- Sous `npm run play`, l'API interne du service de mises accepte des appels **non signés** (aucune clé réglée) : sur la machine, n'importe quel programme mise pour Jon Do par le port 8081 sans passer par la passerelle. Développement, boucle locale, argent fictif : dit, pas compté comme défaut.

### 14.5 Le lancement : `npm run play`, exécuté comme le fera le propriétaire du produit

Sans `DATABASE_URL`, depuis la racine. Joué en tant que Jon Do par les adresses du client (port 5273), arrêté de quatre façons, relancé cinq fois.

| Geste | Constaté |
| --- | --- |
| `npm run play` | « Le jeu est prêt » en moins de 100 s (PostgreSQL et Redis déjà démarrés). Jon Do : 5 000 000 F. Mise de 10 000, automatique à 1,01x : 10 100 F, solde affiché et portefeuille 5 000 100 F |
| **Ctrl+C** (signal au groupe, comme un terminal), **en pleine manche**, deux mises de 10 000 et 5 000 F actives | Tout s'arrête en moins de 6 s ; **aucun processus restant**, ports 8080, 8081, 8082 et 5273 fermés. PostgreSQL et Redis restent, comme l'en-tête du script le dit |
| Relance | Fonctionne. La manche interrompue est **invalidée** (`ENGINE_FAILOVER`), les deux mises `REFUNDED`. **Jon Do a de nouveau 5 000 000 F** : ni 5 000 100 (son gain a disparu), ni 4 985 100 |
| Le portefeuille simulé tué pendant une manche, Jon encaisse 20 000 F à 1,00x | Le script arrête tout de lui-même en 2 s (aucun processus restant). À la relance : le crédit en attente est **refusé** par le nouveau portefeuille, qui ne connaît pas le débit ; alertes `WALLET_MOVEMENT_REFUSED` et `CREDIT_REFUSED_PAYOUT_DUE` : la base garde un gain de 20 000 F « dû au joueur » ; solde 5 000 000 F |
| `SIGTERM` au script seul ; fermeture du terminal (`SIGHUP` au groupe) | Tout s'arrête, aucun processus restant |
| `SIGTERM` à l'enveloppe `sh -c` de npm (et non au script) | Rien ne s'arrête : il faut viser le script. Sans objet pour qui tape Ctrl+C |
| Un second `npm run play` pendant que le premier tourne | Le second affiche « Le jeu est prêt » (c'est le premier qui répond), puis « Un service s'est arrêté » et « Tout est arrêté. » — alors que le jeu tourne toujours ; il a vidé les journaux du premier |

**Ce qu'un non-spécialiste verrait de surprenant.**
1. **Son solde revient à 5 000 000 F à chaque lancement** ; gains et pertes de la séance précédente disparaissent (le portefeuille simulé vit en mémoire). La base, elle, s'en souvient : les livres du jeu et le portefeuille ne s'accordent plus dès la deuxième séance (**EC-60**).
2. **Une manche en cours à l'arrêt est « annulée » à la relance**, mises remboursées — dans la base ; au portefeuille il ne se passe rien, puisqu'il a déjà tout oublié.
3. Après Ctrl+C, le dernier message est **« Un service s'est arrêté. Regardez .play/logs/. »**, code de sortie 1 : on croit à une panne (**EC-61**).
4. **PostgreSQL et Redis continuent de tourner** (ports 5432 et 6379) après « Tout est arrêté. » ; seule la lecture du script apprend qu'il faut `npm run dev:infra:local:down`, qui efface aussi les données (**EC-61**).
5. **La commande de solde affichée ne marche pas telle quelle** : `npm run balance -w @shivala/wallet-connector` finit par `SimulatorConfigError` dans un terminal neuf (**EC-59**).
6. Les journaux de `.play/logs/` sont **écrasés à chaque lancement** : après un incident, relancer détruit la trace.
7. Le bouton « Encaisser » annonce un gain **approché** (« ≈ 5 500 F ») ; le gain payé est celui du serveur (5 550 F dans mon essai) : c'est juste, et à savoir.

### 14.6 Le client dans un navigateur (J4-S1, première passe)

`tests/browser/client-vs-server.mjs` : Chromium sans écran (`playwright-core`), la page servie par `npm run play`, **toutes les WebSocket de la page passant par le script**, qui enregistre chaque trame dans les deux sens et peut couper le lien. **24 contrôles, 24 réussis**, aucune erreur dans la console.

| Contrôle | Résultat |
| --- | --- |
| Solde à l'ouverture | Écran = `state.sync` = portefeuille : 5 000 000 F |
| Première trame ; jeton | `session.open`, version 7 ; un jeton demandé avant chaque connexion (3 sur 3), jamais deux fois le même ; rien dans l'adresse, la page, un témoin ou le stockage du navigateur |
| Mise de 10 000, automatique à 1,10x | Montant et cible envoyés = saisis ; solde à l'écran = celui de `bet.accepted` (4 990 000) ; « Encaissement automatique à 1,10x : 11 000 F » = `bet.cashed` (110, 11 000) ; solde final = portefeuille |
| Encaissement manuel | Bouton : « ≈ 5 500 F » au clic ; serveur : 1,11x, 5 550 F ; écran ensuite : « Encaissé à 1,11x : 5 550 F ». **L'écran affiche ce que le serveur a décidé** |
| Le client ne décide rien | Aucune trame de la page ne porte de solde, de gain, de multiplicateur ou de joueur ; mise au-dessus du maximum : bouton désactivé, et forcé il n'envoie rien ; solde récrit à la main (99 999 999) : remplacé par celui du serveur au message suivant |
| Lien coupé juste après `bet.place` | « Reconnexion… », jeton **neuf**, nouvelle connexion sans geste du joueur ; la mise, prise par le serveur, est affichée ; « Perdu : 2 000 F » ; solde = portefeuille |
| Lien coupé pendant la course, mise active | De retour en 450 ms ; `state.sync` : mise `ACTIVE`, manche `RUNNING` ; le bouton d'encaissement est là ; « Encaissé à 1,06x : 3 180 F » = serveur ; solde = portefeuille |

**Non fait** (reste de J4-S1) : gabarits mobiles, client évincé (4001) à l'écran, manche invalidée à l'écran, `bet.cashed` perdu puis `state.request`, page rechargée en pleine manche, vérification d'équité contre l'archive réelle, longue séance, autres navigateurs. Le script n'est pas dans `npm test` : il lui faut la pile lancée et un navigateur.

### 14.7 Constats qui ne sont pas des écarts

| N° | Constat |
| --- | --- |
| C-1 | **Un jeton n'est pas à usage unique.** Tant qu'il n'a pas expiré (5 minutes), le même jeton rouvre une session dès que la précédente est fermée (trois fois de suite dans mon essai). Seule une session **encore ouverte** le rend « trop ancien ». Écrit dans `INTEGRATION-SIMULEE.md` §A.2 comme une demande à Bet360 : c'est la bonne place, et cela reste à obtenir |
| C-2 | **Mise prise après la coupure.** Quand la connexion tombe dans les millisecondes qui suivent `bet.place`, la mise peut être créée après le `state.sync` de la reconnexion (vu à 0 et 2 ms, une exécution sur quatre). Le protocole demande au client de rejouer sa demande (§2.3) ; le client de J4 est informé (§14.6). **Une page rechargée à cet instant ne sait plus rien de sa demande** : la mise court, et rien ne l'annonce avant le `state.sync` suivant |
| C-3 | **Pas de mémoire personnelle au-delà d'une manche (suite de EC-27).** `state.sync` dit le sort des mises de la manche en cours et de la précédente. Un joueur absent plus longtemps n'apprend par aucun message ce qu'est devenue sa mise — perdue, ou encaissée automatiquement : 62 mises sur 3 670 dans la simulation longue (manches de 2 s, un redémarrage ou une coupure une manche sur deux). Son solde est juste. À décider par le produit : un historique personnel |
| C-4 | `bet.cashed` arrive parfois **après** `round.crashed` (15 fois sur 1 468). Conforme (§5.3) ; le client de J4 l'affiche bien |
| C-5 | Une version de protocole mal formée dans `session.open` (0, texte) donne 4002, pas 4005 : le message n'est pas valide. Sans conséquence |

### 14.8 Écarts nouveaux

| N° | Gravité | Constat | Reproduction | Propriétaire |
| --- | --- | --- | --- | --- |
| **EC-58** | Mineur (documentation) | `CHANGELOG.md` et le README de `@shivala/protocol` disent « version 6 » et ne nomment pas `session.open`, qui change la façon dont **tout** client se connecte. Demandé par Yao au coordinateur le 2026-12-02 | `documents.test.ts` : `it.fails` « EC-58 » | Awa, coordinateur |
| **EC-59** | Mineur | La commande de solde qu'affiche `npm run play` échoue telle quelle (`SimulatorConfigError` : il lui faut les deux variables que le script n'exporte que pour ses enfants) ; elle reconstruit aussi deux paquets pendant que le jeu tourne | `launcher.test.ts` : `it.fails` « EC-59 » ; à la main, §14.5 | Coordinateur (script) ou Mariam (commande) |
| **EC-60** | **Moyen — démonstration ; aucun argent réel** | `npm run play` relance un portefeuille simulé **vide** sur une base et un Redis **conservés**. Dès la deuxième séance : solde de Jon Do revenu à 5 000 000 F quand la base dit 4 995 140 F ; remboursement enregistré `SUCCEEDED` sans aucun mouvement ; crédit en attente refusé, avec l'alerte « gain dû au joueur ». `INTEGRATION-SIMULEE.md` §B.3 dit qu'un redémarrage du simulateur se fait « sur une base de développement réinitialisée » : le script ne le fait pas. Deux issues : repartir d'une base et d'un Redis vides à chaque lancement, ou faire durer le compte de Jon Do | `relaunch-and-two-gateways…` : `it.fails` « EC-60 », et l'essai de constats qui le précède | Coordinateur, Mariam ; Awa tranche |
| **EC-61** | Mineur | Fin de `npm run play` trompeuse : « Un service s'est arrêté » et code 1 après un arrêt voulu ; rien ne dit que PostgreSQL et Redis tournent encore ; un second lancement annonce « prêt » puis « tout est arrêté » à tort et vide les journaux du premier ; journaux écrasés à chaque lancement | `launcher.test.ts` : `it.fails` « EC-61 » | Coordinateur |
| **EC-62** | **Moyen** | `scripts/play.sh` force le mode développement et la simulation, puis applique les migrations, écrit les réglages de démonstration et lance les services sur **n'importe quels** `DATABASE_URL` et `REDIS_URL` trouvés dans le terminal. Avec les variables d'un vrai environnement : des mises d'argent fictif et des réglages de démonstration dans une vraie base, la configuration du jeu récrite dans un vrai Redis. **Lu dans le script, pas essayé sur un vrai environnement.** Les verrous de D-097 n'y peuvent rien : c'est le script qui tourne les deux clés | `launcher.test.ts` : `it.fails` « EC-62 » | Coordinateur |
| **EC-63** | Mineur (écritures comptables, aucun argent) | Un débit **refusé** par le portefeuille (`INSUFFICIENT_FUNDS`) laisse dans `wallet_tx` une annulation `SUCCEEDED` du montant de la mise, alors que rien n'a bougé. Qui additionne les lignes abouties trouve 1 000 F de trop par mise refusée (651 fois dans la simulation longue). Le statut `NOT_APPLICABLE` existe | `front-door…` : `it.fails` « EC-63 » | Mariam |

### 14.9 État des écarts au 2026-12-02 (soir)

| État | Écarts |
| --- | --- |
| **Fermés, confirmés par moi dans cette passe** | EC-56 ; **EC-36 à l'exécution** (deux passerelles ; client évincé qui revient) ; EC-57 pour la part de la passerelle (une mise sur une manche jamais annoncée ne part pas) |
| **Vérifiés pour la première fois par la vraie porte, sans écart** | EC-27 (joueur connecté, ou revenu dans la manche suivante : informé ; au-delà : C-3) ; EC-52, EC-53 (moteur arrêté en pleine manche, par la passerelle) ; EC-50 (d) **en simulation seulement** |
| **Toujours ouverts** | EC-21 (P-3) ; EC-57 côté service de mises ; EC-55 (§14.10) ; EC-50 (d) avec le vrai jeton ; EC-12 ; EC-51 ; EC-43 au contrat ; EC-30, EC-44, EC-25, EC-33, EC-34 pour l'archive servie au joueur : non vérifiés par la passerelle (J3-S2) |
| **Nouveaux** | EC-58, EC-59, EC-61, EC-63 (mineurs) ; **EC-60, EC-62** (moyens) |

### 14.10 Commandes de la racine, et stabilité (EC-55)

Arbre final, depuis la racine :

| Commande | Résultat |
| --- | --- |
| `npm run typecheck`, `npm run lint`, `npm run build` | Réussis |
| `npm test` | 137 fichiers, **2 953 réussis, 6 échecs attendus** (EC-43, EC-50 au contrat du portefeuille, EC-58, EC-59, EC-61, EC-62), 16 à faire. **Les 7 échecs de mon arrivée ont disparu** |
| `npm run test:integration` | **Code 0.** Passe parallèle : 38 fichiers, 381 réussis, 2 échecs attendus (EC-21, EC-57), 74 s. Seconde passe : 9 fichiers, 134 réussis, 2 échecs attendus (EC-60, EC-63), 546 s |

Mes quatre fichiers nouveaux sont tous en seconde passe (ils diffusent sur les vrais canaux Pub/Sub) : `front-door` (85 s), `front-door-simulation` (80 s), `simulation-locks` (42 s), `relaunch-and-two-gateways` (30 s). La seconde passe dure donc environ neuf minutes.

**EC-55 reste ouvert** : une seule exécution entière dans cette passe, verte. `front-door` a tourné sept fois de suite sans échec après mise au point, `simulation-locks` deux fois, les deux autres deux fois.

**Un piège du banc commun, trouvé à mes dépens.** Deux exécutions d'intégration **en même temps sur le même PostgreSQL** se détruisent : au démarrage, chacune supprime les bases d'essai « laissées par une exécution interrompue », donc celles de l'autre, qui tourne encore. Ma première simulation longue s'est figée ainsi (manche restée `CRASHED`, base disparue). Sans effet sur les agents qui ont chacun leur PostgreSQL ; à écrire dans `CONVENTIONS.md` §8 (Awa).

### 14.11 Avis

**La démonstration peut être montrée.** Par la vraie porte — jeton, WebSocket, passerelle, moteur, service de mises, portefeuille simulé, tous en processus — je n'ai pas réussi à faire perdre, gagner ou dupliquer un franc : 3 670 mises et 17 millions de francs de débits sur 300 manches, quinze redémarrages de service en pleine manche, 267 coupures et seconds écrans, et **0 F d'écart** sur douze comptes comptés cinq fois. Aucun des 38 jetons faux n'ouvre de session, le jeton ne se retrouve nulle part, aucun des 57 démarrages interdits n'aboutit, et l'écran du client affiche ce que le serveur a décidé.

**À dire au propriétaire du produit avant qu'il joue** : son solde repart de 5 000 000 F à chaque lancement (EC-60) ; le message de fin après Ctrl+C n'est pas une panne (EC-61) ; pour lire son solde, la commande affichée ne suffit pas (EC-59) ; ne pas lancer deux fois ; ne pas lancer avec les variables d'un autre environnement dans le terminal (EC-62).

**Ce qui manque avant de vraies mises** n'a pas changé de nature, et rien de ce que j'ai fait ici ne le lève : le **vrai jeton** de Bet360 et sa vérification (Q-13 ; tout ce que j'ai prouvé sur le jeton vaut pour le jeton simulé) ; **P-3** (EC-21 : un débit appliqué après son annulation) ; un jeton à usage unique ou une garantie de Bet360 (C-1) ; les limites du jeu, qui sont des valeurs de démonstration (D-038) ; le coffre des graines (aucun n'existe : le moteur ne démarre pas hors développement) ; les comptes Redis et l'authentification des flux (EC-30, J3-A1) ; la validation de la version 7 par Awa ; la reprise des écritures comptables (EC-63) ; les essais de charge et de longue durée (J5) ; et, pour le joueur, de quoi savoir ce qu'est devenue une mise après une absence (C-3).

## 15. Le client en images, dans Chrome, sur la pile réelle (J4-S1 ; 2026-12-03 et 04)

Branche `j4/seydou-s1`, après la refonte du client par Inès (scène en images du propriétaire, interface nuit et ambre ; protocole 7 et logique d'argent inchangés). Je n'ai modifié que `tests/`, ce document et mon entrée au journal. PostgreSQL 16.15 et Redis 7.0.15 locaux (ports 5443 et 6383), machine à 2 processeurs **sans carte graphique** (Chrome 153 sans écran, rendu WebGL par `llvmpipe`, logiciel), Node 22.

**Méthode.** Le client est servi par son propre serveur de développement (Vite), comme `npm run play` le sert ; moteur, service de mises et passerelle en processus, Bet360 simulé réel ; Chrome piloté par `playwright-core` (dépendance de développement du client, rien d'ajouté). **Toutes** les WebSocket de la page passent par l'essai, qui enregistre chaque trame dans les deux sens, peut couper le lien ou perdre une trame. L'essai joue **par l'écran** (champs, boutons, doigt sur téléphone) et relit l'écran ; il compare chaque valeur affichée aux trames reçues, au portefeuille (API et mémoire) et à la base (`bets`, `wallet_tx`), et chaque point d'arrêt à **mon propre oracle** (chaîne de graines et seconde implémentation du tirage). Rien n'est lu dans l'état interne de la page.

| Fichier | Contenu | Essais |
| --- | --- | --- |
| `tests/src/integration/client-screen.exclusive.integration.test.ts` | Points 1 et 2 : ce que l'écran affiche, ce que la page ne peut pas obtenir | 14, 120 s |
| `tests/src/integration/client-degraded.exclusive.integration.test.ts` | Point 3 (et le téléphone : EC-67, EC-68) | 14 dont 4 `it.fails`, 240 s |
| `tests/src/integration/browser.ts` | Banc : serveur du client, Chrome, trames, coupure, perte de trame, onglet caché ou gelé, images refusées ou lentes | — |
| `tests/browser/mobile-and-weight.mjs` | Points 4 et 5 contre `npm run play` (et le lot de production servi par `vite preview`) | 15 contrôles |
| `tests/browser/client-vs-server.mjs` | Ma première passe (J3-S1), rejouée contre `npm run play` | 24 contrôles |
| `tests/src/contracts/client-originality.test.ts`, `launcher.test.ts` | Point 5 dans ce que le client livre ; EC-66 | 4 + 1 `it.fails` |

### 15.1 L'écran dit ce que le serveur décide

Exécutions complètes vertes, après mise au point : `client-screen` deux fois, `client-degraded` trois fois (dont une, chacun, dans `npm run test:integration`). Chiffres de la dernière : `client-screen` 15 manches, Jon Do (par l'écran) 7 mises — 3 encaissées, 3 perdues, 1 annulée — 20 200 F débités, 21 470 F crédités, 2 000 F rendus ; Awa (par WebSocket, pour le fil et pour être volée) 2 mises, 4 000 F et 4 490 F. `client-degraded` 28 manches dont 1 invalidée, 8 mises de Jon Do (6 encaissées, 1 perdue, 1 remboursée), 23 500 F débités, 20 765 F crédités, 6 000 F rendus. **Écart entre l'écran, mes livres, le portefeuille (API et mémoire) et la base (`bets`, `wallet_tx`) : 0 F**, après chaque essai. S'y ajoutent 24 contrôles sur 24 de `client-vs-server.mjs` sur le vrai `npm run play`.

| Valeur affichée | Comparée à | Résultat |
| --- | --- | --- |
| Solde (en-tête) | `state.sync`, `bet.accepted`, `balance.updated`, portefeuille, base | Égal après chaque mouvement (débit, crédit, remboursement, annulation) |
| Gain **avant** encaissement (bouton « Encaisser », « ≈ … F ») | Gain payé | Marqué « ≈ » : c'est une estimation. Écart constaté −150 à −400 F (le moteur décide à la réception, 48 à 113 ms après le clic, la courbe a monté) |
| Gain **crédité** (« Encaissé à 1,58x : 7 900 F », « Encaissement automatique à 1,10x : 11 000 F », bulle « +11 000 F à 1,10x ») | `bet.cashed`, `bets.payout`, crédit `SUCCEEDED` de `wallet_tx` | Égal ; gain = mise × multiplicateur arrondi vers le bas ; multiplicateur < point d'arrêt |
| Multiplicateur d'arrêt | `round.crashed`, `rounds.crash_point`, **mon oracle** | Égal |
| Historique (pastilles) | Manches de la base, dans l'ordre, et oracle | Égal, « annulée » pour la manche invalidée |
| Fil « En direct » | `feed.bet`, `feed.cashout`, `bets` | Égal ; le joueur est nommé par un pseudonyme, jamais par son identifiant |
| Journal des manches invalidées | `voided.rounds`, base, oracle | « aurait fini à 10,52x · bascule du moteur · pendant la course » = base = oracle ; graine révélée → SHA-256 = empreinte annoncée |
| Page d'équité | Graine, empreinte, point d'arrêt ; `parameters.schedule` (marge, maximum, limites) ; compteur des invalidées | « Manche vérifiée » et 8 manches sur 8 « ✔ vérifiée » **quand le sel proposé est celui du moteur** ; une graine modifiée d'un chiffre échoue. **Sous `npm run play`, le sel proposé est faux : EC-66** |

**Le client n'envoie jamais de solde, de gain ni de multiplicateur.** Toutes les trames de toutes les connexions d'une session complète (ouverture, mises, encaissements manuel et automatique, annulation, équité) : `session.open` 1, `bet.place` 3, `bet.cashout` 1, `bet.cancel` 1, `parameters.request` 1, `voided.request` 1 ; chacune a **exactement** les champs du protocole ; aucune ne contient `balance`, `payout`, `multiplier`, `crashPoint`, `seed`, `playerId`, `player`, `kind`, `status`. Le jeton : jamais dans l'adresse, la page, un témoin ni le stockage ; un jeton neuf par connexion.

### 15.2 Ce que la page ne peut pas faire

| Attaque, depuis la page elle-même | Résultat |
| --- | --- |
| Récrire le DOM (solde 99 999 999, « Encaissé à 100,00x : 1 000 000 F »), écrire `balance`, `payout`, un faux jeton dans `localStorage` et `sessionStorage` | Aucun franc ne bouge ; le solde du serveur revient au message suivant. **Le jeu n'expose aucune variable globale** (0, comparé à un cadre vierge) |
| Trames forgées sur la WebSocket de la page : `bet.cashed` et `balance.updated` envoyés par le client, `bet.place` avec `balance`, `payout` ou `playerId`, emplacement 3, montant négatif, cible 1,00x | `INVALID_MESSAGE` à chacune, session conservée, 0 F |
| Dépasser les limites : 10¹² F, 99 F ; bouton forcé au-delà du maximum | `AMOUNT_ABOVE_MAX`, `AMOUNT_BELOW_MIN` ; le bouton est désactivé et forcé n'envoie rien |
| Miser hors fenêtre (pendant la course) | `BETTING_CLOSED` |
| **Rejouer un encaissement** (même demande trois fois, puis une demande neuve sur la mise encaissée) | **Un seul crédit** ; la demande neuve : `BET_NOT_ACTIVE`. Les rejeux du même `requestId` : **aucune réponse, puis `SERVICE_UNAVAILABLE`** au bout de 2 s alors que la mise est encaissée : **EC-64** |
| Encaisser ou annuler **la mise d'un autre** (identifiant connu) | `BET_NOT_FOUND` aux deux ; Awa encaisse la sienne avec le `requestId` du voleur ; aucune trame sur sa mise n'arrive à Jon |
| 60 `bet.place` d'un coup | 31 à 36 `RATE_LIMITED`, 0 mise prise, fermeture 4003 ; la page revient seule, solde = portefeuille |
| Seconde connexion ouverte depuis la page avec **son propre jeton** (déjà servi) | 4002 |
| …avec un jeton neuf | La page est évincée, l'écran le dit (« ouverte sur un autre appareil »), elle ne se reconnecte pas d'elle-même ; « Reprendre ici » évince l'intrus (4001) |

### 15.3 Conditions dégradées

| Situation | Ce que voit le joueur, et l'argent |
| --- | --- |
| **Coupure réseau** en pleine course, mise active | « Reconnexion… », de retour en **513 à 577 ms** avec un jeton neuf ; `state.sync` nomme la mise `ACTIVE` ; bouton « Encaisser » là ; encaissé 1,42x → 4 260 F = serveur ; solde = portefeuille |
| **Page rechargée** en pleine course, mise active | En ligne **440 à 492 ms** après le rechargement, bouton d'encaissement de la mise à **562 à 595 ms** ; encaissée au multiplicateur du serveur |
| **Éviction** par un second appareil (téléphone) en pleine course | Le premier écran : « Session ailleurs », ne bouge plus (aucune connexion en 3 s) ; le téléphone montre la mise du premier et l'encaisse (1,34x → 3 350 F) ; « Reprendre ici » évince le téléphone ; 0 F d'écart |
| **Manche invalidée** (moteur arrêté en pleine course) | Bandeau « Manche annulée — mises remboursées », panneau « Manche annulée : 6 000 F remboursés », pastille « annulée », ligne au journal des invalidées ; solde = avant la mise |
| `bet.cashed` **perdu** en route | Bouton « Encaissement… », puis « Encaissé à 1,23x : 6 150 F » dès `balance.updated` ; aucun message d'erreur ; argent juste. (Si `balance.updated` se perdait aussi, la page rejouerait et recevrait `SERVICE_UNAVAILABLE` : EC-64) |
| **Aucune image** (toutes refusées par le réseau) | En ligne en 0,6 à 1,1 s, une manche jouée, scène de repli dessinée ; 12 erreurs de console, toutes « échec de chargement » des fichiers refusés ; chiffres justes |
| **Images 8 s en retard** | Panneau de mise utilisable en **0,5 à 0,8 s**, avant toute image ; manche jouée ; 0 erreur |
| Onglet **caché** 2 s en course, ou pendant l'arrêt (8 s) | Au retour, le multiplicateur reprend sur la courbe du serveur : écart de **0 à 38 ms** de courbe, jamais au-dessus du point d'arrêt ; après une manche finie pendant l'absence, l'écran montre directement l'état courant |
| Onglet **gelé** 2 s en course (JavaScript arrêté) | Idem : 0 à 36 ms |
| Onglet **gelé pendant l'arrêt** (8 s) | Au réveil, la page dessine **la course d'une manche déjà finie** : **9,31x à 10,58x pendant 0,4 s** pour des manches arrêtées à 1,69x, 1,78x et 2,32x, avant de lire les trames qui attendaient : **EC-65**. Un joueur peut voir « Encaisser ≈ » un gain que la manche n'a jamais atteint ; le serveur refusera, l'argent reste juste |

Comment l'onglet est mis à l'arrière-plan : Chrome sans écran garde tout onglet « visible » et refuse de geler une page visible. « Caché » est donc imité (avant le code du jeu : `visibilityState` = `hidden`, aucune image d'animation, le reste continue) ; « gelé » arrête vraiment tout le JavaScript de la page (`Debugger.pause` du protocole de Chrome), comme un téléphone qui suspend un onglet.

### 15.4 Téléphone et performance

**360 × 740, tactile, deux points par pixel** (`mobile-and-weight.mjs`, contre `npm run play`) : rien de plus large que l'écran, aucun contrôle coupé (la bande d'historique défile d'elle-même), **chaque contrôle atteignable et touchable** (rien posé dessus) ; une manche jouée au doigt, solde et gain = portefeuille. Sur cette machine (2 processeurs) le jeu choisit seul le mode **« Allégé »** ; un toucher sur le bouton le change et il s'en souvient. Boutons « Miser » et « Encaisser » 322 × 54 px. **Sous 44 px : sept sortes de cibles, 17 à 40 selon le nombre de pastilles d'historique** (« Allégé » 57 × 30, pastilles d'historique 56 × 28, « Vérifier l'équité » 108 × 30, montants rapides 50 × 39, montant 104 × 43, cible automatique 84 × 34, interrupteur 322 × 34) : **EC-68**. **« argent fictif · 18+ » est masqué sur téléphone** : **EC-67**. Le fil « En direct » n'existe pas sous 900 px de large (choix de mise en page ; constat).

**Poids à la première ouverture** (cache vide, octets reçus) :

| Servi par | Qualité | Code et styles | Images | Total | Jouable après | Toutes les images après |
| --- | --- | --- | --- | --- | --- | --- |
| `npm run play` (serveur de développement, modules non regroupés) | pleine | 2,3 Mo (88 requêtes) | 3,26 Mo | 5,6 Mo | 0,6 s | 2,1 s |
| `npm run play` | allégée | 2,3 Mo | 0,85 Mo | 3,2 Mo | 0,9 s | 2,4 s |
| Lot de production (`vite preview`) | pleine | **50 Ko** | 3,26 Mo | 3,3 Mo | 0,47 s | 2,0 s |
| Lot de production | allégée | **50 Ko** | 0,85 Mo | 0,9 Mo | 0,35 s | 1,8 s |
| Lot de production, **3G lente** (2 s de latence, 50 Ko/s) | pleine ou allégée | 50 Ko | — | — | **9,9 s** | calcul : ~65 s en pleine, ~17 s en allégée |

SPEC §9 (« < 1 Mo au premier chargement, jouable en 3G ») : **tenu par le lot de production** (50 Ko de code ; jouable en 9,9 s sous 3G lente, première image peinte à 4,2 s), images à part comme l'a décidé le propriétaire. Ce que le propriétaire montrera avec `npm run play` pèse 2,3 Mo de code : c'est le serveur de développement, sans conséquence sur une machine locale.

**Coût d'une image et mémoire** (Chrome sans tête, **rendu logiciel** `llvmpipe`, 2 processeurs, début de course ; fil principal seulement) :

| Cas | Images par seconde | Fil principal | Soit par image | Tas JS | Mémoire du processus de la page |
| --- | --- | --- | --- | --- | --- |
| Bureau 1280 × 800, pleine | 60 | 188 à 207 ms/s | ~3,3 ms | 5 Mio | **635 à 676 Mio** |
| Téléphone 360 × 740 ×2, pleine | 60 | 173 à 181 ms/s | ~3 ms | 5 Mio | 453 à 678 Mio |
| Téléphone 360 × 740 ×2, allégée (30 images/s dessinées) | 60 (30 dessinées) | 44 ms/s | ~1,5 ms | 5 Mio | **212 à 216 Mio** |

**Ce que valent ces chiffres.** Sans carte graphique, le canevas est tramé par le processeur, en partie hors du fil principal (non compté ici) : les millisecondes disent **l'ordre de grandeur et le rapport entre les modes** (pleine ≈ 2 fois l'allégée), pas ce que fera un téléphone, qui a un processeur plus lent mais un GPU. La mémoire est celle du processus de rendu **tout compris** ; les images décodées pèsent à elles seules **116 Mio en pleine** (planches de 3 000 à 6 500 px de large : chute du coureur 28,8 Mio, départ du bison 18,6, course 17,6, galop 16,5, sol 10,1) et **28 Mio en allégée**. Sur un téléphone d'entrée de gamme, la qualité pleine est lourde : le choix automatique de l'allégé (≤ 2 processeurs ou mouvement réduit) est le bon garde-fou ; il ne regarde pas la mémoire. Aucun vrai téléphone essayé.

### 15.5 Originalité

- **Textes et ressources** (`client-originality.test.ts`) : aucun nom de jeu ou d'opérateur tiers (Aviator, Spribe, JetX, Spaceman, Lucky Jet, 1xBet, Betclic…) dans la page, le code livré, les styles ni les noms des fichiers d'art ; la scène **n'écrit aucun texte sur le canevas** (ni graduation ni étiquette d'axe) ; aucun rouge saturé en fond.
- **Images de la course** (bureau et téléphone, regardées et comptées) : **0 % de pixels rouges saturés**, ambre 0,05 à 0,16 % ; une plaine de nuit, un bison, un coureur casqué, le multiplicateur en grand ; **ni courbe, ni axes, ni fond à rayons**, rien qui reprenne la signature visuelle d'Aviator.
- **Avertissements** : « Jeu de démonstration · argent fictif · 18+ » au pied de la page sur ordinateur ; **absent sur téléphone (EC-67)**. « Bet360 · démonstration » dans l'en-tête ; « Cavale » reste un nom provisoire (Q-7).

### 15.6 `npm run play`, tel que l'utilisateur le lance

Sur mes ports (`CLIENT_PORT=5373 GATEWAY_PORT=8180 BETS_PORT=8181 WALLET_CONNECTOR_PORT=8182`, ma base et mon Redis) : **« Le jeu est prêt » en 30,2 s** (construction incrémentale, base démarrée), **39,3 s** juste après un redémarrage de la machine. **Jouable** : 24 contrôles sur 24 de `client-vs-server.mjs` (solde, gains automatique et manuel, coupures, jeton), une manche au doigt sur téléphone, aucune erreur de console. **Arrêt** par Ctrl+C (signal au groupe) : « Arrêt… Tout est arrêté. » en **1,5 s**, aucun processus restant, les quatre ports fermés. EC-61 et EC-62 corrigés par le coordinateur : **confirmés**. EC-59 confirmé pour les ports par défaut ; avec d'autres ports, la commande de solde affichée ne les reprend pas (constat, sans conséquence pour le propriétaire). **EC-66** vu ici.

**Incident de banc** : par deux fois pendant cette passe, la machine elle-même a redémarré (durée de fonctionnement remise à zéro), tuant PostgreSQL, Redis et `npm run play` sans un mot dans leurs journaux. Rien n'indique une cause dans le jeu ; chaque essai a été refait après.

### 15.7 Écarts nouveaux

| N° | Gravité | Constat | Reproduction | Propriétaire |
| --- | --- | --- | --- | --- |
| **EC-64** | Mineur (aucun argent) | Un `bet.cashout` **rejoué avec le même `requestId` après sa décision** ne reçoit aucune réponse du moteur (`round-machine.ts` : la réponse `DECIDED` n'est pas renvoyée, contrairement à son propre commentaire « gets the answer it got the first time »), et la passerelle répond au bout de 2 s `SERVICE_UNAVAILABLE` — « issue inconnue, rejouez » — alors que la mise est encaissée. Un client qui a perdu `bet.cashed` (et `balance.updated`) rejoue en boucle jusqu'à la fin de la manche | `client-degraded…` : `it.fails` « EC-64 » ; vu aussi depuis la page (`client-screen`) | Koffi (moteur), Yao (passerelle) |
| **EC-65** | Moyen (affichage ; argent juste) | Onglet **gelé pendant l'arrêt** d'une manche : au réveil la page dessine la course d'une manche finie, 9,31x à 10,58x pendant 0,4 s pour un arrêt à 1,69x à 2,32x, avant de lire les trames en attente ; le bouton « Encaisser ≈ » suit. Source de contestation (« j'ai vu 10x ») | `client-degraded…` : `it.fails` « EC-65 » (trois essais) | Inès |
| **EC-66** | **Moyen (démonstration)** | Sous `npm run play`, la page d'équité propose le sel `shivala-test-public-salt-v1` alors que le moteur reçoit `dev-public-salt-not-for-production` : **toutes les manches « ✘ échec », « Échec de la vérification » en rouge**. Le lanceur ne donne pas `VITE_PUBLIC_SALT` au client. Avec le bon sel, tout se vérifie | `launcher.test.ts` : `it.fails` « EC-66 » ; dans Chrome sur `npm run play` | Coordinateur (lanceur), Inès (valeur par défaut) |
| **EC-67** | Moyen (conformité) | Sur téléphone (≤ 560 px), « Jeu de démonstration · argent fictif · 18+ » est **masqué** (`.foot span:first-child { display: none }`) : aucun avertissement à l'écran | `client-degraded…` : `it.fails` « EC-67 » | Inès |
| **EC-68** | Mineur (ergonomie) | Sur téléphone, 17 à 40 cibles tactiles sous 44 px, de sept sortes (« Allégé », historique, « Vérifier l'équité », montants rapides, montant, cible automatique, interrupteur) | `client-degraded…` : `it.fails` « EC-68 » ; `mobile-and-weight.mjs` | Inès |

### 15.8 Commandes de la racine

| Commande | Résultat |
| --- | --- |
| `npm run typecheck`, `npm run lint`, `npm run build` | Réussis |
| `npm test` | 140 fichiers, **2 996 réussis, 4 échecs attendus** (EC-43, EC-50, EC-58, EC-66), 16 à faire |
| `npm run test:integration` | **Code 0.** Passe parallèle : 38 fichiers, 381 réussis, 2 échecs attendus (EC-21, EC-57), 66 s. Seconde passe : 11 fichiers, 156 réussis, 6 échecs attendus (EC-60, EC-63, EC-64, EC-65, EC-67, EC-68), 1 109 s |

Mes deux fichiers nouveaux sont en seconde passe (ils diffusent sur les vrais canaux) : la seconde passe dure maintenant **18 minutes**. Entiers et verts : `client-screen` deux fois, `client-degraded` trois fois, après mise au point (EC-55 reste ouvert).

**Non fait** : aucun vrai téléphone, aucun autre navigateur que Chrome ; le coût d'une image aux paliers 10x et 100x (mesuré au début de la course seulement) ; une longue séance (fuite de mémoire) ; l'inspection du lot livré pour le secret du point d'arrêt (code, cadence) demandée par la fiche J4-S1 — seules les trames l'ont été ; un réseau réellement dégradé (pertes de paquets) au-delà de la 3G simulée.

### 15.9 Avis

**Le jeu peut être montré, et l'argent y est juste** : dans toutes les situations essayées — coupure, rechargement, éviction, manche invalidée, trame perdue, images absentes, onglet caché ou gelé, attaques depuis la page — l'écran a fini sur le solde et le gain que le serveur a décidés, 0 F d'écart. **Avant de le montrer, corriger EC-66** (une ligne du lanceur) : sinon le bouton « Vérifier l'équité » affiche « échec » partout. **Sur téléphone**, EC-67 (pas d'avertissement « argent fictif · 18+ ») et EC-68 (petites cibles) gêneront ; EC-65 seulement après un passage en arrière-plan ; EC-64 seulement si deux messages se perdent.
