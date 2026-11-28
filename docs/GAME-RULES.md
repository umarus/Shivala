# Règles du jeu, paramètres et cas limites

Auteur : Awa. Tiré de [`SPEC.md`](SPEC.md), qui fait foi : ce document reformule et rassemble, il n'ajoute aucune règle. Ce que la spécification laisse ouvert est marqué **« À DÉCIDER PAR LE PRODUIT »** et n'est pas implémenté tant que le décideur n'a pas tranché.

## 1. Le jeu en bref

Un aventurier court dans la jungle, poursuivi par des animaux. Un multiplicateur part de 1,00x et monte tant qu'il court. Le joueur mise avant le départ et encaisse quand il veut pendant la course : son gain vaut sa mise multipliée par le multiplicateur au moment de l'encaissement. Si l'animal rattrape l'aventurier avant qu'il ait encaissé, la mise est perdue.

Le moment de la capture (le « point d'arrêt ») est tiré par le serveur avant le début de la manche, d'une manière que le joueur peut vérifier après coup (§4).

## 2. Cycle d'une manche (SPEC §3)

| État | Ce qui se passe | Durée | Le joueur peut |
| --- | --- | --- | --- |
| `BETTING` | Empreinte de la graine publiée, mises ouvertes | 6 s | Miser, annuler |
| `RUNNING` | Le multiplicateur monte depuis 1,00x | Jusqu'au point d'arrêt | Encaisser |
| `CRASHED` | Point d'arrêt atteint, graine révélée | 3 s | Rien |
| `SETTLED` | Gains crédités, manche archivée, suivante créée | Immédiat | Rien |

Toujours dans cet ordre ; seul le moteur change d'état.

Multiplicateur, avec t en millisecondes depuis le début de la montée : `m(t) = exp(0,00006 × t)`. Repères : 2x en 11,6 s, 10x en 38,4 s, 100x en 76,8 s. Le coefficient règle le rythme, pas la marge.

## 3. Miser et encaisser

- **Deux mises au plus par manche et par joueur** : emplacements (`slot`) 1 et 2 (SPEC §5, §7).
- **Mise acceptée seulement après débit réussi** du portefeuille. Sans réponse du portefeuille à la fermeture des mises : mise refusée, débit annulé (SPEC §6).
- **Annulation** possible pendant `BETTING` uniquement ; le débit est annulé (SPEC §5, §6).
- **Encaissement manuel** : le multiplicateur retenu est celui calculé à l'heure de réception par le serveur. Une demande reçue après l'instant d'arrêt est refusée (SPEC §8).
- **Encaissement automatique** : fixé au moment de la mise (`autoCashout`), exécuté par le serveur au multiplicateur exact demandé, même si le joueur est déconnecté (SPEC §8).
- **Joueur déconnecté** : ses mises restent actives ; sans encaissement automatique, elles courent jusqu'à l'arrêt (SPEC §8).
- **Gain** = mise × multiplicateur d'encaissement, en francs CFA entiers (SPEC §1). Règle d'arrondi : voir §6, question R-3.
- **Demande rejouée** (même `requestId`) : même réponse, aucun second effet (SPEC §1, §5).

Statuts d'une mise (SPEC §7) : `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `CANCELLED`, `REFUNDED`. La spécification ne définit pas les transitions ; lecture proposée, à figer dans le contrat (J1-A1) :

| Statut | Lecture proposée |
| --- | --- |
| `PENDING` | Demande reçue, débit en cours |
| `ACTIVE` | Débitée et prise en compte pour la manche |
| `CASHED` | Encaissée (manuel, automatique ou d'office) |
| `LOST` | Encore active à l'arrêt |
| `CANCELLED` | Annulée par le joueur pendant `BETTING`, ou refusée après débit ; débit annulé |
| `REFUNDED` | Remboursée parce que la manche a été invalidée |

## 4. Tirage et équité vérifiable (SPEC §4)

```
graine      = graine suivante de la chaîne
h           = HMAC_SHA256(clé = graine, message = sel_public)
U           = (52 premiers bits de h) / 2^52          # dans [0, 1)
brut        = (1 - marge) / (1 - U)
point_arret = max(1,00 ; arrondi_inférieur(brut, 2 décimales))
point_arret = min(point_arret ; multiplicateur_max)
```

- Les graines forment une chaîne : chaque graine est le SHA-256 de la suivante. L'empreinte est publiée avant les mises, la graine après l'arrêt.
- Le joueur vérifie que le SHA-256 de la graine révélée égale la graine de la manche précédente, et que le calcul redonne le point d'arrêt affiché.
- La probabilité que la course atteigne un multiplicateur x vaut (1 − marge) / x.
- Le client ne reçoit jamais le point d'arrêt avant l'arrêt (SPEC §9).

Le document destiné aux joueurs est `FAIRNESS.md` (Koffi, jalon 1).

## 5. Paramètres configurables

Toutes les valeurs chiffrées de la spécification sont des propositions de départ, configurables (SPEC, préambule). Elles vivent dans la table `game_config` ; chaque changement crée une nouvelle ligne et ne s'applique qu'à la manche suivante.

### 5.1 Paramètres dont la valeur par défaut est donnée par la spécification

| Clé proposée | Rôle | Valeur par défaut | Source |
| --- | --- | --- | --- |
| `bettingDurationMs` | Durée de `BETTING` | 6 000 ms | SPEC §3 |
| `crashedDurationMs` | Durée de `CRASHED` | 3 000 ms | SPEC §3 |
| `growthRatePerMs` | Coefficient de la courbe | 0,00006 | SPEC §3 |
| `houseEdge` | Marge | 0,03 (RTP 97 %) | SPEC §4 |
| `slotsPerPlayer` | Mises par joueur et par manche | 2 | SPEC §5 |
| `syncIntervalMs` | Battement de synchronisation | 1 000 ms | SPEC §5 |
| `currency` | Devise | XOF, sans décimales | SPEC §1 |
| `seedChainLength` | Longueur N de la chaîne de graines | « plusieurs années de manches » : valeur à fixer par Koffi (J1-K2) | SPEC §4 |
| `creditAlertAfterMs` | Alerte sur un crédit non abouti | « quelques minutes » : valeur à fixer (J2-M4) | SPEC §6 |
| `engineFailoverMaxMs` | Délai de bascule du moteur | < 10 000 ms | SPEC §9 |

### 5.2 Paramètres sans valeur dans la spécification — À DÉCIDER PAR LE PRODUIT

Le code les lit dans `game_config` et **refuse de démarrer hors développement si l'un d'eux manque**. Pour le développement et les tests, des valeurs fictives sont utilisées ; elles sont nommées « valeurs de test » et n'engagent pas le produit.

| Clé proposée | Rôle (SPEC §8, §9) | Valeur | Valeur de test (fictive) |
| --- | --- | --- | --- |
| `minBet` | Mise minimale par mise | **À DÉCIDER PAR LE PRODUIT** | 100 XOF |
| `maxBet` | Mise maximale par mise | **À DÉCIDER PAR LE PRODUIT** | 100 000 XOF |
| `maxPayoutPerBet` | Gain maximal par mise ; encaissement d'office quand `amount × multiplicateur` l'atteint | **À DÉCIDER PAR LE PRODUIT** | 5 000 000 XOF |
| `maxMultiplier` | Multiplicateur maximal ; la manche s'arrête d'office | **À DÉCIDER PAR LE PRODUIT** | 1 000,00x |
| `maxRoundExposure` | Plafond par manche : somme des gains maximaux possibles des mises acceptées ; au-delà, nouvelles mises refusées | **À DÉCIDER PAR LE PRODUIT** | 50 000 000 XOF |
| `expectedPeakPlayers` | Pic de joueurs simultanés ; la charge est testée à trois fois ce pic | **À DÉCIDER PAR LE PRODUIT** | 1 000 (test local) |
| `requestsPerSecondLimit` | Limite de demandes par seconde et par joueur | **À DÉCIDER PAR LE PRODUIT** (proposition technique à venir, J3-Y3) | 10 |
| Bonus et freebets | Mises financées par un bonus ou un freebet, traitement du gain | **À DÉCIDER PAR LE PRODUIT** (SPEC §6) | Non géré |

Les valeurs de test sont des ordres de grandeur choisis pour exercer le code. Elles ne sont ni une recommandation ni une estimation du marché.

## 6. Cas limites

### 6.1 Réglés par la spécification

| Cas | Règle | Source |
| --- | --- | --- |
| Encaissement reçu après l'instant d'arrêt | Refusé | §8 |
| Joueur déconnecté pendant la course | Mises actives conservées ; l'encaissement automatique s'exécute | §8 |
| Portefeuille sans réponse à la fermeture des mises | Mise refusée, débit annulé | §6 |
| Crédit de gain en échec | Retenté jusqu'au succès ; alerte au-delà de quelques minutes | §6 |
| Même demande reçue deux fois | Une seule prise en compte | §1, §5, §6 |
| Moteur en panne pendant `BETTING` | Toutes les mises remboursées | §8 |
| Moteur en panne pendant `RUNNING` | Manche invalidée ; encaissements confirmés acquis ; mises actives remboursées | §8 |
| Manche invalidée | La graine est révélée quand même | §8 |
| `amount × multiplicateur` atteint le gain maximal | Encaissement d'office | §8 |
| Multiplicateur maximal atteint | La manche s'arrête d'office | §8 |
| Plafond d'exposition de la manche atteint | Nouvelles mises refusées | §8 |
| Seconde connexion du même compte | Un compte, une session active | §8 |
| Reconnexion | État complet restauré par `state.sync` | §5, §9 |
| Solde insuffisant ou joueur bloqué | Débit refusé, donc mise refusée | §6 |

### 6.2 Ambigus ou absents de la spécification — non tranchés

Chaque point porte une proposition technique. **Aucune n'est appliquée sans décision** ; les tâches concernées sont bloquées sur la réponse (voir `PLAN.md`).

| N° | Question | Pourquoi elle compte | Proposition |
| --- | --- | --- | --- |
| R-1 | Au multiplicateur maximal, les mises encore actives sont-elles **encaissées** à ce multiplicateur ou **perdues** ? La spécification dit seulement que « la manche s'arrête d'office ». | Si elles sont perdues, un joueur qui vise le maximum a un RTP nul sur cette cible. | Encaissées d'office au multiplicateur maximal. **À DÉCIDER PAR LE PRODUIT** |
| R-2 | Encaissement automatique demandé à x et point d'arrêt **exactement égal** à x : gagné ou perdu ? | La formule « probabilité d'atteindre x = (1 − marge) / x » ne tient que si l'égalité est gagnante. | Gagné si point d'arrêt ≥ cible. **À DÉCIDER PAR LE PRODUIT** |
| R-3 | Arrondi du gain (`amount × multiplicateur` n'est pas toujours entier) et du multiplicateur d'un encaissement manuel. | Chaque franc d'écart se retrouve au rapprochement. | Multiplicateur arrondi à l'inférieur à 2 décimales ; gain arrondi à l'inférieur au franc. **À DÉCIDER PAR LE PRODUIT** |
| R-4 | Manche dont le point d'arrêt vaut 1,00x : toutes les mises sont-elles perdues, y compris avec une cible automatique de 1,00x ? Quelle est la cible automatique minimale ? | Cas le plus fréquent de litige. | Toutes perdues ; cible automatique minimale 1,01x. **À DÉCIDER PAR LE PRODUIT** |
| R-5 | La spécification annonce « environ 3 % des manches s'arrêtent à 1,00x ». Avec l'arrondi inférieur à 2 décimales de la formule, le calcul donne **3,96 %** (3 % ont un tirage brut inférieur à 1, et 0,96 % un tirage brut entre 1,00 et 1,01). Le RTP reste de 97 % pour toute cible ≥ 1,01x. | Le chiffre sera affiché aux joueurs et contrôlé par la simulation. | Garder la formule telle quelle et corriger le chiffre annoncé. À confirmer. |
| R-6 | Seconde connexion du même compte : la nouvelle chasse-t-elle l'ancienne, ou est-elle refusée ? | Expérience du joueur qui change de réseau ou d'appareil. | La nouvelle remplace l'ancienne. **À DÉCIDER PAR LE PRODUIT** |
| R-7 | `SETTLED` dit « gains crédités », mais un crédit peut être en cours de relance. La manche suivante attend-elle ? | Un portefeuille lent ne doit pas arrêter le jeu. | La manche passe à `SETTLED` dès que tous les crédits sont **enregistrés** dans `wallet_tx` ; la relance continue en fond. À confirmer. |
| R-8 | Format du « pseudo masqué » du flux public et source du pseudo (non fourni par `session/validate`). | Vie privée des joueurs. | **À DÉCIDER PAR LE PRODUIT** |
| R-9 | Contenu des « limites » renvoyées par `session/validate` (limites de mise propres au joueur ? jeu responsable ?). | Conformité. | À préciser avec la documentation du portefeuille. **À DÉCIDER PAR LE PRODUIT** |
| R-10 | Sel public : quel événement externe, annoncé par qui et quand ? La spécification cite l'empreinte d'un futur bloc Bitcoin « par exemple ». | Crédibilité de l'équité ; opération à faire une fois avant le lancement. | **À DÉCIDER PAR LE PRODUIT** |
| R-11 | Sens de la cible « encaissement traité en moins de 50 ms » : jusqu'à la décision du moteur, ou jusqu'à l'envoi de `bet.cashed` (qui contient le solde, donc après l'appel au portefeuille) ? | Définit ce que mesure le test de charge. | Mesurer jusqu'à la décision du moteur ; `bet.cashed` porte le solde connu à ce moment. À confirmer. |

Les lacunes purement techniques du protocole (messages manquants) sont dans `JOURNAL.md` et seront comblées dans `PROTOCOL.md` (J1-Y1).
