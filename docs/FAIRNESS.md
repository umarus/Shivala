# Équité vérifiable : comment le point d'arrêt est tiré, et comment le vérifier

Auteur : Koffi. Référence : [`SPEC.md`](SPEC.md) §4, qui fait foi. Code : `packages/fairness/`.

Ce document a deux lecteurs :

- **le joueur**, qui veut comprendre pourquoi personne ne peut tricher sur une manche et comment le contrôler lui-même (§1 à §5) ;
- **le développeur** qui écrit une autre implémentation du calcul : le §6 décrit l'arithmétique pas à pas, sans rien laisser à l'interprétation, et le §9 donne les vecteurs de test.

## 1. L'idée en quatre phrases

1. Avant le lancement du jeu, tous les points d'arrêt des années à venir sont déjà fixés par une longue liste de nombres secrets, les **graines**.
2. Avant chaque manche, nous publions l'**empreinte** de la graine de cette manche : un engagement qui ne révèle rien, mais qui nous empêche de changer la graine ensuite.
3. Après l'arrêt, nous révélons la graine.
4. N'importe qui peut alors contrôler que la graine révélée correspond à l'empreinte publiée, et recalculer le point d'arrêt.

Nous ne pouvons donc pas choisir le point d'arrêt d'une manche en fonction des mises, et personne ne peut le deviner avant l'arrêt.

## 2. Ce qui est publié, et quand

| Moment | Ce qui est public | Où |
| --- | --- | --- |
| Avant le lancement du jeu | La **première empreinte** de la chaîne de graines ; le **sel public** ; la marge et le multiplicateur maximal | Annonce avant le lancement (modalités du sel : §8) |
| Avant chaque manche, à l'ouverture des mises | L'**empreinte** de la graine de la manche (`seedHash`) | Message `round.betting` |
| À l'arrêt de la manche | La **graine** (`seed`) et le **point d'arrêt** (`crashPoint`) | Message `round.crashed` |

La graine d'une manche invalidée après une panne est révélée quand même (SPEC §8).

Ce qui reste secret : les graines des manches qui n'ont pas encore été jouées, et la graine d'origine dont elles découlent toutes.

## 3. La chaîne de graines

Une graine est un nombre de 256 bits, écrit avec 64 caractères hexadécimaux.

Avant le lancement, nous tirons au hasard une **graine d'origine** (générateur cryptographique), puis nous lui appliquons la fonction SHA-256 un très grand nombre de fois. Chaque résultat est une graine :

```
graine[N-1] = graine d'origine (secrète)
graine[i-1] = SHA-256(graine[i])        pour i = N-1, N-2, …, 1
empreinte initiale = SHA-256(graine[0]) publiée avant le lancement
```

Les graines sont **jouées dans l'ordre inverse de leur fabrication** : la manche numéro 0 utilise `graine[0]`, la suivante `graine[1]`, et ainsi de suite.

Deux conséquences :

- **L'empreinte publiée avant une manche est la graine révélée par la manche précédente.** Pour la toute première manche, c'est l'empreinte initiale.
- SHA-256 ne se remonte pas : connaître `graine[i-1]` ne permet pas de trouver `graine[i]`. Les graines déjà révélées ne disent rien des suivantes. À l'inverse, comme toute la chaîne découle de la graine d'origine, nous ne pouvons en changer aucune sans que le chaînage casse sous les yeux de tous.

SHA-256 est appliqué aux **32 octets** de la graine (la valeur décodée de l'hexadécimal), pas au texte de 64 caractères.

## 4. Du nombre secret au point d'arrêt

Pour chaque manche :

```
h           = HMAC_SHA256(clé = graine, message = sel_public)
U           = (52 premiers bits de h) / 2^52          # nombre dans [0, 1)
brut        = (1 - marge) / (1 - U)
point_arret = max(1,00 ; arrondi_inférieur(brut, 2 décimales))
point_arret = min(point_arret ; multiplicateur_max)
```

Le **sel public** est une valeur que l'opérateur ne contrôle pas, annoncée avant d'être connue. Il garantit que nous n'avons pas pu essayer des millions de graines d'origine pour en garder une qui nous arrange.

Ce que cette formule donne, avec la marge par défaut de 3 % :

| Question | Réponse |
| --- | --- |
| Probabilité que le point d'arrêt soit au moins égal à x (pour x de 1,01 au multiplicateur maximal) | (1 − marge) / x, soit 0,97 / x : 48,5 % pour 2,00x ; 9,7 % pour 10,00x ; 0,97 % pour 100,00x |
| Part des manches qui s'arrêtent à 1,00x | **3,96 %** exactement (1 − 0,97 / 1,01 = 3,9604 %) : 3 % des manches ont un tirage brut inférieur à 1, et 0,96 % un tirage brut entre 1,00 et 1,01, ramené à 1,00 par l'arrondi inférieur |
| Taux de retour au joueur | 97 % pour toute cible d'encaissement à partir de 1,01x (SPEC §4) |
| Multiplicateur maximal | La manche s'arrête d'office ; les mises encore actives sont encaissées d'office à ce multiplicateur (décision R-1) |

Ces chiffres sont contrôlés par un test sur un million de tirages (`packages/fairness`) et par le simulateur (`tools/simulation`). Mesure du 2026-11-28 sur 1 000 000 de graines de test : 48,5864 % des manches à 2,00x ou plus, 3,9483 % à 1,00x.

## 5. Vérifier une manche soi-même

Il faut : la graine révélée, l'empreinte publiée avant la manche (c'est-à-dire la graine révélée par la manche précédente), le sel public, la marge et le multiplicateur maximal.

Deux contrôles :

1. **Chaînage** : le SHA-256 de la graine révélée doit être égal à l'empreinte publiée avant la manche.
2. **Point d'arrêt** : le calcul du §4 appliqué à la graine doit redonner le point d'arrêt affiché.

### 5.1 Avec notre outil

Depuis le dépôt (Node.js 22) :

```
npm run verify-round -w @shivala/fairness -- \
  --seed f6ea929d0f76a7fb37e903238084b1842b08e48752f07705febe5ee841f199b7 \
  --previous-seed 286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8 \
  --salt shivala-test-public-salt-v1 \
  --house-edge-bps 300 --max-multiplier-cents 100000 \
  --crash-point 24.51
```

Sortie (valeurs de test du fichier `packages/fairness/vectors/chain.json`, manche 8) :

```
Empreinte de la graine révélée (SHA-256) : 286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8
Empreinte publiée avant la manche        : 286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8
Chaînage : chaîne valide (les deux empreintes sont identiques)
Point d’arrêt recalculé : 24,51x (2451 centièmes)
Point d’arrêt affiché   : 24,51x — conforme
Résultat : manche vérifiée
```

L'outil sort avec le code 0 si la manche est vérifiée, 1 si un contrôle échoue (graine altérée, point d'arrêt différent), 2 si les arguments sont invalides. `--crash-point` est facultatif : sans lui, l'outil contrôle le chaînage et affiche le point d'arrêt recalculé.

Une page publique de vérification, dans le navigateur, est prévue (tâche J4-I5) ; elle utilisera exactement le même code.

### 5.2 Sans notre code

Rien n'oblige à nous faire confiance pour le calcul. Ce programme tient en vingt lignes, n'utilise que les fonctions cryptographiques du navigateur, et se colle tel quel dans la console de n'importe quel navigateur récent :

```js
async function verify(seedHex, previousHex, salt, houseEdgeBps, maxMultiplierCents) {
  const bytes = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const seed = bytes(seedHex);
  const chainValid = hex(await crypto.subtle.digest('SHA-256', seed)) === previousHex.toLowerCase();
  const key = await crypto.subtle.importKey('raw', seed, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(salt)));
  const n = BigInt('0x' + h.slice(0, 13));
  const T = 2n ** 52n;
  let cents = (BigInt(10000 - houseEdgeBps) * T) / (100n * (T - n));
  if (cents < 100n) cents = 100n;
  if (cents > BigInt(maxMultiplierCents)) cents = BigInt(maxMultiplierCents);
  return { chainValid, crashPointCents: Number(cents) };
}

await verify(
  'f6ea929d0f76a7fb37e903238084b1842b08e48752f07705febe5ee841f199b7',
  '286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8',
  'shivala-test-public-salt-v1', 300, 100000,
); // { chainValid: true, crashPointCents: 2451 }  → 24,51x
```

Ce programme a été exécuté sur toutes les manches du fichier `chain.json` : mêmes résultats que la bibliothèque.

## 6. Le calcul exact, pas à pas (référence pour une autre implémentation)

Cette section est normative : deux implémentations qui la suivent donnent le même résultat pour toute entrée. Le code correspondant est `packages/fairness/src/crash-point.ts`.

### 6.1 Entrées

| Entrée | Type | Contrainte |
| --- | --- | --- |
| `seed` | 64 caractères hexadécimaux (majuscules ou minuscules acceptées en entrée, minuscules en sortie) | Représente 32 octets |
| `publicSalt` | Chaîne de caractères non vide | Utilisée telle que publiée, sans normalisation |
| `houseEdgeBps` | Entier, 0 ≤ `houseEdgeBps` ≤ 9 999 | Marge en **points de base** : 1 point = 1/10 000 ; 3 % = 300 |
| `maxMultiplierCents` | Entier, 100 ≤ `maxMultiplierCents` ≤ 2^53 − 1 | Multiplicateur maximal en **centièmes** : 1 000,00x = 100 000 |

Le résultat est un entier de centièmes : 237 signifie 2,37x.

La marge est un entier de points de base pour qu'aucun nombre à virgule n'entre dans le calcul. Si la configuration la donne sous forme de fraction (`houseEdge` = 0,03), la conversion est `houseEdgeBps = arrondi_au_plus_proche(houseEdge × 10 000)`, refusée si `houseEdge × 10 000` s'écarte de plus de 10^-6 d'un entier (fonction `houseEdgeToBps`).

### 6.2 Étapes

1. **Clé.** `K` = les 32 octets obtenus en décodant `seed` de l'hexadécimal. (Pas les 64 caractères du texte.)
2. **Message.** `M` = les octets de `publicSalt` encodé en **UTF-8**. Si le sel est lui-même une empreinte écrite en hexadécimal (par exemple celle d'un bloc), ce sont les caractères du texte qui sont encodés : il n'est **pas** décodé.
3. **HMAC.** `h` = HMAC-SHA256(clé `K`, message `M`) selon la RFC 2104 : 32 octets, soit 64 caractères hexadécimaux.
4. **Tirage.** `n` = l'entier non signé formé par les **13 premiers caractères hexadécimaux** de `h` (les 52 premiers bits, poids fort en tête). 0 ≤ `n` ≤ 2^52 − 1. (`U` = `n` / 2^52 n'est jamais calculé.)
5. **Quotient entier.** Avec des entiers de précision arbitraire (`BigInt` en JavaScript, `int` en Python) :

   ```
   numérateur   = (10 000 − houseEdgeBps) × 2^52
   dénominateur = 100 × (2^52 − n)
   q            = quotient de la division entière numérateur ÷ dénominateur   (arrondi vers le bas)
   ```

   `q` est exactement `arrondi_inférieur(100 × brut)`, où `brut = (1 − marge) / (1 − U)` est la valeur de SPEC §4 : il suffit de multiplier le haut et le bas de la fraction par 10 000 × 2^52. Le dénominateur vaut au moins 100 ; il n'est jamais nul.
6. **Plancher, puis plafond**, dans cet ordre :

   ```
   si q < 100                 : q = 100                  (1,00x)
   si q > maxMultiplierCents  : q = maxMultiplierCents
   point d'arrêt = q          (entier de centièmes)
   ```

Types numériques : `n` tient exactement dans un nombre flottant double précision (il est inférieur à 2^53) ; le numérateur peut atteindre 10 000 × 2^52 ≈ 4,5 × 10^19 et **dépasse** 2^53 comme 2^64 : il faut des entiers de précision arbitraire (ou 128 bits) à l'étape 5. Le résultat final tient dans un entier sûr.

### 6.3 Pourquoi pas de nombres à virgule

La formule de SPEC §4 est écrite avec des nombres réels. Calculée naïvement en double précision (`Math.floor((1 - 0.03) / (1 - n / 2 ** 52) * 100)`), elle donne un **mauvais centième** pour certains tirages situés juste sous une frontière : 0,97 n'est pas représentable exactement en binaire, et la division arrondit. Exemple : pour `n` = 262 345 609 361 388, la valeur exacte de `100 × brut` est juste en dessous de 103, le point d'arrêt exact est 1,02x, et le calcul flottant donne 1,03x.

Mesure faite le 2026-11-28 : sur les 199 800 tirages situés de part et d'autre d'une frontière de centième entre 1,01x et 1 000,00x, le calcul flottant naïf se trompe 310 fois. C'est rare rapporté aux 2^52 tirages possibles, mais un seul écart suffit à rendre une manche « invérifiable ». Le calcul en entiers n'a pas de cas particulier. Six de ces pièges figurent dans les vecteurs de test (`crash-point-from-draw.json`, cas « floating-point trap »).

### 6.4 Exemple déroulé

Valeurs de test (manche 8 de `chain.json`), marge 300 points de base, plafond 100 000 centièmes :

| Étape | Valeur |
| --- | --- |
| `seed` | `f6ea929d0f76a7fb37e903238084b1842b08e48752f07705febe5ee841f199b7` |
| `publicSalt` | `shivala-test-public-salt-v1` |
| `h` | `f5def34e2487eac36bb6a3832df476fddf5c530244518ca0e7c0d6fa4792888e` |
| 13 premiers caractères | `f5def34e2487e` |
| `n` | 4 325 406 616 471 678 |
| numérateur = 9 700 × 2^52 | 43 684 916 385 493 811 200 |
| dénominateur = 100 × (2^52 − n) | 17 819 301 089 881 800 |
| `q` | 2 451 |
| point d'arrêt | 2 451 centièmes = 24,51x |

Contrôle du chaînage : SHA-256 des 32 octets de `seed` = `286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8`, qui est bien la graine de la manche 7.

### 6.5 Cas limites

| Cas | `n` | Résultat (marge 3 %, plafond 1 000,00x) |
| --- | --- | --- |
| U = 0 | 0 | brut = 0,97 ; `q` = 97 ; point d'arrêt 100 |
| Dernier tirage avec brut < 1,00 | 135 107 988 821 114 | 100 |
| Tirage brut dans [1,00 ; 1,01) | de 135 107 988 821 115 à 178 360 381 281 999 | 100 |
| Premier 1,01x | 178 360 381 282 000 | 101 |
| U maximal | 2^52 − 1 | `q` = 97 × 2^52 ; plafonné à 100 000 |

## 7. La courbe du multiplicateur et l'arrondi d'un encaissement

Pendant la course, le multiplicateur suit `m(t) = exp(growthRatePerMs × t)`, avec t en millisecondes depuis le départ et `growthRatePerMs` = 0,00006 par défaut (SPEC §3) : 2x après 11,55 s, 10x après 38,38 s, 100x après 76,75 s. La course s'arrête à l'instant où la courbe atteint le point d'arrêt. Ce coefficient règle le rythme du jeu, pas les probabilités.

- **Multiplicateur d'un encaissement manuel** : la valeur de la courbe à l'heure où le serveur reçoit la demande, **arrondie à l'inférieur au centième** (décision R-3 du 2026-11-28). Exemple : 1,3498… devient 1,34x. Dans le code, la règle d'arrondi est un paramètre (`'floor'` par défaut, `'nearest'`, `'ceil'`) : une autre décision ne demanderait pas de nouveau code.
- **Seule la valeur calculée par le serveur compte.** L'écran calcule la même courbe pour l'animation ; il peut différer d'un centième pendant un instant au passage d'une frontière.

Pour les développeurs : la courbe, contrairement au point d'arrêt, utilise des nombres flottants (`Math.exp`), dont le dernier bit peut varier d'un moteur JavaScript à l'autre. Calcul retenu : `multiplierCentsAt(t) = arrondi(Math.exp(growthRatePerMs × t) × 100)`. La fonction inverse `elapsedMsToReach(c) = ln(c / 100) / growthRatePerMs` est ajustée de quelques unités du dernier bit pour garantir `multiplierCentsAt(elapsedMsToReach(c)) = c` : sans cet ajustement, `exp(ln(x))` tombe parfois juste sous `x` et le centième serait perdu. Testé pour chaque centième de 1,00x à 1 000,00x.

## 8. Longueur de la chaîne, secret, sel

**Longueur proposée : N = 10 000 000 de graines** (clé `seedChainLength`). Justification, avec les valeurs par défaut de la spécification (6 s de mises, 3 s après l'arrêt, coefficient 0,00006) :

- la course dure en moyenne 0,97 / 0,00006 ≈ 16,2 s, donc une manche ≈ 25,2 s, soit environ 3 430 manches par jour et **1,25 million par an** : 10 millions de graines couvrent **environ 8 ans** ;
- borne basse : même si chaque manche s'arrêtait à 1,00x (9 s par manche, ce qui est impossible), 10 millions de graines dureraient 2,85 ans ;
- coût mesuré : 5,6 s pour fabriquer la chaîne (une fois, au démarrage), environ 100 Ko de mémoire (3 163 points de reprise de 32 octets ; aucune liste complète des graines n'est gardée), moins de 6 ms pour retrouver une graine quelconque.

Si les durées ou le coefficient changent, N est à recalculer avec la même méthode. Une chaîne épuisée se remplace par une nouvelle, dont l'empreinte initiale est publiée à l'avance.

**Secret.** La graine d'origine et les points de reprise permettent de prédire les manches à venir. La bibliothèque ne les écrit nulle part : ils ne vivent que dans la mémoire du moteur, et un objet chaîne qui se retrouverait par erreur dans un journal ou un message n'y montre que sa longueur et son empreinte initiale. La conservation de la graine d'origine (chiffrée, dans un coffre de secrets, accès limité au moteur et journalisé : SPEC §4) relève de l'exploitation, pas de cette bibliothèque. Aucune graine réelle ne figure dans le dépôt ; les graines des vecteurs de test sont dérivées de textes publics et ne servent qu'aux tests.

**Sel public.** Le choix de l'événement extérieur qui fixe le sel, et la manière de l'annoncer, ne sont pas encore décidés (question R-10, décision produit). Ce document sera complété avant le lancement. Quel que soit le choix, le sel entre dans le calcul comme un texte encodé en UTF-8 (§6.2, étape 2).

## 9. Vecteurs de test

Fichiers figés dans `packages/fairness/vectors/`, partagés avec la seconde implémentation indépendante (tâche J1-S1). Ils ont été recalculés le 2026-11-28 par un programme Python séparé (`hashlib`, `hmac`, entiers natifs) : résultats identiques.

| Fichier | Contenu |
| --- | --- |
| `crash-point-from-draw.json` | 34 cas : tirage `n` → point d'arrêt. Limites qu'aucune graine ne permet d'atteindre : U = 0, U maximal, frontières exactes de centième, plafond, autres marges, pièges de la virgule flottante |
| `crash-point.json` | 42 cas : graine + sel → `h`, `n`, point d'arrêt. Dont tirage brut < 1,00, tirage brut dans [1,00 ; 1,01), plafond atteint, sel en forme d'empreinte de bloc, sel non ASCII, autres marges et plafonds |
| `chain.json` | Une chaîne complète de 12 graines de test : graine d'origine, empreinte initiale, graine, empreinte et point d'arrêt de chaque manche |

## 10. Points ouverts

- **R-10** : origine et annonce du sel public (§8).
- **R-2, R-4** : égalité entre cible d'encaissement automatique et point d'arrêt ; manches à 1,00x. Ces règles ne changent pas le calcul du point d'arrêt décrit ici ; elles déterminent ce que gagne une mise et seront reportées dans `GAME-RULES.md`.
- Les valeurs chiffrées (marge, multiplicateur maximal, durées) sont des paramètres ; celles de ce document sont les valeurs par défaut de la spécification ou des valeurs de test.
- Le code du navigateur n'a pas encore été exécuté dans un navigateur réel (prévu avec la page de vérification, J4-I5) ; il n'utilise que des fonctions standard communes à Node.js et aux navigateurs.
