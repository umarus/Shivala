# @shivala/game-client — client de jeu « Cavale »

**Propriétaire : Inès** · Spécification : `docs/SPEC.md` §10, §5, §9 · Protocole : `docs/PROTOCOL.md` (version 6) · Fiches : `docs/PLAN.md` J4-I1 à J4-I6.

Écran de jeu web : un coureur fuit de nuit sur une plaine, poursuivi par **un seul animal, un bison** ; le multiplicateur monte tant qu'il court. Le client **affiche ce que le serveur dit** : il ne calcule ni résultat, ni solde, ni gain confirmé.

« Cavale » est un **nom provisoire** (question produit Q-7, ouverte) : le nom affiché dans l'en-tête et le titre de l'onglet se changent **en un seul endroit, `src/brand.ts`** (`GAME_NAME`, `GAME_TAB_TITLE`) ; `vite.config.ts` les écrit dans `index.html` au service et à la construction. Les personnages et le décor sont des **images fournies par le propriétaire du produit** (vidéos et photos sur fond vert, un décor), détourées et optimisées par `scripts/art-pipeline.py` ; les effets (ombres, poussière, braises, piste lumineuse, vignettage) sont dessinés en code (Canvas 2D). Aucune police téléchargée, aucun élément repris d'un jeu existant.

## Jouer tout de suite (démonstration autonome)

Rien d'autre à lancer : ni passerelle, ni PostgreSQL, ni Redis.

```bash
npm ci
npm run demo -w @shivala/game-client
# puis ouvrir http://127.0.0.1:5273/
```

`demo` lance deux processus : le **serveur scripté** (port 5274) et le client (Vite, port 5273). On joue en tant que **Jon Do** (`sim-jon-do`, 5 000 000 F CFA fictifs). Les deux se lancent aussi séparément :

```bash
npm run dev:server -w @shivala/game-client   # serveur scripté, port 5274
npm run dev -w @shivala/game-client          # client, port 5273
```

## Brancher le client sur la vraie pile (plateforme simulée + passerelle)

Tout ce qui touche au jeton et à la connexion est dans **un seul module**, `src/net/session.ts`, réglé par des variables `VITE_…` (ligne de commande, ou fichier `apps/game-client/.env.local`).

```bash
VITE_PLATFORM_PROXY_TARGET=http://127.0.0.1:<port de la plateforme simulée> \
VITE_GATEWAY_PROXY_TARGET=ws://127.0.0.1:<port de la passerelle><chemin éventuel> \
npm run dev -w @shivala/game-client
```

Le navigateur ne parle qu'à sa propre origine : le serveur de développement (Vite) fait suivre `/sim` vers la plateforme simulée et `/ws` vers la passerelle. **Un seul port (5273) suffit donc pour jouer depuis une autre machine** ; dans ce cas ajouter `VITE_DEV_HOST=0.0.0.0` (et `VITE_DEV_ALLOWED_HOSTS=<nom d'hôte>` si la page est servie sous un nom de domaine).

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `VITE_PLATFORM_PROXY_TARGET` | Où Vite fait suivre `POST /sim/session` (la plateforme simulée n'écoute que sur 127.0.0.1 et n'envoie pas d'en-têtes CORS) | `http://127.0.0.1:5274` |
| `VITE_GATEWAY_PROXY_TARGET` | Où Vite fait suivre le WebSocket `/ws` (le préfixe `/ws` est retiré ; un chemin écrit dans la cible est conservé) | `ws://127.0.0.1:5274` |
| `VITE_PLATFORM_URL` | Adresse appelée par le navigateur pour obtenir un jeton | `/sim/session` (suivie par Vite) |
| `VITE_GATEWAY_URL` | Adresse WebSocket ouverte par le navigateur ; à donner en entier pour une connexion directe, sans passer par Vite | `ws(s)://<origine de la page>/ws` (suivie par Vite) |
| `VITE_OPERATOR_ID` | Opérateur nommé dans `session.open` quand l'URL n'en donne pas (`?operator=`) | `demo-xof` (l'opérateur de Jon Do, opérateur par défaut de la passerelle de développement) |
| `VITE_PLAYER_ID` | Compte de démonstration demandé à la plateforme | `sim-jon-do` |
| `VITE_PUBLIC_SALT` | Sel public proposé par défaut sur la page d'équité | `shivala-test-public-salt-v1` |
| `VITE_DEV_PORT`, `VITE_DEV_HOST`, `VITE_DEV_ALLOWED_HOSTS` | Port, interface et noms d'hôte acceptés par Vite | `5273`, `127.0.0.1`, aucun |

Les variables `VITE_…_PROXY_TARGET` et `VITE_DEV_…` sont lues par le serveur de développement (`npm run dev`, `npm run preview`) ; les autres sont figées dans le lot à la construction. Un lot servi sans Vite n'a pas de relais : lui donner `VITE_PLATFORM_URL` et `VITE_GATEWAY_URL` complets.

**Protocole version 8 (J6-I7, `PROTOCOL.md` §9).** Le client ne parle que la version 8 (`src/net/protocol.ts`, seule porte vers `protocolV8`). Premier message : `{ type: 'session.open', protocolVersion: 8, operatorId, credential }`, de deux façons :

- **Lancement par ticket** (site d'un opérateur, D-111) : la page est ouverte par `https://<jeu>/?operator=<id>#ticket=<ticket>`. Le client lit l'opérateur et le ticket, **efface le fragment** de la barre d'adresse, envoie `credential: { kind: 'TICKET', ticket }` **une seule fois**. Le ticket ne sert qu'une fois : si la connexion se perd, l'écran demande de relancer le jeu depuis le site de l'opérateur (le message de page par lequel l'opérateur remettrait un nouveau ticket n'est pas encore au contrat). Le pseudo n'est pas connu avec un ticket : la case du nom reste vide.
- **Jeton** (développement, `npm run play`, aucun ticket dans l'URL) : un jeton neuf est demandé à `POST /sim/session` avant chaque connexion et envoyé dans `credential: { kind: 'TOKEN', token }`, pour l'opérateur `demo-xof` par défaut. Jon Do voit exactement l'écran d'avant.

Argent : tout montant reçu ou envoyé est un entier d'**unités mineures** de la devise de la session (`state.sync.currency`, `currencyExponent`) ; `src/format/money.ts` l'écrit en unités principales (« 1 000 F », « 5 000 000 F CFA » ; « 12,34 € ») et convertit la saisie par `parseDecimalAmount` (« 12,345 » refusé en euros, aucune décimale possible en F CFA). Les bornes de saisie et le gain maximal viennent de `state.sync.operatorConfig` ; les boutons de mise rapide sont dans la devise (500, 1 000, 5 000, 10 000 F ; 1, 2, 5, 10 €). État du jeu (`state.sync.gameState`, `game.state`) : pause demandée, pause, suspension de l'opérateur, exclusion du joueur s'affichent sur la scène sans recharger ; plus aucune mise n'est proposée, les mises en jeu vont au bout (encaissement possible).

Vérifié dans un vrai navigateur (Chromium sans tête, 1440×900 et 390×844), captures `docs/v8-*.jpg` : `v8-*-1` à `-3` sur la vraie pile lancée par `scripts/play.sh` (Jon Do, `demo-xof`, jeton, sans ticket : mise, encaissement en F CFA, suspension publiée sur la diffusion de la salle puis levée, sans rechargement) ; `v8-*-4` à `-6` sur le serveur scripté `SCRIPTED_OPERATOR=demo-eur` lancé par ticket (euros et centimes, pause en fin de manche, exclusion) — la vraie pile ne sert pas encore `demo-eur` (service de mises `/internal/v2/`, J6-M3).

Téléphone (EC-67, EC-68, EC-70) : « argent fictif · 18+ » est écrit sous le nom du jeu, en haut, et dans le pied, à la fin de la page, à sa propre place ; rien n'est posé sur une commande (le pied tenu en bas de l'écran couvrait le bouton de mise du second panneau). La bande des dernières manches ne montre que les pastilles qu'elle contient entières (`src/ui/history-fit.ts`) ; toutes les manches restent accessibles par « Vérifier l'équité ». Captures `docs/ec70-mobile-*.png` (serveur scripté, 390×844 et 360×740, haut et fin de page).

Conduite à la fermeture (`PROTOCOL.md` §6.16) : **un identifiant neuf est demandé avant chaque connexion** (jeton neuf ; jamais deux fois le même ticket) ; 4001 : écran « session ouverte ailleurs », rien sans action du joueur ; 4002 : jeton neuf puis reconnexion ; 4003, 4004 et coupure réseau : reconnexion après 0,5 s, 1 s, 2 s… 8 s au plus ; 4005 : demande de rechargement.

## Le son

**Coupé par défaut.** Le bouton **« Son »** (deuxième ligne, à côté de « Vérifier l'équité » ; icône barrée ou avec ondes, état « coupé » / « activé », `aria-pressed`, au clavier comme à la souris ; sur téléphone l'icône seule) l'active. Son activé, un second bouton (icône de réglettes, « Réglages du son », `aria-expanded`) ouvre un **petit panneau** de trois réglettes : **Général**, **Musique**, **Effets** (90 %, 100 %, 100 % par défaut ; courbe au carré) ; il se ferme par Échap ou un toucher ailleurs ; chaque ligne fait 44 px. Le choix et les trois niveaux sont gardés dans le stockage local (`cavale.sound`, lu et écrit dans un `try/catch` : stockage refusé = choix gardé pour la visite seulement ; un choix plus ancien sans les deux sous-niveaux les lit à leur valeur par défaut). **Rien ne sonne avant un geste du joueur** (règle des navigateurs) : un choix gardé d'une visite précédente attend le premier toucher, clic ou touche. **Un choix par qualité** : en mode « Allégé », pas de son tant qu'il n'y a pas été activé explicitement. Page cachée : silence.

**Les fichiers** (fournis par le propriétaire le 2026-12-04) ne sont **téléchargés qu'une fois le son activé** (après le geste) **et la première image dessinée** : rien au premier chargement. 17 fichiers, **680 Kio** (budget 1,2 Mo, tenu par `npm run size`).

| Nom (table) | Quand | Fichier (`public/sounds/`) ← source (`art-source/audio/`) | Niveau | Bus |
| --- | --- | --- | --- | --- |
| `music` | toujours (boucle) ; **fondu d'entrée de 2,5 s** à l'activation ; recule de 40 % quand la tension est pleine | `musique.mp3` ← `musique-ambiance.mp3` (stéréo) | 0,7 | musique |
| `tension` | pendant la course (boucle) : **nulle à 1x, pleine à 10x**, selon le logarithme du multiplicateur (continu, sans à-coup) | `tension.mp3` ← `tension-montee.mp3` (6 à 16 s, bouclée) | 0,6 | musique |
| `night` | toujours (boucle) | `vent.mp3` ← `vent-nuit-boucle.mp3` | 0,3 | effets |
| `gallop` | pendant la course (boucle), entre quand le départ du bison s'achève (0,9 à 2 s), plus fort à chaque palier ; **vitesse = cadence du bison** (`bisonCadenceAt`) | `galop.mp3` ← `taureau-galop-boucle.mp3` (1,65 à 4 s) | 0,7 | effets |
| `steps` | pendant la course (boucle), un peu plus rapide quand le coureur accélère | `pas.mp3` ← `coureur-course-boucle.mp3` (0,55 à 4 s) | 0,3 | effets |
| `tick` | chacune des 5 dernières secondes des mises | `tic.mp3` ← `compte-a-rebours-tic.mp3` | 0,5 | effets |
| `start` + `bisonStart` | départ (le second commence bas : le bison s'élance, le galop prend la suite) | `depart.mp3` ← `depart-manche.mp3` ; `bison-depart.mp3` ← `taureau-depart.mp3` | 0,7 ; 0,6 | effets |
| `tier` puis `breath` (+0,35 s) | passage de 2x, 10x, 100x | `palier.mp3` ← `palier-multiplicateur.mp3` ; souffle **synthétisé** (pas de fichier) | 0,7 ; 0,7 | effets |
| `cashout` / `bigCashout` | encaissement confirmé par le serveur ; **gros gain** à partir de **10x OU 50 000 F** (`BIG_WIN`, réglable) | `encaisse.mp3` ← `cashout-gain.mp3` ; `gros-gain.mp3` ← `cashout-gros-gain.mp3` | 0,85 ; 1 | effets |
| `betAccepted` | mise acceptée | `mise.mp3` ← `mise-validee.mp3` | 0,6 | effets |
| `click` | clic sur un bouton de la page | `clic.mp3` ← `clic-ui.mp3` | 0,4 | effets |
| `caught`, `fall` (+0,45 s), `lost` (+1,3 s) | **sur l'image du contact** (même signal que « Rattrapé ! ») ; la chute du coureur ; « perdu » **seulement pour un joueur dont une mise de cette manche est perdue**, quand le coureur s'assoit | `impact.mp3` ← `crash-impact.mp3` ; `chute.mp3` ← `coureur-chute.mp3` (coupé à 1,4 s) ; `perdu.mp3` ← `crash-perdu.mp3` | 1 ; 0,5 ; 0,75 | effets |
| `voided` (+ `bisonBrake` si le bison courait) | manche annulée | deux notes **synthétisées** ; `bison-freinage.mp3` ← `taureau-freinage.mp3` | 0,45 ; 0,6 | effets |
| `betRefused` | mise ou action refusée | **synthétisé** (pas de fichier) | 0,55 | effets |

Code (`src/audio/`) : **`catalogue.ts`, LA table** (nom, fichier, son synthétisé de repli, boucle, bus, niveau, décalage `after`, fondu `fadeIn`, description ; seuils `BIG_WIN`, `TENSION_FULL_CENTS`, `MUSIC_DUCK`) ; `cues.ts` (quel changement d'écran demande quel son, pur, testé) ; `engine.ts` (les règles ci-dessus, testées) ; `web-backend.ts` (Web Audio : chaque son → son niveau → bus musique ou effets → volume général → limiteur doux) ; `synth.ts` (sons synthétisés : ceux sans fichier, et le repli) ; `sounds.generated.ts` (écrit par la chaîne : durée exacte et niveau de chaque fichier) ; `wav.ts`. Le son ne décide rien : il suit l'état annoncé par le serveur. **Repli** : un fichier absent, injoignable ou illisible est remplacé par le son synthétisé de sa ligne (`synth`) ; sans son synthétisé (musique, tension, pas, palier, clic, perdu, chute, départ et freinage du bison) il reste muet, rien ne casse.

### Chaîne de traitement des sons

```bash
python3 -I apps/game-client/scripts/sound-pipeline.py            # depuis la racine : refait public/sounds/ et src/audio/sounds.generated.ts
python3 -I apps/game-client/scripts/sound-pipeline.py --report   # analyse seulement
```

`scripts/sound-pipeline.py` (ffmpeg avec libmp3lame, numpy, scipy ; déterministe ; les sources sont des données, rien n'en est exécuté) : décode chaque source à 44,1 kHz ; garde un segment si le réglage le dit ; **mono** sauf la musique ; pour un son ponctuel, coupe le silence avant (sous −50 dBFS, 3 ms gardées avant l'attaque) et après (sous −60 dBFS) puis un fondu de sortie de 15 ms ; pour une boucle, **fond sa fin dans son début** (0,12 à 1,5 s, à puissance constante) : aucun saut au raccord ; **même sonie pour tous** (−16 LUFS, pondération K de l'UIT-R BS.1770 : la moyenne pour une boucle, les 400 ms les plus fortes pour un son ponctuel), crête plafonnée à −1,5 dBFS — un fichier que la crête a empêché d'atteindre −16 LUFS est remonté par le jeu (au plus 6 dB, d'après `sounds.generated.ts`) ; **le mélange n'est que dans la colonne « Niveau » de la table** ; encode en MP3 à débit constant (96 kb/s stéréo pour la musique, 64 kb/s mono pour les effets, 48 kb/s pour le vent) : tous les navigateurs le décodent, Safari compris ; redécode et vérifie (durée, crête, sonie, raccord). Elle refuse deux sources identiques (comparaison du **son décodé**, pas des octets). Le jeu boucle sur la période exacte du fichier (`loopStart`/`loopEnd`), quel que soit le retard que le décodeur MP3 met au début.

**Ce que l'analyse a montré** (2026-12-04) : aucun silence notable au début ni à la fin (0 à 36 ms coupés) ; aucun doublon dans cette livraison (corrélation maximale 0,43, entre les deux encaissements) — `taureau-galop-boucle` et `coureur-course-boucle` ont la même durée et le même débit mais pas le même son, de même `taureau-depart`, `taureau-freinage` et `coureur-chute` ; la musique est une boucle propre de 32 battements à 60 par minute, **très grave** (91 % de son énergie sous 150 Hz : peu audible sur un haut-parleur de téléphone) ; `tension-montee` part du silence et monte 16 s ; le galop fourni a un creux de 12 dB entre 0,6 et 1,6 s (écarté de la boucle) et aucune foulée régulière (impossible de le caler sur les sabots dessinés : il en suit la cadence) ; le vent et le galop sautaient au raccord (fondus) ; le vent est une stéréo très large (rendue mono) ; le tic, le vent, les pas et le galop sont plafonnés par leur crête (−16,8 à −19,6 LUFS, remontés par le jeu).

**Écouter** : `docs/sons/manche-complete.wav` (28 s, 22 kHz mono) — une manche type rendue hors ligne par le moteur du jeu lui-même (`OfflineAudioContext` dans Chromium sans tête, fichiers décodés par le navigateur, niveaux par défaut) : attente et compte à rebours, deux mises et leurs clics, départ, course jusqu'à 12x par 2x et 10x (2,5 fois plus vite qu'une vraie manche), gros encaissement à 12x, choc, perdu. Les sons encore synthétisés : `docs/sons/breath.wav`, `betRefused.wav`, `voided.wav`. Commande : `npm run sounds -w @shivala/game-client` (client servi par Vite). Captures : `docs/son-bureau-*.jpg`, `docs/son-mobile-360-*.jpg` (coupé, activé, panneau des réglages).

## La scène (décision du propriétaire du produit, 2026-12-03)

Nuit, cinématique, photoréaliste : une plaine sombre sous un ciel nuageux, une lueur ambrée sur l'horizon bas, une **poursuite vue de profil, au sol**. L'accent lumineux est l'**ambre doré**. Ni courbe, ni graphique, ni rouge dominant.

- **Le coureur** : combinaison noire à liserés ambre, casque intégral noir à liseré doré. Boucle de course tirée de la **seconde prise** (`art-source/v2/coureur-course.mp4`, semelles entières, marge sous les pieds) : **un pas, 30 images** (la silhouette d'un pas se répète ; la vidéo saute d'une pose à l'autre après son image 37, la boucle est prise hors de ce saut). Sa cadence est **la vitesse du sol divisée par la distance qu'un pas couvre** (0,34 hauteur de scène) : ses pieds ne patinent pas. La caméra est un peu en avant de lui : son pied se pose quelques pixels sous la ligne de sol et remonte en reculant, comme la perspective le veut. Avant le départ et en manche annulée : pose penchée, mains sur les genoux (photo de la seconde livraison, même échelle que la vidéo).
- **Le bison**, seul poursuivant (bison brun à garrot laineux ; il remplace le taureau noir dessiné) : la vidéo fournie est **une vraie charge au galop** (tête basse, suspension, rassemblement) dont une foulée dure 19 images (0,79 s) ; la boucle est **une foulée entière, 19 images**. Une foulée couvre 0,69 hauteur de scène (`BISON_STRIDE`, recul d'un sabot à l'appui mesuré sur la vidéo). Ses foulées sont **le sol qu'il couvre divisé par cette longueur** — le sol qui défile, plus ce qu'il gagne sur le coureur (`bisonStrideAt`) : un sabot posé recule avec le sol à toutes les vitesses de la manche, de 1,7 foulée par seconde au départ à 2,6 à pleine vitesse, et un peu plus tant qu'il se rapproche. Reste ce qui est dans les images elles-mêmes : un sabot posé n'y recule pas à vitesse parfaitement constante (écart moyen 4 %, surtout au déroulé de l'antérieur).
- **Échelle** : une seule et même échelle pour l'homme et l'animal, fixée par la chaîne de traitement (bosse du bison à environ 1,65 m pour un coureur casqué de 1,85 m) : `unit`, le nombre de pixels de planche pour une hauteur de scène, ne change pas quand une prise est remplacée. Le coureur fait environ 37 % de la hauteur de la scène.
- **Les paliers 2x, 10x et 100x ne changent pas d'animal** (`src/scene/motion.ts`, `menaceAt`) : le bison se rapproche (0,38 → 0,27 → 0,18 → 0,11 hauteur de scène entre son mufle et le dos du coureur), son galop s'accélère pendant qu'il gagne du terrain, plus de poussière et de mottes de terre à chaque appui, plus de braises, souffle plus fort, liseré ambre et lueur de l'horizon plus vifs, flou de vitesse discret sur le sol ; au-delà de 10x la caméra tremble un peu (le multiplicateur, posé par-dessus le canevas, ne bouge pas).
- **Effets dessinés en code par-dessus les images** (`src/scene/renderer.ts`) : ombres de contact sous chaque pied et chaque sabot (leurs positions viennent de la chaîne de traitement, image par image) et ombre large sous le corps ; **à chaque sabot qui se pose** (instants tirés des points de contact, `landingsOf`) une bouffée de poussière et des mottes de terre projetées, laissées en arrière avec le sol ; poussière aux pieds du coureur ; souffle au mufle, image par image ; braises ; **piste lumineuse ambrée au ras du sol**, avec des marques qui défilent à la vitesse du sol ; traînées de vitesse ; vignettage.
- **Décor en profondeur** (`src/scene/planes.ts`), du plus loin au plus près : ciel dégagé et bande de l'horizon ; étoiles fines ; **deux nappes de nuages** — tout le ciel vient de la première image du propriétaire (`decor.png`, vrais cumulus ; les nuages de la seconde livraison, étirés et peints, ne sont pas utilisés) ; un relief bas avec deux **buttes à sommet plat**, puis des **arbres morts** et des **amas de rochers** sur l'horizon (objets photographiés sur fond vert, voilés par la distance) ; brume basse ambrée ; **le sol en vraie perspective** — la texture vue de dessus du propriétaire (`v2/sol-texture.png`, 4096 × 4096, raccordée sur ses quatre bords) est **projetée par la chaîne de traitement** comme une caméra basse la verrait (chaque rang montre la texture à sa profondeur, avec une période proportionnelle à sa distance sous l'horizon, éclairée rang par rang comme le sol du panorama et fondue vers lui près de l'horizon) ; le jeu pose cette image une fois à la taille de l'écran et la dessine à chaque image **par un seul cisaillement** (`shear`) : le rang des pieds défile exactement à la vitesse de la course, chaque rang à sa propre vitesse, et après une période de la texture tous reviennent à leur place — aucune bande, aucune couture. À pleine vitesse, sa copie filée (plus filée vers la caméra) la remplace. Sans la texture, la chaîne livre le sol du panorama qui boucle et le jeu le découpe en 13 bandes fondues (4 en allégé) à vitesses croissantes ; marques de lumière sur la piste ; au premier plan, **touffes d'herbe sèche, rochers et piquets photographiés**, sombres et flous, plus rapides que le sol ; vignettage doux. Les personnages reçoivent un **liseré ambre** et projettent une **ombre vers la caméra**. Aux paliers : la lueur de l'horizon monte et se réchauffe, le vent des nuages forcit (sans à-coup), la brume s'épaissit, un second rang de premier plan entre à 2x, et au-delà de 100x des éclairs de chaleur discrets palpitent derrière les nuages. Ni rayon en éventail, ni axe, ni graduation, ni courbe, ni rouge. Planche avant/après du sol : `docs/sol-avant-apres.jpg`.
- **Relief des cailloux** (chaîne, `relief`, réglages `RELIEF_*`) : les cailloux de la texture (taches qui se détachent du sol, fissures exclues) deviennent des dômes éclairés en rasant depuis l'horizon : dessus éclairé, bord inférieur plus sombre, ombre courte portée vers la caméra. **Plaques** (`planes.ts`, `groundPatches`) : de grandes zones douces de terre plus sombre ou plus poussiéreuse, préparées une fois à demi-résolution, déplacées par le même cisaillement mais sur **1,618 fois la période** des cailloux : les cailloux reviennent, jamais sous les mêmes plaques. Planche : `docs/sol-retouches-avant-apres.jpg`.
- **Nuit plus sombre / plus lisible** : **un seul réglage, `NIGHT_GRADE` dans `src/scene/grade.ts`** — `actuel` (défaut, la scène validée, inchangée), `sombre` (voile noir sur le décor : les personnages ressortent), `lisible` (décor éclairci : le sol se lit mieux sur un téléphone peu lumineux). Seul le décor est touché, jamais les personnages, la piste ni les textes. Pour comparer sans reconstruire : `?nuit=sombre` ou `?nuit=lisible` dans l'adresse.
- **Départ et fin de manche filmés** (`src/scene/renderer.ts`, `motion.ts`). **Départ** : en attente, le bison est sur la première image de `taureau-depart` ; au départ la séquence joue en 1,05 s (à sa vitesse d'abord, plus vite en rejoignant le galop) et la boucle de charge prend la suite **sur l'image même où la séquence finit** (image 16 de la boucle, à la même place, sans fondu). **Fin, en une seule prise** (`art-source/v3/impact.mp4`, les deux personnages ensemble) : à l'instant où le multiplicateur se fige, le coureur court encore sur sa boucle et le bison **comble l'écart** sur la sienne (en 0,09 à 0,4 s, ses foulées accélérées d'autant : ses sabots restent plantés) jusqu'à la place où le bison de la prise se pose sur lui ; l'instant est choisi (`planImpact`) pour que **les deux boucles soient sur des images qui ressemblent aux premières images de la prise**, puis la prise prend la suite d'un seul coup, posée sur la boucle du coureur, même ligne de sol, même échelle (dans ses six premières images chaque personnage passe de l'échelle de sa boucle à l'échelle commune). Le bison le rattrape, le percute et le soulève de la tête ; il bascule par-dessus, retombe, roule et finit **assis, indemne**, le bison arrêté derrière lui ; **la dernière image reste**, fixe, jusqu'à la manche suivante. La prise est jouée d'abord aussi vite que le sol de la course l'exige (jusqu'à 3 fois), puis à 1,35 fois sa vitesse ; **le sol avance exactement du sol que la caméra de la prise survole** (mesuré sur les sabots plantés), il ralentit pendant que le bison freine et **s'arrête avec lui**. Son « rattrapé » et une petite secousse de la caméra **sur l'image du contact** (tête contre le coureur). Manche arrêtée à 1,00x : le bison finit de s'élancer (2,4 fois plus vite), charge et le rattrape ; tout est assis 2,3 s après l'arrêt. **Repli** tant que la prise n'est pas décodée (en pleine comme en allégée), et **manche annulée** : poses fixes sous un peu de poussière, comme avant (scène calme, assombrie, bandeau « Manche annulée — mises remboursées »). Les anciennes séquences `coureur-chute` et `taureau-freinage` ne sont plus utilisées.
- **Chargement** : le multiplicateur et les panneaux n'attendent aucune image. Chaque fichier est téléchargé et décodé hors du fil d'animation (`createImageBitmap`) ; la scène dessine ce qui est arrivé. Tant qu'une image manque (ou si elle ne vient jamais), un dégradé de nuit, un sol uni et des silhouettes sombres à liseré ambre la remplacent : le jeu reste jouable.
- **Mode « Allégé »** : 30 images par seconde, un point par pixel CSS, planches deux fois plus petites (une image de boucle sur deux pour le coureur : 15 ; le bison garde ses 19 ; les trois séquences filmées gardent toutes leurs images), sol projeté deux fois plus petit et sans copie filée (toujours un seul cisaillement par image), nappe lointaine et horizon peints dans le ciel, un seul rang de premier plan, ni brume, ni liseré, ni vignettage, ni tremblement. Images : 0,86 Mo.

### Chaîne de traitement des images

Les fichiers bruts du propriétaire sont dans `art-source/` (**jamais dans le dépôt** : `.gitignore`) ; seuls les fichiers traités de `public/art/` et la description générée `src/scene/art.generated.ts` sont suivis. Pour tout refaire, depuis la racine du dépôt :

```bash
python3 -I apps/game-client/scripts/art-pipeline.py                        # ou : npm run art -w @shivala/game-client
python3 -I apps/game-client/scripts/art-pipeline.py --check /tmp/art-check  # + planches de contrôle
python3 -I apps/game-client/scripts/art-pipeline.py --backdrop-only        # ne refait que les plans du décor
```

Il faut Python 3 avec OpenCV (`cv2`), numpy et Pillow. Le script est déterministe et :

1. **détoure** le fond vert : masque doux tiré de l'excès de vert, couleur des bords « démélangée » du fond, reflet vert retiré (le vert ne dépasse jamais 78 % du rouge, 60 % sur le bord : l'ambre, le brun et le gris restent, la frange jaune-vert de la laine redevient ambre), petits trous refermés, ombres portées sur le sol vert supprimées ;
2. **choisit la boucle** : pour le coureur, le segment de 26 à 36 images dont la fin se raccorde le mieux au début (comparaison des silhouettes), **jamais à cheval sur un saut de la vidéo** (deux images de suite qui diffèrent bien plus que les autres) ; pour le bison, la **période du galop** est mesurée (décalage auquel les silhouettes se répètent le mieux : 19 images) et une foulée entière est gardée ;
3. **stabilise** : le casque du coureur reste sur une colonne ; le bison n'est **pas déplacé** : la vidéo suit l'animal à vitesse constante, ses sabots à l'appui y reculent déjà régulièrement (106 pixels par image) et son corps ne dérive pas d'une foulée à l'autre, alors que caler son tronc, qui tangue dans un galop, ferait glisser les sabots ; la ligne de sol est la médiane des sabots posés (l'antérieur du premier plan pose un peu plus bas, les pattes du fond un peu plus haut : perspective) ; même cadre pour toutes les images ;
4. **accroche les séquences filmées à leur boucle** (`CLIPS` : le départ du bison ; `IMPACT` : la fin, voir plus bas) : la silhouette de chaque image d'entrée (ou de sortie) est posée sur chaque image de la boucle ; la chaîne écrit pour chaque image de la boucle l'image de la séquence qui peut lui succéder et où elle se pose (`entry`), ou l'image de la boucle qui suit la séquence (`exit`), la ligne de sol, l'avant et l'arrière du personnage image par image, l'instant de chaque image gardée (toutes tant que ça bouge vite, une sur deux ensuite) ; les séquences du bison sont stockées à 80 % de la taille de la boucle ; **la fin en une prise** (`process_impact`) : détourage qui **laisse ouverts les trous du fond** (vert entre un bras et le corps, entre ses jambes et la tête du bison : seuls les reflets sont bouchés) et ramène le violet des ombres (présent dans la vidéo source) au brun sombre des boucles ; échelle 0,65 (le bison s'y pose à 0,61, le coureur à 0,70 : chacun part de la sienne et rejoint l'échelle commune à l'image 7) ; gains séparés tant qu'ils sont séparés ; ligne de sol des sabots plantés ; tables d'entrée (chaque image 0 à 3 de la prise posée sur chaque image des deux boucles : erreur et décalage) ; sol survolé image par image ; image du contact (8) et du repos (47) ; 48 images puis 4 du repos, stockées à 68 % ; puis écrit les **planches** WebP (pleine et allégée), les **poses fixes** à la même échelle et sur la même ligne de sol, le **décor** : ciel de `decor.png` séparé en plans (ciel dégagé estimé sous les nuages, bande de l'horizon, deux nappes), **sol en vraie perspective** (`project_ground`, réglage `GROUND_MODE = 'texture'`) : `v2/sol-texture.png` est d'abord retournée (son haut devient le lointain, les cailloux restent éclairés du côté de l'horizon) et réduite en chaîne de niveaux jusqu'à 1 pixel, chaque niveau gardant un peu de la variance que la moyenne efface (`TEXTURE_SPARKLE`) ; pour chaque rang du plan (405 rangs de l'horizon au bas de la scène, surplomb compris ; largeur pour une scène de 2,6 fois sa hauteur plus la période du rang du bas) la profondeur couverte par le rang est moyennée exactement (sommes cumulées du niveau dont le pixel correspond au pixel de l'écran), avec une période de `TEXTURE_TILE` hauteurs de scène au rang des pieds (2,6) et une focale de `TEXTURE_FOCAL` (0,6 : un caillou au rang des pieds est 2,3 fois plus large que haut) ; chaque rang prend la couleur moyenne du rang du panorama à la même hauteur (contraste relevé de 1,5) et les 20 % du haut se fondent dans le panorama lui-même, flouté dans le sens de la course ; puis l'étalonnage du sol. Le module reçoit `track` (rang des pieds) et `period` (largeur d'un motif à ce rang). Sans la texture (ou `GROUND_MODE = 'bands'`), **sol du panorama** étalonné comme le premier, qui boucle ; et **planche des objets** photographiés (`PROPS` : arbre mort, butte, amas de rochers, touffe, piquet) ;
5. mesure la **distance couverte par une boucle** (recul d'un pied posé d'une image à la suivante ; pour le bison, chaque sabot à l'appui est suivi un par un), les **points de contact au sol** de chaque image, le **mufle** du bison image par image, et écrit le tout dans `src/scene/art.generated.ts` (dimensions, nombre d'images, durée, ligne de sol, ancrages) ;
6. vérifie la transparence des fichiers écrits et le **budget** : 3,5 Mo en qualité pleine, 1,2 Mo en allégée (obtenu : 3,43 Mo et 0,94 Mo, dont 0,86 Mo et 0,34 Mo pour la prise de fin, 0,47 Mo et 0,16 Mo pour le départ, 0,67 Mo et 0,10 Mo pour le sol).

Les réglages (seuils du masque, échelles, étalonnage de chaque source, images gardées de chaque séquence, objets retenus, qualité d'encodage) sont en tête du script. La seconde course a été filmée plus petite (casque de 141 pixels contre 206) : son échelle est celle de la première multipliée par 206/141. Les séquences du bison sont 3 % plus grandes que sa boucle (mesuré en posant les silhouettes l'une sur l'autre).

Pendant la course, l'image ne dépend que du temps écoulé et du rythme public de la manche : rien ne peut trahir le point d'arrêt.

## Serveur scripté

`dev-server/main.ts` (enveloppe HTTP + WebSocket) autour de `src/scripted/` (logique sans entrée/sortie, testée). Il tient lieu de plateforme simulée **et** de passerelle :

- parle le protocole client version 8 ; **chaque message reçu passe par `parseClientMessage`, chaque message émis par `parseServerMessage`** ;
- joue pour **un** opérateur simulé, `SCRIPTED_OPERATOR` : `demo-xof` (F CFA, limites de `TEST_GAME_CONFIG`) ou `demo-eur` (euros en centimes, limites de `TEST_OPERATOR_GAME_CONFIGS['demo-eur']`, 5 000,00 €) ;
- `POST /sim/launch` remet un ticket à usage unique (60 s) et le chemin de lancement `/?operator=<id>#ticket=<ticket>` ; `POST /sim/game-state` `{ "scope": "ROOM"|"OPERATOR"|"PLAYER", "state": … }` joue le back-office (pause en fin de manche, suspension, exclusion) ;
- joue des manches en boucle sur une **vraie chaîne de graines de test** (celle des vecteurs de `@shivala/fairness`) : la page d'équité les vérifie ;
- un compte, Jon Do, 5 000 000 F fictifs en mémoire (500 000 centimes avec `demo-eur`) ; mises, annulations, encaissements manuels, automatiques et d'office ; idempotence par `requestId` ; `bet.cashed` porte le solde d'avant crédit, `balance.updated` le solde crédité, comme la vraie pile ;
- une seconde connexion évince la première (`session.replaced`, fermeture 4001) ; jeton inconnu, expiré ou absent : `error` / `UNAUTHENTICATED`, fermeture 4002 ;
- accepte en premier message un `session.open` de version 8 pour son opérateur, avec un jeton de `/sim/session` ou un ticket de `/sim/launch`.

| Variable d'environnement | Rôle | Défaut |
| --- | --- | --- |
| `SCRIPTED_PORT`, `SCRIPTED_HOST` | Écoute | `5274`, `127.0.0.1` |
| `SCRIPTED_OPERATOR` | Opérateur simulé (`demo-xof`, `demo-eur`) : devise et limites | `demo-xof` |
| `SCRIPTED_VOID_EVERY` | Invalide une manche sur N, 2,5 s après le départ (0 : jamais) | `0` |
| `SCRIPTED_FORCED_CRASH_POINTS` | Points d'arrêt imposés, en centièmes (`100,250`) : scénarios (arrêt à 1,00x…). **Ces manches échouent à la vérification d'équité, c'est voulu** | vide |
| `SCRIPTED_BOTS` | Fil public de faux joueurs (`0` pour couper) | `1` |
| `SCRIPTED_PAST_ROUNDS` | Manches présentées comme déjà jouées | `14` |
| `SCRIPTED_TOKEN_LIFE_MS`, `SCRIPTED_AUTH_TIMEOUT_MS` | Durée d'un jeton ; attente du jeton | `300000`, `5000` |

Ce n'est pas la passerelle : pas de portefeuille, pas de persistance, pas de limite de débit, aucun garde-fou de sécurité. Développement seulement.

## Organisation du code

| Fichier | Rôle |
| --- | --- |
| `src/net/protocol.ts` | **La** porte du protocole : version 8 (`protocolV8`) |
| `src/net/session.ts` | **Le** module de l'ouverture de session : ticket de lancement ou jeton, opérateur (réglages `VITE_…`) |
| `src/format/money.ts` | **Le** module de l'argent : unités mineures ↔ texte selon la devise et l'exposant |
| `src/net/connection.ts` | Vie de la connexion : jeton neuf, premier message, reconnexion, codes de fermeture ; rien n'entre sans `parseServerMessage` |
| `src/net/request-id.ts` | Seule source des `requestId` (UUID version 4, générateur cryptographique) |
| `src/state/store.ts` | État local, dérivé des seuls messages du serveur (fonction pure) |
| `src/state/clock.ts` | Estimation de l'heure du serveur à partir de `serverTime` |
| `src/game/controller.ts` | Envoi des demandes, rejeu au même `requestId`, mise « à confirmer », `state.request` |
| `src/format/units.ts` | **Seul** module qui convertit centièmes ↔ affichage, et qui met en forme les montants |
| `src/i18n/errors.ts` | Libellé français de chaque code d'erreur du protocole |
| `src/brand.ts` | **Le** nom du jeu et le titre de l'onglet |
| `src/audio/` | Son : `catalogue.ts` (**la** table des sons), `cues.ts`, `engine.ts`, `synth.ts`, `web-backend.ts`, `sounds.generated.ts`, `wav.ts` (voir « Le son ») ; fichiers dans `public/sounds/`, faits par `scripts/sound-pipeline.py` |
| `src/scene/` | Scène : `grade.ts` (nuit plus sombre / plus lisible), `model.ts` (quoi montrer, pur), `motion.ts` (vitesse, cadences, paliers de menace, purs), `art.ts` (description et chargement des images), `art.generated.ts` (écrit par la chaîne de traitement), `planes.ts` (plans du décor et sprites doux, préparés une fois), `renderer.ts` (composition d'une image), `view.ts` (canvas et textes) |
| `src/ui/` | Panneaux de mise (`panel-view.ts` décide, `panel.ts` dessine), page d'équité |
| `src/fairness/explain.ts` | Recalcul d'une manche dans le navigateur avec `@shivala/fairness` |
| `src/scripted/`, `dev-server/` | Serveur scripté |

Règles tenues par des essais : aucun autre fichier que `units.ts` ne divise ni ne multiplie par 100 ; aucun `requestId` construit hors de `request-id.ts` ; chaque code d'erreur du protocole a un libellé ; le gain affiché est celui de `bet.cashed` ; deux manches donnent les mêmes images jusqu'à l'arrêt de la première ; le bison reste derrière le coureur à tous les paliers tant que le serveur n'a pas arrêté la manche ; aucune foulée ne saute au passage d'un palier ; les pieds du coureur couvrent le sol qui défile ; les foulées du bison sont exactement le sol qu'il couvre (aucun glissement, à aucune vitesse, élan et rapprochements compris) ; son galop a quatre appuis par foulée et une phase de suspension ; chaque image vient de l'intérieur de sa planche et pose sur la ligne de sol ; sans aucune image la scène se dessine encore.

## Commandes

```bash
npm test -w @shivala/game-client        # essais (Vitest)
npm run typecheck -w @shivala/game-client
npm run build -w @shivala/game-client   # lot de production dans dist/
npm run size -w @shivala/game-client    # échoue au-delà de 1 Mo au premier chargement (SPEC §9), si les images dépassent leur budget (3,5 Mo pleine, 1,2 Mo allégée) ou les sons le leur (1,2 Mo)
npm run art -w @shivala/game-client     # refait public/art/ à partir de art-source/ (voir « Chaîne de traitement des images »)
npm run screenshots -w @shivala/game-client   # contrôle visuel, voir ci-dessous
npm run sounds -w @shivala/game-client        # rend une manche complète et les sons synthétisés en WAV dans docs/sons/ (client servi par Vite)
npm run sound-files -w @shivala/game-client   # refait public/sounds/ à partir de art-source/audio/ (voir « Chaîne de traitement des sons »)
```

## Contrôle visuel

`scripts/screenshots.ts` joue en tant que Jon Do dans un Chromium sans tête (Playwright, avec le Chrome installé sur la machine : `CHROME_PATH`, défaut `/usr/bin/google-chrome`), en 1280 × 800 et en 360 × 740 tactile : mise, annulation, encaissement manuel et automatique, perte, manche invalidée, page d'équité. Il contrôle que le solde bouge au franc près, que rien ne déborde ni ne se chevauche, qu'aucune erreur n'apparaît dans la console, et enregistre les captures dans `docs/`.

```bash
# 1. serveur scripté avec un scénario répétable (une manche sur trois invalidée)
SCRIPTED_VOID_EVERY=3 \
SCRIPTED_FORCED_CRASH_POINTS=$(node -e "console.log(Array(40).fill('900,420,260').join(','))") \
npm run dev:server -w @shivala/game-client
# 2. client
npm run dev -w @shivala/game-client
# 3. contrôle
npm run screenshots -w @shivala/game-client
```

Captures : `docs/bureau-*.jpg`, `docs/mobile-360-*.jpg`.

**La poursuite à chaque palier** (`docs/poursuite-bureau-*.jpg`, `docs/poursuite-mobile-360-*.jpg` : attente, départ, sous 2x, entre 2x et 10x, au-delà de 10x, au-delà de 100x, chute, assis) et **la fin de manche en 12 images successives** (`docs/fin-de-manche-12-images.jpg`, `docs/fin-de-manche-12-images-mobile-360.jpg` : la dernière image de course, puis onze après l'arrêt jusqu'à la pose finale) se prennent sur une longue course, dans le jeu réel :

```bash
SCRIPTED_FORCED_CRASH_POINTS=$(node -e "console.log(Array(40).fill('12000').join(','))") npm run demo -w @shivala/game-client
SCENE_TIERS=1 npm run screenshots -w @shivala/game-client
```

La même planche pour **un arrêt à 1,00x** (`docs/fin-de-manche-12-images-1x.jpg`, `docs/fin-de-manche-12-images-mobile-360-1x.jpg`) : serveur lancé avec `SCRIPTED_FORCED_CRASH_POINTS` rempli de `100`, puis `SCENE_END=1 npm run screenshots -w @shivala/game-client`.

**Planche de la scène seule**, sans attendre 100x : `npm run scene-sheet -w @shivala/game-client` (client servi par Vite) dessine les moments choisis d'une manche directement avec `drawFrame` et donne le temps de dessin d'une image. Réglages : `SHEET_OUT` (dossier), `SHEET_SIZE` (`960x540`), `SHEET_QUALITY` (`full` ou `light`), `SHEET_RATIO` (points par pixel CSS), `SHEET_ART=none` (la scène sans aucune image : le repli), `SHEET_ONLY` (filtre sur le nom), `SHEET_SEQUENCE=6x80` (pour juger le **mouvement** : chaque moment devient une planche de 6 images prises à 80 ms d'écart), `SHEET_TIMES=0,100,220,…` et `SHEET_COLUMNS` (instants choisis un par un : la fin de manche se juge avec `SHEET_ONLY=fin-suite SHEET_TIMES=0,100,220,350,500,680,900,2800 SHEET_COLUMNS=4`, pour un arrêt à 1,00x, 4,20x et 140x).

## Ce qui n'est pas fait

- Branchement sur la vraie passerelle (J4-I6) : attend la forme du premier message (version 7).
- Mesure du mode allégé sur un vrai téléphone. Son : jamais écouté sur un vrai appareil, seulement en WAV rendus hors ligne et en mono ; le galop et les pas fournis n'ont pas de foulée régulière : ils suivent la cadence du bison et du coureur, pas leurs sabots et leurs pieds ; la musique, très grave, s'entendra peu sur un haut-parleur de téléphone ; la boucle de tension (8,5 s) se répète au-delà de 10x ; le souffle aux paliers, le refus de mise et la manche annulée restent synthétisés (aucun fichier fourni).
- Visuels : ce que les fichiers fournis ne permettent pas. Le galop du bison est une seule foulée répétée, jouée de 1,3 à 2,1 fois plus vite que filmée ; la course est un seul pas répété (les deux bras font le même geste à chaque pas), jouée 4 à 6 fois plus vite que filmée. Le coureur finit assis **dos au bison** (c'est ce que montre la prise). L'entrée dans la prise de fin est une coupe : bison et positions s'y raccordent, mais la pose du coureur n'est qu'approchée (aucune image de sa boucle ne ressemble vraiment à son pas dans la prise : écart de silhouette 0,25 à 0,3 contre 0,07 pour le bison) et ses jambes ralentissent à la coupe ; sa luminosité descend de 1,55 à 1,2 au contact (le coureur de la prise est plus sombre que sa boucle). Le coureur y est 7 % plus petit que dans sa boucle une fois l'échelle commune atteinte. Sur téléphone, soulevé, son casque passe sous la pastille « Graine révélée ». Le sol projeté est moins riche au repos que le sol du panorama (terre craquelée et cailloux ronds, sans brindilles ni touffes ; le relief des cailloux est simulé, quelques gros cailloux mal détourés gardent une encoche sombre) ; sur une scène plus large que 2,6 fois sa hauteur, une seconde copie du plan est posée à droite (couture). Les nuages, le ciel nu et le rocher tronqué de la seconde livraison ne sont pas utilisés.
- Page d'équité : le contrôle du préavis manche par manche (`mayRoundUseNoticeBoundChange`) et la pagination du journal des manches invalidées au-delà de 50.
