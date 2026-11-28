# Jeu crash Bet360 — spécification technique

Référence de l'équipe. En cas de doute ou de contradiction, s'arrêter et poser la question : ne pas inventer la règle.
Les valeurs chiffrées sont des propositions de départ, toutes configurables.

## 1. Principes

- **Autorité du serveur.** Le point d'arrêt, l'heure d'un encaissement et le montant d'un gain sont calculés côté serveur uniquement. Le navigateur affiche.
- **Idempotence.** Toute opération d'argent porte un identifiant unique ; la rejouer ne produit aucun effet supplémentaire.
- **Montants entiers.** Le franc CFA (XOF) n'a pas de décimales : tous les montants sont des entiers.
- **Aucun secret dans le dépôt.** Clés, graines et mots de passe passent par la configuration.

## 2. Vue d'ensemble

| Composant | Dossier | Responsabilité |
| --- | --- | --- |
| Moteur de manches | `services/engine/` | Horloge du jeu, tirage du point d'arrêt, changements d'état. Un seul processus actif, un second en secours. |
| Bibliothèque de tirage | `packages/fairness/` | Chaîne de graines, calcul du point d'arrêt, vérification d'une manche. |
| Service de mises | `services/bets/` | Validation, enregistrement, encaissement, calcul des gains. Sans état, répliqué. |
| Connecteur portefeuille | `services/wallet-connector/` | Débit, crédit, annulation auprès du portefeuille Bet360 ; portefeuille simulé pour les tests. |
| Passerelle temps réel | `services/gateway/` | Connexions WebSocket, diffusion des événements, reconnexion. |
| Protocole | `packages/protocol/` | Types et schémas des messages, partagés serveur et client. |
| Base de données | `db/` | Schéma et migrations PostgreSQL. |
| Client de jeu | `apps/game-client/` | Écran de jeu web mobile. |
| Tests transverses | `tests/`, `tools/simulation/` | Intégration, simulation du RTP, charge. |

Pile technique : Node.js LTS, TypeScript strict ; Fastify (HTTP) ; `ws` (WebSocket) ; PostgreSQL via `pg` ; Redis via `ioredis` (Pub/Sub, état de la manche en cours) ; BullMQ (file des crédits à retenter) ; module `crypto` natif ; Vitest.

Précautions Node.js :

- **Horloge.** Mesurer la course avec l'horloge monotone (`performance.now()` ou `process.hrtime.bigint()`), jamais `Date.now()`. L'heure d'un encaissement est prise à la réception du message, avant tout traitement asynchrone.
- **Boucle d'événements.** Aucun calcul lourd ni appel bloquant dans le moteur. Les appels portefeuille et base passent par des services séparés.
- **Nombres.** Montants entiers (sûrs jusqu'à 2^53). Pour le tirage, lire 52 bits à partir de 13 caractères hexadécimaux de l'empreinte.

## 3. Cycle d'une manche

Quatre états, toujours dans cet ordre. Seul le moteur change d'état.

| État | Ce qui se passe | Durée | Actions joueur |
| --- | --- | --- | --- |
| `BETTING` | Empreinte de la graine publiée ; mises ouvertes | 6 s | Miser, annuler |
| `RUNNING` | Le multiplicateur monte depuis 1,00x | Jusqu'au point d'arrêt | Encaisser |
| `CRASHED` | Point d'arrêt atteint ; graine révélée | 3 s | Aucune |
| `SETTLED` | Gains crédités, manche archivée, suivante créée | Immédiat | Aucune |

Le point d'arrêt est tiré à la création de la manche. Il reste en mémoire du moteur et n'est transmis à aucun autre service avant `CRASHED`.

Courbe du multiplicateur, t en millisecondes depuis le début de la montée :

```
m(t) = exp(0.00006 × t)
```

Repères : 2x en 11,6 s ; 10x en 38,4 s ; 100x en 76,8 s. Le coefficient règle le rythme, pas la marge. Le serveur envoie l'heure de départ une fois ; le client calcule la courbe pour l'animation. Seule la valeur du serveur compte pour les gains.

## 4. Tirage et équité vérifiable

Préparation, une fois avant le lancement :

1. Générer une graine secrète aléatoire de 256 bits (générateur cryptographique).
2. Construire une chaîne de N graines : chaque graine est le SHA-256 de la suivante. N couvre plusieurs années de manches.
3. Publier la première empreinte. Les graines sont consommées dans l'ordre inverse de leur génération.
4. Fixer un sel public que l'opérateur ne contrôle pas, annoncé avant d'être connu (par exemple l'empreinte d'un futur bloc Bitcoin).

À chaque manche :

```
graine      = graine suivante de la chaîne
h           = HMAC_SHA256(clé = graine, message = sel_public)
U           = (52 premiers bits de h) / 2^52          # dans [0, 1)
brut        = (1 - marge) / (1 - U)
point_arret = max(1.00, arrondi_inférieur(brut, 2 décimales))
point_arret = min(point_arret, multiplicateur_max)
```

Marge par défaut : 3 % (RTP 97 %). La probabilité d'atteindre x vaut (1 − marge) / x ; 3,96 % des manches s'arrêtent à 1,00x (3 % ont un tirage brut inférieur à 1, et 0,96 % un tirage brut entre 1,00 et 1,01, ramené à 1,00 par l'arrondi). Le RTP reste de 97 % pour toute cible à partir de 1,01x.

Vérification par le joueur : le SHA-256 de la graine révélée égale la graine de la manche précédente, et le calcul redonne le point d'arrêt affiché. Prévoir une page publique de vérification et le code de calcul publié.

La graine d'origine permet de prédire toutes les manches : stockée chiffrée, dans un coffre de secrets, accès limité au moteur et journalisé.

## 5. Protocole temps réel

WebSocket authentifié par un jeton de session court délivré par Bet360. Messages JSON.

| Sens | Message | Contenu principal | Quand |
| --- | --- | --- | --- |
| Serveur → tous | `round.betting` | `roundId`, `seedHash`, `closesAt` | Ouverture des mises |
| Serveur → tous | `round.started` | `roundId`, `startedAt` (heure serveur) | Début de la montée |
| Serveur → tous | `round.crashed` | `roundId`, `crashPoint`, `seed` | Arrêt |
| Serveur → tous | `feed.bet` / `feed.cashout` | Pseudo masqué, montant, multiplicateur | Flux public |
| Client → serveur | `bet.place` | `roundId`, `slot` (1 ou 2), `amount`, `autoCashout`, `requestId` | Pendant `BETTING` |
| Client → serveur | `bet.cancel` | `betId` | Pendant `BETTING` |
| Client → serveur | `bet.cashout` | `betId`, `requestId` | Pendant `RUNNING` |
| Serveur → joueur | `bet.accepted` / `bet.rejected` | `betId`, solde, motif du refus | Réponse à une mise |
| Serveur → joueur | `bet.cashed` | `betId`, `multiplier`, `payout`, solde | Encaissement confirmé |
| Serveur → joueur | `state.sync` | Manche en cours, mises actives du joueur, solde | Connexion et reconnexion |

Le `requestId` est généré par le client et rend chaque demande rejouable sans double effet. Un battement de synchronisation (heure serveur) part toutes les secondes.

## 6. API portefeuille

Le jeu ne détient aucun solde. Contrat que le portefeuille interne Bet360 doit exposer (un portefeuille simulé l'implémente en attendant la documentation réelle) :

| Appel | Rôle | Champs | Règle |
| --- | --- | --- | --- |
| `POST /session/validate` | Vérifier le jeton de session | `token` → `playerId`, devise, limites | À chaque connexion |
| `GET /balance` | Lire le solde | `playerId` → `balance` | Affichage uniquement |
| `POST /debit` | Prélever une mise | `txId`, `playerId`, `roundId`, `betId`, `amount` | Refus si solde insuffisant ou joueur bloqué |
| `POST /credit` | Verser un gain | `txId`, `playerId`, `roundId`, `betId`, `amount` | Toujours accepté pour une mise débitée |
| `POST /rollback` | Annuler un débit | `txId` du débit d'origine | Mise annulée ou manche invalidée |

- **Idempotence par `txId`** : un même `txId` reçu deux fois renvoie la première réponse.
- **Débit avant acceptation** : une mise n'est confirmée qu'après un débit réussi. Sans réponse à la fermeture des mises : mise refusée, débit annulé.
- **Crédit garanti** : un crédit en échec est retenté jusqu'au succès (file persistante, alerte au-delà de quelques minutes).
- **Appels signés** (HMAC ou TLS mutuel), limités au réseau interne.
- **Bonus et freebets** : à décider par le produit.

## 7. Modèle de données

Aucune ligne d'argent n'est modifiée ni supprimée : on ajoute.

| Table | Champs principaux | Remarque |
| --- | --- | --- |
| `rounds` | `id`, `chain_index`, `seed_hash`, `seed` (à l'arrêt), `crash_point`, `state`, `started_at`, `crashed_at` | `crash_point` absent de la base tant que la manche n'est pas arrêtée |
| `bets` | `id`, `round_id`, `player_id`, `slot`, `amount`, `auto_cashout`, `status`, `cashout_multiplier`, `payout`, `request_id` | Unicité sur (`round_id`, `player_id`, `slot`) et sur `request_id` |
| `wallet_tx` | `tx_id`, `bet_id`, `type` (débit, crédit, annulation), `amount`, `status`, `attempts`, `created_at` | File des crédits ; rapprochement quotidien |
| `game_config` | `key`, `value`, `valid_from`, `changed_by` | Chaque changement crée une nouvelle ligne |
| `audit_log` | `id`, `actor`, `action`, `payload`, `created_at` | Actions du back-office, accès à la chaîne de graines |

Statuts d'une mise : `PENDING`, `ACTIVE`, `CASHED`, `LOST`, `CANCELLED`, `REFUNDED`.

## 8. Règles critiques

**Encaissement**

- Le multiplicateur d'un encaissement manuel est celui calculé à l'heure de réception par le serveur.
- Une demande reçue après l'instant d'arrêt est refusée.
- L'encaissement automatique est exécuté par le serveur au multiplicateur exact demandé.
- Un joueur déconnecté garde ses mises actives.

**Pannes**

- Moteur en panne pendant `RUNNING` : manche invalidée ; encaissements confirmés acquis, mises actives remboursées.
- Moteur en panne pendant `BETTING` : toutes les mises remboursées.
- La graine d'une manche invalidée est révélée quand même.

**Plafonds d'exposition** (tous configurables)

- Mise minimale et maximale par mise.
- Gain maximal par mise : encaissement d'office quand `amount × multiplicateur` atteint le plafond.
- Multiplicateur maximal : la manche s'arrête d'office.
- Plafond par manche : somme des gains maximaux possibles des mises acceptées ; au-delà, nouvelles mises refusées.

**Anti-abus** : un compte, une session active ; limite de demandes par seconde ; détection des encaissements systématiques juste avant l'arrêt.

## 9. Performance, sécurité, tests

| Exigence | Cible proposée |
| --- | --- |
| Traitement d'un encaissement | < 50 ms dans 99 % des cas |
| Écart d'affichage entre joueurs | < 200 ms |
| Joueurs simultanés | À définir ; tester à trois fois le pic attendu |
| Poids du client au premier chargement | < 1 Mo, jouable en 3G |
| Disponibilité | 99,9 % ; bascule du moteur en < 10 s |
| Reprise après coupure réseau | État complet restauré par `state.sync` |

Sécurité : TLS partout ; jetons courts liés au joueur ; le client ne reçoit jamais le point d'arrêt avant l'arrêt ; séparation des droits entre configuration et chaîne de graines ; test d'intrusion par un tiers avant ouverture.

Tests à passer avant mise en ligne :

- Simulation de 10 millions de manches : RTP mesuré conforme à la marge.
- Seconde implémentation indépendante du tirage, résultats identiques.
- Rejeu en double de chaque demande d'argent : aucun double mouvement.
- Coupure du moteur à chaque état : remboursements conformes.
- Portefeuille indisponible ou lent : aucune mise sans débit, aucun gain perdu.
- Charge à trois fois le pic, réseau mobile dégradé.
- Rapprochement quotidien `wallet_tx` / portefeuille.

Mesures à exposer : exposition de la manche en cours, RTP glissant, délai des appels portefeuille, crédits en attente, nombre de connexions.

## 10. Client de jeu : la course dans la jungle

Thème : un aventurier adulte poursuivi par des animaux dans la jungle. Univers, personnage et nom originaux, créés pour Bet360 ; aucune reprise d'un jeu existant. Le client ne calcule aucun résultat.

| Événement reçu | Ce que l'écran montre |
| --- | --- |
| `round.betting` | Aventurier à l'arrêt à la lisière, compte à rebours, panneaux de mise actifs |
| `round.started` | Départ ; le décor défile, le multiplicateur suit la courbe depuis `startedAt` |
| Palier franchi (2x, 10x, 100x) | Changement de décor et d'animal, calculé localement |
| `bet.cashed` | Gain affiché et mis à l'abri ; la course continue |
| `round.crashed` | L'animal rattrape l'aventurier ; multiplicateur figé, graine affichée |
| `state.sync` | Reprise de la scène après reconnexion |

Choix proposés : Canvas 2D ou WebGL (PixiJS ou Phaser) ; animations en boucles courtes ; décor en parallaxe ; boutons de mise et d'encaissement en HTML par-dessus la scène ; mode allégé pour téléphones lents ; son coupé par défaut. Visuels provisoires en attendant le designer.

Règle de sécurité : l'animal affiché et le moment de la capture découlent de `round.crashed` ; rien dans l'animation ne peut trahir le point d'arrêt.
