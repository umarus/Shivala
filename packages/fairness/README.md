# @shivala/fairness — bibliothèque de tirage

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §3, §4, §2 (« Nombres »), §9 (tests) · Document joueur et arithmétique de référence : [`docs/FAIRNESS.md`](../../docs/FAIRNESS.md).

## Rôle

Fonctions pures et déterministes : point d'arrêt d'une manche, vérification d'une manche, chaîne de graines, courbe du multiplicateur. Utilisée par le moteur, la page publique de vérification et la simulation. Aucune entrée/sortie, aucune dépendance npm, aucune graine réelle.

## Node et navigateur

Le calcul a besoin de SHA-256 et de HMAC-SHA256 **synchrones**. L'API Web Crypto des navigateurs est asynchrone et `node:crypto` n'existe pas dans un navigateur. La bibliothèque passe donc par une petite interface, `HashProvider` (`sha256`, `hmacSha256`), qui a deux implémentations aux résultats identiques octet pour octet :

| Point d'entrée | Fournisseur | Dépend de | Usage |
| --- | --- | --- | --- |
| `@shivala/fairness` | `pureHashProvider` (défaut de toutes les fonctions) | Rien : SHA-256 écrit en TypeScript (`src/sha256.ts`) | Navigateur, Node, simulation |
| `@shivala/fairness/node` | `nodeHashProvider` | `node:crypto` (OpenSSL) | Node uniquement ; à passer en dernier argument si l'on préfère l'implémentation native |

- `src/node.ts` est le **seul** fichier qui importe `node:crypto` ; rien de ce qu'exporte `src/index.ts` ne l'atteint (contrôlé par `src/purity.test.ts`).
- Le reste n'utilise que des éléments standard communs à Node 22 et aux navigateurs : `BigInt`, `Uint8Array`, `TextEncoder`, et `crypto.getRandomValues` pour `generateOriginSeed` seulement.
- Les deux fournisseurs sont comparés entre eux et aux vecteurs publiés (FIPS 180-4, RFC 4231) dans `src/sha256.test.ts`. Sur des entrées courtes, l'implémentation TypeScript est plus rapide que l'appel natif (chaîne de 10 millions de graines : 5,6 s contre 12,7 s, mesure du 2026-11-28).
- Non vérifié à ce jour : exécution dans un navigateur réel (prévue avec la page de vérification, J4-I5).

## API publique (`src/index.ts`)

Conventions : une graine est une chaîne de 64 caractères hexadécimaux ; un multiplicateur est un **entier de centièmes** (237 = 2,37x) ; la marge est un **entier de points de base** (300 = 3 %). Aucun paramètre chiffré n'a de valeur par défaut dans le code. Un argument mal formé lève `FairnessInputError`, dont le message ne contient jamais de graine.

### Point d'arrêt (J1-K1)

```ts
computeCrashPoint(seed: string, publicSalt: string, houseEdgeBps: number, maxMultiplierCents: number, hash?: HashProvider): number
crashPointFromDraw(draw: number, houseEdgeBps: number, maxMultiplierCents: number): number
roundHmac(seed: string, publicSalt: string, hash?: HashProvider): string   // 64 caractères hexadécimaux
drawFromHmac(hmacHex: string): number                                      // entier de 52 bits
drawFromSeed(seed: string, publicSalt: string, hash?: HashProvider): number
seedHash(seed: string, hash?: HashProvider): string                        // SHA-256 des 32 octets
houseEdgeToBps(houseEdge: number): number                                  // 0.03 -> 300
formatMultiplierCents(multiplierCents: number): string                     // 237 -> "2.37"
```

Tout ce qui suit le HMAC est de l'arithmétique entière exacte (`BigInt`) : pas de nombre à virgule, donc pas d'erreur autour d'une frontière de centième. Le détail est dans `docs/FAIRNESS.md` §6.

### Vérification d'une manche (J1-K1)

```ts
verifyRound(input: RoundVerificationInput, hash?: HashProvider): RoundVerification
verifyChainLink(seed: string, previousSeed: string, hash?: HashProvider): boolean

interface RoundVerificationInput {
  seed: string;                     // graine révélée
  previousSeed: string;             // empreinte publiée avant la manche = graine de la manche précédente
  publicSalt: string;
  houseEdgeBps: number;
  maxMultiplierCents: number;
  claimedCrashPointCents?: number;  // point d'arrêt annoncé, facultatif
}
interface RoundVerification {
  valid: boolean;                   // chaînage correct et point d'arrêt annoncé conforme (s'il est fourni)
  chainValid: boolean;
  seedHash: string;
  crashPointCents: number;          // recalculé
  crashPointMatches: boolean | null;
}
```

Une vérification en échec est un résultat (`valid: false`), pas une exception.

### Chaîne de graines (J1-K2)

```ts
buildSeedChain(originSeed: string, length: number, options?: { checkpointInterval?: number; hash?: HashProvider }): SeedChain
generateOriginSeed(): string

class SeedChain {
  readonly length: number;
  readonly checkpointInterval: number;
  readonly commitment: string;                        // SHA-256(graine[0]) : première empreinte à publier
  seedAt(index: number): string;                      // graine de la manche d'indice donné
  seedHashAt(index: number): string;                  // empreinte à publier avant cette manche
  seeds(fromIndex?: number, toIndex?: number): Generator<{ index: number; seed: string }>;  // ordre de jeu
  toJSON(): { length: number; checkpointInterval: number; commitment: string };
}
```

- Indices : `graine[length-1]` est la graine d'origine, `graine[i-1] = SHA-256(graine[i])`, la manche d'indice `i` (`rounds.chain_index`) joue `graine[i]`. On fabrique du plus grand indice vers 0 et on joue de 0 vers le plus grand.
- Mémoire : seuls des points de reprise sont gardés, un tous les `checkpointInterval` indices (par défaut `ceil(sqrt(length))`). Lire une graine coûte au plus `checkpointInterval − 1` empreintes ; `seeds()` ne garde qu'un bloc à la fois.
- `buildSeedChain` est synchrone et coûte `length` empreintes (5,6 s pour 10 millions) : à lancer une fois au démarrage, hors de la boucle des manches.
- **Secret.** Une instance contient de quoi prédire les manches à venir. Ses champs sont privés et `toJSON()` ne rend que des informations publiques ; la bibliothèque n'écrit rien nulle part. Le stockage de la graine d'origine relève du moteur et de l'exploitation.
- Longueur proposée pour la production : 10 000 000 (`docs/FAIRNESS.md` §8).

### Courbe du multiplicateur (J1-K3, D-017)

```ts
type MultiplierRounding = 'floor' | 'nearest' | 'ceil';
DEFAULT_MULTIPLIER_ROUNDING: MultiplierRounding   // 'floor' : décision R-3 du 2026-11-28

multiplierAt(elapsedMs: number, growthRatePerMs: number): number          // réel, pour l'animation
multiplierCentsAt(elapsedMs: number, growthRatePerMs: number, rounding?: MultiplierRounding): number
elapsedMsToReach(multiplierCents: number, growthRatePerMs: number): number // millisecondes, réel
```

- `multiplierCentsAt` est le multiplicateur d'un encaissement manuel reçu `elapsedMs` après le départ. L'arrondi reste un paramètre.
- Garantie testée pour chaque centième de 1,00x à 1 000,00x : `multiplierCentsAt(elapsedMsToReach(c, g), g, 'floor') === c`, et un instant antérieur d'au moins 1 ms donne strictement moins.
- La courbe utilise des flottants (`Math.exp`) : la valeur du serveur fait foi, celle du client sert à l'affichage.
- Le calcul du gain (`amount × multiplierCents / 100`, arrondi à l'inférieur) n'est **pas** ici : il existe en un seul endroit, dans le service de mises (CONVENTIONS §4).

### Divers

`HashProvider`, `pureHashProvider`, `sha256`, `hmacSha256`, `bytesToHex`, `hexToBytes`, `FairnessInputError`, les constantes `DRAW_BITS`, `DRAW_HEX_LENGTH`, `DRAW_RANGE`, `BASIS_POINTS_SCALE`, `CENTS_PER_UNIT`, `MIN_CRASH_POINT_CENTS`, `SEED_BYTES`, `SEED_HEX_LENGTH`, et les types et validateurs des vecteurs (ci-dessous).

## Vecteurs figés (`vectors/*.json`)

Exportés par le paquet (`@shivala/fairness/vectors/<fichier>.json`) et partagés avec la seconde implémentation (J1-S1). Ils ne changent plus : un changement de résultat est un changement de contrat.

| Fichier | Contenu | Validateur |
| --- | --- | --- |
| `crash-point-from-draw.json` | 34 cas, tirage de 52 bits → point d'arrêt (U = 0, U maximal, frontières, plafond, pièges flottants) | `parseDrawVectors` → `DrawVector[]` |
| `crash-point.json` | 42 cas, graine + sel → HMAC, tirage, point d'arrêt | `parseCrashPointVectors` → `CrashPointVector[]` |
| `chain.json` | Chaîne complète de 12 graines de test, avec empreintes et points d'arrêt | `parseChainVector` → `ChainVector` |

Chargement dans un test Node : `JSON.parse(readFileSync(new URL(import.meta.resolve('@shivala/fairness/vectors/chain.json')), 'utf8'))`, puis le validateur.

## Outil de vérification en ligne de commande

```
npm run verify-round -w @shivala/fairness -- \
  --seed <hex64> --previous-seed <hex64> --salt <texte> \
  --house-edge-bps 300 --max-multiplier-cents 100000 [--crash-point 24.51]
```

La commande compile le paquet puis lance `dist/cli/verify-round-main.js`. Elle affiche le point d'arrêt recalculé et « chaîne valide » ; code de sortie 0 (vérifiée), 1 (échec : graine altérée ou point d'arrêt différent), 2 (arguments invalides). La logique est dans `src/cli/verify-round.ts` (pure, testée) ; `verify-round-main.ts` ne fait qu'écrire sur la sortie.

## Fichiers

| Fichier | Contenu |
| --- | --- |
| `src/crash-point.ts` | Tirage et point d'arrêt |
| `src/verify-round.ts` | Vérification d'une manche |
| `src/hash-chain.ts` | Chaîne de graines (le nom `seed-chain.ts` est exclu par le `.gitignore` du dépôt) |
| `src/multiplier-curve.ts` | Courbe et son inverse |
| `src/hash.ts`, `src/sha256.ts`, `src/node.ts` | Interface de hachage et ses deux implémentations |
| `src/vectors.ts` | Types et validateurs des vecteurs |
| `src/cli/` | Outil de vérification |
| `src/test-support/` | Aides de test (générateur pseudo-aléatoire à graine fixe, lecture des vecteurs) ; exclues de la compilation |

## Commandes et durées

`npm test -w @shivala/fairness` : 150 tests, environ 8 s, dont 4,7 s pour le test sur 1 000 000 de tirages. Les tests n'écrivent aucun fichier.

Tâches : `docs/PLAN.md` (J1-K1, J1-K2, J1-K3).
