# Back-office (`@shivala/backoffice`)

Console web du personnel de la plateforme et des opérateurs (D-110, `docs/BACKOFFICE.md`). Propriétaire : Inès. **J6-I1** : le socle ; **J6-I2 à J6-I6** : les écrans des quatre modules et de l’administration, branchés sur la **vraie API** (`services/backoffice-api`, J6-Y2).

## Lancer en local, contre la vraie API

```sh
npm run dev:full -w @shivala/backoffice
```

Le script (`scripts/dev-full.sh`) démarre, dans l’ordre : PostgreSQL et Redis jetables (`scripts/dev-infra-local.sh`, sauf si `DATABASE_URL` est donné), les migrations et les données de démonstration (réglages, opérateurs `demo-xof` et `demo-eur`, comptes du back-office), l’API du back-office sur `127.0.0.1:8090`, puis la page sur **http://127.0.0.1:5473/** (Vite, `/bo/v1` relayé vers l’API : même origine). Ctrl+C arrête ce qu’il a lancé. Ports : `BO_API_PORT`, `BO_PAGE_PORT`.

Ordre à la main, si on préfère :

```sh
export NODE_ENV=development BET360_INTEGRATION_MODE=simulated   # + DATABASE_URL, REDIS_URL
npm run migrate -w @shivala/db && npm run seed:demo -w @shivala/db && npm run seed:demo-operators -w @shivala/db
npm run demo -w @shivala/backoffice-api          # comptes de démonstration (une fois)
npm run start -w @shivala/backoffice-api         # API sur 127.0.0.1:8090
npm run dev -w @shivala/backoffice               # page sur 127.0.0.1:5473, /bo/v1 -> 127.0.0.1:8090
```

**Comptes** (développement seulement, `services/backoffice-api/README.md`) : `superadmin@demo.shivala.invalid` et `superadmin2@demo.shivala.invalid` (plateforme), `admin.xof@…` et `risque.xof@…` (`demo-xof`), `admin.eur@…` (`demo-eur`). Mot de passe **`demo-backoffice-2026`**. Code : `NODE_ENV=development npm run totp -w @shivala/backoffice-api` (un code sert une fois par compte et par demi-minute).

Pour un direct **avec des mises** : `npm run play` dans un autre terminal, avec les mêmes `DATABASE_URL` et `REDIS_URL`.

## La doublure de l’API : un mode de développement explicite

La page parle à la vraie API par défaut. La **doublure** (exemples du contrat, aucun appel réseau, `src/api/double.ts`) ne sert que si on la demande — `?doublure`, `?doublure=vide`, `?doublure=panne`, ou `VITE_BO_API=double` — ou si, en développement, aucune API ne répond (un bandeau le dit). Une construction de production parle toujours à l’API (`src/api/mode.ts`).

## Écrans

| Module | Écrans | État |
| --- | --- | --- |
| A. Suivi en direct (J6-I2) | A1 tableau de bord **en direct** (flux SSE, une mise à jour par seconde), A2 mises de la manche, A3 historique des manches, A4 pause de la salle (`OPEN` → `PAUSE_REQUESTED` → `PAUSED`, reprise) et suspension d’un opérateur | Branchés |
| B. Réglages (J6-I3) | B1 réglages en vigueur, annonces, plages ; B2 proposer un changement ou des plages (contrôles avant envoi, préavis dit) ; B3 changements à valider (jamais « valider » sur sa propre demande ; code redemandé) ; B4 historique | Branchés ; la validation d’un **réglage** répond « bientôt disponible » (service de mises, J6-M3) ; les plages, taux, parts, statuts sont appliqués |
| D. Joueurs (J6-I5) | D1 recherche, D2 fiche (blocage, déblocage à deux, mises et mouvements, notes), D4 gains à verser, D5 vérification d’une manche | Branchés ; solde au portefeuille et inscription d’un versement : « bientôt disponible » |
| C. Rapports (J6-I4) | C1 synthèse et relevé mensuel, C2 journées, C3 par manche, C4 paiements, C5 exports, consolidé (indicatif), C6 taux | C3 et C6 branchés ; les autres disent « bientôt disponible » tant que l’API répond `503` (J6-M4) |
| E. Administration (J6-I6) | E1 opérateurs (proposer une création, devise figée), E2 fiche et portefeuille (jamais de secret), E3 utilisateurs et rôles, E4 journal d’audit et vérification de la chaîne | Branchés ; essai du portefeuille : « bientôt disponible » |

### Enrôlement d’un utilisateur créé (D-120)

- **Administration (E3)** : « Inviter » sur la ligne d’un compte actif non enrôlé, et aussitôt après une création (« Émettre l’invitation ») ; le code est redemandé. Le lien `<back-office>/enrolement#invitation=<jeton>` est **affiché une seule fois** avec « Copier le lien » (rien n’est gardé : quitter l’écran l’efface ; aucun courriel n’est envoyé). Réponse rejouée (même `requestId`, jeton `null`) : « Lien déjà remis », avec « Émettre une nouvelle invitation ». Compte désactivé ou déjà enrôlé : refus expliqué (réinitialiser d’abord le second facteur, à deux personnes).
- **Page publique `/enrolement`** (sans session ni `X-CSRF-Token`) : le jeton est lu dans le fragment et **effacé de la barre d’adresse** avant tout appel ; puis (1) mot de passe, saisi deux fois (12 caractères au moins) ; (2) **QR code dessiné dans la page** à partir d’`otpauthUri` (encodeur maison `src/enrol/qr.ts`, niveau M, versions 1 à 40, aucun service extérieur), la clé à la main, le code de l’application ; (3) les **dix codes de secours**, affichés une fois, « Copier » et « Télécharger (texte) », case « J’ai mis ces codes en lieu sûr » avant d’aller à la connexion. Refus dits clairement : lien plus valable (expiré, déjà utilisé, remplacé, compte désactivé : l’API ne dit pas lequel), code refusé, secret expiré (15 min : retour au mot de passe), compte verrouillé (5 codes faux), trop de tentatives.
- **Déploiement** : le serveur qui sert la page doit rendre `index.html` pour `/enrolement` (Vite le fait en développement et en `preview`).

Chaque action ouvre une fenêtre de confirmation qui dit son effet ; le code à usage unique est redemandé quand l’API l’exige (validation, gestion des utilisateurs, export) ; un même contenu renvoyé garde son `requestId` (idempotence), un contenu changé en prend un neuf.

## Vérifier

```sh
npm run build -w @shivala/backoffice       # construit, puis vérifie le budget de taille
npm run screenshots -w @shivala/backoffice # contre la doublure (page lancée en mode doublure)
BO_URL=http://127.0.0.1:5473/ npm run check:api -w @shivala/backoffice   # contre la VRAIE API
BO_URL=http://127.0.0.1:5473/ npm run check:enrolment -w @shivala/backoffice   # enrôlement, contre la VRAIE API
```

`check:enrolment` (`scripts/enrolment-check.ts`) : un super-administrateur crée un utilisateur et l’invite ; dans un autre navigateur (390×844), la personne ouvre le lien, choisit son mot de passe, lit le secret affiché, saisit un code faux puis le bon (calculé par le script à partir de ce secret, RFC 6238), télécharge ses codes de secours (fichier relu) et se connecte ; puis le même lien est refusé, et une seconde invitation finit verrouillée après cinq codes faux. Captures `docs/enrolement-*.png`. Avec `ENROLMENT_QR_OUT=<fichier.png>`, l’image du QR code est écrite à part pour être lue par un autre lecteur (fait le 2026-12-05 avec le lecteur QR d’OpenCV : il rend l’URI `otpauth://` et le secret affiché).

`check:api` (`scripts/real-api-check.ts`) se connecte avec les comptes de démonstration, ouvre chaque écran, met la salle en pause puis la reprend, fait proposer une demande par un super-administrateur et valider par le second, en 1440×900 et 390×844 ; captures `docs/api-*.png`.

## Règles tenues par des essais

- Toute entrée est contrôlée par les schémas stricts du contrat avant envoi ; toute réponse, et chaque événement du direct, avant affichage (`src/api/client.ts`).
- Aucun secret dans le navigateur hors du cookie de session ; pas de `innerHTML` ; réseau seulement par le transport HTTP ; rien d’une autre origine (`src/ui/hygiene.test.ts`).
- Contrastes ≥ 4,5:1 (`src/ui/contrast.test.ts`) ; clavier : lien d’évitement, focus sur le titre, menu et fenêtres de confirmation au clavier (Échap ferme).
- Budget : premier chargement ≤ 200 kB, construction entière ≤ 300 kB (`scripts/size.mjs`).

Captures : `docs/` (1440×900 « bureau », 390×844 « téléphone ») ; `docs/api-*.png` : contre la vraie API.
