# Rapport de tests et écarts ouverts

Auteur : Seydou (tests et sécurité, indépendant des développeurs). Référence : [`SPEC.md`](SPEC.md) §8 (règles critiques) et §9 (tests à passer avant mise en ligne).

Règle de ce document : une ligne n'est marquée « prouvé » que si le test cité a été **exécuté** et a réussi sur le code intégré. Une case vide veut dire « aucune preuve à ce jour ».

Dernière mise à jour : 2026-11-28 (J1-S1 partie écriture, J1-S3 première version).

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
| T-1 | Simulation de 10 millions de manches : RTP mesuré conforme à la marge | `npm run simulate -w @shivala/simulation` (outil prêt ; §3 : 1 million de manches sur l'oracle de référence seulement) | **en cours** | J5-S1 |
| T-2 | Seconde implémentation indépendante du tirage, résultats identiques | `tests/src/fairness/comparison.test.ts` (écrit, **ignoré** tant que `@shivala/fairness` n'exporte pas `computeCrashPoint`) | **en cours** | J1-S1 (comparaison) |
| T-3 | Rejeu en double de chaque demande d'argent : aucun double mouvement | | | J2-S1 |
| T-4 | Coupure du moteur à chaque état : remboursements conformes | | | J5-S2 |
| T-5 | Portefeuille indisponible ou lent : aucune mise sans débit, aucun gain perdu | | | J5-S3 |
| T-6 | Charge à trois fois le pic, réseau mobile dégradé | | | J5-S4 |
| T-7 | Rapprochement quotidien `wallet_tx` / portefeuille | | | J5-S3 |

### 1.3 Exigences de sécurité vérifiables (SPEC §9, §4)

| N° | Exigence | Test qui la prouve | Statut | Tâche prévue |
| --- | --- | --- | --- | --- |
| S-1 | Le client ne reçoit jamais le point d'arrêt avant l'arrêt | | | J1-S2, J2-S1, J3-S2, J4-S1 |
| S-2 | Chaque manche se revérifie : SHA-256 de la graine révélée = graine précédente, et le calcul redonne le point d'arrêt | | | J1-S1 (comparaison), J4-S1 |
| S-3 | Séparation des droits entre configuration et chaîne de graines | | | J5-S5 |

## 2. Seconde implémentation indépendante du tirage (J1-S1, partie écriture)

Écrite à partir de SPEC §4 seulement. **Je n'ai ouvert, listé ni lu aucun fichier de `packages/fairness/` autre que le squelette vide présent dans ma copie (`VERSION`), ni aucune autre copie de travail.**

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

### 2.3 Comparaison avec `@shivala/fairness` : prête, pas encore exécutée

`tests/src/fairness/comparison.test.ts` est **ignoré** (6 tests « skipped ») tant que le paquet n'exporte pas la fonction, et s'active seul dès qu'elle existe. Signature attendue (seul point de contact : `tests/src/fairness/fairness-adapter.ts`) :

```ts
// obligatoire
computeCrashPoint(seed: string, publicSalt: string, houseEdge: number, maxMultiplierCents: number): number
//   seed : 64 caractères hexadécimaux minuscules ; houseEdge : 0.03 ; maxMultiplierCents : 100000 pour 1 000,00x
//   retour : centièmes entiers
// facultatives, comparées si elles existent
hashSeed(seed: string): string                       // empreinte publiée d'une graine, hexadécimal minuscule
computeCrashPointFromHash(hashHex: string, houseEdge: number, maxMultiplierCents: number): number
```

Une fois actif, le test compare : les 32 vecteurs de l'oracle ; les vecteurs figés `packages/fairness/vectors/*.json` (tableau d'objets, ou `{ defaults, vectors }` ; champs `seed`, `publicSalt`, `houseEdge`, `maxMultiplierCents` ou `maxMultiplier`, `crashPointCents` ou `crashPoint` ; un vecteur illisible fait échouer le test, il n'est jamais sauté) ; 1 000 000 de graines pseudo-aléatoires (générateur mulberry32, graine fixe 20261128, marge 3 %, plafond 1 000x) ; 120 000 cas croisant 5 marges, 6 plafonds et 4 sels. En cas d'écart, le message donne les graines en cause et nomme la lecture de la spécification qui reproduit les résultats observés.

Le mécanisme d'activation a été essayé avec deux implémentations factices placées hors du dépôt (une copie de l'oracle : 5 tests sur 6 réussis, le sixième échouant à juste titre faute de dossier de vecteurs ; une variante « clé = texte hexadécimal, flottants » : 6 échecs, diagnostic correct). 1 000 000 de graines : environ 12 s.

`verifyRound` n'est pas branché : la fiche J1-K1 n'en fixe ni les paramètres ni la forme du retour. À faire à la comparaison.

## 3. Simulation du RTP (J1-S3, première version)

Commande exécutée le 2026-11-28 depuis la racine :

```
npm run simulate -w @shivala/simulation -- --rounds 1000000 --chain-label j1-s3-report
```

- **Source des points d'arrêt : `reference`** (mon oracle), pas `@shivala/fairness`, qui n'est pas livré. Ce résultat valide la formule de SPEC §4 et l'outil ; **il ne prouve rien sur le code de Koffi.** À refaire avec `--source fairness`.
- Marge 3 % ; plafond 1 000,00x (**valeur de test** de `GAME-RULES.md` §5.2, pas une décision produit) ; sel de test ; chaîne jetable de 1 000 000 de graines dérivée de l'étiquette publique `j1-s3-report` (rejouable à l'identique), en mémoire seulement.
- Hypothèse : un point d'arrêt **égal** à la cible est gagnant (R-2, non tranchée ; voir écart EC-10).
- Intervalle de confiance à 99 % : intervalle de Wilson sur la fréquence de gain, multiplié par la cible. Durée : 5,6 s.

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

## 5. Non fait, non vérifié

- Comparaison réelle avec `@shivala/fairness` (attend J1-K1) : **aucun résultat de Koffi n'a été comparé à ce jour.**
- Simulation avec `--source fairness`, et simulation de 10 millions de manches (J5-S1).
- J1-S2 (vérification des contrats) : non commencée, les contrats n'existent pas encore.
- `verifyRound` de `@shivala/fairness` : pas de test branché (forme inconnue).
