# @shivala/engine — moteur de manches

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §2, §3, §4, §8 (encaissement, pannes, multiplicateur maximal), §9.

## Rôle

Horloge du jeu. Fait tourner le cycle `BETTING → RUNNING → CRASHED → SETTLED`, tire le point d'arrêt à la création de la manche (via `@shivala/fairness`) et le garde en mémoire jusqu'à `CRASHED`. Un seul processus actif, un second en secours.

## État (2026-11-28)

| Tâche | Contenu | État |
| --- | --- | --- |
| J2-K1 | Machine à états de la manche | **Faite** (ce document) |
| J2-K2 | Arbitrage des encaissements (manuel, automatique, gain maximal) | À faire |
| J2-K3 | Adaptateurs Redis, battement de synchronisation | À faire |
| J3-K1, J3-K2 | Actif/secours, processus, mesures | À faire |

Tant que J2-K2 n'est pas faite : une demande d'encaissement (`gateway.cashout_requested`) est comptée et laissée sans décision ni refus, et les seuils d'une mise (`autoCashoutCents`, `forcedCashoutCents`) sont enregistrés sans être appliqués. **La machine seule ne doit donc pas être mise devant des joueurs.**

## Machine à états (J2-K1)

`RoundMachine` (`src/round-machine.ts`) est une logique **pure et déterministe** : elle ne lit ni Redis, ni base, ni réseau, ni heure système, et ne déplace aucun argent. Tout ce dont elle dépend est injecté.

| Interface injectée | Fichier | Rôle |
| --- | --- | --- |
| `Clock` | `clock.ts` | `monotonicMs()` mesure la course ; `wallClockMs()` ne sert qu'aux horodatages d'affichage et d'archive. Seul fichier du moteur qui lit l'heure système |
| `SeedSource` | `seed-source.ts` | Donne la graine de la manche suivante (`next()`), une seule fois chacune, et le sel public. `createChainSeedSource` l'adosse à une `SeedChain` et refuse un sel non conforme à `publicSaltSchema` (D-041) |
| `RoundIdSource` | `round-ids.ts` | Identifiants de manche : tirage aléatoire (production) ou compteur (tests). La source ne reçoit rien de la manche : elle ne peut rien en dériver (D-062) |
| `OutputSink` | `output.ts` | Reçoit **toutes** les sorties, dans l'ordre, en une seule suite : curseur de chaîne, événement durable, état public, message de diffusion. Chaque sortie est validée contre son schéma de `@shivala/protocol` avant de partir |
| `EngineLogger` | `logger.ts` | Journal. Ne reçoit que des identifiants, des états et des compteurs |
| Entrées (`EngineInput`) | `output.ts` | Événements du service de mises et commandes des passerelles, remis par `handle()` |

Elle se pilote par trois appels :

- `start()` ouvre la première manche ;
- `tick()` amène la manche à l'instant présent de l'horloge ;
- `handle(entrée)` prend l'heure de réception **en premier** (D-013), amène la manche à cet instant, puis applique l'entrée ;

et un quatrième, réservé au processus du moteur : `abortRound()` (manche invalidée, motif `ENGINE_ABORT`). Aucun message ne peut invalider une manche (D-056).

### Règles tenues

- **Instants exacts.** Chaque transition a lieu à son instant sur l'horloge monotone, même si le `tick` qui la constate est en retard : départ `bettingDurationMs` après l'ouverture, arrêt `elapsedMsToReach(point d'arrêt)` après le départ, `SETTLED` à la fin des `crashedDurationMs` ou à la réception de `bets.round_closed` si elle est plus tardive (D-025). La manche suivante s'ouvre à l'instant de `SETTLED`.
- **Tirage et publication, une seule fonction** (`drawRound`, `round-draw.ts`, EC-34). Elle lit `houseEdgeBps` et `maxMultiplierCents` dans la configuration de la manche, tire avec, et rend ces mêmes valeurs à publier, avec `toPublicGameConfig(config)` (D-039, D-046). Aucun autre fichier du moteur ne lit ces deux clés.
- **Configuration figée par manche** (D-030). Une version reçue pendant une manche s'applique à la suivante.
- **Fermeture des mises** (D-035). Exactement une réponse par `bets.bet_placed` : `engine.bet_registered` si elle est lue pendant `BETTING` sur l'horloge du moteur, `engine.bet_refused` sinon (une lecture à l'instant de fermeture est un refus). Idem pour l'annulation. Le registre est indexé par mise, sans unicité par joueur et emplacement (D-054).
- **Multiplicateur maximal** (D-019). Une manche qui l'atteint encaisse d'office toute mise encore active (`engine.cashout_decided`, `MAX_MULTIPLIER`), **avant** `engine.round_crashed` dans le flux.
- **Invalidation** (D-037). Depuis `BETTING` ou `RUNNING` seulement ; `engine.round_voided` révèle la graine et le point d'arrêt qu'aurait eu la manche ; la manche est `SETTLED` avec `voided` après `bets.round_closed`. Une manche arrêtée ne s'invalide plus.
- **Numérotation** (D-058, D-059). Chaque événement porte l'époque fournie au démarrage et un `seq` continu à partir de `lastEventSeq + 1`.
- **Plutôt s'arrêter que deviner** (D-030). Chaîne épuisée, indice de chaîne déjà utilisé ou non supérieur au repère du service de mises, graine dont l'empreinte ne correspond pas, identifiant invalide : la machine passe à `HALTED` entre deux manches, avec un code, et n'ouvre plus rien.

### Secret du point d'arrêt

La graine, le point d'arrêt et l'instant d'arrêt sont scellés dans `RoundSecret` (champs privés : invisibles pour `JSON.stringify`, `util.inspect`, la copie et l'énumération). Avant l'arrêt, la seule chose que le reste du moteur peut en obtenir est la réponse à « la manche est-elle arrêtée à cet instant écoulé ? », posée avec le temps réel.

- La machine n'expose **aucune échéance de la course** : ni « prochain réveil », ni durée prévue. Qui la pilote appelle `tick()` à une cadence qui ne dépend pas de la manche.
- L'objet manche ne sort pas de la machine : `roundSnapshot` rend des données simples, celles de l'état public. `Round`, `RoundSecret` et `drawRound` ne sont pas exportés par le paquet.
- La manche suivante n'est créée qu'après la révélation de la graine courante (D-062) : l'empreinte de l'une est la graine de l'autre.
- Les erreurs ne citent jamais une valeur : codes, et noms de champs seulement.

Preuves (`npm test -w @shivala/engine`) :

| Fichier | Ce qu'il prouve |
| --- | --- |
| `round-machine.soak.test.ts` | 10 000 manches sur horloge simulée : états dans l'ordre, durées, `seq`, vérification de chaque manche avec son `round.betting` (verdict `VERIFIED`) ; **toutes** les sorties, les journaux et des rendus de la machine balayés : aucune graine avant sa révélation, aucun champ de résultat pendant qu'une manche est scellée, aucune empreinte de la manche N+1 avant la graine de la manche N |
| `round-machine.secrecy.test.ts` | Non-interférence : deux machines identiques en tout sauf la graine produisent des sorties **identiques au caractère près** jusqu'à l'arrêt de la plus courte. Rien de ce qui sort avant l'arrêt ne dépend donc du résultat, pas même un délai ou un arrondi |
| `round.test.ts`, `round-secret.test.ts` | L'objet manche et son secret sous `JSON.stringify` et `util.inspect` |
| `round-machine.test.ts` | Chaque règle ci-dessus, une par une |

### Pour J2-K2, J2-K3, J2-S1, J2-S2

- **J2-K2** : `#onCashoutRequested` et le point marqué dans `#advance` (seuils atteints avant l'arrêt) ; le registre (`bet-registry.ts`) porte déjà cible, seuil et statut `CASHED`.
- **J2-K3** : un adaptateur implémente `OutputSink` (écriture atomique conditionnée à l'époque et au curseur) et appelle `handle()` de façon synchrone à la lecture de chaque entrée, après l'avoir validée contre son schéma.
- **Tests et simulation** : `ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds` sont exportés pour faire tourner la machine réelle sans attente.

## Interdits

- Aucun mouvement d'argent, aucun appel au portefeuille ni à PostgreSQL (SPEC §2, boucle d'événements).
- Le point d'arrêt ne sort du processus (réseau, Redis, journaux) qu'à `CRASHED`.
- Jamais `Date.now()` pour mesurer la course (règle ESLint active sur ce dossier) ; aucun minuteur réel dans la logique.

Tâches : `docs/PLAN.md` (J2-K*, J3-K*). Commandes : `npm test -w @shivala/engine`.
