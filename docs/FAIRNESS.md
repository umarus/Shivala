# Équité vérifiable : comment le point d'arrêt est tiré, et comment le vérifier

Auteur : Koffi. Références : [`SPEC.md`](SPEC.md) §4 donne la formule et la procédure ; pour le calcul exact, **le §6 de ce document fait foi** (décision D-040). Code : `packages/fairness/`.

Ce document a deux lecteurs :

- **le joueur**, qui veut savoir ce qu'il peut contrôler lui-même, comment le faire, et ce qu'il doit croire sur parole (§1 à §5, §11, §12) ;
- **le développeur** qui écrit une autre implémentation du calcul : le §6 décrit l'arithmétique pas à pas, sans rien laisser à l'interprétation, et le §9 donne les vecteurs de test.

État au 2026-11-28 : la bibliothèque de calcul et l'outil de vérification existent et sont testés ; le serveur de jeu n'est pas encore écrit. Ce document décrit donc des règles décidées. Celles qui ne sont pas encore en service sont signalées au §10.

## 1. L'idée en cinq phrases

1. Avant le lancement du jeu, tous les points d'arrêt des années à venir sont déjà fixés par une longue liste de nombres secrets, les **graines**.
2. Avant chaque manche, avant que vous misiez, nous publions l'**empreinte** de la graine de cette manche (un engagement qui ne révèle rien, mais qui nous empêche de changer la graine ensuite), ainsi que la **marge** et le **multiplicateur maximal** de cette manche.
3. Après l'arrêt, nous révélons la graine.
4. N'importe qui peut alors contrôler que la graine révélée correspond à l'empreinte publiée, et recalculer le point d'arrêt avec la marge et le multiplicateur maximal publiés.
5. La marge et le multiplicateur maximal ne changent qu'après un préavis public de 24 heures, et toute manche invalidée est inscrite dans un journal public avec sa graine (§11).

Nous ne pouvons donc pas choisir le point d'arrêt d'une manche en fonction des mises, et personne d'autre que nous ne peut le connaître avant l'arrêt. Ce que cette phrase ne couvre pas est dit au §12.

## 2. Ce qui est publié, et quand

| Moment | Ce qui est public | Où |
| --- | --- | --- |
| Avant le lancement du jeu | La **première empreinte** de la chaîne de graines, puis le **sel public**. L'empreinte doit être publiée **avant** que le sel soit connu (§8) | Annonce avant le lancement (support et preuve datée : question R-10, non décidée) |
| Avant chaque manche, à l'ouverture des mises | L'**empreinte** de la graine de la manche (`seedHash`) ; la **marge** de cette manche (`houseEdgeBps`, en points de base : 300 = 3 %) ; le **multiplicateur maximal** de cette manche (`maxMultiplierCents`, en centièmes : 100 000 = 1 000,00x) | Message `round.betting` |
| À l'arrêt de la manche | La **graine** (`seed`) et le **point d'arrêt** (`crashPoint`, entier de centièmes : 2 451 = 24,51x) | Message `round.crashed` |
| Si la manche est invalidée (panne) | La **graine** quand même, et le point d'arrêt que la manche aurait eu | Message `round.voided` ; journal public des manches invalidées (§11.2) |
| Après la manche | Pour chaque manche terminée ou invalidée : son empreinte, sa marge, son multiplicateur maximal, son point d'arrêt, sa graine, et la marque « invalidée » | Message `history.rounds` (les 50 dernières manches) |
| 24 heures au moins avant tout changement | La nouvelle marge ou le nouveau multiplicateur maximal, et l'heure à partir de laquelle ils s'appliquent | Annonce publique (§11.1) |

Trois règles accompagnent ce tableau (décision D-039) :

- **Les deux paramètres sont ceux de la manche**, pas ceux « du jeu » : ils sont publiés avec chaque manche, avant les mises, et une manche ouverte les garde jusqu'au bout.
- **La valeur publiée est celle qui sert au tirage.** Vous le contrôlez vous-même : recalculé avec les valeurs publiées, le point d'arrêt doit être celui affiché (§5).
- **Les deux valeurs sont archivées avec la manche.** Une manche ancienne se vérifie avec ses propres valeurs, pas avec celles du jour.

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
| Multiplicateur maximal | La manche s'arrête d'office ; les mises encore actives sont encaissées d'office à ce multiplicateur (D-019) |

Ce que le point d'arrêt décide pour votre mise (règles du jeu, décisions du 2026-11-28 ; le détail est dans `GAME-RULES.md`) :

| Situation | Règle |
| --- | --- |
| Encaissement automatique demandé à x | **Gagné si le point d'arrêt est supérieur ou égal à x.** L'égalité est gagnante (D-020) : une cible de 2,00x est payée dans une manche qui s'arrête à 2,00x. C'est ce qui rend vraie la probabilité (1 − marge) / x ci-dessus |
| Manche qui s'arrête à 1,00x | **Toutes les mises sont perdues** (D-022). La cible automatique minimale est donc **1,01x** ; une cible de 1,00x est refusée à la mise |
| Manche qui atteint le multiplicateur maximal | Toute mise encore active est encaissée à ce multiplicateur : elle gagne (D-019) |
| Encaissement manuel | Multiplicateur de l'heure où le serveur reçoit la demande, arrondi à l'inférieur au centième (D-021, §7) |

Les trois premières lignes se contrôlent avec le seul point d'arrêt, donc par la vérification du §5. La quatrième dépend de l'heure de réception par le serveur, que vous ne pouvez pas contrôler (§12).

Ces chiffres sont contrôlés par un test sur un million de tirages (`packages/fairness`) et par le simulateur (`tools/simulation`). Mesure du 2026-11-28 sur 1 000 000 de graines de test : 48,5864 % des manches à 2,00x ou plus, 3,9483 % à 1,00x.

## 5. Vérifier une manche soi-même

Il faut six valeurs, toutes publiques :

| Valeur | Où la lire |
| --- | --- |
| Empreinte publiée avant la manche | `seedHash` du message `round.betting` de la manche. C'est aussi la graine révélée par la manche précédente |
| Marge de la manche | `houseEdgeBps` du même `round.betting` (entier de points de base) |
| Multiplicateur maximal de la manche | `maxMultiplierCents` du même `round.betting` (entier de centièmes) |
| Graine révélée | `seed` de `round.crashed` (ou de `round.voided` si la manche a été invalidée) |
| Point d'arrêt publié | `crashPoint` de `round.crashed`, **entier de centièmes** : 2 451 veut dire 24,51x |
| Sel public | Annonce faite avant le lancement ; le même pour toute la chaîne |

Après coup, `history.rounds` redonne ces valeurs (sauf le sel) pour les 50 dernières manches : une manche ancienne se vérifie avec **sa** marge et **son** multiplicateur maximal, lus sur sa ligne, jamais avec les valeurs du jour. La consultation des manches plus anciennes est prévue sur la page publique de vérification (tâche J4-I5), qui n'existe pas encore.

Conseil : si vous voulez une preuve qui ne dépend que de vous, notez l'empreinte, la marge et le multiplicateur maximal **au moment où `round.betting` arrive**, avant de miser. Relus plus tard dans l'historique, ils sont ceux que nous déclarons avoir publiés.

Deux contrôles, et il faut **les deux** :

1. **Chaînage** : le SHA-256 de la graine révélée doit être égal à l'empreinte publiée avant la manche.
2. **Point d'arrêt** : le calcul du §4, fait avec la graine, le sel, la marge et le multiplicateur maximal publiés, doit redonner le point d'arrêt publié.

Le premier contrôle seul ne prouve pas que le point d'arrêt affiché est le bon : avec une marge ou un multiplicateur maximal faux, le chaînage reste valide et le point d'arrêt recalculé est simplement un autre nombre. Une manche n'est dite « vérifiée » que si le point d'arrêt recalculé a été **comparé** au point d'arrêt publié (décision D-052).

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

`--crash-point` s'écrit comme un multiplicateur : pour un `crashPoint` de 2 451 centièmes, `24.51` (ou `24,51`).

Sortie (valeurs de test du fichier `packages/fairness/vectors/chain.json`, manche 8) :

```
Empreinte de la graine révélée (SHA-256) : 286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8
Empreinte publiée avant la manche        : 286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8
Chaînage : chaîne valide (les deux empreintes sont identiques)
Point d’arrêt recalculé : 24,51x (2451 centièmes)
Point d’arrêt publié    : 24,51x — conforme
Paramètres utilisés (à comparer à ceux publiés pour cette manche) :
  sel public             : shivala-test-public-salt-v1
  marge                  : 300 points de base
  multiplicateur maximal : 1000,00x (100000 centièmes)
Résultat : manche vérifiée
```

L'outil rappelle toujours les paramètres qu'il a utilisés : un paramètre mal recopié est la première cause d'un point d'arrêt différent.

| Dernière ligne | Code de sortie | Ce qui a été contrôlé |
| --- | --- | --- |
| `Résultat : manche vérifiée` | 0 | Les deux contrôles ont été faits et ont réussi : chaînage valide **et** point d'arrêt recalculé égal à celui donné par `--crash-point` |
| `Résultat : ÉCHEC DE LA VÉRIFICATION` | 1 | Un contrôle a échoué : chaînage invalide (graine altérée), ou point d'arrêt publié différent du point recalculé |
| (message d'erreur) | 2 | Arguments invalides ; rien n'a été contrôlé |
| `Résultat : chaînage vérifié ; point d’arrêt recalculé, non comparé` | 3 | `--crash-point` absent : seul le chaînage a été contrôlé. Le point d'arrêt recalculé est affiché, mais comparé à rien |

Le code 3 n'est pas une réussite. Exemple : la même commande avec une marge fausse (`--house-edge-bps 500`) et sans `--crash-point` affiche un chaînage valide et un point d'arrêt recalculé de 24,01x au lieu de 24,51x, puis `Résultat : chaînage vérifié ; point d’arrêt recalculé, non comparé`, code 3. Avec `--crash-point 24.51`, la même marge fausse donne `NON CONFORME`, `Résultat : ÉCHEC DE LA VÉRIFICATION`, code 1.

Pour les développeurs : la fonction `verifyRound` de la bibliothèque rend un champ `verdict` à trois valeurs, `VERIFIED`, `CHAIN_ONLY`, `FAILED`, qui correspondent aux codes 0, 3 et 1. Seul `VERIFIED` autorise à écrire « vérifiée ». Le champ `valid`, plus ancien, veut dire « aucun contrôle effectué n'a échoué » : il est vrai aussi pour `CHAIN_ONLY`, et ne doit pas servir à conclure.

Une page publique de vérification, dans le navigateur, est prévue (tâche J4-I5) ; elle utilisera exactement le même code, comparera toujours au point d'arrêt publié et n'écrira « vérifiée » que sur le verdict `VERIFIED`.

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

La manche est vérifiée si `chainValid` vaut `true` **et** si `crashPointCents` est égal au `crashPoint` publié dans `round.crashed` (même unité : des centièmes). Le programme ne fait pas cette comparaison à votre place.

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

Précisions (décisions D-040 et D-041) :

- **Hors de ces bornes, une implémentation refuse par une erreur.** Elle ne corrige ni ne borne rien en silence.
- **Aucune fraction nulle part.** La configuration du jeu, les messages publics et la bibliothèque portent les deux mêmes entiers, sous les deux mêmes noms : `houseEdgeBps` et `maxMultiplierCents`. La valeur publiée au joueur est l'entier qui entre dans le calcul ; il n'y a aucun arrondi à refaire. La fonction `houseEdgeToBps` de la bibliothèque (0,03 → 300, refusée si le produit par 10 000 s'écarte de plus de 10^-6 d'un entier) n'est qu'une aide à la saisie pour une personne : aucun service ne l'appelle, et elle ne fait pas partie du calcul.
- **Multiplicateur maximal.** 100 (1,00x) est la borne de ce que le calcul sait faire ; la configuration du jeu exige au moins 101 (1,01x), sans quoi chaque manche s'arrêterait à 1,00x.
- **Casse de la graine.** La forme canonique d'une graine et d'une empreinte est 64 caractères hexadécimaux **minuscules** : c'est la seule que nos services émettent et acceptent. Un outil destiné à une personne peut accepter des majuscules en saisie, puisqu'elles désignent les mêmes 32 octets.
- **Sel.** Le calcul est défini pour tout texte non vide. Le sel d'une chaîne **mise en service** est plus restreint : 1 à 256 caractères ASCII imprimables, sans espace (codes 0x21 à 0x7E), utilisé octet pour octet, sans retrait d'espaces, sans changement de casse, sans normalisation. S'il s'agit d'une empreinte (celle d'un bloc, par exemple), le sel est sa chaîne hexadécimale en minuscules, dans l'ordre où les explorateurs publics l'affichent. Cette restriction garantit qu'aucun caractère invisible ou ambigu ne sépare deux vérificateurs ; les vecteurs de test à sel non ASCII restent valables pour le calcul.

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

**Longueur retenue : N = 10 000 000 de graines** (décision D-043). Elle est fixée une fois, à la préparation de la chaîne ; ce n'est pas un paramètre modifiable en cours de jeu. Justification, avec les valeurs par défaut de la spécification (6 s de mises, 3 s après l'arrêt, coefficient 0,00006) :

- la course dure en moyenne 0,97 / 0,00006 ≈ 16,2 s, donc une manche ≈ 25,2 s, soit environ 3 430 manches par jour et **1,25 million par an** : 10 millions de graines couvrent **environ 8 ans** ;
- borne basse : même si chaque manche s'arrêtait à 1,00x (9 s par manche, ce qui est impossible), 10 millions de graines dureraient 2,85 ans ;
- coût mesuré : 5,6 s pour fabriquer la chaîne (une fois, au démarrage), environ 100 Ko de mémoire (3 163 points de reprise de 32 octets ; aucune liste complète des graines n'est gardée), moins de 6 ms pour retrouver une graine quelconque.

Si les durées ou le coefficient changent, N est à recalculer avec la même méthode. Une chaîne épuisée se remplace par une nouvelle, dont l'empreinte initiale est publiée à l'avance.

**Secret.** La graine d'origine et les points de reprise permettent de prédire les manches à venir. La bibliothèque ne les écrit nulle part : ils ne vivent que dans la mémoire du moteur, et un objet chaîne qui se retrouverait par erreur dans un journal ou un message n'y montre que sa longueur et son empreinte initiale. La conservation de la graine d'origine (chiffrée, dans un coffre de secrets, accès limité au moteur et journalisé : SPEC §4) relève de l'exploitation, pas de cette bibliothèque. Aucune graine réelle ne figure dans le dépôt ; les graines des vecteurs de test sont dérivées de textes publics et ne servent qu'aux tests.

**Sel public.** Sa forme est fixée (D-041, détail au §6.1) : 1 à 256 caractères ASCII imprimables sans espace, utilisés octet pour octet ; il entre dans le calcul comme un texte encodé en UTF-8 (§6.2, étape 2).

Son rôle impose un **ordre** : la première empreinte de la chaîne doit être publiée **avant** que le sel soit connu de quiconque. Si nous connaissions le sel au moment de fabriquer la chaîne, nous pourrions fabriquer des millions de chaînes et garder celle qui nous arrange ; publiée après coup, l'empreinte ne prouverait rien. Il faut donc aussi une **preuve datée**, sur un support que nous ne pouvons pas modifier, que l'empreinte a été publiée avant.

Ne sont **pas encore décidés** (question R-10, décision produit) : l'événement extérieur qui fixe le sel (la spécification cite l'empreinte d'un futur bloc Bitcoin, désigné à l'avance par sa hauteur), qui l'annonce, et sur quel support daté. Tant que ce n'est pas décidé et fait, ce point reste dans la liste de ce que le joueur doit croire sur parole (§12). Ce document sera complété avant le lancement.

## 9. Vecteurs de test

Fichiers figés dans `packages/fairness/vectors/`, partagés avec la seconde implémentation indépendante (tâche J1-S1). Ils ont été recalculés le 2026-11-28 par un programme Python séparé (`hashlib`, `hmac`, entiers natifs) : résultats identiques.

| Fichier | Contenu |
| --- | --- |
| `crash-point-from-draw.json` | 34 cas : tirage `n` → point d'arrêt. Limites qu'aucune graine ne permet d'atteindre : U = 0, U maximal, frontières exactes de centième, plafond, autres marges, pièges de la virgule flottante |
| `crash-point.json` | 42 cas : graine + sel → `h`, `n`, point d'arrêt. Dont tirage brut < 1,00, tirage brut dans [1,00 ; 1,01), plafond atteint, sel en forme d'empreinte de bloc, sel non ASCII, autres marges et plafonds |
| `chain.json` | Une chaîne complète de 12 graines de test : graine d'origine, empreinte initiale, graine, empreinte et point d'arrêt de chaque manche |

## 10. Points ouverts

Décidé, mais pas encore en service (aucun serveur de jeu n'existe à cette date) :

- la publication de la marge et du multiplicateur maximal dans `round.betting` et leur archivage avec la manche (D-039) : les messages sont définis et testés, le moteur et la base qui les produiront sont à écrire (jalon 2) ;
- le préavis de 24 heures et le journal public des manches invalidées (§11) : décisions produit du 2026-11-28, pas encore numérotées dans `DECISIONS.md`, pas encore réalisées. Restent à fixer : le support de l'annonce et du journal, et la liste des motifs d'invalidation ;
- la page publique de vérification (J4-I5).

Non décidé :

- **R-10** : quel événement extérieur fixe le sel public, qui l'annonce, et quelle preuve datée établit que la première empreinte a été publiée avant (§8) ;
- les valeurs chiffrées (marge, multiplicateur maximal, mises, gain maximal par mise, durées : D-038). Celles de ce document sont les valeurs par défaut de la spécification ou des valeurs de test.

Non vérifié :

- le programme du §5.2 a été exécuté sous Node.js 22, pas encore dans un navigateur réel (prévu avec J4-I5) ; il n'utilise que des fonctions standard communes aux deux ;
- rien de ce document n'a été observé sur une manche réelle : les exemples utilisent des graines de test.

## 11. Deux garde-fous : préavis de 24 heures, journal des manches invalidées

Nous connaissons les graines à venir : c'est le principe même de la chaîne. Deux actions resteraient donc possibles sans casser aucune vérification du §5 : changer la marge ou le multiplicateur maximal juste avant une manche choisie, et invalider une manche une fois les mises connues. Les deux règles ci-dessous (décisions produit du 2026-11-28) les encadrent. Elles ne sont pas encore en service (§10).

### 11.1 Préavis de 24 heures pour la marge et le multiplicateur maximal

- **Règle.** Tout changement de la marge ou du multiplicateur maximal est annoncé publiquement **au moins 24 heures** avant la première manche à laquelle il s'applique.
- **Imposé par la machine.** Ce n'est pas un engagement de procédure : le système refuse d'enregistrer une valeur dont l'entrée en vigueur est à moins de 24 heures de son annonce.
- **Ce que vous pouvez contrôler.** Les deux valeurs sont dans chaque `round.betting`. Si elles diffèrent de celles de la manche précédente sans qu'une annonce datée d'au moins 24 heures l'ait prévu, la règle a été violée, et vous le voyez avant de miser.
- **Ce que la règle empêche.** Changer un paramètre en réaction aux mises, ou pour une manche des prochaines heures.
- **Ce qu'elle n'empêche pas.** Nous connaissons aussi les graines de demain et des années suivantes. Un changement annoncé 24 heures à l'avance peut donc encore être placé en connaissant les points d'arrêt qu'il touchera (par exemple, abaisser le multiplicateur maximal avant une manche qui serait montée très haut). Le préavis vous garantit de le savoir à l'avance et de pouvoir ne pas jouer ; il ne prouve pas que la date a été choisie sans arrière-pensée. Un historique public de tous les changements, que chacun peut rapprocher des manches concernées, est ce qui rend un tel abus visible.

### 11.2 Journal public des manches invalidées

Une manche peut être invalidée après une panne (SPEC §8) : les encaissements déjà confirmés restent acquis, les autres mises sont remboursées.

- **Règle.** Chaque manche invalidée est inscrite dans un journal public, avec trois informations : **la manche**, **le motif** de l'invalidation, et **la graine révélée**.
- **Ce que vous pouvez contrôler avec la graine.**
  1. Qu'elle est authentique : son SHA-256 est l'empreinte publiée avant cette manche. Elle ne peut d'ailleurs pas être cachée : c'est aussi le SHA-256 de la graine révélée par la manche suivante.
  2. Le point d'arrêt que la manche **aurait eu** (calcul du §4 avec les paramètres publiés dans son `round.betting`).
  3. Par conséquent, sur l'ensemble du journal : combien de manches sont invalidées, et si elles tombent plus souvent que le hasard sur des manches qui nous auraient coûté cher (points d'arrêt élevés). Un jeu honnête invalide rarement, et sans lien avec le point d'arrêt.
- **Ce que vous ne pouvez pas contrôler.** Le motif est notre déclaration : une panne ne se prouve pas de l'extérieur. Le journal ne dit pas non plus ce que les joueurs avaient misé sur la manche.

## 12. Ce que vous pouvez vérifier vous-même, et ce que vous devez croire sur parole

### 12.1 Ce que vous pouvez vérifier vous-même

Sans nous faire confiance, et sans utiliser notre code (§5.2) :

| Vous pouvez vérifier que… | Comment |
| --- | --- |
| la graine d'une manche n'a pas été changée après l'ouverture des mises | SHA-256 de la graine révélée = empreinte publiée avant la manche (§5, contrôle 1) |
| le point d'arrêt affiché est bien celui que donnent la graine, le sel, la marge et le multiplicateur maximal publiés avant les mises | Recalcul, puis comparaison au point d'arrêt publié (§5, contrôle 2) |
| la marge et le multiplicateur maximal utilisés sont ceux annoncés avant votre mise | Même recalcul : avec d'autres valeurs, il ne redonne pas le point d'arrêt publié. À condition d'avoir noté vous-même les valeurs à l'ouverture des mises (§5) |
| toutes les manches viennent d'une seule chaîne, fixée dès la publication de la première empreinte | Chaque graine révélée est le SHA-256 de la suivante, en remontant jusqu'à la première empreinte publiée |
| aucune graine n'est escamotée, même pour une manche invalidée | La graine d'une manche est le SHA-256 de celle de la manche suivante |
| votre encaissement automatique a été traité selon la règle | Point d'arrêt vérifié ≥ votre cible : vous devez avoir gagné ; sinon perdu. Manche à 1,00x : tout est perdu (§4) |
| les fréquences annoncées sont tenues | Sur l'historique : part des manches à 1,00x (3,96 % à 3 % de marge), part des manches à 2,00x ou plus (48,5 %), etc. (§4) |
| la marge et le multiplicateur maximal n'ont pas changé sans préavis | Comparaison des `round.betting` successifs avec les annonces (§11.1), quand la règle sera en service |
| les manches invalidées ne sont ni fréquentes ni choisies | Journal public et recalcul du point d'arrêt qu'elles auraient eu (§11.2), quand le journal existera |

### 12.2 Ce que vous devez croire sur parole

La vérification du §5 prouve une chose précise : le point d'arrêt d'une manche était fixé avant les mises et n'a pas été modifié. Elle ne prouve pas ce qui suit.

1. **Que la graine d'origine est gardée secrète.** Nous connaissons tous les points d'arrêt à venir. Une personne qui obtiendrait la graine d'origine (fuite, complicité interne) pourrait jouer en les connaissant, aux dépens de l'opérateur et sans que les autres joueurs le voient. La conservation de ce secret (§8) relève de notre exploitation ; vous ne pouvez pas la contrôler.
2. **Que la chaîne n'a pas été choisie parmi d'autres.** C'est le rôle du sel public, qui ne vaut que si la première empreinte a été publiée avant que le sel soit connu, preuve datée à l'appui. Cette procédure n'est pas encore décidée (R-10, §8). Tant qu'elle ne l'est pas, ce point repose sur notre parole ; une fois en place, il passera dans la liste du §12.1.
3. **L'heure de réception de votre encaissement manuel.** Le multiplicateur payé est celui de l'instant où **notre serveur** reçoit votre demande (§7). Le délai du réseau joue contre vous, et l'horloge est la nôtre : vous ne pouvez pas prouver qu'une demande est arrivée à temps.
4. **Le motif d'une manche invalidée.** Le journal (§11.2) montre le nombre d'invalidations et ce que chaque manche aurait donné ; il ne prouve pas qu'il y a eu une panne.
5. **Que la date d'un changement de paramètre a été choisie sans regarder les graines à venir.** Le préavis de 24 heures vous prévient ; il ne dit rien de l'intention (§11.1).
6. **Que le préavis est réellement imposé par la machine.** Vous pouvez constater qu'il est respecté, manche après manche ; vous ne pouvez pas inspecter le système qui l'impose.
7. **Que l'historique affiché est celui qui a été diffusé.** Les valeurs relues après coup dans `history.rounds` sont celles que nous déclarons avoir publiées avant les mises. Seul ce que vous avez noté vous-même à l'ouverture des mises ne dépend pas de nous. (La graine, elle, est liée à la chaîne et ne peut pas être réécrite.)
8. **Ce que font les autres.** Les mises et encaissements des autres joueurs affichés à l'écran, et le fait que les refus de mise (limites, plafond par manche) soient appliqués à tous de la même façon.
9. **Le paiement.** Cette vérification porte sur le tirage. Le crédit effectif de vos gains sur votre compte relève du portefeuille Bet360 ; vous le constatez sur votre solde, pas par ce calcul.
10. **Les règles et les montants.** Marge, multiplicateur maximal, gain maximal par mise sont des choix de l'opérateur. Ils sont publiés, pas négociés : la vérification garantit qu'ils sont appliqués tels qu'annoncés, pas qu'ils vous sont favorables. Avec une marge de 3 %, le jeu rend en moyenne 97 % des mises : sur la durée, le joueur perd.
