# @shivala/engine — moteur de manches

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §2, §3, §4, §8 (encaissement, pannes, multiplicateur maximal), §9.

## Rôle

Horloge du jeu. Fait tourner le cycle `BETTING → RUNNING → CRASHED → SETTLED`, tire le point d'arrêt à la création de la manche (via `@shivala/fairness`) et le garde en mémoire jusqu'à `CRASHED`. Un seul processus actif, un second en secours.

## État (2026-12-01)

| Tâche | Contenu | État |
| --- | --- | --- |
| J2-K1 | Machine à états de la manche | **Faite** (ce document) |
| J2-K2 | Arbitrage des encaissements (manuel, automatique, gain maximal) | **Faite** |
| J2-K3 | Adaptateurs Redis, écriture conditionnelle, battement de synchronisation, assemblage | **Faite** |
| J3-CK1 | Essais qui agissent sur tout le serveur Redis isolés dans une seconde passe (D-088, EC-55) | **Faite** |
| J3-K1 | Reprise de la manche interrompue (EC-52, EC-53) ; moteur actif et secours sous verrou | **Faite**, à confirmer par le testeur |
| J3-K2 | Processus, source de la chaîne, mesures | À faire |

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

La graine, le point d'arrêt et l'instant d'arrêt sont scellés dans `RoundSecret` (champs privés : invisibles pour `JSON.stringify`, `util.inspect`, la copie et l'énumération). Avant l'arrêt, le reste du moteur ne peut lui poser que trois questions, toutes avec le temps réellement écoulé : « la manche est-elle arrêtée à cet instant ? », « quel est le multiplicateur d'un encaissement reçu à cet instant ? » (la courbe, publique tant que la manche court) et « ce seuil, que la courbe a atteint, est-il gagné ? » (répond toujours non avant que la courbe l'atteigne). Aucune ne renseigne sur un instant qui n'est pas encore venu.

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

## Arbitrage des encaissements (J2-K2)

Le moteur décide seul d'un encaissement (D-013) et ne déplace aucun argent : une décision est un événement `engine.cashout_decided` qui porte un multiplicateur en centièmes. Le gain est calculé par le service de mises.

| Cas | Règle | Nature |
| --- | --- | --- |
| Demande du joueur (`gateway.cashout_requested`) | Heure prise à la réception, en tête de `handle()`. Multiplicateur = courbe à cette heure, **arrondie au centième inférieur** (D-021). Reçue à l'instant d'arrêt ou après : refusée `CASHOUT_TOO_LATE` (SPEC §8), et ce refus ne part qu'après que la machine a elle-même émis l'arrêt | `MANUAL` |
| Cible automatique | Décidée **au multiplicateur exact demandé**, dès qu'un `tick` ou une entrée constate que la courbe l'a atteint, sans connexion du joueur. Cible égale au point d'arrêt : gagnée (D-020) | `AUTO` |
| Gain maximal par mise | Décidée d'office au seuil `forcedCashoutCents` fourni par le service de mises (D-032) ; il l'emporte s'il est atteint avant la cible ; au même multiplicateur, c'est la cible qui s'applique | `MAX_PAYOUT` |
| Multiplicateur maximal | Toute mise encore active est encaissée à ce multiplicateur (D-019) | `MAX_MULTIPLIER` |
| Manche à 1,00x | Rien n'est gagné, aucune décision (D-022) | — |

- **Une décision par mise.** Une demande rejouée avec le même `requestId` reçoit la réponse de la première fois : pas de seconde décision, et le même refus. Les réponses sont gardées pour la manche en cours.
- **Refus typés**, envoyés au seul joueur qui a demandé (`bet.cashout_rejected`) : `BET_NOT_FOUND` (mise inconnue ou d'un autre joueur, sans distinction), `BET_NOT_ACTIVE` (déjà encaissée ou retirée), `ROUND_NOT_RUNNING`, `CASHOUT_TOO_LATE`.
- **Les décisions précèdent l'arrêt de leur manche dans le flux**, y compris celles qui tombent au point d'arrêt exactement ; elles ne partent qu'à l'instant où la courbe atteint leur multiplicateur.
- **Une seule réponse par mise soumise** (D-064, S-5) : un `bets.bet_placed` relu, pendant la manche ou pour une autre manche, n'a pas de seconde réponse.
- **Jamais au-dessus du point d'arrêt.** Tout multiplicateur d'une décision sort de `RoundSecret` (`cashoutCentsAt`, `reachesThreshold`) ou du résultat révélé à l'arrêt ; le scellé ne répond jamais au-dessus du point d'arrêt.

| Fichier | Ce qu'il prouve |
| --- | --- |
| `cashout-arbitration.test.ts` | Chaque règle, une par une : 1 ms avant l'arrêt accepté, 1 ms après refusé ; multiplicateur de l'heure de réception ; cible à 2,00x décidée à 200 centièmes sans connexion ; même `requestId` deux fois, une décision ; gain maximal, une décision d'office ; D-054 ; D-064 |
| `cashout-arbitration.property.test.ts` | **100 000 manches**, instants de réception aléatoires (fractions de milliseconde, serrés autour de l'instant d'arrêt), seuils serrés autour du point d'arrêt : aucune décision au-dessus du point d'arrêt ni du multiplicateur maximal ; chaque décision et chaque refus est celui que donne un modèle des règles écrit à part ; `CASHOUT_TOO_LATE` seulement après l'arrêt |
| `round-secret.test.ts` | Les deux questions de l'arbitrage ne regardent pas en avant ; la borne au point d'arrêt ne joue jamais (200 000 tirages jusqu'au dernier nombre flottant avant l'arrêt) |
| `cashout-arbitration.perf.test.ts` | 10 000 mises actives : durée d'un `tick` |

### Pour J2-S1, J2-S2

- **Tests et simulation** : `ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds` sont exportés pour faire tourner la machine réelle sans attente.

## Adaptateurs Redis et moteur assemblé (J2-K3)

`createEngineRuntime` (`src/engine-runtime.ts`) est le point d'entrée : il prend l'époque, lit la position de départ dans Redis, puis assemble la machine à états et ses adaptateurs. Le moteur ne lit ni base ni portefeuille (D-030) : tout lui vient de Redis.

| Fichier | Rôle |
| --- | --- |
| `redis/scripts.ts` | Les deux scripts Lua. **Toute écriture du moteur passe par `ENGINE_WRITE_SCRIPT`**, et par rien d'autre |
| `redis/engine-writer.ts` | `RedisEngineWriter` : l'`OutputSink` de la machine. Met les sorties en file dans l'ordre, les envoie par lots atomiques |
| `redis/input-reader.ts` | Lit `bets-events` et `engine-commands` (groupe `engine`), valide chaque entrée contre son schéma avant de la remettre à la machine |
| `redis/startup.ts` | Prise de l'époque et position de départ : configuration, curseur des événements, curseur de chaîne, manche laissée en cours |
| `redis/recovery.ts` | Lecture de la fin des événements et règle qui dit dans quel état la dernière manche a été laissée (J3-K1) |
| `redis/active-lock.ts`, `engine-candidate.ts` | Verrou du moteur actif et candidat (secours puis actif) (J3-K1) |
| `redis/connection.ts` | Connexion Redis du moteur (nommée `shivala-engine`, sans renvoi automatique d'une commande dont la réponse est perdue) |
| `engine-runtime.ts` | Assemblage, boucle de sondage, lecture bloquante, battement |

### Ce que le moteur écrit, et où

| Sortie de la machine | Destination Redis | Forme |
| --- | --- | --- |
| Événement durable | Flux `REDIS_STREAMS.engineEvents`, puis `REDIS_KEYS.engineEventCursor` | `XADD … * payload <JSON>` ; curseur `{engineEpoch, lastSeq}` |
| Curseur de chaîne | `REDIS_KEYS.chainCursor` | JSON, avant l'ouverture de la manche (D-030) |
| État public | `REDIS_KEYS.roundSnapshot` | JSON (`PublicRoundSnapshot`) |
| Diffusion (`round.*`, `bet.cashout_rejected` au seul joueur concerné, `sync.heartbeat`) | Canal `REDIS_PUBSUB_CHANNELS.broadcast` | Enveloppe JSON |
| Accusé d'une entrée lue | `XACK` sur le flux d'entrée, groupe `engine` | — |

Le message d'une entrée de flux est le JSON du champ **`payload`** (`STREAM_PAYLOAD_FIELD`), sur les trois flux. Aucune clé n'a de durée de vie ; aucun flux n'est tronqué par le moteur.

### Écriture conditionnelle : deux moteurs n'écrivent jamais ensemble (D-058, D-059, EC-32)

- **Un lot, un script.** Tout ce que la machine laisse sortir pendant un `tick()` ou un `handle()` part dans un seul appel de script, exécuté seul par Redis. Le script vérifie d'abord que `REDIS_KEYS.engineEpoch` vaut l'époque du moteur ; puis que les `seq` du lot continuent le curseur sans trou ; puis que l'indice de chaîne dépasse strictement celui déjà écrit. Une condition fausse : **rien** du lot n'est écrit (`STALE_EPOCH`, `SEQ_MISMATCH`, `CHAIN_INDEX_NOT_INCREASING`).
- **Tout est sous la même condition** : événement, curseur des événements, curseur de chaîne, état public, diffusion, accusé de lecture. Un moteur destitué n'écrit plus rien et n'acquitte plus rien ; les entrées qu'il a lues restent en attente pour son successeur (même nom de consommateur, entrées en attente relues d'abord).
- **Une époque se prend une fois.** Au démarrage, `CLAIM_EPOCH_SCRIPT` n'accepte qu'une époque **strictement supérieure** à celle de Redis, et l'y inscrit : démarrer un moteur destitue les précédents. L'époque est soit fournie (`createEngineRuntime`), soit incrémentée avec la prise du verrou (`createEngineCandidate`, plus bas) ; les écritures sont les mêmes dans les deux cas.
- **Une transition n'est jamais coupée en deux lots.** Une file plus longue que la taille d'un lot est coupée ailleurs qu'au milieu d'un groupe `[curseur de chaîne] événement, état public, [annonce]` (`cutOf`) : les événements et l'état public disent toujours la même chose, ce sur quoi la reprise s'appuie.
- **Premier refus, arrêt définitif.** Au premier lot refusé, ou à la première erreur d'écriture (issue inconnue), l'écrivain vide sa file et n'envoie plus rien ; le moteur s'arrête (`stopReason`). Il ne réessaie pas : la reprise est une bascule (J3-K1).
- **Accusé après la réponse.** L'accusé d'une entrée suit, dans la file, les sorties qui lui répondent : une entrée n'est jamais acquittée avant que sa réponse soit écrite. Relue après un arrêt, elle reçoit la réponse que donnent les règles (D-064, S-5).

### Démarrage : plutôt s'arrêter que deviner (D-030, D-058)

`EngineStartupError` avec un code, et rien n'est écrit, si : la configuration manque ou n'est pas valide ; l'époque fournie n'est pas supérieure à celle de Redis ; le curseur des événements est absent alors que des manches existent (flux non vide, curseur de chaîne présent ou repère du service de mises) ; il vient d'une époque non inférieure ; il ne désigne pas le dernier événement du flux ; le curseur de chaîne est absent alors que des manches existent, ou inférieur au repère. Sinon le moteur continue à `lastSeq + 1` et à l'indice de chaîne suivant.

### Reprise de la manche interrompue (J3-K1 ; SPEC §8 « Pannes », D-037, D-059 E-4, D-086 point 3 ; EC-52, EC-53)

Un moteur qui démarre — époque fournie ou prise avec le verrou, peu importe — traite **d'abord** la manche que son prédécesseur a laissée en cours, puis seulement ouvre la sienne, à l'indice de chaîne **suivant**.

| État laissé (dernière transition **écrite**) | Ce que fait le moteur qui reprend |
| --- | --- |
| Aucune manche, ou dernière manche archivée | Ouvre une manche |
| `BETTING` ou `RUNNING` | **Son premier événement est `engine.round_voided`** (`reason: ENGINE_FAILOVER`, `voidedInState` = l'état laissé, graine et point d'arrêt révélés), avec l'état public et `round.voided` dans le même lot ; puis `engine.round_settled` (`voided: true`) à la réception de `bets.round_closed` ; puis la manche suivante |
| `CRASHED` | Rien n'est écrit au démarrage : le résultat est acquis (D-037). `engine.round_settled` à la réception de `bets.round_closed`, une fois écoulé ce qui reste de `crashedDurationMs` depuis l'arrêt |
| Invalidée, pas encore archivée | Aucune seconde invalidation. `engine.round_settled` (`voided: true`) à la réception de `bets.round_closed` |

- **Le moteur ne déplace aucun argent.** Il écrit les événements ; le service de mises les applique (remboursement des mises encore actives, encaissements confirmés conservés) et réécrit `bets.round_closed` jusqu'à `engine.round_settled`.
- **Ce qui fait foi : ce qui a été écrit.** Une décision d'encaissement écrite avant l'arrêt reste acquise ; une transition ou une décision restée dans la mémoire du moteur arrêté n'a jamais existé.
- **D'où vient l'état laissé.** De la fin du flux des événements (`readLastRoundTail`, lecture seule), recoupée avec l'état public et le curseur de chaîne, écrits dans les mêmes lots. S'ils se contredisent, le moteur ne démarre pas : `ROUND_STATE_MISMATCH`, `ROUND_SNAPSHOT_INVALID`, `EVENT_STREAM_UNREADABLE`, `EVENT_STREAM_NOT_CONTIGUOUS`, `EVENT_STREAM_INCONSISTENT`, `LAST_ROUND_UNREADABLE`. Si la chaîne de graines ou le sel fournis ne sont pas ceux de la manche interrompue : `INTERRUPTED_ROUND_SEED_MISMATCH`, `INTERRUPTED_ROUND_OUTCOME_MISMATCH`. Rien n'est écrit dans ces cas.
- **Les entrées laissées sans réponse** (lues par le moteur arrêté sans accusé, ou jamais lues) sont relues : une mise ou une annulation pour la manche reprise reçoit `BETTING_CLOSED`, une demande d'encaissement `BET_NOT_FOUND` (le moteur qui reprend ne connaît pas les mises de la manche : elles étaient dans la mémoire de l'autre).
- **Idempotente.** L'invalidation est un seul lot atomique, sous condition d'époque et de numéro. Un moteur tué avant ce lot laisse la manche telle qu'il l'a trouvée ; tué après, il la laisse « invalidée, pas archivée », et son successeur ne l'invalide pas une seconde fois.
- **Jamais la manche d'un moteur en fonction.** L'état laissé n'est lu qu'**après** la prise de l'époque : à cet instant plus aucune écriture d'une époque inférieure n'aboutit, la manche trouvée ne peut plus avancer. Un moteur dont l'époque n'est pas la plus récente ne démarre pas, ou n'écrit rien (`STALE_EPOCH`).
- **Secret.** La seule graine révélée par une reprise est celle de la manche interrompue : la seule graine tirée avant `start()`, à l'indice de chaîne de l'événement d'ouverture de cette manche, et dont l'empreinte doit être celle publiée à cette ouverture. Elle sort dans le lot qui invalide la manche, pas avant ; aucune mise ni aucun encaissement de cette manche n'est plus décidé ensuite.

### Moteur actif et secours (J3-K1, D-059)

`createEngineCandidate(options)` (mêmes options que `createEngineRuntime`, sans l'époque) puis `start()` : le processus attend en secours et tente de prendre le verrou `shivala:engine:active-lock` toutes les `lockAcquireIntervalMs` (500 ms). Le verrou vit `lockLifeMs` (3 000 ms) et le moteur actif le renouvelle toutes les `lockRenewIntervalMs` (1 000 ms).

- **Prendre le verrou incrémente l'époque, dans le même script.** Le verrou dit qui peut essayer ; l'époque dit qui peut écrire. Un moteur figé plus longtemps que la vie de son verrou ne nuit pas en se réveillant : sa prochaine écriture est refusée (`STALE_EPOCH`), son prochain renouvellement échoue (`LOCK_LOST`), il s'arrête.
- **Bascule mesurée :** moteur actif tué en `BETTING`, `RUNNING` ou `CRASHED`, le secours ouvre une manche 2,2 à 2,8 s après (réglages par défaut ; la borne est la vie du verrou plus un intervalle d'essai, soit 3,5 s, plus le délai de `bets.round_closed`).
- **Arrêt propre** (`stop()`) : le moteur s'arrête, le verrou est rendu, le secours reprend aussitôt. La manche en cours est invalidée par le suivant, motif `ENGINE_FAILOVER` (D-056, règle 3).
- **Un candidat n'est actif qu'une fois.** Quand son moteur s'arrête (demande, destitution, erreur d'écriture, verrou perdu), il rend le verrou et se termine (`stopped`) : c'est le processus (J3-K2) qui décide de la suite, pas une boucle.
- **Époque « brûlée » (D-078 point 5).** La configuration est lue **avant** la tentative : sans configuration valide, ni verrou ni époque ne sont pris. Tout autre refus de démarrer est constaté après la prise de l'époque : elle n'est alors utilisée par personne — sans conséquence, une époque n'a qu'à être supérieure à la précédente — et le verrou est rendu aussitôt (`STARTUP_REFUSED`).
- **Durée de vie.** Le verrou est la **seule** clé du moteur qui expire ; sa durée est une constante du processus, la même pour toutes les manches.
- **Nom de la clé :** défini ici (`ENGINE_ACTIVE_LOCK_KEY`), pas encore dans `REDIS_KEYS` (demande à Awa). Qui peut supprimer cette clé ou écrire l'époque peut destituer le moteur actif : droits Redis du seul compte du moteur (D-060, J3-A1).

### Temps et secret

- La machine est sondée toutes les `tickIntervalMs` (10 ms, constante du processus) ; la lecture bloquante attend au plus `readBlockMs` (1 000 ms, constante). **Aucun minuteur n'est armé pour un instant d'une manche**, et aucune clé n'expire.
- Le battement `sync.heartbeat` part toutes les `syncIntervalMs` de l'horloge monotone depuis le démarrage du moteur, avec l'heure serveur et l'état public de la manche.
- L'adaptateur n'ajoute rien à ce que la machine laisse sortir : il ne voit jamais l'objet manche.

### Preuves

`npm test -w @shivala/engine` (sans Redis) : `redis/scripts.test.ts`, `redis/input-reader.test.ts`, `redis/startup.test.ts`.

`npm run test:integration` (Redis réel ; `REDIS_URL`, `CONVENTIONS.md` §8), **deux fichiers, deux passes** (J3-CK1, D-088, EC-55) :

- `redis/engine-redis.integration.test.ts`, **passe parallèle**, à côté des fichiers des autres espaces de travail : la suite `adapters`. La base logique du fichier isole ses clés et ses flux ; ce qu'elle n'isole pas l'est par `createTestEngineIdentity()` (`testing/redis-harness.ts`) : chaque moteur d'essai porte **un nom de connexion propre** et publie sur **un canal de diffusion propre** (le seul argument qui nomme le canal est remplacé en route ; les scripts du moteur restent les vrais).
- `redis/engine-redis.exclusive.integration.test.ts`, **seconde passe, seul sur le serveur** : les suites `monitor`, `secrecy` (`MONITOR`, `PSUBSCRIBE *` : elles voient toutes les bases logiques) et `realtime` (`CLIENT LIST` puis `CLIENT KILL ID` — une connexion n'est coupée que par son identifiant, trouvée sous le nom de l'essai — et durées réelles à ± 50 ms).

| Suite | Ce qu'elle prouve |
| --- | --- |
| `engine-redis.adapters.suite.ts` | `seq` 1, 2, 3… sans trou ni doublon sur une suite de manches ; curseurs et état public ; mises et encaissements par les flux ; refus au seul joueur concerné ; entrée non valide écartée ; consommateur arrêté puis relancé ; **époque changée : aucune écriture de l'ancien moteur n'aboutit, rien n'apparaît nulle part** ; ancien moteur figé pendant une reprise puis relâché ; 2 000 tentatives d'un écrivain destitué pendant que son successeur écrit ; trois écrivains sous la même époque ; refus de démarrer |
| `engine-takeover.integration.test.ts` (passe parallèle, horloge manuelle) | **Reprise** : moteur tué dans chacun des états laissés ; invalidation, état public et annonce dans le même lot ; graine vérifiée par `verifyRound` ; décision écrite avant l'arrêt conservée ; entrées en attente refusées et acquittées ; **idempotence** (moteur tué avant son premier lot, après l'invalidation, après le règlement) ; **jamais la manche d'un moteur en fonction** (époque non supérieure : rien n'est écrit ; deux moteurs lisent la même manche : une seule invalidation) ; aucune graine d'une manche ultérieure nulle part ; autre chaîne de graines : refus |
| `engine-standby.integration.test.ts` (passe parallèle, temps réel) | Verrou : un seul détenteur, époque nouvelle à chaque prise, renouvellement ; deux candidats ; **moteur actif tué en `BETTING`, `RUNNING`, `CRASHED` : manche ouverte par le secours en moins de 10 s (mesuré)** ; verrou perdu par un moteur vivant ; arrêt propre ; pas de configuration ; démarrage refusé |
| `engine-redis.monitor.suite.ts` | Curseur de chaîne écrit avant l'annonce de la manche, dans le même lot atomique (vu par `MONITOR`) |
| `engine-redis.secrecy.suite.ts` | **Balayage** de tout ce que Redis voit et contient pendant 1 000 manches (`MONITOR`, `PSUBSCRIBE *`, vidage de la base après chaque pas) : aucune graine avant l'événement qui la révèle, aucun champ de résultat pendant qu'une manche est scellée, aucune durée de vie, aucune clé ni commande inattendue. **Non-interférence** : deux moteurs qui ne diffèrent que par la graine laissent dans Redis des transcriptions identiques au caractère près, pas à pas, jusqu'à l'arrêt de la plus courte. Le balayage est essayé contre des fuites plantées |
| `engine-redis.realtime.suite.ts` | En temps réel (horloge système, minuteur, lecture bloquante) : battement à 1 000 ms ± 50 ms ; manches enchaînées ; commande d'encaissement lue et décidée ; moteur destitué qui s'arrête seul |

`ENGINE_SECRECY_ROUNDS` change le nombre de manches du balayage (1 000 par défaut).

### Limites connues

- **Mises de la manche reprise.** Le moteur qui reprend ne reconstruit pas le registre des mises de la manche interrompue : il n'en a pas besoin pour l'invalider ou la régler, mais une demande d'encaissement relue pour elle reçoit `BET_NOT_FOUND` et non `ROUND_NOT_RUNNING`. Aucun argent n'en dépend.
- **Flux tronqué.** La reprise a besoin de l'événement d'ouverture de la dernière manche : la troncature de `engine-events` (D-079, J5-K1) ne doit jamais l'atteindre. S'il manque, le moteur ne démarre pas (`LAST_ROUND_UNREADABLE`).
- **Secours, essais.** Le secours est prouvé dans un même processus, moteur « tué » par coupure de sa connexion et verrou laissé à expirer. Les mêmes scénarios sur des processus réels (`SIGKILL`, `SIGSTOP`) demandent le point d'entrée du processus : J3-K2, puis le testeur.
- **Processus, source de la chaîne, mesures** : J3-K2.
- **Erreur d'écriture** : arrêt, sans nouvelle tentative.

## Interdits

- Aucun mouvement d'argent, aucun appel au portefeuille ni à PostgreSQL (SPEC §2, boucle d'événements).
- Le point d'arrêt ne sort du processus (réseau, Redis, journaux) qu'à `CRASHED`.
- Jamais `Date.now()` pour mesurer la course (règle ESLint active sur ce dossier) ; aucun minuteur réel dans la logique.

Tâches : `docs/PLAN.md` (J2-K*, J3-CK1, J3-K*). Commandes : `npm test -w @shivala/engine` ; `npm run test:integration` (Redis).
