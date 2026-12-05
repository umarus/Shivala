# Back-office et plateforme multi-opérateurs — dossier de conception

Auteur : Awa. Statut : **dossier VALIDÉ par le propriétaire du produit le 2026-12-04 (D-113) ; construction lancée (jalon 6).** Réponses du propriétaire : D-113 à D-117 ; forme du contrat : D-118. Les recommandations du dossier sont devenues des décisions ; ce qui a changé par rapport à la version soumise est signalé « (2026-12-04) ». Rien n'est encore construit hormis les contrats (J6-A1) : voir `PLAN.md` §8 bis. Référence : [`SPEC.md`](SPEC.md) (fait foi pour le jeu), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`WALLET-API.md`](WALLET-API.md), [`INTEGRATION-SIMULEE.md`](INTEGRATION-SIMULEE.md), [`DECISIONS.md`](DECISIONS.md) (D-099 à D-118), plan de construction : [`PLAN.md`](PLAN.md) §8 bis (jalon 6).

Origine : décision du propriétaire du produit du 2026-12-04, « il faut les back-offices maintenant », qui lève D-033 (D-099). Ses réponses : le jeu sera exploité par **Bet360 et par des opérateurs tiers** ; la première version contient **les quatre modules** — suivi en direct et exposition, réglages et limites, rapports et finance, joueurs et service client.

---

## 0. En bref, pour décider

**Ce que l'on construit.** Une console web réservée au personnel (pas aux joueurs), qui permet à Bet360 et à chaque opérateur partenaire de suivre le jeu en direct, de régler ses limites, de sortir ses chiffres et de traiter les demandes de ses joueurs. Pour que plusieurs opérateurs puissent proposer le jeu, le serveur de jeu lui-même devient **multi-opérateurs** : chaque opérateur branche son propre portefeuille, joue dans sa devise, avec ses limites, et ne voit que ses joueurs et ses chiffres.

**La question centrale : tous les joueurs voient-ils le même crash ?**

| | Manches **partagées** (recommandé) | Manches **séparées** par opérateur |
| --- | --- | --- |
| En une phrase | Un seul tirage, tous les sites voient la même course au même instant ; chaque opérateur paie ses joueurs depuis son portefeuille | Chaque opérateur a sa propre course, son propre tirage |
| Pour le joueur | Plus vivant : plus de monde dans le fil des mises | Fil plus calme sur un petit site |
| Équité vérifiable | Une seule chaîne de graines publiée, vérifiable par tous | Une chaîne, un sel et une page de vérification par opérateur |
| Marge | **La même pour tous les opérateurs** d'une même course | Chaque opérateur peut avoir la sienne |
| Coût d'exploitation | Un moteur (et son secours) | Un moteur et son secours par opérateur |
| Conformité | Convient si les régulateurs l'acceptent | Nécessaire si un régulateur exige des manches propres au pays |

**Décidé (D-102, D-113) : manches partagées, dans une « salle » commune.** La « salle » (un moteur, une chaîne de graines, une marge) devient l'unité du jeu : on construit une seule salle partagée, mais le découpage est prévu partout, pour pouvoir ouvrir une salle dédiée plus tard sans tout refaire.

**Les autres choix, décidés le 2026-12-04.** Une plateforme centrale exploitée par Bet360 (D-103). Un opérateur = une devise ; aucune conversion d'argent, jamais ; **XOF, EUR et USD** dans la première version, EUR et USD avec leurs centimes (D-114) ; rapports par devise, consolidation seulement indicative (D-115). Une seule base de données par installation, chaque ligne marquée de son opérateur, et un cloisonnement imposé par la base elle-même. Connexion au back-office par mot de passe **et** code à usage unique pour tout le monde (D-110). **Aucune fonctionnalité réglementaire** dans cette version, exports génériques seulement (D-116).

**L'ampleur.** **20 tâches en 6 vagues** (jalon 6) ; les trois tâches « plusieurs salles à la fois » sortent de la V1 (D-113). Tous les membres de l'équipe y participent ; l'interface du back-office est construite par Inès, son API et le lanceur par Yao (D-112, D-113).

**Ce qui a été décidé** (détail au §12) : Q-28 à Q-31 et Q-33 à Q-37 tranchées le 2026-12-04, Q-32 retirée (« oublie les exigences réglementaires »). **Reste ouvert** : Q-27 (pause en fin de manche, construite sur la recommandation, provisoire), R-8 (format du pseudo masqué), Q-38 (le kit de conformité technique du portefeuille est-il retiré lui aussi ?).

---

## 1. Objectifs et périmètre de la première version

**Objectifs.**

1. **Voir** : à tout instant, savoir ce qui se joue, combien est misé, combien la maison risque et combien elle gagne ou perd, pour la plateforme entière et pour chaque opérateur.
2. **Régler** sans risque : changer une limite selon les règles déjà décidées (préavis de 24 heures, D-055 et D-063), à deux personnes, et toujours pouvoir **suspendre** le jeu immédiatement.
3. **Rendre des comptes** : chiffres exacts par jour, par opérateur et par pays, exportables en CSV pour la comptabilité (aucun format réglementaire en V1, D-116), identiques quel que soit le moment où on les recalcule une fois la journée close.
4. **Servir le joueur** : retrouver l'historique d'un joueur, le bloquer, verser un gain dont le crédit a été refusé (D-066), prouver le résultat d'une manche.
5. **Accueillir un opérateur tiers** en quelques étapes connues : clés, portefeuille, URL de lancement, environnement d'essai, vérification de conformité de son portefeuille.

**Principes, qui ne changent pas.**

- **Le back-office ne touche jamais l'argent directement.** Il ne modifie ni une mise, ni un mouvement, ni une manche ; il n'émet aucun débit ni crédit. Toute correction est un **ajout** (SPEC §7, D-027). Les seules écritures du back-office sont : des demandes de changement de réglage, des blocages de joueurs, des suspensions, l'inscription d'un versement manuel (D-066), la gestion des opérateurs et des utilisateurs, et le journal d'audit.
- **Le back-office ne voit jamais un secret du jeu.** Aucun rôle, même le super-administrateur, n'a accès à la chaîne de graines ni au point d'arrêt d'une manche avant son arrêt (SPEC §3, §9 : droits séparés entre configuration et chaîne de graines). Le direct montre le multiplicateur public, comme l'écran du joueur.
- **Les garde-fous déjà décidés s'appliquent au back-office comme à une personne qui écrirait en base** : préavis de 24 heures sur les cinq clés liées, imposé par la base ; quatre changements en attente au plus par clé ; ajout seul.
- **Une donnée de joueur ne sort jamais du périmètre de son opérateur**, sauf vers le personnel de la plateforme qui en a le droit (§4).

---

## 2. Vocabulaire

| Terme | Sens | Nom technique proposé |
| --- | --- | --- |
| **Plateforme** | L'installation du jeu exploitée par Bet360 (ou par l'entité que Q-34 désignera), qui sert plusieurs opérateurs | — |
| **Opérateur** | Une entité qui propose le jeu à ses joueurs : un site de paris, avec son portefeuille, sa devise, sa licence. Bet360 Côte d'Ivoire (Noventis SAS, XOF) est le premier ; une entité Bet360 par pays est probable ; des opérateurs tiers suivront | `operatorId` (identifiant court et stable, par exemple `bet360-ci`) |
| **Salle** | Un moteur, une chaîne de graines, un sel, une configuration de tirage (marge, multiplicateur maximal, durées). Tous les joueurs d'une salle voient la même course. Un opérateur joue dans une salle | `roomId` |
| **Joueur** | Un compte chez un opérateur. **Un joueur est le couple (opérateur, identifiant chez l'opérateur)** : deux opérateurs peuvent avoir chacun un joueur `12345`, ce sont deux joueurs | (`operatorId`, `playerId`) |
| **Utilisateur du back-office** | Une personne du personnel, rattachée à la plateforme ou à un opérateur, avec un ou plusieurs rôles | `userId` |
| **Portée** | Ce sur quoi porte un droit ou un réglage : la plateforme entière, une salle, ou un opérateur | `scope` |
| **Mises, gains, GGR** | Définis exactement au §6 | — |

---

## 3. Architecture multi-opérateurs

### 3.1 Ce qui existe aujourd'hui (mesuré dans le code au 2026-12-04)

- **Un seul moteur, une seule chaîne de graines, une seule manche à la fois, commune à tous les joueurs.** Le moteur diffuse `round.betting`, `round.started`, `round.crashed` à toutes les passerelles (Pub/Sub `broadcast`) ; la table `rounds` n'a qu'une suite d'indices de chaîne (`rounds_chain_index_key`). **Le jeu est donc déjà, par construction, en « manches partagées »** : c'est la forme la moins coûteuse à étendre.
- **Le moteur ne manipule aucun montant** hormis la mise et le seuil d'encaissement d'office propre à chaque mise (`forcedCashoutCents`, calculé par le service de mises : D-032, D-060). Il ignore la devise. Une salle partagée entre opérateurs de devises différentes ne lui demande presque rien.
- **Une seule configuration** (`game_config`, seize clés, toutes globales), **une seule devise** (`CURRENCIES = ['XOF']`, `amountXofSchema`), **un seul portefeuille** (une URL, une clé : `WALLET_BASE_URL`, `WALLET_KEY_ID`, `WALLET_HMAC_KEY`), **un seul plafond d'exposition par manche** (`round_exposure`, une ligne par manche), un joueur nommé par son seul `playerId` (`bets.player_id`, `sessionOwnerKey(playerId)`), un fil public commun.
- **Aucune notion d'opérateur, d'utilisateur humain, de rôle humain, de suspension du jeu ni de blocage d'un joueur côté jeu.** Le blocage existe seulement chez le portefeuille (`PLAYER_BLOCKED`).

### 3.2 La question centrale : manches partagées ou séparées

**Option A — Manches partagées (modèle des grands fournisseurs de jeux « crash »).** Une salle, un moteur, une chaîne ; chaque opérateur branche son portefeuille.

- *Équité vérifiable* : une seule chaîne publiée, un seul sel ; la page de vérification est la même pour tous ; aucun opérateur tiers ne peut influencer le tirage, puisqu'il ne connaît pas les graines. La confiance des opérateurs tiers porte sur la plateforme (qui détient la chaîne) : c'est le cas aujourd'hui pour Bet360 lui-même ; une certification par un laboratoire indépendant la renforcerait (hors V1).
- *Exposition* : chaque opérateur paie ses gagnants depuis son portefeuille ; son risque est borné par **son** plafond par manche, dans **sa** devise. Mais le risque est **corrélé** : une manche à 500x touche tous les opérateurs au même instant. La plateforme suit une exposition globale indicative (§6.4).
- *Conformité* : acceptable si le régulateur admet que ses joueurs partagent un tirage avec des joueurs d'autres pays. Ce n'est pas un partage d'argent (chaque joueur gagne contre son opérateur, pas contre les autres joueurs), mais certains régulateurs exigent des manches ou des serveurs propres au pays : à vérifier pays par pays (Q-32).
- *Charge* : tous les joueurs dans une salle, donc plus de mises par manche pour le même moteur. Le registre du moteur a été mesuré à 10 000 mises actives sans dépasser 5 ms par battement (J2-K2) ; la charge réelle reste à mesurer (J5-S4).
- *Coût* : un moteur et son secours, une chaîne à générer, garder et publier.
- *Rapports* : chaque manche a des chiffres par opérateur ; la manche elle-même est commune.
- *Limite* : **la marge et le multiplicateur maximal sont les mêmes pour tous les opérateurs d'une salle**, parce qu'ils entrent dans le tirage (D-039, `FAIRNESS.md` §6). La durée des mises aussi. Un opérateur qui veut une autre marge doit avoir une autre salle.

**Option B — Manches séparées.** Un moteur, une chaîne, un sel et une page de vérification par opérateur.

- Tout est cloisonné, chaque opérateur peut avoir sa marge ; mais chaque opérateur coûte un moteur et son secours, une chaîne à générer et à publier (avec sa preuve datée, R-10), une surveillance, et le fil public d'un petit opérateur est vide.

**Option C, retenue (D-102, D-113) — des salles : A par défaut, B quand il le faut.** La salle devient l'unité du moteur. La première version tourne avec **une seule salle partagée** ; le `roomId` figure dès le départ dans les contrats, les clés Redis, les événements et la base, pour qu'ouvrir une seconde salle (un pays dont le régulateur l'exige, un opérateur qui veut une autre marge) soit une tâche d'exploitation et non une refonte. Faire tourner **plusieurs salles en même temps** n'entre pas dans la V1 (D-113) ; les trois tâches correspondantes restent décrites dans `PLAN.md` J6 pour plus tard.

### 3.3 Hébergement (D-103, Q-29)

| Option | Pour | Contre |
| --- | --- | --- |
| **Plateforme centrale** exploitée par Bet360, qui sert tous les opérateurs par Internet (modèle « serveur de jeux à distance ») — **recommandé** | Une seule exploitation, une seule mise à jour, salle partagée possible, rapports consolidés | Bet360 devient prestataire technique des tiers : disponibilité, sécurité et contrats à la hauteur ; certains régulateurs peuvent exiger un serveur dans le pays |
| Une installation par opérateur | Cloisonnement total, conformité « serveur local » simple | Autant d'exploitations et de mises à jour que d'opérateurs ; pas de salle partagée entre eux ; coût multiplié |

**Décidé (D-103, D-113) : plateforme centrale.** Le même code doit **aussi** pouvoir être installé à part (une « installation nationale » qui sert un ou plusieurs opérateurs d'un pays) : rien dans la conception ne suppose qu'il n'existe qu'une installation. Rien ne la construit en V1 (D-116). Chaque installation est multi-opérateurs ; elle a sa base, son Redis, sa ou ses salles.

### 3.4 Devises (D-114, D-115 ; Q-30 tranchée le 2026-12-04)

Réponse du propriétaire : « pour les devises : XOF, euro, dollars ».

- **Trois devises en V1, structure ouverte.** `XOF` (exposant ISO 4217 : 0, pas de décimales), `EUR` (exposant 2), `USD` (exposant 2). Pas de XAF pour l'instant. Ajouter une devise, c'est une ligne au contrat (`CURRENCY_EXPONENTS`) et une décision.
- **Un opérateur a une seule devise**, fixée à sa création : celle des comptes de ses joueurs. Un opérateur qui aurait des joueurs dans deux devises est enregistré comme deux opérateurs.
- **Aucune conversion d'argent, jamais.** Un joueur mise, gagne et est remboursé dans la devise de son compte ; le portefeuille de son opérateur ne voit que sa devise. Le `currency` de `session/validate` doit être celui de l'opérateur (la passerelle refuse sinon).
- **Montants entiers en unités mineures.** Un montant est un entier du franc pour XOF, du **centime** pour EUR et USD (12,34 € s'écrit `1234`). Jamais un nombre à virgule, jamais un texte décimal dans un contrat ; chaque montant voyage avec sa devise. **Un montant XOF avec des centimes est refusé** à la saisie, comme un montant EUR à trois décimales.
- **Arrondis.** Les formules du gain, de l'exposition et de l'encaissement d'office (D-021, D-031, D-032) s'écrivent en unités mineures : le gain est arrondi au franc inférieur pour XOF, **au centime inférieur** pour EUR et USD.
- **Limites par opérateur, dans sa devise et en unités mineures** : `minBet`, `maxBet`, `maxPayoutPerBet`, `maxRoundExposure` sont des réglages d'opérateur (§5.2). Le moteur n'en voit rien d'autre que le seuil d'encaissement d'office de chaque mise, déjà exprimé en multiplicateur.
- **Rapports par devise, toujours ; consolidé seulement indicatif (D-115).** Aucun total n'additionne deux devises. Un écran et un export « consolidé » montrent, dans une devise de référence choisie (XOF par défaut), chaque montant converti avec **le taux employé, sa date et la mention « indicatif »** ; les taux sont saisis et datés à deux personnes par la finance de la plateforme ; sans taux pour une date, pas de montant consolidé. La parité fixe EUR/XOF (655,957) est saisie comme un taux daté. **Un taux ne sert jamais à un mouvement d'argent**, ni à une limite, un plafond, une clôture ou un relevé mensuel.
- **Le fil public d'une salle partagée** porte la devise de chaque montant (« 5 000 F CFA », « 12,50 € », « 3,00 $ »).

### 3.5 Isolation des données (D-105)

| Option | Pour | Contre |
| --- | --- | --- |
| Une base par opérateur | Cloisonnement physique | Manches partagées impossibles à archiver une fois ; migrations × N ; rapports plateforme par assemblage ; coûteux |
| **Une base par installation, chaque ligne marquée `operator_id`, cloisonnement imposé par la base (sécurité au niveau des lignes, RLS de PostgreSQL)** — **recommandé** | Une manche partagée existe une fois ; un seul schéma ; rapports simples ; le cloisonnement ne dépend pas de la vigilance du code | Une erreur de politique de sécurité est grave : elle se teste (J6-S1) |

**Règles.**

1. **Tables communes à la salle** (sans `operator_id`) : `rounds`, la configuration de la salle, les événements du moteur. Une manche est publique une fois terminée : rien de propre à un opérateur n'y figure.
2. **Tables propres à un opérateur** (`operator_id` obligatoire, jamais modifiable) : mises (`bets`), mouvements (`wallet_tx`), exposition par manche et par opérateur, crédits refusés et versements, joueurs, blocages, suspensions, configuration de l'opérateur, demandes de changement, clôtures journalières, utilisateurs et rôles d'opérateur, journal d'audit (avec `operator_id` nul pour une action de plateforme).
3. **Le service de mises** (rôle `shivala_bets`) écrit pour tous les opérateurs : il voit toutes les lignes, comme aujourd'hui. Son code filtre par opérateur, mais **le cloisonnement du back-office ne repose pas sur lui**.
4. **Le back-office lit sous un rôle dédié** (`shivala_backoffice`, sans droit de suppression, sans droit sur les tables d'argent autre que la lecture), **soumis à la sécurité au niveau des lignes** : chaque transaction du back-office fixe, par `SET LOCAL`, la portée de l'utilisateur (`shivala.scope_operator_ids`) ; les politiques n'exposent que les lignes de ces opérateurs. Un utilisateur de plateforme a une portée « tous ». Un défaut dans le code de l'API ne peut donc pas montrer les joueurs d'un opérateur à un autre.
5. **Installation séparée** (§3.3) si un jour la loi exige que les données des joueurs restent dans un pays : possible par l'architecture, hors V1 (D-116).
6. **Données personnelles.** Le jeu ne détient aucune donnée d'identité : un identifiant opaque et un pseudo, fournis par l'opérateur. La connaissance du client (KYC), les coordonnées, l'auto-exclusion restent chez l'opérateur. Le back-office n'en ajoute pas (les notes de dossier, §5.4, sont bornées et avertissent de ne pas y écrire de donnée personnelle).

### 3.6 Identité d'un joueur de bout en bout (D-101)

Un joueur est (`operatorId`, `playerId`). Conséquences, composant par composant (le détail des changements est au §10) :

- **Passerelle** : l'opérateur est connu à l'ouverture de la session (ticket de lancement, §8.3) ; la session vérifiée porte `operatorId` ; la clé de session devient `sessionOwnerKey(operatorId, playerId)` ; la vérification du jeton se fait auprès du portefeuille **de cet opérateur**.
- **API interne des mises** : chaque requête qui nomme un joueur nomme son opérateur (`placeBet`, `cancelBet`, `playerState`).
- **Base** : unicité (`round_id`, `operator_id`, `player_id`, `slot`) parmi les mises non `CANCELLED` (D-054). `request_id` reste unique pour toute l'installation (D-062 : identifiants aléatoires de 122 bits).
- **Portefeuille** : chaque opérateur ne reçoit que des appels pour ses joueurs, sur son URL, signés avec sa clé.
- **Moteur** : rien. Il ne connaît que des mises (`betId`), jamais des joueurs.
- **Client de jeu** : rien de nouveau à afficher sur l'identité ; il affiche la devise et les limites de son opérateur (§10.6).

---

## 4. Rôles, droits, double validation, journal d'audit

### 4.1 Rôles (D-108)

Chaque rôle est attribué **avec une portée** : la plateforme (P) ou un opérateur (O). Un utilisateur peut avoir plusieurs rôles ; un utilisateur d'opérateur n'appartient qu'à un opérateur.

| Rôle | Portée | Pour qui | En une phrase |
| --- | --- | --- | --- |
| **Super-administrateur plateforme** | P | Deux ou trois personnes nommées de la plateforme (Q-34) | Crée les opérateurs et leurs administrateurs, règle la salle, voit tout |
| **Administrateur opérateur** | O | Responsable du jeu chez l'opérateur | Gère les utilisateurs et les réglages de son opérateur |
| **Gestion des risques** | P ou O | Responsable risques | Suit l'exposition, suspend, propose et valide les limites |
| **Finance** | P ou O | Comptabilité, contrôle de gestion | Rapports, exports, rapprochement, versements manuels |
| **Service client** | P ou O | Agents du support | Fiche joueur, blocage, gains à verser, vérification d'une manche |
| **Lecture seule** | P ou O | Direction, auditeur interne (aucun accès de régulateur en V1, D-116) | Voit sans agir ; exports si la case « exports » est cochée |

### 4.2 Qui peut quoi

« 1 » : une personne suffit. « 2 » : double validation (§4.3). « — » : interdit. Un rôle d'opérateur n'agit que sur son opérateur ; un rôle de plateforme agit sur tous.

| Action | Super-admin P | Admin O | Risques | Finance | Service client | Lecture seule |
| --- | --- | --- | --- | --- | --- | --- |
| Voir le direct (§5.1) | Tout | Son opérateur | Sa portée | Sa portée | Sa portée | Sa portée |
| **Suspendre** le jeu d'un opérateur | 1 | 1 | 1 | — | — | — |
| Lever la suspension d'un opérateur | 1 | 1 | 1 | — | — | — |
| **Mettre la salle en pause** / la reprendre | 1 | — | 1 (P seulement) | — | — | — |
| Proposer ou valider un changement de **réglage d'opérateur** | 2 | 2 | 2 | — | — | — |
| Proposer ou valider un changement de **réglage de salle** (marge, multiplicateur maximal, durées) | 2 | — | 2 (P seulement) | — | — | — |
| Fixer les **plages autorisées** d'un opérateur (§5.2) | 2 | — | 2 (P seulement) | — | — | — |
| Rapports et exports CSV | Oui | Oui | Lecture | Oui | — | Si autorisé |
| Saisir un taux de consolidation | 2 | — | — | 2 (P seulement) | — | — |
| Fiche et historique d'un joueur | Oui | Oui | Oui | Oui | Oui | Oui |
| **Bloquer** un joueur au jeu | 1 | 1 | 1 | — | 1 | — |
| Débloquer un joueur | 2 | 2 | 2 | — | 2 | — |
| Inscrire le versement d'un gain dont le crédit a été refusé (D-066) | 1 | 1 | — | 1 | 1 | — |
| Vérifier une manche | Oui | Oui | Oui | Oui | Oui | Oui |
| Créer un opérateur, changer son statut | 2 | — | — | — | — | — |
| Régler le portefeuille d'un opérateur (URL, clés) | 2 | 2 (proposer seulement : validé par la plateforme) | — | — | — | — |
| Créer un utilisateur, attribuer un rôle | 2 pour un rôle d'administrateur, de risques ou de finance ; 1 sinon | Idem, dans son opérateur, sauf « administrateur » (plateforme) | — | — | — | — |
| Lire le journal d'audit | Tout | Son opérateur | Sa portée | Sa portée | — | Si autorisé |

### 4.3 Double validation (« quatre yeux »)

- **Deux personnes différentes** : celle qui propose et celle qui valide. Le système refuse que la même personne valide sa propre demande, y compris sous un autre compte qu'elle détiendrait : un compte = une personne nommée, aucun compte partagé.
- **Chacune doit avoir le droit de l'action** à l'instant où elle agit (un droit retiré entre-temps annule la validation).
- **La validation redemande le code à usage unique** (réauthentification), et affiche ce qui sera fait, en clair (« `maxBet` de bet360-ci passe de 100 000 à 150 000 XOF ; annonce publique immédiate ; entrée en vigueur au plus tôt le 2026-12-06 à 10 h 00 »).
- **Une demande expire** si elle n'est pas validée sous 72 heures ; elle peut être retirée par son auteur ou refusée (motif obligatoire).
- **Le préavis court à partir de la validation**, pas de la proposition : c'est la validation qui insère la ligne dans la configuration, et l'instant d'annonce est pris par la base (D-055, D-072). Une demande proposée et pas encore validée n'est **pas** publique et n'est pas une annonce.
- **Actions à deux personnes (liste de départ, Proposée)** : les cinq clés liées au préavis et toutes les autres clés de salle ou d'opérateur ; les plages autorisées ; le portefeuille d'un opérateur (URL, clés, activation) ; la création d'un opérateur et son passage en production ; l'attribution d'un rôle d'administrateur, de risques ou de finance ; le déblocage d'un joueur ; un taux de consolidation.
- **Actions à une personne**, parce qu'elles réduisent le risque ou qu'un retard coûte au joueur : suspendre ou reprendre ; bloquer un joueur ; inscrire un versement (avec la référence du versement chez l'opérateur, comme aujourd'hui).

### 4.4 Journal d'audit

- **Toute action qui change quelque chose** est inscrite : connexion réussie ou refusée, déconnexion, réauthentification, proposition, validation, refus, retrait, expiration, suspension, pause, blocage, versement, création ou changement d'utilisateur, de rôle, d'opérateur, de portefeuille, de taux, génération et téléchargement d'un export. **Les consultations sensibles aussi** : ouverture d'une fiche joueur, recherche d'un joueur, lecture du journal d'audit lui-même.
- **Contenu d'une ligne** : instant (horloge de la base), utilisateur (`userId`) et sa portée, opérateur concerné, action, objet, avant et après (pour un réglage), motif, adresse IP, identifiant de la requête. Jamais un secret, un mot de passe, un code à usage unique, une clé de portefeuille, un jeton, une graine.
- **Ajout seul**, comme aujourd'hui (`audit_log`, déclencheurs qui refusent `UPDATE`, `DELETE`, `TRUNCATE`).
- **Chaîné** (choix technique, D-108) : chaque ligne porte l'empreinte SHA-256 de la précédente de la même installation ; une ligne supprimée ou modifiée par quelqu'un qui contournerait les droits se voit. L'empreinte de la dernière ligne de chaque jour figure dans la clôture journalière (§6.6), exportée chez l'opérateur : il garde de quoi prouver que le journal n'a pas été réécrit.
- **Lecture** : chaque opérateur lit les lignes qui le concernent ; la plateforme lit tout.

---

## 5. Les modules, écran par écran

Conventions communes : chaque écran indique la portée affichée (un opérateur, ou « tous » pour la plateforme) ; un utilisateur de plateforme choisit l'opérateur dans une liste, ou « tous » ; les montants sont affichés dans la devise de l'opérateur, avec ses décimales (aucune pour XOF, deux pour EUR et USD), jamais additionnés entre devises sauf sur les écrans « consolidé », marqués « indicatif », qui disent le taux employé et sa date (D-115) ; toute action ouvre une confirmation qui dit son effet en une phrase.

### 5.1 Module A — Suivi en direct et exposition

**A1. Tableau de bord du direct** (actualisé en continu, une à deux fois par seconde).

| Zone | Ce qu'on voit | Source |
| --- | --- | --- |
| Manche en cours | Identifiant, état (`BETTING`, `RUNNING`, `CRASHED`), compte à rebours ou multiplicateur public, durée écoulée. **Jamais le point d'arrêt avant l'arrêt** | État public de la manche (`PublicRoundSnapshot`) |
| Joueurs connectés | Nombre total (plateforme) ; par opérateur | Passerelles (mesure « connexions », par opérateur) |
| Mises de la manche | Nombre, montant total, par opérateur et dans sa devise ; mises actives, encaissées, perdues | Service de mises |
| **Exposition** | Par opérateur : exposition de la manche / plafond (`maxRoundExposure`), en barre ; plateforme : exposition consolidée indicative (§6.4) | Service de mises |
| **Résultat de la maison** | Pour la manche : résultat courant et pire cas (§6.4) ; pour la journée : GGR provisoire de l'opérateur (§6.2) | Service de mises |
| Dernières manches | Point d'arrêt, invalidée ou non, mises, gains, GGR par opérateur | `rounds`, `bets` |
| Santé | Moteur actif (verrou tenu), délai des appels au portefeuille **par opérateur**, crédits en attente, gains à verser et en retard (D-066), alertes ouvertes (`OPERATIONAL_ALERTS`) | Mesures (`/ops/v1/measures`, à étendre par opérateur) |
| État du jeu | Salle : en service / pause demandée / en pause ; opérateur : actif / suspendu (motif, par qui, depuis quand) | Suspensions (§5.1, A4) |

*Qui* : tous les rôles, dans leur portée. Un utilisateur d'opérateur voit la manche (publique) et **ses** chiffres ; il ne voit ni le nombre de joueurs, ni les mises, ni l'exposition des autres opérateurs.

**A2. Détail de la manche en cours** : la liste des mises de la manche pour l'opérateur choisi — joueur, pseudo, emplacement, montant, cible automatique, état, multiplicateur et gain d'encaissement. Tri par montant ou par exposition. *Qui* : risques, administrateur, service client, finance, lecture seule ; la plateforme voit tous les opérateurs.

**A3. Historique des manches** : liste paginée des manches terminées (point d'arrêt, graine révélée, marge et multiplicateur maximal de la manche, invalidée et motif, nombre de mises, mises, gains et GGR **par opérateur**), avec le lien « vérifier » (§5.4, D5). Filtres : période, invalidées seulement, point d'arrêt au-delà d'un seuil.

**A4. Pause et suspension.**

- **Suspendre un opérateur** (D-107) : les nouvelles mises de ses joueurs sont refusées (code `GAME_SUSPENDED`), un message s'affiche dans leur jeu ; **les mises déjà acceptées vont au bout de la manche** (elles sont débitées et connues du moteur : SPEC §8, un joueur garde ses mises actives). Effet dès la manche suivante pour les mises, immédiat pour le message. Les autres opérateurs de la salle ne sont pas touchés. Motif obligatoire. Reprise : même écran.
- **Mettre la salle en pause** (plateforme seulement) : le moteur **termine la manche en cours** puis n'en ouvre plus (réponse recommandée à Q-27) ; les joueurs voient « jeu en pause ». Reprise : le moteur ouvre la manche suivante. **L'arrêt immédiat** (manche en cours invalidée et remboursée, inscrite au journal public des manches invalidées, D-056) reste une procédure d'urgence de l'exploitation (`RUNBOOK.md`), pas un bouton du back-office en V1.
- Chaque pause, suspension et reprise est inscrite au journal d'audit et dans l'historique de l'état du jeu (lu par les rapports : une journée suspendue se voit).

### 5.2 Module B — Réglages et limites

**Répartition des seize clés actuelles entre deux portées** (D-106) :

| Portée | Clés | Qui les règle | Préavis de 24 h (D-055, D-063) |
| --- | --- | --- | --- |
| **Salle** (commune à tous les opérateurs de la salle, parce qu'elle entre dans le tirage ou l'horloge du moteur) | `houseEdgeBps` (marge), `maxMultiplierCents`, `bettingDurationMs`, `crashedDurationMs`, `growthRatePerMs`, `slotsPerPlayer`, `syncIntervalMs`, `engineFailoverMaxMs`, `betIntakeGuardMs` | Plateforme (super-admin, risques P) | `houseEdgeBps`, `maxMultiplierCents` |
| **Opérateur** (dans sa devise) | `currency` (fixée à la création, jamais changée), `minBet`, `maxBet`, `maxPayoutPerBet`, `maxRoundExposure`, `requestsPerSecondLimit`, `creditAlertAfterMs` | L'opérateur (administrateur, risques) ou la plateforme | `maxBet`, `maxPayoutPerBet`, `maxRoundExposure` |
| **Plateforme → opérateur : plages autorisées** | Pour chaque clé d'opérateur, un minimum et un maximum que l'opérateur ne peut pas dépasser (par exemple `maxPayoutPerBet` ≤ 10 000 000 XOF), fixés par contrat | Plateforme | Non (ce n'est pas une valeur appliquée au jeu ; une plage qui exclurait la valeur en vigueur est refusée) |

Ce que le propriétaire appelle « la marge » est donc un réglage **de salle** : dans une salle partagée, il change pour tous les opérateurs à la fois (Q-35).

Les règles déjà décidées s'appliquent **à chaque portée** : préavis de 24 heures dans les deux sens pour les clés liées, imposé par la base ; quatre changements en attente au plus par clé et par portée ; pas de retrait d'une annonce ; cohérence `minBet` ≤ `maxBet` ≤ `maxPayoutPerBet` à tout instant futur, par opérateur ; recontrôle par le service de mises et verdict enregistré (D-072, D-085) ; publication aux joueurs des changements annoncés (`drawParameterSchedule`, désormais par salle **et** par opérateur : un joueur voit la marge de sa salle et les limites de son opérateur). **Conséquence, inchangée (D-063) : en moins de 24 heures, le seul levier sur le risque est la suspension.** L'écran le dit.

**B1. Réglages en vigueur.** Pour la portée choisie : chaque clé, sa valeur, depuis quand, qui l'a proposée et validée, et les changements annoncés avec leur instant d'entrée en vigueur ; les plages autorisées de l'opérateur. *Qui* : tous les rôles, dans leur portée.

**B2. Proposer un changement.** Formulaire par clé ; contrôles avant envoi : valeur dans le domaine de la clé, dans la plage autorisée, cohérente avec les autres clés à l'instant d'entrée en vigueur ; calcul et affichage de l'**entrée en vigueur au plus tôt** (validation + 24 h + 1 min pour une clé liée, D-130 ; validation + 30 jours pour un paramètre du tirage d'une salle ; manche suivante sinon) ; choix d'une entrée en vigueur plus tardive ; motif obligatoire. Plusieurs clés qui dépendent l'une de l'autre se proposent **ensemble**, en une demande validée d'un bloc (D-063 règle 5). *Qui* : voir §4.2.

**B3. Changements à valider.** La file des demandes que l'utilisateur peut valider (jamais les siennes) : ce qui change, l'avant et l'après, l'auteur, le motif, l'effet calculé (par exemple « l'exposition maximale d'une manche pour bet360-ci passe de 50 à 80 millions de F CFA »). Valider (code à usage unique redemandé) ; refuser (motif). À la validation, la ligne est insérée dans la configuration, ce qui vaut annonce publique.

**B4. Historique.** Toutes les demandes (proposée, validée, refusée, retirée, expirée), toutes les lignes de configuration avec leur verdict de préavis, filtrables par clé, portée, personne.

### 5.3 Module C — Rapports et finance

Toutes les définitions sont au §6 ; un rapport n'invente aucun chiffre qui n'y est pas défini.

**C1. Synthèse.** Pour une période, un opérateur (ou plusieurs, regroupés par devise), un pays : mises, nombre de mises, gains, **GGR**, **marge réelle**, marge théorique et écart, RTP réel, remboursements (mises de manches invalidées), nombre de manches et de manches invalidées, joueurs actifs, mise moyenne, plus gros gain ; courbe par jour. Une période qui contient la journée en cours la marque « provisoire ».

**C2. Journées.** Une ligne par opérateur et par journée comptable (§6.6), avec son état : *ouverte*, *close* (chiffres figés, empreinte de contrôle), *close avec ajustement* (§6.6). C'est la source unique des exports.

**C3. Par manche.** Pour une manche : mises, gains, GGR par opérateur ; utile au rapprochement et aux contestations.

**C4. Paiements et rapprochement.** Pour un opérateur et une journée : crédits aboutis, en attente (et depuis quand), refusés puis versés à la main, refusés à verser et en retard (D-066) ; débits annulés sans issue connue (D-057) ; résultat du **rapprochement** avec le portefeuille de l'opérateur (J3-M2, par opérateur) : nombre de mouvements comparés, écarts nommés un par un.

**C5. Exports génériques (D-116).** Générés à la demande, en tâche de fond ; fichier CSV (UTF-8, séparateur `;`) ; chaque montant en **unités mineures entières**, avec une colonne `currency` et, pour la lecture humaine, une colonne du même montant en unités principales (texte, point décimal) ; empreinte SHA-256 du fichier inscrite au journal d'audit et affichée ; lien de téléchargement valable 24 heures. **Aucun format réglementaire en V1** (pas d'export LONACI) : les exports ci-dessous contiennent les chiffres qu'un tel format reprendrait.

| Export | Contenu | Pour qui |
| --- | --- | --- |
| Journées | Une ligne par opérateur et journée close : mises, gains, GGR, remboursements, nombre de mises, de manches, de joueurs actifs, empreinte de la clôture | Finance |
| Détail des mises | Une ligne par mise comptée : manche, joueur, emplacement, montant, cible, multiplicateur, gain, instants, statuts des mouvements | Finance |
| Relevé mensuel d'un opérateur | GGR du mois, report des mois négatifs, base, part de la plateforme (§6.7, D-117) ; dans la devise de l'opérateur | Finance plateforme, l'opérateur |
| Consolidé plateforme (**indicatif**) | Tous les opérateurs, par devise, puis converti dans une devise de référence au taux saisi et daté ; taux, date et mention « indicatif » sur chaque ligne (D-115) | Plateforme seulement |

**C6. Taux de consolidation** (plateforme, finance, à deux personnes ; D-115) : un taux par couple de devises et par date, saisi en texte décimal (9 décimales au plus), en ajout seul ; il s'applique aux journées à partir de sa date. La parité fixe EUR/XOF (655,957) se saisit comme les autres. Sans taux, pas de consolidé pour la date. Un taux ne sert jamais à un mouvement d'argent.

**Prélèvements et taxes : hors V1 (D-116).** La V1 fournit le **produit brut des jeux (GGR)** ; elle ne calcule ni redevance ni impôt, et n'a pas de colonne « prélèvement indicatif ».

### 5.4 Module D — Joueurs et service client

**D1. Recherche.** Par identifiant du joueur chez l'opérateur (exact), par `betId`, par `roundId`, par pseudo (début du pseudo). Résultats limités à la portée de l'utilisateur ; chaque recherche est inscrite au journal d'audit.

**D2. Fiche joueur.** Opérateur et identifiant, pseudo, premier et dernier passage, connecté ou non ; totaux sur une période (mises, gains, GGR du joueur, nombre de mises) ; **état au jeu** (actif, bloqué : par qui, quand, motif) et historique des blocages ; signalements d'encaissements suspects (D-028, signalement seul) ; notes de dossier. **Historique des mises**, paginé du plus récent au plus ancien : manche, emplacement, montant, cible, statut, multiplicateur, gain, et pour chaque mise ses mouvements portefeuille (débit, crédit, annulation : statut, nombre d'essais, code du portefeuille). Le solde n'est pas affiché comme une donnée du jeu : le jeu n'en détient pas (SPEC §6) ; un bouton « lire le solde au portefeuille » appelle `GET /balance` de l'opérateur et l'inscrit au journal.

**D3. Bloquer, débloquer.** Bloquer (une personne, motif obligatoire) : le joueur ne peut plus ouvrir de session ni miser **dans ce jeu** (`PLAYER_EXCLUDED`) ; une connexion ouverte reçoit le message et ne peut plus miser ; **ses mises déjà acceptées vont au bout de leur manche**, et ses gains lui sont crédités. Débloquer : à deux personnes. Le blocage au jeu ne remplace pas celui du compte chez l'opérateur (auto-exclusion, fraude), qui reste chez lui et se traduit déjà par `PLAYER_BLOCKED` au débit.

**D4. Gains à verser (crédits refusés).** La liste de D-066 par opérateur : mise, joueur, montant, refusé depuis, échéance à 24 heures, en retard ou non. Action « inscrire le versement » : référence du versement chez l'opérateur, une personne ; le jeu n'émet jamais de second crédit. Reprend `GET /ops/v1/refused-credits` et `POST /ops/v1/refused-credits/payouts`, qui existent.

**D5. Vérifier une manche.** Saisie d'un `roundId` (ou lien depuis une mise) : empreinte publiée, graine révélée, chaînage avec la manche voisine, marge et multiplicateur maximal de la manche, point d'arrêt recalculé, **verdict** `VERIFIED`, `CHAIN_ONLY` ou `FAILED` (`verifyRound` de `@shivala/fairness`, D-052) ; lien vers la page publique de vérification, à transmettre au joueur. Pour une manche invalidée : motif et graine (D-056). Puis les mises de **l'opérateur** dans cette manche.

**D6. Notes de dossier.** Texte court (500 caractères au plus), daté et signé par son auteur, ajout seul ; l'écran rappelle de n'y écrire aucune donnée personnelle (téléphone, pièce d'identité, adresse).

### 5.5 Administration (nécessaire aux quatre modules)

**E1. Opérateurs** (plateforme). Liste et fiche : nom, entité juridique, pays, devise (fixée à la création), fuseau horaire de la journée comptable, pourcentage de la plateforme (§6.7), salle, statut (*brouillon* → *recette* → *production* → *suspendu* → *fermé* ; passage en production à deux personnes), plages autorisées, contacts techniques.

**E2. Portefeuille de l'opérateur.** URL de base (production et recette), identifiant de clé, état des clés (deux valides au plus pendant une rotation, D-093 et `WALLET-API.md` §7.6), date de dernière rotation, résultat du dernier essai de connexion et compte rendu de la recette du portefeuille (le kit automatique du §8.4 est hors V1, D-116). **Les secrets ne sont jamais affichés** : générés par la plateforme, montrés une fois à la création pour transmission par un canal sûr, gardés dans le coffre de secrets ; le back-office n'en garde qu'une référence et une empreinte courte.

**E3. Utilisateurs et rôles.** Création (invitation par lien à usage unique, valable 24 heures, enrôlement obligatoire du code à usage unique avant tout accès), rôles et portée, désactivation immédiate, réinitialisation du second facteur (à deux personnes), dernière connexion.

**E4. Journal d'audit.** Recherche par période, utilisateur, action, opérateur, objet ; vérification de la chaîne d'empreintes sur la période affichée.

---

## 6. Données et calculs exacts

Tous les montants sont des **entiers en unités mineures** de la devise de l'opérateur (le franc pour XOF, le centime pour EUR et USD, D-114) et se rapportent **par devise** (D-115) ; tous les ratios sont en **points de base entiers, arrondis à l'inférieur** (comme `/ops/v1/measures`) ; aucun nombre à virgule n'entre dans un montant.

### 6.1 Ce qui compte comme une mise

- **Mise comptée** : une mise de statut final `CASHED` ou `LOST`. C'est une mise débitée et jouée.
- **Ne comptent pas** : `CANCELLED` (refusée ou annulée : débit jamais fait ou annulé) et `REFUNDED` (manche invalidée : remboursée au pair). Leur montant figure à part, dans « remboursements ».
- **Manche invalidée** : ses encaissements confirmés avant la panne sont acquis (SPEC §8) : ces mises sont `CASHED` et **comptent** ; les autres sont `REFUNDED` et ne comptent pas.
- Une mise encore `PENDING` ou `ACTIVE` ne compte que dans les chiffres « provisoires » du direct.

### 6.2 Les chiffres

| Chiffre | Définition exacte |
| --- | --- |
| **Mises** (chiffre d'affaires, *turnover*) | Σ `amount` des mises comptées |
| **Gains** (*payouts*) | Σ `payout` des mises `CASHED`. **Un gain dû compte au jour de son encaissement, qu'il ait été crédité, soit en attente ou ait été refusé puis versé à la main** : c'est une dette de l'opérateur envers le joueur dès la décision |
| **GGR** (produit brut des jeux) | Mises − Gains. Peut être négatif |
| **Marge réelle** (*hold*) | ⌊ GGR × 10 000 / Mises ⌋ en points de base (signée) ; vide si Mises = 0 |
| **RTP réel** | ⌊ Gains × 10 000 / Mises ⌋ |
| **Marge théorique** | ⌊ Σ (`amount` × `house_edge_bps` de la manche de la mise) / Mises ⌋. C'est la marge annoncée, pondérée par les mises ; un encaissement manuel rend en moyenne un peu moins que 100 % − marge (Q-26), donc la marge réelle attendue est **légèrement supérieure** à la théorique |
| **Écart de marge** | Marge réelle − marge théorique. À lire avec le nombre de manches : sur peu de manches, l'écart est dominé par le hasard. Le rapport affiche une bande de fluctuation normale (calculée par la simulation du testeur, J5-S1) et ne signale qu'un écart hors de cette bande |
| **Remboursements** | Σ `amount` des mises `REFUNDED` |
| **Joueurs actifs** | Nombre de joueurs distincts (`operator_id`, `player_id`) ayant au moins une mise comptée |
| **Gains à verser** | Σ des gains dont le crédit est refusé et le versement pas encore inscrit (D-066) |
| **Crédits en attente** | Σ des gains décidés dont le crédit n'a pas encore abouti (file des crédits) |

### 6.3 Ce qui n'est pas dans le GGR de la V1

Bonus, freebets, promotions (non gérés : P-2, D-098) ; prélèvements, redevances et impôts (§5.3) ; commission de la plateforme (Q-33). Le jour où ils existent, on définit un **produit net (NGR)** à côté du GGR, jamais à sa place.

### 6.4 Exposition et résultat en direct

- **Exposition d'une mise** (D-031, inchangé) : le plus petit de `maxPayoutPerBet` **de son opérateur**, ⌊ `amount` × `maxMultiplierCents` **de la salle** / 100 ⌋, et ⌊ `amount` × cible / 100 ⌋ si une cible automatique est fixée.
- **Exposition d'un opérateur sur une manche** : Σ des expositions des mises non `CANCELLED` de ses joueurs dans la manche. **Plafond : `maxRoundExposure` de l'opérateur**, en vigueur à l'ouverture de la manche, imposé par la base comme aujourd'hui (D-061), désormais par couple (manche, opérateur).
- **Exposition consolidée d'une manche** (plateforme) : Σ des expositions des opérateurs converties au taux de consolidation. **Indicateur seulement en V1** : aucun plafond global n'arrête une mise, puisque chaque opérateur paie ses propres gagnants. Le modèle commercial retenu (D-117) ne fait porter aucune perte à la plateforme : pas de plafond global en V1.
- **Résultat courant de la maison sur la manche** (par opérateur) : Σ des mises acceptées − Σ des gains déjà décidés. C'est le résultat si la manche s'arrêtait à l'instant.
- **Pire cas de la manche** : Σ des mises acceptées − Σ des gains déjà décidés − Σ des expositions des mises encore actives. C'est le résultat si toutes les mises actives atteignaient leur gain maximal possible.
- **GGR du jour en direct** : GGR des mises comptées de la journée comptable en cours + résultat courant de la manche en cours, marqué « provisoire ».

### 6.5 Rattachement d'une mise à une journée

- **Journée comptable d'un opérateur** : de 00 h 00 à 24 h 00 dans **son fuseau horaire** (IANA, fixé à la création : `Africa/Abidjan` pour la Côte d'Ivoire, UTC+0 ; `Africa/Douala` pour le Cameroun, UTC+1, etc.).
- **Une mise appartient à la journée où sa manche s'est terminée** : `crashed_at`, ou `voided_at` pour une manche invalidée, lu à l'horloge de la base. Une manche à cheval sur minuit appartient entièrement à la journée de sa fin.

### 6.6 Clôture journalière

- Une journée est **close** 2 heures après sa fin (délai de grâce pour les manches en clôture et les crédits en cours ; valeur proposée). La clôture calcule les chiffres du §6.2, les écrit **en ajout seul** dans une table des clôtures, avec l'empreinte SHA-256 de leur contenu et celle de la dernière ligne du journal d'audit.
- **Une journée close ne change plus.** Recalculer ses chiffres depuis les mises redonne les mêmes valeurs (essai de Seydou, J6-S3) ; s'ils différaient, c'est un défaut, signalé par une alerte.
- Un fait connu après la clôture (versement manuel d'un gain refusé) **ne change pas le GGR**, qui comptait déjà le gain ; il change seulement l'état des paiements (C4). Si une erreur venait à exiger une correction, elle s'inscrit comme **ajustement daté** rattaché à la journée d'origine, visible dans les exports, jamais comme une réécriture.

### 6.7 Relevé mensuel d'un opérateur (Q-33, D-117)

Par opérateur, par mois calendaire de ses journées comptables (§6.5), **dans sa devise**, en unités mineures :

| Chiffre | Définition exacte |
| --- | --- |
| `ggr` | GGR du mois : somme des GGR de ses journées closes du mois (§6.2) ; peut être négatif |
| `carriedLossIn` | Perte reportée du mois précédent (≥ 0) ; 0 pour le premier mois |
| `net` | `ggr` − `carriedLossIn` |
| **Base** | max(`net`, 0) |
| `carriedLossOut` | max(−`net`, 0) : la perte reportée au mois suivant |
| **Part de la plateforme** | ⌊ base × `feeRateBps` / 10 000 ⌋, `feeRateBps` étant le pourcentage du contrat de l'opérateur (saisi et daté à deux personnes) |

Un mois négatif ne donne rien à la plateforme et augmente le report ; un mois positif absorbe d'abord le report. La V1 produit le relevé, pas la facture ; ni minimum mensuel ni taxe. Le contrat (`monthlyStatementSchema`) refuse un relevé qui ne suit pas ces égalités.

---

## 7. L'API du back-office

### 7.1 Place dans l'architecture (D-110)

```mermaid
flowchart LR
    subgraph Personnel
        BO[apps/backoffice<br/>navigateur]
    end
    subgraph Plateforme
        API[services/backoffice-api<br/>nouveau]
        B[services/bets]
        G[services/gateway]
        E[services/engine]
        W[services/wallet-connector]
    end
    P[(PostgreSQL)]
    R[(Redis)]
    OP[Serveur d'un opérateur]

    BO -->|HTTPS, cookie de session, /bo/v1| API
    API -->|lecture sous shivala_backoffice + RLS ; écriture des demandes, blocages, suspensions, audit| P
    API -->|HTTP interne signé D-093 : /ops/v1/*| B
    API -->|lecture : état public, mesures| R
    B --> W
    OP -->|HTTPS signé : /operator/v1/launch| G
```

- **Service séparé**, `services/backoffice-api` : l'API du back-office ne partage **ni le port, ni le nom d'hôte, ni les secrets** de l'API joueur (passerelle). Une faille dans l'une n'ouvre pas l'autre.
- Elle **lit** la base sous le rôle `shivala_backoffice` avec la sécurité au niveau des lignes (§3.5) ; elle **n'écrit** que dans ses tables (demandes de changement, blocages, suspensions, notes, utilisateurs, sessions, audit, clôtures et exports si la clôture tourne chez elle). **Elle n'écrit jamais dans `bets`, `wallet_tx`, `rounds`.**
- Ce qui touche une règle d'argent reste au **service de mises**, appelé par ses routes d'exploitation existantes (`/ops/v1/*`, signées par une clé propre au back-office, D-093) : application d'un changement validé (insertion dans la configuration, sous le rôle `shivala_config` comme aujourd'hui), inscription d'un versement, mesures.
- La pause d'une salle passe au moteur par un **canal durable** (une commande d'exploitation dans le flux des commandes du moteur), jamais par Pub/Sub.
- Le **contrat** de l'API (routes, schémas, codes d'erreur) est écrit d'abord, par Awa, dans `packages/protocol/src/backoffice/` : il est partagé entre le service et l'application, comme le protocole du jeu l'est entre la passerelle et le client.

### 7.2 Authentification (Q-31 tranchée le 2026-12-04 : D-110, D-113)

- **Comptes propres au back-office** : identifiant (adresse électronique), mot de passe de 12 caractères au moins, haché par une fonction lente (scrypt de `node:crypto`), **second facteur obligatoire pour tous** : code à usage unique d'une application d'authentification (TOTP, RFC 6238), dix codes de secours à usage unique remis à l'enrôlement.
- **Enrôlement d'un compte créé** (D-120, contrat J6-A3) : un administrateur émet une **invitation** (`POST /bo/v1/users/{userId}/invitation`, jeton de 256 bits montré une fois, valable 24 heures, à transmettre par son propre canal sous la forme `<back-office>/enrolement#invitation=<jeton>`) ; la personne choisit son mot de passe et reçoit son secret TOTP (`POST /bo/v1/auth/enrollment/start`), puis confirme par un code (`POST /bo/v1/auth/enrollment/confirm`) et reçoit ses dix codes de secours, une fois. Aucun accès avant. Après une remise à zéro du second facteur (à deux personnes), même chemin.
- **Session** : cookie `HttpOnly`, `Secure`, `SameSite=Strict`, valeur aléatoire de 256 bits, gardée côté serveur ; expiration après 30 minutes d'inactivité et 10 heures au plus ; jeton anti-falsification (CSRF) sur toute requête qui écrit.
- **Réauthentification** (second facteur redemandé) pour toute validation à deux personnes, toute action d'administration et tout export.
- **Limitation** : 5 échecs → compte verrouillé 15 minutes, alerte au-delà ; limite de débit par adresse.
- **Liste d'adresses autorisées** facultative, par opérateur.
- **SSO** (Microsoft Entra, Google Workspace) pour le personnel de la plateforme : possible plus tard, sans changer les rôles ; hors V1 recommandé (chaque opérateur tiers aurait son propre fournisseur d'identité : trop d'intégrations pour une première version).

### 7.3 Conventions

- Préfixe `/bo/v1`. JSON, `camelCase`, montants entiers en unités mineures avec leur `currency` (D-114), instants en millisecondes UTC **et** journée comptable explicite là où elle compte.
- Requêtes **strictes** (champ inconnu refusé), réponses validées par le contrat avant envoi, comme l'API interne.
- **Toute requête qui écrit porte un `requestId`** (idempotence : la rejouer rend la même réponse, aucun second effet).
- Pagination par curseur ; aucune liste sans borne.
- Erreurs : `401` non connecté, `403` droit ou portée insuffisants (sans dire si l'objet existe ailleurs), `404` dans sa portée, `409` conflit d'état (demande déjà validée), `422` règle métier (préavis, plage, cohérence) avec un code stable.
- **Direct** : un flux `text/event-stream` (SSE) par utilisateur, filtré par sa portée, une à deux mises à jour par seconde. Le back-office ne s'abonne jamais directement à Redis.

### 7.4 Routes (première liste, à figer dans le contrat)

| Groupe | Routes |
| --- | --- |
| Session | `POST /bo/v1/auth/login`, `POST /bo/v1/auth/second-factor`, `POST /bo/v1/auth/reauth`, `POST /bo/v1/auth/logout`, `GET /bo/v1/me` |
| Direct (A) | `GET /bo/v1/live`, `GET /bo/v1/live/stream`, `GET /bo/v1/rounds/current/bets`, `GET /bo/v1/rounds`, `POST /bo/v1/rooms/{roomId}/pause`, `POST /bo/v1/rooms/{roomId}/resume`, `POST /bo/v1/operators/{operatorId}/suspend`, `POST /bo/v1/operators/{operatorId}/resume` |
| Réglages (B) | `GET /bo/v1/settings`, `GET /bo/v1/settings/history`, `POST /bo/v1/change-requests`, `GET /bo/v1/change-requests`, `POST /bo/v1/change-requests/{id}/approve`, `…/reject`, `…/withdraw` |
| Rapports (C) | `GET /bo/v1/reports/summary`, `GET /bo/v1/reports/days`, `GET /bo/v1/reports/rounds/{roundId}`, `GET /bo/v1/reports/payments`, `GET /bo/v1/reports/monthly`, `GET /bo/v1/reports/consolidated`, `POST /bo/v1/exports`, `GET /bo/v1/exports/{id}`, `GET /bo/v1/fx-rates`, `POST /bo/v1/fx-rates` (demande à deux personnes) |
| Joueurs (D) | `GET /bo/v1/players/search`, `GET /bo/v1/operators/{operatorId}/players/{playerId}`, `…/bets`, `…/balance`, `…/block`, `…/unblock`, `…/notes`, `GET /bo/v1/refused-credits`, `POST /bo/v1/refused-credits/{betId}/payouts`, `GET /bo/v1/rounds/{roundId}/verification` |
| Enrôlement (J6-A3, D-120 ; `BACKOFFICE_API_ADDITIONS`) | `POST /bo/v1/users/{userId}/invitation`, `POST /bo/v1/auth/enrollment/start`, `POST /bo/v1/auth/enrollment/confirm` |
| Administration | `GET/POST /bo/v1/operators`, `GET/PATCH /bo/v1/operators/{operatorId}` (par demande à deux personnes), `…/wallet`, `…/wallet/test`, `…/keys/rotate`, `GET/POST /bo/v1/users`, `…/roles`, `…/disable`, `…/reset-second-factor`, `GET /bo/v1/audit` |

### 7.5 L'API destinée aux opérateurs (distincte des deux autres)

Le serveur de l'opérateur appelle la plateforme pour **lancer** le jeu (§8.3) : `POST /operator/v1/launch`, signée HMAC-SHA256 avec la clé de l'opérateur (même construction que `WALLET-API.md` §7, ligne d'en-tête propre). Elle est portée par la passerelle (Yao). C'est la seule route de la plateforme qu'un opérateur appelle ; le portefeuille de l'opérateur, lui, est appelé par la plateforme (`WALLET-API.md`).

---

## 8. Embarquer un nouvel opérateur

### 8.1 Ce que l'opérateur fournit, ce que la plateforme lui remet

| L'opérateur fournit | La plateforme remet |
| --- | --- |
| Entité juridique, pays, licence, régulateur, devise, fuseau horaire | Un `operatorId` et la fiche opérateur |
| L'URL de son portefeuille (recette, puis production) qui met en œuvre `WALLET-API.md` | Une clé de signature (identifiant + secret) pour **nos appels à son portefeuille**, par environnement |
| Ses limites souhaitées (dans les plages du contrat) | Une clé de signature pour **ses appels à notre lanceur** (§8.3), par environnement |
| Les personnes à créer au back-office (administrateur au moins, et un second valideur) | Les comptes du back-office (invitations) |
| Son domaine, pour autoriser l'intégration du jeu dans sa page | L'URL du jeu et la documentation d'intégration |

### 8.2 Étapes et statuts

1. **Brouillon** (plateforme) : fiche créée, salle choisie, plages autorisées, devise et fuseau.
2. **Recette** : l'opérateur branche son portefeuille de recette sur **l'environnement de recette** de la plateforme (une installation à part, avec ses propres clés : jamais la simulation de développement, D-097) ; il passe le **kit de conformité** (§8.4) ; il intègre le lanceur dans sa page ; ses équipes jouent avec de l'argent de test.
3. **Production** (à deux personnes, plateforme) : conditions : recette du portefeuille faite et consignée dans sa fiche (à la main en V1 : le kit automatique du §8.4 est hors V1, D-116), au moins deux utilisateurs du back-office avec le second facteur enrôlé, limites validées, réponses écrites aux questions bloquantes de `WALLET-API.md` (P-3 en tête) pour **son** portefeuille, accord écrit sur le modèle commercial (Q-33).
4. **Suspendu**, **fermé** : un opérateur fermé garde ses données et ses rapports ; il ne peut plus lancer de session.

### 8.3 Le lancement du jeu chez l'opérateur (D-111)

Le jeu est affiché dans la page de l'opérateur (cadre intégré). Le jeton de session ne passe jamais dans une URL (D-096). Recommandation : **un ticket à usage unique**.

1. Le joueur, connecté sur le site de l'opérateur, ouvre le jeu.
2. Le **serveur** de l'opérateur appelle `POST /operator/v1/launch` (signé) avec : le jeton de session qu'il a émis pour ce joueur, la langue, l'URL de retour. La plateforme vérifie la signature, appelle `session/validate` **du portefeuille de cet opérateur** (joueur, devise, blocage), et répond une **URL de lancement** qui contient l'identifiant public de l'opérateur et un **ticket** opaque, à usage unique, valable 60 secondes.
3. Le navigateur charge le jeu par cette URL ; le client envoie le ticket dans le premier message (`session.open`, protocole version 8) ; la passerelle l'échange contre une session vérifiée (`operatorId`, `playerId`, pseudo, devise, session de l'opérateur). Un ticket consommé, expiré ou présenté deux fois est refusé.
4. Pour **se reconnecter** (coupure réseau), le client a besoin d'un nouveau ticket : la page de l'opérateur en redemande un par le même appel (comme le client demande aujourd'hui un jeton neuf à la plateforme simulée avant chaque connexion, D-096). La règle de D-096 « un ticket émis avant l'ouverture de la session en cours ne la remplace pas » s'applique.
   **Contrat (J6-A3, D-123)** : si la demande de lancement nomme l'origine de la page qui encadre le jeu (`embedOrigin`), l'URL de lancement la porte, et le jeu demande lui-même un ticket à cette page par message de page (`shivala.ticket_request` → `shivala.ticket`, `shivala.token` ou `shivala.ticket_unavailable` ; destination et origine vérifiées, jamais `'*'` ; 10 secondes ; dix demandes par heure). Sans `embedOrigin`, le jeu demande au joueur de le relancer depuis le site de l'opérateur. Le ticket est toujours dans le **fragment** de l'URL (`#ticket=`). Le **pseudo** du joueur est celui que donne le portefeuille de l'opérateur (`displayName` de `session/validate` 1.1, facultatif), à défaut « Joueur » (D-124).

Ce que cela apporte : la plateforme sait **quel opérateur** lance la session (sa signature), le jeton de l'opérateur ne transite pas par le navigateur au-delà de sa propre page, et un ticket volé dans un journal ne sert plus à rien. **Alternative**, si un opérateur ne peut pas appeler un serveur : le jeton remis au cadre par un message de page (`postMessage`) et présenté dans `session.open`, comme aujourd'hui. Les deux chemins aboutissent à la même session vérifiée.

**Bet360 Côte d'Ivoire** suit le même chemin que les tiers ; la plateforme simulée de développement (D-098) apprend à jouer deux opérateurs de démonstration, `demo-xof` (XOF) et `demo-eur` (EUR, avec des centimes), pour que tout se construise sans Bet360 réel.

### 8.4 Kit de conformité du portefeuille — hors V1 (D-116, Q-38)

**Retiré de la V1 le 2026-12-04** avec le réglementaire (« oublie les exigences réglementaires »). Ce kit n'était pas une exigence d'un régulateur mais un essai technique ; la question de le garder sous le nom « recette technique du portefeuille » est posée (Q-38). En attendant, la liste ci-dessous sert de fiche de recette manuelle. Texte d'origine : une suite d'essais automatiques que la plateforme exécute contre le portefeuille de **recette** d'un opérateur, et dont le rapport est rangé dans sa fiche : signature et refus des appels mal signés, rejoués ou périmés ; idempotence par `txId` des cinq appels ; débit refusé sans mouvement ; **débit reçu après son annulation refusé (P-3)** ; annulation d'un débit inconnu ; crédit toujours accepté pour une mise débitée ; champs obligatoires ; délais. Une partie existe déjà sous forme d'essais de contrat (`tests/src/contracts/wallet-contract.test.ts`) et du portefeuille simulé ; il reste à en faire un outil qui vise une URL réelle (J6-M5).

### 8.5 Évolution du contrat du portefeuille

`WALLET-API.md` devient le contrat **de tous les opérateurs**. Changements proposés pour une version `1.1.0` (Mariam, J6-M5), **additifs** :

- `currency` dans chaque requête `debit`, `credit`, `rollback` (le portefeuille refuse un mouvement dans une autre devise que le compte) : garde-fou contre une erreur de routage entre deux opérateurs ;
- `amount` en **unités mineures** de `currency` (le centime pour EUR et USD, D-114), entier ; un portefeuille qui compte autrement s'adapte chez l'opérateur ;
- l'en-tête `X-Game-Key-Id` identifie l'opérateur côté plateforme : une clé par opérateur et par environnement ;
- `session/validate` accepte la devise de l'opérateur (`XOF`, `EUR` ou `USD` en V1), plus seulement `XOF` ;
- toutes les questions P-1 à P-14 se posent **à chaque opérateur** ; ses réponses sont rangées dans sa fiche.

---

## 9. Sécurité

| Sujet | Règle |
| --- | --- |
| Séparation | Le back-office a son nom d'hôte, son service, ses secrets ; il n'est pas joignable par la passerelle des joueurs ; de préférence derrière une liste d'adresses ou un réseau privé pour la plateforme |
| Authentification | Second facteur obligatoire ; réauthentification pour les actions sensibles ; verrouillage après échecs ; sessions courtes (§7.2) |
| Droits | Vérifiés côté serveur à chaque requête, par rôle **et** portée ; l'interface qui masque un bouton n'est pas un contrôle |
| Cloisonnement | Sécurité au niveau des lignes de PostgreSQL pour tout ce que lit le back-office (§3.5) ; essais d'un utilisateur de l'opérateur A qui tente de lire B par chaque route (J6-S1) |
| Argent | Le back-office n'écrit jamais dans les tables d'argent ; il passe par le service de mises pour ce qui touche une règle d'argent ; tout est idempotent |
| Secret du jeu | Aucun rôle n'accède à la chaîne de graines ; le direct ne montre que l'état public ; le moteur ne reçoit du back-office que « pause » et « reprise » |
| Secrets | Clés de portefeuille et de lanceur dans le coffre de secrets ; jamais affichées après leur création ; jamais dans un journal ; rotation sans coupure (deux clés valides) |
| Audit | Toute action, ajout seul, chaîné (§4.4) |
| Navigateur | Politique de sécurité du contenu stricte, pas de script tiers, pas de cadre (le back-office ne s'affiche dans aucune page), cookies `SameSite=Strict`, en-têtes de sécurité HTTP |
| Exports | Générés côté serveur, empreinte au journal, lien à durée limitée, téléchargement journalisé |
| Données personnelles | Aucune donnée d'identité dans le jeu ; notes bornées ; durée de conservation : hors V1 (D-116) |
| Vérification | Revue de sécurité du back-office par Seydou (J6-S2) ; test d'intrusion par un tiers avant ouverture, comme pour le jeu (SPEC §9) |

---

## 10. Ce que l'existant permet déjà, ce qu'il faut changer

### 10.1 Déjà là (réutilisé tel quel ou presque)

| Besoin du back-office | Existant | Où |
| --- | --- | --- |
| Configuration versionnée, ajout seul, préavis de 24 h imposé par la base, verdicts enregistrés, quatre changements en attente au plus | `game_config`, `game_config_notice_verdicts`, déclencheurs, recontrôle du service de mises | Migrations `0005`, `0007`, `0010` ; `services/bets/src/config-service.ts` ; D-055, D-063, D-072, D-085 |
| Insertion contrôlée d'un réglage par un compte qui ne peut faire que cela | Rôle `shivala_config` | Migration `0010` ; `RUNBOOK.md` §3 |
| Journal d'audit en ajout seul | `audit_log` | Migration `0005` |
| Lecture seule pour les états | Rôle `shivala_readonly` | Migration `0010` |
| Mesures du direct | `GET /ops/v1/measures` : exposition de la manche, RTP glissant, crédits en attente, manches invalidées, débits à surveiller, gains à verser, délai des appels au portefeuille, alertes | `services/bets/src/metrics.ts`, `http.ts` |
| Gains à verser et inscription d'un versement | `GET /ops/v1/refused-credits`, `POST /ops/v1/refused-credits/payouts` | D-066, J3-M1 |
| Accès d'exploitation authentifié et cantonné à ses routes | Clés `BETS_OPS_AUTH_KEYS`, signature HMAC interne | D-093 ; `services/bets/src/process-config.ts` |
| Historique des manches, manches invalidées, calendrier des paramètres | `recentRounds`, `voidedRounds`, `drawParameterSchedule` | API interne des mises |
| Vérification d'une manche | `verifyRound`, verdict à trois valeurs, outil en ligne de commande | `@shivala/fairness`, D-052 |
| Exposition par manche imposée par la base | `round_exposure`, contrainte `round_exposure_within_cap` | Migration `0002`, D-061 |
| Historique de chaque changement d'état d'une mise et d'un mouvement | `bet_status_history`, `wallet_tx_history` | Migrations `0003`, `0004` |
| Vingt codes d'alerte | `OPERATIONAL_ALERTS` | `packages/protocol/src/shared/alerts.ts` |
| Signalement des encaissements suspects | Prévu (D-028), J3-M3 | Pas encore livré |

### 10.2 Base de données (Mariam ; migrations nouvelles, aucune ancienne n'est modifiée)

1. **Opérateurs** : table `operators` (identifiant, nom, entité, pays, devise, fuseau, régulateur, salle, statut, plages autorisées) ; table des portefeuilles d'opérateurs (URL par environnement, identifiants de clés, références au coffre ; jamais de secret).
2. **`operator_id`** obligatoire et immuable sur `bets`, `wallet_tx`, `refused_credits`, `refused_credit_payouts` ; unicité des emplacements par (`round_id`, `operator_id`, `player_id`, `slot`). Les lignes existantes (développement seulement) reçoivent l'opérateur de démonstration.
3. **Exposition par (manche, opérateur)** : `round_exposure` devient une ligne par couple, créée à la première mise de l'opérateur dans la manche avec le `maxRoundExposure` de l'opérateur **en vigueur à l'ouverture de la manche** ; même contrainte, même arbitre (D-061).
4. **Configuration par portée** : `game_config` reçoit une portée (salle ou opérateur) et l'identifiant de cette portée ; le déclencheur du préavis et le plafond des changements en attente s'appliquent par (portée, clé). Les seize clés se répartissent comme au §5.2.
5. **Salle** : `rounds.room_id` (une valeur en V1) ; l'unicité de l'indice de chaîne devient (`room_id`, `chain_index`).
6. **Joueurs** (premier et dernier passage, dernier pseudo), **blocages au jeu** (ajout seul), **suspensions** et pauses (ajout seul, état courant dérivé), **notes de dossier**.
7. **Demandes de changement** (à deux personnes) et leurs étapes.
8. **Utilisateurs du back-office**, rôles avec portée, sessions (ou Redis), secrets du second facteur **chiffrés**, codes de secours hachés.
9. **`audit_log`** enrichi : `operator_id`, utilisateur, adresse, requête, empreinte chaînée.
10. **Taux de consolidation**, **clôtures journalières** (ajout seul, empreintes), **exports** (métadonnées, empreinte).
11. **Rôle `shivala_backoffice`** et **politiques de sécurité au niveau des lignes** sur toutes les tables propres à un opérateur.

### 10.3 Service de mises (Mariam)

Configuration résolue **par opérateur** (et par salle) avec le préavis ; validation d'une mise contre les limites **de son opérateur** ; exposition par opérateur ; refus `GAME_SUSPENDED` et `PLAYER_EXCLUDED` ; routage de chaque mouvement vers le portefeuille de l'opérateur ; `operatorId` dans l'API interne et ses réponses ; fil public avec devise ; mesures par opérateur ; application d'un changement validé (insertion contrôlée) ; rapprochement par opérateur (J3-M2 d'abord) ; clôtures journalières et exports si on les lui confie (recommandé : oui, ce sont des calculs d'argent).

### 10.4 Connecteur portefeuille (Mariam)

Un client de portefeuille **par opérateur** (URL, clé, délais, mesures), choisi par `operatorId` ; aucun appel sans opérateur ; refus de démarrer hors développement si un opérateur en production n'a pas sa clé. Plateforme simulée : deux opérateurs de démonstration (`demo-xof`, `demo-eur`) et leurs comptes ; montants en unités mineures. Kit de conformité (§8.4) : hors V1 (D-116).

### 10.5 Moteur (Koffi)

Peu de chose, parce que le moteur ignore les joueurs et les devises : (1) **ne reçoit plus que la configuration de salle** (les limites d'opérateur ne lui servent pas ; il reçoit déjà le seuil d'encaissement d'office de chaque mise) ; (2) **pause et reprise** par une commande durable, avec l'arrêt en fin de manche (Q-27) ; (3) **`roomId`** dans ses événements, ses clés Redis et ses mesures ; (4) `publicConfig` de `round.betting` réduite aux valeurs de salle. Faire tourner plusieurs salles à la fois : une instance du moteur par salle (tâche conditionnelle).

### 10.6 Passerelle, protocole, client (Yao, Inès)

- **Protocole version 8** (Yao, avec Awa) : `session.open` porte le ticket de lancement (ou le jeton) ; la réponse d'ouverture et `state.sync` portent la configuration **de l'opérateur du joueur** (devise et son exposant, `minBet`, `maxBet`, `maxPayoutPerBet` en unités mineures), séparée de la configuration de salle ; `feed.bet` et `feed.cashout` portent la devise ; messages d'état du jeu (pause de la salle, suspension de l'opérateur, blocage du joueur) ; codes `GAME_SUSPENDED`, `PLAYER_EXCLUDED` ; `drawParameterSchedule` par salle et par opérateur.
- **Passerelle** : lanceur `POST /operator/v1/launch` ; tickets à usage unique ; vérification auprès du portefeuille de l'opérateur ; clé de session (opérateur, joueur) ; diffusion du fil commun ; envoi à chaque joueur de la configuration et de l'état de son opérateur ; connexions comptées par opérateur.
- **Client de jeu** : afficher la devise et les limites reçues (aucune n'est codée en dur aujourd'hui, D-046 : le changement est petit) ; afficher la pause et la suspension ; libellé et décimales de la devise (« F CFA » sans décimales, « € » et « $ » avec deux) ; saisie en unités principales convertie en unités mineures, une saisie XOF avec des centimes refusée.

### 10.7 Contrats partagés (Awa) — écrits en J6-A1 (D-118)

Racine de `@shivala/protocol`, ajouts seulement : `operatorIdSchema`, `roomIdSchema`, `playerRefSchema` ; `CURRENCIES` (XOF, EUR, USD), `CURRENCY_EXPONENTS`, montants en unités mineures (`moneySchema`, `parseDecimalAmount`) ; répartition des seize clés par portée, configurations de salle et d'opérateur, plages autorisées ; codes d'erreur et alertes réservés. Entrée `@shivala/protocol/multi-operator` : contrats internes avec `operatorId` (mêmes noms que leurs équivalents mono-opérateurs), routes internes `v2`, noms Redis par salle, pause et reprise de la salle, lanceur. Entrée `@shivala/protocol/backoffice` : rôles, actions et droits, routes `/bo/v1` et leurs schémas, codes d'erreur. Les contrats mono-opérateurs restent jusqu'à la clôture de J6.

**Complété en J6-A3 (2026-12-05, D-119 à D-129)** : codes `GAME_SUSPENDED`, `PLAYER_EXCLUDED` dans `ERROR_CODES` ; `playerState` v2 et `drawParameterSchedule` v2 ; messages du moteur d'une salle et publication de `game.state` ; noms Redis de la plateforme ; règles de l'URL de lancement et messages de la page de l'opérateur ; trois routes d'exploitation des mises pour le back-office ; enrôlement d'un compte créé ; types des réponses du back-office (`BACKOFFICE_API_TYPED`) ; constantes de la portée d'une transaction. Aucun secret de portefeuille ne passe par le back-office (D-127).

---

## 11. Ce qui n'est PAS dans la première version

- **Bonus, freebets, promotions, tournois, « pluie » de gains** : non gérés par le jeu (P-2, D-098) ; décision produit et nouvelle version du contrat portefeuille d'abord.
- **Plusieurs salles en même temps** : la conception les permet ; hors V1 (une seule salle partagée, D-113).
- **Toute conversion d'argent**, et toute devise autre que XOF, EUR et USD (une ligne au contrat et une décision suffiront, D-114).
- **Toute fonctionnalité réglementaire** (D-116) : export LONACI ou d'un autre régulateur, accès d'un régulateur, prélèvements, durée de conservation par pays, salle ou installation imposée par un régulateur ; et le kit de conformité du portefeuille (§8.4, Q-38).
- **Calcul des taxes et redevances** et **facturation automatique** des opérateurs : la V1 fournit le GGR et les relevés ; la part de la plateforme figure au relevé (§6.7) ; la facture et les taxes se font hors du jeu (D-116, D-117).
- **SSO** (connexion par le compte de l'entreprise) : plus tard (D-110).
- **Habillage du jeu par opérateur** (logo, couleurs, nom du jeu différent) : un seul habillage Bet360 en V1 ; seuls la devise et les limites changent.
- **Arrêt immédiat de la salle depuis le back-office** (invalidation volontaire) : procédure d'exploitation, pas un bouton.
- **Action automatique contre un joueur** (blocage sur détection) : signalement seul (D-028).
- **Données d'identité, KYC, jeu responsable** (limites de dépense, auto-exclusion) : chez l'opérateur, transmises au jeu par ses refus de débit (P-1, P-10).
- **Entrepôt de données, tableaux d'analyse libres** : exports seulement.
- **Application mobile du back-office** : navigateur sur ordinateur ; l'écran du direct reste lisible sur tablette.
- **Langues** : français en V1 ; l'anglais pour des opérateurs tiers anglophones viendra avec le premier qui le demande.
- **Certification du générateur et du jeu par un laboratoire indépendant** : hors du périmètre de l'équipe.

---

## 12. Questions au propriétaire du produit

**Réponses du 2026-12-04 (D-113 à D-117).** Dossier validé, construction lancée. Q-30 : « pour les devises : XOF, euro, dollars » (D-114, D-115). Q-32 : « oublie les exigences réglementaires » (retirée, D-116). Toutes les autres : recommandation de l'équipe validée en bloc (D-117). Question nouvelle : **Q-38** (le kit de conformité technique du portefeuille est-il retiré lui aussi ?). Le tableau ci-dessous est gardé tel qu'il a été soumis.

Chacune est formulée simplement, avec la recommandation de l'équipe et ce qu'elle change. Elles sont aussi dans `DECISIONS.md` (décisions D-102 à D-112, « Proposée ») et dans l'index de `JOURNAL.md`.

| N° | Question | Recommandation | Ce que la réponse change |
| --- | --- | --- | --- |
| **Q-28** | Les joueurs de tous les opérateurs doivent-ils voir **la même course** (manches partagées) ou chaque opérateur sa propre course (manches séparées) ? | **Partagées**, dans une salle commune ; une salle séparée seulement si un régulateur ou un contrat l'exige | Partagées : une seule marge pour tous les opérateurs de la salle, un seul moteur. Séparées : trois tâches de plus dès la V1, une marge par opérateur, un moteur et une chaîne par opérateur |
| **Q-29** | Une **plateforme centrale** exploitée par Bet360 pour tous les opérateurs, ou une **installation chez chaque opérateur** ? | Centrale ; installation nationale séparée seulement sur exigence légale | Qui exploite, qui est responsable de la disponibilité ; coût ; possibilité de manches partagées |
| **Q-30** | **Devises** : un opérateur = une devise ? XOF et XAF dans la V1 ? Consolider les chiffres en XOF ? | Oui, oui, oui (XAF = XOF à la parité fixe) ; aucune conversion d'argent | Les limites et les rapports par devise ; une devise à centimes ajouterait un travail et des règles d'arrondi |
| **Q-31** | **Connexion au back-office** : comptes propres avec code à usage unique obligatoire, ou connexion par le compte de l'entreprise (SSO) ? | Comptes propres + application d'authentification pour tous en V1 ; SSO plus tard pour l'équipe Bet360 | Le travail de la tâche d'authentification ; la gestion des départs (désactiver un compte) |
| **Q-32** | **Régulateurs, pays par pays** : que demande chacun (Côte d'Ivoire d'abord, puis Burkina Faso, Cameroun, Togo, Bénin, Tchad, Mali) — manches propres au pays ? serveur dans le pays ? format et fréquence des rapports ? accès du régulateur au back-office ? durée de conservation des données ? certification du jeu ? | Commencer par la LONACI : obtenir **le format exact** de son rapport ; pour chaque autre pays, que la conformité réunisse ces réponses **avant** d'embarquer l'opérateur du pays | Le format des exports réglementaires (V1 : format générique en attendant) ; une salle ou une installation séparée pour un pays ; un compte « lecture seule » pour un régulateur |
| **Q-33** | **Modèle commercial avec les tiers** : qui paie quoi ? (part du GGR versée à la plateforme ? report des mois négatifs ? minimum mensuel ? qui paie les taxes ? devise de facturation ?) | Chaque opérateur paie ses gagnants et ses taxes ; la plateforme facture un pourcentage du GGR mensuel positif, avec report des mois négatifs ; la V1 produit le relevé mensuel, pas la facture | Le contenu du relevé mensuel ; un plafond d'exposition global si la plateforme partage les pertes |
| **Q-34** | Faut-il **séparer Bet360 « plateforme »** (qui exploite le jeu pour tous) de **Bet360 « opérateur »** (le site ivoirien, au même rang que les tiers) ? Qui sont les super-administrateurs ? | Oui : le personnel de Bet360 Côte d'Ivoire est un opérateur comme les autres et ne voit pas les tiers ; deux ou trois super-administrateurs nommés, jamais un seul | La confiance des tiers ; la double validation suppose au moins deux super-administrateurs |
| **Q-35** | Avant de changer la **marge** ou le **multiplicateur maximal** d'une salle partagée, quel **préavis donner aux opérateurs** (en plus des 24 heures dues aux joueurs) ? | Un préavis contractuel de 30 jours aux opérateurs ; les 24 heures restent le minimum imposé par la machine | Le contrat avec les tiers ; un message d'annonce aux opérateurs dans le back-office |
| **Q-36** | Dans une salle partagée, le **fil public des mises** montre-t-il les joueurs des autres opérateurs ? | Oui, pseudos masqués, sans nom d'opérateur, avec la devise de chaque montant | L'animation du jeu ; R-8 (format du pseudo masqué) s'applique à tous |
| **Q-37** | **Qui construit** : l'interface du back-office (`apps/backoffice`) par Inès, son API (`services/backoffice-api`) et le lanceur par Yao ? `TEAM.md`, que seul le propriétaire modifie, est à compléter en conséquence | Oui | Le plan de construction (`PLAN.md` J6) ; tant que `TEAM.md` n'est pas complété, les deux nouveaux dossiers n'ont pas de propriétaire écrit |

Questions déjà ouvertes que le back-office rend plus pressantes : **Q-27** (arrêt volontaire du moteur : la pause du §5.1 en dépend), **D-038** (limites du jeu : elles deviennent les limites de Bet360 Côte d'Ivoire, et chaque opérateur aura les siennes), **R-8** (pseudo masqué : sa source devient l'opérateur), **Q-23** (canal du service client pour les gains à verser : le back-office y répond en partie), **Q-19** et **Q-22** (préavis).
