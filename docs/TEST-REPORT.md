# Rapport de tests et écarts ouverts

Auteur : Seydou (tests et sécurité, indépendant des développeurs). Référence : [`SPEC.md`](SPEC.md) §8 (règles critiques) et §9 (tests à passer avant mise en ligne).

Règle de ce document : une ligne n'est marquée « prouvé » que si le test cité a été **exécuté** et a réussi sur le code intégré. Une case vide veut dire « aucune preuve à ce jour ».

Dernière mise à jour : 2026-11-28 (J1-S2 : vérification des contrats — §1, §4.5, §4.6, §5, §6 ; J1-S1 et J1-S3 : §2, §3).

## 1. Matrice « règle critique → test qui la prouve »

Statuts : *vide* = aucun test ; **contrat** = les éléments de contrat sans lesquels la règle ne pourrait pas être appliquée existent et sont contrôlés par un test exécuté (J1-S2), **mais l'application de la règle n'est pas prouvée** (aucun service n'existe) ; **en cours** = test écrit, preuve incomplète ; **prouvé** = test exécuté et réussi sur le code intégré.

Les tests de contrat cités sont dans `tests/src/contracts/` et s'exécutent par `npm test`.

### 1.1 Règles critiques (SPEC §8)

| N° | Règle (SPEC §8) | Ce qui est contrôlé à ce jour | Statut | Reste à prouver |
| --- | --- | --- | --- | --- |
| E-1 | Le multiplicateur d'un encaissement manuel est celui calculé à l'heure de réception par le serveur | `spec-coverage.test.ts` « E-1 » : `bet.cashout` ne porte que `betId` et `requestId` ; la commande au moteur ne porte aucune heure opposable ; `idempotency.test.ts` : un message client refuse tout champ `multiplier`, `payout`, heure | **contrat** | J2-S1, J3-S1 |
| E-2 | Une demande d'encaissement reçue après l'instant d'arrêt est refusée | « E-2 » : code `CASHOUT_TOO_LATE`, message `bet.cashout_rejected` | **contrat** | J2-S1, J3-S1 |
| E-3 | L'encaissement automatique est exécuté par le serveur au multiplicateur exact demandé | « E-3 » : la cible va du client au moteur (`autoCashout` → `autoCashoutCents` → `bets.bet_placed`), nature `AUTO` ; cible < 1,01x refusée | **contrat** | J2-S1, J2-S2 |
| E-4 | Un joueur déconnecté garde ses mises actives | « E-4 » : aucun contrat de mise ne porte de session ni de connexion | **contrat** | J3-S1 |
| P-1 | Moteur en panne pendant `RUNNING` : manche invalidée, encaissements confirmés acquis, mises actives remboursées | « P-1, P-2 » : `engine.round_voided`, transitions `ACTIVE → REFUNDED` avec annulation, `CASHED` définitif. Réserves : EC-22, EC-32 | **contrat** | J5-S2 |
| P-2 | Moteur en panne pendant `BETTING` : toutes les mises remboursées | idem : `PENDING → REFUNDED` et `ACTIVE → REFUNDED` | **contrat** | J5-S2 |
| P-3 | La graine d'une manche invalidée est révélée quand même | « P-3 » : `seed` dans `engine.round_voided` et `round.voided` | **contrat** | J5-S2 |
| L-1 | Mise minimale et maximale par mise | « L-1 » : clés `minBet`, `maxBet`, codes de refus. Le client ne reçoit pas ces bornes (EC-35) | **contrat** | J2-S1 |
| L-2 | Gain maximal par mise : encaissement d'office quand `amount × multiplicateur` atteint le plafond | « L-2 » : `maxPayoutPerBet`, `forcedCashoutCents`, nature `MAX_PAYOUT` | **contrat** | J2-S1 |
| L-3 | Multiplicateur maximal : la manche s'arrête d'office | « L-3 » : `maxMultiplierCents` (publié, D-039), nature `MAX_MULTIPLIER` | **contrat** | J2-S1, J2-S2 |
| L-4 | Plafond par manche : au-delà, nouvelles mises refusées | « L-4 » : `maxRoundExposure`, `ROUND_EXPOSURE_EXCEEDED`. Réserve : EC-40 (aucun arbitre unique du plafond) | **contrat** | J2-S1 |
| A-1 | Un compte, une session active | « A-1 » : `session.replaced`, `SESSION_REPLACED`, fermeture 4001. **Rien entre instances de passerelle : EC-36** | **contrat**, partiel | J3-S2 |
| A-2 | Limite de demandes par seconde | « A-2 » : `requestsPerSecondLimit`, `RATE_LIMITED` | **contrat** | J3-S2 |
| A-3 | Détection des encaissements systématiques juste avant l'arrêt | « A-3 » : les deux instants nécessaires existent (`elapsedMs` de la décision et de l'arrêt) | **contrat** | J5-S5 |

### 1.2 Tests à passer avant mise en ligne (SPEC §9)

| N° | Test exigé (SPEC §9) | Test qui le prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| T-1 | Simulation de 10 millions de manches : RTP mesuré conforme à la marge | `npm run simulate -w @shivala/simulation -- --source fairness --cross-check` (§3 : 2 × 1 million de manches sur `@shivala/fairness`, conformes ; les 10 millions restent à faire) | **en cours** | J5-S1 |
| T-2 | Seconde implémentation indépendante du tirage, résultats identiques | `tests/src/fairness/comparison.test.ts` (21 tests, exécutés par `npm test` ; §2.4 : 0 écart) ; `tools/simulation` avec `--cross-check` (§3 : 0 écart sur 2 000 000 de manches) | **prouvé** | J1-S1 |
| T-3 | Rejeu en double de chaque demande d'argent : aucun double mouvement | `idempotency.test.ts` : chaque demande d'argent porte une clé obligatoire aux trois niveaux (client, interne, portefeuille), sauf `bet.cancel` (EC-28) ; un `txId` est lié à sa mise ; aucun chemin de la table des transitions ne donne deux mouvements après le débit. **Aucun rejeu réel** | **contrat** | J2-S1 |
| T-4 | Coupure du moteur à chaque état : remboursements conformes | | | J5-S2 |
| T-5 | Portefeuille indisponible ou lent : aucune mise sans débit, aucun gain perdu | `wallet-contract.test.ts` : issue inconnue distincte du succès et de l'échec ; réponse non conforme jamais prise pour un succès. Trois défauts de contrat sur ce point : EC-21, EC-31, EC-39 | **contrat**, avec écarts | J5-S3 |
| T-6 | Charge à trois fois le pic, réseau mobile dégradé | | | J5-S4 |
| T-7 | Rapprochement quotidien `wallet_tx` / portefeuille | Aucun : le moyen d'obtenir les mouvements du portefeuille n'est pas défini (`WALLET-API.md` §9, question P-9) | | J5-S3 |

### 1.3 Exigences de sécurité vérifiables (SPEC §9, §4)

| N° | Exigence | Test qui la prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| S-1 | Le client ne reçoit jamais le point d'arrêt avant l'arrêt | `secrecy.test.ts` (30 tests) : prouvé **sur les schémas** (§5.2). Ce qu'un schéma ne peut pas prouver (EC-25, EC-26) est couvert par l'oracle d'exécution `secrecy-monitor.ts`, essayé sur des séquences écrites à la main (12 tests) ; **aucun serveur réel observé** | **en cours** | J2-S1, J3-S2, J4-S1 |
| S-2 | Chaque manche se revérifie : SHA-256 de la graine révélée = graine précédente, et le calcul redonne le point d'arrêt | Bibliothèque : `comparison.test.ts` (§2.4). Contrat : `draw-parameters.test.ts` — la marge et le multiplicateur maximal de la manche sont publiés en entiers (D-039), et un point d'arrêt tiré avec d'autres paramètres que ceux publiés est détecté par `verifyRound`. **Pas de bout en bout** : aucune manche réelle ; EC-20 et EC-34 ouverts | **en cours** | J2-S1, J4-S1 |
| S-3 | Séparation des droits entre configuration et chaîne de graines | | | J5-S5 |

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
| EC-19 (`FAIRNESS.md` en retard sur les décisions) | **ouvert, étendu** | Quatre points, chacun fixé par un test `it.fails` de `documents.test.ts` : §2 ne dit pas que la marge et le multiplicateur maximal **de la manche** sont dans `round.betting` (D-039) ; §2 ne cite que `round.crashed` comme lieu de révélation (une manche invalidée révèle sa graine dans `round.voided`) ; §6.1 décrit une configuration `houseEdge` = 0,03 que D-040 a supprimée ; §10 présente R-2 et R-4 comme à venir (D-020, D-022). En plus : en-tête « SPEC §4, qui fait foi » contre D-040 | mineur | Koffi |
| EC-20 (« manche vérifiée » sans point d'arrêt comparé) | **ouvert** | Re-vérifié aujourd'hui : `verify-round` sans `--crash-point`, avec `--house-edge-bps 500` au lieu de 300, affiche « Résultat : manche vérifiée » et sort avec le code 0. Fixé par un test (`draw-parameters.test.ts`, « EC-20 ») | avant mise en ligne (outil et page J4-I5) | Koffi, Inès |

Bilan EC-01 à EC-20 : **16 clos** ; **ouverts : EC-12, EC-19, EC-20** ; EC-04 clos pour le calcul et pour la forme (D-041), son reste (quel événement fixe le sel) est EC-12.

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

## 5. Vérification des contrats (J1-S2)

Faite le 2026-11-28 sur la branche où tout le jalon 1 est intégré. Les tests sont dans `tests/src/contracts/` ; ils importent `@shivala/protocol`, `@shivala/wallet-connector` et `@shivala/fairness` par leur nom public, comme le ferait n'importe quel autre espace de travail, et lisent les tableaux de `docs/SPEC.md` eux-mêmes (un message ajouté à SPEC §5 y apparaît sans retouche du test). Je n'ai repris aucun test des auteurs. J'avais lu le début du test de secret de Yao avant d'écrire le mien : la liste des champs relus, les mots surveillés, les noms et valeurs plantés et le classement des messages sont les miens.

| Fichier | Objet | Tests réussis | Écarts attendus (`it.fails`) | À faire (`it.todo`) |
| --- | --- | --- | --- | --- |
| `spec-coverage.test.ts` | SPEC §5, §6, §3, §7, §8 contre les contrats exportés | 55 | 1 | — |
| `secrecy.test.ts` | Secret du point d'arrêt sur les schémas, clients et internes | 27 | 3 | — |
| `secrecy-monitor.test.ts` | Oracle d'exécution `secrecy-monitor.ts` sur des séquences écrites à la main | 12 | — | — |
| `idempotency.test.ts` | Clés d'idempotence, usurpation, lien `txId` ↔ mise | 20 | 2 | — |
| `draw-parameters.test.ts` | D-039 | 18 | — | 1 |
| `wallet-contract.test.ts` | Signature recalculée indépendamment, réponses, cas d'argent | 13 | 4 | 4 |
| `event-order.test.ts` | Modèle de la règle de tolérance au désordre (EC-22) | 5 | 1 | — |
| `documents.test.ts` | `PROTOCOL.md`, `WALLET-API.md`, `FAIRNESS.md` contre le code et les décisions | 6 | 6 | — |
| **Total** | | **156** | **17** | **5** |

Contrôle des écarts attendus : j'ai exécuté une fois les 17 tests `it.fails` comme des tests ordinaires ; chacun échoue sur l'assertion voulue, pour la raison décrite au §4.6 (aucun n'échoue par une erreur du test).

### 5.1 Chaque message de SPEC §5 et chaque appel de SPEC §6 a un schéma exporté — prouvé

- Les **12 messages** du tableau de SPEC §5 sont dans le catalogue de leur sens (`CLIENT_MESSAGE_CATALOG`, `SERVER_MESSAGE_CATALOG`), marqués `inSpec`, avec chacun des champs que SPEC §5 nomme ; aucun message ne se dit « de la spécification » sans y être. Le battement « heure serveur » de SPEC §5 a son message (`sync.heartbeat`).
- Les catalogues listent **exactement** les messages que les unions `clientMessageSchema` et `serverMessageSchema` acceptent (3 et 17), et le catalogue interne exactement les 15 messages durables : aucun message n'existe hors catalogue, donc hors des contrôles ci-dessous.
- Les **5 appels** de SPEC §6 ont méthode, chemin, schéma de requête, schéma de réponse, délai et exemples ; le contrat n'en définit aucun autre ; `WalletClient` a une méthode par appel (contrôle à la compilation).
- Pour chaque règle de SPEC §8, les éléments de contrat nécessaires existent (matrice §1.1). Deux réserves : EC-36 (A-1 entre passerelles), EC-40 (L-4 sans arbitre).

### 5.2 Secret du point d'arrêt

**Prouvé sur les schémas** (trois angles indépendants, `secrecy.test.ts`) :

1. *Structure.* Les 13 messages serveur → client qui peuvent partir pendant `BETTING` ou `RUNNING`, plus `state.sync` dans ses formes « pas de manche », `BETTING` et `RUNNING`, portent exactement **86 champs**, à toute profondeur, que j'ai relus un par un (liste figée dans le test : un champ ajouté fait échouer le test tant qu'il n'a pas été relu). Aucun objet lâche, aucun champ facultatif, aucune valeur opaque.
2. *Noms.* Aucun nom de champ ne désigne l'issue ou ce dont on la déduirait (29 mots surveillés : arrêt, graine, tirage, durée, fin, reste, suivant, indice…) ; seul `seedHash`, public, ressort. Le filtre est lui-même testé sur des déguisements (`bustAt`, `nextSeedHash`, `endsAt`, `durationMs`…).
3. *Boîte noire.* Un champ interdit planté sous **29 noms** et **5 formes de valeur**, dans **chaque objet à chaque profondeur** de chaque exemple valide, est refusé : 1 885 messages forgés pour les 13 messages, 1 015 pour `state.sync` en cours de manche (racine, `round`, chaque élément de `bets`), et davantage encore à travers l'enveloppe de diffusion (l'enveloppe et l'audience sont visées aussi) ; 0 accepté. Une manche `BETTING` ou `RUNNING` ne peut pas emprunter les champs des formes `CRASHED` et `SETTLED`.

Même contrôle **à l'intérieur** : les 13 événements et commandes qui précèdent la fin d'une manche, les formes `BETTING` et `RUNNING` de `PublicRoundSnapshot` (ce que lit la passerelle), le curseur de chaîne, l'instantané de configuration et les six requêtes et réponses de l'API interne. 0 champ pour l'issue, 0 forgé accepté.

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

**Ce qu'un schéma ne peut pas prouver** (EC-25, EC-26) : que le serveur ne met jamais la graine courante dans un champ qui a la bonne forme, ne liste jamais la manche en cours dans l'historique, n'envoie jamais un `state.sync` de forme `CRASHED` pour une manche qui court. Pour cela j'ai écrit un oracle d'exécution, `tests/src/contracts/secrecy-monitor.ts` (exporté par `@shivala/tests`) : il prend les messages reçus par un client, avec leur heure, et rend les violations. Essayé sur 4 séquences honnêtes (aucune alerte, y compris un joueur qui arrive en cours de manche et un croisement légitime de quelques millisecondes) et 8 séquences fautives, **toutes valides pour les schémas**, toutes détectées. Il n'a observé aucun serveur réel.

### 5.3 Identifiant d'idempotence obligatoire — prouvé, une exception

- `bet.place` et `bet.cashout` : `requestId` obligatoire (omis, `null`, vide, mal formé, trop long : refusé). **`bet.cancel` n'en a pas** : sa seule clé est `betId`, obligatoire (EC-28).
- Interne : `requestId` et `playerId` obligatoires pour placer ; `betId` et `playerId` pour annuler ; `requestId`, `betId`, `playerId` dans la commande d'encaissement ; `eventId` obligatoire dans les 13 événements liés à une manche (l'événement de configuration est idempotent par `configVersion`).
- Portefeuille : `txId` obligatoire pour `debit`, `credit`, `rollback` ; un `txId` qui n'est pas celui dérivé de la mise est refusé **avant envoi** ; un `rollback` ne peut désigner que le débit de la même mise. Dérivation déterministe, injective, relisible.
- Table des transitions : après le débit, aucun chemin ne produit plus d'un mouvement (crédit **ou** annulation), et un crédit ne naît que d'une mise `ACTIVE`.
- Usurpation : aucun message client ne peut nommer un joueur, ni porter un multiplicateur, un gain ou une heure.

### 5.4 D-039 — mise en œuvre dans les contrats : prouvé ; « valeur publiée = valeur du tirage » : non garanti

- `round.betting`, `state.sync` (4 formes), `history.rounds`, `PublicRoundSnapshot` (4 formes), `engine.round_opened.config` : les deux champs sont **obligatoires et entiers** (0 à 9 999 points de base ; au moins 101 centièmes). Refusés : 0,03 ; 300,5 ; texte ; `null` ; omission ; 10 000 ; anciens noms (`houseEdge`, `maxMultiplier`).
- Mêmes noms et mêmes unités que `@shivala/fairness` : les valeurs de l'exemple passent telles quelles à `computeCrashPoint` et donnent le résultat de l'oracle.
- **Le contrat ne garantit pas que la valeur publiée est celle utilisée pour le tirage** : c'est une intention (D-039, `ARCHITECTURE.md` §5.6), invérifiable tant que le moteur n'existe pas, et qu'un contrat de messages ne peut de toute façon pas garantir. Démontré : une manche publiée à 3 % et tirée à 9 % passe tous les schémas. Ce que le contrat **rend possible** : tout joueur détecte cet écart après la révélation, en recalculant avec les valeurs publiées (démontré avec `verifyRound`). Suivi : EC-34 (preuve à l'exécution, J2-S1), EC-20 (l'outil doit comparer), EC-33 (préavis).

### 5.5 Contrat portefeuille

- Signature : recalculée ici à partir du seul texte de `WALLET-API.md` §7.2 (sept lignes, HMAC-SHA256), sans code du connecteur : identique à celle du connecteur pour un `POST` avec corps et un `GET` avec paramètre encodé. Une signature faite de mon côté est acceptée par `verifyWalletSignature` ; 12 altérations (montant, ordre des champs du JSON, chemin `/debit` → `/credit`, méthode, nonce, horodatage, clé…) sont refusées ; fenêtre de ± 30 s exacte à la milliseconde. L'exemple du §7.5 est juste (159 octets, empreinte recalculée). Clé de test tirée au hasard à chaque exécution.
- Réponses : strictes ; un champ inconnu, un champ manquant, un `outcome` approchant (`ok`, `SUCCESS`, `true`) ou un code de refus d'un autre appel ne sont jamais lus comme un succès. `UNKNOWN` n'est ni un succès ni un échec.
- Écarts : EC-21, EC-31, EC-37, EC-39, EC-23.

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

Aucune contradiction trouvée entre `WALLET-API.md` et SPEC §6 au-delà des précisions que Mariam a elle-même listées (refus en `200`, `balance` dans les réponses, `rollback` avec son propre `txId`, codes propres) : elles complètent la spécification, elles ne la contredisent pas. Aucune entre `PROTOCOL.md` et les schémas : les 22 exemples JSON, le tableau d'ensemble et les trois listes de codes sont conformes au code (`documents.test.ts`).

### 6.2 Règles de SPEC §8 qu'aucun contrat ne permet d'appliquer

Toutes les règles sont **exprimables** (§1.1). Deux ne sont applicables qu'en partie : « un compte, une session » dès qu'il y a plus d'une passerelle (EC-36) ; le plafond par manche, faute d'arbitre unique (EC-40). Hors SPEC §8 mais du même ordre : les « limites » du joueur de SPEC §6 sont un objet que personne ne lit (R-9, P-1) ; le rapprochement quotidien n'a pas de source (P-9) ; les mesures de SPEC §9 (exposition, RTP glissant) n'ont pas de contrat (J3).

### 6.3 Cas d'argent : le chemin est-il défini ?

| Cas | Chemin | Verdict |
| --- | --- | --- |
| Portefeuille muet pendant un débit, mises encore ouvertes | Rejeu du même `txId` (`WALLET-API.md` §8.2) | Défini |
| Débit sans issue à la fermeture des mises | Mise refusée, `rollback` rejoué (D-035, transition `DEBIT_UNRESOLVED_AT_CLOSE`) | Défini côté jeu ; **non défini côté portefeuille : EC-21** |
| Portefeuille muet pendant un crédit | Manche `SETTLED` dès l'enregistrement (D-025), crédit rejoué jusqu'au succès, alerte | Défini ; sans issue si le crédit est refusé ou sa réponse illisible : EC-39 |
| Portefeuille muet pendant une annulation | Rejeu jusqu'à réponse | Défini ; refus `DEBIT_NOT_FOUND` : P-3 (EC-21) |
| Double clic sur miser, même `requestId` | Même réponse, un seul débit | Défini |
| Double clic sur miser, deux `requestId`, même emplacement | `SLOT_TAKEN` (unicité en base) | Défini ; après un refus ou une annulation : **EC-24** |
| Double clic sur encaisser | Même `requestId` : même décision (D-036). Autre `requestId` : `BET_NOT_ACTIVE`, la première décision reste | Défini |
| Double clic sur annuler | Pas de `requestId` | Réponse au rejeu non définie : EC-28 |
| Reconnexion pendant un encaissement, demande déjà dans le flux | La commande est traitée même si le joueur est parti (E-4) ; `bet.cashed` va à la session courante ; `state.sync` montre la mise `CASHED` tant que la manche n'est pas close | Défini pendant la manche ; **après la fin de la manche, ou si `bet.cashed` est perdu : EC-27** |
| Reconnexion pendant un encaissement, demande non partie | Le client rejoue avec le même `requestId` | Défini |
| Annulation en toute fin de fenêtre | Le moteur confirme ou refuse ; le débit n'est annulé qu'après confirmation (D-035 point 3) : jamais « annulée et jouée » | Défini, sous réserve de EC-22 |
| Annulation demandée, moteur tombé | Manche invalidée : `ACTIVE → REFUNDED` | Défini |
| Encaissement décidé, moteur tombé avant l'arrêt | La décision est dans le flux durable avant l'invalidation : acquise | Défini, sous réserve de EC-22 et EC-32 |
| Joueur bloqué entre débit et crédit | Crédit toujours accepté (`WALLET-API.md` §3.4) | Défini ; à confirmer par le portefeuille (P-10) |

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

- **Aucun service n'existe** : tout ce chapitre porte sur des schémas, des tables et des documents. Aucune règle de SPEC §8 n'est prouvée en exécution ; « contrat » dans la matrice ne veut pas dire « appliqué ».
- L'oracle `secrecy-monitor.ts` n'a jamais observé un serveur réel. Les journaux, les clés Redis hors contrat, les mesures et le client ne sont pas contrôlés (J2-S1, J3-S2, J4-S1).
- Le modèle de `event-order.test.ts` exécute une règle **écrite**, pas du code : il montre que la règle est dangereuse, pas ce que fera J2-M4.
- La signature n'a été confrontée qu'à mon recalcul et au connecteur, jamais au portefeuille Bet360 ; aucun échange HTTP n'a eu lieu.
- Cinq tests sont posés en `it.todo` : tirage avec la configuration publiée (J2-S1) ; délai dépassé au débit à la fermeture (J2-S1, J5-S3) ; double clic (J2-S1) ; reconnexion pendant un encaissement (J3-S1) ; annulation en fin de fenêtre (J2-S1).
- `tests/package.json` déclare maintenant `@shivala/protocol`, `@shivala/wallet-connector` et `valibot` ; je n'ai pas le droit de toucher `package-lock.json`. `npm ci` réussit sans changement (vérifié) ; un `npm install` par Awa le mettra à jour mécaniquement.
- Reste de J1-S1 / J1-S3, inchangé : simulation de **10 millions** de manches non lancée (2 × 1 000 000 faits) ; le programme de `FAIRNESS.md` §5.2 n'a tourné que sous Node, pas dans un navigateur ; les chiffres de `FAIRNESS.md` §4, §7 et §8 n'ont pas été remesurés ; `nodeHashProvider` n'a pas été comparé à l'oracle ; marges qui ne sont pas un nombre entier de points de base : non comparables.
