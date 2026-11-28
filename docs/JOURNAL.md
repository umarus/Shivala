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

## 2026-11-28 — Koffi — tâches J1-K1, J1-K2, J1-K3

**Fait.** Tout est dans `packages/fairness/` et `docs/FAIRNESS.md` ; rien d'autre n'est modifié.

- **J1-K1.** `computeCrashPoint(seed, publicSalt, houseEdgeBps, maxMultiplierCents)` (résultat en centièmes entiers), `crashPointFromDraw`, `roundHmac`, `drawFromHmac`, `drawFromSeed`, `seedHash`, `houseEdgeToBps`, `verifyRound`, `verifyChainLink`. Après le HMAC, le calcul est en **entiers exacts** (`BigInt`) : `q = ⌊(10 000 − houseEdgeBps) × 2^52 ÷ (100 × (2^52 − n))⌋`, puis plancher 100, puis plafond. Description normative pas à pas : `FAIRNESS.md` §6. Vecteurs figés : `vectors/crash-point-from-draw.json` (34 cas), `vectors/crash-point.json` (42 cas), `vectors/chain.json` (chaîne de 12 graines de test), exportés par le paquet avec leurs types et validateurs.
- **Node et navigateur.** Interface `HashProvider` à deux implémentations identiques octet pour octet : `pureHashProvider` (SHA-256 en TypeScript, sans dépendance, défaut partout) et `nodeHashProvider` (`node:crypto`), ce dernier dans le point d'entrée séparé `@shivala/fairness/node`. `src/node.ts` est le seul fichier qui importe `node:crypto`. Détail : README du paquet.
- **J1-K2.** `buildSeedChain(originSeed, length, { checkpointInterval?, hash? })` → `SeedChain` (`seedAt`, `seedHashAt`, `seeds()`, `commitment`), points de reprise tous les `ceil(sqrt(N))` indices, jamais N graines en mémoire, non sérialisable (`toJSON()` ne rend que des informations publiques). `generateOriginSeed()`. Outil `npm run verify-round -w @shivala/fairness -- …`. `docs/FAIRNESS.md`, avec le chiffre de R-5 (**3,96 %** des manches à 1,00x). **Proposition : `seedChainLength` = 10 000 000** (environ 8 ans au rythme moyen de 1,25 million de manches par an ; 5,6 s de fabrication ; environ 100 Ko en mémoire) : `FAIRNESS.md` §8.
- **J1-K3.** `multiplierAt`, `multiplierCentsAt(elapsedMs, growthRatePerMs, rounding = 'floor')`, `elapsedMsToReach`. R-3 appliquée par défaut (arrondi inférieur au centième), règle laissée en paramètre (`'floor' | 'nearest' | 'ceil'`).

**Vérifié** (exécuté depuis la racine de ma copie de travail, le 2026-11-28).

- `npm run typecheck` : réussite. `npm test` : réussite, 18 fichiers, 159 tests (dont 150 dans `packages/fairness`, 9 fichiers). `npm run lint` : réussite, aucune erreur ni avertissement.
- Vecteurs figés : passent ; recalculés par un programme Python séparé (`hashlib`, `hmac`, entiers natifs), résultats identiques.
- 100 000 graines pseudo-aléatoires (générateur à graine fixe) : résultat toujours entier, ≥ 100 et ≤ plafond ; identique avec les deux fournisseurs de hachage.
- 1 000 000 de tirages : « point d'arrêt ≥ 2,00x » observé **0,485864** (attendu 0,485 ± 0,002) ; manches à 1,00x **3,9483 %** (attendu 3,9604 %) ; plafond 1 000,00x atteint 0,0921 % (attendu 0,097 %). Durée de ce test : environ 4,7 s.
- Chaîne de 10 000 graines : `sha256(graine[i]) = graine[i-1]` pour tout i ; accès par indice identique au parcours.
- Outil de vérification sur la manche 8 de `vectors/chain.json` : « chaîne valide », 24,51x, code de sortie 0 ; avec le dernier caractère de la graine altéré : « CHAÎNE INVALIDE », code de sortie 1.
- Courbe : 2x à 11 552 ms, 10x à 38 376 ms, 100x à 76 753 ms (± 1 ms) ; `multiplierAt(0)` = 1 ; croissante ; aller-retour exact pour chaque centième de 1,00x à 1 000,00x.
- `git status` propre après `npm test` ; les tests n'écrivent aucun fichier.

**Non vérifié.**

- Exécution dans un navigateur réel : le code n'utilise que `BigInt`, `Uint8Array`, `TextEncoder` (et `crypto.getRandomValues` pour `generateOriginSeed`), mais aucun navigateur n'a été lancé. À faire avec J4-I5.
- `Math.exp` n'est pas garanti identique au dernier bit entre moteurs JavaScript : la courbe du client peut différer d'un centième à une frontière. Sans effet sur les gains (seul le serveur compte).

**En suspens.**

- Mon calcul du point d'arrêt n'emploie aucun nombre à virgule. Une implémentation naïve en double précision de la formule de SPEC §4 donne un centième faux pour certains tirages proches d'une frontière (310 sur les 199 800 tirages de frontière testés ; exemple dans `FAIRNESS.md` §6.3). À l'attention de Seydou (J1-S1) : six de ces cas sont dans `crash-point-from-draw.json`.
- Le calcul du gain (R-3, arrondi inférieur au franc) n'est pas dans ce paquet : CONVENTIONS §4 le veut en un seul endroit, dans le service de mises.
- `buildSeedChain` est synchrone (5,6 s pour 10 millions de graines) : en J2, le moteur devra la lancer au démarrage, hors de la boucle des manches.

**Demandes aux autres.**

- À Awa : le `.gitignore` racine contient le motif `seed-chain*`, qui exclut aussi un fichier source nommé `seed-chain.ts` — le nom donné en exemple par CONVENTIONS §3. J'ai nommé le mien `hash-chain.ts` et le vecteur `chain.json`. Proposition : restreindre le motif (par exemple `*.seed`, `seed-chain*.bin`, `seed-chain*.txt`) ou corriger l'exemple.
- À Awa (J1-A1) : la bibliothèque attend la marge en **points de base entiers** (`houseEdgeBps`, 300) et le plafond en **centièmes entiers** (`maxMultiplierCents`). Si `game_config` garde `houseEdge` = 0,03, la conversion est `houseEdgeToBps` (refuse une marge qui n'est pas un nombre entier de points de base). À confirmer dans le contrat ; la fiche J1-K1 écrivait `computeCrashPoint(seed, publicSalt, houseEdge, maxMultiplier)` sans préciser les unités.
- À Awa : confirmer les précisions que SPEC §4 ne donne pas et que j'ai dû fixer (`FAIRNESS.md` §6.2) : la clé du HMAC est les 32 octets de la graine (pas le texte hexadécimal) ; SHA-256 du chaînage porte sur ces 32 octets ; le sel est encodé en UTF-8 tel que publié, jamais décodé ; les « 52 premiers bits » sont les 13 premiers caractères hexadécimaux, poids fort en tête.
- À Seydou (J1-S1, J1-S3) : API et vecteurs dans le README du paquet. Les vecteurs se chargent par `@shivala/fairness/vectors/<fichier>.json`. Pour une chaîne jetable : `buildSeedChain(generateOriginSeed(), n)` puis `for (const { seed } of chain.seeds())`.
- À Inès (J4-I5) : importer `@shivala/fairness` uniquement, jamais `@shivala/fairness/node`.

**Questions pour le décideur produit.** Aucune nouvelle. R-10 (sel public) reste ouverte et `FAIRNESS.md` §8 l'attend. Décisions du 2026-11-28 appliquées : R-5 (3,96 %), R-3 (arrondi inférieur, par défaut), R-1 (pour information).
