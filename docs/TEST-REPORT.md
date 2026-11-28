# Rapport de tests et écarts ouverts

Auteur : Seydou (tests et sécurité, indépendant des développeurs). Référence : [`SPEC.md`](SPEC.md) §8 (règles critiques) et §9 (tests à passer avant mise en ligne).

Règle de ce document : une ligne n'est marquée « prouvé » que si le test cité a été **exécuté** et a réussi sur le code intégré. Une case vide veut dire « aucune preuve à ce jour ».

Dernière mise à jour : 2026-11-28 (J1-S1 : comparaison exécutée contre `@shivala/fairness` intégré ; J1-S3 : simulation avec les deux sources). J1-S2 n'est pas commencée.

## 1. Matrice « règle critique → test qui la prouve »

Statuts : *vide* = aucun test ; **en cours** = test écrit mais preuve incomplète ; **prouvé** = test exécuté et réussi sur le code intégré.

### 1.1 Règles critiques (SPEC §8)

| N° | Règle (SPEC §8) | Test qui la prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| E-1 | Le multiplicateur d'un encaissement manuel est celui calculé à l'heure de réception par le serveur | | | J2-S1, J3-S1 |
| E-2 | Une demande d'encaissement reçue après l'instant d'arrêt est refusée | | | J2-S1, J3-S1 |
| E-3 | L'encaissement automatique est exécuté par le serveur au multiplicateur exact demandé | | | J2-S1, J2-S2 |
| E-4 | Un joueur déconnecté garde ses mises actives | | | J3-S1 |
| P-1 | Moteur en panne pendant `RUNNING` : manche invalidée, encaissements confirmés acquis, mises actives remboursées | | | J5-S2 |
| P-2 | Moteur en panne pendant `BETTING` : toutes les mises remboursées | | | J5-S2 |
| P-3 | La graine d'une manche invalidée est révélée quand même | | | J5-S2 |
| L-1 | Mise minimale et maximale par mise | | | J2-S1 |
| L-2 | Gain maximal par mise : encaissement d'office quand `amount × multiplicateur` atteint le plafond | | | J2-S1 |
| L-3 | Multiplicateur maximal : la manche s'arrête d'office | | | J2-S1, J2-S2 |
| L-4 | Plafond par manche : au-delà, nouvelles mises refusées | | | J2-S1 |
| A-1 | Un compte, une session active | | | J3-S2 |
| A-2 | Limite de demandes par seconde | | | J3-S2 |
| A-3 | Détection des encaissements systématiques juste avant l'arrêt | | | J5-S5 |

### 1.2 Tests à passer avant mise en ligne (SPEC §9)

| N° | Test exigé (SPEC §9) | Test qui le prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| T-1 | Simulation de 10 millions de manches : RTP mesuré conforme à la marge | `npm run simulate -w @shivala/simulation -- --source fairness --cross-check` (§3 : 2 × 1 million de manches sur `@shivala/fairness`, conformes ; les 10 millions restent à faire) | **en cours** | J5-S1 |
| T-2 | Seconde implémentation indépendante du tirage, résultats identiques | `tests/src/fairness/comparison.test.ts` (21 tests, exécutés par `npm test` ; §2.4 : 0 écart) ; `tools/simulation` avec `--cross-check` (§3 : 0 écart sur 2 000 000 de manches) | **prouvé** | J1-S1 |
| T-3 | Rejeu en double de chaque demande d'argent : aucun double mouvement | | | J2-S1 |
| T-4 | Coupure du moteur à chaque état : remboursements conformes | | | J5-S2 |
| T-5 | Portefeuille indisponible ou lent : aucune mise sans débit, aucun gain perdu | | | J5-S3 |
| T-6 | Charge à trois fois le pic, réseau mobile dégradé | | | J5-S4 |
| T-7 | Rapprochement quotidien `wallet_tx` / portefeuille | | | J5-S3 |

### 1.3 Exigences de sécurité vérifiables (SPEC §9, §4)

| N° | Exigence | Test qui la prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| S-1 | Le client ne reçoit jamais le point d'arrêt avant l'arrêt | | | J1-S2, J2-S1, J3-S2, J4-S1 |
| S-2 | Chaque manche se revérifie : SHA-256 de la graine révélée = graine précédente, et le calcul redonne le point d'arrêt | Bibliothèque : `comparison.test.ts`, groupe « chain and round verification » (`verifyChainLink`, `verifyRound`, `buildSeedChain` contre le contrôle de l'oracle, §2.4). **Pas encore prouvé de bout en bout** : aucune manche réelle n'existe ; la marge et le plafond d'une manche ne sont pas encore publiés (EC-11) | **en cours** | J1-S2, J4-S1 |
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

Les tableaux 4.1 et 4.2 gardent le texte d'origine des écarts (gravité au moment de l'ouverture). **Leur état actuel est au §4.3** ; les écarts ouverts pendant la relecture de `FAIRNESS.md` sont au §4.4.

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

## 5. Non fait, non vérifié

- **J1-S2** (vérification des contrats, dont la mise en œuvre de D-039 pour EC-11) : non commencée, volontairement hors de cette session.
- Simulation de **10 millions** de manches (T-1, J5-S1) : non lancée. Fait à ce jour : 2 × 1 000 000 sur deux chaînes.
- Le programme de vérification de `FAIRNESS.md` §5.2 n'a été exécuté que sous Node, pas dans un navigateur réel (comme le dit `FAIRNESS.md` §10).
- Les chiffres de `FAIRNESS.md` §4 (48,5864 % et 3,9483 % sur le million de graines de Koffi), §7 (courbe du multiplicateur, J1-K3) et §8 (durée et mémoire d'une chaîne de 10 millions de graines) n'ont pas été remesurés : la courbe et la chaîne longue ne faisaient pas partie de la comparaison. Seule une chaîne de 5 000 graines a été comparée.
- `nodeHashProvider` (`@shivala/fairness/node`) n'a pas été comparé à l'oracle : la comparaison passe par le fournisseur par défaut, `pureHashProvider`. Koffi compare ses deux fournisseurs entre eux dans ses propres tests.
- Marges qui ne sont pas un nombre entier de points de base : non comparables (inexprimables dans `@shivala/fairness`).
- Aucune manche réelle, aucun message réel : S-2 n'est prouvé qu'au niveau de la bibliothèque.
