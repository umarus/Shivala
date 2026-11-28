# Journal de l'équipe

Chaque agent **commence** sa session en lisant ce journal et la **termine** en y ajoutant une entrée. On n'efface ni ne réécrit une entrée : on ajoute. Les entrées les plus récentes sont en bas.

Une question de produit n'est jamais tranchée par un agent : elle est posée ici, numérotée, et reste ouverte jusqu'à la réponse écrite du décideur produit. Les réponses sont reportées dans `DECISIONS.md` (par Awa) et dans `GAME-RULES.md`.

## Modèle d'entrée

```
## AAAA-MM-JJ — Prénom — tâche(s) Jx-Xn

**Fait.** Ce qui a été produit, où.
**Vérifié.** Commandes réellement exécutées et leur résultat. Ce qui n'a pas pu l'être.
**En suspens.** Ce qui reste, ce qui est cassé, ce qui attend quelqu'un.
**Demandes aux autres.** Changements souhaités dans un dossier qui n'est pas le mien (à l'attention de …).
**Questions pour le décideur produit.** Numérotées Q-n, à la suite des précédentes.
```

## Questions ouvertes pour le décideur produit (index)

Tenu par Awa. État au 2026-11-28 : **toutes ouvertes**.

| N° | Sujet | Bloque | Détail |
| --- | --- | --- | --- |
| R-1 à R-11 | Règles de jeu non tranchées par la spécification | J1 à J5 selon la règle | `GAME-RULES.md` §6.2 |
| Paramètres | `minBet`, `maxBet`, `maxPayoutPerBet`, `maxMultiplier`, `maxRoundExposure`, `expectedPeakPlayers`, `requestsPerSecondLimit`, bonus et freebets | Mise en ligne ; J5-S4 pour le pic | `GAME-RULES.md` §5.2 |
| Q-1 à Q-13 | Lacunes et ambiguïtés de la spécification | Voir `PLAN.md` §10 | Entrée du 2026-11-28 ci-dessous |

---

## 2026-11-28 — Awa — jalon 0 (fondations)

**Fait.**

- Dépôt structuré en monorepo npm workspaces : dix espaces de travail `@shivala/*` calqués sur SPEC §2 (`packages/protocol`, `packages/fairness`, `db`, `services/wallet-connector`, `services/bets`, `services/engine`, `services/gateway`, `apps/game-client`, `tools/simulation`, `tests`). Chacun contient un `package.json`, ses `tsconfig`, un `README.md` (propriétaire, rôle, à construire, interdits), une constante `VERSION` et un test trivial. **Aucune logique métier.**
- Configuration commune : TypeScript strict (`tsconfig.base.json`), ESLint (promesses non attendues, `any`, `console`, et `Date.now()` interdit dans `services/engine/src/`), Vitest à la racine, `.editorconfig`, `.nvmrc` (Node 22), `.gitignore`, `.env.example` (valeurs fictives uniquement), `docker-compose.yml` (PostgreSQL 17 et Redis 7 pour le développement).
- Documentation : `README.md`, `ARCHITECTURE.md`, `CONVENTIONS.md`, `DECISIONS.md` (D-001 à D-017), `GAME-RULES.md` (règles, paramètres, cas limites, questions R-1 à R-11), `PLAN.md` (tâches J1 à J5), ce journal, `CHANGELOG.md` (0.0.0).
- Corrections faites en fin de jalon : `CONVENTIONS.md` §8 renvoyait la commande des tests d'intégration à J3-A1 ; elle est fournie plus tôt, par J2-A1, car les tâches de J2 en ont besoin (`PLAN.md` §1.5). Ajout de D-017 (courbe du multiplicateur dans `packages/fairness`), nécessaire à la tâche J1-K3.

**Vérifié** (exécuté depuis la racine le 2026-11-28).

- `npm run typecheck` : réussite (configuration racine et dix espaces de travail).
- `npm test` : réussite, 10 fichiers, 10 tests (triviaux : un par espace de travail).
- `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm run build` : réussite ; `dist/` est ignoré par git.
- `.gitignore` : `node_modules/`, `.env` et `.env.*` exclus, `.env.example` conservé (contrôlé avec `git check-ignore`). Recherche de secrets dans le dépôt : rien ; `.env.example` et `docker-compose.yml` ne portent que des valeurs marquées « dev-only-not-a-secret ».

**Non vérifié.**

- `npm run dev:infra` (Docker) n'a pas été lancé : PostgreSQL et Redis n'ont servi à aucun test à ce stade.
- Rien n'a été poussé vers un dépôt distant ; aucune intégration continue n'existe.

**En suspens.**

- Tout le code métier : voir `PLAN.md`. Prochaine étape : jalon 1, vague 1 (J1-A1, J1-K1, J1-K2, J1-K3, J1-M2, J1-S1, J1-S3).
- D-013, D-014, D-016, D-017 sont « Proposées », à confirmer en J1.
- `PROTOCOL.md`, `WALLET-API.md`, `FAIRNESS.md`, `RUNBOOK.md`, `TEST-REPORT.md` n'existent pas encore : ils appartiennent à Yao, Mariam, Koffi et Seydou (tâches J1-Y1, J1-M1, J1-K2, J5-K1/J5-M1, J1-S1).
- Aucune bibliothèque de validation de schémas n'est choisie (J1-A1). Aucun outil de migration (J1-M2). Aucun moteur de rendu pour le client (J4-I1).

**Demandes aux autres.**

- À Yao : accord écrit, dans ce journal, pour qu'Awa rédige `packages/protocol/src/shared/` et `src/internal/` (D-016), sous réserve de la réponse à Q-2.

**Questions pour le décideur produit.**

Les règles de jeu R-1 à R-11 et les paramètres chiffrés sont dans `GAME-RULES.md` (§6.2 et §5.2). S'y ajoutent les points suivants, relevés à la lecture de la spécification. Chacun porte une proposition ; **aucune n'est appliquée sans réponse.**

- **Q-1 — Qui horodate un encaissement ?** SPEC §2 dit « à la réception du message » sans nommer le processus ; SPEC §3 garde le point d'arrêt dans la seule mémoire du moteur ; SPEC §8 refuse une demande reçue après l'arrêt. Seul le moteur peut donc arbitrer, et l'heure qui compte est celle de la réception par le moteur, pas par la passerelle. Le transit interne (de l'ordre de la milliseconde) joue contre le joueur. *Proposition : D-013.* Bloque J1-A1.
- **Q-2 — Types transverses.** `TEAM.md` confie les « types partagés » à Awa et `packages/protocol/` à Yao. *Proposition (D-016) : Awa écrit les énumérations et les événements internes dans deux sous-dossiers de `packages/protocol`, avec l'accord de Yao.* L'autre solution est un onzième espace de travail, absent de SPEC §2. Bloque J1-A1.
- **Q-3 — Portefeuille réel.** Quand la documentation du portefeuille interne Bet360 sera-t-elle disponible, et qui est l'interlocuteur technique ? Tout est construit sur un portefeuille simulé (D-011) ; l'écart avec le réel est un risque. `WALLET-API.md` (J1-M1) sera rédigé pour lui être remis.
- **Q-4 — « Aucune ligne d'argent n'est modifiée » (SPEC §7) contre les colonnes `bets.status`, `wallet_tx.status` et `wallet_tx.attempts`,** qui changent par nature. *Proposition : identité et montants immuables ; seuls le statut et le compteur d'essais évoluent, chaque changement étant tracé ; `game_config` et `audit_log` strictement en ajout seul.* L'autre lecture (une ligne par changement d'état) alourdit le schéma. Bloque J2-M1.
- **Q-5 — Hors du périmètre de l'équipe.** `TEAM.md` exclut le déploiement, le graphisme final et impose une relecture humaine du code d'argent ; SPEC §9 exige un test d'intrusion par un tiers ; SPEC §4 un coffre de secrets. Qui s'en charge et quand ? Sans réponse, J5 se termine sur un dossier, pas sur une mise en ligne.
- **Q-6 — Détection des encaissements systématiques juste avant l'arrêt (SPEC §8).** Aucun poste de `TEAM.md` ne la porte. *Proposition : Mariam (J3-M3), signalement seul, sans action automatique sur le compte.* Quels seuils, et que fait Bet360 d'un signalement ?
- **Q-7 — Nom et habillage.** Le nom du jeu affiché aux joueurs n'est pas fixé (« Shivala » est le nom du dépôt). Langue de l'écran (français seul ?), animaux associés aux paliers 2x, 10x, 100x, date d'arrivée du designer. Bloque les libellés de J4.
- **Q-8 — Messages absents de SPEC §5** et pourtant nécessaires : réponse à `bet.cancel` ; refus d'un encaissement ; manche invalidée ; nom et forme du battement ; erreur générique ; éviction d'une session ; historique des manches pour la page de vérification. *Proposition : Yao les propose dans `PROTOCOL.md` (J1-Y1), marqués « hors SPEC §5 », validés par Awa.* Question technique, soumise pour information ; à trancher par le décideur seulement s'il veut que la spécification soit amendée d'abord.
- **Q-9 — Le moteur ne fait pas de SQL (SPEC §2), mais a besoin de la configuration du jeu et de sa position dans la chaîne de graines (`rounds.chain_index`), y compris après une bascule.** *Proposition : fixé dans le contrat interne (J1-A1) : le service de mises lui transmet la configuration ; la position est tenue dans Redis et recoupée avec `rounds`.* Technique, pour information.
- **Q-10 — Plafond par manche (SPEC §8) : « somme des gains maximaux possibles ».** Le gain maximal possible d'une mise est-il le gain maximal par mise, `amount × multiplicateur maximal`, ou, si une cible automatique est fixée, `amount × cible` ? *Proposition : le plus petit des trois.* Bloque J2-M3.
- **Q-11 — Encaissement d'office au gain maximal (SPEC §8).** Le joueur reçoit-il exactement le plafond, ou `amount × multiplicateur` au premier centième qui atteint le plafond (donc parfois un peu plus) ? *Proposition : exactement le plafond.* Bloque J2-M4.
- **Q-12 — Back-office.** SPEC §7 parle des « actions du back-office » et de changements de configuration avec auteur, mais SPEC §2 ne liste aucun composant de back-office et aucun poste ne le porte. *Proposition : hors périmètre de cette version ; la configuration se change par insertion contrôlée dans `game_config` (J2-M5).* À confirmer.
- **Q-13 — Jeton de session « court » délivré par Bet360 (SPEC §5).** Format, durée de vie, et que devient une connexion ouverte quand il expire ? Comment le client en obtient-il un nouveau pour se reconnecter ? Bloque J3-Y1.

Rappel d'une incohérence chiffrée de la spécification (R-5) : SPEC §4 annonce « environ 3 % des manches s'arrêtent à 1,00x » ; la formule de la même section, avec son arrondi inférieur à deux décimales, donne 3,96 %. Le RTP reste de 97 % pour toute cible à partir de 1,01x. La formule est conservée telle quelle ; le chiffre à annoncer aux joueurs attend la décision.

---

## 2026-11-28 — Seydou — tâches J1-S1 (partie écriture) et J1-S3 (première version)

**Attestation d'indépendance.** J'ai écrit mon implémentation du tirage à partir de `docs/SPEC.md` §4 seulement. Je n'ai ouvert, listé ni lu aucun fichier de la copie de travail de Koffi, ni d'aucune autre copie de travail ; dans la mienne, `packages/fairness/src` ne contenait que le squelette vide (`VERSION`). Je n'ai modifié aucun fichier de `packages/fairness/`.

**Fait.**

- `tests/src/fairness/reference.ts` : oracle du tirage en arithmétique entière exacte (`BigInt`), résultat en centièmes entiers, vérification du chaînage, dénombrement exact des tirages qui atteignent une cible. Choix d'encodage et arithmétique décrits dans `TEST-REPORT.md` §2.1.
- `tests/vectors/reference-vectors.json` : 62 vecteurs figés (cas limites compris), recalculés à l'identique par un troisième calcul en Python (`tests/vectors/cross_check.py`).
- `tests/src/fairness/comparison.test.ts` : comparaison avec `@shivala/fairness`, ignorée tant que `computeCrashPoint` n'est pas exporté, active ensuite sans modification (vecteurs des deux côtés, 1 000 000 de graines à graine fixe, 120 000 cas à paramètres variés, diagnostic de la lecture divergente).
- `tools/simulation/` : simulateur de RTP en ligne de commande, autour d'une source de points d'arrêt injectable ; source par défaut `reference` (mon oracle), option `--source fairness` prête. Chaîne jetable en mémoire, jamais écrite.
- `docs/TEST-REPORT.md` ouvert : matrice des règles de SPEC §8 et des tests de SPEC §9 (preuves vides au départ), résultats de la simulation, 16 écarts (EC-01 à EC-16).

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28, Node 22.23).

- `npm run typecheck` : réussite.
- `npm test` : réussite, 17 fichiers (16 réussis, 1 ignoré), 134 tests (128 réussis, 6 ignorés : la comparaison avec `@shivala/fairness`). `git status` propre après les tests.
- `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm run build` : réussite. `python3 tests/vectors/cross_check.py` : 62/62.
- `npm run simulate -w @shivala/simulation -- --rounds 1000000 --chain-label j1-s3-report` (source `reference`, marge 3 %, plafond de test 1 000x) : RTP 97,007 % à 1,01x ; 96,913 % à 2x ; 96,962 % à 10x ; 96,290 % à 100x ; les quatre intervalles à 99 % contiennent 97 %. Part des manches à 1,00x : 3,953 % [3,903 % ; 4,004 %] : compatible avec 3,96 %, incompatible avec 3 %. Détail : `TEST-REPORT.md` §3.
- Activation du test de comparaison essayée avec deux implémentations factices placées hors du dépôt (une conforme, une divergente) : il s'active, réussit ou échoue comme attendu.

**Non vérifié.**

- **Aucun résultat du code de Koffi n'a été comparé** : la comparaison et la simulation avec `--source fairness` attendent J1-K1.
- Simulation de 10 millions de manches (J5-S1) : non lancée. J1-S2 : non commencée (contrats absents).
- `verifyRound` de `@shivala/fairness` : aucun test branché, sa forme n'est pas fixée par la fiche.

**En suspens.**

- J1-S1 (comparaison) dès l'intégration de J1-K1 ; consigner tout écart avec la graine en cause.
- Les écarts **bloquants** EC-01, EC-02, EC-03, EC-06 (encodage de la clé, du chaînage, du sel ; arithmétique) et EC-11 (marge et plafond d'une manche non publiés) demandent une décision écrite avant la clôture de J1.

**Demandes aux autres.**

- À Koffi : exporter depuis `packages/fairness/src/index.ts` `computeCrashPoint(seed, publicSalt, houseEdge, maxMultiplierCents)` → centièmes entiers (graine : 64 caractères hexadécimaux minuscules ; `houseEdge` : 0.03 ; plafond en centièmes), et si possible `hashSeed(seed)` et `computeCrashPointFromHash(hashHex, houseEdge, maxMultiplierCents)`. Sans cette dernière, U = 0, U maximal et les frontières de centième ne sont pas comparables entre nos deux implémentations (EC-06). Vecteurs figés : `packages/fairness/vectors/*.json`, champs `seed`, `publicSalt`, `houseEdge`, `maxMultiplierCents`, `crashPointCents`. Ne pas lire `tests/src/fairness/` avant d'avoir figé son arithmétique : l'indépendance vaut dans les deux sens.
- À Awa : (1) trancher par écrit EC-01 à EC-08 dans la spécification ou `DECISIONS.md` (proposition : les choix de l'oracle, `TEST-REPORT.md` §2.1) ; (2) EC-11 : faire porter la marge et le plafond applicables par un message public avant les mises (J1-Y1) ; (3) `tools/simulation` dépend désormais de `tests` (l'oracle) et de `fairness` : ajouter `sim --> tests` au graphe de `ARCHITECTURE.md` §5.8 et placer `tests` avant `tools/simulation` dans `workspaces` (contourné chez moi : le script `build` de la simulation compile `tests` d'abord) ; (4) EC-15 : `GAME-RULES.md` R-5 et l'index du journal ne reflètent pas la décision 3,96 % déjà portée par SPEC §4.
- Dépendances ajoutées dans mes espaces de travail (aucun paquet externe) : `@shivala/fairness` dans `tests` ; `@shivala/fairness` et `@shivala/tests` dans `tools/simulation` ; `package-lock.json` modifié mécaniquement. Le simulateur s'exécute par le TypeScript natif de Node (≥ 22.15) : aucun outil ajouté à la racine.

**Questions pour le décideur produit.**

- **Q-14 — Marge et plafond visibles du joueur (EC-11).** Pour vérifier une manche, le joueur doit connaître la marge et le multiplicateur maximal qui s'y appliquaient. Sont-ils publiés avant chaque manche et figés pour une durée annoncée ? *Proposition : publiés dans le message d'ouverture des mises et archivés avec la manche ; tout changement annoncé à l'avance.* Sans cela, l'équité n'est vérifiable qu'en faisant confiance à l'opérateur.
- Complément chiffré à R-2 : si un point d'arrêt égal à la cible est **perdant**, le RTP attendu passe de 97 % à 96,05 % pour une cible de 1,01x, 96,52 % à 2x, 96,90 % à 10x, 96,99 % à 100x (`TEST-REPORT.md` EC-10).
