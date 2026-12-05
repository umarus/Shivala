# Démonstration complète : le jeu et le back-office ensemble

Ce guide sert à essayer, sur votre Mac, **le jeu et le back-office en même temps**, comme ils fonctionneront avec plusieurs opérateurs : une seule salle de jeu partagée, deux opérateurs de démonstration, et le back-office où l'on suit le jeu en direct.

**Tout est fictif** : argent de démonstration, joueurs de démonstration, rien n'est relié à Bet360 ni à un vrai portefeuille. Les données sont à part de celles de `npm run play`, qui reste inchangé.

## 1. Ce qu'il faut sur le Mac (une seule fois)

- **Node.js** récent (22 ou plus) ;
- **PostgreSQL 16** et **Redis**, installés par Homebrew : `brew install postgresql@16 redis` (inutile de les démarrer : la démonstration démarre les siens) ;
- le dossier du projet, avec ses dépendances installées : `npm ci` dans le dossier.

## 2. Lancer

Dans un terminal, dans le dossier du projet :

```sh
npm run play:full
```

La démonstration se prépare (environ **1 min 20 s** la première fois, **1 min** ensuite), puis affiche :

```
  Démonstration prête en 79 s (argent fictif, développement seulement).

  Commencer ici :     http://127.0.0.1:7070/
  Jeu de Jon Do :     http://127.0.0.1:7273/?operator=demo-xof
  Jeu de Jane Doe :   http://127.0.0.1:7070/jouer/jane-doe
  Back-office :       http://127.0.0.1:7473/

  Comptes du back-office (mot de passe de tous : demo-backoffice-2026) : …
  Code à usage unique : 123456 maintenant ; ensuite, dans un autre terminal :  npm run play:full:code
```

Laissez ce terminal ouvert tant que vous jouez.

## 3. Ce qu'on voit

- **http://127.0.0.1:7070/** : une page d'accueil qui joue le rôle du site des opérateurs, avec trois boutons : jouer en tant que Jon Do, jouer en tant que Jane Doe, ouvrir le back-office (`docs/demo/accueil.png`).
- **Le jeu de Jon Do** : opérateur `demo-xof`, en **francs CFA**, 5 000 000 F au départ (`docs/demo/jeu-jon-do-encaisse.png`).
- **Le jeu de Jane Doe** : opérateur `demo-eur`, en **euros**, 5 000,00 € au départ. Elle entre « comme chez un vrai opérateur » : le site de son opérateur demande un ticket d'entrée, valable 60 secondes et une seule fois ; chaque clic sur son bouton en demande un nouveau. **Voir la section 8 : ce lancement est refusé pour l'instant.**
- **Le back-office** : suivi en direct, pause et reprise du jeu, réglages validés à deux personnes, rapports.

Jon Do et Jane Doe jouent **dans la même salle** : les mêmes manches, au même moment, chacun dans sa devise.

## 4. Les comptes du back-office

Mot de passe de tous les comptes : **`demo-backoffice-2026`**.

| Adresse | Rôle |
| --- | --- |
| `superadmin@demo.shivala.invalid` | Super-administrateur de la plateforme (voit tout) |
| `superadmin2@demo.shivala.invalid` | Second super-administrateur : c'est lui qui **valide** les demandes du premier |
| `admin.xof@demo.shivala.invalid` | Administrateur de l'opérateur `demo-xof` (ne voit que lui) |
| `risque.xof@demo.shivala.invalid` | Responsable des risques de `demo-xof` |
| `admin.eur@demo.shivala.invalid` | Administrateur de l'opérateur `demo-eur` |

**Le code à usage unique** (second facteur) : dans un **autre** terminal, dans le dossier du projet :

```sh
npm run play:full:code
```

Il affiche un code de 6 chiffres. Un nouveau code arrive toutes les 30 secondes, et un code ne sert qu'**une fois par compte** : pour vous reconnecter avec le même compte dans la même demi-minute, attendez le code suivant. (Si vous préférez une application d'authentification sur votre téléphone, la clé des comptes de démonstration est `SHIVALADEMOBACKOFFICEDEVONLY2345`.)

## 5. Petit parcours de test, pas à pas

### a. Le jeu de Jon Do (francs CFA)

1. Ouvrez http://127.0.0.1:7070/ et cliquez sur **« Jouer en tant que Jon Do »**.
2. En haut à droite : **5 000 000 F CFA**.
3. Pendant « Placez vos mises », tapez **1000** dans « Mise 1 », cliquez sur **« Miser »**.
4. Quand la course part, cliquez sur le bouton orange **« Encaisser »** avant que le bison ne rattrape le coureur. Le gain s'affiche (« Encaissé à 1,01x : 1 010 F ») et le solde monte.

### b. Le jeu de Jane Doe (euros)

1. Sur la page d'accueil, cliquez sur **« Jouer en tant que Jane Doe »**.
2. Attendu : son solde en euros (**5 000,00 €**), une mise de **12,34** (avec la virgule), puis « Encaisser », gain en euros.
3. **Aujourd'hui** : une page « Lancement impossible » s'affiche (section 8).

### c. Le back-office : le direct

1. Ouvrez http://127.0.0.1:7473/, connectez-vous avec `superadmin@demo.shivala.invalid`, le mot de passe, puis le code (`npm run play:full:code`).
2. **A1 Tableau de bord** : une carte par opérateur, chacune dans sa devise ; misez avec Jon Do dans l'autre fenêtre : « Mises de la manche », « Exposition » et « Pire cas » bougent en direct (`docs/demo/back-office-direct.png`).
3. **A2 Manche en cours** : la liste des mises de la manche, joueur, opérateur, montant.

### d. Le back-office : pause et reprise

1. **A4 Pause et suspension** → **« Mettre la salle en pause »**, écrivez un motif, confirmez.
2. La salle passe à « Pause demandée » : la manche en cours va à son terme. Dans le jeu, un bandeau dit « Le jeu se met en pause à la fin de cette manche ».
3. Quelques secondes après : **« Salle en pause »** dans le back-office (`docs/demo/back-office-salle-en-pause.png`), et dans le jeu **« Le jeu est en pause. Il reprendra dans un moment. »**, boutons « Jeu en pause » (`docs/demo/jeu-en-pause.png`). Aucune manche ne démarre.
4. **« Reprendre le jeu »**, un motif, confirmez : « Salle ouverte », et une nouvelle manche s'ouvre aussitôt dans le jeu.

### e. Le back-office : un réglage validé par une seconde personne

1. Avec `superadmin` : **B1 Réglages en vigueur**, portée **Démonstration XOF** → **« Proposer un changement »** : réglage « Mise maximale », valeur **150000**, et **remplissez « Entrée en vigueur demandée »** avec une date **au moins deux jours plus tard** (section 8 : laissé vide, la validation est encore refusée tant que la correction D-130 n'est pas vérifiée sur la pile). Écrivez un motif, envoyez.
2. Ouvrez une **fenêtre de navigation privée** (pour avoir une seconde session), connectez-vous avec `superadmin2@demo.shivala.invalid`.
3. **B3 Changements à valider** → **« Valider »** sur la demande, puis le code (`npm run play:full:code`).
4. **B4 Historique des réglages** : la demande est « Validée », avec la date d'annonce et d'entrée en vigueur (`docs/demo/back-office-validation-a-deux.png`). L'auteur, lui, n'a jamais de bouton « Valider » sur sa propre demande.

### f. Le back-office : les rapports

**C1 Synthèse** (un bloc par devise, jamais de total entre F CFA et euros, `docs/demo/back-office-rapport-synthese.png`), **C2 Journées**, **Consolidé (indicatif)**, **C5 Exports**.

## 6. Arrêter, puis tout effacer

- **Arrêter** : **Ctrl+C** dans le terminal de `npm run play:full`. Il répond « Tout est arrêté. ». La base et Redis de la démonstration restent allumés, avec leurs données : au prochain `npm run play:full`, on retrouve les mises, les rapports et les réglages. Les soldes de Jon Do et de Jane Doe, eux, repartent à 5 000 000 F et 5 000,00 €.
- **Tout effacer** (après l'arrêt) :

  ```sh
  npm run play:full:effacer
  ```

  Il arrête la base et Redis de la démonstration et efface leurs données. Celles de `npm run play` ne sont pas touchées.

## 7. Si un port est pris

Le message dit lequel, par exemple « le port 7473 est déjà pris ». Soit la démonstration tourne déjà dans un autre terminal (fermez-la avec Ctrl+C), soit un autre programme l'utilise : choisissez un autre port en le mettant devant la commande, par exemple :

```sh
PLAY_FULL_BO_PORT=7474 npm run play:full
```

| Variable | Défaut | Pour |
| --- | --- | --- |
| `PLAY_FULL_LOBBY_PORT` | 7070 | page d'accueil (site des opérateurs) |
| `PLAY_FULL_GAME_PORT` | 7273 | écran de jeu |
| `PLAY_FULL_BO_PORT` | 7473 | page du back-office |
| `PLAY_FULL_GATEWAY_PORT` | 7080 | passerelle du jeu |
| `PLAY_FULL_BETS_PORT` | 7081 | service de mises |
| `PLAY_FULL_SIMULATOR_PORT` | 7082 | Bet360 simulé (Jon Do) |
| `PLAY_FULL_EUR_PORT` | 7084 | opérateur simulé `demo-eur` (Jane Doe) |
| `PLAY_FULL_BO_API_PORT` | 7090 | API du back-office |
| `PLAY_FULL_POSTGRES_PORT` | 5433 | base de la démonstration |
| `PLAY_FULL_REDIS_PORT` | 6380 | Redis de la démonstration |

Si vous changez `PLAY_FULL_POSTGRES_PORT` ou `PLAY_FULL_REDIS_PORT`, mettez les mêmes valeurs devant `npm run play:full:effacer`. Les journaux de chaque service sont dans `.play-full/logs/`.

## 8. Ce qui ne marche pas encore (5 décembre 2026)

- **Jane Doe ne peut pas encore jouer.** Son lancement répond « Lancement impossible (TOKEN_REFUSED) » (`docs/demo/jane-doe-lancement-refuse.png`) : la passerelle du jeu ne sait pas encore lire le jeton que remet le site de l'opérateur simulé `demo-eur`. C'est à corriger dans la passerelle ; dès que ce sera fait, le même bouton marchera, sans rien changer à la démonstration. En attendant, le back-office montre la carte « Démonstration EUR » sans mise.
- **Réglage « au plus tôt »** : une demande de réglage dont l'« Entrée en vigueur demandée » est laissée vide est refusée à la validation (« Entrée en vigueur trop proche : 24 heures de préavis… ») : l'heure d'effet était calculée à la seconde près, et la base, qui recompte le préavis un instant plus tard, la trouvait trop proche. La règle commune est corrigée (décision D-130 : 24 heures **et une minute** après la validation ; les joueurs ont toujours au moins 24 heures). **Cela restera nécessaire jusqu'à l'adaptation de l'API du back-office (Yao) et sa vérification sur la vraie base (Yao, Mariam), puis un nouveau passage de `npm run play:full` : d'ici là, indiquez une date au moins deux jours plus tard.**
