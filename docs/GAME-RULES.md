# Règles du jeu, paramètres et cas limites

Auteur : Awa. Tiré de [`SPEC.md`](SPEC.md), qui fait foi : ce document reformule et rassemble, il n'ajoute aucune règle. Ce que la spécification laissait ouvert a été soumis au décideur produit : ses réponses du 2026-11-28 sont des règles (§6.2), consignées dans [`DECISIONS.md`](DECISIONS.md). Ce qui reste ouvert est marqué **« À DÉCIDER PAR LE PRODUIT »** (§5.2, §6.3) et n'est pas implémenté tant que le décideur n'a pas tranché.

## 1. Le jeu en bref

Un aventurier court dans la jungle, poursuivi par des animaux. Un multiplicateur part de 1,00x et monte tant qu'il court. Le joueur mise avant le départ et encaisse quand il veut pendant la course : son gain vaut sa mise multipliée par le multiplicateur au moment de l'encaissement. Si l'animal rattrape l'aventurier avant qu'il ait encaissé, la mise est perdue.

Le moment de la capture (le « point d'arrêt ») est tiré par le serveur avant le début de la manche, d'une manière que le joueur peut vérifier après coup (§4).

## 2. Cycle d'une manche (SPEC §3)

| État | Ce qui se passe | Durée | Le joueur peut |
| --- | --- | --- | --- |
| `BETTING` | Empreinte de la graine, marge et multiplicateur maximal de la manche publiés (D-039), ainsi que ses limites de mise et le coefficient de la courbe (D-046) ; mises ouvertes | 6 s | Miser, annuler |
| `RUNNING` | Le multiplicateur monte depuis 1,00x | Jusqu'au point d'arrêt | Encaisser |
| `CRASHED` | Point d'arrêt atteint, graine révélée | 3 s | Rien |
| `SETTLED` | Gains crédités, manche archivée, suivante créée | Immédiat | Rien |

Toujours dans cet ordre ; seul le moteur change d'état.

Multiplicateur, avec t en millisecondes depuis le début de la montée : `m(t) = exp(0,00006 × t)`. Repères : 2x en 11,6 s, 10x en 38,4 s, 100x en 76,8 s. Le coefficient règle le rythme, pas la marge.

## 3. Miser et encaisser

- **Deux mises au plus par manche et par joueur** : emplacements (`slot`) 1 et 2 (SPEC §5, §7).
- **Une mise refusée ou annulée libère son emplacement** : le joueur peut remiser aussitôt dans le même emplacement de la même manche, tant que les mises sont ouvertes (décision produit D-054). Seule une mise en attente, en jeu, encaissée, perdue ou remboursée occupe l'emplacement ; tant qu'une annulation attend la confirmation du moteur, la mise l'occupe encore.
- **Mise acceptée seulement après débit réussi** du portefeuille. Sans réponse du portefeuille à la fermeture des mises : mise refusée, débit annulé (SPEC §6).
- **Annulation** possible pendant `BETTING` uniquement ; le débit est annulé (SPEC §5, §6).
- **Encaissement manuel** : le multiplicateur retenu est celui calculé à l'heure de réception par le serveur — précisément par le moteur, sur son horloge (D-013) —, arrondi à l'inférieur à deux décimales (R-3). Une demande reçue après l'instant d'arrêt est refusée (SPEC §8).
- **Encaissement automatique** : fixé au moment de la mise (`autoCashout`), exécuté par le serveur au multiplicateur exact demandé, même si le joueur est déconnecté (SPEC §8). Cible minimale : 1,01x (R-4). Gagné si le point d'arrêt est supérieur ou égal à la cible (R-2).
- **Encaissement d'office** : quand `amount × multiplicateur` atteint le gain maximal par mise, le joueur reçoit exactement ce plafond (SPEC §8, Q-11) ; quand la course atteint le multiplicateur maximal, toute mise encore active est encaissée à ce multiplicateur (R-1).
- **Joueur déconnecté** : ses mises restent actives ; sans encaissement automatique, elles courent jusqu'à l'arrêt (SPEC §8).
- **Gain** = mise × multiplicateur d'encaissement, en francs CFA entiers (SPEC §1), arrondi à l'inférieur au franc (R-3) et plafonné au gain maximal par mise : `min(floor(amount × multiplierCents / 100), maxPayoutPerBet)`.
- **Demande rejouée** (même `requestId`) : même réponse, aucun second effet (SPEC §1, §5).
- **Unités dans les messages.** `autoCashout`, `multiplier` et `crashPoint` sont des entiers de centièmes (2,50x s'écrit `250`) sous les noms de la spécification (D-045) ; le panneau de mise affiche la cible renvoyée par `bet.accepted`.

Statuts d'une mise (SPEC §7) : `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `CANCELLED`, `REFUNDED`. La spécification ne définit pas les transitions ; elles sont figées par le contrat de J1-A1, sous forme de données (`BET_STATUS_TRANSITIONS` dans `@shivala/protocol`). Tout passage absent de ce tableau est interdit.

| Statut | Sens |
| --- | --- |
| `PENDING` | Demande reçue, débit en cours ou en attente de la prise en compte par le moteur |
| `ACTIVE` | Débitée et prise en compte par le moteur avant le début de la course |
| `CASHED` | Encaissée (manuel, automatique ou d'office) ; gain dû |
| `LOST` | Encore active à l'arrêt |
| `CANCELLED` | N'a pas joué : annulée par le joueur pendant `BETTING`, débit refusé, ou arrivée trop tard ; tout débit est annulé. **Seul statut qui libère l'emplacement** (D-054) |
| `REFUNDED` | Remboursée parce que la manche a été invalidée |

| De | Vers | Déclencheur | Mouvement portefeuille |
| --- | --- | --- | --- |
| `PENDING` | `ACTIVE` | Débit réussi **et** mise prise en compte par le moteur | — (le débit a eu lieu en `PENDING`) |
| `PENDING` | `CANCELLED` | Débit refusé par le portefeuille (solde insuffisant, joueur bloqué) | Aucun n'est dû ; une **annulation de sûreté** est envoyée quand même (D-081) : sans effet si le débit a bien été refusé |
| `PENDING` | `CANCELLED` | Portefeuille sans réponse exploitable à la fermeture des mises | Annulation |
| `PENDING` | `CANCELLED` | Mise reçue par le moteur après la fermeture | Annulation |
| `PENDING` | `REFUNDED` | Manche invalidée | Annulation |
| `ACTIVE` | `CANCELLED` | Annulation par le joueur pendant `BETTING`, confirmée par le moteur | Annulation |
| `ACTIVE` | `CASHED` | Décision d'encaissement du moteur | Crédit du gain |
| `ACTIVE` | `LOST` | Arrêt de la manche | Aucun |
| `ACTIVE` | `REFUNDED` | Manche invalidée | Annulation |

`CASHED`, `LOST`, `CANCELLED` et `REFUNDED` sont définitifs. Les événements du moteur sont appliqués à ces statuts dans l'ordre où le moteur les a écrits, jamais dans l'ordre où ils arrivent (D-058) : une décision d'encaissement passe toujours avant l'arrêt de sa manche.

**Fermeture des mises.** Le moteur a le dernier mot (D-035) : une mise ne joue que s'il l'a prise en compte avant le début de la course sur sa propre horloge. Une mise arrivée trop tard est refusée et son débit annulé ; le joueur ne reçoit `bet.accepted` que pour une mise qui joue.

## 4. Tirage et équité vérifiable (SPEC §4)

```
graine      = graine suivante de la chaîne
h           = HMAC_SHA256(clé = graine, message = sel_public)
U           = (52 premiers bits de h) / 2^52          # dans [0, 1)
brut        = (1 - marge) / (1 - U)
point_arret = max(1,00 ; arrondi_inférieur(brut, 2 décimales))
point_arret = min(point_arret ; multiplicateur_max)
```

Ce bloc est la formule de SPEC §4, en nombres réels. **Le calcul exact, celui que tout code exécute, est décrit pas à pas dans [`FAIRNESS.md`](FAIRNESS.md) §6, qui fait foi (D-040)** : clé du HMAC = les 32 octets décodés de la graine ; SHA-256 du chaînage sur ces mêmes octets ; sel encodé en UTF-8 tel que publié, jamais décodé ; 52 bits lus poids fort en tête ; arithmétique entière exacte, sans nombre à virgule ; plancher à 1,00x puis plafond. La marge y entre en points de base entiers (`houseEdgeBps`, 300 pour 3 %), le multiplicateur maximal en centièmes entiers (`maxMultiplierCents`).

- **La marge et le multiplicateur maximal d'une manche sont publiés dans `round.betting`, avant l'ouverture des mises (D-039).** Ce sont les valeurs utilisées pour le tirage de cette manche ; elles sont archivées avec elle. Un changement ne peut s'appliquer qu'à une manche pas encore ouverte.
- **Tout changement de la marge, du multiplicateur maximal, du gain maximal par mise, de la mise maximale ou du plafond par manche est annoncé publiquement et ne s'applique qu'au moins 24 heures après son annonce (D-055, D-063).** Le préavis est imposé par la machine ; les joueurs consultent les valeurs en vigueur et les changements à venir. **Ce qu'un joueur peut contrôler lui-même (D-071) :** chaque manche publie son instant d'ouverture ; une manche ouverte avant l'entrée en vigueur d'un changement ne doit pas en porter la valeur. Le contrôle est possible pour la marge, le multiplicateur maximal, la mise maximale et le gain maximal par mise, publiés avec chaque manche. **Il ne l'est pas pour le plafond par manche** : sa valeur et ses changements sont publics, mais un joueur ne voit pas le total misé par les autres et ne peut donc pas constater qu'il est appliqué. Un paramètre ne peut pas avoir plus de quatre changements annoncés et pas encore en vigueur : la liste des changements à venir est toujours complète.
- **Les manches invalidées sont inscrites dans un journal public (D-056)** : la manche, le motif, la graine révélée et le point d'arrêt qu'elle aurait eu, ainsi que le nombre total de manches invalidées. Un opérateur ne peut pas invalider discrètement une manche choisie.
- Les graines forment une chaîne : chaque graine est le SHA-256 de la suivante. L'empreinte est publiée avant les mises, la graine après l'arrêt.
- Le joueur vérifie que le SHA-256 de la graine révélée égale la graine de la manche précédente, et que le calcul, fait avec le sel public et les deux paramètres publiés de la manche, redonne le point d'arrêt affiché. **Une manche n'est dite « vérifiée » que si ces deux contrôles ont été faits et ont réussi** ; un contrôle du seul chaînage s'annonce comme tel (D-052).
- Les cinquante dernières manches terminées, chacune avec ses propres paramètres, sa graine et son point d'arrêt, sont envoyées au joueur à la connexion (`history.rounds`, D-047). Une manche invalidée y figure avec la graine révélée et le point d'arrêt qu'elle aurait eu. Chaque manche y porte son rang dans la chaîne des graines et son instant d'ouverture : deux manches voisines dont les rangs diffèrent de plus de 1 signalent une manche absente de la liste (D-071).
- La probabilité que la course atteigne un multiplicateur x vaut (1 − marge) / x.
- **3,96 % des manches s'arrêtent à 1,00x** (R-5) : 3 % ont un tirage brut inférieur à 1, et 0,96 % un tirage brut entre 1,00 et 1,01, ramené à 1,00 par l'arrondi. Dans ces manches, toutes les mises sont perdues (R-4). Le RTP reste de 97 % pour toute cible à partir de 1,01x.
- Le client ne reçoit jamais le point d'arrêt avant l'arrêt (SPEC §9).

Le document destiné aux joueurs est `FAIRNESS.md` (Koffi). Domaine du calcul (D-041) : graine et empreinte en 64 caractères hexadécimaux minuscules ; sel de 1 à 256 caractères ASCII imprimables sans espace, utilisé octet pour octet ; `houseEdgeBps` de 0 à 9 999 ; hors de ces bornes, une erreur, jamais une correction silencieuse.

## 5. Paramètres configurables

Toutes les valeurs chiffrées de la spécification sont des propositions de départ, configurables (SPEC, préambule). Elles vivent dans la table `game_config` ; chaque changement crée une nouvelle ligne et ne s'applique qu'à une manche pas encore ouverte (D-015, D-039). **Cinq clés sont en plus soumises à un préavis de 24 heures : les deux paramètres du tirage, `houseEdgeBps` et `maxMultiplierCents` (D-055), et trois limites, `maxPayoutPerBet`, `maxBet` et `maxRoundExposure` (D-063)** : la durée du préavis est une constante du code, pas une clé de cette table. Les clés et le schéma de chaque valeur sont typés dans `@shivala/protocol` (`GAME_CONFIG_VALUE_SCHEMAS`, `gameConfigSchema`) : seize clés, toutes obligatoires, aucune clé inconnue acceptée.

**Ce que le joueur en voit.** Six valeurs sont publiées avec chaque manche, avant l'ouverture des mises : `houseEdgeBps` et `maxMultiplierCents` (paramètres du tirage, D-039) ; `growthRatePerMs`, `minBet`, `maxBet` et `maxPayoutPerBet` (configuration publique, D-046). Les dix autres clés ne sortent pas des services.

### 5.1 Paramètres dont la valeur par défaut est donnée par la spécification

| Clé | Rôle | Valeur par défaut | Source |
| --- | --- | --- | --- |
| `bettingDurationMs` | Durée de `BETTING` | 6 000 ms | SPEC §3 |
| `crashedDurationMs` | Durée de `CRASHED` | 3 000 ms | SPEC §3 |
| `growthRatePerMs` | Coefficient de la courbe | 0,00006 | SPEC §3 |
| `houseEdgeBps` | Marge, en points de base entiers (D-040). Publiée avec chaque manche (D-039) | 300 (3 %, RTP 97 %) | SPEC §4 |
| `slotsPerPlayer` | Mises par joueur et par manche | 2 | SPEC §5 |
| `syncIntervalMs` | Battement de synchronisation | 1 000 ms | SPEC §5 |
| `currency` | Devise | XOF, sans décimales | SPEC §1 |
| `engineFailoverMaxMs` | Délai de bascule du moteur | < 10 000 ms | SPEC §9 |
| `creditAlertAfterMs` | Alerte sur un crédit non abouti | « quelques minutes » : valeur de test 180 000 ms, lue dans `game_config` de la manche et nulle part ailleurs (D-082) ; valeur réelle à fixer avec le service client (Q-23) | SPEC §6 |
| `betIntakeGuardMs` | Fin de `BETTING` pendant laquelle le service de mises n'accepte plus de nouvelle mise et ne **rejoue** plus un débit sans réponse (D-035, D-082) | 200 ms, valeur technique de départ, **non mesurée** : J5-S4 | Choix technique |

Hors `game_config` : la longueur N de la chaîne de graines (10 000 000, soit environ 8 ans de manches : D-043) et le sel public (forme : D-041 ; origine : R-10, ouverte) sont fixés une fois, à la préparation de la chaîne (SPEC §4), pas à chaque manche.

### 5.2 Paramètres sans valeur dans la spécification — À DÉCIDER PAR LE PRODUIT

**Toujours non décidés au 2026-12-01 (D-038 ; confirmé à la clôture du jalon 2).** L'équipe continue avec les valeurs de test ; ces paramètres bloquent la mise en ligne, pas le développement. Le code les lit dans `game_config` et **refuse de démarrer hors développement si l'un d'eux manque**. Pour le développement et les tests, des valeurs fictives sont utilisées ; elles sont nommées « valeurs de test » (`TEST_GAME_CONFIG`) et n'engagent pas le produit.

| Clé | Rôle (SPEC §8, §9) | Valeur | Valeur de test (fictive) |
| --- | --- | --- | --- |
| `minBet` | Mise minimale par mise | **À DÉCIDER PAR LE PRODUIT** | 100 XOF |
| `maxBet` | Mise maximale par mise | **À DÉCIDER PAR LE PRODUIT** | 100 000 XOF |
| `maxPayoutPerBet` | Gain maximal par mise ; encaissement d'office quand `amount × multiplicateur` l'atteint | **À DÉCIDER PAR LE PRODUIT** | 5 000 000 XOF |
| `maxMultiplierCents` | Multiplicateur maximal, en centièmes entiers, au moins 101 (D-041) ; la manche s'arrête d'office et les mises encore actives sont encaissées (R-1). Publié avec chaque manche (D-039) | **À DÉCIDER PAR LE PRODUIT** | 100 000 (1 000,00x) |
| `maxRoundExposure` | Plafond par manche : somme des gains maximaux possibles des mises acceptées (calcul : Q-10, §6.2) ; au-delà, nouvelles mises refusées | **À DÉCIDER PAR LE PRODUIT** | 50 000 000 XOF |
| `requestsPerSecondLimit` | Limite de demandes par seconde et par joueur | **À DÉCIDER PAR LE PRODUIT** (proposition technique à venir, J3-Y3) | 10 |
| Pic de joueurs simultanés (`expectedPeakPlayers`) | La charge est testée à trois fois ce pic. Paramètre de la campagne de charge (J5-S4), pas une clé de `game_config` | **À DÉCIDER PAR LE PRODUIT** | 1 000 (test local) |
| Bonus et freebets | Mises financées par un bonus ou un freebet, traitement du gain | **À DÉCIDER PAR LE PRODUIT** (SPEC §6) | Non géré |

Les valeurs de test sont des ordres de grandeur choisis pour exercer le code. Elles ne sont ni une recommandation ni une estimation du marché.

**Changer un réglage (état au 2026-12-01).** Par insertion contrôlée en base, par une personne nommée (procédure : `RUNBOOK.md` §3). La base refuse un changement d'une des cinq clés liées annoncé à moins de 24 heures, et un cinquième changement en attente pour une même clé. Un changement qui rendrait la mise maximale supérieure au gain maximal par mise est écarté : il n'est jamais appliqué, et une alerte le dit (D-085). Les seuils internes du service de mises (délais de rejeu et d'alerte) ne sont pas des règles de jeu : `ARCHITECTURE.md` §8.9.

## 6. Cas limites

### 6.1 Réglés par la spécification

| Cas | Règle | Source |
| --- | --- | --- |
| Encaissement reçu après l'instant d'arrêt | Refusé | §8 |
| Joueur déconnecté pendant la course | Mises actives conservées ; l'encaissement automatique s'exécute | §8 |
| Portefeuille sans réponse à la fermeture des mises | Mise refusée, débit annulé | §6 |
| Crédit de gain en échec | Retenté jusqu'au succès ; alerte au-delà de quelques minutes | §6 |
| Même demande reçue deux fois | Une seule prise en compte | §1, §5, §6 |
| Moteur en panne pendant `BETTING` | Toutes les mises remboursées. **Pas encore tenu par le code (EC-52), voir l'encadré ci-dessous** | §8 |
| Moteur en panne pendant `RUNNING` | Manche invalidée ; encaissements confirmés acquis ; mises actives remboursées. **Pas encore tenu par le code (EC-52)** | §8 |
| Manche invalidée | La graine est révélée quand même | §8 |
| `amount × multiplicateur` atteint le gain maximal | Encaissement d'office, au plafond exactement (Q-11) | §8 |
| Multiplicateur maximal atteint | La manche s'arrête d'office ; les mises encore actives sont encaissées (R-1) | §8 |
| Plafond d'exposition de la manche atteint | Nouvelles mises refusées | §8 |
| Seconde connexion du même compte | Un compte, une session active ; la nouvelle remplace l'ancienne (R-6) | §8 |
| Reconnexion | État complet restauré par `state.sync` | §5, §9 |
| Solde insuffisant ou joueur bloqué | Débit refusé, donc mise refusée | §6 |

> **État au 2026-12-01 — une règle de ce tableau n'est pas encore tenue.** Quand le moteur est réellement tué pendant une manche puis relancé, la manche interrompue **n'est ni invalidée ni remboursée** : ses mises restent débitées (30 000 F et 25 000 F dans les essais du testeur, écart EC-52). Seul l'abandon d'une manche décidé par un moteur encore vivant rembourse, et il est prouvé. La correction est la tâche J3-K1 ; d'ici là le jeu ne doit pas être mis devant un joueur.

Précisions techniques prises à la clôture du jalon 1 (Awa ; elles n'ajoutent aucune règle de jeu) :

| Cas | Règle | Décision |
| --- | --- | --- |
| Débit sans réponse, annulé, puis reçu en retard par le portefeuille | Il ne doit plus pouvoir être appliqué. Garanti par le portefeuille simulé ; **à obtenir du portefeuille réel** (question P-3, contrat transmis le 2026-11-28). En attendant : plus aucun débit après la fermeture, annulation envoyée seulement après la fin de la tentative en cours, alerte et inscription sur une liste à rapprocher à chaque cas ; le jeu ne répare pas seul | D-051, D-057 |
| Le portefeuille refuse un crédit pour de bon | Le crédit n'est plus rejoué ; la mise reste `CASHED`, le gain est dû : **le service client de Bet360 le verse sous 24 heures**, sur une alerte immédiate du jeu, qui tient l'état des gains à verser | D-062, D-066 |
| Décision d'encaissement incohérente avec la mise ou la manche | Aucun paiement automatique : gain gardé en litige, alerte | D-060 |
| Plafond par manche et plusieurs mises simultanées | Un seul arbitre, la base : le plafond ne peut pas être dépassé | D-061 |
| Annulation demandée deux fois | Une fois l'annulation réussie, chaque rejeu répond la même chose ; un seul remboursement | D-062 |
| Solde porté par `bet.cashed` | Dernier solde rendu par le portefeuille, jamais un solde calculé par le jeu | D-062 |
| Le portefeuille refuse un débit pour un motif que le joueur ne peut pas comprendre (joueur inconnu, requête rejetée) | Mise refusée avec `INTERNAL_ERROR` ; alerte interne. Aucun code du portefeuille n'est montré au joueur | D-050 |
| Le portefeuille refuse un crédit | Le gain reste dû : alerte immédiate, la ligne reste à rapprocher. Le joueur a déjà reçu `bet.cashed` | D-050 |
| Réponse du portefeuille avec un champ en plus | Le champ est ignoré, la réponse est lue | D-049 |
| Réponse du portefeuille illisible sur un mouvement d'argent | Issue inconnue : rejeu du même `txId`, **et alerte dès la première fois** | D-049 |
| Le portefeuille refuse un débit (solde insuffisant, joueur bloqué) | Mise refusée. Par précaution, le jeu envoie quand même une annulation de ce débit : elle ne bouge rien si le refus est réel, et rend sa mise au joueur si le refus a été lu à tort | D-076, D-081 |
| Mise envoyée à l'instant même où la manche est annoncée | Le service attend jusqu'à 0,4 seconde que la manche lui soit connue avant de répondre ; rien n'est débité pendant l'attente | D-083 |
| Même demande de mise rejouée après un refus qui n'a rien débité (emplacement pris, plafond de la manche, mises fermées) | Elle est réexaminée, et peut être acceptée si la cause a disparu. Une demande qui a donné lieu à une mise enregistrée reçoit toujours la même réponse | D-084 |
| Emplacement que la manche n'offre pas | Refusé avec le même code qu'un emplacement déjà pris | D-084 |
| L'arrêt annoncé par le moteur ne correspond pas à l'empreinte publiée | La manche n'est pas close et **le jeu s'arrête** jusqu'à la décision d'une personne ; aucun gain déjà confirmé n'est repris | D-084 |
| Vérification d'une manche sans point d'arrêt à comparer | « Chaînage vérifié ; point d'arrêt recalculé, non comparé », jamais « manche vérifiée » | D-052 |

### 6.2 Tranchés par le décideur produit le 2026-11-28

Ces points étaient ambigus ou absents de la spécification. Le décideur produit les a tranchés ; ce sont des règles, au même titre que celles du §6.1. Les numéros `R-x` et `Q-x` sont conservés pour la traçabilité (`PLAN.md`, `JOURNAL.md`).

| N° | Règle | Décision |
| --- | --- | --- |
| R-1 | **Multiplicateur maximal.** Quand la course atteint le multiplicateur maximal, la manche s'arrête d'office et toute mise encore active est **encaissée à ce multiplicateur** : le joueur gagne. Aucune mise n'est perdue dans une manche qui atteint le maximum. | D-019 |
| R-2 | **Cible égale au point d'arrêt.** Un encaissement automatique demandé à x est gagné si le point d'arrêt est **supérieur ou égal** à x. | D-020 |
| R-3 | **Arrondis.** Le multiplicateur d'un encaissement manuel est arrondi **à l'inférieur à deux décimales**. Le gain est arrondi **à l'inférieur au franc** : `floor(amount × multiplierCents / 100)`. | D-021 |
| R-4 | **Manche à 1,00x.** Toutes les mises sont perdues. La cible automatique minimale est **1,01x** ; une cible inférieure est refusée à la mise. | D-022 |
| R-5 | **Part des manches à 1,00x.** La formule de SPEC §4 est conservée. Le chiffre exact, annoncé aux joueurs et contrôlé par la simulation, est **3,96 %**. | D-023 |
| R-6 | **Seconde connexion.** Quand le même compte ouvre une seconde connexion, la nouvelle **remplace** l'ancienne, qui est évincée. Les mises du joueur ne sont pas touchées. | D-024 |
| R-7 | **`SETTLED`.** La manche passe à `SETTLED` dès que tous ses gains sont **enregistrés** dans `wallet_tx` ; l'envoi au portefeuille et ses relances continuent en fond. | D-025 |
| R-11 | **Cible de 50 ms.** Elle se mesure jusqu'à la **décision du moteur**. `bet.cashed` porte le solde connu à ce moment-là. | D-026 |
| Q-1 | **Heure d'un encaissement.** C'est le **moteur** qui horodate, à la réception, sur son horloge monotone. Le délai de transit interne joue contre le joueur, jamais pour lui. | D-013 |
| Q-10 | **Exposition d'une mise.** Son « gain maximal possible » est le plus petit de : `maxPayoutPerBet` ; `amount × multiplicateur maximal` ; `amount × cible automatique` si une cible est fixée. | D-031 |
| Q-11 | **Encaissement d'office au gain maximal.** Le joueur reçoit **exactement** `maxPayoutPerBet`. | D-032 |
| Q-14 | **Paramètres du tirage visibles du joueur.** La marge et le multiplicateur maximal d'une manche sont publiés dans `round.betting`, avant l'ouverture des mises ; la valeur publiée est celle du tirage ; un changement ne s'applique qu'à une manche pas encore ouverte. | D-039 |
| Q-14 (reste) | **Préavis.** Tout changement de la marge ou du multiplicateur maximal est annoncé publiquement et appliqué au plus tôt **24 heures** après, délai imposé par la machine. | D-055 |
| Q-21 | **Préavis étendu.** Le préavis de 24 heures s'applique aussi au gain maximal par mise, à la mise maximale et au plafond par manche : à tout réglage qui permettrait d'obtenir le même effet qu'un changement de marge ou de multiplicateur maximal. | D-063 |
| Q-20 | **Gain dont le crédit est refusé.** Il est versé par le service client de Bet360 sous **24 heures** ; le jeu l'alerte aussitôt et tient l'état consultable de ces gains en attente. | D-066 |
| Q-16 | **Manches invalidées.** Elles sont inscrites dans un journal public consultable par les joueurs : manche, motif, graine révélée. | D-056 |
| Q-17 | **Emplacement après un refus ou une annulation.** Une mise refusée ou annulée ne garde pas son emplacement ; le joueur peut remiser aussitôt dans le même emplacement de la même manche, tant que les mises sont ouvertes. | D-054 |
| Q-15 | **Contrat du portefeuille.** `WALLET-API.md` est transmis à l'équipe du portefeuille Bet360 le 2026-11-28 ; sa réponse à P-3 est attendue. | D-057 |

Conséquences à connaître, qui découlent de ces règles sans en ajouter :

- **Encaissement manuel à 1,00x.** Une demande reçue pendant les 166 premières millisecondes de la course (avant que le multiplicateur atteigne 1,01x) est décidée à 1,00x (SPEC §8 et R-3) : le joueur récupère sa mise, sans gain. Signalé au décideur pour information.
- **Manche à 1,00x et encaissement manuel.** L'instant d'arrêt d'une manche à 1,00x est l'instant de départ : aucune demande ne peut le précéder, donc toutes sont refusées (cohérent avec R-4).
- **Cible automatique et gain maximal.** Si le gain maximal est atteint avant la cible, l'encaissement d'office au plafond l'emporte.
- **Changement de marge ou de plafond.** Annoncé 24 heures à l'avance au moins (D-055, D-063), à la hausse comme à la baisse. Une annonce ne se retire pas : une erreur se corrige par une nouvelle annonce, soumise au même préavis. Une annonce ne compte que si elle a été rendue lisible dans les 5 secondes de son enregistrement ; sinon elle n'est jamais appliquée (D-072). Une nouvelle valeur est remise au moteur 5 secondes après son entrée en vigueur : la première manche qui la porte s'ouvre donc quelques secondes après l'instant annoncé, jamais avant (D-071).
- **Plus de levier d'urgence sur les plafonds.** La mise maximale, le gain maximal par mise et le plafond par manche ne peuvent plus être changés en moins de 24 heures : pour réduire le risque plus vite, l'exploitation ne peut que suspendre le jeu (D-063).
- **Remise après un refus.** La nouvelle mise est une mise neuve, avec son propre débit. Si le remboursement de la précédente n'est pas encore revenu, elle peut être refusée pour solde insuffisant (D-054).
- **Manche invalidée, vue par le joueur.** Dès l'invalidation, la manche est affichée comme terminée et invalidée, avec sa graine ; le remboursement de chaque mise suit, et le joueur en est informé à son arrivée (D-074, protocole version 4).
- **Refus du portefeuille lu à tort (D-076, D-081).** Si le portefeuille renvoyait à une mise le refus destiné à une autre, un joueur resterait débité d'une mise refusée. Depuis le 2026-12-01 le jeu envoie une annulation de sûreté après tout débit refusé : le joueur retrouve sa mise. Le jeu ne **voit** pas pour autant le croisement ; seul le rapprochement quotidien le constate. La sûreté reste en place tant que l'équipe du portefeuille n'a pas répondu à Q-25.
- **Un encaissement manuel rend un peu moins de 97 %.** Le taux de retour de 97 % est celui d'une mise à **cible automatique** : mesuré entre 96,76 % et 97,00 % sur un million de manches par cible, 97 % étant dans l'intervalle de confiance de chacune. Un encaissement **manuel** rend un peu moins : une demande reçue à l'instant où la courbe vaut 2,00x n'est acceptée que si la manche va strictement au-delà (SPEC §8), et le multiplicateur est arrondi à l'inférieur (R-3). Mesuré : **96,52 %** pour un encaissement manuel à 2,00x (attendu par le calcul : 96,517 %), 96,51 % à un instant aléatoire. L'écart est d'environ un centième de multiplicateur ; il est le plus fort près de 1,00x. Ce n'est ni un défaut ni une règle nouvelle, mais **le texte montré aux joueurs ne doit pas dire « 97 % » sans préciser** (source : `TEST-REPORT.md` §10 ; à faire relire par le responsable conformité).
- **Demande d'encaissement pendant une vague d'encaissements automatiques.** Le moteur horodate une demande quand il la traite (Q-1). Quand plusieurs milliers de mises ont la même cible, leur décision groupée a été mesurée jusqu'à 75 millièmes de seconde : une demande manuelle arrivée dans cet intervalle est horodatée d'autant plus tard. À mesurer en charge avant mise en ligne (D-086).
- **Arrêt volontaire du moteur.** Il invalide la manche en cours comme une panne : elle figure au journal public avec le motif de bascule (D-056). Aucune commande ne permet d'invalider une manche.

### 6.3 Encore ouverts — À DÉCIDER PAR LE PRODUIT

Aucun de ces points n'avait de proposition à valider ; ils ne sont pas tranchés et ne sont pas implémentés. État au 2026-12-01 (clôture du jalon 2) : aucun n'a reçu de réponse ; Q-25 s'y ajoute.

| N° | Question | Pourquoi elle compte | Bloque |
| --- | --- | --- | --- |
| R-8 | Format du « pseudo masqué » du flux public et source du pseudo (non fourni par `session/validate`). | Vie privée des joueurs. | J3-M1 (flux public) |
| R-9 | Contenu des « limites » renvoyées par `session/validate` (limites de mise propres au joueur ? jeu responsable ?). À préciser avec la documentation du portefeuille. | Conformité. | Mise en ligne |
| R-10 | Sel public : quel événement externe, annoncé par qui et quand ? La spécification cite l'empreinte d'un futur bloc Bitcoin « par exemple ». **Et quelle preuve datée** que la première empreinte de la chaîne a été publiée avant que le sel soit connu (EC-12) ? Sans cette preuve, rien n'exclut que l'opérateur ait essayé plusieurs chaînes. | Crédibilité de l'équité ; opération à faire une fois avant le lancement. | Mise en ligne |
| Q-19 | Faut-il limiter la **fréquence** des changements de marge ou de multiplicateur maximal (par exemple un changement par paramètre et par semaine au plus) ? | Le préavis de 24 heures rend un changement visible ; il n'empêche pas un opérateur, qui connaît les graines, de viser un jour à l'avance la manche qui se jouera à l'instant d'entrée en vigueur. | Mise en ligne |
| Q-22 | Le principe de D-063 (« tout réglage qui permettrait d'obtenir le même effet qu'un changement de marge ou de multiplicateur maximal ») couvre-t-il aussi `minBet`, `bettingDurationMs` et `slotsPerPlayer` ? | Relever `minBet` jusqu'à `maxBet`, ou réduire la durée des mises à presque rien, écarte aussi les joueurs d'une manche choisie. L'équipe n'a lié que les trois clés nommées par le décideur. | Mise en ligne |
| Q-23 | Gain dont le crédit est refusé (D-066) : par quel canal le service client reçoit-il l'alerte et consulte-t-il l'état ; qui inscrit le versement ; le joueur est-il prévenu ? | Sans canal convenu, l'alerte n'atteint personne et le délai de 24 heures ne peut pas être tenu. | Mise en ligne |
| Q-25 | À transmettre à l'équipe du portefeuille Bet360 : chaque refus répète-t-il l'identifiant du mouvement refusé, et la réponse à une annulation dit-elle si un mouvement a réellement été annulé ? | Sans cela, le jeu envoie une annulation de sûreté après chaque mise refusée (un appel de plus au portefeuille par refus) et ne peut pas voir un refus lu à tort. | Mise en ligne |
| Q-24 | Faut-il une preuve du préavis opposable à l'opérateur lui-même (annonce signée, chaînée ou horodatée par un tiers) ? | Aujourd'hui l'instant d'annonce est attesté par la base de l'opérateur (EC-46) ; même nature que R-10. | Mise en ligne |

Les autres questions ouvertes (paramètres chiffrés du §5.2 ; Q-3, Q-5, Q-6 pour les seuils, Q-7, Q-13, Q-18, et la réponse de l'équipe portefeuille à P-3) sont suivies dans l'index de `JOURNAL.md`, avec la recommandation de l'équipe pour chacune (note de jalon du 2026-11-28 et entrée « Awa — décisions de clôture »). Les questions posées à l'équipe du portefeuille Bet360 sont dans `WALLET-API.md` §10 (P-1 à P-12). Les messages absents de SPEC §5 proposés par Yao dans `PROTOCOL.md` §6 sont validés (D-044).
