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

Tenu par Awa. **Mis à jour le 2026-12-04, soir (entrée « Awa — J6-A1 », en bas du journal) : réponses du propriétaire sur le dossier du back-office (D-113 à D-117) ; Q-28 à Q-31 et Q-33 à Q-37 closes, Q-32 retirée ; une question nouvelle, Q-38.** État précédent : mis à jour le 2026-12-04 (entrée « Awa — conception du back-office et du multi-opérateurs ») : décision du propriétaire sur le back-office (D-099, Q-12 remplacée) ; dix questions nouvelles, Q-28 à Q-37. État antérieur : mis à jour le 2026-12-02 à l'ouverture du jalon 3 (entrée « Awa — J3-A0 ») : une question nouvelle, Q-27. État antérieur : **mis à jour le 2026-12-01 à la clôture du jalon 2 (entrée « Awa — J2-A2 », en bas du journal) : une question nouvelle, Q-26 ; compléments à Q-5, Q-23, Q-25, aux paramètres et à la ligne « Portefeuille ». Aucune question n'a reçu de réponse depuis le 2026-11-28 au soir. La recommandation de l'équipe pour chaque question ouverte est reprise, à jour, dans la note de jalon 2 de cette entrée.** État précédent : mis à jour le 2026-11-30 à la relecture de la vague 1 du jalon 2 (entrée « Awa — relecture de la vague 1 de J2 », en bas du journal) : une question nouvelle, Q-25 ; compléments à Q-5, Q-19 et Q-24.** État précédent, à l'ouverture du jalon 2 : décisions de clôture du jalon 1 (entrée « Awa — J1-A3 ») puis décisions du soir sur Q-20 et Q-21 (entrée « Awa — J2-A1 », en bas du journal). Les réponses sont dans `DECISIONS.md` ; le texte des questions reste dans les entrées d'origine, inchangé. **La recommandation de l'équipe pour chaque question ouverte est dans la note de jalon de l'entrée J1-A2 et, pour les questions nouvelles, dans les entrées J1-A3 et J2-A1.**

**Numérotation.** Deux entrées écrites en parallèle ont employé le numéro Q-16 : Awa (J1-A2) pour les renvois à ajouter dans `SPEC.md`, Seydou (J1-S2) pour les manches invalidées. Le décideur a répondu sous la numérotation de Seydou. Dans cet index, **Q-16 = manches invalidées** (close), **Q-17 = emplacement après un refus** (close), et la question des renvois dans `SPEC.md` devient **Q-18**. Les entrées d'origine ne sont pas réécrites.

**Closes.**

| N° | Réponse du décideur produit (2026-11-28) | Décision |
| --- | --- | --- |
| R-1 | Au multiplicateur maximal, les mises encore actives sont encaissées d'office | D-019 |
| R-2 | Cible automatique gagnée si le point d'arrêt est supérieur ou égal à la cible | D-020 |
| R-3 | Multiplicateur arrondi à l'inférieur à deux décimales ; gain arrondi à l'inférieur au franc | D-021 |
| R-4 | Manche à 1,00x : toutes les mises perdues ; cible automatique minimale 1,01x | D-022 |
| R-5 | Formule conservée ; 3,96 % de manches à 1,00x | D-023 |
| R-6 | Une seconde connexion remplace la première, qui est évincée | D-024 |
| R-7 | `SETTLED` dès que les crédits sont enregistrés dans `wallet_tx` | D-025 |
| R-11 | La cible de 50 ms se mesure jusqu'à la décision du moteur | D-026 |
| Q-1 | Le moteur horodate un encaissement | D-013 |
| Q-2 | Awa écrit `packages/protocol/src/shared/` et `src/internal/` | D-016 |
| Q-4 | Identité et montants immuables ; statut et essais évoluent, tracés | D-027 |
| Q-8 | Messages hors SPEC §5 proposés par Yao dans `PROTOCOL.md`, validés par Awa. **Validation faite le 2026-11-28 : les huit messages sont acceptés** | D-029, D-044 |
| Q-9 | Configuration transmise par le service de mises ; position tenue dans Redis et recoupée avec `rounds` | D-030 |
| Q-10 | Exposition d'une mise : le plus petit de trois montants | D-031 |
| Q-11 | Encaissement d'office au gain maximal : exactement le plafond | D-032 |
| Q-12 | Back-office hors périmètre ; configuration par insertion contrôlée. **Remplacée le 2026-12-04 : le back-office entre dans le périmètre** (ligne « Back-office » ci-dessous) | D-033, remplacée par D-099 |
| Q-14 (publication) | Marge et multiplicateur maximal d'une manche publiés dans `round.betting` avant l'ouverture des mises ; valeur publiée = valeur du tirage ; changement applicable seulement à une manche pas encore ouverte | D-039 |
| Q-14 (reste) | **Décision du 2026-11-28 au soir.** Tout changement de la marge ou du multiplicateur maximal est soumis à un préavis de 24 heures imposé par la machine : annoncé publiquement, appliqué au plus tôt 24 heures après | D-055 |
| Q-15 | **Décision du 2026-11-28 au soir.** `WALLET-API.md` est transmis ce jour à l'équipe du portefeuille Bet360. Ses réponses, P-3 en tête, sont attendues d'elle (ligne « Portefeuille » ci-dessous) | D-057 |
| Q-16 (Seydou) | **Décision du 2026-11-28 au soir.** Les manches invalidées sont inscrites dans un journal public consultable par les joueurs (manche, motif, graine révélée) | D-056 |
| Q-17 | **Décision du 2026-11-28 au soir.** Une mise refusée ou annulée ne garde pas son emplacement ; le joueur peut remiser aussitôt dans le même emplacement de la même manche, tant que les mises sont ouvertes | D-054 |
| Q-20 | **Décision du 2026-11-28 au soir.** Un gain dont le crédit est refusé par le portefeuille est versé par le service client de Bet360 sous 24 heures ; le système produit pour lui une alerte immédiate et un état consultable de ces gains en attente | D-066 |
| Q-21 (Seydou, EC-45) | **Décision du 2026-11-28 au soir.** Le préavis de 24 heures s'étend à `maxPayoutPerBet`, `maxBet` et `maxRoundExposure` : à tout réglage qui permettrait d'obtenir le même effet qu'un changement de marge ou de multiplicateur maximal | D-063 |
| Intégration Bet360 (sans numéro de question ; touche Q-13 et la ligne « Portefeuille ») | **Décision du 2026-12-02.** « simuler un contrat d'intégration avec un compte Jon Do qui à 5 000 000 de FCFA dans son compte pour ne pas que cela soit un point bloquant ». L'équipe simule le côté Bet360, en développement seulement : plateforme simulée, jeton de session simulé, compte de démonstration Jon Do | D-096, D-097, D-098 ; `INTEGRATION-SIMULEE.md` |
| Back-office (sans numéro de question ; remplace Q-12) | **Décision du 2026-12-04.** « il faut les back-offices maintenant ». Exploitation par Bet360 **et** des opérateurs tiers (plateforme multi-opérateurs, cloisonnée) ; les quatre modules dans la première version : suivi en direct et exposition, réglages et limites, rapports et finance, joueurs et service client. Dossier de conception : `BACKOFFICE.md`, à valider ; questions Q-28 à Q-37 | D-099 (remplace D-033) |
| Q-28 | **Décision du 2026-12-04** (recommandation validée en bloc) : manches communes, dans une salle partagée par tous les opérateurs | D-102, D-113, D-117 |
| Q-29 | **Décision du 2026-12-04** (en bloc) : plateforme centrale exploitée par Bet360 | D-103, D-113 |
| Q-30 | **Décision du 2026-12-04**, mot pour mot : « pour les devises : XOF, euro, dollars ». Pas de XAF pour l'instant ; EUR et USD ont des centimes ; aucune conversion d'argent ; consolidation seulement indicative | D-113, D-114, D-115 |
| Q-31 | **Décision du 2026-12-04** (en bloc) : comptes propres, code à usage unique obligatoire pour tous | D-110, D-113 |
| Q-32 | **Retirée le 2026-12-04**, mot pour mot : « oublie les exigences réglementaires ». Aucune fonctionnalité réglementaire dans cette version ; exports génériques (CSV) seulement | D-113, D-116 |
| Q-33 | **Décision du 2026-12-04** (en bloc) : pourcentage du GGR mensuel positif, report des mois négatifs ; la V1 produit le relevé | D-117 |
| Q-34 | **Décision du 2026-12-04** (en bloc) : Bet360 plateforme et Bet360 opérateur (`bet360-ci`) séparés ; au moins deux super-administrateurs | D-117 |
| Q-35 | **Décision du 2026-12-04** (en bloc) : préavis contractuel de 30 jours aux opérateurs avant un changement de marge ou de multiplicateur maximal ; 24 heures restent le minimum machine | D-117 |
| Q-36 | **Décision du 2026-12-04** (en bloc) : fil public commun à la salle, pseudos masqués, sans nom d'opérateur, devise de chaque montant | D-117 |
| Q-37 | **Décision du 2026-12-04** (en bloc) : Inès construit `apps/backoffice`, Yao `services/backoffice-api` et le lanceur. `TEAM.md` reste à compléter par le propriétaire | D-112, D-113 |

**Ouvertes.**

| N° | Sujet | Bloque | Détail |
| --- | --- | --- | --- |
| Paramètres | `minBet`, `maxBet`, `maxPayoutPerBet`, `maxMultiplierCents`, `maxRoundExposure`, `requestsPerSecondLimit`, pic de joueurs, bonus et freebets. Confirmés « non décidés » le 2026-11-28 (D-038) : l'équipe continue avec les valeurs de test. **Complément (clôture du jalon 2, D-086) :** le **pic de joueurs** est le premier à donner — il décide si le moteur doit étaler ses encaissements automatiques (jusqu'à 75 ms de retard mesurés pour une demande manuelle quand 10 000 mises ont la même cible) | Mise en ligne ; J5-S4 pour le pic | `GAME-RULES.md` §5.2 |
| R-8 | Pseudo masqué du flux public : format et source | J3-M1 | `GAME-RULES.md` §6.3 |
| R-9 | Contenu des « limites » de `session/validate` | Mise en ligne | `GAME-RULES.md` §6.3 |
| R-10 | Sel public : quel événement, annoncé par qui et quand. **Complément (EC-12) :** quelle preuve datée que la première empreinte de la chaîne a été publiée avant que le sel soit connu ? *Proposition de l'équipe : publier l'empreinte initiale et désigner à l'avance un bloc Bitcoin futur par sa hauteur, sur un support public daté que Bet360 ne peut pas modifier après coup ; le sel est l'empreinte de ce bloc, en hexadécimal minuscule (forme : D-041).* Le choix du support et du délai revient au décideur | Mise en ligne | `GAME-RULES.md` §6.3 ; `TEST-REPORT.md` EC-12 |
| Q-3 | Documentation du portefeuille réel et interlocuteur technique | Mise en ligne | Entrée du jalon 0 |
| Q-5 | Déploiement, relecture humaine du code d'argent, test d'intrusion, coffre de secrets : qui et quand. **Complément (relecture de la vague 1) :** qui détient le compte d'administration de PostgreSQL et le rôle propriétaire des tables (D-075) — ce sont eux qui peuvent retirer les garde-fous ; la liste « à faire vérifier par un humain avant mise en ligne » est tenue dans le journal. **Complément (clôture du jalon 2) :** la liste à jour, avec les fichiers à lire en priorité, est dans l'entrée « Awa — J2-A2 » ; s'y ajoute un besoin daté : **une personne et une machine qui a Docker**, pour exécuter une fois la suite d'intégration sur PostgreSQL 17 — critère que l'équipe ne peut pas tenir seule et qui bloque la clôture du jalon 3 (D-089) | J5-A1 | Entrée du jalon 0 ; entrée « Awa — relecture de la vague 1 de J2 » |
| Q-6 (reste) | Seuils de détection ; ce que Bet360 fait d'un signalement. Le propriétaire (Mariam) et le principe du signalement seul sont actés (D-028) | J3-M3 (clôture) | Entrée du jalon 0 |
| Q-7 | Nom du jeu, langue de l'écran, animaux des paliers, arrivée du designer | J4-I3, J4-I4 | Entrée du jalon 0 |
| Q-13 | Jeton de session Bet360 : format, durée, expiration, renouvellement (= P-4 de `WALLET-API.md`). **Levée par simulation le 2026-12-02, à confirmer par Bet360** (D-096) : l'équipe a fixé, à titre provisoire, un jeton simulé (signé, 5 minutes, vérifié une fois à l'ouverture, un jeton neuf à chaque connexion, connexion gardée à l'expiration). La question reste **ouverte pour Bet360** : ce qu'il faut lui demander est dans `INTEGRATION-SIMULEE.md` §A.2 et §C.1 | **Plus J3-Y1.** La mise en ligne | Entrée du jalon 0 ; entrée « Awa — intégration simulée » du 2026-12-02 |
| Portefeuille (attendu de l'équipe du portefeuille Bet360, pas du décideur) | Réponses aux douze questions de `WALLET-API.md` (P-1 à P-12), transmis le 2026-11-28. **P-3 d'abord** : un débit annulé puis reçu en retard peut-il encore être appliqué ? Puis P-4 (jeton), P-1 et P-2 (limites, bonus et freebets). **Version : la `1.0.0-draft.2` a été remise au décideur pour transmission à cette équipe** (D-069) ; elle compte quatorze questions (P-13 et P-14 ajoutées). **Complément (clôture du jalon 2) :** le défaut que P-3 doit écarter est maintenant chiffré par un essai du testeur (EC-21) : si le portefeuille applique un débit arrivé après son annulation, le joueur perd sa mise (5 000 F dans l'essai) pour une mise qui n'existe pas, et le jeu ne le voit pas. **Aucune réponse reçue à ce jour** **Complément (2026-12-02, D-098) :** en attendant, le simulateur répond à titre provisoire — P-1 : `limits` vide, limites appliquées par le portefeuille ; P-2 : un seul solde, ni bonus ni freebet ; P-3 : un débit annulé n'est jamais appliqué (D-051) — chaque réponse étant un réglage. **Aucune ne vaut réponse de Bet360 ; EC-21 reste ouvert** | J3-Y1 (P-4) ; **mise en ligne (P-3)** ; rien en J2 (D-057) | `WALLET-API.md` §10 ; D-051, D-057 |
| Q-18 (posée sous le numéro Q-16 dans l'entrée J1-A2) | `SPEC.md` n'est modifié par aucun agent. Des renvois y manquent : §4 → `FAIRNESS.md` §6 pour le calcul exact (D-040, EC-17) ; §5 → `PROTOCOL.md` pour les champs ajoutés à `round.betting` (D-039) et les huit messages supplémentaires (D-044) ; §6 → `WALLET-API.md` (`playerId` dans `rollback`, D-048) ; **et, depuis le 2026-11-28 au soir :** §7 → unicité de l'emplacement parmi les mises non annulées (D-054), colonnes ajoutées à `rounds` (D-037, D-039, D-056) ; §3 → exception de la décision `MAX_MULTIPLIER` (D-062) ; §1 → `bet.cancel` sans `requestId` (D-062). Le décideur veut-il les ajouter ? | Rien ; lisibilité pour un relecteur extérieur | Entrées J1-A2 et J1-A3 |
| Q-19 | **Toujours ouverte : le décideur ne l'a pas tranchée le 2026-11-28 au soir.** Faut-il limiter la **fréquence** des changements des paramètres soumis au préavis (cinq clés depuis D-063) ? Le préavis de 24 heures (D-055) rend un changement visible, mais un opérateur qui connaît les graines peut encore viser, un jour à l'avance, la manche qui se jouera à l'instant d'entrée en vigueur. *Recommandation : au plus un changement par paramètre et par période de sept jours, imposé par la machine comme le préavis*. **Complément (D-071) :** l'équipe a plafonné à quatre le nombre de changements annoncés et pas encore en vigueur par paramètre, pour que le calendrier publié soit toujours complet ; ce plafond ne limite pas la fréquence et ne répond pas à la question | Mise en ligne | Entrée J1-A3 ; D-055 |
| Q-22 | Le principe de D-063 (« tout réglage qui permettrait d'obtenir le même effet ») couvre-t-il aussi `minBet` (le relever jusqu'à `maxBet` écarte les joueurs), `bettingDurationMs` (réduite à presque rien, personne ne mise) et `slotsPerPlayer` ? L'équipe n'a lié que les trois clés nommées. *Recommandation : oui pour `minBet` et `bettingDurationMs` ; `slotsPerPlayer` ne se change pas en exploitation* | Mise en ligne | Entrée J2-A1 ; D-063 |
| Q-23 | Gain dont le crédit est refusé (D-066) : par quel **canal** le service client reçoit-il l'alerte et consulte-t-il l'état ; **qui inscrit** le versement une fois fait ; le **joueur** est-il prévenu, et par qui ? *Recommandation : un canal déjà suivi par le service client et une adresse de secours ; inscription par le responsable du service client, par la procédure de `RUNBOOK.md` ; message au joueur par le service client*. **Complément (clôture du jalon 2) :** le comportement du jeu est vérifié par le testeur (crédit refusé jamais rejoué, alertes, état des gains dus) et la procédure est écrite (`RUNBOOK.md` §4) ; il ne manque que cette réponse pour qu'elle atteigne quelqu'un | Mise en ligne | Entrée J2-A1 ; D-066 |
| Q-24 | Faut-il une **preuve du préavis opposable à l'opérateur lui-même** (annonce signée, chaînée, ou horodatée par un tiers) ? Aujourd'hui l'instant d'annonce est attesté par la base de l'opérateur (EC-46). **Complément (D-071, D-077) :** le plafond par manche est soumis au préavis mais n'est publié avec aucune manche, et un joueur ne peut pas vérifier qu'il est appliqué ; le rendre vérifiable demanderait de publier l'exposition reçue par chaque manche. *Recommandation : ne pas la publier (elle renseignerait sur les mises des autres joueurs) et le dire dans les règles, ce qui est fait.* *Recommandation : la traiter avec R-10, même mécanisme d'horodatage public* | Mise en ligne | Entrée J2-A1 ; D-069 |
| Q-25 | **Demande complémentaire à transmettre à l'équipe du portefeuille Bet360** (D-076, EC-50 a) : que chaque refus et chaque rejet répètent le `txId` de la requête, et que chaque réponse `OK` répète le montant. Sans cela, un refus renvoyé à la mauvaise mise laisserait un joueur débité d'une mise refusée jusqu'au rapprochement quotidien. *Recommandation : la transmettre maintenant, avec les questions déjà remises, sans attendre la version `draft.3` du contrat ; à défaut d'accord, le jeu enverra une annulation de sûreté après chaque débit refusé (un appel de plus par refus)*. **Complément (clôture du jalon 2, D-081) :** l'annulation de sûreté est **en place** depuis le 2026-12-01 ; le joueur de l'essai du testeur (6 000 F) retrouve son solde. Elle répare sans détecter. À ajouter à la demande : que la réponse à une annulation dise si un mouvement a réellement été annulé. La sûreté n'est retirée que sur une réponse écrite de l'équipe du portefeuille | Mise en ligne | Entrée « Awa — relecture de la vague 1 de J2 » ; D-076 |
| Q-26 | **Que dit-on du taux de retour aux joueurs ?** Le jeu rend 97 % à une mise à cible automatique (mesuré). Un encaissement **manuel** rend un peu moins — 96,52 % mesuré à 2,00x — parce qu'une demande n'est acceptée que si la manche va strictement au-delà et que le multiplicateur est arrondi à l'inférieur (règles de la spécification, pas un défaut). Le texte montré aux joueurs peut-il dire « 97 % » sans précision ? *Recommandation : écrire « 97 % pour une mise à encaissement automatique ; un encaissement manuel rend en moyenne légèrement moins », et faire valider la phrase par le responsable conformité de Bet360* | Mise en ligne (texte des règles) | Entrée « Awa — J2-A2 » ; `TEST-REPORT.md` §10 ; `GAME-RULES.md` §6.2 |
| Q-27 | **Quand on arrête volontairement le moteur (mise à jour, maintenance), que devient la manche en cours ?** Aujourd'hui elle est invalidée et remboursée, et inscrite au journal public des manches invalidées (D-056 règle 3). Chaque mise à jour du moteur coûterait donc une manche annulée aux joueurs et une ligne de plus dans ce journal. *Recommandation : un arrêt volontaire attend la fin de la manche en cours, n'en ouvre pas de nouvelle, puis passe la main ; seule une panne invalide une manche. L'arrêt immédiat reste possible en urgence, et il est inscrit comme aujourd'hui* | Avant la première mise à jour en exploitation ; idéalement avant J3-K2 | Entrée « Awa — J3-A0 » ; D-094 point 8 |
| Q-38 | **Le « kit de conformité » du portefeuille d'un opérateur est-il retiré lui aussi ?** Ce n'était pas une exigence d'un régulateur, mais l'essai technique du portefeuille d'un opérateur tiers contre `WALLET-API.md` (signature, idempotence, débit tardif P-3). Retiré pour l'instant avec le réglementaire (D-116). *Recommandation : le garder, sous le nom « recette technique du portefeuille », dès qu'un premier opérateur tiers est en vue* | Rien en J6 ; l'embarquement du premier opérateur tiers | `DECISIONS.md` D-116, `BACKOFFICE.md` §8.4 |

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

## 2026-11-28 — Awa — J1-A1 (types transverses, contrats internes) et décisions du décideur produit

**Décisions du décideur produit (Oumarou Sabaly, 2026-11-28).**

1. Toutes les propositions formulées pour les questions ouvertes sont validées en bloc : chaque proposition devient une décision. En particulier Q-1 (le moteur horodate un encaissement) et Q-2 / D-016 (Awa est autorisée à écrire `packages/protocol/src/shared/` et `src/internal/`).
2. R-1 : au multiplicateur maximal, les mises encore actives sont encaissées d'office (le joueur gagne).
3. R-6 : une seconde connexion du même compte remplace la première (l'ancienne est évincée).
4. R-5 : la formule est conservée ; le chiffre exact est 3,96 % de manches à 1,00x (`SPEC.md` est déjà corrigé).
5. Paramètres chiffrés (mise minimale et maximale, gain maximal, multiplicateur maximal, plafond par manche) : toujours non décidés ; l'équipe continue avec les valeurs de test. Bloquants pour la mise en ligne seulement.

Inscrites au registre : D-013 et D-016 confirmées ; D-019 à D-033 et D-038 ajoutées. Les questions qui ne portaient **aucune proposition** n'ont pas pu être validées et restent ouvertes : R-8, R-9, R-10, Q-3, Q-5, Q-7, Q-13, et, dans Q-6, les seuils et la suite donnée à un signalement (voir l'index en tête du journal).

**À Yao.** L'autorisation d'écrire `packages/protocol/src/shared/` et `src/internal/` a été donnée par le décideur produit ; elle remplace l'accord que je t'avais demandé à l'entrée précédente. J'ai touché, hors de ces deux dossiers et dans ton paquet : `package.json` (dépendance `valibot`), `src/index.ts` (deux lignes d'export) et `README.md` (une section délimitée, « Types transverses et contrats internes »). Rien d'autre. Ce que J1-Y1 doit importer est dans cette section.

**Fait.**

- `packages/protocol/src/shared/` : types de base et schémas (`AmountXof`, `MultiplierCents`, identifiants, `Slot`, heures, graine et empreinte) ; énumérations (`RoundState`, `BetStatus`, `WalletTxType`, `CashoutKind`, `RoundVoidReason`, `Currency`) ; codes d'erreur stables et leurs sous-ensembles par opération ; tables de transitions des manches et des mises, sous forme de données ; dérivation des `txId` (`deriveTxId`) ; seize clés typées de `game_config` avec leur schéma, l'instantané transmis au moteur et `TEST_GAME_CONFIG` (valeurs de test, fictives) ; fonction `validate`.
- `packages/protocol/src/internal/` : dix événements moteur → mises, quatre événements mises → moteur, la commande passerelle → moteur, l'API HTTP interne passerelle → mises (trois routes), l'état public de la manche et le curseur de chaîne (clés Redis), l'enveloppe de diffusion, les noms des canaux, la dérivation des identifiants d'événements, un catalogue des messages et un exemple valide par message.
- Bibliothèque de schémas : Valibot 1.x (D-018), ajoutée à `@shivala/protocol` (`package-lock.json` modifié en conséquence).
- Décisions techniques : D-034 (`txId`), D-035 (fermeture des mises : le moteur a le dernier mot), D-036 (demande d'encaissement par flux Redis), D-037 (manche invalidée sans cinquième état) ; D-014 et D-017 confirmées.
- Documentation : `DECISIONS.md`, `GAME-RULES.md` (§3 transitions, §5 clés, §6.2 règles tranchées, §6.3 questions ouvertes), `ARCHITECTURE.md` (§3, §4, §5, nouveau §8 « Contrats internes »), `PLAN.md` (mentions « Décision prise », §10), `CONVENTIONS.md` (§2, §3, §4, §5), `CHANGELOG.md`, `packages/protocol/README.md`.

**Vérifié** (exécuté depuis la racine de ma copie de travail, branche `j1/awa-contracts`, le 2026-11-28).

- `npm run typecheck` : réussite (racine et dix espaces de travail).
- `npm test` : réussite, 17 fichiers, 207 tests (dont 8 fichiers et 198 tests pour `@shivala/protocol`).
- `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm run build` : réussite.
- Critères de J1-A1 : chaque schéma accepte son exemple et refuse des exemples invalides (`contracts.test.ts` et tests de `shared/`) ; un test parcourt les schémas et prouve qu'aucun message émis avant `CRASHED` n'a de champ pouvant porter le point d'arrêt ou la graine (`secrecy.test.ts`) ; `ARCHITECTURE.md` §3 n'a plus de mention « à figer en J1-A1 » ; D-013, D-014 et D-016 ne sont plus « Proposée ».

**Non vérifié.**

- Rien n'a tourné contre un vrai Redis : les flux, clés et canaux sont des contrats, pas encore du code de service. La tenue de la cible de 50 ms avec une demande d'encaissement qui passe par un flux Redis (D-036) **n'est pas mesurée** ; elle le sera en J2-K3 et J5-S4.
- Le poids réel de Valibot dans le lot du navigateur n'est pas mesuré (J4-I1, `npm run size`).
- Mes tests n'ont pas été lancés avec le code des autres branches de la vague 1 (fairness, db, tests, simulation), que je n'ai pas lues.

**En suspens.**

- J1-Y1 (Yao) et J1-M1 (Mariam) peuvent démarrer : ce qu'ils importent est listé dans `packages/protocol/README.md`.
- Consommation du flux du moteur par un service de mises répliqué : un seul lecteur actif, ou tolérance au désordre par la table des transitions. À choisir par Mariam en J2-M4, puis à consigner dans `ARCHITECTURE.md` §8.2.
- Authentification entre services internes (passerelle → mises) : à fixer en J3 (Yao et Mariam).
- Procédure de reprise quand le curseur de chaîne est absent ou incohérent : `RUNBOOK.md` (J5-K1).
- `package-lock.json` : toute autre branche de la vague 1 qui ajoute une dépendance créera un conflit de fusion sur ce fichier ; il se résout en relançant `npm install` après fusion.

**Demandes aux autres.**

- À Yao (J1-Y1) : ajouter `export * from './client/index.js';` à `src/index.ts` sans retirer les deux exports existants ; proposer les messages hors SPEC §5, dont le refus d'un encaissement (`betId`, `requestId`, `CashoutRejectionCode`) et l'éviction d'une session (`SESSION_REPLACED`, R-6) ; fixer la forme des multiplicateurs dans les messages client (les contrats internes sont en centièmes entiers).
- À Mariam (J1-M1, J2-M1) : ajouter `valibot@^1.5.0` à `@shivala/wallet-connector` ; utiliser `deriveTxId` ; prévoir dans `rounds` un marqueur de manche invalidée (D-037) et l'unicité de `chain_index` (D-030) ; proposer la valeur de `creditAlertAfterMs` en J2-M4.
- À Koffi (J1-K2, J1-K3, J2) : `chainIndex` est défini ici comme le rang de consommation, strictement croissant d'une manche à la suivante ; la correspondance avec l'ordre de génération de la chaîne t'appartient. R-3 est tranchée : arrondi à l'inférieur à deux décimales. Le moteur n'émet jamais un refus `CASHOUT_TOO_LATE` avant d'avoir lui-même constaté l'arrêt de la manche.
- À Seydou (J1-S2) : `INTERNAL_MESSAGE_CATALOG` donne, pour chaque message durable, son schéma et s'il révèle le résultat ; la part des manches à 1,00x se compare désormais à 3,96 % (D-023).

**Questions pour le décideur produit.**

Aucune question nouvelle. Trois points portés à sa connaissance, qui découlent des règles validées et ne demandent une réponse que s'ils ne conviennent pas :

- **Encaissement manuel à 1,00x.** Avec l'arrondi à l'inférieur (R-3), une demande reçue pendant les 166 premières millisecondes de la course est décidée à 1,00x : le joueur récupère sa mise, sans gain.
- **Marge de fermeture des mises.** Pendant les 200 dernières millisecondes de `BETTING` (`betIntakeGuardMs`, valeur technique de départ, réglable jusqu'à 0), le service de mises n'engage plus de débit et répond « mises fermées », pour éviter des débits aussitôt annulés. Le compte à rebours affiché au joueur est donc en pratique raccourci d'autant.
- **Manche suivante et service de mises.** Conséquence de R-7 : une nouvelle manche ne s'ouvre que lorsque le service de mises a confirmé l'enregistrement des résultats de la précédente. Un portefeuille lent n'arrête pas le jeu ; une panne du service de mises ou de la base, si.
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
## 2026-11-28 — Mariam — tâche J1-M2

**Fait.**

- Outil de migration choisi et installé dans `db/` : `postgres-migrations` 5.3.0 (version figée), derrière une surcouche `db/src/` : `database-url.ts` (lecture et validation de `DATABASE_URL`, valeur jamais affichée), `migration-status.ts` (règles pures : nommage `NNNN_nom.sql`, numérotation sans trou, comparaison fichiers / registre), `migrator.ts` (`applyMigrations`, `readMigrationStatus`), `cli.ts`.
- Commandes `npm run migrate -w @shivala/db` et `npm run migrate:status -w @shivala/db`. Elles compilent `db/` puis lancent `dist/cli.js` ; elles lisent `.env` à la racine s'il existe (`node --env-file-if-exists`), l'environnement l'emporte.
- Migration de contrôle `db/migrations/0001_migration-control.sql` : vérifie que la base est en UTF8 et pose un commentaire sur le registre. **Aucune table métier** (J2-M1).
- Règle « une migration appliquée n'est jamais modifiée » écrite dans `db/README.md` et vérifiée par la machine (empreinte par fichier ; `migrate` refuse, `migrate:status` sort en erreur). `db/README.md` réécrit.
- Dépendance ajoutée : `postgres-migrations@5.3.0` dans `@shivala/db` (`package-lock.json` modifié en conséquence ; apporte `sql-template-strings`).

**Vérifié** (exécuté le 2026-11-28).

- Depuis la racine : `npm run typecheck` réussite ; `npm test` réussite, 13 fichiers, 40 tests (dont 30 nouveaux dans `db/`) ; `npm run lint` réussite, aucune erreur ni avertissement.
- **Contre un vrai PostgreSQL, mais pas celui du critère.** Docker n'est pas disponible dans mon environnement : `npm run dev:infra` n'a pas été lancé. J'ai utilisé le PostgreSQL **16.15** déjà installé sur la machine, démarré dans un dossier temporaire puis arrêté et supprimé. Sur cette base : `migrate:status` avant (2 en attente) ; `migrate` (applique le registre n° 0 et `0001_migration-control.sql`) ; `migrate` une seconde fois (« Nothing to do: the database is up to date. ») ; `migrate:status` (2 appliquées, 0 en attente, 0 en conflit). Codes de sortie 0.
- À la main, sur une seconde base et un dossier de migrations jetable, via l'API compilée : deux lancements simultanés (un seul applique, l'autre ne fait rien) ; migration en échec (ni table ni ligne de registre laissées) ; fichier appliqué modifié puis fichier appliqué supprimé (refus de `applyMigrations`, état `MODIFIED` / `MISSING FILE`). `DATABASE_URL` absente : sortie 2 ; serveur injoignable : sortie 1.

**Non vérifié.**

- Le critère tel qu'écrit (« sur l'infrastructure locale `npm run dev:infra` ») : pas exécuté sur l'image `postgres:17-alpine`. À refaire par quelqu'un qui dispose de Docker.
- L'authentification par mot de passe : la base temporaire était en mode `trust`.
- Les vérifications manuelles ci-dessus ne sont pas des tests automatisés : elles attendent `npm run test:integration` (J2-A1).

**En suspens.**

- J2-M1 (tables métier) attend J1-A1 et Q-4. J1-M1 attend J1-A1.
- Limite : le verrou de migration attend sans limite de durée (comportement de la bibliothèque).
- La bibliothèque n'a plus de publication depuis 2021 : risque assumé et borné, voir la décision ci-dessous.

**Demandes aux autres.**

- À Awa — compléter **D-005** dans `DECISIONS.md` avec le texte suivant :
  - **Contexte.** D-005 laisse à J1-M2 le choix de l'outil de migration. Besoins : SQL lisible et relisible par un humain, pilote `pg`, aucun ORM, et une règle « une migration appliquée n'est jamais modifiée » garantie par la machine.
  - **Choix.** `postgres-migrations` 5.3.0, version figée, derrière une surcouche de `db/src/` (commandes `migrate` et `migrate:status`, lecture de `DATABASE_URL`, nommage strict `NNNN_nom.sql`, refus si un fichier appliqué a été modifié ou supprimé). Avance seule, pas de migration « down ».
  - **Raison.** C'est l'outil le plus petit qui réunit fichiers SQL bruts, transaction par migration incluant le registre, verrou consultatif et contrôle d'empreinte. `node-pg-migrate` 9.0.0 n'a pas de contrôle d'empreinte ; Postgrator 8.0.1 n'a ni verrou ni transaction englobant le registre ; un outil maison aurait dû réécrire et prouver ces garanties. Risque assumé : bibliothèque sans publication depuis 2021, mais courte, isolée derrière `db/src/migrator.ts` et remplaçable sans toucher aux fichiers SQL.
- À Awa (J2-A1) : `applyMigrations({ connectionString, directory? })` est exporté par `@shivala/db` pour appliquer les migrations sur la base de test. `db/` n'a demandé aucun changement à la racine. Une entrée `CHANGELOG.md` pour l'outil de migration est à ta main.
- À Awa, pour information : la migration de contrôle exige une base en UTF8 (cas de l'image Docker par défaut). À retirer par une nouvelle migration si ce n'est pas souhaité.

**Questions pour le décideur produit.** Aucune nouvelle.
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
---

## 2026-11-28 — Awa — suites de la vague 1 de J1 (décisions, écarts EC, structure)

Session intermédiaire, avant la clôture J1-A2. Branche `j1/awa-closing`. Je n'ai lu ni modifié les travaux en cours de Yao (J1-Y1), de Mariam (J1-M1) et de Seydou (raccord de comparaison).

**Décision du décideur produit (Oumarou Sabaly, 2026-11-28).** Suite à l'écart EC-11 et à la question Q-14 de Seydou : la marge (`houseEdgeBps`) et le multiplicateur maximal (`maxMultiplierCents`) applicables à une manche sont publiés dans `round.betting` avant l'ouverture des mises, pour être inclus dans la vérification du joueur. Inscrite : **D-039**. Conséquences écrites : un changement ne s'applique qu'à une manche pas encore ouverte ; la valeur publiée est celle du tirage ; les deux valeurs sont archivées avec la manche.

**Fait.**

- `DECISIONS.md` : D-039 (produit) ; D-040 (calcul exact du tirage, `FAIRNESS.md` §6 normatif, unités) ; D-041 (bornes, casse de la graine, forme du sel) ; D-042 (`tools/simulation → tests`, ordre de compilation) ; D-043 (longueur de la chaîne : 10 000 000) ; D-005 complétée (outil de migration, texte de Mariam ; base en UTF8 confirmée) ; D-009 précisée (unité).
- Contrats (`packages/protocol/src/shared/`, `src/internal/`) : la clé `houseEdge` (0,03) de `game_config` devient **`houseEdgeBps` (300)** ; `PublicRoundSnapshot` porte `houseEdgeBps` et `maxMultiplierCents`, obligatoires, dans ses quatre variantes ; nouveaux `houseEdgeBpsSchema`, `maxMultiplierCentsSchema`, `roundDrawParametersSchema`, `publicSaltSchema`, `MAX_HOUSE_EDGE_BPS`, `MIN_MAX_MULTIPLIER_CENTS`. `engine.round_opened` ne change pas de forme (il portait déjà `config`). Tests ajoutés (198 → 212 dans `@shivala/protocol`).
- Structure : `tests` avant `tools/simulation` dans `workspaces` ; graphe et ordre de compilation écrits dans `ARCHITECTURE.md` §5.8.
- `GAME-RULES.md` (§2, §4, §5, §6.2, §6.3), `ARCHITECTURE.md` (§4, §5.6, §5.8, §8), `PLAN.md` (fiches J1-K1, J1-Y1, J1-M2, J1-S3, J2-M1, J2-K1, J4-I5, §10), `CHANGELOG.md`, index de ce journal.

**Réponse aux écarts de `TEST-REPORT.md` §4** (le rapport appartient à Seydou : je ne l'ai pas modifié ; à lui d'y reporter ces renvois).

| Écart | Réponse | Renvoi |
| --- | --- | --- |
| EC-01 Clé HMAC | Fermé : 32 octets décodés de la graine | D-040, `FAIRNESS.md` §6.2 étape 1 |
| EC-02 Empreinte de chaînage | Fermé : SHA-256 des mêmes 32 octets, hexadécimal minuscule | D-040, D-041 |
| EC-03 Sel, message du HMAC | Fermé : texte encodé en UTF-8, jamais décodé | D-040, `FAIRNESS.md` §6.2 étape 2 |
| EC-04 Forme du sel | Fermé : 1 à 256 caractères ASCII imprimables sans espace, octet pour octet ; sel vide refusé | D-041 |
| EC-05 Représentation de la marge | Fermé : entier en points de base, `houseEdgeBps` ; plus aucun nombre à virgule dans la configuration | D-040 |
| EC-06 Arithmétique | Fermé sur la règle : entiers exacts, une division entière, plancher puis plafond. **Preuve par exécution en attente** (comparaison en échec, voir « Vérifié ») | D-040 |
| EC-07 Unité du plafond | Fermé : centièmes entiers, `maxMultiplierCents` | D-040 |
| EC-08 Bornes | Fermé : `houseEdgeBps` de 0 à 9 999 ; plafond ≥ 100 pour le calcul, ≥ 101 en configuration ; erreur hors bornes | D-041 |
| EC-09 Casse de la graine | Fermé : minuscules partout dans le système ; un outil de saisie peut accepter des majuscules | D-041 |
| EC-10 Égalité cible / point d'arrêt | Fermé depuis J1-A1 : l'égalité est gagnante | D-020 |
| EC-11 Paramètres du tirage non publiés | Fermé par le décideur produit. Reste le préavis d'un changement : Q-14 (reste), index | D-039 |
| EC-12 Ordre de publication du sel | **Ouvert, produit** : joint à R-10, avec une proposition | Index, R-10 |
| EC-13 Portée de la probabilité | Information prise ; le plafond est traité par R-1 | D-019 |
| EC-14 Première manche | Ouvert, **attribué à Koffi** : à écrire dans `FAIRNESS.md` | Demandes ci-dessous |
| EC-15 Documents désaccordés sur R-5 | Fermé : `GAME-RULES.md` §4 et §6.2 et l'index portent 3,96 % depuis J1-A1 ; R-5 est close | D-023 |
| EC-16 Ordre de compilation | Fermé | D-042 |

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- `npm run typecheck` : réussite (racine et dix espaces de travail).
- `npm test` : 35 fichiers, 524 tests : 518 réussis, 2 ignorés, **4 échecs**, tous dans `tests/src/fairness/comparison.test.ts` (déjà en échec avant mes changements : le raccord passe la marge en fraction à `computeCrashPoint`, qui attend des points de base ; correction en cours chez Seydou). Aucun autre test n'échoue.
- `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm run build` : réussite.
- Clone neuf du commit (`git clone`, `npm ci`) : `npm run build`, `npm run typecheck` et `npm run lint` réussissent ; `npm test` donne le même résultat (les 4 mêmes échecs). Dans ce clone, après suppression de tous les `dist/`, chaque espace de travail compilé seul (`tsc -p tsconfig.build.json`) dans l'ordre du tableau `workspaces` réussit : l'ordre suffit, sans le contournement du script du simulateur.
- `.gitignore` : `git check-ignore` confirme que `seed-chain.ts` n'est plus ignoré (`tools/simulation/src/seed-chain.ts` est suivi) et que `*.seed`, `seed-chain*.json` le sont toujours.

**Non vérifié.**

- **L'identité des deux implémentations du tirage n'est pas prouvée par l'exécution** tant que la comparaison échoue. D-040 fixe la règle sur la foi des deux descriptions écrites ; je n'ai pas relu ligne à ligne `packages/fairness/src/` ni l'oracle (relecture prévue en J1-A2).
- Les mesures citées dans D-005 (comparaison des outils de migration) et D-043 (durée et mémoire de la chaîne) sont celles de Mariam et de Koffi ; je ne les ai pas refaites.
- Aucun service ne consomme encore les contrats modifiés ; je n'ai pas vu `src/client/` de Yao : un nom que j'exporte peut y exister déjà (voir demandes).
- `npm run migrate` sur l'image PostgreSQL 17 : toujours pas exécuté (Docker).

**En suspens.**

- J1-A2 : relecture des tâches, comparaison verte, version 0.1.0.
- Le script `build` de `tools/simulation` compile encore `tests` lui-même : inutile désormais, sans danger.

**Demandes aux autres.**

- **À Yao (J1-Y1).** (1) `round.betting` porte `houseEdgeBps` et `maxMultiplierCents` (entiers, D-039) : réutilise `roundDrawParametersSchema` ou ses deux schémas. `state.sync` aussi (la passerelle les lit dans `PublicRoundSnapshot`), ainsi que chaque manche de l'historique. (2) Noms nouvellement exportés par `shared/` : `houseEdgeBpsSchema`, `HouseEdgeBps`, `maxMultiplierCentsSchema`, `MaxMultiplierCents`, `roundDrawParametersSchema`, `RoundDrawParameters`, `publicSaltSchema`, `PublicSalt`, `PUBLIC_SALT_PATTERN`, `MAX_HOUSE_EDGE_BPS`, `MIN_MAX_MULTIPLIER_CENTS` : si `src/client/` en définit un du même nom, l'export `*` de `src/index.ts` entrera en conflit à la fusion ; garde les miens. (3) Si un message publie le sel, son schéma est `publicSaltSchema`. (4) La section « Types transverses » de `packages/protocol/README.md` ne cite pas ces ajouts : je ne l'ai pas touchée cette fois, je la mettrai à jour en J1-A2.
- **À Koffi.** (1) Tes précisions de SPEC §4 et tes unités sont confirmées : D-040 ; `FAIRNESS.md` §6 est le texte normatif. (2) `seedChainLength` = 10 000 000 : accepté, D-043. (3) À corriger dans `FAIRNESS.md` : le §10 dit R-2 et R-4 ouvertes, elles sont tranchées (D-020, D-022) ; dire où le joueur lit la marge et le multiplicateur maximal de sa manche (`round.betting`, D-039) et qu'une manche ancienne se vérifie avec ses propres valeurs ; dire que la première manche se vérifie contre l'empreinte initiale publiée avant le lancement (EC-14) ; reporter la forme du sel (D-041) au §8. (4) J2-K1 : tirer avec `config.houseEdgeBps` et `config.maxMultiplierCents` de la manche, sans conversion, et refuser au chargement un sel qui ne satisfait pas `publicSaltSchema`. (5) `.gitignore` est corrigé : `seed-chain.ts` est de nouveau un nom utilisable.
- **À Mariam.** (1) D-005 est complétée avec ton texte ; l'exigence UTF8 de `0001_migration-control.sql` est confirmée, on la garde. J'y ai ajouté une limite d'usage : une migration ne se lance pas au démarrage d'un service (le verrou attend sans limite). (2) J2-M1 : la clé de `game_config` est `houseEdgeBps` (entier, 300), plus `houseEdge` ; `rounds` archive `houseEdgeBps` et `maxMultiplierCents` de chaque manche, lus dans `engine.round_opened.config` (D-039) ; le classement (`collation`) est à ta main s'il touche une contrainte d'unicité. (3) Rejouer `migrate` deux fois sur `postgres:17-alpine` dès que Docker est disponible. (4) L'entrée `CHANGELOG.md` de l'outil de migration est faite.
- **À Seydou.** (1) Réponses aux écarts : tableau ci-dessus, à reporter dans `TEST-REPORT.md` §4 ; son §3 dit encore R-2 « non tranchée » (elle l'est : D-020). (2) Raccord de comparaison : `computeCrashPoint` reçoit `houseEdgeBps` entier (D-040) ; convertis de ton côté, ne demande pas à Koffi une signature en fraction. (3) Domaine (D-041) : l'oracle accepte le sel vide et des marges qui ne sont pas un nombre entier de points de base ; ces entrées sont hors domaine, la comparaison ne doit porter que sur le domaine, et l'oracle peut les refuser. (4) D-042 : `tools/simulation → tests` est autorisé ; `tests/` ne doit jamais importer `tools/simulation` ; tu peux retirer la compilation de `tests` du script `build` du simulateur. (5) J1-S2 : vérifier de l'extérieur que `round.betting` porte les deux paramètres et qu'ils égalent ceux de `engine.round_opened.config`.

**Questions pour le décideur produit.** Aucun numéro nouveau. Deux points ajoutés à l'index, tous deux bloquants pour la mise en ligne seulement :

- **Q-14 (reste) — Préavis d'un changement de marge ou de multiplicateur maximal.** D-039 les fait publier avant chaque manche ; faut-il en plus annoncer un changement à l'avance, et combien de temps ? Sans préavis, la vérification reste exacte, mais l'opérateur peut modifier un paramètre juste avant une manche dont il connaît la graine.
- **R-10, complément (EC-12) — Preuve datée.** En plus de « quel événement fixe le sel », il faut décider comment prouver que la première empreinte de la chaîne a été publiée avant que le sel soit connu. Proposition dans l'index.

Rappel : les paramètres chiffrés (D-038), R-8, R-9, Q-3, Q-5, Q-6 (seuils), Q-7 et Q-13 restent ouverts, inchangés.


---

## 2026-11-28 — Seydou — tâche J1-S1 (comparaison exécutée) et J1-S3 (simulation avec les deux sources)

**Fait.**

- Raccord `tests/src/fairness/fairness-adapter.ts` réécrit pour l'API réelle de `@shivala/fairness` (marge en points de base, `crashPointFromDraw`, `verifyChainLink`, `verifyRound`, `buildSeedChain`) ; import statique, plus aucun test ignoré. Lecture des trois fichiers de vecteurs de Koffi dans `tests/src/fairness/vectors.ts`.
- `tests/src/fairness/comparison.test.ts` : 21 tests. **L'oracle (`reference.ts`) et mes 62 vecteurs n'ont pas été modifiés ; aucun fichier de `packages/fairness/` n'a été modifié.**
- Simulateur : source `fairness` branchée ; option `--cross-check` (chaque manche calculée par les deux sources, désaccords affichés avec la graine, code de sortie 1).
- `docs/TEST-REPORT.md` : résultats (§2.4, §3), état des 16 écarts (§4.3), 4 nouveaux écarts (§4.4), matrice (T-2 prouvé).

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28, Node 22).

- `npm run typecheck` : réussite. `npm run lint` : réussite, aucune erreur ni avertissement. `npm run build` : réussite.
- `npm test` : 35 fichiers, **528 tests réussis, 0 échoué, 0 ignoré**.
- Comparaison : **0 écart**. 62 vecteurs de l'oracle contre le code de Koffi ; 88 vecteurs figés de Koffi recalculés par l'oracle ; 1 000 000 de graines ; 120 000 cas à paramètres variés ; 2 397 600 tirages autour des 799 200 frontières de centième (8 marges) ; 435 pièges à flottants ; 140 000 tirages extrêmes sur toutes les marges ; 360 000 plus grands et plus petits tirages ; 1 240 000 tirages aléatoires ; chaînage 10 000 graines ; `verifyRound` 30 000 manches ; `buildSeedChain` 5 000 graines.
- Le chiffre de `FAIRNESS.md` §6.3 (310 erreurs du calcul flottant sur 199 800 tirages de frontière) est reproduit à l'unité.
- Sensibilité (essai non committé) : avec un calcul en flottants à la place de celui de Koffi, les tests sur entrées aléatoires réussissent et les cinq tests de tirages limites échouent. Les tirages limites sont donc bien ce qui rend T-2 probant.
- Simulation, 1 000 000 de manches, chaîne `j1-s3-report` : sources `reference` et `fairness` identiques champ pour champ, et **0 désaccord manche pour manche** (`--cross-check`). RTP 97,007 % à 1,01x ; 96,913 % à 2x ; 96,962 % à 10x ; 96,290 % à 100x ; 3,953 % de manches à 1,00x. Seconde chaîne (`j1-s1-comparison-2`) : 0 désaccord, les quatre intervalles contiennent 97 %.
- Hors `npm test` : `python3 tests/vectors/cross_check.py` 62/62 ; programme de `FAIRNESS.md` §5.2 exécuté sous Node sur 74 cas, 0 écart ; `verify-round` conforme à `FAIRNESS.md` §5.1 (codes 0, 1, 2).

**Non vérifié.**

- J1-S2 : non commencée (hors de cette session). La mise en œuvre de D-039 (EC-11) n'est donc pas vérifiée.
- Simulation de 10 millions de manches (J5-S1). Programme de `FAIRNESS.md` §5.2 dans un navigateur réel. `nodeHashProvider`. Courbe du multiplicateur (J1-K3) et chaîne de 10 millions de graines : non comparées.

**En suspens.**

- Écarts ouverts : EC-04 (forme exacte du sel publié, avec R-10), EC-11 (tranché par le décideur produit le 2026-11-28, décision D-039 en cours d'inscription : marge et multiplicateur maximal publiés dans `round.betting` ; à vérifier en J1-S2), EC-12 (ordre de publication du sel, R-10), EC-16 (ordre de compilation). Clos : EC-01 à EC-03, EC-05 à EC-10, EC-13 à EC-15. Détail : `TEST-REPORT.md` §4.3.

**Demandes aux autres.**

- À Awa : EC-17 — SPEC §4 n'a pas changé et `DECISIONS.md` n'enregistre pas les choix d'encodage et d'arithmétique ; enregistrer que `FAIRNESS.md` §6 est l'arithmétique de référence, ou y renvoyer depuis SPEC §4. EC-18 — publier dans `round.betting` les **entiers** utilisés par le calcul (`houseEdgeBps`, `maxMultiplierCents`), pas la fraction `houseEdge` de la configuration. EC-16 toujours ouvert.
- À Koffi : EC-19 — `FAIRNESS.md` §2 et §5 à aligner sur D-039, §10 sur D-020 et D-022. EC-20 — `verifyRound` sans point d'arrêt annoncé et `verify-round` sans `--crash-point` concluent « manche vérifiée » sur le seul chaînage ; proposer un libellé distinct. Aucun défaut de calcul trouvé.

**Questions pour le décideur produit.** Aucune nouvelle.
## 2026-11-28 — Mariam — tâche J1-M1

**Fait.**

- Contrat de l'API portefeuille dans `services/wallet-connector/src/contract/`, exporté par `@shivala/wallet-connector` :
  - `schemas.ts` : requêtes et réponses des cinq appels de SPEC §6 (Valibot, objets stricts, aucun champ facultatif), construites sur les schémas partagés (`txIdSchema`, `amountXofSchema`, `balanceXofSchema`, `playerIdSchema`, `roundIdSchema`, `betIdSchema`, `currencySchema`) ; rien n'est dupliqué. Les requêtes d'argent refusent un `txId` qui n'est pas celui de `deriveTxId` pour la mise.
  - `codes.ts` : refus métier par appel (`INSUFFICIENT_FUNDS` et `PLAYER_BLOCKED` repris du protocole ; propres au portefeuille : `PLAYER_NOT_FOUND`, `SESSION_INVALID`, `SESSION_EXPIRED`, `DEBIT_NOT_FOUND`, `DEBIT_ROLLED_BACK`, `DEBIT_ALREADY_CREDITED`) et requêtes rejetées (`INVALID_REQUEST` 400, `INVALID_SIGNATURE` / `REQUEST_EXPIRED` / `REPLAYED_REQUEST` 401, `TX_ID_CONFLICT` 409).
  - `client.ts` : interface `WalletClient` (`validateSession`, `getBalance`, `debit`, `credit`, `rollback`) ; résultat discriminé sur `outcome` : `OK`, `REFUSED`, `ERROR`, `UNKNOWN`. `UNKNOWN` (délai dépassé, coupure, 5xx, réponse illisible) n'est ni un succès ni un échec.
  - `signature.ts` : HMAC-SHA256 ; en-têtes `X-Game-Key-Id`, `X-Game-Timestamp`, `X-Game-Nonce`, `X-Game-Signature` ; texte signé de sept lignes (version, clé, horodatage, nonce, méthode, cible, SHA-256 du corps) ; fenêtre de 30 s ; `signWalletRequest`, `verifyWalletSignature` (temps constant, heure injectée), `generateWalletNonce`.
  - `api.ts` : catalogue `WALLET_CALLS`, délais de départ (`session/validate` 2 000 ms, `balance` 1 000, `debit` 1 500, `credit` 3 000, `rollback` 3 000), `buildBalancePath`. `examples.ts` : un exemple par requête et par réponse.
- `docs/WALLET-API.md` : document autonome à remettre à l'équipe portefeuille Bet360 (appels, exemples, codes, idempotence, signature, délais, 12 questions P-1 à P-12).
- `services/wallet-connector/README.md` mis à jour. Dépendances ajoutées à `@shivala/wallet-connector` : `valibot@^1.5.0` et `@shivala/protocol` (`*`) ; `package-lock.json` modifié mécaniquement (npm y a aussi reporté l'entrée `bin` déjà présente dans `packages/fairness/package.json`).
- **Ni client HTTP ni portefeuille simulé** : jalon 2 (J2-M2).

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28).

- `npm run typecheck` : réussite. `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm test -w @shivala/wallet-connector` : 5 fichiers, 88 tests, tous réussis. Critères de la fiche : un test par appel (exemple valide ; champ inconnu, champ manquant, montant invalide, code étranger refusés) ; tous les blocs JSON de `WALLET-API.md` validés contre les schémas, plus le texte à signer, les codes, les délais et les en-têtes du document comparés au code ; signature : même requête + même clé → même signature, chaque octet du corps modifié un à un → refus. Clé de test tirée au hasard à chaque exécution, jamais écrite.
- `npm test` (racine) : 39 fichiers, 597 tests : 591 réussis, 2 ignorés, **4 en échec, tous dans `tests/src/fairness/comparison.test.ts`** (raccord fairness / oracle, déjà en échec avant mon travail et hors de mes dossiers). Aucun autre échec.
- `npm run build -w @shivala/protocol -w @shivala/wallet-connector` : réussite.

**Non vérifié.**

- Aucun échange réel : le contrat n'a été confronté ni au portefeuille Bet360 ni à un serveur HTTP. La signature n'a été vérifiée que par le code qui la produit (pas d'implémentation tierce).

**En suspens.**

- Les règles qui dépendent de P-1 (limites, R-9), P-2 (bonus, freebets), P-3 (annulation d'un débit inconnu) et P-4 (jeton, Q-13) ne sont ni codées ni tranchées. `limits` est un objet transporté sans être lu ; `DEBIT_NOT_FOUND` est réservé pour `rollback` sans que la réponse du portefeuille soit décidée. Le portefeuille simulé de J2-M2 devra choisir un comportement pour P-3 : à décider avec Awa avant de le coder, et à rendre configurable.
- Mémoire des nonces (`REPLAYED_REQUEST`) : côté serveur, donc dans le portefeuille simulé (J2-M2).

**Demandes aux autres.**

- À Awa — relire les précisions apportées à SPEC §6 (liste dans `WALLET-API.md` §11) : (1) un refus métier est une réponse `200` avec `outcome: 'REFUSED'`, comme dans l'API interne des mises ; (2) champ `balance` dans les réponses de `debit`, `credit`, `rollback` ; (3) `POST /rollback` porte `txId` = `<betId>:rollback` **et** `originalTxId` = `<betId>:debit` (SPEC §6 ne cite que le `txId` du débit ; D-034 me laissait la forme) ; (4) codes propres au portefeuille ; (5) signature HMAC retenue, TLS mutuel en complément possible.
- À Awa — point d'attention : les réponses du portefeuille sont validées en objets stricts (CONVENTIONS §3). Si le portefeuille réel ajoute un champ, une réponse `OK` devient `UNKNOWN` et un crédit serait rejoué sans fin. À trancher avant l'intégration réelle (tolérer les champs inconnus venant de l'extérieur ?).
- À Awa — entrée `CHANGELOG.md` pour le contrat portefeuille `1.0.0-draft.1` ; reporter P-1 à P-12 dans l'index des questions si utile. Aucun type partagé ne manquait dans `packages/protocol`.
- À Awa et Yao — `PLAYER_NOT_FOUND` (refus de débit) et les refus de `session/validate` n'ont pas de code côté joueur ; la correspondance (`PLAYER_BLOCKED`, `UNAUTHENTICATED`, `INTERNAL_ERROR` ?) est à fixer en J2-M3 / J3-Y1.
- À Seydou (J1-S2) : exemples dans `WALLET_API_EXAMPLES`, catalogue dans `WALLET_CALLS`.

**Questions pour le décideur produit.**

- **Q-15 — Remise de `WALLET-API.md`.** Le document est prêt à être transmis à l'équipe du portefeuille Bet360, avec ses 12 questions (§10). Qui le leur remet, et à qui (voir Q-3) ? Les réponses à P-1 (limites), P-2 (bonus et freebets) et P-3 (annulation d'un débit inconnu) conditionnent des règles d'argent ; P-4 (jeton) bloque J3-Y1.

---

## 2026-11-28 — Yao — tâche J1-Y1

**Fait.**

- `packages/protocol/src/client/` : schémas Valibot et types (unions discriminées sur `type`) des messages client ↔ serveur ; `parseClientMessage` / `parseServerMessage` (valeur typée ou `ProtocolParseError`, sans exception) ; `PROTOCOL_VERSION = 1` ; catalogues et exemples exportés. Les schémas partagés d'Awa sont réutilisés, aucun n'est redéfini. `src/index.ts` : une ligne d'export ajoutée, celles d'Awa intactes.
- `docs/PROTOCOL.md` : transport, règles communes, version et compatibilité, puis chaque message (sens, moment, champs, exemple JSON). Les ajouts hors SPEC §5 sont dans une section distincte (§6), marqués « à valider par Awa ».
- Messages de SPEC §5 : `round.betting`, `round.started`, `round.crashed`, `feed.bet`, `feed.cashout`, `bet.place`, `bet.cancel`, `bet.cashout`, `bet.accepted`, `bet.rejected`, `bet.cashed`, `state.sync`.
- Ajouts proposés (D-029) : `bet.cancelled`, `bet.cancel_rejected`, `bet.cashout_rejected`, `round.voided`, `sync.heartbeat`, `error`, `session.replaced` (R-6, D-024 ; fermeture WebSocket 4001), `history.rounds`.
- **D-039 appliquée** : `round.betting` porte `houseEdgeBps` et `maxMultiplierCents`, publiés avant l'ouverture des mises (ajout à SPEC §5 décidé par le produit, suite à EC-11) ; je les ai aussi mis dans la manche de `state.sync` et dans `history.rounds`, pour qu'un joueur qui se connecte en cours de manche les ait également.
- **Forme des multiplicateurs côté client** : noms de SPEC §5 (`autoCashout`, `multiplier`, `crashPoint`), valeur en **entiers de centièmes**, comme en interne. Aucune conversion à la passerelle, aucun nombre à virgule sur le fil.
- **Règle de compatibilité** : objets stricts dans les deux sens ; tout changement d'un message augmente la version ; le serveur annonce `protocolVersion` dans `state.sync` ; client et services déployés ensemble.
- Secret : `secrecy.test.ts` parcourt les schémas des 13 messages qui peuvent partir avant `round.crashed` (liste relue des champs à toute profondeur, aucun nom évoquant l'arrêt ou la graine, refus d'un tel champ ajouté), et les formes `BETTING` / `RUNNING` de `state.sync`.

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28).

- `npm run typecheck` : réussite.
- `npm test` : 40 fichiers, 1 017 tests : 1 011 réussis, 2 ignorés, **4 échecs, tous dans `tests/src/fairness/comparison.test.ts`** (déjà en échec sur la branche avant mon travail, sans rapport avec le protocole ; je n'y ai pas touché). `npm test -w @shivala/protocol` : 13 fichiers, 705 tests, tous réussis.
- `npm run lint` : réussite, aucune erreur ni avertissement.
- `npm run build -w @shivala/protocol` : réussite.
- Critères de la fiche : un test par message (exemple accepté, chaque champ manquant refusé, champ inconnu refusé) ; tous les blocs JSON de `PROTOCOL.md` validés contre les schémas (le test a bien attrapé un exemple incomplet pendant l'écriture) ; `amount` refuse non-entier, zéro, négatif, valeur au-delà de `Number.MAX_SAFE_INTEGER` ; `slot` refuse autre chose que 1 ou 2 ; aucune source du paquet n'importe de module Node.

**Non vérifié.**

- Aucun message n'a circulé sur un vrai WebSocket ni dans un navigateur : la passerelle est en J3. « Fonctionne dans le navigateur » est établi par l'absence d'import Node, pas par une exécution dans un navigateur.
- D-039 n'est pas encore dans `DECISIONS.md` sur ma branche : je l'ai appliquée d'après la consigne reçue.

**En suspens.**

- Les ajouts du §6 de `PROTOCOL.md` attendent la validation d'Awa (J1-A2).
- Transmission du jeton de session à la connexion : non fixée, attend Q-13 (J3-Y1).
- `test-helpers.ts` (aides de test) n'est pas exclu de la compilation : il se retrouve dans `dist/` sans être exporté. Sans effet ; à exclure dans `tsconfig.build.json` si Awa le souhaite.

**Demandes aux autres.**

- À Awa — consigner **D-039** dans `DECISIONS.md` et l'entrée « Contrats » de `CHANGELOG.md` pour les messages client.
- À Awa — `PublicRoundSnapshot` (`src/internal/round-snapshot.ts`) ne porte ni la marge ni le multiplicateur maximal de la manche (seulement `configVersion`) : la passerelle ne peut pas construire `round` de `state.sync`. Demande : y ajouter `houseEdgeBps` et `maxMultiplierCents`, dans les quatre variantes.
- À Awa — un schéma partagé `houseEdgeBpsSchema` (entier de 0 à 9 999) manque dans `src/shared/` ; je l'ai défini dans `src/client/common.ts`. À déplacer si tu le veux transverse. Même remarque sur le lien entre `houseEdge` (0,03 dans `game_config`) et `houseEdgeBps` : le moteur doit convertir avec `houseEdgeToBps` avant de publier `round.betting`.
- À Awa — le client a besoin de paramètres configurables qu'aucun message ne porte : `growthRatePerMs` (animation de la courbe), `minBet`, `maxBet`, `maxPayoutPerBet` (panneaux de mise). Je ne les ai pas ajoutés de mon propre chef (hors liste D-029). Proposition : un objet de paramètres publics dans `state.sync` et, pour le coefficient, dans `round.betting`.
- À Awa — valider le choix des noms : j'ai gardé ceux de SPEC §5 (`crashPoint`, `multiplier`, `autoCashout`) avec une valeur en centièmes, alors que les contrats internes disent `crashPointCents`, `multiplierCents`, `autoCashoutCents`. L'autre choix (suffixe `Cents` partout) est un renommage simple tant que rien n'utilise le contrat.
- À Mariam (J3-M1) — `history.rounds` a besoin d'une source : dernières manches terminées avec `seedHash`, `seed`, `crashPoint`, `voided`, marge et multiplicateur maximal de la manche. Une route de l'API interne des mises conviendrait ; ces deux paramètres doivent donc être archivés avec la manche (J2-M1).
- À Mariam et Koffi — vous publiez les messages serveur → client déjà formés (`broadcastEnvelopeSchema(serverMessageSchema)`). `bet.cashout_rejected` / `CASHOUT_TOO_LATE` ne doit jamais partir avant que le moteur ait constaté l'arrêt.
- À Inès (J4) — `SERVER_MESSAGE_EXAMPLES`, `CLIENT_MESSAGE_EXAMPLES` et `STATE_SYNC_EXAMPLES` peuvent alimenter le serveur scripté. Après `session.replaced`, le client ne se reconnecte pas de lui-même.
- À Seydou (J1-S2) — `SERVER_MESSAGE_CATALOG` donne pour chaque message `inSpec` et `mayCarryOutcome` ; `CLIENT_MESSAGE_CATALOG` donne `movesMoney`.

**Questions pour le décideur produit.** Aucune nouvelle. R-8 (pseudo masqué) reste ouverte : `feed.bet` / `feed.cashout` ne bornent que la longueur du champ `player`. Q-13 (jeton de session) reste ouverte.

---

## 2026-11-28 — Awa — J1-A2 (relecture de clôture du jalon 1, hors résultat de J1-S2)

Branche `j1/awa-review`. J1-S2 (Seydou) se déroule en parallèle : je n'ai lu ni modifié `tests/` ni `TEST-REPORT.md` ; ses écarts seront traités à leur arrivée. **J1 n'est donc pas clos** : J1-S2 et J1-A2 restent « en cours ».

**Fait.**

- Relecture de chaque livrable du jalon 1 contre SPEC, les décisions, les conventions et le périmètre des dossiers (`git show --stat` de chaque commit : personne n'a écrit hors de ses dossiers, hormis `package-lock.json`, modifié mécaniquement). Verdicts ci-dessous.
- Dix décisions techniques, D-044 à D-053, et un complément à D-040 (`DECISIONS.md`).
- Contrats, dans mes deux dossiers de `packages/protocol` (commit séparé, tests compris) : `publicGameConfigSchema`, `PUBLIC_GAME_CONFIG_KEYS`, `toPublicGameConfig` (`src/shared/`) ; `PublicRoundSnapshot.publicConfig`, obligatoire dans les quatre variantes ; route `recentRounds` de l'API interne des mises, avec ses schémas et son exemple (`src/internal/`).
- Documents : `ARCHITECTURE.md` (état, §3, §4, §5.6, nouveau §5.9 « Frontière avec le portefeuille », §8.1, §8.7, nouveau §8.8 « Des contrats internes aux messages client »), `GAME-RULES.md` (§2, §3, §4, §5, §6.1, §6.3), `CONVENTIONS.md` (§1, §3, §8), `PLAN.md` (état des tâches de J1, corrections J1-CY1, J1-CM1, J1-CK1, tâches nouvelles J2-K4 et J2-Y1, dix fiches de J2 et huit de J3 et J4 complétées, §10), `CHANGELOG.md` (version 0.1.0 préparée), `packages/protocol/README.md` (vue d'ensemble), index des questions en tête de ce journal.

**Verdict par livrable.**

| Livrable | Auteur | Verdict | Motif |
| --- | --- | --- | --- |
| `packages/protocol/src/client/`, `PROTOCOL.md` (J1-Y1) | Yao | **Accepté avec réserves** | Les douze messages de SPEC §5 et les huit ajouts sont conformes, stricts, testés ; schémas partagés réutilisés ; D-039 appliquée. Réserves : (1) aucun message ne porte le coefficient de la courbe ni les limites de mise (D-046 : protocole version 2) ; (2) §6.4 promet un « `state.sync` suivant » qui n'arrive qu'à une reconnexion : un joueur resté connecté n'apprend ni son solde après un crédit ou un remboursement, ni le statut de ses mises après une invalidation ; (3) mentions « à valider par Awa » à retirer ; (4) `test-helpers.ts` se retrouve dans `dist/` ; (5) les paramètres du tirage sont redéfinis à partir de `GAME_CONFIG_VALUE_SCHEMAS` au lieu de `roundDrawParametersSchema` |
| `services/wallet-connector/src/contract/`, `WALLET-API.md` (J1-M1) | Mariam | **Accepté avec réserves** | Cinq appels, quatre issues bien distinctes (`UNKNOWN` n'est jamais un succès), `txId` dérivés et contrôlés à l'émission, signature en temps constant avec heure injectée, aucune clé dans le dépôt ; document autonome et honnête sur ce qu'il ne tranche pas. Réserves : (1) réponses strictes (D-049) ; (2) `rollback` ne nomme pas le joueur, donc `balance` est impossible à renseigner pour un débit inconnu (D-048) ; (3) rien n'empêche, dans le contrat, un débit d'être appliqué après son annulation (D-051) |
| `packages/fairness/` (J1-K1, J1-K2, J1-K3) | Koffi | **Accepté** | Calcul relu ligne à ligne contre `FAIRNESS.md` §6 et SPEC §4 : entiers exacts, ordre plancher puis plafond, 52 bits lus poids fort en tête ; chaîne à points de reprise, champs privés, rien de sérialisable ; aucune entrée/sortie hors de l'enveloppe de l'outil ; identité avec l'oracle de Seydou prouvée par l'exécution. Une réserve, sur l'outil : « manche vérifiée » sans point d'arrêt comparé (D-052, J2-K4) |
| `FAIRNESS.md` (J1-K2) | Koffi | **Accepté avec réserves** | Le §6, normatif, est exact et complet. Le reste du document est en retard sur D-039, D-020, D-022, D-040, D-041, D-043 (EC-19) : correction J1-CK1 |
| `db/` (J1-M2) | Mariam | **Accepté avec une réserve** | Outil, surcouche, règle « une migration appliquée n'est jamais modifiée » vérifiée par la machine, chaîne de connexion jamais affichée, aucune table métier. Réserve : le critère de la fiche (image PostgreSQL 17 du dépôt) n'a jamais été exécuté ; il devient le premier test de J2-A1 |
| `tests/`, `tools/simulation/` (J1-S1, J1-S3) | Seydou | Hors de ma relecture de code (indépendance du testeur) | Je constate seulement que ses tests passent chez moi et que `tests/` n'importe pas `tools/simulation` (D-042) |

Rien n'est renvoyé : aucune réserve n'invalide un livrable, toutes ont une tâche et un propriétaire.

**Réponses aux demandes.**

À Yao :

1. **Les huit messages hors SPEC §5 sont validés** tels qu'écrits (D-044).
2. **Noms.** Ta proposition est acceptée : noms de SPEC §5, valeurs en centièmes entiers, aucune conversion (D-045). Tout champ que SPEC §5 ne nomme pas porte son unité. Le risque de lecture (`autoCashout: 250` = 2,50x) est traité par le schéma et par deux exigences côté client (J4-I2, J4-I4).
3. **Paramètres que le client ne recevait pas.** Ils voyagent avec la manche, dans `publicConfig` : `growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet` (D-046). Le schéma partagé et l'instantané Redis sont faits ; à toi `round.betting` et `state.sync` (**J1-CY1**, protocole version 2).
4. **Source de `history.rounds`** : route `recentRounds` du service de mises, contrat écrit (D-047). `PublicRoundSnapshot` porte bien la marge et le multiplicateur maximal depuis la session précédente.
5. Nouveau, relevé à la relecture : qui construit quel message (D-053). `bet.accepted`, `bet.rejected`, `bet.cancelled`, `bet.cancel_rejected` sont construits par **la passerelle** à partir de la réponse HTTP du service de mises ; ils ne passent pas par la diffusion.

À Mariam :

1. **Précisions à SPEC §6 : validées** (refus métier en `200`, `balance` dans les réponses, `rollback` avec `txId` et `originalTxId`, codes propres au portefeuille, HMAC) : D-048. Une correction : **`rollback` porte aussi `playerId`**.
2. **Réponses strictes : tranché.** Les réponses du portefeuille ignorent un champ inconnu ; les champs attendus restent obligatoires ; une réponse `200` illisible sur un appel d'argent reste une issue inconnue **et lève une alerte dès la première fois** (D-049). Les requêtes restent strictes.
3. **Correspondance des refus** : table complète en D-050. `PLAYER_NOT_FOUND` sur un débit → `INTERNAL_ERROR` pour le joueur et alerte chez nous ; refus de `session/validate` → `UNAUTHENTICATED` (ou `PLAYER_BLOCKED`) ; aucun code nouveau côté joueur.
4. **Portefeuille simulé, annulation d'un débit inconnu** : `OK` sans mouvement par défaut, et un débit qui arrive ensuite avec ce `txId` est refusé `DEBIT_ROLLED_BACK` ; deux réglages pour simuler un portefeuille moins protecteur (D-051).
5. `CHANGELOG.md` : entrée du contrat `1.0.0-draft.1` faite. P-1 à P-12 sont rattachées à l'index par Q-15.

À Seydou :

- **EC-17.** D-040 enregistrait déjà que `FAIRNESS.md` §6 est normatif et listait les six choix. Je l'ai complétée : preuve par l'exécution constatée, portée du texte normatif, et demande au décideur d'un renvoi depuis SPEC §4 (Q-16), que nous ne pouvons pas écrire nous-mêmes.
- **EC-18.** Fermé par D-040 : plus de fraction dans la configuration ; la valeur publiée est l'entier du calcul. Reste une phrase périmée dans `FAIRNESS.md` §6.1 (J1-CK1).
- **EC-19.** Correction demandée à Koffi, point par point : J1-CK1.
- **EC-20.** Reproduit (marge 500, sans `--crash-point` : « manche vérifiée », 24,01x, code 0). Statué : D-052. Tâche J2-K4. `valid` garde son sens pour ne pas rompre ta comparaison.
- **EC-16.** Fermé depuis la session précédente (ordre de `workspaces`, graphe de `ARCHITECTURE.md` §5.8) ; ton tableau §4.3 le dit encore ouvert.
- **Attention, pour J1-S2 :** `PublicRoundSnapshot` exige désormais `publicConfig`, et l'API interne a une quatrième route. Un instantané écrit à la main dans tes tests échouera à l'intégration ; `ROUND_SNAPSHOT_EXAMPLES` est à jour.

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- Avant mes changements : `npm run typecheck`, `npm test` (44 fichiers, 1 136 tests), `npm run lint`, `npm run build` : réussite.
- Après : `npm run typecheck` réussite ; `npm test` réussite, **44 fichiers, 1 149 tests, 0 échec, 0 ignoré** (dont 732 dans `@shivala/protocol`) ; `npm run lint` réussite, aucune erreur ni avertissement ; `npm run build` réussite (code de sortie 0 pour les quatre).
- EC-20 reproduit avec `npm run verify-round -w @shivala/fairness` (commande et sortie : D-052).
- Périmètre des dossiers : `git show --stat` des commits de J1-Y1, J1-M1, J1-K1 à J1-K3, J1-M2, J1-S1, J1-S3.

**Non vérifié.**

- Je n'ai refait aucune mesure de Koffi (durée et mémoire de la chaîne, fréquences sur un million de tirages), de Mariam (migrations sur PostgreSQL 16.15) ni de Seydou (simulations) : je les cite.
- Ma relecture du calcul est une lecture ; la preuve de son exactitude reste la comparaison de Seydou, que je n'ai fait qu'exécuter.
- Les décisions D-049 à D-051 portent sur un portefeuille que personne n'a vu : elles valent pour le portefeuille simulé.
- Le changement de `PublicRoundSnapshot` n'a été confronté à aucun consommateur : il n'en existe pas encore.
- `README.md` de la racine décrit encore l'état du jalon 0 ; il n'était pas dans le périmètre de cette session.

**En suspens.**

- Clôture de J1 : écarts de J1-S2 ; réception de J1-CY1, J1-CM1, J1-CK1 ; publication de `0.1.0` (versions des paquets) ; mise à jour de `README.md` racine.
- `TEST-REPORT.md` §4.3 et §4.4 à mettre à jour par Seydou (EC-16 à EC-20).

**Demandes aux autres.**

*À faire avant de démarrer J2* (fiches complètes dans `PLAN.md` §4) :

- **Yao — J1-CY1.** `publicConfig` dans `round.betting` et dans les quatre formes de `round` de `state.sync`, protocole version 2 ; `PROTOCOL.md` aligné sur D-044 à D-047 et D-053 ; §6.4 corrigé ; `roundDrawParametersSchema.entries` ; `test-helpers.ts` hors de la compilation.
- **Mariam — J1-CM1.** Contrat `1.0.0-draft.2` : réponses tolérantes aux champs inconnus ; `playerId` dans `rollback` ; `DEBIT_ROLLED_BACK` parmi les refus de `debit` ; `WALLET-API.md` §2.1, §3.5, §6.1, P-3, P-11, §11.
- **Koffi — J1-CK1.** `FAIRNESS.md` : en-tête, §2, §5, §6.1, §8, §10 ; commentaire de `houseEdgeToBps`. Aucun changement de calcul ni de vecteur.

*À faire pendant J2* :

- **Koffi — J2-K4** (nouvelle) : verdict à trois valeurs, libellé et code de sortie de `verify-round` (D-052), avant J4-I5. **J2-K1, J2-K3** : publier `publicConfig` par `toPublicGameConfig` ; refuser au chargement un sel hors `publicSaltSchema`. **J2-K2** : prouver qu'aucun encaissement manuel n'obtient un multiplicateur supérieur au point d'arrêt.
- **Mariam — J2-M2** : client et simulateur conformes à D-049 et D-051, mémoire des nonces. **J2-M3, J2-M4** : table D-050 en données, alerte immédiate sur crédit refusé ou illisible, aucune réponse à une mise publiée sur la diffusion (D-053). **J2-M1** : `rounds` sert `recentRounds` ; statuts de `wallet_tx`. **Avec J2-A1** : migrations rejouées sur l'image PostgreSQL 17.
- **Yao — J2-Y1** (nouvelle) : proposition pour le solde et les statuts d'un joueur resté connecté, sans appel supplémentaire au portefeuille ; codes de fermeture WebSocket.
- **Seydou** : `TEST-REPORT.md` (EC-16 à EC-20) ; J2-S1 complétée (portefeuille qui ajoute un champ, réponse illisible, débit tardif).
- **Inès (J4)** : démarrer sur le protocole version 2 ; un seul module de conversion des centièmes ; cible affichée lue dans `bet.accepted` ; aucune valeur de `publicConfig` codée en dur.

**Questions pour le décideur produit.** Deux numéros nouveaux : Q-15 (posée par Mariam) et Q-16. Toutes sont reprises, avec une recommandation, dans la note ci-dessous.

### Note de jalon au décideur produit — jalon 1 (contrats et tirage)

**Ce que le jalon a produit.**

- Tous les contrats, écrits avant le code qui les utilisera : les messages entre l'écran du joueur et le serveur (vingt messages, `PROTOCOL.md`), les échanges entre nos services (`ARCHITECTURE.md` §8), et le contrat que nous proposons au portefeuille Bet360 (`WALLET-API.md`, transmissible dès que la correction J1-CM1 y est reportée).
- La bibliothèque de tirage : calcul du point d'arrêt, chaîne de graines, vérification d'une manche, courbe du multiplicateur ; le document destiné aux joueurs (`FAIRNESS.md`) ; un outil de vérification en ligne de commande.
- Une seconde implémentation du tirage, écrite par le testeur sans lire la première, et un simulateur de RTP.
- L'outil de migration de la base. Vos décisions du 2026-11-28, inscrites et appliquées (D-013 à D-039).
- **Aucun service ne tourne encore.** On ne peut pas jouer une manche : c'est l'objet du jalon 2.

**Ce qui est prouvé** (par des tests exécutés, 1 149 au total, tous réussis).

- Les deux implémentations du tirage donnent **exactement** le même résultat : aucun écart sur plus de 5,5 millions de comparaisons, y compris sur tous les cas limites où un calcul approché se trompe (`TEST-REPORT.md` §2.4).
- Le taux de retour mesuré sur deux fois un million de manches est conforme à 97 %, et la part des manches à 1,00x à 3,96 % (`TEST-REPORT.md` §3).
- Aucun message qui peut partir avant l'arrêt d'une manche n'a de champ capable de porter le point d'arrêt ou la graine, ni vers le joueur ni entre services.
- Chaque demande d'argent porte un identifiant qui la rend rejouable ; chaque message a un schéma qui refuse un montant non entier, nul ou négatif.
- Les exemples des deux documents de contrat sont valides contre le code.

**Ce qui ne l'est pas.**

- Tout ce qui demande un service en marche : le secret du point d'arrêt à l'exécution, l'absence de double mouvement d'argent, les pannes, la cible de 50 ms, la charge. Aucune de ces règles n'a encore de preuve (`TEST-REPORT.md` §1 : matrice presque vide, c'est normal à ce stade).
- La simulation de 10 millions de manches exigée avant la mise en ligne (2 millions faits).
- La vérification des contrats par le testeur (J1-S2), en cours : le jalon n'est pas clos tant qu'elle n'est pas rendue.
- Le contrat du portefeuille n'a été confronté à rien de réel : ni au portefeuille Bet360, ni à une signature calculée par un tiers.
- Rien n'a été exécuté dans un navigateur, ni sur l'image PostgreSQL 17 du projet.

**Trois points que vous devez connaître.**

1. **Un débit annulé puis reçu en retard.** Si le portefeuille tarde, le jeu refuse la mise et annule le débit. Si le portefeuille réel applique quand même ce débit plus tard, un joueur est prélevé pour une mise qui n'existe pas, et seul le rapprochement quotidien le révèle. Nous ne pouvons pas l'empêcher de notre côté : c'est une garantie à obtenir de l'équipe portefeuille (question P-3, D-051).
2. **« Manche vérifiée ».** L'outil actuel affiche ce mot même quand il n'a contrôlé que le chaînage. La règle est fixée (D-052) et la correction planifiée avant que la page publique existe.
3. **Solde affiché.** Dans le protocole actuel, un joueur resté connecté ne voit pas son solde bouger après un gain crédité ou un remboursement. Une proposition est demandée pendant le jalon 2 ; rien n'est perdu côté argent, c'est un défaut d'affichage.

**Questions à trancher, avec notre recommandation.**

*Avant de démarrer le jalon 2 :* aucune. Rien ne bloque.

*Pendant le jalon 2, parce que le jalon 3 en dépend :*

| Question | Recommandation |
| --- | --- |
| **Q-15 — Transmettre `WALLET-API.md`** à l'équipe du portefeuille Bet360 | **Dès que la correction J1-CM1 est intégrée** (version `1.0.0-draft.2` du contrat), sans attendre davantage, par vous ou par la personne que vous désignez, à leur responsable technique. C'est la seule action dont le délai ne dépend pas de nous. Demander en priorité les réponses à P-3 (débit tardif), P-4 (jeton), puis P-1 et P-2 (limites, bonus et freebets), et un interlocuteur nommé (Q-3) |
| **Q-13 — Jeton de session** | Jeton opaque à courte durée de vie, vérifié une fois, à la connexion. Une connexion ouverte n'est pas coupée quand le jeton expire ; à chaque reconnexion, la page Bet360 qui héberge le jeu fournit un jeton neuf. À confirmer avec le portefeuille (P-4). Sans réponse, J3-Y1 démarre sur cette hypothèse |
| **R-8 — Pseudo masqué** | Le pseudo vient de Bet360 (champ à ajouter à la réponse de `session/validate`) ; le jeu n'affiche que le premier et le dernier caractère, avec des étoiles entre les deux ; à défaut de pseudo, « Joueur » suivi de quatre chiffres. Jamais un identifiant de compte |

*Avant la mise en ligne, sans effet sur le développement :*

| Question | Recommandation |
| --- | --- |
| **Paramètres chiffrés** (mises, gain maximal, multiplicateur maximal, plafond par manche, D-038) | Fixer d'abord le multiplicateur maximal et le gain maximal par mise : ce sont eux qui bornent le risque. Le jalon 2 mesurera leur effet sur le RTP (J2-S2) : attendre ces chiffres pour décider |
| **Q-14 (reste) — Préavis d'un changement de marge ou de multiplicateur maximal** | Oui : 24 heures au moins, imposées par la machine (une valeur ne peut pas entrer en vigueur plus tôt) et annoncées sur la page de vérification. Sans préavis, la vérification reste exacte mais l'opérateur garde un pouvoir que le joueur ne peut pas contrôler |
| **R-10 — Sel public et preuve datée** | Empreinte d'un bloc Bitcoin futur, désigné à l'avance par sa hauteur, annoncé avec la première empreinte de la chaîne sur un support public daté que Bet360 ne peut pas modifier après coup. À décider avant de fabriquer la chaîne réelle |
| **R-9 — Limites du joueur** | Qu'elles soient appliquées par le portefeuille, qui refuse le débit avec un code dédié : le jeu n'a pas à connaître les limites de chaque joueur. Dépend de P-1 |
| **Q-6 (reste) — Seuils de détection** | Ne pas fixer de seuil a priori : observer la distribution pendant les essais de charge (jalon 5), puis proposer. Aucune action automatique ; un relevé périodique remis à la personne que Bet360 désigne |
| **Q-5 — Relecture humaine, déploiement, test d'intrusion, coffre de secrets** | Désigner dès maintenant le développeur qui relira le code d'argent : relire au fil du jalon 2 coûte moins qu'une relecture en bloc à la fin. Le test d'intrusion et le coffre se planifient avant le jalon 5 |
| **Q-7 — Nom du jeu, langue, animaux** | Nécessaire avant les libellés du client (J4-I3, J4-I4). Français seul pour cette version ; le nom reste à choisir par vous |
| **Q-16 — Renvois dans `SPEC.md`** | Oui : trois phrases de renvoi (§4, §5, §6). Vous seul modifiez la spécification |

**Corrections demandées aux développeurs.**

| Quand | Qui | Quoi |
| --- | --- | --- |
| Avant de démarrer J2 | Yao | J1-CY1 : limites de mise et coefficient de la courbe dans les messages (protocole version 2) ; `PROTOCOL.md` aligné |
| Avant de démarrer J2 | Mariam | J1-CM1 : contrat portefeuille `1.0.0-draft.2` (réponses tolérantes, `playerId` dans l'annulation, débit annulé refusé) |
| Avant de démarrer J2 | Koffi | J1-CK1 : `FAIRNESS.md` aligné sur les décisions |
| Pendant J2 | Koffi | J2-K4 : « manche vérifiée » réservé aux deux contrôles ; preuve qu'un encaissement ne dépasse jamais le point d'arrêt |
| Pendant J2 | Mariam | Alerte immédiate sur un crédit refusé ou illisible ; correspondance des refus ; migrations rejouées sur PostgreSQL 17 |
| Pendant J2 | Yao | J2-Y1 : solde et statuts d'un joueur resté connecté |
| Pendant J2 | Seydou | Rapport mis à jour (EC-16 à EC-20) ; essais du portefeuille « moins protecteur » |

Les trois corrections « avant J2 » sont courtes et indépendantes ; le jalon 2 peut démarrer dès qu'elles sont intégrées et que J1-S2 est rendue.
## 2026-11-28 — Seydou — tâche J1-S2 (vérification des contrats)

**Fait.**

- `tests/src/contracts/` : 8 fichiers de tests (178 tests) et 3 modules d'appui, écrits de l'extérieur — les paquets sont importés par leur nom public, les tableaux de SPEC §5 et §6 sont lus dans `docs/SPEC.md` même.
  - `spec-coverage.test.ts` : les 12 messages de SPEC §5 et les 5 appels de SPEC §6 ont un schéma exporté, avec les champs que la spécification nomme ; les catalogues couvrent exactement ce que les unions acceptent ; chaque règle de SPEC §8 a ses éléments de contrat.
  - `secrecy.test.ts` : secret du point d'arrêt sur les schémas, côté client et côté interne (liste relue de 86 champs, noms surveillés, champs plantés à toute profondeur, `state.sync` en cours de manche, instantané lu par la passerelle).
  - `secrecy-monitor.ts` (+ test) : oracle d'exécution pour ce qu'un schéma ne peut pas prouver ; exporté par `@shivala/tests` pour J2-S1, J3-S2, J4-S1.
  - `idempotency.test.ts`, `draw-parameters.test.ts` (D-039), `wallet-contract.test.ts` (signature recalculée à partir du seul texte de `WALLET-API.md`), `event-order.test.ts`, `documents.test.ts`.
- `docs/TEST-REPORT.md` : matrice complétée (nouveau statut « contrat »), §4.5 (état de EC-11 à EC-20), §4.6 (**22 nouveaux écarts, EC-21 à EC-42**, avec référence, gravité, destinataire), §5 (ce qui est prouvé), §6 (relecture critique : contradictions, cas d'argent, surfaces d'abus), §7 (non vérifié).
- `tests/README.md` mis à jour ; `tests/package.json` déclare `@shivala/protocol`, `@shivala/wallet-connector`, `valibot` ; `tests/src/index.ts` exporte l'oracle et le parcours de schémas.
- Convention posée pour les défauts constatés : un test `it.fails` dont le nom commence par le numéro d'écart. La suite reste verte ; le test devient rouge quand le défaut est corrigé (il faut alors en faire un test ordinaire et clore l'écart).

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28).

- `npm run typecheck` : réussite. `npm run lint` : réussite, aucune erreur ni avertissement. `npm run build` : réussite.
- `npm test` : 52 fichiers, 1 314 tests : **1 292 réussis, 0 en échec, 17 écarts attendus (`it.fails`), 5 `it.todo`**, aucun ignoré. `npm test -w @shivala/tests` : 13 fichiers, 296 tests (274 réussis, 17 écarts attendus, 5 à faire).
- Les 17 `it.fails` ont été exécutés une fois comme tests ordinaires : chacun échoue sur l'assertion voulue.
- `npm ci` réussit avec le `package-lock.json` inchangé.
- EC-20 re-vérifié à la main : `verify-round` sans `--crash-point` et avec une marge fausse affiche « manche vérifiée », code 0.

**Non vérifié.**

- Aucun service n'existe : rien de SPEC §8 n'est prouvé en exécution. L'oracle de secret n'a observé aucun serveur réel. La signature n'a rencontré que mon recalcul et le connecteur. `event-order.test.ts` exécute une règle écrite dans `ARCHITECTURE.md`, pas du code.

**En suspens.**

- 5 `it.todo` (J2-S1, J3-S1, J5-S3). `package-lock.json` à rafraîchir par un `npm install` (je ne peux pas y toucher).
- J'avais lu le début du test de secret de Yao avant d'écrire le mien (dit dans le rapport).

**Demandes aux autres** (détail et références : `TEST-REPORT.md` §4.6).

- **Bloquants pour le jalon 2.**
  - À Mariam et Awa — **EC-21** : un débit arrivé au portefeuille après son annulation n'a ni comportement défini (P-3) ni code de refus (`DEBIT_REFUSAL_CODES` sans `DEBIT_ROLLED_BACK`) : débit sans mise. À fixer avant J2-M2 (le portefeuille simulé doit choisir).
  - À Awa et Mariam — **EC-22** : la règle de tolérance au désordre d'`ARCHITECTURE.md` §8.2 perd un gain (arrêt consommé avant la décision d'encaissement) et rembourse une mise que le moteur fait jouer. Trancher avant J2-M4 ; proposition : lecture ordonnée par manche.
  - À Awa et Mariam — **EC-24** : une mise refusée ou annulée occupe-t-elle son emplacement (`SLOT_TAKEN`) ? La contrainte d'unicité de J2-M1 en dépend.
- **Avant mise en ligne.** À Yao : EC-25 (`history.rounds` en cours de manche ; `PROTOCOL.md` §2.4 se contredit), EC-27 (encaissement confirmé jamais vu par le client). À Awa : EC-30 (décision d'encaissement non bornée, flux et API interne sans authentification), EC-32 (pas d'époque du moteur dans ses événements : à décider avant J2-K3), EC-35, EC-39. À Mariam : EC-31 (comparer le `txId` de la réponse à celui de la requête, dès J2-M2), EC-40 (plafond par manche entre répliques). À Koffi : EC-34 (preuve que le tirage utilise la configuration publiée), EC-26 (`roundId` ne dérive jamais de la graine), EC-20, EC-19.
- **Mineurs.** EC-23, EC-28, EC-29, EC-36, EC-37, EC-38, EC-41, EC-42.
- À Awa — D-040, « État de la preuve », est périmé : la comparaison est faite, 0 écart (EC-41).
- À Koffi et Mariam (J2) — brancher vos tests d'intégration sur `auditServerMessages` de `@shivala/tests` dès qu'un flux de messages existe ; je le ferai en J2-S1.

**Questions pour le décideur produit.**

- **Q-15 (rappel, devenue bloquante pour J2-M2)** — P-3 doit partir à l'équipe portefeuille : que devient un débit qui arrive après son annulation ? En attendant, le portefeuille simulé a besoin d'une règle : *proposition : l'annulation d'un débit inconnu réussit sans mouvement et rend ce débit définitivement refusable.*
- **Q-16 — Manches invalidées (EC-33).** L'opérateur connaît les graines et peut invalider une manche une fois les mises connues ; la manche reste « vérifiable ». *Proposition : motif publié dans `round.voided`, nombre d'invalidations publié et surveillé, toute invalidation tracée dans `audit_log` avec alerte.* S'ajoute au reste de Q-14 (préavis d'un changement de paramètre), toujours ouvert.
- **Q-17 — Remiser après un refus ou une annulation (EC-24).** Un joueur dont la mise a été refusée, ou qui l'a annulée, peut-il remiser sur le même emplacement dans la même manche ? *Proposition : oui ; seule une mise en attente ou active occupe l'emplacement.* (Awa peut trancher si elle juge la question technique.)

## 2026-11-28 — Awa — J1-A3 (décisions de clôture du jalon 1, réponse aux écarts de J1-S2)

Branche `j1/awa-decisions`. Yao (J1-CY1), Mariam (J1-CM1) et Koffi (J1-CK1) corrigent en parallèle : je n'ai lu ni modifié leurs dossiers. Je n'ai touché ni `tests/` ni `TEST-REPORT.md`.

**Fait.**

- **Quatre décisions du décideur produit (Oumarou Sabaly), prises le 2026-11-28 en fin de journée, inscrites :** D-054 (une mise refusée ou annulée libère son emplacement : Q-17, EC-24), D-055 (préavis de 24 heures, imposé par la machine, pour la marge et le multiplicateur maximal : reste de Q-14, EC-33), D-056 (journal public des manches invalidées : Q-16, EC-33), D-057 (`WALLET-API.md` transmis ce jour à l'équipe du portefeuille Bet360 : Q-15).
- **Cinq décisions techniques :** D-057, seconde partie (comportement en attendant la réponse à P-3 : EC-21), D-058 (ordre d'application des événements du moteur : EC-22), D-059 (époque du moteur : EC-32), D-060 (recoupement d'une décision d'encaissement, cloisonnement interne : EC-30), D-061 (arbitre du plafond par manche : EC-40), D-062 (sept précisions : EC-26, EC-27, EC-28, EC-29, EC-39, EC-41, EC-42).
- **Contrats** (`packages/protocol/src/shared/` et `src/internal/`, commit séparé, tests compris) : liste exacte ci-dessous, à l'attention de Seydou.
- **Documents :** `DECISIONS.md` (D-054 à D-062), `ARCHITECTURE.md` (§5.3, §5.5, §5.6, §5.9, §8.1 à §8.5, §8.7, **nouveau §8.9**), `GAME-RULES.md` (§3, §4, §5, §6.1, §6.2, §6.3), `PLAN.md` (J1-A3, **J1-CS1**, **J1-CY2**, vingt et une fiches de J2 à J5 complétées par « Ajout J1-A3 », §9, §10), `README.md` de la racine (il décrivait le jalon 0), `CHANGELOG.md`, `packages/protocol/README.md`, index des questions en tête de ce journal.

**Ce qui a changé dans les contrats — liste exacte, pour le réexamen de Seydou (J1-CS1).**

| Où | Ajout ou changement |
| --- | --- |
| Les dix événements `engine.*` (`engine-events.ts`) | Deux champs **obligatoires** dans l'en-tête : `engineEpoch` (entier ≥ 1) et `seq` (entier ≥ 1). Aucun autre champ ajouté ni retiré |
| `internal/event-order.ts` (nouveau) | `engineEpochSchema`, `engineEventSeqSchema`, `engineEventCursorSchema` (champs `engineEpoch`, `lastSeq`), `INITIAL_ENGINE_EVENT_CURSOR`, `ENGINE_EVENT_DISPOSITIONS`, `classifyEngineEvent`, `BET_ORDERING_STATES`, `betStatusOfOrderingState`, `BET_AFFECTING_ENGINE_EVENT_TYPES`, `ENGINE_EVENT_BET_EFFECTS` |
| `internal/channels.ts` | Deux clés Redis : `REDIS_KEYS.engineEpoch`, `REDIS_KEYS.engineEventCursor` |
| `internal/bets-api.ts` | Deux routes : `BETS_INTERNAL_API.voidedRounds` (`POST /internal/v1/rounds/voided`) et `BETS_INTERNAL_API.drawParameterSchedule` (`POST /internal/v1/config/draw-parameters`) ; six routes en tout |
| | `voidedRoundsRequestSchema` : `limit`, `beforeChainIndex`. `voidedRoundsResponseSchema` : `rounds`, `totals` (`roundsRecorded`, `roundsVoided`). `voidedRoundViewSchema` : `roundId`, `chainIndex`, `seedHash`, `houseEdgeBps`, `maxMultiplierCents`, `reason`, `voidedInState`, `voidedAtMs`, `crashPointCents`, `seed`. **Cette route porte une graine et un point d'arrêt**, ceux de manches invalidées seulement |
| | `drawParameterScheduleRequestSchema` : aucun champ. `drawParameterScheduleResponseSchema` : `asOfMs`, `current` (`houseEdgeBps`, `maxMultiplierCents`), `changes` (chacun : `key`, `value`, `announcedAtMs`, `effectiveAtMs`) |
| | `playerStateResponseSchema` : mêmes champs, deux contrôles en plus sur `bets` (aucune mise `CANCELLED` ; au plus une mise par manche et par emplacement) |
| `shared/transitions.ts` | `SLOT_HOLDING_BET_STATUSES`, `SLOT_RELEASING_BET_STATUSES`, `holdsSlot`. La table des transitions ne change pas |
| `shared/draw-parameter-notice.ts` (nouveau) | `DRAW_PARAMETER_NOTICE_MS`, `NOTICE_BOUND_GAME_CONFIG_KEYS`, `isNoticeBoundGameConfigKey`, `earliestEffectiveAtMs`, `satisfiesDrawParameterNotice`, `drawParameterChangeSchema` |
| `shared/alerts.ts` (nouveau) | `OPERATIONAL_ALERTS` (douze codes), `OPERATIONAL_ALERT_CODES`, `operationalAlertCodeSchema` |
| `internal/examples.ts` | `engineEpoch` et `seq` dans les dix exemples d'événements du moteur ; `VOIDED_ROUND_EXAMPLE`, `ENGINE_EVENT_CURSOR_EXAMPLE` ; quatre entrées de `BETS_API_EXAMPLES` |
| Inchangés | Les événements `bets.*`, la commande `gateway.cashout_requested`, `PublicRoundSnapshot`, `ChainCursor`, `GameConfigSnapshot`, les codes d'erreur, **tous les messages client ↔ serveur** |

Aucun de ces ajouts ne peut porter le point d'arrêt ou la graine d'une manche en cours : `engineEpoch`, `seq` et le curseur sont des compteurs ; les deux routes ne rendent que des manches dont l'issue est enregistrée. C'est mon affirmation et mon test (`internal/secrecy.test.ts`) : à Seydou de la contrôler.

**Tests de Seydou qui échouent sur cette branche (4), non modifiés.** Tous figent une liste que mes ajouts étendent.

1. `secrecy.test.ts` — « the BETTING and RUNNING snapshots carry exactly the reviewed fields » : `publicConfig` (J1-A2). Attendu.
2. `secrecy.test.ts` — « a BETTING or RUNNING snapshot refuses planted fields… » : même cause. Attendu.
3. `spec-coverage.test.ts` — « the internal API has the three routes… » : `recentRounds` (J1-A2), et maintenant `voidedRounds`, `drawParameterSchedule`. Attendu, étendu.
4. **Nouveau :** `secrecy.test.ts` — « the numeric fields of the engine events that precede the crash are the reviewed ones » : `engineEpoch` et `seq`.

Par ailleurs `event-order.test.ts` de Seydou modélise la règle que D-058 supprime ; son `it.fails` « EC-22 » reste vert parce que son modèle n'a pas changé. À remplacer (J1-CS1).

**Réponse à chaque écart EC-21 à EC-42.**

| Écart | Réponse | Décision | Propriétaire, tâche, jalon |
| --- | --- | --- | --- |
| EC-21 (débit après annulation) | **Décidé pour notre côté ; reste ouvert chez le portefeuille.** Règles W-1 à W-6, simulateur fixé, alerte `DEBIT_CANCELLED_UNRESOLVED`, tableau de ce qui dépend de la réponse à P-3. Le code `DEBIT_ROLLED_BACK` dans les refus de `debit` arrive avec J1-CM1 | D-057, D-051 | Mariam : J1-CM1, J2-M2, J2-M3 ; J3-M2. Yao : J1-CY2 (§5.10). **Bloque la mise en ligne**, plus J2 |
| EC-22 (ordre des événements) | **Décidé.** Règle réécrite : numéro d'ordre `seq`, application dans l'ordre et dans aucun autre, invariants O-1 à O-9, table des effets ; prouvée sur un modèle | D-058 | Mariam : J2-M1, J2-M4. Koffi : J2-K3. Seydou : J1-CS1, J2-S1 |
| EC-23 (refus du portefeuille sans code joueur) | **Déjà décidé** à la relecture J1-A2 : table de correspondance, aucun code nouveau | D-050 | Mariam : J2-M3, J2-M4. Yao : J3-Y1 |
| EC-24 (emplacement après refus ou annulation) | **Décidé par le produit.** `CANCELLED` libère l'emplacement ; unicité parmi les mises non `CANCELLED` | D-054 | Mariam : J2-M1, J2-M3. Koffi : J2-K2. Yao : J1-CY2. Inès : J4-I4 |
| EC-25 (`history.rounds` en cours de manche) | **Accepté.** Règle écrite (`ARCHITECTURE.md` §8.7) : seules des manches dont l'issue est enregistrée, jamais l'identifiant de la manche en cours ; vaut aussi pour le journal des manches invalidées | D-047, D-056 | Yao : J1-CY2 (§2.4). Mariam : J3-M1. Seydou : J3-S2 |
| EC-26 (graine sous un autre nom) | **Décidé.** `roundId` et tout identifiant du moteur ne dérivent jamais de la graine ; la manche suivante n'existe pas avant la révélation de la courante | D-062 | Koffi : J2-K1. Seydou : J2-S1 |
| EC-27 (encaissement confirmé jamais vu) | **Accepté ; une part décidée.** `playerState` couvre la dernière manche terminée (contrat fait). Reste une proposition de protocole pour le joueur resté connecté | D-062 | Yao : J2-Y1, avant J4-I4 |
| EC-28 (`bet.cancel` sans `requestId`) | **Décidé.** Exception voulue ; réponse à un rejeu définie | D-062 | Yao : J1-CY2. Mariam : J2-M3 |
| EC-29 (`REQUEST_ID_CONFLICT`, portée du `requestId`) | **Décidé, et contesté sur un point.** Portée globale (SPEC §7), identifiants tirés d'un générateur cryptographique. Je n'ajoute **pas** le code aux refus d'encaissement : la clé d'un encaissement est la mise ; c'est `PROTOCOL.md` §2.3 qui est faux | D-062 | Yao : J1-CY2. Inès : J4-I2 |
| EC-30 (décision du moteur non bornée, flux et API sans authentification) | **Décidé.** Cinq contrôles avant tout mouvement, gain en litige sinon ; comptes Redis par service et API interne authentifiée avant la mise en ligne | D-060 | Mariam : J2-M4, J3-M1. Yao : J3-Y1. Awa : J3-A1. Seydou : J2-S1, J3-S2 |
| EC-31 (réponse du portefeuille prise pour un succès) | **Déjà décidé** (comparaison du `txId` renvoyé : D-049, point 3) et déjà dans la fiche J2-M2 ; c'en est le critère de clôture. La signature des réponses dépend de P-7 (équipe portefeuille) | D-049 | Mariam : J2-M2 |
| EC-32 (époque du moteur) | **Décidé, avant J2-K3.** Époque = compteur incrémenté à chaque prise du verrou ; écriture conditionnelle ; `engineEpoch` dans les dix événements | D-059 | Koffi : J2-K3, J3-K1. Mariam : J2-M4 |
| EC-33 (invalidation choisie, paramètres choisis) | **Décidé par le produit**, deux fois : préavis de 24 heures ; journal public. Un risque résiduel est soumis au décideur (Q-19) | D-055, D-056 | Mariam : J2-M1, J2-M4, J2-M5, J3-M1. Yao : J2-Y1. Inès : J4-I5 |
| EC-34 (valeur publiée = valeur du tirage) | **Accepté.** Un contrat ne peut pas le garantir ; exigence de construction (une seule fonction rend le tirage et les valeurs publiées) et preuve à l'exécution | D-039 | Koffi : J2-K1. Seydou : J2-S1 |
| EC-35 (paramètres dont le client a besoin) | **Sans objet à cette date.** Tranché avant le rapport : `publicConfig` (contrat interne fait) ; les messages client suivent avec J1-CY1 | D-046 | Yao : J1-CY1 |
| EC-36 (une session entre plusieurs passerelles) | **Accepté.** Le contrat interne sera écrit sur proposition de Yao | D-024 | Yao : J3-Y1 (contrat : Awa) |
| EC-37 (mémoire des nonces) | **Accepté.** Nonce retenu au moins 90 s | — | Mariam : J2-M2 ; `WALLET-API.md` §7.3 à la prochaine version |
| EC-38 (`state.sync` accepte des états impossibles) | **Accepté.** À traiter avec la refonte de `state.sync` | — | Yao : J2-Y1 |
| EC-39 (crédit qui ne peut pas aboutir) | **Décidé.** Champ inconnu : D-049. Crédit refusé : plus rejoué, statut « refusé », alerte, procédure humaine. Qui paie est une question au décideur (Q-20) | D-049, D-062 | Mariam : J2-M4 ; J5-M1 (`RUNBOOK.md`) |
| EC-40 (plafond par manche sans arbitre) | **Décidé.** La base : mise à jour conditionnelle d'un compteur | D-061 | Mariam : J2-M1, J2-M3. Seydou : J2-S1 |
| EC-41 (documents désaccordés) | (1) accepté : Yao, J1-CY1. (2) **contesté** : le complément du 2026-11-28 à D-040 déclare déjà ce paragraphe dépassé ; la branche de Seydou ne l'avait pas. (3) décidé : exception consignée (D-062, `ARCHITECTURE.md` §8.4). (4) corrigé : commentaire de `bets-api.ts`. (5) déjà attribué : J2-M1 ; le renvoi dans `SPEC.md` est demandé au décideur (Q-18) | D-062 | Yao, Mariam, décideur |
| EC-42 (sens de `balance` dans `bet.cashed`) | **Décidé.** Dernier solde rendu par le portefeuille, jamais un solde calculé | D-062 | Yao : J1-CY2 (exemple). Mariam : J2-M4 |

**À traiter avant le démarrage de J2.**

- **Seydou — J1-CS1** : réexamen de ses listes figées et de `event-order.test.ts` ; `npm test` doit être vert avant que quiconque construise dessus. État de EC-21 à EC-42 dans `TEST-REPORT.md`.
- **Yao — J1-CY2** (après J1-CY1) : `PROTOCOL.md` §2.3, §2.4, §5.10, §5.11, `SLOT_TAKEN` (EC-21, EC-24, EC-25, EC-28, EC-29, EC-42). Document seulement.
- **Mariam, Koffi** : rien de plus que J1-CM1 et J1-CK1. Les décisions qui les concernent sont des entrées de leurs tâches de J2, déjà écrites dans les fiches.
- EC-21, EC-22, EC-24 et EC-32, qui bloquaient J2, sont tranchés par cette entrée.

**Demandes aux autres.**

À Mariam :

1. **J2-M1** — index unique (`round_id`, `player_id`, `slot`) restreint aux lignes non `CANCELLED` (D-054, sept règles) ; `game_config.created_at` fixé par la base et déclencheur du préavis (D-055) ; `rounds` : indice de chaîne, motif et état d'invalidation (D-056) ; curseur et mémoire des événements du moteur (D-058) ; compteur d'exposition (D-061) ; statut « issue jamais connue » dans `wallet_tx` (D-057).
2. **J2-M2** — simulateur capable de retenir un débit et de le délivrer après l'annulation ; nonces retenus 90 s.
3. **J2-M3, J2-M4** — W-1 à W-6 ; appliquer les événements du moteur par `classifyEngineEvent` et `ENGINE_EVENT_BET_EFFECTS`, sans test de statut à la place ; recoupement de D-060 ; crédit refusé non rejoué.
4. **`WALLET-API.md`** est transmis : toute modification passe désormais par une nouvelle version annoncée à l'équipe portefeuille. À y porter à la prochaine version : la demande de repli de D-057 (débit à échéance, ou lecture de l'état d'un `txId`) dans P-3, et EC-37.

À Koffi :

1. **J2-K3** — `engineEpoch` et `seq` dans chaque événement ; écriture atomique conditionnée à l'époque et au curseur (D-058, D-059).
2. **J2-K1, J2-K2** — identifiants indépendants de la graine (D-062) ; registre indexé par `betId`, sans unicité par emplacement (D-054) ; une seule fonction pour le tirage et les valeurs publiées (EC-34).
3. **J3-K1** n'a plus de contrat à changer : l'époque existe.

À Yao :

1. **J1-CY2**, ci-dessus.
2. **J2-Y1 étendue** : messages pour les changements annoncés des paramètres du tirage (D-055) et pour le journal des manches invalidées (D-056), `reason` et `voidedInState` dans `round.voided`, `state.sync` sur deux manches et sans état impossible (D-062, EC-27, EC-38), résultat personnel d'un joueur resté connecté. Les sources sont écrites dans `src/internal/bets-api.ts`. À rendre avant J3-M1.
3. **Rien à changer dans `src/client/` du fait de cette entrée** : aucun schéma client ne dépend de mes ajouts.

À Seydou : J1-CS1 ; puis en J2-S1 les essais listés dans la fiche (O-1 à O-9, W-1 à W-6, D-054, D-055, D-060, D-061). Ton modèle avait raison sur les deux scénarios ; ma règle n'est pas « lecture ordonnée par manche » mais un ordre total du flux, pour couvrir aussi les refus tardifs écrits après la fin d'une manche et la bascule du moteur.

À Inès (J4) : UUID version 4 pour les `requestId` ; panneau libéré après un refus ou une annulation ; page publique avec le journal des manches invalidées et les changements annoncés.

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- Avant mes changements : `npm test` : 3 tests en échec (les trois attendus), 1 308 réussis, 17 écarts attendus, 5 à faire.
- Après : `npm run typecheck` : réussite. `npm run lint` : réussite, aucune erreur ni avertissement. `npm run build` : réussite. `npm test` : **55 fichiers, 1 385 tests : 1 359 réussis, 4 en échec (ceux listés plus haut, tous dans `tests/src/contracts/`), 17 écarts attendus, 5 à faire.** `@shivala/protocol` seul : 16 fichiers, 790 tests, tous réussis.
- Les deux scénarios de EC-22 exécutés sur le modèle de la nouvelle règle : arrêt livré avant la décision d'encaissement → mise `CASHED` ; départ livré avant l'inscription → mise `ACTIVE`.

**Non vérifié.**

- D-058 est prouvée **sur un modèle écrit par moi**, dans le paquet des contrats. Ce n'est ni une vérification indépendante (elle revient à Seydou) ni une preuve du code de J2-M4, qui n'existe pas.
- L'écriture atomique conditionnelle du moteur (D-059) et le déclencheur du préavis (D-055) sont décrits, pas écrits : aucun essai sur Redis ni sur PostgreSQL.
- Je ne sais pas quelle version de `WALLET-API.md` a été transmise ; je n'ai pas lu le travail en cours de Mariam.
- Aucun de mes ajouts n'a de consommateur : ils n'ont été confrontés qu'à leurs propres tests.
- Je n'ai pas relu `PROTOCOL.md`, `WALLET-API.md` ni `FAIRNESS.md` dans leur état corrigé : les corrections sont en cours ailleurs.

**En suspens.**

- Clôture de J1 : intégration de J1-CY1, J1-CM1, J1-CK1, de cette branche, puis J1-CY2 et J1-CS1 ; fin de J1-A2 (publication de `0.1.0`).
- Le seuil de `ENGINE_EVENT_GAP` et le mode de lecture du flux (J2-M4) ; le mécanisme d'authentification interne (J3).

**Questions pour le décideur produit.**

- **Q-18** (ancienne Q-16 de mon entrée J1-A2, renumérotée : voir l'index) — renvois à ajouter dans `SPEC.md`, liste allongée par les décisions de ce soir (§7 pour l'emplacement, §3, §1). *Recommandation : oui, quelques phrases de renvoi ; vous seul modifiez la spécification.*
- **Q-19** — Limiter la fréquence des changements de marge ou de multiplicateur maximal ? Le préavis de 24 heures rend un changement visible un jour avant ; il n'empêche pas un opérateur, qui connaît les graines et peut en déduire la durée des manches, de viser la manche qui se jouera à l'instant d'entrée en vigueur. *Recommandation : au plus un changement par paramètre et par période de sept jours, imposé par la machine comme le préavis.*
- **Q-20** — Qui, chez Bet360, verse un gain dont le crédit a été refusé pour de bon par le portefeuille, et sous quel délai ? *Recommandation : le service client, par une opération manuelle référencée par l'identifiant de la mise, sous 24 heures.*
- **À confirmer** — la version de `WALLET-API.md` transmise aujourd'hui. Si c'est `1.0.0-draft.1`, la version `1.0.0-draft.2` (J1-CM1) doit suivre dès son intégration : elle ajoute le refus d'un débit déjà annulé, qui est précisément l'objet de P-3.
- **À suivre, hors de votre décision** — la réponse de l'équipe portefeuille à P-3. Selon elle (D-057, cas A, B ou C), soit rien ne change, soit le contrat change, soit une décision de votre part sera nécessaire avant la mise en ligne.
## 2026-11-28 — Koffi — tâches J1-CK1 et J2-K4 (avancée)

**Fait.**

- **J1-CK1 — `docs/FAIRNESS.md` aligné sur les décisions.** En-tête : SPEC §4 donne la formule, le §6 fait foi (D-040). §2 : marge et multiplicateur maximal publiés avec chaque manche dans `round.betting` et archivés avec elle (D-039) ; graine d'une manche invalidée révélée par `round.voided` ; première empreinte à publier avant que le sel soit connu (EC-12). §4 : ce que le point d'arrêt décide pour une mise (D-019, D-020, D-022). §5 : où le joueur lit chacune des six valeurs (`round.betting`, `round.crashed` ou `round.voided`, puis `history.rounds`), `crashPoint` en centièmes, une manche ancienne se vérifie avec ses propres valeurs. §6.1 : plus aucune fraction, `houseEdgeToBps` simple aide à la saisie, bornes, casse, forme du sel (D-041). §8 : longueur actée (D-043), forme et ordre de publication du sel. §10 : ne garde que ce qui est ouvert, et sépare « décidé, pas en service », « non décidé », « non vérifié ». Commentaire de `houseEdgeToBps` corrigé.
- **Décisions produit du jour, écrites du point de vue du joueur.** §11 : préavis de 24 heures imposé par la machine pour tout changement de marge ou de multiplicateur maximal ; journal public des manches invalidées (manche, motif, graine révélée). §12 : ce que le joueur peut vérifier lui-même (9 points) et ce qu'il doit croire sur parole (10 points, dont : secret de la graine d'origine, ordre empreinte/sel tant que R-10 n'est pas décidée, heure de réception d'un encaissement manuel, motif d'une invalidation, date d'un changement choisie en connaissant les graines).
- **J2-K4 — verdict de vérification (D-052, EC-20).** `verifyRound` rend en plus `verdict` : `VERIFIED` (chaînage valide et point d'arrêt comparé, conforme), `CHAIN_ONLY` (chaînage valide, rien de comparé), `FAILED`. Nouveaux exports : type `RoundVerdict`, constante `ROUND_VERDICTS`. **Ajout seulement** : `valid`, `chainValid`, `seedHash`, `crashPointCents`, `crashPointMatches` gardent nom, type et sens ; la documentation de `valid` dit qu'il ne signifie pas « vérifiée ». Outil `verify-round` : sans `--crash-point`, « Résultat : chaînage vérifié ; point d’arrêt recalculé, non comparé » et **code de sortie 3** (au lieu de « manche vérifiée », code 0) ; rappel du sel, de la marge et du multiplicateur maximal dans tous les cas ; la ligne « Point d’arrêt affiché » devient « Point d’arrêt publié ». `FAIRNESS.md` §5.1 et README du paquet mis à jour.
- Aucun changement de `computeCrashPoint`, de `crashPointFromDraw` ni des vecteurs (`git diff --stat` : aucun fichier de `vectors/`).

**Vérifié** (depuis la racine, 2026-11-28).

- `npm run typecheck`, `npm run lint`, `npm run build` : réussis.
- `npm test -w @shivala/fairness` : 161 tests réussis (150 avant ; 11 ajoutés sur le verdict et l'outil).
- `npm test` : 1 313 réussis, **7 échecs**. Trois existaient avant mon travail et ne me concernent pas (`secrecy.test.ts` ×2, `spec-coverage.test.ts` ×1). **Quatre sont nouveaux et attendus** : les quatre `it.fails` « EC-19 » de `tests/src/contracts/documents.test.ts` (§2 `houseEdgeBps`, §2 `round.voided`, §6 sans `houseEdge` = 0,03, §10 sans « seront reportées ») réussissent maintenant, donc font échouer la suite, comme leur auteur l'a prévu (« it turns red the day the document is corrected »). Je ne les ai pas modifiés.
- `tests/src/fairness/` (comparaison avec l'oracle) : 116 tests réussis, 0 écart.
- Essai de l'outil compilé, graines de `FAIRNESS.md` §5.1 : marge 300 et `--crash-point 24.51` → « manche vérifiée », code 0 ; marge 500 sans `--crash-point` → 24,01x, libellé « non comparé », code 3 ; marge 500 avec `--crash-point 24.51` → échec, code 1.

**Non vérifié.**

- Le préavis de 24 heures et le journal des invalidations ne sont ni numérotés dans `DECISIONS.md` ni réalisés : `FAIRNESS.md` §10 et §11 le disent. Je les ai décrits tels qu'ils m'ont été transmis ; le support de l'annonce et du journal, et la liste des motifs, ne sont pas fixés.
- Le programme du §5.2 n'a pas été modifié ni réexécuté ; il n'a toujours pas tourné dans un navigateur réel.

**Demandes aux autres.**

- **Seydou.** Passer les quatre `it.fails` EC-19 de `documents.test.ts` en `it`, et reporter EC-19 comme clos. Le test « EC-20 (still open) » de `draw-parameters.test.ts` continue de réussir (`valid` est inchangé) : il peut maintenant vérifier `verdict === 'CHAIN_ONLY'` et EC-20 se fermer pour la bibliothèque et l'outil (reste la page J4-I5). Tout test qui comparerait le résultat entier de `verifyRound` par égalité stricte doit ajouter `verdict`.
- **Awa.** Inscrire dans `DECISIONS.md` les deux décisions produit du jour (préavis de 24 heures ; journal public des manches invalidées), fermer le reste de Q-14 et Q-16, mettre à jour `GAME-RULES.md` §6.2 et §6.3 qui disent encore « aucun préavis », et attribuer la réalisation : qui refuse une valeur à moins de 24 heures (écriture de `game_config`), où l'annonce et le journal sont publiés. `round.voided` ne porte pas de motif aujourd'hui (`PROTOCOL.md` §6.4) : à décider avec Yao si le motif passe par ce message ou seulement par le journal.
- **Inès (J4-I5).** N'écrire « vérifiée » que sur `verdict === 'VERIFIED'` ; ne pas utiliser `valid`.
- **Tout script** qui appelle `verify-round` sans `--crash-point` et attend le code 0 reçoit désormais 3.
## 2026-11-28 — Mariam — tâche J1-CM1 (contrat portefeuille `1.0.0-draft.2`)

**Fait.**

- `services/wallet-connector/src/contract/`, `WALLET_CONTRACT_VERSION` = `1.0.0-draft.2` :
  - D-049 — les réponses des cinq appels (succès, refus, requête rejetée) ignorent un champ inconnu, retiré de la valeur typée ; les champs connus restent obligatoires et validés ; les requêtes restent strictes. `listIgnoredResponseFields` rend le nom des champs ignorés (jamais la valeur ; nombre et longueur bornés).
  - D-048 — `playerId` obligatoire dans la requête `rollback`.
  - D-051 — `DEBIT_ROLLED_BACK` parmi les refus de `debit`. `DEBIT_NOT_FOUND` reste un refus possible de `rollback` (le portefeuille réel peut répondre ainsi : D-050).
  - EC-31, D-049 point 3 — nouveau `response.ts`, `readWalletResponse(appel, requête, statut HTTP, corps)` : seul passage d'une réponse vers une issue. Une réponse `OK` dont `txId` (ou `originalTxId`) diffère de la requête est `UNKNOWN` / `INVALID_RESPONSE` (cause `ECHO_MISMATCH`) ; `immediateAlert` vaut `true` pour toute réponse `200` illisible à un appel d'argent. La règle est écrite dans l'interface `WalletClient`. **Le client HTTP n'existe pas encore** (J2-M2) : la fonction est prête et testée, rien ne l'appelle.
  - EC-37 — `WALLET_NONCE_RETENTION_MS` = 90 s (trois fois la fenêtre) ; §7.3 du document corrigé.
- `docs/WALLET-API.md` : historique des versions en tête (draft.1 → draft.2, huit points) ; §2.1 réécrit (« seul `outcome` porte l'issue ») ; nouveau §2.4 (écho du `txId`, réponse illisible) ; §3.3, §3.5, §5 point 8, §6.1 (comportement demandé pour l'annulation d'un débit inconnu et le débit tardif) ; §3.4 (EC-39 : ce que fait le jeu d'un crédit qui ne peut pas aboutir) ; nouveau §7.7 (réponses non signées ; signature proposée, non supposée) ; §10 restructuré : **§10.1 = P-3, question prioritaire** (cas, risque, demande (a) (b) (c), quatre questions, ce que nous faisons en attendant), §10.2 = tableau, P-3 en première ligne, P-7, P-9, P-10, P-11 mises à jour, **P-13** (signature des réponses) et **P-14** (crédit qui ne peut pas aboutir) ajoutées ; §11 renvoie à D-048 à D-051.
- `services/wallet-connector/README.md` mis à jour.

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28).

- `npm run typecheck`, `npm run lint`, `npm run build` : réussite.
- `npm test -w @shivala/wallet-connector` : 6 fichiers, 139 tests, tous réussis. Critères de la fiche : réponse `OK` de chaque appel avec un champ en plus acceptée et champ absent de la valeur typée ; même réponse sans un champ attendu refusée ; requête avec un champ en plus refusée ; `rollback` sans `playerId` refusé ; blocs JSON du document valides.
- `npm test` (racine) : 53 fichiers, 1 378 tests : 1 349 réussis, **8 en échec, tous dans `tests/src/contracts/`**, 16 écarts attendus, 5 à faire. Trois échouaient avant mon travail (`secrecy.test.ts` ×2, `spec-coverage.test.ts` « the internal API has the three routes… »). **Cinq viennent de mes changements** (je n'y ai pas touché) :
  1. `wallet-contract.test.ts` — « every answer is a strict object… » : les réponses ne sont plus strictes (D-049).
  2. `wallet-contract.test.ts` — « an answer with an unknown field, a missing field or a wrong type is not a success » : un champ inconnu est maintenant accepté (D-049).
  3. `wallet-contract.test.ts` — `it.fails` « EC-21 — a debit that reaches the wallet AFTER its rollback… » : réussit désormais (`DEBIT_ROLLED_BACK` dans `DEBIT_REFUSAL_CODES`).
  4. `spec-coverage.test.ts` — « each call carries the fields SPEC §6 names » : `rollback` a un troisième champ, `playerId` (D-048).
  5. `documents.test.ts` — « the document still lists the three open questions… » : P-3 est en tête et P-13, P-14 s'ajoutent.

**Non vérifié.**

- `readWalletResponse` n'a lu aucune réponse HTTP réelle. Le contrat n'a toujours été confronté ni au portefeuille Bet360 ni à une signature calculée par eux.
- Rien de ce que le document **demande** au portefeuille (annulation mémorisée, débit tardif refusé, écho du `txId`) n'est confirmé par l'équipe portefeuille.

**En suspens.**

- EC-21 : corrigé côté contrat ; **reste ouvert** tant que P-3 n'a pas de réponse écrite. EC-31 : la comparaison est faite ; la signature des réponses n'est qu'une proposition (P-13). EC-39 : cas (1) corrigé, cas (2) écrit ; la procédure de versement d'un crédit refusé n'existe pas (P-14, `RUNBOOK.md` J5-M1).
- Une réponse `REFUSED` ne porte pas de `txId` : une réponse de refus croisée ne se détecte pas (un débit appliqué lu « refusé » = débit sans mise, vu au rapprochement seulement). Ajouter l'écho aux refus change le contrat : je ne l'ai pas fait.
- Non traités, hors de cette tâche : EC-40 (plafond par manche entre répliques, J2-M3), EC-22, EC-24, EC-30 (J2-M4), EC-42.

**Demandes aux autres.**

- À Seydou — réexamen de la draft.2. Deux `it.fails` restent « en échec attendu » alors que le défaut est traité ailleurs que là où le test regarde : EC-31 interroge le schéma, qui ne voit pas la requête (la comparaison est dans `readWalletResponse`) ; EC-37 recalcule « deux fois la fenêtre » en dur (la valeur est `WALLET_NONCE_RETENTION_MS`). Les cinq tests listés ci-dessus sont à adapter.
- À Awa — entrée `CHANGELOG.md` pour `1.0.0-draft.2` ; `CONVENTIONS.md` §3 (précision annoncée par D-049) ; SPEC §6 : `playerId` dans `rollback` (renvoi, Q-16). Trancher : écho du `txId` dans les réponses `REFUSED` (ci-dessus) ? Faut-il que le client refuse aussi un `ERROR` dont le code ne correspond pas au statut HTTP (je ne le vérifie pas) ?
- À Yao — `PROTOCOL.md` §5.10 promet « rien ne reste débité » alors que l'annulation peut être en cours (EC-21) : la phrase est à nuancer.

**Questions pour le décideur produit.**

- **Q-15 (suite)** — la draft.1 a été transmise aujourd'hui ; la draft.2 la remplace et son historique dit ce qui change. À renvoyer en demandant **d'abord** la réponse à P-3 (§10.1), puis P-13, P-14, P-4.
## 2026-11-28 — Yao — tâche J1-CY1 (protocole version 2, `PROTOCOL.md` aligné, écarts de J1-S2)

**Fait.**

- **Protocole version 2** (`PROTOCOL_VERSION = 2`, `packages/protocol/src/client/`). Aucun champ retiré ni renommé ; champs ajoutés :
  - `round.betting` : `publicConfig` (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet`) — D-046, EC-35 ;
  - `state.sync` : `publicConfig` dans les quatre formes de `round` (D-046) ; `previousRoundBets` (EC-27) ; dans une mise (`bets`, `previousRoundBets`), `multiplier` et `payout` sont renseignés si et seulement si `status` vaut `CASHED` (EC-27, EC-38 en partie) ;
  - `bet.cancel` : `requestId` (EC-28) ; `bet.cancelled`, `bet.cancel_rejected` : `requestId` ;
  - `history.rounds` : `openRoundId` ; le schéma refuse une liste qui contient cette manche, ou deux fois la même manche (EC-25).
- Une seule définition : `publicConfig` est `publicGameConfigSchema` de `src/shared/` ; les paramètres du tirage sont `roundDrawParametersSchema.entries` (`roundDrawParametersEntries` de `src/client/` est supprimé) ; `HISTORY_MAX_ROUNDS` reprend `RECENT_ROUNDS_MAX`. Nouveaux exports : `liveRoundEntries`, `openRoundIdOf`, exemple `STATE_SYNC_EXAMPLES.AFTER_CASHOUT`.
- `test-helpers.ts` supprimé : chaque aide n'était utilisée que par un fichier de test et y est maintenant ; plus rien de ce nom dans `dist/` (sans toucher `tsconfig.build.json`, hors de mon périmètre aujourd'hui).
- Exemple de `bet.cashed` : `balance` passe de 25 370 à 24 000 (dernier solde lu au portefeuille, sans le gain non encore crédité) — EC-42, côté document.
- `docs/PROTOCOL.md` : version 2 et tableau des changements (§3.1) ; §2.2 cite D-045 ; §2.3 réécrit (idempotence des trois demandes, rejeu de `bet.cancel`) ; §2.4 réécrit (quatre messages portent un résultat, règle de `history.rounds` : la contradiction relevée par EC-25 est supprimée) ; §2.6 nouveau (**une mise refusée ou annulée libère son emplacement** : décision produit du jour, Q-17, EC-24) ; §5.3 (ce que le client ne doit pas afficher « perdu » sans confirmation) ; §5.12 et §6.8 (sources : `PublicRoundSnapshot`, `playerState`, `recentRounds`, D-047) ; §6 (ajouts validés, D-044) ; §6.4 corrigé (réserve 1 de D-044, renvoi à J2-Y1) ; §7.1 nouveau (qui construit chaque message, D-053, `ARCHITECTURE.md` §8.8) ; §8 mis à jour.

**Écarts de J1-S2.**

| Écart | État |
| --- | --- |
| EC-25 | **Traité** dans le schéma et le document. Limite : un message isolé ne connaît pas l'état du serveur ; le schéma oblige l'émetteur à nommer la manche en cours et refuse la liste qui la contient. Un serveur qui mentirait sur `openRoundId` reste à observer (J3-S2) ; le client compare `openRoundId` à son `state.sync` |
| EC-28 | **Traité** côté client (`requestId`). La clé d'idempotence de l'annulation reste la mise ; le rejeu redonne `bet.cancelled`. Reste à Awa : confirmer dans le contrat interne (ci-dessous) |
| EC-27 | **Traité côté protocole** pour la reconnexion (`previousRoundBets`) et par une règle client (§5.3) pour le `bet.cashed` perdu. **Non traité** : la source (`playerState`, demande à Awa) et le joueur resté connecté sans reconnexion (J2-Y1) |
| EC-35 | **Traité** (`publicConfig`) |
| EC-41 (1) | **Traité** (§6) |
| EC-42 | Document corrigé ; l'affichage du solde après crédit reste à J2-Y1 |
| EC-38 | En partie (`CASHED` ⇔ gain). La cohérence statut de mise / état de manche n'est pas mise dans le schéma : les deux lectures de la passerelle ne sont pas simultanées, un schéma strict refuserait des messages honnêtes. À traiter en J3-Y1 |
| EC-29 | **Non traité** : `REQUEST_ID_CONFLICT` absent de `CashoutRejectionCode` (`src/shared/`) ; le document ne l'annonce plus pour `bet.cashout` |
| EC-23, EC-30, EC-36 | Non traités : J3-Y1 |

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28).

- `npm run lint` : réussite. `npm run build` : réussite ; aucun fichier `test-helpers` dans `packages/protocol/dist/`.
- `npm test -w @shivala/protocol` : réussite. `round.betting` sans `publicConfig`, ou avec `maxRoundExposure` dans `publicConfig`, est refusé ; tous les blocs JSON de `PROTOCOL.md` valident.
- `npm test` (tout le dépôt) : **25 tests en échec, tous dans `tests/src/contracts/`** (3 l'étaient avant mes changements) ; aucun échec ailleurs.
- `npm run typecheck` : **échec dans un seul fichier, `tests/src/contracts/secrecy-monitor.test.ts`** (12 erreurs : ses messages n'ont pas `publicConfig`, `previousRoundBets`, `openRoundId`). Les neuf autres espaces de travail passent.

**Tests de `tests/src/contracts/` que mes changements font échouer** (22 ; je n'y ai pas touché).

- `secrecy.test.ts` (4) : « carry exactly the reviewed fields » (+22 champs : `publicConfig/*` de `round.betting` et de `state.sync` `BETTING`/`RUNNING`, `previousRoundBets/[]/*`, `requestId` de `bet.cancelled` et `bet.cancel_rejected`) ; « no numeric field other than the reviewed ones » (`growthRatePerMs`, `minBet`, `maxBet`, `maxPayoutPerBet`) ; les deux comptages de champs plantés (1885 → 2030 ; 1015 → 1305).
- `secrecy-monitor.test.ts` (12, toutes les séquences) : `state.sync` sans `publicConfig` ni `previousRoundBets`, `round.betting` sans `publicConfig`, `history.rounds` sans `openRoundId`.
- `draw-parameters.test.ts` (2) : « history.rounds, every entry » et « NOT guaranteed by the contract… » : `history.rounds` construit sans `openRoundId`, et avec deux entrées de même `roundId`.
- `idempotency.test.ts` (2) : « bet.cancel has no requestId » (champ ajouté) ; `it.fails` EC-28 devenu rouge (écart corrigé).
- `documents.test.ts` (2) : `it.fails` EC-25 et EC-41 devenus rouges (écarts corrigés).

**Non vérifié.**

- Rien n'a circulé sur un vrai WebSocket ; `previousRoundBets` n'a pas de source tant que `playerState` n'est pas étendu ; la règle du §5.3 n'a été exécutée par aucun client.
- `publicConfig.growthRatePerMs` est un nombre à virgule : son aller-retour JSON n'est testé que sur la valeur d'essai `0.00006`.

**En suspens.** `CHANGELOG.md` (entrée « protocole version 2 ») et `packages/protocol/README.md` (encore « version 1 », cite `test-helpers`) : hors de mon périmètre aujourd'hui.

**Demandes aux autres.**

- **À Awa** — (1) `playerStateResponseSchema` : rendre aussi les mises du joueur dans la dernière manche terminée (source de `previousRoundBets`), ou refuser le champ. (2) Rejeu de `bet.cancel` : confirmer « première réponse » (`ACCEPTED`) pour une mise déjà annulée ; le commentaire de `BET_NOT_ACTIVE` dit l'inverse. (3) EC-29 : `REQUEST_ID_CONFLICT` pour `bet.cashout`, et portée d'un `requestId`. (4) Relecture de la version 2, entrée de `CHANGELOG.md`, README du paquet. (5) `ARCHITECTURE.md` §8.8 : `bet.cancelled` et `bet.cancel_rejected` portent maintenant le `requestId` reçu par la passerelle.
- **À Seydou** — réexaminer les 22 tests ci-dessus et le fichier qui ne compile plus ; `secrecy-monitor.ts` peut s'appuyer sur `openRoundId` et `openRoundIdOf`.
- **À Mariam** — une mise refusée ou annulée libère son emplacement : la contrainte d'unicité de J2-M1 ne porte que sur les mises en attente ou actives.
- **À Inès** — `PROTOCOL.md` §5.3 (mise « à confirmer ») et §6.8 (contrôle de `openRoundId`).

**Questions pour le décideur produit.** Aucune nouvelle.

## 2026-11-28 — Yao — tâche J1-CY2 (`PROTOCOL.md` corrigé d'après D-054 à D-062, protocole version 3)

**Contradiction résolue.** En J1-CY1 j'avais ajouté `requestId` à `bet.cancel`, `bet.cancelled` et `bet.cancel_rejected` (EC-28). D-062, prise en parallèle, décide l'inverse : `bet.cancel` sans `requestId` est une exception voulue à SPEC §1. L'architecte a tranché : D-062 s'applique. **Le champ est retiré des trois messages.** Pour les réponses, j'ai suivi `ARCHITECTURE.md` §8.8 à la lettre : `bet.cancelled` et `bet.cancel_rejected` se construisent à partir de la « réponse HTTP de `cancelBet` », sans la mention « et `requestId` de la demande » que porte la ligne de `bet.accepted` ; `cancelBetRequestSchema` et `cancelBetResponseSchema` n'ont pas ce champ. Ma demande 5 de J1-CY1 (porter le `requestId` dans §8.8) est sans objet.

**Fait.**

- **Protocole version 3** (`PROTOCOL_VERSION = 3`). C'est la seule exception à « aucun champ ajouté ni retiré » de la fiche : elle rétablit l'état décidé.
  - `bet.cancel` : `{ type, betId }`. `bet.cancelled` : `{ type, betId, roundId, balance }`. `bet.cancel_rejected` : `{ type, betId, code }`.
  - `state.sync` : mêmes champs. `bets` et `previousRoundBets` portent les deux contrôles de leur source `playerStateResponseSchema` : aucune mise `CANCELLED` (`holdsSlot`), une mise au plus par manche et par emplacement (D-054, D-062).
- **`PROTOCOL.md`**, les cinq points de la fiche : §2.3 réécrit (`REQUEST_ID_CONFLICT` pour `bet.place` seulement ; `requestId` unique pour tout le jeu, tiré d'un générateur cryptographique ; `bet.cancel` sans `requestId` et les trois règles de réponse à un rejeu) ; §2.4 (règle de `history.rounds` dans les termes de EC-25) ; §5.10 (plus de « rien ne reste débité » : mise refusée, tout prélèvement annulé ; paragraphe `WALLET_UNAVAILABLE`, W-3) ; §5.11 (`balance` : dernier solde rendu par le portefeuille, jamais augmenté du gain ; l'exemple à 24 000 était déjà corrigé en J1-CY1) ; §2.6 (`SLOT_TAKEN`, nouveau `requestId`, instant de libération, `INSUFFICIENT_FUNDS` possible : D-054).
- **Ce que le joueur voit de D-055 et D-056** : §5.1 (préavis de 24 heures sur `houseEdgeBps` et `maxMultiplierCents`) et §6.4 (journal public des manches invalidées, deux motifs). Leurs messages et `reason` dans `round.voided` sont annoncés « à venir (J2-Y1) » ; **aucun message n'est créé**.
- §3.2 (changements de la version 3), §5.7, §5.12, §6.1, §6.2, §6.6, §7.1, §8 mis en accord. Commentaires de `src/client/` alignés (D-054, D-057, D-062).

**Réponses d'Awa à mes demandes de J1-CY1, telles que je les lis.** Son entrée J1-A3 a été écrite en parallèle de la mienne : elle ne répond pas à mes demandes une à une, mais ses décisions les couvrent.

| Demande | Réponse lue | Ce que j'ai fait |
| --- | --- | --- |
| 1. Source de `previousRoundBets` | **Acceptée, avec une modification** : `playerState` rend les mises de la manche en cours et de la dernière manche terminée (D-062, EC-27), mais jamais une mise `CANCELLED` et une au plus par manche et par emplacement (D-054) | Champ gardé ; description « quel que soit leur statut » supprimée ; mêmes contrôles dans le schéma client |
| 2. Rejeu de `bet.cancel` | **Décidée** (D-062) : `ACCEPTED` à chaque rejeu d'une annulation réussie ; refus non mémorisé ; `BET_NOT_ACTIVE` pour une mise `CANCELLED` autrement | Écrit en §2.3, §6.1, §6.2 |
| 3. EC-29 | **Décidée** (D-062) : portée globale ; pas de `REQUEST_ID_CONFLICT` pour `bet.cashout` | Écrit en §2.3 |
| 4. Relecture de la version 2, `CHANGELOG.md`, README du paquet | **Pas de réponse** | Rien ; voir « En suspens » |

**Objection et ambiguïtés (rien n'a été contourné).**

- **Pas de risque pour l'argent du joueur** à retirer `requestId` de `bet.cancel` : la mise est la clé, le `txId` de l'annulation en dérive, un rejeu tardif vise l'ancien `betId` et ne peut pas toucher la mise neuve placée sur l'emplacement libéré (nouveau `betId`, D-054). Je n'ai donc pas d'objection de fond.
- **Un coût d'affichage, à connaître** : un `error` (`SERVICE_UNAVAILABLE`, `RATE_LIMITED`) qui répond à un `bet.cancel` ne peut plus nommer la demande (`requestId` `null`, et `error` n'a pas de `betId`). Avec deux annulations en attente, le client ne sait pas laquelle a échoué. Règle écrite (§2.3, §6.6) : il rejoue l'annulation de chaque mise en attente de réponse, ce qui est sans effet sur l'argent. Si Awa préfère un `betId` nullable dans `error`, c'est un changement de message, à décider avec J2-Y1.
- **Ambigu 1 — forme des réponses.** D-062 ne parle que de la demande. J'ai déduit le retrait sur `bet.cancelled` et `bet.cancel_rejected` de §8.8 et du contrat interne. À confirmer par Awa.
- **Ambigu 2 — `previousRoundBets` quand `round` est `CRASHED` ou `SETTLED`.** « La dernière manche terminée » de `playerState` est alors `round` lui-même : ses mises vont dans `bets`, et `previousRoundBets` est vide (la manche d'avant n'est pas rendue). Je l'ai écrit ainsi (§5.12). Si « terminée » veut dire `SETTLED` seulement, le découpage change : à préciser par Awa ou Mariam (J2-M3) avant J2-Y1.
- **Ambigu 3 — contrôles ajoutés à `state.sync`.** La fiche disait « commentaires et exemples seulement ». Les deux contrôles ne changent aucun champ mais refusent désormais une liste avec une mise `CANCELLED` ou deux mises sur un emplacement : je les ai jugés nécessaires pour que le message ne promette pas plus que sa source. À retirer si Awa préfère attendre la refonte de J2-Y1.
- **Mise refusée absente de `state.sync`.** Conséquence de D-054 : un joueur dont le `bet.rejected` s'est perdu et qui se reconnecte ne voit plus trace de cette mise ; il voit son emplacement libre et son solde. C'est cohérent, mais le panneau (J4-I4) doit traiter « mise envoyée, absente de `state.sync` » comme refusée ou jamais reçue, et rejouer le même `requestId` pour connaître la réponse.

**Vérifié** (exécuté depuis la racine de ma copie le 2026-11-28, après `npm ci`).

- `npm run typecheck -w @shivala/protocol` : réussite. `npm test -w @shivala/protocol` : 16 fichiers, 861 tests, tous réussis. `npm run lint` : réussite. `npm run build` : réussite.
- `npm test` (tout le dépôt) : 56 fichiers, 1 518 tests : **33 en échec, tous dans `tests/src/contracts/`** (35 avant mes changements) ; aucun échec ailleurs.
- `npm run typecheck` (tout le dépôt) : échec dans le seul `tests/src/contracts/secrecy-monitor.test.ts` (12 erreurs, déjà là avant moi).

**Pour Seydou (J1-CS1).** Je n'ai pas touché `tests/`.

- `idempotency.test.ts` : « bet.cancel has no requestId; its only key is the mandatory betId » **repasse** ; l'`it.fails` EC-28 **repasse aussi**, parce que `bet.cancel` n'a de nouveau pas de `requestId`. La fiche annonçait qu'il deviendrait rouge : ce n'est pas le cas. EC-28 est clos **par décision** (D-062, exception voulue), pas par un champ : ce test est à réécrire, pas à attendre.
- L'`it.fails` EC-29 teste un refus pour `bet.cashout` que D-062 écarte : même remarque. L'`it.fails` EC-25 est rouge depuis J1-CY1.
- `secrecy.test.ts` : la liste des champs revus perd `requestId` pour `bet.cancelled` et `bet.cancel_rejected` ; les comptages de champs plantés changent encore.
- `state.sync` refuse maintenant une mise `CANCELLED` et deux mises sur le même emplacement d'une manche.

**Non vérifié.** Rien n'a circulé sur un vrai WebSocket. La règle de rejeu de `bet.cancel` est décrite ; son code est celui de J2-M3. La répartition de `playerState` entre `bets` et `previousRoundBets` n'a été exécutée que dans un test du paquet, sur des données écrites à la main.

**En suspens.** `CHANGELOG.md` (versions 2 et 3 du protocole) et `packages/protocol/README.md` : hors de mon périmètre. Le commentaire de `BET_NOT_ACTIVE` dans `src/shared/error-codes.ts` dit encore « already cashed, cancelled… » sans distinguer l'annulation réussie du joueur, qui répond `ACCEPTED` (D-062) : à Awa.

**Demandes aux autres.**

- **À Awa** — confirmer les ambiguïtés 1 à 3 ; `CHANGELOG.md` et README du paquet (version 3) ; commentaire de `BET_NOT_ACTIVE`.
- **À Mariam (J2-M3)** — `playerState` : dire quelle est « la dernière manche terminée » quand la manche en cours est `CRASHED` (ambiguïté 2).
- **À Inès (J4-I2, J4-I4)** — `bet.cancel` n'a pas de `requestId` : la demande en attente se suit par `betId` ; après un `error` sans `requestId`, rejouer les annulations en attente ; texte du refus `WALLET_UNAVAILABLE` : « mise refusée, tout prélèvement est annulé », jamais « rien n'a été débité ».

**Questions pour le décideur produit.** Aucune nouvelle.

## 2026-11-28 — Seydou — tâche J1-CS1 (réexamen des tests de contrat après la clôture, avis sur le jalon 1)

Branche `j1/seydou-cs1`, où sont intégrés J1-A3, J1-CY1, J1-CY2, J1-CM1 et J1-CK1. Je n'ai modifié que `tests/`, `docs/TEST-REPORT.md` et cette entrée. Je n'ai repris aucun verdict d'un développeur sans le contrôler.

**Fait.**

- **Examen de chaque ajout avant de toucher une liste figée** (`TEST-REPORT.md` §5.6) : `publicConfig`, `previousRoundBets`, `openRoundId`, `engineEpoch`, `seq`, le curseur des événements, les deux clés Redis, les routes `recentRounds`, `voidedRounds` et `drawParameterSchedule`, les réponses non strictes du portefeuille, `playerId` dans `rollback`. Aucun ne peut porter le point d'arrêt ou la graine d'une manche non terminée d'après son schéma. Deux routes portent des graines **par conception** ; que la manche en cours n'y figure pas est une condition d'exécution, qu'aucun schéma interne ne montre.
- **`event-order.test.ts` réécrit** : contrôle indépendant de D-058 et D-059 (classement sur 1 575 cas contre ma lecture du document, table des effets relue case par case, modèle d'un moteur et d'un service de mises, **40 320 ordres d'arrivée** essayés sur une manche et 2 400 livraisons de 400 histoires générées). Aucun ordre d'arrivée ne perd un gain ni ne rembourse une mise jouée. EC-22 est clos pour la règle.
- **`closing-decisions.test.ts` (nouveau)** : D-054, D-055, D-056 vus de l'extérieur.
- **`secrecy-monitor.ts`** : deux règles de plus (`OPEN_ROUND_MISSTATED`, `ROUND_PARAMETERS_CHANGED`) et un cas ajouté à `OUTCOME_BEFORE_END` (mise `LOST` ou `REFUNDED` d'une manche encore ouverte).
- Les sept autres fichiers remis en état ; 13 `it.fails` devenus des tests ordinaires après contrôle de la correction.
- **`TEST-REPORT.md`** : matrice (§1, nouveau §1.4 pour D-054 à D-062), état de EC-19 et EC-20 (§4.5), **état de EC-21 à EC-42 (§4.7)**, **neuf écarts nouveaux EC-43 à EC-51 (§4.8)**, §5.6, §5.7, §6, §7, et **§8 : avis sur la clôture du jalon 1**.

**État des écarts** (détail et preuve : `TEST-REPORT.md` §4.5, §4.7).

- **Clos** : EC-19, EC-20 (bibliothèque et outil), EC-22 (règle), EC-23 (décision), EC-24, EC-25 (schéma et document), EC-28, EC-29, EC-35, EC-37, EC-42.
- **Partiels** : EC-21, EC-27, EC-31, EC-33, EC-39, EC-41.
- **Tranchés, à prouver sur des services** : EC-26, EC-30, EC-32, EC-40.
- **Ouverts** : EC-12, EC-34, EC-36, EC-38.
- **Réponses contestées par Awa** (EC-29 ; EC-41 point 2) : je les accepte toutes les deux. Je n'en conteste aucune.

**Écarts nouveaux** (`TEST-REPORT.md` §4.8).

| N° | En une ligne | Avant | Pour |
| --- | --- | --- | --- |
| EC-44 | Soumettre une mise, c'est deux écritures (base, flux) ; un arrêt entre les deux fait rembourser une mise que le moteur joue, ou bloque la manche. Rien ne fixe l'ordre ni la reprise | J2-M3, J2-M4 | Awa, Mariam |
| EC-43 | `classifyEngineEvent` répond « doublon » pour un événement étranger à une position déjà appliquée ; la parade n'est que dans un commentaire | J2-M4 | Awa, Mariam |
| EC-50 | Portefeuille : refus, requêtes rejetées et réponse de session ne nomment rien ; D-050 dit « rien n'a été fait » d'un `REPLAYED_REQUEST`, qui dit le contraire | J2-M3 pour ce dernier point | Awa, Mariam |
| EC-45 | Le préavis de 24 heures se contourne par `maxPayoutPerBet`, `maxRoundExposure`, `maxBet`, qu'il ne lie pas | mise en ligne | Décideur produit, Awa |
| EC-46 | Le préavis n'est pas vérifiable de l'extérieur : calendrier plafonné à 50 sans curseur, manche archivée sans instant d'ouverture, annonce déclarée par l'émetteur | mise en ligne | Awa, Mariam, Yao |
| EC-47 | Journal des manches invalidées : pas de `chainIndex` dans l'historique, doublons et totaux incohérents acceptés | mineur | Awa, Yao |
| EC-48 | `publicConfig` accepte `minBet` > `maxBet` | mineur | Awa, Yao |
| EC-49 | La forme d'un `requestId`, unique pour tout le jeu, n'est pas imposée | mineur | Awa, Yao, Inès |
| EC-51 | `verify-round` sort avec le code 0 sans rien vérifier si un argument vaut `-h` | mineur | Koffi |

**Avis sur la clôture du jalon 1 : oui, sous réserves** (`TEST-REPORT.md` §8). La fusion dans `main` n'est bloquée par rien. Trois réserves sont à lever avant J2-M3 et J2-M4 : EC-44, EC-43, EC-50 (point b).

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- Avant mon travail : `npm test` : 33 tests en échec, tous dans `tests/src/contracts/` ; `npm run typecheck` : échec dans `secrecy-monitor.test.ts`.
- Après : `npm run typecheck` : réussite. `npm run lint` : réussite, aucune erreur ni avertissement. `npm run build` : réussite. `npm test` : **57 fichiers, 1 625 tests : 1 585 réussis, 0 en échec, 12 écarts attendus, 28 à faire.** Dans `tests/src/contracts/` : 245 réussis, 12 écarts attendus, 28 à faire.
- Les 12 `it.fails` exécutés une fois comme des tests ordinaires : chacun échoue sur l'assertion voulue.
- `comparison.test.ts` (oracle contre `@shivala/fairness`) : 21 tests, 0 écart, inchangé.
- Outil `verify-round` compilé, huit commandes à la main sur les graines de `FAIRNESS.md` §5.1 : « manche vérifiée » code 0 ; sans `--crash-point` et marge fausse : « non comparé » code 3 ; marge fausse avec `--crash-point` : échec code 1 ; chaînage faux : code 1 ; `--crash-point` mal formé ou vide : code 2 ; **`--salt -h` avec marge et point d'arrêt faux : code 0** (EC-51).

**Non vérifié.**

- Aucun service n'existe : D-058 est vérifiée sur **mon modèle**, pas sur le code de J2-M4. L'écriture conditionnelle du moteur (D-059), le verrou commun aux répliques, le déclencheur du préavis, l'index partiel et le compteur d'exposition ne sont pas écrits ; rien n'a tourné sur Redis ni sur PostgreSQL.
- D-060 et D-061 ne changent aucun contrat : je n'ai rien pu en contrôler.
- `readWalletResponse` n'a lu que des réponses que j'ai fabriquées ; rien ne l'appelle encore. Le portefeuille réel n'a été confronté à rien. Je ne sais pas quelle version de `WALLET-API.md` l'équipe portefeuille a reçue.
- Les essais de l'outil `verify-round` sont manuels : sa fonction d'entrée n'est pas exportée, ils ne sont pas dans `npm test`.
- Les trois ambiguïtés que Yao adresse à Awa ne sont pas tranchées : mes tests fixent l'état actuel du code.

**En suspens.** 28 `it.todo`, chacun avec sa tâche (J2-S1 pour la plupart). Simulation de 10 millions de manches : J5-S1.

**Demandes aux autres.**

- **À Awa** — avant J2-M3 et J2-M4, une réponse écrite à EC-44, EC-43 et EC-50 (b). Avant la publication de `0.1.0` : `CHANGELOG.md` et le README de `@shivala/protocol`, qui décrivent encore le protocole version 1 et le contrat `draft.1` (EC-41, point 6 ; test `it.fails`). Reporter à l'index des questions Q-21 ci-dessous. Commentaires de `alerts.ts` : `ENGINE_EVENT_GAP` et `ENGINE_SEQUENCE_CONFLICT` parlent de « la manche », `seq` est global.
- **À Mariam** — J2-M2 : que le portefeuille simulé sache aussi **croiser deux réponses** et **rejouer une requête déjà reçue** (EC-50). J2-M4 : garder l'`eventId` de chaque position appliquée (EC-43). J2-M5 : le calendrier doit pouvoir montrer **tous** les changements en attente (EC-46).
- **À Koffi** — EC-51 ; J2-K3 : l'écriture conditionnelle est la seule protection réelle contre deux moteurs actifs (démonstration : `event-order.test.ts`, « second rampart »).
- **À Yao** — J2-Y1 : `chainIndex` dans l'historique, instant d'ouverture d'une manche archivée (EC-46, EC-47) ; reprendre la garde `openRoundId` dans le message du journal des manches invalidées ; EC-38 étendu à `previousRoundBets`.
- **À tous** — une tâche de J2 qui ferme un `it.todo` de `tests/src/contracts/` le dit dans son entrée de journal.

**Questions pour le décideur produit.**

- **Q-21** — Le préavis de 24 heures doit-il couvrir aussi le gain maximal par mise (`maxPayoutPerBet`), le plafond par manche (`maxRoundExposure`) et la mise maximale (`maxBet`) ? Aujourd'hui ces trois valeurs changent d'une manche à l'autre sans préavis, et les baisser pour une manche choisie produit l'effet d'une baisse du multiplicateur maximal, que le préavis interdit (EC-45). Le plafond par manche n'est publié nulle part. *Recommandation : oui pour les trois ; à défaut, publier le plafond par manche avec chaque manche et tracer publiquement chaque changement.*
- **Rappel, déjà posé** — la version de `WALLET-API.md` que l'équipe portefeuille a en main (Q-15), et la réponse à P-3 : c'est le seul point qui bloque la mise en ligne sans dépendre de nous.

## 2026-11-28 — Awa — J2-A1 (commande de tests d'intégration) et réponses aux réserves du testeur à l'ouverture du jalon 2

Branche `j2/awa-a1`, partie de `main` (jalon 1 fusionné). Mariam (J2-M1, J2-M2), Koffi (J2-K1) et Yao (J2-Y1) travaillent en parallèle : je n'ai lu ni modifié leurs copies. Je n'ai touché ni `tests/`, ni `TEST-REPORT.md`, ni `PROTOCOL.md`, ni `WALLET-API.md`, ni `src/client/`.

**Fait.**

- **Trois décisions du décideur produit (Oumarou Sabaly), 2026-11-28 au soir, inscrites.** D-063 : le préavis de 24 heures s'étend à `maxPayoutPerBet`, `maxBet` et `maxRoundExposure` (Q-21, EC-45) ; **Q-19, la fréquence des changements, n'est pas décidée et reste ouverte**. D-066 : un gain dont le crédit est refusé est versé par le service client de Bet360 sous 24 heures ; alerte immédiate et état consultable (Q-20, EC-39). D-069 : c'est la version `1.0.0-draft.2` de `WALLET-API.md` qui a été remise au décideur pour transmission à l'équipe portefeuille.
- **Réponses aux réserves 1 à 5 du testeur** (`TEST-REPORT.md` §8.3), chacune par une décision et, quand il le fallait, par le contrat et son test.

| Réserve | Réponse | Décision | Contrat |
| --- | --- | --- | --- |
| 1 — EC-44 | **La marque « soumise » en base d'abord, `bets.bet_placed` ensuite**, et l'événement est réémis au démarrage puis périodiquement tant que le moteur n'a pas répondu (règles S-1 à S-7). O-7 est reformulé : après le départ, plus aucune mise n'est *marquée* ; l'événement d'une mise déjà marquée peut encore partir, et le moteur la refuse. `engine.bet_registered` sur une mise non marquée reste une anomalie | D-064 | `BET_SUBMISSION_WRITE_ORDER`, `owesBetPlacedEvent`, alerte `BET_SUBMISSION_UNANSWERED` |
| 2 — EC-43 | **Nouvelle fonction `resolveEngineEvent`** : à une position déjà appliquée, doublon seulement si même `eventId` et même époque que l'enregistrement de la position ; sinon, ou sans enregistrement, `CONFLICT`. **Le service garde toutes les positions, sans purge.** `classifyEngineEvent` reste la règle de position (signature inchangée) | D-065 | `resolveEngineEvent`, `appliedEngineEventSchema` |
| 3 — EC-50 (b) | Un débit rejeté (`ERROR`, tous codes) se traite **comme une issue inconnue** : refus `INTERNAL_ERROR`, plus aucun débit, annulation envoyée et rejouée. **La ligne de D-050 est corrigée** | D-067 | `DEBIT_OUTCOMES`, `ROLLBACK_DUTY_BY_DEBIT_OUTCOME`, `debitOutcomeRequiresRollback` |
| 4 — EC-41 (6) | `CHANGELOG.md` et le README de `@shivala/protocol` décrivent le protocole version 3 et le contrat `draft.2` ; plus aucun « changement annoncé, pas encore fait » | D-069 | — |
| 5 — ambiguïtés de Yao | (1) réponses à `bet.cancel` sans `requestId` : **confirmé**. (2) « dernière manche terminée » : remplacé par **les deux manches les plus récentes enregistrées, quel que soit leur état** ; `previousRoundBets` n'est donc plus vide quand `round` est lui-même arrêté. (3) contrôles ajoutés à `state.sync` : **conservés** | D-068 | `PLAYER_STATE_ROUNDS`, contrôle de `playerStateResponseSchema` |

- **Réponses à EC-46 à EC-51** (D-069) : EC-48 **fermé** dans le contrat (`publicGameConfigSchema` refuse une configuration publique qui se contredit) ; EC-41 (7) **fermé** (commentaires des deux alertes) ; EC-46 et EC-47 **attribués**, avec une révision groupée de `drawParameterSchedule` et de l'historique à la validation de J2-Y1 ; EC-49 **accepté pour J2**, à fermer par la proposition J2-Y1 ; EC-51 **attribué à Koffi**. Le reste de EC-50 est attribué dans D-067.
- **J2-A1.** `npm run test:integration` : `vitest.integration.config.ts`, `scripts/integration/` (contrôle de l'infrastructure, préparation par fichier, trois fichiers de tests de contrôle), `scripts/dev-infra-local.sh` et les commandes `npm run dev:infra:local` / `dev:infra:local:down`. Convention écrite : `CONVENTIONS.md` §8. `npm test` exclut `*.integration.test.ts`.
- **Documents.** `DECISIONS.md` (D-063 à D-069, ligne de D-050), `ARCHITECTURE.md` (§5.6, §5.9, §8.1, §8.2, §8.3 avec le tableau S-1 à S-7, §8.7, §8.9), `GAME-RULES.md`, `CONVENTIONS.md` §8, `PLAN.md` (état des tâches de J1 et J2, quinze fiches complétées par « Ajout J2-A1 », §1.5, §9, §10), `README.md`, `CHANGELOG.md`, README de `@shivala/protocol`, index des questions ci-dessus.

**Ce qui a changé dans les contrats — liste exacte, pour Seydou, Mariam, Koffi et Yao.**

| Où | Ajout ou changement |
| --- | --- |
| `shared/draw-parameter-notice.ts` | **`NOTICE_BOUND_GAME_CONFIG_KEYS` : cinq clés** au lieu de deux (`houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`). Nouveaux : `DRAW_PARAMETER_GAME_CONFIG_KEYS`, `NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS`, `noticeBoundChangeSchema`, `noticeBoundLimitsSchema`. `drawParameterChangeSchema` devient un alias de `noticeBoundChangeSchema` et accepte les cinq clés |
| `internal/bets-api.ts` | `drawParameterScheduleResponseSchema` : **nouveau champ obligatoire `currentLimits`** (`maxPayoutPerBet`, `maxBet`, `maxRoundExposure`) ; `changes` accepte les cinq clés. `playerStateResponseSchema` : un contrôle de plus (mises de deux manches au plus), `PLAYER_STATE_ROUNDS` ; commentaire réécrit (deux manches les plus récentes) |
| `internal/event-order.ts` | Nouveaux : `resolveEngineEvent`, `appliedEngineEventSchema`, `BET_SUBMISSION_WRITE_ORDER`, `owesBetPlacedEvent`. **Inchangés : `classifyEngineEvent` (signature et résultats), `ENGINE_EVENT_DISPOSITIONS`, `ENGINE_EVENT_BET_EFFECTS`** |
| `shared/transitions.ts` | Nouveaux : `DEBIT_OUTCOMES`, `ROLLBACK_DUTY_BY_DEBIT_OUTCOME`, `debitOutcomeRequiresRollback`. La table des transitions ne change pas ; le sens de `DEBIT_UNRESOLVED_AT_CLOSE` est élargi au débit rejeté |
| `shared/refused-credit.ts` (nouveau) | `REFUSED_CREDIT_PAYOUT_DEADLINE_MS`, `refusedCreditPayoutDueAtMs`, `REFUSED_CREDIT_PAYOUT_STATUSES`, `refusedCreditPayoutStatusSchema`, `refusedCreditSchema`, `refusedCreditsReportSchema`, `isRefusedCreditPayoutOverdue`, `REFUSED_CREDIT_EXAMPLE`. Aucun champ ne peut porter une graine ou un point d'arrêt (mon affirmation ; à contrôler) |
| `shared/alerts.ts` | **Trois codes de plus, quinze en tout** : `CREDIT_REFUSED_PAYOUT_DUE` (immédiate), `REFUSED_CREDIT_PAYOUT_OVERDUE` (seuil), `BET_SUBMISSION_UNANSWERED` (seuil). Commentaires de `ENGINE_EVENT_GAP` et `ENGINE_SEQUENCE_CONFLICT` corrigés |
| `shared/game-config.ts` | `publicGameConfigSchema` : deux contrôles de cohérence (`minBet ≤ maxBet ≤ maxPayoutPerBet`). Il sert `publicConfig` de `round.betting`, `state.sync` et `PublicRoundSnapshot` : **mêmes champs, mais une valeur incohérente ne valide plus** |
| `shared/error-codes.ts` | Commentaire de `BET_NOT_ACTIVE` seulement |
| `internal/examples.ts` | `currentLimits` dans `BETS_API_EXAMPLES.drawParameterScheduleResponse` |
| Inchangés | Les événements `engine.*` et `bets.*`, la commande d'encaissement, `PublicRoundSnapshot` (champs), les clés Redis, les routes, les codes d'erreur, **tous les fichiers de `src/client/`** : protocole version 3 |

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- `npm run typecheck` : réussite. `npm run lint` : réussite, aucun avertissement. `npm run build` : réussite.
- `npm run test:integration`, contre un PostgreSQL **16.15** et un Redis **7.0.15** locaux lancés par `scripts/dev-infra-local.sh` (ports 55410 et 63710, dossier temporaire) : **3 fichiers, 10 tests, tous réussis**. Aussi exécuté avec un seul processus (`--no-file-parallelism`) : même résultat, donc l'isolation tient quand deux fichiers se suivent dans le même processus. Après l'exécution : aucune base `shivala_it_*` restante.
- Sans infrastructure : arrêt avant le premier test, code de sortie 1, message qui nomme le service et l'adresse (essayé : PostgreSQL sur un port fermé, Redis sur un port fermé, variables absentes et pas de `.env`).
- `npm test` : 59 fichiers, 1 656 tests : **1 613 réussis, 6 en échec, 9 écarts attendus, 28 à faire**. Aucun test d'intégration n'y est exécuté (`vitest list` : 0). `@shivala/protocol` seul : 18 fichiers, 892 tests, tous réussis.
- **Les six échecs sont tous dans `tests/src/contracts/`, tous causés par mes changements ; je n'ai modifié aucun de ces tests.**

| Fichier | Test | Pourquoi il échoue |
| --- | --- | --- |
| `closing-decisions.test.ts` | « the notice is a constant of the code — 24 hours — and binds the two draw parameters, and only them » | Liste figée à deux clés ; elle en a cinq (D-063) |
| `closing-decisions.test.ts` | `it.fails` « EC-45 — every key that caps what a bet or a round can pay should be bound by the notice… » | L'écart est fermé : le test attendu en échec réussit |
| `documents.test.ts` | `it.fails` « EC-41 (6) — CHANGELOG.md and the README of @shivala/protocol should describe the contracts as they are… » | L'écart est fermé |
| `secrecy.test.ts` | `it.fails` « EC-48 — the public configuration of a round should be refused when it contradicts itself… » | L'écart est fermé |
| `secrecy.test.ts` | « the chain cursor, the event cursor, the configuration snapshot and the routes that carry no outcome have no field for it » | Liste figée des champs de `drawParameterSchedule` ; quatre noms de plus (`currentLimits`, `maxBet`, `maxPayoutPerBet`, `maxRoundExposure`) |
| `spec-coverage.test.ts` | « D-055, D-056, D-058 to D-060: the alerts these decisions require all have a stable code » | Liste figée à douze codes ; il y en a quinze |

**Non vérifié.**

- **Rien n'a tourné sur les images de `docker-compose.yml`** : pas de démon Docker ici. `npm run dev:infra` n'a pas été exécuté ; le critère de J1-M2 est prouvé sur PostgreSQL 16, pas 17. Je l'ai sorti des conditions de J2-M1 et mis dans celles de la clôture du jalon (J2-A2).
- `scripts/dev-infra-local.sh` n'a été essayé que sous Linux, en `root` (PostgreSQL lancé sous l'utilisateur `postgres`), avec des ports choisis ; ni sous un compte ordinaire, ni sous macOS, ni avec les ports par défaut.
- D-064, D-065 et D-067 sont prouvées sur des **contrats et des modèles** (`event-resolution.test.ts`, `decisions-j2-opening.test.ts`), pas sur un service : il n'en existe pas. En particulier, « une manche ne reste jamais bloquée » repose sur la réémission (S-4) et sur la réponse unique du moteur (S-5), toutes deux à écrire.
- Je n'ai pas contrôlé que le schéma de J2-M1, en cours chez Mariam, porte déjà la marque « soumise », la mémoire par position et les cinq clés du déclencheur.

**En suspens.**

- Révision des contrats `drawParameterSchedule` et `archivedRoundViewSchema` (EC-46 a, b, d, e ; EC-47) : reportée à la validation de J2-Y1, pour ne changer ces contrats qu'une fois.
- Constantes `VERSION` des paquets et étiquette `0.1.0` : non posées (chaque constante est dans le dossier de son propriétaire) ; à faire à la clôture de J2.
- Seuils laissés à Mariam : `resubmitAfterMs` (proposé 2 000 ms), seuil de `BET_SUBMISSION_UNANSWERED` (proposé 30 s), seuil de `ENGINE_EVENT_GAP`.

**Demandes aux autres.**

- **À Mariam.** *J2-M1 / J2-M2 (en cours)* : lire les « Ajout J2-A1 » de tes deux fiches — déclencheur du préavis sur les cinq clés de `NOTICE_BOUND_GAME_CONFIG_KEYS` ; marque « soumise » horodatée sur la mise ; une ligne par position appliquée (`seq`, époque, `eventId`), jamais purgée ; instant d'ouverture d'une manche ; simulateur capable de rejouer une requête et de croiser deux réponses. Ce qui n'entre pas dans ta remise passe dans une migration de la tâche suivante : dis-le dans ton entrée. *J2-M3* : D-064 (S-1 à S-7) et D-067 ; tes tests d'intégration lisent `DATABASE_URL` et `REDIS_URL`, déjà isolés par fichier (`CONVENTIONS.md` §8). *J2-M4* : appliquer par `resolveEngineEvent`, jamais par `classifyEngineEvent` seule ; D-066 (état des gains à verser, deux alertes, alerte de retard, inscription du versement), avec sa migration.
- **À Koffi.** J2-K2, J2-K3 : un `bets.bet_placed` peut arriver plusieurs fois pour une mise (S-5) : une seule réponse ; hors de `BETTING` ou pour une autre manche : `engine.bet_refused`. EC-51 sur `verify-round`, avant J4-I5.
- **À Yao (J2-Y1, en cours).** D-068 : corriger `PROTOCOL.md` §5.12 et le commentaire de `previousRoundBets` (deux manches les plus récentes ; plus de « vide quand `round` est terminé ») ; la répartition par la passerelle est écrite dans D-068. Ta proposition couvre les cinq clés soumises au préavis (`currentLimits`), et, si tu le juges utile, `chainIndex` et l'instant d'ouverture dans `history.rounds`, la forme du `requestId`, une borne haute pour `growthRatePerMs`. **Attention :** `publicConfig` refuse désormais `minBet > maxBet` et `maxBet > maxPayoutPerBet` ; tes exemples actuels passent.
- **À Seydou.** Les six tests listés ci-dessus sont à réexaminer. L'`it.fails` EC-43 vise `classifyEngineEvent` seule : il reste « en échec attendu » par construction ; la réponse à contrôler est `resolveEngineEvent` (D-065). Les `it.todo` EC-44 et EC-50 gardent leur tâche (J2-S1). Je ne conteste aucun écart.
- **À Inès (J4-I4).** Une mise envoyée et absente de `state.sync` se traite comme refusée ou jamais reçue : rejouer le même `requestId` (remarque de Yao, retenue dans D-068).

**Questions pour le décideur produit.**

- **Q-19 (rappel, non décidée).** Limiter la fréquence des changements des paramètres soumis au préavis. Recommandation inchangée : au plus un changement par paramètre et par période de sept jours, imposé par la machine.
- **Q-22.** Votre décision vise « tout réglage qui permettrait d'obtenir le même effet ». Nous avons lié les trois clés que vous avez nommées. Deux autres réglages ont un effet voisin : relever la **mise minimale** jusqu'à la mise maximale, et réduire la **durée des mises** à presque rien, écartent aussi les joueurs d'une manche choisie. Faut-il les soumettre au préavis ? *Recommandation : oui pour les deux.*
- **Q-23.** Gain dont le crédit est refusé : par quel canal le service client de Bet360 reçoit-il l'alerte et consulte-t-il la liste des gains à verser ; qui inscrit le versement une fois fait ; le joueur est-il prévenu ? Sans canal convenu, le délai de 24 heures ne peut pas être tenu. *Recommandation dans l'index.*
- **Q-24.** Aujourd'hui, la date d'annonce d'un changement est attestée par notre propre base. Voulez-vous une preuve qu'un tiers puisse vérifier (même mécanisme que pour le sel public, R-10) ?
- **Pour information.** Conséquence de D-063 : la mise maximale, le gain maximal par mise et le plafond par manche ne peuvent plus être changés en moins de 24 heures. Pour réduire le risque plus vite, l'exploitation ne pourra que suspendre le jeu.

## 2026-11-28 — Koffi — tâche J2-K1 (machine à états de la manche)

**Fait.** Dans `services/engine/` uniquement (détail : `services/engine/README.md`).

- **`RoundMachine`** : cycle `BETTING → RUNNING → CRASHED → SETTLED`, logique pure et déterministe. Injectés : `Clock` (monotone pour la course, heure murale pour les seuls horodatages), `SeedSource` (graine suivante, sel public), `RoundIdSource` (identifiants indépendants de la chaîne, D-062), `OutputSink` (toutes les sorties en une suite ordonnée : curseur de chaîne, événement durable, état public, diffusion), `EngineLogger`. Entrées par `handle()` : heure de réception prise en premier (D-013). Aucun accès Redis, base ou réseau ; aucun minuteur réel ; aucun mouvement d'argent.
- Tirage à la création de la manche par **une seule fonction**, `drawRound` (EC-34) : elle lit `houseEdgeBps` et `maxMultiplierCents` dans la configuration de la manche, tire avec, et rend ces mêmes valeurs à publier avec `toPublicGameConfig(config)` (D-039, D-046). Instant d'arrêt par `elapsedMsToReach`.
- Événements conformes à `@shivala/protocol`, validés avant émission (`engineEventSchema`, `serverMessageSchema`, `publicRoundSnapshotSchema`, `chainCursorSchema`), avec `engineEpoch` et `seq` continu (D-058, D-059). Fermeture des mises (D-035), encaissement d'office au multiplicateur maximal avant l'arrêt dans le flux (D-019), manche invalidée (`abortRound()`, motif `ENGINE_ABORT` : D-037, D-056), attente de `bets.round_closed` et des 3 s avant `SETTLED` (D-025), configuration figée par manche (D-030), sel refusé au chargement s'il ne satisfait pas `publicSaltSchema` (D-041).
- Secret : résultat scellé dans `RoundSecret` ; la machine n'expose aucune échéance de la course ni l'objet manche ; `Round`, `RoundSecret`, `drawRound` ne sont pas exportés.
- Dépendances ajoutées à `@shivala/engine` : `@shivala/protocol` et `@shivala/fairness` (autorisées par `ARCHITECTURE.md` §5.8 ; `package-lock.json` modifié mécaniquement, deux lignes).

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- `npm run typecheck`, `npm run lint`, `npm run build` : réussis. `npm test` : **68 fichiers, 1 671 réussis, 0 en échec, 12 écarts attendus, 28 à faire** (1 585 réussis à l'arrivée ; 86 ajoutés, tous dans `services/engine/`).
- Critères de la fiche J2-K1, chacun par un test : états dans l'ordre sur 10 000 manches simulées ; `BETTING` 6 000 ms et `CRASHED` 3 000 ms ; `JSON.stringify` et `util.inspect` de l'objet manche sans point d'arrêt ni graine avant `CRASHED` ; aucun événement antérieur à `CRASHED` ne les porte ; `round.crashed` vérifié par `verifyRound` avec les paramètres du `round.betting` de la même manche (`VERIFIED`, 10 000 sur 10 000, à travers deux changements de marge et de plafond) ; `publicConfig` égal à `toPublicGameConfig` ; aucun `Date.now()` hors `clock.ts` ; aucune empreinte de la manche N+1 avant la graine de la manche N.
- Secret, deux preuves. (1) Balayage de tout ce qui sort de la machine sur 10 000 manches : 470 798 entrées (sorties, journaux, 41 673 rendus `JSON.stringify` / `util.inspect` de la machine), dont 363 772 pendant qu'une manche est scellée : 0 graine avant sa révélation, 0 champ de résultat. Idem sur 1 500 manches dont plusieurs centaines invalidées. (2) Non-interférence : 120 paires de machines identiques en tout sauf la graine, sorties identiques au caractère près jusqu'à l'arrêt de la plus courte. Les deux tests ont été essayés contre une fuite introduite exprès (un bit déduit de l'instant d'arrêt dans un journal ; la graine dans un journal) : chacun échoue, puis le code a été remis en état.
- Paquet compilé essayé hors Vitest : 20 manches enchaînées depuis `dist/`.

**Non vérifié, ou pas fait.**

- **Contrôle par `auditServerMessages` de `@shivala/tests` (validation ajoutée J1-A3).** Il ne peut pas être un test du moteur : `services/engine` n'a pas le droit de dépendre de `tests/` (`ARCHITECTURE.md` §5.8). Je l'ai exécuté **une fois, à la main, sans le versionner** : diffusion de 2 000 manches dont 469 invalidées, tolérance 0, **0 violation**. Le test permanent revient à `tests/` (J2-S1). L'oracle parcourt tous les messages pour chaque manche : sur 10 000 manches il faut le découper.
- Rien n'a tourné sur Redis : l'écriture conditionnelle, le curseur et le battement sont J2-K3.
- Mesure de la boucle d'événements et de la cible de 50 ms : J2-K2 et J3-K2.

**En suspens.**

- **J2-K2 n'est pas faite, et la machine seule est incomplète pour l'argent** : une demande d'encaissement est comptée et laissée sans décision ni refus ; `autoCashoutCents` et `forcedCashoutCents` sont enregistrés mais pas appliqués. Conséquence tant que J2-K2 manque : une mise avec cible qui court jusqu'au multiplicateur maximal serait encaissée au maximum, pas à sa cible. À ne brancher sur rien avant J2-K2.
- Redélivrance d'une entrée : la machine ignore un `eventId` déjà répondu **dans la manche en cours**. Une mise d'une manche passée relue après coup reçoit `engine.bet_refused` / `ROUND_NOT_FOUND` ; la protection contre une relecture après redémarrage est le curseur de lecture de J2-K3.
- Bascule (`ENGINE_FAILOVER`) : J3-K1. `abortRound()` ne couvre que le motif `ENGINE_ABORT`.

**Demandes aux autres.**

- **À Awa — état public d'une manche invalidée (contrat `PublicRoundSnapshot`).** Entre `engine.round_voided` et `bets.round_closed`, aucune variante ne décrit « invalidée, clôture attendue ». J'écris la variante `SETTLED` avec `voided: true` **dès l'invalidation** (`settledAtMs` = instant de l'invalidation), puis une seconde fois à `engine.round_settled`. L'autre choix laissait un état `RUNNING` périmé à un joueur qui se connecte. À confirmer, ou à remplacer par une variante dédiée.
- **À Awa — refus d'une entrée visant une autre manche.** `engine.bet_refused` porte `ROUND_NOT_FOUND` avec le `roundId` de la demande ; pour `bets.cancel_requested`, la liste des codes n'a pas `ROUND_NOT_FOUND` : je réponds `BETTING_CLOSED`. À confirmer.
- **À Awa — `round.voided` (client) ne porte pas le motif**, que D-056 demande d'ajouter (J2-Y1) : le moteur le publiera dès que le schéma l'aura.
- **À Seydou (J2-S1, J2-S2).** `@shivala/engine` exporte `RoundMachine`, `ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds`, `createChainSeedSource`, `createSequentialRoundIdSource`. Le contrôle `auditServerMessages` sur la diffusion du moteur est à écrire dans `tests/` (voir ci-dessus).
- **À Mariam.** `engine.round_started.registeredBetCount` compte les mises inscrites et non retirées à l'instant du départ. Le moteur ne passe à `SETTLED` que sur un `bets.round_closed` dont `roundId` et `voided` correspondent à la manche qu'il attend ; tout autre est ignoré et journalisé.

**Questions pour le décideur produit.** Aucune.
---

## 2026-11-28 — Mariam — tâches J2-M1 (schéma de base) et J2-M2 (connecteur portefeuille, portefeuille simulé)

Branche `j2/mariam-m1-m2`. Je n'ai modifié que `db/`, `services/wallet-connector/` et cette entrée. `docs/WALLET-API.md` n'est pas touché (contrat transmis : toute modification passe par une nouvelle version). Je n'ai fait ni J2-M3 ni J2-M4.

**Fait — J2-M1** (détail : `db/README.md`, et les commentaires de chaque migration).

- Migrations `0002` à `0006` : `rounds`, `round_exposure`, `bets`, `bet_status_history`, `wallet_tx`, `wallet_tx_history`, `game_config`, `audit_log`, `engine_event_cursor`, `engine_events_applied`.
- **D-054** : index unique partiel (`round_id`, `player_id`, `slot`) sur les lignes non `CANCELLED` ; `request_id` et `tx_id` uniques, inchangés.
- **D-039, D-037, D-056, D-047** : `rounds` archive `house_edge_bps`, `max_multiplier_cents` (égaux à ceux de `config`, immuables), `chain_index`, le marqueur `voided` avec motif, état et date ; `seed` et `crash_point` nuls tant que la manche n'est ni arrêtée ni invalidée, et la graine révélée est contrôlée contre l'empreinte ; index partiels pour `recentRounds` et `voidedRounds`.
- **D-055** : `created_at` fixé par la base ; déclencheur du préavis de 24 heures pour `houseEdgeBps` et `maxMultiplierCents`, première ligne de la clé exemptée ; (`key`, `valid_from`) unique.
- **D-058, D-059** : une ligne de curseur, qui n'avance que par l'insertion de l'événement appliqué (`seq` = curseur + 1, époque non inférieure) ; mémoire de chaque position avec `event_id` (EC-43), événement entier pour une anomalie ou un gain en litige.
- **D-061** : compteur d'exposition par manche, plafonné par un `CHECK`.
- **D-027, D-057, D-062** : identité et montants immuables, statuts limités aux transitions du protocole, chaque changement tracé par déclencheur ; `wallet_tx.status` a cinq valeurs, dont `UNRESOLVED` (issue jamais connue) et `NOT_APPLICABLE` (sans objet) ; requête de la liste des débits à surveiller.
- Jeu de données de développement (`npm run seed:dev -w @shivala/db`, valeurs de test nommées comme telles, refus si `NODE_ENV=production`) ; requêtes de référence exportées.

**Fait — J2-M2** (détail : `services/wallet-connector/README.md`).

- `HttpWalletClient` : requête validée puis signée, délai sur chaque appel, toute réponse lue par `readWalletResponse` (EC-31), `UNKNOWN` sur délai dépassé, coupure, 5xx ou réponse illisible, connexion détruite avant de rendre la main (W-2), compte rendu de chaque appel (durée, noms des champs ignorés, alerte immédiate).
- Portefeuille simulé Fastify : contrat `1.0.0-draft.2` complet, D-051 avec ses deux réglages, mémoire des nonces de 90 s, et les pannes demandées — latence, réponse perdue avant ou après effet, erreur HTTP, indisponibilité, **débit retenu puis délivré après l'annulation**, **requête rejouée octet pour octet**, **requête livrée deux fois**, **deux réponses croisées**, champ en plus, champ manquant, `txId` faux, corps illisible. Refuse `NODE_ENV=production`.

**Choix que j'ai faits et qu'Awa doit relire** (changement de contrat : schéma de base).

1. **D-061 par déclencheur.** Le service n'écrit pas le compteur : il insère la mise avec son exposition, la base l'ajoute et refuse l'insertion si le plafond serait dépassé (contrainte `round_exposure_within_cap`) ; le passage à `CANCELLED` la retire. Même garantie que la « mise à jour conditionnelle » de la décision, sans divergence possible entre le compteur et les mises. Le refus arrive sous forme d'erreur de contrainte, que le service traduit en `ROUND_EXPOSURE_EXCEEDED`.
2. **Noms de colonnes de SPEC §7 gardés** (`crash_point`, `auto_cashout`, `cashout_multiplier`), en centièmes entiers ; les colonnes ajoutées portent leur unité.
3. **Colonnes ajoutées hors SPEC §7** : `rounds.config` et `config_version` (configuration de la manche, D-030), `opened_at`, `closes_at`, `settled_at` ; `bets.forced_cashout_cents` (D-060), `bets.exposure` (D-031), `bets.status_trigger` (cause du dernier changement : D-062 distingue une annulation du joueur des autres) ; `wallet_tx.wallet_code`.
4. **Un mouvement concorde avec sa mise, contrôlé à la validation de la transaction** : crédit seulement si la mise est `CASHED` et pour son gain exact ; annulation seulement si `CANCELLED` ou `REFUNDED`.
5. **Totaux du journal des manches invalidées** : « manches enregistrées » = manches dont l'issue est enregistrée (arrêtées ou invalidées), manche en cours exclue.
6. **Statuts de `wallet_tx`** : `PENDING`, `SUCCEEDED`, `REFUSED`, `NOT_APPLICABLE`, `UNRESOLVED`. Un statut définitif ne change plus ; un `UNRESOLVED` n'est jamais rejoué et ne se règle que par le rapprochement.
7. **Requête non conforme côté client** : l'appel est rejeté par une exception (`WalletRequestError`), rien ne part. Ce n'est pas une des quatre issues.

**Vérifié** (exécuté le 2026-11-28 depuis la racine de ma copie, après `npm ci`).

- `npm run typecheck` : réussite. `npm run lint` : réussite. `npm run build` : réussite.
- `npm test` : **63 fichiers réussis, 6 ignorés ; 1 673 tests réussis, 0 en échec, 12 écarts attendus, 91 ignorés, 28 à faire** (1 585 à l'arrivée ; +17 dans `db/`, +71 dans `services/wallet-connector/`). Les 91 ignorés sont mes tests d'intégration, sans `DATABASE_URL`.
- **Contre un vrai PostgreSQL : 16.15 local**, port 55420, dossier temporaire, arrêté et supprimé ensuite (pas de Docker dans mon environnement). `DATABASE_URL=… npx vitest run db/src/` : **11 fichiers, 139 tests réussis, dont les 91 d'intégration**. Chaque fichier crée sa base, applique les sept migrations, la supprime. Y tournent tous les critères de la fiche J2-M1 et de son ajout J1-A3 : migrations sur base vide ; seconde mise sur le même emplacement refusée ; `request_id` et `tx_id` en double refusés ; `UPDATE`, `DELETE`, `TRUNCATE` refusés sur `game_config` et `audit_log` ; montant nul ou négatif refusé ; manche sans graine révélée absente de l'historique ; mise `CANCELLED` puis nouvelle ligne acceptée, seconde ligne non `CANCELLED` refusée, une seule de quatre insertions simultanées sur un emplacement libéré ; changement à 23 h 59 min 59 s refusé, à 24 h accepté (limite exacte prouvée sur la fonction du préavis, à la microseconde), première ligne sans préavis, `created_at` de l'appelant ignoré ; deux incréments simultanés au bord du plafond : un seul passe ; 50 mises simultanées : total jamais dépassé.
- À la main sur une base à part : `migrate`, `migrate:status` (7 appliquées), `seed:dev` (16 lignes, puis 0 au rejeu), `seed:dev` avec `NODE_ENV=production` (refus, code 1).
- Connecteur : les onze critères de la fiche J2-M2 et les deux de son ajout J1-A3 ont chacun leur test, vrai client contre portefeuille simulé sur un port éphémère. Trois exécutions de suite sans échec.

**Non vérifié.**

- **PostgreSQL 17** (`postgres:17-alpine`) et `npm run test:integration` : la commande n'existe pas encore (J2-A1). Le critère resté ouvert de J1-M2 le reste.
- Le client en **HTTPS** : seul `http://` vers le portefeuille simulé a tourné. Aucun TLS, aucun portefeuille réel.
- Le miroir des énumérations de `db/src/schema.ts` est contrôlé contre le SQL, pas contre `@shivala/protocol` (dépendance `db` → `protocol` non autorisée par `ARCHITECTURE.md` §5.8). Même chose pour les valeurs du jeu de données face à `TEST_GAME_CONFIG`.
- Rien n'a tourné avec Redis ; aucun service n'écrit encore dans ces tables.

**Constats.**

- **La configuration Vitest racine n'exclut pas `*.integration.test.ts`** (le motif `**/*.test.ts` les prend). Mes six fichiers s'ignorent d'eux-mêmes sans `DATABASE_URL` (`describe.skipIf`). Si la variable est définie pendant `npm test`, ils tournent.
- **Préavis de D-055 : la base voit l'instant de l'insertion, pas celui de la validation.** Une transaction qui insère un changement et reste ouverte le rendrait public plus tard que `created_at`. J'ai ajouté un contrôle différé (validation refusée plus de 5 s après l'insertion) ; une session ayant un accès SQL direct peut le déclencher tôt (`SET CONSTRAINTS`). Le recontrôle de J2-M5 ne peut lire l'instant réel de validation que si le serveur active `track_commit_timestamp`.
- **Les garde-fous sont des déclencheurs** : le propriétaire des tables peut les désactiver. Les services doivent se connecter avec un rôle non propriétaire ; ces rôles n'existent pas.
- **EC-50 (a) montré** : deux débits dont les réponses sont croisées, l'un appliqué, l'autre refusé — le débit appliqué lit `REFUSED / INSUFFICIENT_FUNDS`. Rien dans le contrat ne permet au client de le voir. **EC-50 (b) montré** : requête livrée deux fois, débit appliqué, l'appelant lit `ERROR / REPLAYED_REQUEST`.
- **La fenêtre d'horodatage borne le débit tardif.** Un débit retenu et délivré plus de 30 s après sa signature est rejeté `REQUEST_EXPIRED` par le simulateur, y compris en mode « débit tardif appliqué ». Si le portefeuille réel vérifie l'horodatage à la réception, c'est une borne à faire confirmer avec P-3.

**En suspens.**

- `bets` n'a pas de marqueur « soumise au moteur » (`PENDING` soumise ou non, D-058) : il dépend de la réponse à EC-44. Il viendra par une nouvelle migration en J2-M3.
- Journal, alerte `WALLET_MOVEMENT_REFUSED` et mesures à brancher sur `WalletClientObserver` : J2-M3, J2-M4, J3-M1.
- `engine_events_applied` garde une ligne par événement, sans purge ; `ROUND_TOTALS_SQL` compte la table à chaque appel : à mesurer.
- `WALLET-API.md` à la prochaine version : demande de repli de D-057 dans P-3, EC-37, et la borne d'horodatage ci-dessus.

**Demandes aux autres.**

- **À Awa (J2-A1)** — exclure `**/*.integration.test.ts` de `npm test`. Mes tests d'intégration lisent `DATABASE_URL` et créent chacun leur base (`createTestDatabase` de `db/src/test-database.ts`, non exporté) : le rôle doit pouvoir créer des bases. Dis-moi si ta commande isole autrement.
- **À Awa** — relire les sept choix ci-dessus ; entrée `CHANGELOG.md` pour le schéma. Porter `WALLET_TX_STATUSES` dans `@shivala/protocol` (je l'ai défini dans `@shivala/db` faute de type partagé). Trancher : autoriser `db` → `protocol` pour les tests, ou laisser le contrôle du miroir à `services/bets`.
- **À Awa** — D-055 : faut-il exiger `track_commit_timestamp` sur le serveur, pour que J2-M5 mesure le préavis depuis la validation réelle ? Et les rôles PostgreSQL des services (J3-A1).
- **À Awa** — EC-50 (b) : j'attends la ligne corrigée de D-050 avant J2-M3. Le simulateur sait produire le cas (`DUPLICATE_DELIVERY`).
- **À Seydou** — les `it.todo` que ces deux tâches rendent écrivables : D-054 et D-055 de `closing-decisions.test.ts` (index et déclencheur), EC-31, EC-21 et EC-50 de `wallet-contract.test.ts` (client et simulateur), EC-41 (5) de `spec-coverage.test.ts`. Je n'en ai fermé aucun moi-même. Le test `OPEN GAP EC-50 (a)` de `connector.failures.test.ts` fixe un comportement fautif connu : il est à retourner quand les refus reprendront le `txId`.
- **À Koffi** — rien. Le curseur en base attend `seq` contigu depuis 1 et une époque ≥ 1, comme le contrat.
## 2026-11-28 — Yao — tâche J2-Y1 (protocole version 4, proposition : joueur resté connecté, préavis, journal des manches invalidées, codes de fermeture)

Branche `j2/yao-y1`. Je n'ai modifié que `packages/protocol/src/client/`, `docs/PROTOCOL.md` et cette entrée. **Tout ce qui suit est une proposition** : elle entre dans le protocole après la relecture d'Awa, consignée dans `DECISIONS.md` (fiche J2-Y1).

**Fait.** `PROTOCOL_VERSION = 4` ; détail message par message : `PROTOCOL.md` §3.3.

| Message | Sens | Champs |
| --- | --- | --- |
| `balance.updated` (nouveau) | service de mises → joueur, diffusion | `type`, `balance` (jamais `null`), `cause` (`CREDIT` ou `ROLLBACK`), `bet` (forme d'une mise de `state.sync`) |
| `state.request` (nouveau) | client → serveur | `type` ; réponse : `state.sync` |
| `parameters.announced` (nouveau) | service de mises → tous, diffusion | `type`, `change` = `drawParameterChangeSchema` tel quel (`key`, `value`, `announcedAtMs`, `effectiveAtMs`) |
| `parameters.request` (nouveau) | client → serveur | `type` |
| `parameters.schedule` (nouveau) | passerelle → joueur | `type`, `asOfMs`, `noticeMs` (littéral 86 400 000), `current` (schéma de la source), `pending`, `applied` |
| `voided.request` (nouveau) | client → serveur | `type`, `limit`, `beforeChainIndex` (champs de `voidedRoundsRequestSchema`) |
| `voided.rounds` (nouveau) | passerelle → joueur | `type`, `openRoundId`, `beforeChainIndex`, `rounds` (entrée de `voidedRoundViewSchema`, `crashPointCents` renommé `crashPoint`), `totals` |
| `round.voided` | modifié | ajout de `reason` |
| `round.betting`, `round` de `state.sync` (quatre formes) | modifiés | ajout de `openedAtMs` ; `publicConfig` refusé s'il se contredit |
| `state.sync` | modifié | mêmes champs de premier niveau ; nouvelles règles ci-dessous ; envoyé aussi en réponse à `state.request` |
| `WS_CLOSE_CODES` | étendu | 4002 `unauthenticated`, 4003 `rateLimited`, 4004 `slowConsumer`, 4005 `protocolMismatch` ; `WS_CLOSE_CATALOG` (dernier message, conduite du client) |

- **Joueur resté connecté (réserve 1 de D-044, EC-27, EC-42).** `balance.updated` porte le solde rendu par le portefeuille dans sa réponse à `credit` ou `rollback` : aucun appel supplémentaire. Le schéma lie la cause au statut de la mise, d'après `BET_STATUS_TRANSITIONS` (`CREDIT` → `CASHED` ; `ROLLBACK` → `REFUNDED` ou `CANCELLED`) : il ne peut pas porter une mise `LOST`. Pour le résultat personnel à `round.crashed`, le client envoie `state.request` au lieu de se reconnecter (§5.3).
- **`state.sync` sans état impossible (EC-38, D-062).** Refusés par le schéma : mise de `bets` d'une autre manche que `round` ; statut que l'état de `round` n'admet pas (`betStatusesAllowedIn` : `LOST` ou `REFUNDED` en `BETTING` et `RUNNING`, `REFUNDED` hors manche invalidée, `LOST` dans une manche invalidée) ; `previousRoundBets` sur deux manches ou sur `round` ; même mise deux fois ; mise sans manche. Un statut **en retard** (`PENDING`, `ACTIVE`) reste admis partout : règle de lecture pour la passerelle, `playerState` d'abord, état de la manche ensuite, et relecture si le message n'est pas valide (§5.12).
- **Préavis (D-055, EC-46).** Les deux messages réutilisent `drawParameterChangeSchema` et le `current` de `drawParameterScheduleResponseSchema` : ils portent tout paramètre que `src/shared/` soumet au préavis, sans changement de mon côté quand la liste s'allonge (décision produit du soir : `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`). Ce que le schéma de `parameters.schedule` impose : `noticeMs` constant ; annonce au plus tard à `asOfMs` (EC-46 c) ; `applied` en vigueur ; un seul changement par paramètre et par instant (EC-46 e) ; `current` égal au dernier changement appliqué (EC-46 d) ; `pending` complet, une page pleine de changements en attente étant refusée (EC-46 a). `openedAtMs` dans la manche répond à EC-46 b pour une manche observée en direct. Procédure de vérification par un tiers : §6.13.
- **Journal des manches invalidées (D-056, EC-47).** Garde `openRoundId` reprise de `history.rounds` ; une entrée n'existe pas sans motif, état et instant ; refusés aussi : doublon, ordre autre que `chainIndex` strictement décroissant, entrée hors du curseur, plus d'entrées que `totals.roundsVoided`.
- **EC-48** (première moitié) : `minBet` ≤ `maxBet` ≤ `maxPayoutPerBet` dans `publicConfig` côté client.
- Tests : `version-4.test.ts` (nouveau), `secrecy.test.ts`, `messages.test.ts`, `protocol-doc.test.ts`.

**Secret du point d'arrêt, relu pour chaque ajout.** `balance.updated`, `parameters.announced`, `parameters.schedule` peuvent partir en cours de manche : objets stricts, liste de champs revue à toute profondeur, aucun nom ni champ pour un point d'arrêt ou une graine (testé avec cinq champs plantés, y compris dans `bet`, `change` et `current`). `voided.rounds` porte des graines : classé avec `history.rounds`, refusé s'il liste la manche qu'il nomme en cours. `state.sync` ne peut plus dire qu'une manche est finie avant son état.

**Vérifié** (exécuté depuis la racine de ma copie, après `npm ci`).

- `npm test -w` du paquet : 17 fichiers, 1 063 tests, tous réussis. `npm run lint` : réussite. `npm run build` : réussite.
- `npm test` : 58 fichiers, 1 827 tests : 1 755 réussis, **34 en échec, tous dans `tests/src/contracts/`**, aucun ailleurs.
- `npm run typecheck` : **échec dans `tests/src/contracts/` seulement** (15 erreurs : 14 dans `secrecy-monitor.test.ts`, messages construits sans `openedAtMs` ; 1 dans `secrecy.test.ts`, classement qui n'a pas les quatre nouveaux messages serveur). Tous les autres espaces de travail passent.

**Pour Seydou — tests de `tests/src/contracts/` que mes changements font échouer** (je n'y ai pas touché).

| Fichier | Tests | Cause |
| --- | --- | --- |
| `secrecy-monitor.test.ts` | 17 (tout ce qui rejoue une séquence) | `round.betting` et `round` de `state.sync` construits sans `openedAtMs` |
| `secrecy.test.ts` | 11 | classement et drapeau `mayCarryOutcome` : quatre messages serveur nouveaux ; « only four messages » : `voided.rounds` est le cinquième ; listes figées de champs, de champs numériques, de chaînes et d'identifiants (`openedAtMs`, `reason`, et les champs des nouveaux messages) ; **`it.fails` EC-38 et EC-48 qui passent** (signal de clôture) ; « EC-38, the facts » : mise d'une autre manche dans `bets`, mise de la manche en cours dans `previousRoundBets`, même mise deux fois sont refusées |
| `closing-decisions.test.ts` | 2 | `previousRoundBets` avec une mise de `round` (refusé) ; liste des messages client (trois `*.request` ajoutés) |
| `draw-parameters.test.ts` | 2 | messages qui portent les paramètres du tirage : `voided.rounds`, `parameters.*` en plus ; manche construite sans `openedAtMs` |
| `documents.test.ts` | 1 | `PROTOCOL_VERSION` attendu à 3 |
| `idempotency.test.ts` | 1 | « all three move money » : trois demandes de lecture, `movesMoney: false`, sans `requestId` |

**Non vérifié.** Rien n'a circulé sur un vrai WebSocket ; aucun service ne construit ces messages. La règle de lecture de `state.sync` et le calcul de `openRoundId` de `voided.rounds` sont décrits, pas exécutés.

**En suspens.** `CHANGELOG.md` et `packages/protocol/README.md` (version 4) : hors de mon périmètre. L'exemple de `parameters.schedule` (§6.13 et `examples.ts`) suit le `current` de l'exemple interne ; quand la liste des paramètres soumis au préavis s'allonge, le bloc JSON du §6.13 est à régénérer (le test du document le signalera).

**Demandes aux autres.**

- **À Awa** — (1) relire et valider la proposition. (2) `archivedRoundViewSchema` : `openedAtMs` et `chainIndex`, pour contrôler le préavis sur une manche archivée et l'absence de trou entre historique et journal (EC-46 b, EC-47). (3) `drawParameterSchedule` : un curseur ou un compte des changements en attente (EC-46 a ; aujourd'hui la complétude se déduit de l'ordre « en attente d'abord ») et l'accès aux changements appliqués anciens. (4) `maxRoundExposure` est soumis au préavis mais n'est publié avec aucune manche : sans lui dans `publicConfig`, le préavis de cette clé ne se vérifie pas manche par manche. (5) `playerState` : garantir qu'il ne lit pas le portefeuille quand il sert `state.request`. (6) `ARCHITECTURE.md` §8.8 : auteurs des nouveaux messages (`PROTOCOL.md` §7.1). (7) EC-49 (forme d'un `requestId`) et borne de `growthRatePerMs` : schémas partagés, non traités. (8) Si `drawParameterChangeSchema` ou `NOTICE_BOUND_GAME_CONFIG_KEYS` changent de nom, mes imports sont à suivre.
- **À Mariam** — J2-M4, J2-M5 : publier `balance.updated` à chaque réponse `OK` d'un `credit` ou d'un `rollback`, `parameters.announced` à chaque insertion d'une clé soumise au préavis.
- **À Koffi** — J2-K1, J2-K3 : `round.betting` porte `openedAtMs` (celui de `engine.round_opened`), `round.voided` porte `reason`.
- **À Inès** — J4-I2, J4-I4 : `state.request` à `round.crashed` pour une mise « à confirmer » ; ne jamais additionner un gain à un solde ; conduite par code de fermeture (`WS_CLOSE_CATALOG`).

**Questions pour le décideur produit.** Aucune nouvelle.

## 2026-11-28 (soir) — Coordinateur : mise en pause du projet

Le décideur produit met le projet en pause jusqu'à la semaine suivante. État exact à la reprise :

- **`main`** : jalons 0 et 1 fusionnés, vérifications vertes (1 585 tests).
- **`j2/integration`** : vague 1 du jalon 2 intégrée (J2-A1, J2-K1, J2-M1, J2-M2, J2-Y1). **Ne compile pas en l'état** : `services/engine` n'envoie pas `openedAtMs` (`round.betting`) ni `reason` (`round.voided`), exigés par le protocole version 4 ; des tests à listes figées du testeur (`tests/src/contracts/`) attendent son réexamen.
- **Vague 2, interrompue en cours.** Branches poussées, NON intégrées, NON relues :
  - `j2/yao-y1b` : **terminée** (protocole version 5, `currentLimits`, D-068). À intégrer.
  - `j2/koffi-k2-k3` : 2 commits (réparation du moteur pour le protocole 4, puis J2-K2 probablement ; J2-K3 non confirmée). Agent arrêté avant son rapport : **à vérifier avant d'intégrer**.
  - `j2/mariam-m3` : 1 commit terminé + 1 commit « wip » (J2-M3 en cours, inachevée, non vérifiée).
  - `j2/awa-review1` : 1 commit « wip » (relecture de la vague 1 et réponses aux demandes, inachevées).
- **Reste à faire pour clore le jalon 2** : finir et intégrer la vague 2 ; J2-M4, J2-M5 ; réexamen des tests de contrat par Seydou ; J2-S1, J2-S2 ; J2-A2.
- **Décisions produit en attente** : Q-19 (fréquence des changements de réglages), réponse de l'équipe portefeuille Bet360 à P-3 (`WALLET-API.md` `draft.2` remis au décideur), paramètres chiffrés, R-8, R-9, R-10, Q-5, Q-7, Q-13.
- **Infrastructure** : aucune exécution sur Docker ni PostgreSQL 17 à ce jour (PostgreSQL 16 et Redis locaux seulement).
## 2026-11-28 — Yao — tâche J2-Y1b (protocole version 5, proposition : cinq clés soumises au préavis, `currentLimits`, `previousRoundBets` selon D-068)

Branche `j2/yao-y1b`. Je n'ai modifié que `packages/protocol/src/client/`, `docs/PROTOCOL.md` et cette entrée. Aucun message nouveau. **Proposition**, même circuit que la version 4.

**Fait.**

| Message | Changement | Champs |
| --- | --- | --- |
| `parameters.schedule` | **forme modifiée** | ajout de `currentLimits` (obligatoire) : `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` ; c'est `drawParameterScheduleResponseSchema.entries.currentLimits`, réutilisé tel quel |
| `parameters.announced` | forme inchangée | `change.key` prend les cinq clés (schéma partagé, déjà réutilisé) |
| `state.sync` | forme et contrôles inchangés | commentaire de `previousRoundBets` et `PROTOCOL.md` §5.12 réécrits d'après D-068 |

- **`PROTOCOL_VERSION = 5`** : un champ obligatoire de plus dans `parameters.schedule` est un changement de forme (§3 : objets stricts). Détail : `PROTOCOL.md` §3.4.
- **Deux contrôles de plus dans `parameters.schedule`.** La valeur en vigueur de chacune des **cinq** clés (`current` et `currentLimits` réunis, d'après `NOTICE_BOUND_GAME_CONFIG_KEYS`) est celle de son dernier changement de `applied` ; `maxBet` ≤ `maxPayoutPerBet` dans `currentLimits` (D-063, règle 5).
- **Secret du point d'arrêt, examiné pour les nouveaux champs.** `currentLimits` et ses trois champs sont inscrits à la liste revue de `secrecy.test.ts` (le test qui échouait à l'intégration). Ce sont des montants de configuration, identiques pour toute manche créée à cet instant et annoncés 24 heures à l'avance ; `maxRoundExposure` est un plafond, pas l'exposition reçue ni la place restante ; aucun champ ne nomme une manche. Testé : champ planté (point d'arrêt, graine, identifiant de manche, exposition) refusé dans `currentLimits` et au premier niveau ; une valeur qui n'est pas un montant entier est refusée.
- **D-068.** §5.12 dit maintenant que `previousRoundBets` reste rempli quand `round` est `CRASHED` ou `SETTLED`, avec un tableau des quatre cas de répartition. Le schéma n'imposait pas la vacuité : aucun contrôle retiré ; six états testés avec les mises de la manche d'avant.
- **§6.13** : procédure de vérification en quatre étapes pour les cinq clés, tableau par clé, liste de ce qui reste invérifiable, bloc JSON régénéré depuis l'exemple.
- Tests : `version-5.test.ts` (nouveau), `secrecy.test.ts`, `protocol-doc.test.ts`, `version-4.test.ts`, `messages.test.ts`.

**Vérifié** (depuis la racine de ma copie, après `npm ci`). `npm run typecheck -w @shivala/protocol` : réussite. `npm test -w @shivala/protocol` : 20 fichiers, 1 115 tests, tous réussis (à l'arrivée : 1 échec). `npm run lint` : réussite. `npm run build -w @shivala/protocol` : réussite. Je n'ai pas relancé `npm test` ni `npm run typecheck` du dépôt entier (échecs connus hors de mon périmètre).

**Non vérifié.** Aucun service ne construit ces messages ; la répartition de D-068 par la passerelle est décrite, pas exécutée.

**Ce qui reste invérifiable de l'extérieur pour le préavis** (`PROTOCOL.md` §6.13).

- `maxRoundExposure` appliqué à une manche : publié avec aucune manche, et l'exposition ne se recalcule pas (`feed.bet` n'a pas les cibles automatiques). Pour cette clé le calendrier est une déclaration datée et cohérente, pas une preuve d'application.
- L'application réelle de `maxBet` et `maxPayoutPerBet` : `publicConfig` est une aide à la saisie ; seul le joueur concerné en voit l'effet sur sa mise.
- Une manche archivée (pas d'instant d'ouverture dans `history.rounds`) ; un changement inséré et appliqué sans témoin ; les changements appliqués anciens (pas de curseur) ; une réécriture du calendrier (rien n'est signé ni chaîné) ; la première valeur d'une clé.

**Pour Seydou.** `tests/src/contracts/` : `PROTOCOL_VERSION` vaut 5 ; les listes figées de champs de `parameters.schedule` reçoivent `currentLimits`, `maxBet`, `maxPayoutPerBet`, `maxRoundExposure`.

**Demandes aux autres.**

- **À Awa** — (1) relire la version 5. (2) **Ordre des deux manches de `playerState`** : `betViewSchema` porte `roundId`, pas `chainIndex`. Quand aucune des deux manches rendues n'est `round` (moteur en avance d'une manche, ou `round` `null`), la passerelle ne peut pas savoir laquelle est « la plus récente » (D-068) d'après le contrat seul. Il faut `chainIndex` dans la vue d'une mise, ou les mises groupées par manche dans l'ordre. (3) `maxRoundExposure` : si le préavis de cette clé doit être vérifiable manche par manche, il faut le publier avec la manche (contraire à D-046 et à D-063 règle 4 : décision à prendre, pas un oubli). (4) `CHANGELOG.md` et README de `@shivala/protocol` : version 5.
- **À Mariam** — J2-M5 : `drawParameterSchedule` rend un `currentLimits` cohérent (`maxBet` ≤ `maxPayoutPerBet`), sinon la passerelle ne peut pas émettre `parameters.schedule`.
- **À Inès** — J4-I5 : la page du préavis affiche cinq valeurs (`current` et `currentLimits`) ; J4-I4 : ne pas supposer `previousRoundBets` vide quand la manche est arrêtée.

**Questions pour le décideur produit.** Aucune nouvelle.

## 2026-11-30 — Awa — relecture de la vague 1 de J2 (reprise après la pause) et réponses aux demandes

Branche `j2/awa-review1`. Documentation, contrats (`packages/protocol/src/shared/`, `src/internal/`) et configuration racine seulement ; aucun code d'un autre développeur n'est modifié. Les entrées et décisions qui renvoient à « Awa — relecture de la vague 1 de J2 » désignent celle-ci.

**Reprise du travail interrompu.** Le commit « wip » du 2026-11-28 (18 fichiers) contenait les décisions D-070 à D-076, les contrats et leurs tests, les mises à jour des documents, mais **pas cette entrée** : ni verdicts détaillés, ni liste pour Seydou, ni liste pour une relecture humaine. Il était écrit pour le protocole version 4. Ce que j'en ai fait :

- **Relu et gardé**, après contrôle contre le code livré (`services/engine/src/round-machine.ts`, `db/migrations/0002` à `0006`, `db/src/schema.ts`, `services/wallet-connector/src/`) : D-070 à D-076, les contrats et leurs deux fichiers de test, les ajouts aux fiches de `PLAN.md`. Chaque fait cité par ces décisions a été retrouvé dans le code (calcul de `openedAtMs` par `#wallAt`, état changé avant l'écriture des sorties, déclencheur du préavis sur deux clés seulement, contrôle différé de 5 secondes, absence d'unicité sur `event_id`, portefeuille simulé et doublures du moteur exportés par l'entrée principale de leur paquet, commentaire de `REFUSED` dans la migration `0004`).
- **Terminé :** cette entrée ; `PLAN.md` (état réel au 2026-11-30, fiche J2-Y2) ; l'index des questions.
- **Mis à jour pour la version 5** (intégrée depuis) : verdict de Yao, `CHANGELOG.md`, README du paquet, `ARCHITECTURE.md` ; nouvelle décision **D-077**.
- **Retiré ou corrigé :** les phrases qui annonçaient comme « en cours » ce qui est livré (`currentLimits`, §5.12) ; le compte de tests du README (un test en échec qui ne l'est plus) ; l'état « ne compile pas » ramené à sa cause restante (le moteur).

### 1. Verdicts

| Livrable | Verdict | Ce que j'ai contrôlé | Corrections attendues, et de qui |
| --- | --- | --- | --- |
| **J2-K1** — machine à états (Koffi) | **Accepté avec réserves** | Lecture de `round-machine.ts` : ordre des sorties (curseur de chaîne, événement durable, état public, diffusion), `openedAtMs` calculé une fois, invalidation, refus des entrées visant une autre manche. Sur la branche d'intégration : **37 tests du moteur en échec et 2 erreurs de compilation** ; les deux erreurs sont `round.betting` sans `openedAtMs` et `round.voided` sans `reason` ; je n'ai pas examiné les 37 tests un par un | Koffi : faire intégrer sa réparation ; doublures sous `@shivala/engine/testing` ; règles « une écriture qui échoue arrête le moteur » et « le durable d'abord » (fiche J2-K3). **La machine ne se branche sur rien avant J2-K2 intégrée** |
| **J2-M1** — schéma de base (Mariam) | **Accepté avec réserves** | Lecture des migrations ; suite d'intégration réexécutée (101 tests, PostgreSQL 16.15) | Mariam : préavis imposé par la base sur **cinq** clés (deux aujourd'hui) et plafond de quatre changements en attente par clé ; marque « soumise » ; garde « gain ≤ exposition » ; commentaire de `REFUSED` ; rôles non propriétaires (J2-M5). **Tant que la base n'impose le préavis que sur deux clés, D-063 n'est tenu que par le contrat** |
| **J2-M2** — connecteur et portefeuille simulé (Mariam) | **Accepté avec réserves** | Lecture de l'entrée du paquet, du test `OPEN GAP EC-50 (a)` | Mariam : portefeuille simulé sous une entrée séparée (`@shivala/wallet-connector/simulated`). Hors de sa main : aucun essai en HTTPS ; EC-50 (a) et réponses non authentifiées, conditions de mise en ligne (D-076, D-067) |
| **J2-Y1 et J2-Y1b** — protocole versions 4 et 5 (Yao) | **Accepté avec réserves** : les deux versions sont validées (D-071, D-077) | Lecture du schéma, des exemples, de `version-5.test.ts`, de `PROTOCOL.md` §3, §5.12, §6.13, §7.1, §8 ; 1 135 tests du paquet réussis | Yao, tâche **J2-Y2** : `history.rounds` avec `chainIndex` et `openedAtMs` (version 6) ; plafond de `pending` ; `parameters.announced` après validation de l'insertion ; « proposition » retiré ; §8 à jour |

Aucun livrable n'est renvoyé. **Je n'ai relu ni J2-K2 ni J2-M3** : elles ne sont pas sur la branche d'intégration.

### 2. Réponses aux demandes

| Qui | Demande | Réponse | Où |
| --- | --- | --- | --- |
| Yao | Valider les versions 4 et 5 | Validées | D-071, D-077 |
| Yao | `archivedRoundViewSchema` : `openedAtMs`, `chainIndex` | Ajoutés, obligatoires ; page sans doublon, `chainIndex` strictement décroissant | D-071 point 3 |
| Yao | Curseur de `drawParameterSchedule` | **Pas de curseur** : quatre changements en attente au plus par clé, imposé par la base ; une réponse les contient donc toujours tous | D-071 point 4 |
| Yao | `maxRoundExposure` soumis au préavis, publié nulle part avec une manche | Reste hors de `publicConfig` : un joueur ne pourrait pas vérifier son application. Contrôle interne (`rounds.config`). Dit dans `GAME-RULES.md` ; posé au décideur avec Q-24 | D-071 point 5, D-077 point 3 |
| Yao | `playerState` et le portefeuille | Ne l'appelle jamais ; `balance` = dernier solde rendu par une réponse du portefeuille, ou `null` | D-073 |
| Yao | Définition de `openedAtMs` | **Heure murale du moteur, à l'instant de son horloge monotone où la manche entre en `BETTING`**, calculée une fois, archivée telle quelle ; jamais l'horloge de la base ni l'heure de lecture de l'événement. Marge de 5 secondes entre les deux horloges pour le préavis | D-071 points 2 et 6 |
| Yao | `chainIndex` absent des mises de `playerState` | **L'ordre de la liste le porte** : manche la plus récente d'abord. `betViewSchema` inchangé | D-077 point 2 |
| Yao | EC-49, borne de `growthRatePerMs` | Reportés à J2-A2 | D-071 point 7 |
| Koffi | État public d'une manche invalidée avant `bets.round_closed` | Son choix est confirmé : variante `SETTLED` avec `voided: true` dès l'invalidation, réécrite à `engine.round_settled` | D-074 point 1 |
| Koffi | Code de refus d'une annulation visant une autre manche | `BETTING_CLOSED`, confirmé ; pas de `ROUND_NOT_FOUND` dans cette liste | D-074 point 2 |
| Koffi | Dépendance du moteur vers l'outil d'audit du testeur | Refusée : le contrôle permanent est un test de `tests/` (J2-S1) | D-074 point 3 |
| Mariam | Exclure `*.integration.test.ts` de `npm test` | **Déjà fait** dans `vitest.config.ts` (J2-A1), revérifié aujourd'hui avec `DATABASE_URL` défini : 80 fichiers exécutés, aucun d'intégration | D-070 |
| Mariam | `WALLET_TX_STATUSES` dans `@shivala/protocol` | Fait, avec les statuts par type de mouvement. `REFUSED` = réponse `REFUSED` du portefeuille, et elle seule | D-070 point 6 |
| Mariam | D-061 par déclencheur et contrainte | Accepté, forme de référence ; la transaction d'une mise ne contient ni appel au portefeuille ni attente | D-070 point 1 |
| Mariam | D-055 et l'instant de validation | `track_commit_timestamp = on` exigé ; recontrôle par le service, **verdict rendu une fois et enregistré** (ajout du 2026-11-30) ; `announcedAtMs` garde son sens | D-072 |
| Mariam | Rôles PostgreSQL non propriétaires | Quatre rôles de groupe par migration, comptes au déploiement | D-075 |
| Mariam | EC-50 (a) | Règle inchangée en J2 ; demande à l'équipe portefeuille ; condition de mise en ligne | D-076, Q-25 |
| Mariam | `db` → `protocol` pour le miroir | Non : le test du miroir est dans `services/bets` | D-070 |
| Mariam | EC-50 (b), ligne de D-050 | Déjà corrigée par D-067 (J2-A1) | D-067 |

### 3. Contrats modifiés

Changements de forme ou de validation (◆ = une valeur valide avant peut ne plus l'être) :

- ◆ `archivedRoundViewSchema` : `chainIndex` et `openedAtMs` obligatoires ; `recentRoundsResponseSchema` : pas de doublon, ordre strictement décroissant.
- ◆ `drawParameterScheduleResponseSchema` : cinq contrôles (annonce ≤ `asOfMs` ; une clé, un instant d'effet ; valeur en vigueur = dernier changement en vigueur ; plafond des changements en attente ; `maxBet` ≤ `maxPayoutPerBet`).
- ◆ `playerStateResponseSchema` : deux manches entrelacées refusées ; ordre « manche la plus récente d'abord » par contrat.
- Ajouts sans incidence sur l'existant : `WALLET_TX_STATUSES` et ses dérivés ; constantes et fonctions du préavis (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`, `NOTICE_PUBLICATION_GUARD_MS`, `mayRoundUseNoticeBoundChange`, `isAnnouncementCommittedPromptly`…).
- Inchangés : `betViewSchema`, les requêtes des six routes, tous les événements `engine.*` et `bets.*`, les codes, `publicGameConfigSchema`.

**Qui doit reprendre quoi.** Koffi : rien. Mariam (J2-M3) : rien si l'état d'un joueur n'y est pas encore écrit ; sinon, le trier par `chain_index` décroissant puis par emplacement. Les routes `recentRounds` et `drawParameterSchedule` ne sont pas encore codées (J3-M1, J2-M5). Yao : J2-Y2.

### 4. Pour Seydou — tests de `tests/src/contracts/` (je n'y ai pas touché)

42 tests y échouent au 2026-11-30, et la compilation de cet espace donne 15 erreurs. 38 échouaient avant cette relecture (décisions d'ouverture, versions 4 et 5 : listes de Yao dans ses deux entrées). **Les quatre que cette relecture ajoute :**

| Fichier | Test | Cause |
| --- | --- | --- |
| `closing-decisions.test.ts` | « EC-46 — a finished round should carry … the instant it was opened » | Écart attendu (`it.fails`) qui passe : `archivedRoundViewSchema` porte `openedAtMs` |
| `closing-decisions.test.ts` | « FACTS — what the contract cannot see: the announcement instant … » | Le schéma refuse maintenant une annonce datée après `asOfMs` (ligne 209 du test), une valeur en vigueur sans lien avec ses changements et deux changements d'une clé au même instant |
| `secrecy.test.ts` | « FACT — neither route can show, by its schema, that the round in progress is absent … » | Le test cherche un champ dont le nom contient `open`, `current` ou `inProgress` : `openedAtMs` répond au motif. Ce champ date une manche archivée, il ne nomme pas la manche en cours : le motif est à resserrer, le constat du test reste vrai |
| `secrecy.test.ts` | « the two routes that carry outcomes have exactly the reviewed fields » | Liste figée des champs : `chainIndex`, `openedAtMs` |

Deux écarts attendus du même fichier restent « en échec attendu » alors que la décision y répond autrement que le test ne le demande ; à réexaminer aussi : **EC-46 (a)**, ligne 233 (le calendrier n'a toujours ni curseur ni plus de cinquante entrées : la réponse est le plafond de quatre changements en attente par clé, D-071 point 4) et **EC-47**, ligne 360 (`chainIndex` est dans `archivedRoundViewSchema` ; il manque encore dans `history.rounds`, J2-Y2).

À examiner pour le secret : `openedAtMs` et `chainIndex` d'une manche **archivée** ne sortent que par `recentRounds`, qui ne sert que des manches dont l'issue est publique.

### 5. Vérifié (exécuté le 2026-11-30 depuis la racine de ma copie, après `npm ci`)

- `npm run typecheck -w @shivala/protocol` : réussite. `npm test -w @shivala/protocol` : **22 fichiers, 1 135 tests, tous réussis** (1 132 à la reprise ; 3 ajoutés). `npm run lint` : réussite.
- `npm test` (dépôt entier) : 80 fichiers, 2 073 tests : 1 949 réussis, **79 en échec — 37 dans `services/engine/`, 42 dans `tests/src/contracts/`, aucun ailleurs**. `npm run typecheck` (dépôt entier) : échec, 17 erreurs (15 dans `tests/`, 2 dans `services/engine/src/round-machine.ts`).
- Comparaison avec la branche d'intégration sans mes changements (copie de travail temporaire, supprimée ensuite) : 38 tests de contrat en échec avant, 42 après ; les quatre de plus sont ceux du tableau.
- `npm run dev:infra:local` puis `SHOW track_commit_timestamp` : `on` (PostgreSQL 16.15 local) ; `npm run test:integration` : **9 fichiers, 101 tests réussis** ; infrastructure arrêtée et supprimée.

**Non vérifié.**

- `docker-compose.yml` (ligne `command` ajoutée pour `track_commit_timestamp`) : **jamais exécuté**, pas de Docker ici. PostgreSQL 17 : jamais essayé.
- Aucune des règles écrites pour les services (marge de 5 secondes, recontrôle par l'instant de validation, rôles, ordre de `playerState`) n'est exécutée par du code : ce sont des contrats et des fiches.
- La réparation du moteur et J2-K2 (branche de Koffi), J2-M3 (branche de Mariam) : non lues.
- `pg_xact_commit_timestamp(xmin)` comme source de l'instant de validation (D-072) : essayé une fois à la main (transaction gardée ouverte 1,2 s → écart lu de 1,204 s ; encore lisible après `VACUUM (FREEZE)` de la table). **La purge de ces horodatages par PostgreSQL avec les anciennes transactions n'a pas été reproduite** : j'ai ajouté à D-072 la règle qui en protège (verdict rendu une fois et enregistré) d'après le comportement connu du serveur, pas d'après un essai. À prouver en J2-M5.

### 6. À faire vérifier par un humain avant mise en ligne

Liste tenue ici jusqu'à J5-A1 ; elle complète Q-5. Aucun de ces points ne peut être clos par un agent.

1. **Chemin de l'argent** — relecture humaine du code de `services/bets` (débit, crédit, annulation, file des crédits, clôture) et de `services/wallet-connector` ; en particulier : passage à `CASHED` et ligne de crédit dans la même transaction ; aucune transaction de mise qui contienne un appel au portefeuille.
2. **Schéma de base** — relecture des migrations `0002` à `0006` et suivantes par quelqu'un qui connaît PostgreSQL : déclencheurs, contraintes différées, fonctions `SECURITY DEFINER` à venir, verrou du compteur d'exposition sous charge.
3. **Qui détient quoi en production** — le compte d'administration de PostgreSQL et le rôle `shivala_owner` peuvent retirer tous les garde-fous (D-075) ; `track_commit_timestamp` activé et surveillé, et durée de conservation des horodatages de validation comprise par l'exploitant (D-072).
4. **Horloges** — écart entre l'horloge du moteur et celle de la base inférieur à 5 secondes, mesuré et alerté (D-071) ; sans cela le préavis peut être violé de quelques secondes sans que personne le voie.
5. **Portefeuille réel** — HTTPS jamais essayé ; réponses non authentifiées (D-067) ; P-3 (débit annulé puis appliqué) ; EC-50 (a), refus sans `txId` (D-076, Q-25) ; fenêtre d'horodatage de 30 secondes à faire confirmer.
6. **Secret du point d'arrêt** — relecture humaine de `services/engine` (objet manche scellé, journaux, état public) et test d'intrusion sur la passerelle (Q-5).
7. **Préavis** — la base ne l'impose encore que sur deux clés sur cinq ; l'instant d'annonce n'est attesté que par la base de l'opérateur (Q-24) ; le plafond par manche n'est pas vérifiable par un joueur.
8. **Infrastructure** — rien n'a tourné sous Docker ni sur PostgreSQL 17 ; `docker-compose.yml` est à essayer tel quel sur une machine qui a Docker.
9. **Tests du testeur** — 42 tests de contrat en échec tant que Seydou ne les a pas réexaminés : jusque-là, `npm test` rouge ne distingue pas une régression d'une liste figée.
10. **Conformité** — le texte des règles montré aux joueurs (`GAME-RULES.md`) : préavis, manches invalidées, limite dite sur le plafond par manche ; à faire relire par le responsable conformité de Bet360.

### 7. Demandes aux autres

- **À Koffi** — faire intégrer la réparation du moteur (`openedAtMs`, `reason`) : c'est ce qui empêche la branche d'intégration de compiler. J2-K3 : ajouts de la fiche (écriture qui échoue, durable d'abord, entrée `@shivala/engine/testing`). Rien à reprendre à cause des contrats.
- **À Mariam** — J2-M3 : ordre de l'état d'un joueur (D-077) ; migration (cinq clés, plafond de quatre, marque « soumise », « gain ≤ exposition ») ; test du miroir dans `services/bets` ; commentaire de `REFUSED`. J2-M5 : D-072, D-075, `currentLimits` cohérent. Portefeuille simulé sous une entrée séparée.
- **À Yao** — J2-Y2 (fiche). `SCHEDULE_MAX_PENDING_CHANGES` (49) et le plafond interne (20) ne se contredisent pas, mais le client doit dire le vrai plafond.
- **À Seydou** — tableau du §4 ; fiches J2-S1 et J2-S2 ajustées.
- **Au coordinateur** — intégrer dans l'ordre : réparation du moteur, puis J2-K2 **après vérification** (agent arrêté avant son rapport), puis J2-M3. J2-A2 relira J2-K2 et J2-M3.

### Questions pour le décideur produit

Aucune décision produit n'a été prise ici. Nouvelles ou complétées (index en tête du journal) :

- **Q-25 (nouvelle) — à transmettre à l'équipe du portefeuille Bet360 :** que chaque refus et chaque rejet répètent le `txId` de la requête, et chaque réponse `OK` le montant. *Recommandation : transmettre maintenant ; à défaut d'accord, le jeu enverra une annulation de sûreté après chaque débit refusé.*
- **Q-24 (complétée) — plafond par manche :** soumis au préavis, mais un joueur ne peut pas vérifier qu'il est appliqué. *Recommandation : ne pas publier l'exposition des manches ; garder la limite écrite dans les règles ; traiter la preuve opposable avec R-10.*
- **Q-19 (toujours ouverte) — fréquence des changements.** Le plafond de quatre changements en attente n'y répond pas. *Recommandation inchangée : un changement par paramètre et par sept jours.*
- **Q-5 (complétée) — relecture humaine :** la liste du §6 dit quoi faire relire ; il manque qui et quand.
## 2026-11-30 — Koffi — moteur réparé pour le protocole version 4, tâche J2-K2 (arbitrage des encaissements)

Entrée écrite à la reprise : la session du 28 avait laissé deux commits sans journal (`30edbc7`, `bd85645`). Je les ai relus et vérifiés contre la fiche avant d'écrire ; rien n'a été ajouté au code de l'arbitrage, deux tests ont été durcis (voir « Vérifié »).

**Fait.** Dans `services/engine/` uniquement (détail : `services/engine/README.md`, « Arbitrage des encaissements »).

- **Protocole version 4** (`30edbc7`) : `round.betting` porte `openedAtMs`, celui de `engine.round_opened` et de l'état public ; `round.voided` porte `reason`. Le protocole version 5 (`currentLimits`) ne touche aucun message du moteur.
- **Registre** (`bet-registry.ts`) : mises de la manche indexées par `betId`, sans unicité par joueur et emplacement (D-054).
- **Encaissement manuel** : heure prise en tête de `handle()`, avant tout le reste (D-013) ; multiplicateur = courbe à cette heure, arrondie au centième inférieur (D-021) ; reçue à l'instant d'arrêt ou après : `CASHOUT_TOO_LATE`, émis seulement après que la machine a elle-même publié l'arrêt.
- **Automatique et d'office** (`cashout-schedule.ts`) : un seuil par mise, décidé au multiplicateur exact dès qu'un `tick` ou une entrée constate que la courbe l'a atteint ; cible égale au point d'arrêt gagnée (D-020) ; manche à 1,00x : rien (D-022) ; gain maximal au seuil `forcedCashoutCents` (D-032) ; multiplicateur maximal (D-019).
- **Idempotence** : même `requestId` (avec joueur et mise) → la réponse de la première fois, décision ou refus. **Refus typés** au seul joueur : `BET_NOT_FOUND`, `BET_NOT_ACTIVE`, `ROUND_NOT_RUNNING`, `CASHOUT_TOO_LATE`.
- **D-064, S-5** : un `bets.bet_placed` relu n'a pas de seconde réponse.
- Aucun mouvement d'argent : une décision est un événement qui porte un multiplicateur.

**Comment est prouvé qu'un encaissement ne porte jamais un multiplicateur supérieur au point d'arrêt.**

1. **Par construction.** La machine ne connaît pas le point d'arrêt : il est scellé dans `RoundSecret`. Tout multiplicateur d'une décision sort de l'une de ses deux questions ou du résultat révélé. `cashoutCentsAt` rend `null` dès l'instant d'arrêt et, avant, le minimum de la courbe et du point d'arrêt ; `reachesThreshold` répond non à tout seuil au-dessus du point d'arrêt ; `MAX_MULTIPLIER` n'est décidé que si le point d'arrêt révélé est le multiplicateur maximal. Un seul endroit écrit une décision (`#decideCashout`).
2. **Par propriété** (`cashout-arbitration.property.test.ts`) : 100 000 manches, instants de réception aléatoires avec fractions de milliseconde, serrés autour de l'instant d'arrêt, seuils serrés autour du point d'arrêt. Aucune décision au-dessus du point d'arrêt ni de `maxMultiplierCents` ; chaque décision et chaque refus est celui d'un modèle des règles écrit à part ; `CASHOUT_TOO_LATE` seulement après l'arrêt.
3. **À la limite des flottants** (`round-secret.test.ts`) : 200 000 tirages interrogés jusqu'au dernier nombre représentable avant l'instant d'arrêt ; la borne au point d'arrêt ne joue jamais.
4. **Sur 10 000 manches** (`round-machine.soak.test.ts`) : aucune décision, de quelque nature, au-dessus du point d'arrêt de sa manche.

**Vérifié** (exécuté le 2026-11-30 depuis la racine de ma copie, après `npm ci`). `npm test -w @shivala/engine` : voir l'entrée J2-K3 ci-dessous (même exécution). Critères de la fiche, chacun par un test de `cashout-arbitration.test.ts` : 1 ms avant l'instant d'arrêt accepté, 1 ms après refusé ; multiplicateur = `multiplierCentsAt(heure de réception)` ; cible 2,00x décidée à 200 centièmes sans connexion ; même `requestId` deux fois, une décision ; gain maximal, une décision d'office ; D-054 (inscription, retrait, nouvelle inscription) ; D-064 (lu trois fois, une réponse ; lu après le départ, un refus).

**Mesure : 10 000 mises actives, durée d'un `tick`** (`cashout-arbitration.perf.test.ts`, trois exécutions, machine partagée à 2 cœurs).

| Cas | Médiane | 99e centile | Maximum |
| --- | --- | --- | --- |
| Aucun seuil atteint (2 000 `tick`) | 0,0005 ms | 0,001 ms | 0,01 à 0,04 ms |
| Cibles réparties de 1,01x à 40x, sondage toutes les 10 ms (6 189 `tick`) | 0,0003 à 0,0005 ms | 0,04 à 0,05 ms | **6,2 à 7,1 ms** (un `tick` par exécution) |
| Départ de la course (tri des 10 000 seuils, une fois par manche) | — | — | 6 à 12,5 ms |
| Encaissement manuel parmi 10 000 mises | 0,4 ms | — | 5,5 ms (une fois) |
| **10 000 mises à la même cible, décidées dans le même `tick`** | — | — | **56 à 75 ms** |

**Le critère « sans dépasser 5 ms » n'est donc tenu qu'au 99e centile.** Il ne l'est pas au maximum (un `tick` isolé à 6–7 ms, une pause du moteur d'exécution probablement), ni au départ de la course, ni quand des milliers de mises ont la même cible : 4 à 7 microsecondes par décision, validation du schéma comprise. Les tests affirment la médiane et le 99e centile, pas le maximum. À reprendre sous charge (J5-S4) ; si le cas des cibles identiques doit tenir sous 5 ms, il faut étaler les décisions sur plusieurs `tick`, ce qui est un choix de règle (ordre et instant d'émission), pas une optimisation.

**Deux tests durcis à la reprise.** (1) L'encaissement manuel parmi 10 000 mises était mesuré sur **un** appel, avec 5 ms de borne : il a échoué une fois sur trois ici (5,46 ms). Il mesure maintenant 200 appels et affirme la médiane et le 90e centile. (2) Les balayages du test de 10 000 manches dépassaient parfois les 5 s par défaut de Vitest sur cette machine : délai explicite.

**En suspens.** La mesure du délai de traitement d'un encaissement de bout en bout et la cible de 50 ms : J3-K2, J5-S4.

**Demandes aux autres.** Aucune nouvelle (les trois demandes à Awa de l'entrée J2-K1 restent ouvertes ; `round.voided` porte maintenant le motif).

**Questions pour le décideur produit.** Aucune.

## 2026-11-30 — Koffi — tâche J2-K3 (adaptateurs Redis du moteur, écriture conditionnelle, moteur assemblé)

**Fait.** Dans `services/engine/` uniquement (détail : `services/engine/README.md`, « Adaptateurs Redis et moteur assemblé »). Aucune dépendance ajoutée (`ioredis` y était) ; `package-lock.json` inchangé.

- **Une seule voie d'écriture** (`redis/scripts.ts`, `redis/engine-writer.ts`). Tout ce que le moteur écrit passe par un script Lua, exécuté seul par Redis : événement durable (`XADD` dans `engine-events`) et son curseur, curseur de chaîne, état public de la manche, diffusion Pub/Sub, accusé des entrées lues. Le script vérifie d'abord `REDIS_KEYS.engineEpoch`, puis la continuité des `seq` depuis `REDIS_KEYS.engineEventCursor`, puis que l'indice de chaîne dépasse strictement celui déjà écrit ; une condition fausse, rien n'est écrit. Tout ce que la machine sort pendant un `tick()` ou un `handle()` part dans **un** lot atomique.
- **Lecture** (`redis/input-reader.ts`) : `bets-events` et `engine-commands` par un groupe de consommateurs (`engine`), accusé de réception après l'écriture de la réponse ; chaque entrée validée contre son schéma avant d'atteindre la machine ; remise synchrone, la machine prenant l'heure en tête de `handle()` (D-013).
- **Démarrage** (`redis/startup.ts`) : prise de l'époque, puis lecture de la configuration (`REDIS_KEYS.gameConfig`, D-030), du curseur des événements et du curseur de chaîne. Refus de démarrer, sans rien écrire, sur toute incohérence (codes : README).
- **Moteur assemblé** (`engine-runtime.ts`, `createEngineRuntime`) : machine, adaptateurs, battement `sync.heartbeat` toutes les `syncIntervalMs` avec l'heure serveur. Deux modes : temps réel (`start()`) et pas à pas sur horloge manuelle (`startManual()`, `step()`) pour les tests.
- **Minuteurs** (`scheduler.ts`) : seul fichier du moteur qui arme un minuteur réel, injecté. Aucun n'est armé pour un instant d'une manche ; aucune clé n'a de durée de vie.
- Pas de SQL, pas de portefeuille, aucun mouvement d'argent.

**Comment est prouvé que deux moteurs ne peuvent pas écrire en même temps (D-059, EC-32).**

- La condition et l'écriture sont dans le même script : Redis n'exécute rien entre les deux. Il n'existe pas d'écriture du moteur hors de ce script (contrôlé par `MONITOR` sur 1 000 manches : liste fermée des commandes vues).
- Une époque ne démarre qu'un moteur : la prise n'accepte qu'une valeur strictement supérieure à celle de Redis.
- Exécuté contre Redis : époque changée pendant une manche → le moteur reçoit encore une mise et un encaissement, passe le départ, l'arrêt, des dizaines de battements : **flux, curseurs, état public, clés et Pub/Sub strictement inchangés**, les deux entrées lues restent non acquittées pour son successeur, le moteur s'arrête (`STALE_EPOCH`). Ancien moteur figé pendant une reprise puis relâché : aucune de ses écritures n'aboutit ; la décision écrite avant reste acquise. Écrivain destitué qui tente 2 000 écritures de toute nature pendant que son successeur en fait 500 : 2 000 refus, 0 entrée. Trois écrivains sous la **même** époque (cas que la prise interdit) : le curseur arbitre, le flux reste 1, 2, 3… sans trou ni doublon, un lot est entier ou absent.
- Contre-épreuve : la vérification de l'époque retirée du script, quatre tests échouent ; celle du `seq`, un test échoue. Script remis en état.

**Comment est prouvé que rien ne fuit dans Redis avant l'arrêt.** Deux preuves, toutes deux de l'extérieur du moteur (`testing/redis-observer.ts` : `MONITOR`, `PSUBSCRIBE *`, vidage de toute la base après chaque pas).

- **Balayage sur 1 000 manches** (43 290 pas, mises, annulations, encaissements, manches invalidées, changement de configuration) : 479 670 commandes vues par Redis, dont 210 585 exécutées par les scripts (177 076 pendant qu'une manche est scellée), 27 609 messages, 43 291 vidages. Les graines de la chaîne sont connues du test : aucune avant l'événement qui la révèle (62 595 occurrences, toutes après) ; aucun champ de résultat pendant qu'une manche est scellée ; aucune clé avec durée de vie ; aucune clé, aucun canal, aucune commande hors de la liste attendue ; `SET` sans option ; chaque valeur lue est celle qu'un script a écrite. Les journaux du moteur et des adaptateurs : aucune graine, révélée ou non.
- **Non-interférence, 8 paires** (points d'arrêt éloignés, voisins, à un centième, autour des seuils du trafic) : deux moteurs identiques en tout sauf la chaîne laissent des transcriptions Redis (commandes, clés, valeurs, durées de vie, entrées de flux, à chaque pas de 50 ms) **identiques au caractère près** jusqu'à l'arrêt de la plus courte, empreinte publiée masquée ; elles diffèrent ensuite. Une valeur, un ordre, un instant d'écriture ou une durée de vie qui dépendrait du point d'arrêt les ferait différer.
- Contre-épreuves : le balayage retrouve une graine, la graine de la manche suivante, un champ de résultat, une clé étrangère et une durée de vie **plantés dans Redis** (test permanent). Dans le code : un battement supplémentaire émis 300 ms avant l'arrêt (aucune graine, seulement un instant) fait échouer les 8 paires ; un `PEXPIRE` sur l'état public fait échouer le balayage. Code remis en état.

**Vérifié** (exécuté le 2026-11-30 depuis la racine de ma copie, après `npm ci`).

- `npm run typecheck -w @shivala/engine` : réussite. `npm test -w @shivala/engine` : **19 fichiers, 142 tests, tous réussis** (126 à l'arrivée). `npm run lint` : réussite. `npm run build` : réussite ; paquet compilé essayé hors Vitest, 5 manches enchaînées en temps réel contre Redis depuis `dist/`.
- `npm run test:integration` : **10 fichiers, 133 tests, tous réussis**, dont 32 du moteur, sur **Redis 7.0.15 et PostgreSQL 16.15 locaux** jetables (`scripts/dev-infra-local.sh`, ports 63730 et 54373 ; pas de Docker, donc pas l'image de `docker-compose.yml`).
- Critères de la fiche : balayage avant `CRASHED` (ci-dessus) ; consommateur arrêté avant son accusé puis relancé : tous les événements manqués, une fois chacun après déduplication par `seq` ; **battement en temps réel : écarts de 994 à 1 009 ms** sur cinq exécutions (critère ± 50 ms) ; `seq` 1, 2, 3… sur 40 puis 1 000 manches ; époque changée ; moteur relancé à `lastSeq + 1` et à la graine suivante ; curseur absent alors que des manches existent ; `bets.bet_placed` lu hors de `BETTING` ou pour une autre manche → `engine.bet_refused`, par les flux.
- En temps réel aussi : commande d'encaissement écrite dans le flux → décision relue par le test en 0,6 à 1,4 ms (Redis local, sans charge : ce n'est pas la mesure de D-036) ; connexion d'écriture perdue → arrêt `WRITE_ERROR`, rien d'écrit ensuite ; connexion de lecture coupée → le lecteur revient seul, aucune entrée perdue.
- `npm test` et `npm run typecheck` du dépôt : mêmes échecs qu'à l'arrivée, tous dans `tests/src/contracts/` (38 tests, 15 erreurs de type), aucun ailleurs.

**Non vérifié, ou pas fait.**

- **Manche interrompue.** Un moteur relancé ouvre une nouvelle manche sans invalider celle que son prédécesseur a laissée en cours (D-059, E-4) : c'est J3-K1. **D'ici là, relancer un moteur pendant une manche laisse ses mises sans issue.**
- Verrou, secours, incrément de l'époque : J3-K1. Processus, source de la chaîne, mesures : J3-K2.
- Une erreur d'écriture arrête le moteur ; il ne réessaie pas (issue inconnue). Redis indisponible plusieurs secondes, Redis revenu à un état antérieur : non essayés (J5-S3).
- Aucune limite à la file d'écriture si Redis ralentit. Aucun flux n'est tronqué.
- Le service de mises et la passerelle réels n'existent pas encore : leurs rôles sont tenus par des doublures de test.

**Demandes aux autres.**

- **À Awa — forme d'une entrée de flux (contrat manquant).** Rien ne dit comment un message est rangé dans une entrée de flux. J'ai pris : un champ **`payload`** qui porte le JSON du message, sur les trois flux (`STREAM_PAYLOAD_FIELD`, exporté par `@shivala/engine`). À inscrire dans `@shivala/protocol`, où Mariam et Yao le prendront ; je retirerai ma constante.
- **À Awa — groupes de consommateurs.** Le moteur lit par le groupe `engine` (consommateur `active-engine`), à nommer dans le contrat. À sa prise d'époque il crée aussi, **s'il n'existe pas**, le groupe `bets` sur `engine-events` à partir du premier événement : un groupe créé plus tard à `$` manquerait tout ce qui précède. À confirmer, ou à retirer si le service de mises ne lit pas par groupe.
- **À Awa — époque en J2.** « Fournie au démarrage » est mis en œuvre ainsi : elle doit être strictement supérieure à celle de Redis, et le démarrage l'y inscrit. Qui lance un moteur (J2-S1) lui donne donc une époque neuve à chaque lancement. Par ailleurs la diffusion d'un moteur destitué est bloquée elle aussi (même script) : plus strict que D-059, qui ne l'exigeait pas.
- **À Awa — `CONVENTIONS.md` §8 : Pub/Sub n'est pas cloisonné par base logique.** Un canal est commun à toutes les bases d'un serveur Redis, et `MONITOR` les voit toutes. Deux fichiers d'intégration qui publient sur `REDIS_PUBSUB_CHANNELS.broadcast` en parallèle lisent les messages l'un de l'autre. Mes trois suites sont pour cela dans **un** fichier. Dès que Mariam ou Yao auront des essais qui publient sur ce canal, mes comptes de messages et les leurs se gêneront : il faut une règle (un serveur Redis par fichier, ou les fichiers qui publient en série).
- **À Awa — troncature de `engine-events`.** Personne ne tronque le flux. Au démarrage j'accepte un flux vide avec un curseur avancé, et je refuse un flux dont le dernier événement n'est pas celui du curseur. Qui tronque, et quand : à décider avant la mise en ligne.
- **À Awa — entrée non valide.** Une entrée qui ne satisfait pas son schéma est journalisée (`input_rejected` : flux, identifiant, noms de champs), acquittée et écartée. Pour une commande d'encaissement, le joueur n'a alors aucune réponse. Faut-il une alerte ?
- **À Awa, pour information.** L'état public `SETTLED` d'une manche non invalidée n'est jamais lisible : il est remplacé, dans le même lot, par le `BETTING` de la manche suivante.
- **À Mariam (J2-M3, J2-M4).** Écrire dans `bets-events` avec le champ `payload` ; publier `REDIS_KEYS.gameConfig` avant le démarrage du moteur (sinon `GAME_CONFIG_MISSING`) ; sans `bets.round_closed`, aucune manche suivante ne s'ouvre ; le groupe `bets` existe dès le premier événement.
- **À Yao (J3-Y1, J3-Y2).** Écrire `gateway.cashout_requested` dans `engine-commands` avec le champ `payload` ; le canal de diffusion porte l'enveloppe JSON ; `sync.heartbeat` est publié par le moteur.
- **À Seydou (J2-S1).** `createEngineRuntime`, `connectEngineRedis` sont exportés. Les doublures Redis (`testing/redis-harness.ts`, `testing/redis-observer.ts`) ne le sont pas : à exporter si tu en veux. `ENGINE_SECRECY_ROUNDS` règle le nombre de manches du balayage. Ne pas attendre d'un moteur relancé qu'il invalide la manche interrompue (J3-K1).

**Questions pour le décideur produit.** Aucune.
## 2026-11-30 — Mariam — tâches J2-M1 et J2-M2 (« Ajout J2-A1 »), J2-M3 (placement et annulation des mises)

Branche `j2/mariam-m3`. Session reprise après l'interruption du 2026-11-28. Je n'ai modifié que `db/`, `services/wallet-connector/`, `services/bets/` et cette entrée. Je n'ai fait ni J2-M4 ni J2-M5.

**Ce que j'ai trouvé à la reprise.** Un commit terminé (migration `0007`, compléments du connecteur) : relu et rejoué, il tient (typage, 268 tests unitaires et 126 tests d'intégration des trois dossiers à l'arrivée). Un commit « wip » de sept fichiers dans `services/bets/src/` : requêtes SQL, table de D-050, application des événements du moteur, envoi des annulations, ports, calculs. **Il n'avait ni logique de placement, ni API HTTP, ni doublure du moteur, ni aucun test, et rien n'y avait jamais été exécuté.** Je l'ai gardé comme base après relecture, et j'y ai repris : la règle W-2 de l'envoi des annulations (elle se fiait à « ce processus a fini ses tentatives », faux dès qu'une autre réplique en a lancé une : elle compare maintenant le nombre de tentatives comptées en base à celles de ce processus), la sélection des mises à réémettre (une mise marquée à l'instant était réécrite par la boucle de fond en même temps que par sa propre demande), et une fonction morte.

**Fait — (1) « Ajout J2-A1 » de J2-M1 et J2-M2.** Tout est dans le commit du 2026-11-28, vérifié aujourd'hui : préavis sur les cinq clés de D-063 (refus à 23 h 59 min 59 s et acceptation à 24 h, **pour chacune des cinq clés**, `maxBet` compris) ; marque « soumise au moteur » posée une fois, à l'horloge de la base, refusée après le départ ou l'invalidation et avant un débit réussi (D-064) ; une ligne par position appliquée, deux lignes de même `seq` refusées, événements en conflit conservés (D-065) ; état des gains dont le crédit est refusé, échéance à 24 heures, inscription du versement (D-066) ; `rounds.opened_at` existait déjà (D-069). Connecteur : code d'un `ERROR` recoupé avec son statut HTTP (EC-50 c) ; débit appliqué puis rejeté `REPLAYED_REQUEST` → issue `ERROR`, annulation qui rétablit le solde une seule fois. Ajouté aujourd'hui : `db/README.md` décrit `0007`, et **migration `0008`** (un index sur `engine_events_applied (event_id)`, voir plus bas).

**Fait — (2) J2-M3** (détail : `services/bets/README.md`).

- `BetsService` (`service.ts`) : `placeBet`, `cancelBet`, `playerState`, `applyEngineEvent`, `recover`, boucle de fond. La réponse à une demande est la valeur de retour ; rien n'est publié vers un joueur (D-053).
- API HTTP interne (`http.ts`, Fastify) : les trois routes de la tâche, corps et réponses validés par les schémas de `@shivala/protocol` ; `200` pour une réponse, refus attendu compris ; `400` corps non conforme ; `503` issue pas encore connue (la passerelle rejoue le même `requestId`) ; `500` sans aucun détail interne. Les trois autres routes de `BETS_INTERNAL_API` répondent `404` (J2-M5, J3-M1).
- Validation sur la configuration **de la manche** (D-030) ; emplacement, `requestId` et plafond arbitrés par la base seule (D-054, D-062, D-061).
- Débit avant acceptation ; chaque tentative comptée avant son envoi sous le verrou partagé de la manche (W-1) ; refus immédiat à la fermeture (W-3) ; annulation après la fin locale du débit (W-2), rejouée jusqu'à une réponse définitive (W-4), tracée, alertée, débit sur la liste à surveiller (W-5) ; `ERROR` traité comme une issue inconnue (D-067). Table de données : `wallet-outcomes.ts`, un test par ligne.
- Soumission en deux écritures dans l'ordre de D-064 : marque en base (S-1), puis `bets.bet_placed` (S-2) ; réémission au démarrage et toutes les `resubmitAfterMs` (S-4) ; alerte `BET_SUBMISSION_UNANSWERED` (S-7).
- Événements du moteur du placement appliqués dans l'ordre de `seq`, par `resolveEngineEvent` et la table des effets (`engine.round_opened`, `bet_registered`, `bet_refused`, `bet_unregistered`, `cancel_refused`, `round_started`).
- `RedisBetsEventSink` : écriture de `bets-events` dans le flux Redis. Doublure du moteur en mémoire (`EngineDouble`, exportée pour J2-M4 et J2-S1).

**Choix que j'ai faits et qu'Awa doit relire.**

1. **Seuils de D-064, fixés ici : `resubmitAfterMs` = 2 000 ms, seuil de `BET_SUBMISSION_UNANSWERED` = 30 000 ms** (valeurs proposées par la décision, non mesurées). À consigner dans `ARCHITECTURE.md` §8.9, que je ne modifie pas.
2. **Réponse à un rejeu.** Elle est reconstruite depuis la base (statut, cause, statut et code du débit), jamais mémorisée à part. Un refus prononcé **avant** tout enregistrement (validation, emplacement pris, plafond, `BETTING_CLOSED`) n'est donc pas mémorisé : le même `requestId` rejoué est réévalué, et peut être accepté. « Même demande, même réponse » vaut dès qu'une mise est enregistrée.
3. **Emplacement que la manche n'offre pas** (`slot` 2 quand `slotsPerPlayer` vaut 1) : `SLOT_TAKEN`, faute de code propre.
4. **Annulation d'une mise encore `PENDING`** : `BET_NOT_ACTIVE` ; `bets.cancel_requested` n'est écrit que pour une mise `ACTIVE` (§8.2).
5. **Refus d'annulation.** Le service ne le mémorise pas : il lit l'événement `engine.cancel_refused` appliqué pour la mise, par son `eventId`, depuis n'importe quelle réplique. D'où la migration `0008` (index), sans quoi la recherche parcourt une table jamais purgée.
6. **Débit qui répond `OK` après la fermeture.** La mise est déjà refusée et l'annulation enregistrée ; le débit **reste `UNRESOLVED`** (seul le rapprochement le règle, W-5) et la réponse tardive laisse une ligne `audit_log` (`debit.answer_after_refusal`).
7. **Garde d'admission** (`betIntakeGuardMs`) : appliquée à la validation et aux **rejeux** d'un débit, pas à la première tentative d'une mise déjà enregistrée.
8. **Alerte locale `WALLET_DEBIT_ANOMALY`** (débit refusé `PLAYER_NOT_FOUND`, réponse de débit illisible) : D-050 demande une alerte et ne nomme aucun code d'`OPERATIONAL_ALERTS`.
9. **Forme d'une entrée du flux `bets-events`** : un champ `event` qui porte l'événement en JSON. Le contrat nomme le flux, pas ses champs.
10. **Événements de fin de manche** (`cashout_decided`, `round_crashed`, `round_voided`, `round_settled`) : le service **s'arrête** devant eux (ni appliqués, ni acquittés, ni sautés) jusqu'à J2-M4.

**Vérifié** (exécuté le 2026-11-30 depuis la racine de ma copie, après `npm ci`). PostgreSQL **16.15** et Redis **7.0.15** locaux, jetables (ports 55420 et 63720), arrêtés et supprimés ensuite. Pas de Docker : rien n'a tourné sur PostgreSQL 17.

- `npm run lint` : réussite. `npm run build` : `db`, `wallet-connector` et `bets` compilent ; **`@shivala/engine` échoue** (état connu de `j2/integration`). `npm run typecheck` : aucune erreur dans mes trois dossiers ; erreurs restantes dans `services/engine` et `tests/` (connues).
- `npm test` : **mes trois dossiers, 21 fichiers, 333 tests réussis, 0 en échec** (268 à l'arrivée). Dans le dépôt entier : 75 échecs, tous dans `services/engine` (3 fichiers) et `tests/src/contracts/` (8 fichiers), aucun chez moi.
- `npm run test:integration` : **15 fichiers, 186 tests réussis, 0 en échec** (126 à l'arrivée ; +60 dans `services/bets`). Dix exécutions de suite sans échec, après correction de six de mes essais qui dépendaient de la charge de la machine (délais trop courts, assertion faite avant la fin d'une écriture).
- Les essais d'intégration de `services/bets` font tourner le **service réel sur PostgreSQL**, le **vrai client signé contre le portefeuille simulé en HTTP**, et, pour `submission.integration.test.ts`, le **flux Redis réel** ; le moteur est la doublure. Chaque essai a sa base, clonée de celle du fichier.
- Cas d'argent, chacun avec son essai : même `requestId` deux fois, puis quatre fois **en parallèle sur deux instances** → une mise, un débit ; deux mises concurrentes sur un emplacement → une seule, l'autre jamais débitée ; délai dépassé du débit → rejeu du même `txId`, un mouvement ; réponse perdue après effet → un mouvement ; portefeuille muet jusqu'à la fermeture → refus immédiat, aucun débit ensuite, annulation partie **après** la fin de la tentative ; **P-3**, débit retenu puis délivré après son annulation → `DEBIT_ROLLED_BACK`, aucun mouvement ; débit appliqué mais répondu après la fermeture → remboursé une fois ; `ERROR` / `REPLAYED_REQUEST` après effet → annulation, solde rétabli, alerte ; `ERROR` / `TX_ID_CONFLICT` ; `REFUSED` (trois codes) → aucune annulation ; annulation rejouée → aucun second mouvement ; réponse d'annulation perdue, rejetée, `DEBIT_NOT_FOUND` (deux lectures), `DEBIT_ALREADY_CREDITED` ; les cinq cas de D-054 ; 50 placements simultanés au bord du plafond sur deux instances → 20 acceptés, total exact ; arrêt entre la marque et l'événement puis reprise, mises ouvertes (la mise joue) et mises fermées (refusée par le moteur doublé, remboursée) ; arrêt juste après le débit, avant toute écriture → un seul débit ; annulation en toute fin de fenêtre, lue par le moteur après la fermeture (refusée, la mise joue) et avant (annulée, remboursée une fois).
- **Les essais ont été éprouvés par mutation** : événement écrit avant la marque, annulation qui n'attend pas le débit, `ERROR` sans annulation, classement par position seule, reprise sans réémission — chacune fait échouer les essais qui la visent.

**Non vérifié.**

- PostgreSQL 17 ; TLS ; un portefeuille réel ; la charge. Les seuils et les délais sont des valeurs de départ.
- **W-1 entre le comptage d'une tentative et son départ sur le réseau** : la tentative est comptée sous le verrou, envoyée juste après. Si le départ de la manche est appliqué dans cet intervalle, la requête part quelques millisecondes après. L'annulation attend alors la fin de cette tentative (W-2) : sur une autre réplique, par la marge `debitAttemptBoundMs` (délai d'un appel + 500 ms), pas par une preuve.
- Un arrêt **brutal** du processus : les essais d'arrêt simulent la panne par un flux ou un client qui échoue, puis un service neuf sur la même base ; aucun processus n'est tué.
- Aucun lecteur du flux `engine-events` n'existe : `applyEngineEvent` est appelé par la doublure.

**En suspens.**

- J2-M4 : événements de fin de manche, gains, crédits, clôture ; choix du mode de lecture du flux et seuil de `ENGINE_EVENT_GAP`.
- `feed.bet` : le service signale la mise devenue `ACTIVE` (`BetActivationListener`), il ne publie pas le message, qui exige le pseudo masqué (R-8, J3-M1).
- Processus, journal, mesures, authentification interne (D-060) : J3-M1.
- Mesure du nombre de mises annulées par joueur et par manche (D-054) : J3-M1.

**Demandes aux autres.**

- **À Awa** — relire les dix choix ci-dessus. En particulier : (1) consigner les deux seuils dans `ARCHITECTURE.md` §8.9 ; (3) faut-il un code propre pour un emplacement non offert ? (8) ajouter une alerte pour un débit refusé `PLAYER_NOT_FOUND` ou illisible à `OPERATIONAL_ALERTS`, ou me dire lequel des codes existants employer ; (9) fixer dans le contrat la forme d'une entrée des trois flux Redis. Entrée `CHANGELOG.md` pour les migrations `0007` et `0008`.
- **À Awa** — `owesBetPlacedEvent` dit qu'une mise marquée doit son événement « à chaque `resubmitAfterMs` » : je compte l'écart depuis la **marque** tant que l'événement n'a jamais été écrit, pour ne pas doubler l'écriture de la demande en cours. Dis-moi si tu lis la règle autrement.
- **À Koffi** (J2-K3) — le lecteur de `bets-events` : un champ `event` en JSON par entrée (`BETS_EVENT_STREAM_FIELD`, `readBetsEventStream`). `bets.bet_placed` peut arriver plusieurs fois pour une mise (S-4) ; `bets.cancel_requested` aussi (double clic du joueur) : une réponse à chaque lecture me convient, je n'en applique qu'une.
- **À Seydou** — `EngineDouble` et le banc `services/bets/src/testing/harness.ts` (non exporté) sont là pour J2-S1. Les `it.todo` que cette tâche rend écrivables : EC-44 (service arrêté entre les deux écritures : je n'ai couvert que le point « après la marque » ; le point « avant la marque » est l'essai « arrêt juste après le débit »), D-054 côté service, EC-21, EC-50 (b), le test de concurrence de D-061. Je n'en ai fermé aucun moi-même.

**Questions pour le décideur produit.** Aucune nouvelle. R-8 (pseudo masqué) retient la publication de `feed.bet`.

## 2026-11-30 — Coordinateur : vague 2 du jalon 2 intégrée

- Intégrées sur `j2/integration` : J2-Y1b (Yao, protocole version 5), réparation du moteur + J2-K2 + J2-K3 (Koffi), ajouts J2-A1 + J2-M3 (Mariam), relecture de la vague 1 et décisions D-070 à D-077 (Awa).
- Vérifié après assemblage : `lint` et `build` réussis ; `npm test` : 2 123 réussis, 44 échecs, **tous** dans `tests/src/contracts/` (listes figées du testeur, à réexaminer par Seydou ; 15 erreurs de type au même endroit) ; `npm run test:integration` : 218 réussis sur 218 (PostgreSQL 16 et Redis locaux).
- **Désaccord à trancher par Awa avant J2-M4** : forme d'une entrée des flux Redis — Koffi écrit un champ `payload`, Mariam lit un champ `event`. Les deux services ne se sont encore jamais parlé.
- Reste pour clore J2 : J2-M4, J2-M5, J2-Y2, réexamen des tests de contrat (Seydou), J2-S1, J2-S2, J2-A2. Relecture de J2-K2, J2-K3 et J2-M3 par Awa non faite.

## 2026-11-30 — Yao — tâche J2-Y2 (protocole version 6 : `history.rounds` vérifiable, plafond de `pending`, textes validés)

Branche `j2/yao-y2`. Je n'ai modifié que `packages/protocol/src/client/`, `docs/PROTOCOL.md` et cette entrée. Aucun message nouveau, aucune décision nouvelle : la version 6 réalise D-071 et D-077 (point 5).

**Fait.**

| Message | Changement | Détail |
| --- | --- | --- |
| `history.rounds` | **forme modifiée** | chaque manche porte en plus `chainIndex` et `openedAtMs` (obligatoires) ; `historyRoundSchema` est construit sur `archivedRoundViewSchema` (`crashPointCents` renommé `crashPoint`, tout le reste repris tel quel) ; **contrôle ajouté** : `chainIndex` strictement décroissant (un trou n'est pas refusé, il se lit) |
| `parameters.schedule` | forme inchangée, **contrôle resserré** | `pending` : 20 au plus (`NOTICE_BOUND_PENDING_CHANGES_MAX`) et 4 au plus par clé (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`) ; **`SCHEDULE_MAX_PENDING_CHANGES` (49) retiré des exports** |
| `parameters.announced` | forme inchangée | décrit comme émis **après la validation** de l'insertion (D-072) : commentaire du schéma, `PROTOCOL.md` §6.11 et §7.1 |
| `state.sync` | forme et contrôles inchangés | règle de D-077 point 2 écrite et exécutable : nouvelle fonction `splitPlayerStateBets(bets, roundId)` (la passerelle s'en servira en J3-Y2) |

- **`PROTOCOL_VERSION = 6`.** Les exemples (`SERVER_MESSAGE_EXAMPLES['history.rounds']`, `protocolVersion` des `state.sync`) et les blocs JSON de `PROTOCOL.md` suivent.
- **`PROTOCOL.md`.** « Proposition » retiré partout (un test le refuse désormais) ; §3.5 (version 6) ; §2.2 et §5.1 : définition unique de `openedAtMs` (D-071 point 2) ; §2.4 et §6.8 : `chainIndex`, `openedAtMs`, ordre, trous ; §5.12 : règle de répartition de D-077 (tableau de six cas, conséquence assumée) et solde selon D-073 ; §6.13 : plafond de `pending`, étape 4 sur une manche archivée, liste de l'invérifiable refaite ; §7.1 ; §8 à jour (décidé / reste ouvert).

**Secret du point d'arrêt — `chainIndex` et `openedAtMs` d'une manche archivée** (raisonnement complet : `PROTOCOL.md` §2.4 ; tests : `version-6.test.ts`, sur une petite chaîne SHA-256 réelle).

- **L'indice d'une manche archivée n'est pas une information sur la graine suivante.** La chaîne est jouée vers les antécédents (`graine[i] = SHA-256(graine[i+1])`) : une graine révélée ne donne que des graines antérieures. L'indice dit laquelle des graines a servi, pas ce qu'elle vaut, et n'entre pas dans le tirage. Il ne révèle que le **rang** de la manche en cours (dernier rang + 1) : un compteur, que `voided.rounds` publiait déjà. La graine de la dernière manche archivée **est** le `seedHash` de la manche en cours, déjà public.
- **`openedAtMs`** est le nombre déjà publié par le `round.betting` de la manche ; il ne date que des manches finies.
- Testé : ni la graine de la manche en cours ni une graine à venir n'est dans le message ; hacher tout ce qui est listé n'y mène pas ; la manche en cours est refusée quel que soit le rang ou l'instant qu'on lui donne ; une entrée refuse tout champ nommant une autre manche (`nextSeed`, `nextChainIndex`, `nextOpenedAtMs`…) ; **aucun message pouvant partir avant la fin d'une manche ne porte de `chainIndex`**, et `round.betting` comme les formes `BETTING` et `RUNNING` de `state.sync` le refusent.
- **Limite, dite au §2.4 :** le schéma refuse la manche en cours par son identifiant ; il ne peut pas refuser une manche « à venir » d'après son rang, puisque le rang de la manche en cours n'est publié par aucun message. Contrôle laissé au client, sans confiance dans le serveur (§6.8, règle 4) : aucune entrée ne porte le `seedHash` de la manche en cours ni un `seedHash` dont le SHA-256 est le sien.

**Réserves d'Awa sur J2-Y1 / J2-Y1b (D-070, D-071 point 1, D-077 point 5).** Levées, toutes dans mon périmètre : `chainIndex` et `openedAtMs` dans `history.rounds` avec l'ordre ; plafond de `pending` ; `parameters.announced` après validation ; « proposition » retiré ; §8 ; §6.13 ; §5.1 et §2.2 ; §5.12 (D-077, D-073) ; §7.1. Restantes : aucune dans mon périmètre. Hors périmètre, donc non faites : README de `@shivala/protocol`, `CHANGELOG.md`, `ARCHITECTURE.md` (demandes ci-dessous).

**Vérifié** (depuis la racine de ma copie, après `npm ci`). `npm run typecheck -w @shivala/protocol` : réussite. `npm test -w @shivala/protocol` : 23 fichiers, 1 174 tests, tous réussis (à l'arrivée : 22 fichiers, 1 135). `npm run lint` : réussite. `npm run build` : réussite. `npm run typecheck -w @shivala/engine` : réussite ; `npm test -w @shivala/engine` : 19 fichiers, 142 tests, tous réussis — **le moteur n'émet aucun des messages modifiés**, rien à reprendre chez Koffi.

**Non vérifié.** Aucun service ne construit encore `history.rounds` ni `parameters.schedule` (routes `recentRounds` et `drawParameterSchedule` non codées : J3-M1, J2-M5) ; `splitPlayerStateBets` n'est exécutée que par ses tests. Je n'ai pas lancé `npm test` du dépôt entier.

**Pour Seydou — `tests/src/contracts/` (je n'y ai pas touché).** 47 tests y échouent après ce changement, 44 avant sur ma copie. Champs et exports à reprendre dans les listes figées et les jeux d'essai :

- `history.rounds`, chaque manche : **ajout de `chainIndex`, `openedAtMs`** ; ordre `chainIndex` strictement décroissant exigé. Aucun champ retiré ni renommé.
- `PROTOCOL_VERSION` vaut **6**.
- Export **retiré** : `SCHEDULE_MAX_PENDING_CHANGES` (importé par `draw-parameters.test.ts` et `closing-decisions.test.ts`) ; `pending` : 20 au plus, 4 par clé. Export **ajouté** : `splitPlayerStateBets`.
- Tests que ce changement fait échouer : `closing-decisions.test.ts` « EC-47 — "no round is missing" … an archived round has none » (écart attendu qui passe : l'historique porte `chainIndex`) ; `draw-parameters.test.ts` « history.rounds, every entry » ; `secrecy-monitor.test.ts` « the running round listed in history.rounds: the schema now refuses it … » ; `secrecy.test.ts` « EC-25 — history.rounds … must name that round and is refused when it lists it » (les trois : manches d'essai sans les deux champs). `documents.test.ts` « EC-41 (6) » redevient un écart attendu : README et `CHANGELOG.md` disent encore la version 5.
- EC-46 (a) et EC-47 de `closing-decisions.test.ts` (signalés par Awa) : la réponse est maintenant aussi dans les messages client.

**Demandes aux autres.**

- **À Awa** — (1) relire la version 6 et la consigner (aucun choix nouveau ; un ajout hors fiche : la fonction `splitPlayerStateBets`). (2) README de `@shivala/protocol` (cite `SCHEDULE_MAX_PENDING_CHANGES` et la version 5), `CHANGELOG.md`, `ARCHITECTURE.md` §8 (« Reste à venir, version 6 ») : hors de mon périmètre. (3) Si le rang de la manche en cours devait un jour être publié (`chainIndex` dans `round.betting`), le schéma pourrait refuser dans `history.rounds` toute manche de rang supérieur ou égal ; aujourd'hui ce contrôle est au client. À décider seulement si le contrôle côté client ne suffit pas.
- **À Mariam** — J3-M1 : `recentRounds` rend `openedAtMs` tel qu'archivé et l'ordre décroissant, sinon la passerelle ne peut pas émettre `history.rounds`. J2-M5 : `parameters.announced` part après la validation de l'insertion et après le recontrôle de D-072, jamais depuis la transaction.
- **À Inès** — J4-I5 : la page de vérification peut contrôler le préavis d'une manche de l'historique (`openedAtMs`) pour `houseEdgeBps` et `maxMultiplierCents`, lire les trous (`chainIndex`) et comparer `seedHash` et `seed` de deux voisines ; règle 4 du §6.8 à appliquer à la réception de `history.rounds`.

**Questions pour le décideur produit.** Aucune nouvelle (Q-24 et R-10 restent ouvertes : preuve opposable du préavis).
## 2026-11-30 — Mariam — tâche J2-M4 (encaissements, gains, file des crédits, clôture de manche) et premier essai réel moteur ↔ mises

Branche `j2/mariam-m4`. Je n'ai modifié que `db/`, `services/wallet-connector/`, `services/bets/`, `package-lock.json` (deux lignes : dépendances de test) et cette entrée. Je n'ai pas fait J2-M5. La session a été coupée une fois ; le travail a été repris tel quel et vérifié de nouveau en entier avant d'écrire ceci.

**Fait — (1) forme des flux et contrat de `playerState`.**

- **Un champ `payload`** qui porte le message en JSON, dans les deux sens : ce que j'écris dans `bets-events`, ce que je lis dans `engine-events` (`STREAM_PAYLOAD_FIELD` de `services/bets/src/redis-events.ts`, même valeur que celle du moteur ; un test compare les deux constantes). `BETS_EVENT_STREAM_FIELD` reste exporté, avec cette valeur.
- **`playerState`** : l'ordre « manche la plus récente d'abord, puis emplacement » était déjà celui de la requête ; **il ne lit plus le portefeuille** (D-073) — `balance` est le dernier solde qu'une réponse du portefeuille a donné à cette réplique, ou `null`. Essai : portefeuille coupé, cinq appels, aucune requête reçue par le portefeuille. `recentRounds` rend `chainIndex` et `openedAtMs` (D-071).

**Fait — (2) J2-M4** (détail : `services/bets/README.md`, « Ce que J2-M4 livre »).

- Les dix événements du moteur sont appliqués dans l'ordre de `seq`, par `resolveEngineEvent`, une ligne par position, aucune purge. Le service ne s'arrête plus devant la fin de manche.
- **Gain calculé en un seul endroit** (`payout.ts`, `cashoutPayout`) : `min(floor(amount × multiplierCents / 100), maxPayoutPerBet)`, en entiers. Recoupement de D-060 (`crossCheckCashoutDecision`) avant toute écriture ; décision rejetée → aucun mouvement, événement gardé en entier, alerte `ENGINE_DECISION_REJECTED`.
- Mise `CASHED` et ligne de crédit **dans la transaction qui avance le curseur** (D-070). Crédit envoyé ensuite, compté avant l'envoi, rejoué avec le même `txId` jusqu'à une réponse définitive ; table de données `CREDIT_ANSWER_RULES`.
- **File des crédits.** `wallet_tx` est la file persistante. Deux relanceurs derrière un même port : `BullCreditDispatcher` (BullMQ, D-007 : un travail par crédit, identifiant `credit_<betId>` parce que BullMQ refuse « : ») et `LocalCreditDispatcher` (en processus, par défaut : il ne demande que la base). Les deux se reconstruisent depuis `wallet_tx` (`rebuildCreditQueue`, appelé au démarrage et par la boucle de fond).
- Crédit refusé (D-062, D-066) : plus rejoué, deux alertes au premier refus, état des gains à verser (`refusedCreditsReport`), alerte de retard, inscription du versement par ajout, aucun second crédit.
- Arrêt : mises actives `LOST`, archive de `crash_point` et de `seed`. Invalidation : mises en attente ou actives `REFUNDED` et annulées, encaissements confirmés conservés, alerte `ROUND_VOIDED`, ligne `audit_log`. `bets.round_closed` écrit quand plus aucune mise de la manche n'est `PENDING`, réécrit jusqu'à `engine.round_settled`.
- `engine.round_opened` : recoupement des cinq clés liées avec `game_config` à `openedAtMs` (D-071) ; valeur en avance → `DRAW_PARAMETER_NOTICE_VIOLATED`, la manche n'est pas arrêtée.
- Publications validées par `parseServerMessage` : `bet.cashed`, `balance.updated` (à chaque `OK` d'un crédit ou d'une annulation), `feed.cashout` seulement si un pseudo masqué est fourni (R-8).
- Routes HTTP `recentRounds` et `voidedRounds`. Lecteur du flux (`RedisEngineEventReader`).
- **Migration `0009`** : contrainte « gain ≤ exposition » sur `bets` (demandée par la relecture de la vague 1, jamais posée) et commentaire corrigé des statuts de `wallet_tx`. Aucune autre migration n'était nécessaire : l'état des gains refusés, les conflits et la mémoire des positions venaient avec `0007`.
- Portefeuille simulé sous l'entrée `@shivala/wallet-connector/simulated` (demande d'Awa). L'entrée principale le réexporte encore : `tests/` l'importe de là et je n'y touche pas.

**Choix que j'ai faits et qu'Awa doit relire.**

1. **Mode de lecture du flux (D-058).** Toutes les répliques sont consommatrices du **même groupe `bets`**, chacune sous son nom ; l'accusé de réception ne décide de rien, le curseur en base seul. Événement en avance ou en conflit : jamais acquitté, relu à chaque tour. Entrées d'une réplique muette reprises par `XAUTOCLAIM` après `engineEventClaimIdleMs`. À consigner dans `ARCHITECTURE.md` §8.9.
2. **Seuils fixés ici** (non mesurés) : `ENGINE_EVENT_GAP` après **5 000 ms** ; `bets.round_closed` réécrit toutes les **1 000 ms** ; reprise d'une entrée après **5 000 ms** ; pause entre deux essais d'un crédit de 200 ms à 30 s. `creditAlertAfterMs` : je propose de garder la valeur de `game_config` de la manche (180 000 ms dans les valeurs de test), sans seconde source.
3. **Manche invalidée, en base.** `engine.round_voided` pose le marqueur d'invalidation et révèle la graine ; l'état ne devient `SETTLED` qu'à `engine.round_settled`. Entre les deux, la ligne est « invalidée, en `BETTING` ou `RUNNING` » : aucune mise n'y est acceptée.
4. **Recoupement de D-060**, lu à la lettre : je n'ai pas ajouté de contrôle « multiplicateur ≤ seuil d'office » pour `AUTO` et `MAX_MULTIPLIER`, que la décision ne demande que pour `MANUAL` ; le plafond du gain et la contrainte de la base restent le dernier rempart.
5. **Un arrêt dont la graine ne correspond pas à l'empreinte publiée**, ou dont le point d'arrêt dépasse le maximum, est refusé par la base : je l'enregistre comme anomalie (événement gardé, alerte), la manche reste `RUNNING` et ne se clôt pas. Une personne doit décider ; rien ne le dit encore dans `RUNBOOK.md`.
6. **Alertes levées une fois par processus** (crédit en attente trop longtemps, gain en retard, réponse illisible, trou dans le flux) : une autre réplique ou un redémarrage les relève. Celles d'un refus et d'une requête rejetée sont arbitrées par la base, donc uniques.
7. **Avance de l'horloge pour l'essai des 24 heures** : `reportOverdueRefusedCredits(clockAdvanceMs)` accepte un décalage, qui n'existe que pour les essais ; la base, elle, n'est jamais avancée.
8. **Point d'arrêt d'un test dans le code** : `beforeEngineEventStep`, appelé dans la transaction d'application, sert à simuler un arrêt entre deux écritures. Jamais renseigné hors des essais.

**Premier essai réel moteur ↔ mises** (`services/bets/src/real-engine.integration.test.ts`). Le vrai moteur (`createEngineRuntime`, machine, arbitrage, adaptateurs Redis, non modifié) et le vrai service, qui ne se parlent que par Redis, avec PostgreSQL et le portefeuille simulé en HTTP. L'essai tient les deux rôles qui n'existent pas encore : la passerelle (il écrit `gateway.cashout_requested`) et J2-M5 (il publie `REDIS_KEYS.gameConfig` avant le démarrage du moteur).

- **Horloge manuelle, quatre manches** : manche complète (encaissement manuel à 2,00x, automatique à 1,50x, une mise perdue, une demande trop tardive refusée par le moteur) ; manche à 1,00x (trois mises perdues, cible de 1,01x comprise) ; manche invalidée en `RUNNING` (encaissement confirmé conservé, deux mises remboursées) ; manche invalidée en `BETTING`. **Soldes finaux des trois joueurs vérifiés au franc près**, portefeuille et `wallet_tx` comparés ligne à ligne, aucun gain au-dessus de `amount × point d'arrêt`, archive égale à la chaîne de graines.
- **Temps réel, trois manches** avec des durées raccourcies (mises 1,2 s, pause 150 ms, 2,00x en 231 ms), les deux services laissés à leurs boucles : soldes au franc près, calculés d'avance d'après les points d'arrêt de la chaîne.
- **Aucun désaccord trouvé** entre les deux services : noms des flux, groupes (`engine` et `bets`), création du groupe `bets` par le moteur à partir du premier événement, champ `payload`, ordre et numérotation, accusés (aucune entrée en attente dans aucun des trois flux à la fin), clôture attendue par le moteur. Tous les messages diffusés par les deux services sont valides pour le client.
- **Deux faits à connaître.** (a) Sans `REDIS_KEYS.gameConfig`, le moteur ne démarre pas : c'est J2-M5, pas encore fait. (b) Le moteur ignore un `bets.round_closed` qu'il n'attend pas ; mon service le réécrit donc jusqu'à `engine.round_settled`, ce qui couvre aussi un moteur relancé.
- **Isolement des essais.** La diffusion Redis est commune à toutes les bases logiques d'un serveur (remarque de Koffi). Pour ne pas fausser les comptes de messages de ses essais, la connexion remise au moteur remplace, dans les arguments du script, le nom du canal de diffusion par un canal propre à l'essai ; rien d'autre de ce que le moteur envoie n'est touché. J'ai d'abord essayé un préfixe de clés : il ne convient pas, le moteur compare le nom du flux rendu par Redis à sa constante et n'aurait plus rien lu.

**Vérifié** (exécuté le 2026-11-30 depuis la racine de ma copie, après `npm ci`). PostgreSQL **16.15** et Redis **7.0.15** locaux, jetables (ports 55420 et 63720), arrêtés et supprimés ensuite. Pas de Docker : rien n'a tourné sur PostgreSQL 17.

- `npm run lint` : réussite. `npm run build` : réussite, dix espaces. `npm run typecheck` : aucune erreur dans mes trois dossiers ; les erreurs restantes sont dans `tests/` (connues).
- `npm test` : **mes trois dossiers sans échec** ; dans le dépôt entier, 44 échecs, tous dans `tests/src/contracts/` (les mêmes qu'à l'arrivée).
- `npm run test:integration` : **22 fichiers, 275 tests, tous réussis** (218 à l'arrivée), suite entière en parallèle avec les essais du moteur de Koffi.
- **Cas d'argent, chacun avec son essai contre le portefeuille simulé** : décision livrée deux fois, puis dix fois sur deux instances → un crédit ; seconde décision sur une mise déjà encaissée → anomalie, aucun second crédit ; arrêt livré avant la décision → `CASHED`, un crédit ; départ livré avant l'inscription → `ACTIVE`, aucune annulation ; mêmes événements à deux instances dans des ordres différents avec doublons → un effet chacun ; événement étranger à une position appliquée (il portait une décision d'encaissement) → aucun effet, conservé, une alerte, positions suivantes appliquées ; époque destituée → aucun effet, alerte ; crédit en délai dépassé puis réussi ; réponse du crédit perdue après effet ; dix échecs puis succès (`attempts` = 11, avec l'aiguilleur local et avec BullMQ) ; portefeuille coupé toute la manche (la manche se clôt, les gains arrivent ensuite) ; file BullMQ vidée de force → plus aucune relance, puis reconstruite ; champ inconnu dans la réponse ; requête rejetée et réponse illisible ; crédit refusé (deux codes) et son état jusqu'au versement ; arrêt entre la mise `CASHED` et sa ligne de crédit → ni l'une ni l'autre, curseur intact ; arrêt après l'enregistrement du gain et avant l'appel → repris, versé une fois ; deux instances envoient le même crédit ; invalidation en `RUNNING` avec encaissement confirmé et mises actives ; invalidation en `BETTING` (mise active, mise soumise sans réponse, débit sans issue) ; remboursement dont la réponse est perdue ; encaissement d'office au gain maximal (exactement le plafond) et au multiplicateur maximal ; propriété sur 200 000 cas et manche de huit mises : aucun gain au-dessus de `amount × multiplicateur`, du plafond ni de l'exposition.
- **Épreuve par mutation**, cinq essais, code remis en état : recoupement retiré (6 échecs), crédit refusé rejoué (2), clôture malgré une mise en attente (1), ligne de crédit non écrite (20), événement en avance appliqué (3).

**Non vérifié.**

- PostgreSQL 17, TLS, un portefeuille réel, la charge. Aucun des seuils n'est mesuré.
- **Aucun processus n'a été tué** : les arrêts sont simulés (exception dans la transaction, service arrêté proprement puis service neuf sur la même base).
- **Bascule du moteur** (J3-K1) : un moteur d'une époque supérieure n'a été joué que par la doublure, jamais par deux vrais moteurs.
- Plusieurs répliques du lecteur ont été essayées dans un même processus (deux lecteurs, deux services, une base), pas dans deux processus.
- La file BullMQ avec plusieurs répliques actives en même temps ; la politique `noeviction` de Redis (D-007) n'est vérifiée par rien.
- La purge par Redis d'une entrée encore en attente dans le groupe (le flux n'est jamais tronqué aujourd'hui).

**En suspens.**

- J2-M5 (configuration, publication vers le moteur, recontrôle du préavis, rôles).
- Le processus qui assemble lecteur, file, diffusion et API (J3-M1) ; l'accès du service client à l'état des gains à verser ; `feed.bet` et `feed.cashout` (R-8).
- Retirer le portefeuille simulé de l'entrée principale du connecteur, quand `tests/` importera la nouvelle entrée.

**Demandes aux autres.**

- **À Awa** — inscrire dans `@shivala/protocol` le champ `payload` et le nom du groupe `engine` (je lis aujourd'hui les constantes de `@shivala/engine` dans mes essais seulement) ; consigner dans `ARCHITECTURE.md` §8.9 le mode de lecture et les seuils (choix 1 et 2) ; relire les choix 3 à 8 ; dire quoi faire d'un arrêt que la base refuse (choix 5) ; règle de `CONVENTIONS.md` §8 pour les essais qui diffusent (un canal par essai, ou un serveur Redis par fichier) ; entrée `CHANGELOG.md` pour la migration `0009`. `OPERATIONAL_ALERTS` n'a toujours pas de code pour un débit refusé `PLAYER_NOT_FOUND` (demande de J2-M3, encore ouverte).
- **À Koffi** — rien à changer. Pour information : le lecteur du moteur compare le nom du flux rendu par Redis à sa constante, donc une connexion à préfixe de clés ne lui fait rien lire, sans erreur ni journal ; et `ENGINE_CONSUMER_GROUP` me serait utile dans le contrat plutôt que dans ton paquet.
- **À Seydou** — `EngineDouble` sait maintenant décider un encaissement, arrêter, invalider et clore une manche, et retenir ses événements pour les livrer dans le désordre ; `real-engine.integration.test.ts` montre comment lancer le vrai moteur à côté du vrai service. Rappel : `tests/` importe encore le portefeuille simulé de l'entrée principale du connecteur.

**Questions pour le décideur produit.** Aucune nouvelle. Q-23 (par quel canal le service client reçoit l'alerte, consulte l'état et inscrit un versement) retient l'exposition de ce qui est fait ici ; R-8 (pseudo masqué) retient `feed.cashout`.

## 2026-11-30 (soir) — Coordinateur : J2-M4 et J2-Y2 intégrées, première manche réelle

- Intégrées sur `j2/integration` : J2-Y2 (Yao, protocole version 6) et J2-M4 (Mariam : encaissements, gains, file des crédits, clôture de manche).
- **Premier essai réel moteur ↔ service de mises réussi** (Redis et PostgreSQL locaux, portefeuille simulé) : manche complète, manche à 1,00x, manches invalidées en `RUNNING` et en `BETTING` ; soldes vérifiés au franc près ; aucun désaccord entre les deux services.
- **Décision du coordinateur, à inscrire par Awa** : une entrée de flux Redis porte un seul champ `payload` (JSON du message), dans les deux sens.
- Vérifié après assemblage : `lint` et `build` réussis ; `npm test` : 2 189 réussis, 47 échecs, tous dans `tests/src/contracts/` (listes figées, réexamen de Seydou en attente) ; `npm run test:integration` : 275 réussis sur 275.
- Reste pour clore J2 : J2-M5 ; réexamen des tests de contrat puis J2-S1 et J2-S2 (Seydou) ; relecture de J2-K2, J2-K3, J2-M3, J2-M4, J2-Y2 et clôture J2-A2 (Awa).

## 2026-11-30 — Seydou — réexamen des contrats (versions 4 à 6), tâches J2-S1 et J2-S2

Branche `j2/seydou-s1`. Je n'ai modifié que `tests/`, `tools/simulation/`, `docs/TEST-REPORT.md`, `package-lock.json` (dépendances de `tests/` et de `tools/simulation/` vers les services) et cette entrée. Aucun code d'un service n'est touché. La session a été coupée une fois ; le travail a été repris et revérifié.

**Fait.**

1. **Contrats réexaminés** (`tests/src/contracts/`) : chaque champ, message, route et clé ajouté par les versions 4, 5 et 6 et par D-063 à D-077 a été examiné pour ce qu'il peut révéler avant d'entrer dans mes listes (`openedAtMs`, `chainIndex`, `currentLimits`, `parameters.*`, `voided.rounds`, `balance.updated`, `previousRoundBets`). L'oracle d'exécution lit maintenant `voided.rounds`, `balance.updated` et `openedAtMs`. Clos par les contrats : EC-38, EC-45, EC-46 (b), EC-47 (a), EC-48, EC-50 (c). Les 47 échecs et les erreurs de type ont disparu sans masquer d'écart.
2. **J2-S1** : neuf fichiers d'essais d'intégration à moi dans `tests/src/integration/`, sur le vrai moteur et le vrai service de mises (lettres a à g de la mission : toutes faites). Résultats, volumes et limites : `TEST-REPORT.md` §9.
3. **J2-S2** : `npm run simulate:engine -w @shivala/simulation`, 2 × 1 000 000 de manches sur la machine réelle du moteur : `TEST-REPORT.md` §10.
4. **`TEST-REPORT.md`** : §1 mis à jour, §9 à §12 nouveaux.

**Avis sur la clôture du jalon 2 : oui, sous réserves** (`TEST-REPORT.md` §12).

**Défauts trouvés** (détail et reproduction : `TEST-REPORT.md` §11).

- **EC-52 (Koffi, J3-K1 ; Awa pour la note de jalon)** — moteur réellement tué en `BETTING` ou `RUNNING`, puis relancé : la manche interrompue n'est jamais invalidée, sa graine jamais révélée, ses mises restent `ACTIVE` et débitées (30 000 F et 25 000 F dans l'essai). SPEC §8 « Pannes » n'est tenu au jalon 2 que pour l'abandon décidé par un moteur vivant.
- **EC-21 (décideur produit, équipe portefeuille)** — toujours ouvert, chiffré : 5 000 F débités pour une mise qui n'existe pas quand le portefeuille applique un débit arrivé après son annulation.
- **EC-50 (a) (Awa, Mariam, équipe portefeuille)** — toujours ouvert, chiffré : refus croisé, 6 000 F restent débités sans annulation.
- **EC-53 (Koffi, Mariam)** — moteur tué en `CRASHED` : manche jamais `SETTLED`.
- **EC-54 (Awa, Mariam, Yao)** — mise refusée `ROUND_NOT_FOUND` dans l'instant qui suit `round.betting`, 12 fois sur 12.
- **EC-55 (Koffi, Mariam, Awa)** — `npm run test:integration` instable : deux essais du paquet moteur agissent sur tout le serveur Redis (`CLIENT KILL`, `MONITOR`) ; essais sensibles au temps chez Mariam.

**Vérifié** (exécuté le 2026-11-30 et le 2026-12-01 depuis la racine de ma copie, après `npm ci` ; PostgreSQL 16.15 et Redis 7.0.15 par `npm run dev:infra:local`, arrêtés ensuite).

- `npm run typecheck`, `npm run lint`, `npm run build` : réussite.
- `npm test` : 94 fichiers, 2 246 réussis, 6 échecs attendus (écarts ouverts), 16 à faire.
- `npm run test:integration` : **29 fichiers, 294 réussis, 6 échecs attendus** (EC-21, EC-50 a, EC-52 × 2, EC-53, EC-54), deux exécutions complètes de suite, environ 190 s chacune. **Pour y arriver, mon banc attend que le serveur Redis soit calme** (aucune connexion en `MONITOR`, aucun moteur du paquet moteur) avant de démarrer, et s'immobilise sur horloge manuelle tant qu'il ne l'est pas : sans cela, `services/engine/src/redis/engine-redis.integration.test.ts` échouait à presque chaque exécution dès que mes fichiers tournaient en même temps (sept exécutions sur huit), et il échouait encore une fois avec `--maxWorkers=2`. C'est un contournement dans mes essais, pas une correction : EC-55 reste ouvert. Sans mes fichiers, la suite des développeurs a échoué sur 1 essai sur 275 deux fois sur deux sur cette machine (2 processeurs), un essai différent à chaque fois.

**Non vérifié.** Rôle `shivala_bets` (absent), préavis au niveau de la base et du service, J2-M5 (non livré), décisions falsifiées dans le flux (EC-30), événement étranger (EC-43), EC-44 aux deux points exacts, file BullMQ, ordre de `playerState`, HTTPS, PostgreSQL 17, Docker, charge, les 10 millions de manches de SPEC §9. Liste complète : `TEST-REPORT.md` §9.3.

**Demandes aux autres.**

- **À Koffi** — J3-K1 : rendre verts tels quels les essais `EC-52 OPEN` et `EC-53 OPEN` de `tests/src/integration/service-crashes.integration.test.ts`. Isoler les essais qui utilisent `MONITOR` et `CLIENT KILL` (EC-55).
- **À Mariam** — J2-M5 : plafond de quatre changements en attente par clé imposé par la base (EC-46 a) ; rôles. J3-M1 : créer le groupe de lecture avant `recover()` ; alerte quand une manche s'ouvre alors qu'une autre n'est pas close (EC-52).
- **À Awa** — note de jalon : dire que J2 ne couvre pas la panne du moteur ; règle pour EC-54 ; règle de `CONVENTIONS.md` §8 pour les essais qui agissent sur tout le serveur Redis ; dire dans `GAME-RULES.md` qu'un encaissement manuel rend un peu moins de 97 % (`TEST-REPORT.md` §10).
- **À Yao** — J3-Y1 : rejouer ou retarder une mise refusée `ROUND_NOT_FOUND` juste après `round.betting` (EC-54).

**Questions pour le décideur produit.** Aucune nouvelle. EC-21 (réponse de l'équipe portefeuille à P-3) et EC-50 (a) (Q-25) sont maintenant chiffrés par un essai : chacun fait perdre sa mise à un joueur sans que le jeu le voie.

## 2026-12-01 — Coordinateur : vérification indépendante du jalon 2 intégrée

- Intégrée sur `j2/integration` : J2-S1 et J2-S2 de Seydou (`docs/TEST-REPORT.md` §9 à §12). Avis du testeur sur la clôture du jalon 2 : **oui, sous réserves**.
- Vérifié après assemblage : `typecheck`, `lint`, `build` réussis ; `npm test` vert (écarts ouverts marqués comme attendus). `npm run test:integration` non relancé par le coordinateur sur cet assemblage (résultat du testeur : 294 réussis, 6 échecs attendus, deux exécutions de suite ; suite instable sur petite machine, EC-55).
- Reste pour clore J2 : J2-M5 (Mariam ; préavis, rôles PostgreSQL, plafond de quatre changements en attente EC-46 a) ; relecture de J2-K2, J2-K3, J2-M3, J2-M4, J2-Y2 et clôture J2-A2 (Awa), dont l'inscription du champ `payload` et la note de jalon qui doit dire qu'une panne réelle du moteur n'est PAS encore remboursée (EC-52, prévu en J3-K1).
- Défauts d'argent ouverts, reproduits par le testeur : EC-52 (moteur tué puis relancé : manche jamais invalidée), EC-21 (débit appliqué après son annulation ; dépend de la réponse de l'équipe portefeuille à P-3), EC-50 a (refus croisé : débit non annulé).

## 2026-12-01 — Mariam — tâche J2-M5 (configuration du jeu, préavis, rôles de base, journal d'audit) ; EC-50 (a), EC-54, EC-55 pour ma part

Branche `j2/mariam-m5`. Modifiés : `db/`, `services/bets/`, `services/wallet-connector/README.md`, `docs/RUNBOOK.md` (créé, ma part seulement), cette entrée. Rien dans `services/engine`, `packages/protocol` ni `tests/`.

**Fait.**

1. **Migration `0010`** (nouvelle ; aucune migration intégrée n'est modifiée). Plafond de **quatre changements en attente par clé liée**, imposé par le déclencheur d'insertion sous le verrou de la clé (contrainte `game_config_pending_changes_cap`, EC-46 a) ; `valid_from` ramené à la milliseconde avant le contrôle du préavis ; **ligne `audit_log` écrite par la base à chaque insertion dans `game_config`** ; table `game_config_notice_verdicts` (un verdict par changement, donné une fois, ajout seul, tracé ; la base refuse d'y inscrire « accepté » un changement qui laisse moins de 24 heures) ; **quatre rôles de groupe** sans connexion ni mot de passe, tous les objets à `shivala_owner`, droits donnés **colonne par colonne**, huit fonctions de déclencheur `SECURITY DEFINER` à `search_path` fixé. Le préavis sur cinq clés était déjà dans `0007`.
2. **Commande de migration** (`db/src/migrator.ts`) : un compte non super-utilisateur membre de `shivala_owner` migre sous ce rôle ; après chaque exécution, `shivala_adopt_schema_objects()` remet au propriétaire tout objet créé et retire les droits de `PUBLIC`.
3. **Configuration du jeu** (`services/bets/src/game-config.ts`, `config-service.ts`) : lecture typée et validée de `game_config` ; verdict du recontrôle rendu une fois et inscrit (préavis de 24 h, validation dans les 5 s d'après `pg_xact_commit_timestamp(xmin)`, plafond de quatre recontrôlé, `maxBet ≤ maxPayoutPerBet` à chaque instant futur) ; publication au moteur **par Redis seulement** (clé `REDIS_KEYS.gameConfig` écrite par comparaison de version, puis `bets.config_published`), à chaque démarrage et à chaque changement ; valeur liée remise au moteur à `effectiveAtMs` + 5 s de l'horloge de la base ; `parameters.announced` après validation de l'insertion ; `drawParameterSchedule` (méthode et route HTTP), validée par son schéma ; refus de démarrer hors développement (clé manquante nommée, super-utilisateur, propriétaire des tables, `track_commit_timestamp` absent).
4. **EC-50 (a).** Une **annulation de sûreté** suit tout débit refusé (D-076 point 3, recommandation de Q-25), réglage `safetyRollbackAfterRefusedDebit`, actif par défaut. Elle est inscrite dans la transaction qui passe la mise à `CANCELLED`, et la base n'accepte une annulation que pour une mise `CANCELLED` ou `REFUNDED` : elle ne peut pas viser le débit d'une mise qui joue (essai : l'insertion est refusée par `wallet_tx_agrees_with_bet`).
5. **EC-54.** Une mise sur une manche encore inconnue applique d'abord les événements du moteur lisibles, puis attend au plus `unknownRoundWaitMs` (400 ms) avant `ROUND_NOT_FOUND` ; rien n'est enregistré ni débité pendant l'attente.
6. **EC-55, ma part.** Les vrais moteurs de mes essais portent leur propre nom de connexion Redis (`bets-it-engine`) : ils ne sont plus coupés par l'essai du paquet moteur et ne font plus attendre le banc du testeur.
7. **Documentation** : `services/bets/README.md`, `db/README.md` (rôles, ce que chacun ne peut pas faire), `docs/RUNBOOK.md` — créé pour ma part : comptes, démarrage, changement d'un réglage avec et sans préavis, gain dont le crédit est refusé, reprise après panne.

**Choix à faire valider par Awa.**

| Choix | Raison |
| --- | --- |
| Verdicts dans une table dédiée (`game_config_notice_verdicts`), pas dans `audit_log` | D-072 laissait le choix. Une clé primaire rend « une fois » vrai entre répliques ; `shivala_config`, qui insère la configuration, ne peut pas y écrire ; chaque verdict est aussi tracé dans `audit_log` |
| `configVersion` = 1 + nombre de lignes qui comptent à l'instant lu | Strictement croissante sans mémoire propre : même version sur toutes les répliques et après redémarrage |
| Changement qui rendrait `maxBet > maxPayoutPerBet` : **écarté par verdict** (`LIMITS_INCOHERENT`), pas refusé à l'insertion | D-077 admettait « refusée à l'insertion ou jamais publiée ». Le calendrier reste ainsi valide à tout instant. Un refus dès l'insertion serait mieux pour la personne qui insère : non fait |
| Droits de `shivala_bets` plus étroits que le tableau de D-075 : `UPDATE` par colonnes ; aucun `UPDATE` sur `engine_events_applied` (ajout seul) ; `UPDATE (updated_at)` sur `engine_event_cursor` pour pouvoir **verrouiller** la ligne (le déclencheur refuse toute écriture directe) ; `INSERT` sur `refused_credit_payouts` (le service a `recordRefusedCreditPayout`) | Essayé : avec ces droits toute la suite du service passe |
| « Développement » = `NODE_ENV` valant `development` ou `test` ; tout le reste, absent compris, est strict | Un environnement de recette est traité comme la production |
| Nouveaux réglages de `BetsSettings` **optionnels** | Le banc du testeur construit un `BetsSettings` complet ; un champ obligatoire aurait cassé la compilation de `tests/`, que je ne modifie pas |

**Vérifié** (exécuté le 2026-12-01 depuis la racine de ma copie, après `npm ci` ; PostgreSQL 16.15 et Redis par `npm run dev:infra:local`, `track_commit_timestamp = on`, arrêtés ensuite).

- `npm run typecheck`, `npm run lint`, `npm run build` : réussite.
- `npm test` : 95 fichiers, 2 279 réussis, 6 échecs attendus, 16 à faire.
- `npm run test:integration` : **trois exécutions complètes**, 32 fichiers, 350 essais. Deux fois : 344 réussis, 4 échecs attendus, **2 « échecs » qui sont deux essais `it.fails` du testeur devenus verts** (liste ci-dessous). Une fois (la première) : les mêmes, plus un essai du testeur en dépassement de délai, `wallet-faults` « EC-21 … lateDebit=REFUSED » (30 s), **non reproduit** dans les deux exécutions suivantes ni dans deux exécutions du fichier seul : échec au hasard sous charge (2 processeurs), du genre décrit par EC-55.
- Suite des développeurs seule (`services db scripts`), trois fois : 25 fichiers, 324 essais ; un échec à la deuxième, dans **mon** nouvel essai EC-54 (la boucle de fond lisait le flux avant la mise), corrigé puis rejoué cinq fois. Les essais « sensibles au temps » signalés par le testeur (`cashout`, `event-order`) n'ont échoué dans aucune de ces six exécutions : **non reproduits, non corrigés**.
- **Sous un vrai compte membre de `shivala_bets`** (créé par l'essai, mot de passe aléatoire) : toute la suite d'intégration de `services/bets` (le banc connecte chaque service ainsi). Refusés **par les droits** (`42501`) : `ALTER TABLE … DISABLE TRIGGER ALL/USER/<nom>` sur six tables, `DROP TRIGGER`, `SET session_replication_role`, `CREATE OR REPLACE` d'une fonction de garde, `SET ROLE shivala_owner`, `DELETE` et `TRUNCATE` sur toutes les tables, `UPDATE` du montant, du joueur, du type ou de la mise d'un mouvement passé, du montant d'une mise, de l'empreinte ou de la configuration d'une manche, toute écriture de `round_exposure`, des historiques, du curseur, de `game_config`, `CREATE TABLE`, `DROP TABLE`. Refusé **par le déclencheur** qu'il ne peut pas désactiver : changer le statut d'un mouvement définitif.
- Sous `shivala_config` : annonce acceptée à 25 h, refusée à 1 h ; verdict, `UPDATE`, `DELETE`, désactivation du déclencheur, lecture de `bets`, `wallet_tx`, `rounds` refusés ; inscription d'un versement acceptée une fois. Sous `shivala_readonly` : lecture de tout, aucune écriture. Sous un compte membre de `shivala_owner` : une migration ultérieure appliquée, table créée appartenant à `shivala_owner`.
- **Préavis, contre la base réelle** : cinquième changement en attente refusé pour chacune des cinq clés, sous concurrence aussi (six annonces simultanées sur une clé à trois changements en attente : une seule passe) ; changement de `maxPayoutPerBet` annoncé → inchangé et « à venir », en vigueur au calendrier à `effectiveAtMs`, remis au moteur 5 s plus tard, jamais deux fois (horloge de la base avancée par lecture : on n'attend pas 24 heures) ; ligne insérée en contournant le déclencheur avec 1 h de préavis → jamais appliquée, alerte, après redémarrage aussi ; **transaction gardée ouverte 6 s avec `SET CONSTRAINTS ALL IMMEDIATE`** → l'écart réel lu par `pg_xact_commit_timestamp` dépasse 6 000 ms, verdict `COMMITTED_TOO_LATE`, jamais appliquée.
- **Avec le vrai moteur**, par Redis seulement : le moteur refuse de démarrer avant la publication ; `minBet` changé pendant la manche 0 → la manche 0 garde 100 (une mise de 150 y est acceptée), la manche 1 porte 200 et la version 18 (la même mise y est refusée `AMOUNT_BELOW_MIN`).
- **Purge des horodatages de validation, reproduite** (ce que D-072 demandait de prouver) : sur une instance jetable, après `VACUUM (FREEZE)` de toutes les bases, `template0` comprise, `pg_xact_commit_timestamp(xmin)` rend `NULL`. Service relancé en mode strict sur ce serveur : le changement **déjà jugé** reste accepté et est publié 25 h plus tard ; le changement **jamais lu** avant la purge est écarté (`COMMIT_INSTANT_UNKNOWN`, alerte). Essai fait à la main, hors de la suite (il gèle tout le serveur) ; dans la suite, le cas est joué par un serveur simulé sans horodatage.
- **EC-50 (a)** : dans mon dossier (`wallet-failures`, essai « EC-50 (a) ») et dans l'essai du testeur : le joueur dont le débit de 6 000 F est appliqué lit le refus de l'autre, sa mise est `CANCELLED`, l'annulation de sûreté est envoyée une fois, mouvements `[débit 6 000, annulation 6 000]`, **solde 100 000** ; l'autre joueur garde 50. Débit refusé ordinaire : une annulation, aucun mouvement, solde inchangé.

**Essais du testeur qui changent d'état** (je n'y ai pas touché) : deux `it.fails` réussissent maintenant et sont donc comptés en échec.

- `tests/src/integration/wallet-faults.integration.test.ts` — « EC-50 (a) OPEN (D-076) — a REFUSAL crossed with an OK… ».
- `tests/src/integration/opening-race.integration.test.ts` — « EC-54 OPEN — a bet placed as soon as `round.betting` is received should never be refused ROUND_NOT_FOUND ».

Inchangés : EC-21 (mode `APPLIED`), EC-52 × 2, EC-53, et l'écart attendu EC-46 (a) des tests de contrat (il attend un curseur ; la réponse retenue est le plafond, désormais imposé par la base).

**Non vérifié.** Docker, PostgreSQL 17, HTTPS. Une attente réelle de 24 heures. Un processus qui appelle `config.start()` (J3-M1). Le service du banc du testeur sous `shivala_bets` (son banc se connecte en super-utilisateur ; `tests/` n'est pas à moi). La charge : l'attente d'EC-54 sous un flot de mises sur des manches inexistantes ; une annulation de sûreté par mise refusée chez le portefeuille réel.

**Limites connues.**

- L'annulation de sûreté rend sa mise au joueur, elle **ne détecte pas** le croisement : le portefeuille répond `OK` à l'annulation d'un débit inconnu comme à celle d'un débit appliqué (D-051). Le rapprochement (J3-M2) reste le seul constat.
- `minBet` n'est pas soumis au préavis : un `minBet` au-dessus du `maxBet` en vigueur n'est pas refusé à l'insertion ; la configuration n'est plus publiée (alerte) tant qu'une ligne ne la rétablit pas.
- Un changement doit être lu par un service en marche avant la purge de son horodatage de validation, sinon il est écarté et doit être réannoncé.
- Les quatre rôles existent une fois par serveur PostgreSQL : deux environnements sur le même serveur les partagent.
- EC-53 (moteur tué en `CRASHED`) et l'alerte « une manche s'ouvre alors qu'une autre n'est pas close » (EC-52) : non traités, ils dépendent de J3-K1 et de J3-M1.

**Demandes aux autres.**

- **À Awa** — (1) inscrire dans le contrat que, depuis J2-M5, une annulation de sûreté suit un débit `REFUSED` : `ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED` dit encore `NEVER`, et le tableau de D-050 aussi ; je n'ai pas touché `packages/protocol`. (2) Code d'alerte `GAME_CONFIG_NOT_PUBLISHED` (configuration incohérente ou ligne inutilisable) : alerte locale au service aujourd'hui, à porter dans `OPERATIONAL_ALERTS`. (3) Valider les six choix du tableau, en particulier les droits de `shivala_bets`. (4) J3-A1 : comptes de connexion, `REVOKE CREATE, TEMPORARY ON DATABASE … FROM PUBLIC` ; `scripts/dev-infra-local.sh` n'a demandé aucun changement (le réglage y est, le compte de développement peut créer les rôles). (5) Règle pour EC-54 : 400 ms d'attente côté mises suffit-il, ou la passerelle doit-elle aussi rejouer ? (6) Règle de `CONVENTIONS.md` §8 pour les essais qui agissent sur tout le serveur — elle vaut aussi pour PostgreSQL : un gel de toutes les bases ou une création de rôle touchent le serveur entier.
- **À Seydou** — retourner les deux `it.fails` ci-dessus. Pour vérifier les rôles par lui-même : `createTestLogin` (`db/src/test-database.ts`) crée un compte membre d'un rôle ; le banc de `services/bets` (`testing/harness.ts`) connecte chaque service ainsi. Aucun des deux n'est exporté par l'entrée d'un paquet : à demander si besoin.
- **À Koffi** — constat, sans demande : un moteur qui refuse de démarrer faute de configuration (`GAME_CONFIG_MISSING`) a déjà pris son époque ; le suivant doit en prendre une nouvelle (`EPOCH_NOT_NEWER` sinon). Rencontré dans mon essai avec le vrai moteur.
- **Au coordinateur** — J3-M1 doit appeler `config.start()` avant de servir, et brancher `config` dans le service.

**Questions pour le décideur produit.** Aucune nouvelle. Q-25 (le portefeuille répète-t-il le `txId` dans ses refus ?) décide si l'annulation de sûreté reste : tant qu'elle reste, chaque mise refusée coûte un appel de plus au portefeuille. Q-23 (par quel canal le service client reçoit l'alerte et qui inscrit le versement) bloque la procédure du §4 de `RUNBOOK.md`.

## 2026-12-01 — Coordinateur : J2-M5 intégrée

- Intégrée sur `j2/integration` : J2-M5 de Mariam (configuration, préavis vérifié à la validation, plafond de quatre changements en attente, rôles PostgreSQL non propriétaires, audit ; corrections EC-46 a, EC-50 a, EC-54).
- **Intervention du coordinateur dans `tests/` (à confirmer par Seydou)** : les deux essais `it.fails` « EC-50 (a) OPEN » (`wallet-faults`) et « EC-54 OPEN » (`opening-race`) réussissaient depuis les corrections de Mariam, donc faisaient échouer la suite. Je les ai passés en `it` et renommés « CLOSED (J2-M5) », sans toucher à leur corps. Seydou doit confirmer la clôture de ces deux écarts dans `docs/TEST-REPORT.md`.
- Vérifié par le coordinateur après assemblage : `typecheck`, `lint`, `build` réussis ; `npm test` : 2 279 réussis, 6 échecs attendus ; `npm run test:integration` : 346 réussis, 4 échecs attendus, 32 fichiers (PostgreSQL 16 et Redis locaux, une exécution).
- Reste pour clore J2 : relecture et clôture J2-A2 (Awa).

## 2026-12-01 — Awa — J2-A2 (relecture de clôture du jalon 2) et NOTE DE JALON 2 au décideur produit

Branche `j2/awa-a2`. Documentation, contrats (`packages/protocol/src/shared/`, `src/internal/`) et configuration racine seulement ; aucun code d'un autre développeur n'est modifié, aucun essai du testeur non plus. Décisions : **D-078 à D-089**. La note au décideur produit est au §8 ; elle se lit seule.

### 1. Ce que j'ai relu, et comment

Lu ligne à ligne : dans le moteur, `round-secret.ts`, `cashout-schedule.ts`, `redis/scripts.ts`, `redis/engine-writer.ts`, la résolution du démarrage (`redis/startup.ts`), et dans `round-machine.ts` et `engine-runtime.ts` l'avancement du temps, les transitions, l'arbitrage et la remise des entrées ; dans le service de mises, `payout.ts`, `wallet-outcomes.ts`, l'application des événements du moteur (`engine-events.ts` : classement, encaissement, arrêt, invalidation, clôture) et, dans `service.ts`, le placement, l'enregistrement, la tentative de débit et sa réponse ; les migrations `0008` et `0009` ; les droits de la migration `0010` ; le schéma de la version 6 (`server-messages.ts`, `common.ts`) ; les essais `EC-52` et `EC-53` du testeur. **Parcouru seulement** (structure, signatures, recherche de motifs) : le reste de `service.ts`, `store.ts`, `config-service.ts`, `game-config.ts`, `credits.ts`, `credit-queue.ts`, `rollbacks.ts`, la migration `0007`, le reste de `0010`, `services/wallet-connector`. **Je n'ai rejoué aucune épreuve par mutation** des développeurs et je n'ai pas relu leurs fichiers d'essai un par un : quand j'écris « prouvé », je dis par qui.

Périmètre des dossiers : contrôlé sur les six fusions (`git diff` de chaque branche) — chacun est resté chez soi. Deux tolérances : `package-lock.json` (lignes de dépendances de Mariam et de Seydou) et `docs/RUNBOOK.md`, créé par Mariam en avance sur le plan (accepté, D-085).

### 2. Verdicts (D-089)

| Livrable | Verdict | Ce que j'ai contrôlé moi-même | Réserves |
| --- | --- | --- | --- |
| **J2-K2** — arbitrage des encaissements (Koffi) | **Accepté avec réserves** | Toute décision sort de l'objet scellé ; un seul endroit écrit une décision ; les seuils automatiques sont décidés avant l'arrêt ; l'heure d'une demande est prise en tête de traitement | Critère de 5 ms non tenu au maximum : redéfini (D-086) ; mémoire bornée des réponses |
| **J2-K3** — adaptateurs Redis, moteur assemblé (Koffi) | **Accepté avec réserves** | Script d'écriture : époque, continuité des numéros, indice de chaîne, puis écritures, dans un seul lot ; entrée non valide acquittée ; démarrage qui refuse les incohérences | **Aucune reprise après une panne réelle : EC-52, EC-53.** Suites à isoler (EC-55). Doublures encore dans l'entrée principale |
| **J2-M3** — placement et annulation (Mariam) | **Accepté avec réserves** | Aucune transaction de mise ne contient d'appel au portefeuille ; tentative de débit comptée sous le verrou partagé de la manche ; refus lus sur le nom de la contrainte ; table de données pour les réponses du portefeuille | W-1 entre répliques tient par une marge de temps ; EC-21 hors de sa main |
| **J2-M4** — encaissements, gains, crédits, clôture (Mariam) | **Accepté avec réserves** | Un seul calcul du gain, en entiers ; recoupement avant tout mouvement ; mise `CASHED` et crédit dans la transaction qui avance le curseur ; application par `resolveEngineEvent` seule ; arrêt refusé par la base traité comme une anomalie | Pas de recoupement au point d'arrêt révélé ; crochets d'essai dans le code de production ; file BullMQ vérifiée par elle seule |
| **J2-M5** — configuration, préavis, rôles (Mariam) | **Accepté avec réserves** | Droits de `shivala_bets` colonne par colonne ; verdict du préavis dans une table en ajout seul ; annulation de sûreté inscrite avec le passage à `CANCELLED` | **Aucune vérification indépendante** (livrée après le testeur) ; limite incohérente écartée et non refusée à l'insertion |
| **J2-Y2** — protocole version 6 (Yao) | **Accepté** | `history.rounds` construit sur le schéma interne, ordre contrôlé ; plafond de `pending` global et par clé ; `splitPlayerStateBets` | — |
| **J2-S1, J2-S2** — vérification (Seydou) | **Accepté** | Lecture du rapport §9 à §12 et des essais EC-52, EC-53 ; EC-52 reproduit dans mes deux exécutions de la suite (30 000 F et 25 000 F restés débités) | Sa réserve 2 (J2-M5 non livrée) est levée pour la livraison, pas pour la vérification |

Aucun livrable n'est renvoyé.

### 3. Réponses aux demandes

| Qui | Demande | Réponse | Où |
| --- | --- | --- | --- |
| Coordinateur | Inscrire le champ `payload` | Fait : `STREAM_PAYLOAD_FIELD`, dans les deux sens | D-078 |
| Koffi, Mariam | Groupes de consommateurs au contrat | `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME`, `STREAM_CONSUMER_GROUPS` ; un groupe se crée depuis la première entrée, par le premier arrivé | D-078 |
| Koffi | Époque « fournie au démarrage » | Lecture confirmée ; diffusion d'un moteur destitué bloquée : gardé | D-078 |
| Koffi | Qui tronque `engine-events` ? | Personne aujourd'hui. Règle fixée ; commandes et procédure avant la mise en ligne (J5) | D-079 |
| Koffi | Alerte sur une entrée non valide écartée ? | Oui : `STREAM_ENTRY_REJECTED` ; la passerelle borne l'attente d'un encaissement sans réponse | D-080 |
| Koffi | Limite de 5 ms, 75 ms mesurés pour 10 000 mises de même cible | Critère redéfini (99e centile ≤ 5 ms ; aucune demande retardée de plus de 50 ms). Étaler les décisions automatiques est permis dans son principe, décidé sur mesure en charge | D-086 |
| Koffi | Pub/Sub commun à toutes les bases logiques | Règle écrite, seconde passe en série livrée | D-088, `CONVENTIONS.md` §8 |
| Mariam (J2-M3) | Seuils `resubmitAfterMs`, `BET_SUBMISSION_UNANSWERED` | Acceptés comme valeurs de départ, consignés | D-082, `ARCHITECTURE.md` §8.9 |
| Mariam (J2-M3) | Code pour un emplacement non offert | `SLOT_TAKEN`, pas de code nouveau | D-084 point 1 |
| Mariam (J2-M3, J2-M4, J2-M5) | Alerte pour un débit refusé `PLAYER_NOT_FOUND` ; `GAME_CONFIG_NOT_PUBLISHED` | Noms confirmés et réservés ; au contrat à l'ouverture du jalon 3 (liste figée du testeur) | D-080 |
| Mariam (J2-M3) | Lecture de `owesBetPlacedEvent` | Confirmée | D-082 |
| Mariam (J2-M3) | Autres choix (rejeu reconstruit, mise `PENDING` annulée, débit `OK` tardif, garde d'admission) | Acceptés | D-082, D-084 |
| Mariam (J2-M4) | Mode de lecture du flux ; seuil de `ENGINE_EVENT_GAP` | Accepté ; 5 000 ms, valeur de départ | D-078, D-082 |
| Mariam (J2-M4) | Que faire d'un arrêt que la base refuse ? | Le jeu s'arrête ; une personne décide ; procédure possible après J3-K1 | D-084 point 9 |
| Mariam (J2-M4) | Choix 3, 4, 6, 7, 8 | Acceptés ; un recoupement de plus demandé ; crochets d'essai à verrouiller | D-080 point 5, D-084 |
| Mariam (J2-M5) | `ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED` | **Reste `NEVER`** ; la sûreté est nommée à part (`SAFETY_ROLLBACK_DEBIT_OUTCOMES`) | D-081 |
| Mariam (J2-M5) | Six choix, droits réels de `shivala_bets` | Acceptés ; le tableau de D-075 est remplacé | D-085 |
| Mariam (J2-M5) | `maxBet > maxPayoutPerBet` écarté par verdict | Accepté ; refus à l'insertion demandé en plus | D-085 point 3 |
| Mariam, Seydou, Yao | EC-54 : 400 ms suffisent-ils ? | Seul mécanisme ; la passerelle ne rejoue pas ; à prouver par WebSocket puis en charge | D-083 |
| Mariam, Seydou | Essais qui agissent sur tout le serveur | Fichiers `*.exclusive.integration.test.ts`, seconde passe en série ; vaut aussi pour PostgreSQL | D-088 |
| Mariam | `docs/RUNBOOK.md` en avance sur le plan | Accepté comme première version | D-085 point 7 |
| Yao | Valider la version 6 ; `splitPlayerStateBets` | Validée ; fonction acceptée ; pas de champ `rounds` | D-087 |
| Yao | README, `CHANGELOG.md`, `ARCHITECTURE.md` §8 | Faits | — |
| Yao | Publier le rang de la manche en cours ? | Non | D-087 point 3 |
| Seydou | Dire que J2 ne couvre pas la panne du moteur | Dit : §8 ci-dessous, `README.md`, `CHANGELOG.md`, `GAME-RULES.md` §6.1, `ARCHITECTURE.md` §5.5 et §9.3 | — |
| Seydou | Encaissement manuel sous 97 % | Écrit dans `GAME-RULES.md` §6.2 ; question Q-26 | — |
| Fiche J2-A2 | Forme du `requestId` (EC-49) ; borne de `growthRatePerMs` | Inchangée, risque accepté ; borne attribuée à J4-I1 | D-087 |

### 4. Contrats modifiés

**Ajouts seulement ; aucune valeur valide ne cesse de l'être, aucun export retiré ni renommé.** `STREAM_PAYLOAD_FIELD`, `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME`, `STREAM_CONSUMER_GROUPS` (`internal/channels.ts`) ; `SAFETY_ROLLBACK_DEBIT_OUTCOMES`, `debitOutcomeIsFollowedByRollback` (`shared/transitions.ts`). Onze tests (`internal/closing-j2.test.ts`, `shared/decisions-j2-closing.test.ts`). Personne n'a rien à reprendre d'urgence : les services portent déjà ces valeurs dans leurs propres constantes.

**Volontairement pas faits à la clôture** (ils auraient fait échouer une liste figée du testeur ou cassé un essai d'un développeur) : les quatre codes d'alerte réservés, le refus d'une manche en double dans `voidedRounds` (EC-47 b). Ils forment la tâche **J3-A0**.

**Un essai du testeur change d'état à cause de cette clôture, et je n'y ai pas touché :** `tests/src/contracts/documents.test.ts` › « EC-41 (6) — CHANGELOG.md and the README of @shivala/protocol should describe the contracts as they are… ». C'est un `it.fails` : il exigeait que les deux documents soient en retard. Ils disent maintenant la version 6, donc il réussit, donc **`npm test` le compte en échec**. Le corriger sans y toucher aurait voulu dire laisser la documentation fausse. À retourner en `it` par Seydou.

### 5. Écarts du testeur

Tableau complet, écart par écart, avec propriétaire et jalon : `PLAN.md` §5, « État des écarts à la clôture ». Aucun écart n'est resté sans destinataire. Trois écarts sont clos par le code mais attendent la confirmation de leur auteur : EC-46 (a), EC-50 (a), EC-54. **L'intervention du coordinateur dans `tests/`** (deux `it.fails` passés en `it`, corps intact) est conforme à ce que ces essais annoncent ; la clôture d'un écart reste à Seydou, en tête de J3-S1 (D-089).

### 6. Vérifié, non vérifié

Exécuté le 2026-12-01 depuis la racine de ma copie, après `npm ci`, sur une machine à 2 processeurs.

- `npm run typecheck` : réussite. `npm run lint` : réussite. `npm run build` : réussite.
- `npm test` : 97 fichiers, **2 290 réussis, 5 échecs attendus, 16 à faire, 1 échec** — celui du §4 (EC-41 (6), écart attendu devenu vrai). À l'arrivée, avant tout changement : 2 279 réussis, 6 échecs attendus. Les onze de plus sont les miens.
- `npm run test:integration`, PostgreSQL 16.15 et Redis 7.0.15 locaux (`npm run dev:infra:local`, arrêtés ensuite), **deux exécutions** :
  - première : 32 fichiers, 345 réussis, 4 échecs attendus, **1 échec** — `services/bets/src/event-order.integration.test.ts`, « the transaction that applies an event is interrupted… » : la manche était déjà `SETTLED` quand l'essai attendait `CRASHED`. C'est l'un des deux fichiers que le testeur a signalés comme sensibles au temps (EC-55) ; sans lien avec mes changements, qui n'ajoutent que des constantes ;
  - seconde : 32 fichiers, **346 réussis, 4 échecs attendus**, puis la seconde passe (« aucun fichier », code 0).
  - Dans les deux, les essais du testeur ont reproduit EC-52 : 30 000 F (moteur tué en `BETTING`) et 25 000 F (en `RUNNING`) restés débités.
- Démon Docker : absent (`docker info` échoue). **Rien n'a tourné sur PostgreSQL 17.**

**Non vérifié par moi.** Les épreuves par mutation et les mesures de performance des développeurs (reprises de leurs entrées) ; les essais de J2-M5 sous le rôle `shivala_bets` (lus dans son entrée, exécutés avec la suite, pas examinés un par un) ; la purge des horodatages de validation (faite à la main par Mariam, hors de la suite) ; tout ce qui demande une passerelle.

### 7. Demandes aux autres, par personne et par jalon

- **Koffi — J3-CK1 (tout de suite) :** sortir les suites qui emploient `MONITOR` et `CLIENT KILL` vers un fichier `*.exclusive.integration.test.ts` ; couper par identifiant. **J3-K1 (ensuite, avant le verrou) :** reprise après panne dans le démarrage du moteur assemblé ; les essais `EC-52 OPEN` et `EC-53 OPEN` du testeur réussissent tels qu'ils sont écrits (fiche, D-086 point 3). **J3-K2 :** entrée `@shivala/engine/testing` ; constantes de flux du contrat ; compteur des entrées écartées ; mesure du retard de la boucle ; mémoire des réponses d'encaissement ; EC-51 ; `VERSION`.
- **Mariam — J3-M1 :** créer le groupe avant `recover()`, `config.start()` avant de servir ; signalement d'un encaissement au-dessus du point d'arrêt révélé ; crochets d'essai refusés hors développement ; refus à l'insertion des limites incohérentes ; alertes `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` ; constantes et codes lus dans le contrat ; les deux essais sensibles au temps. **J3-M2 :** le rapprochement nomme le débit tardif de EC-21 et une annulation de sûreté qui a réellement rendu de l'argent. **J5-M1 :** `RUNBOOK.md` (troncature, arrêt refusé, purge des horodatages, un serveur par environnement).
- **Yao — J3-Y1 :** champ `payload` ; délai de 2 000 ms sur un encaissement sans réponse ; pas de rejeu d'une mise ; `PROTOCOL.md` (`SLOT_TAKEN`, refus non mémorisé) ; EC-36 ; EC-50 (d). **J3-Y2 :** `splitPlayerStateBets` ; EC-27.
- **Seydou — tête de J3-S1 :** confirmer ou contester la clôture de EC-50 (a), EC-54, EC-41 (6), EC-46 (a), EC-49 et retourner les essais ; retirer le contournement du banc après J3-CK1 ; vérifier J2-M5 (rôles, préavis). Puis fiche J3-S1 et J3-S2 (EC-30, EC-43, EC-44, BullMQ).
- **Inès — J4-I1, J4-I2 :** version 6 ; borne de `growthRatePerMs` ; `requestId` par `crypto.randomUUID()`.
- **Coordinateur :** intégrer ; retourner ou faire retourner l'essai EC-41 (6) ; étiquette `v0.2.0` sur `main` après fusion ; trouver une machine avec Docker pour l'exécution sur PostgreSQL 17 ; ouvrir le jalon 3 par J3-A0, J3-CK1 et les confirmations de Seydou.

### 8. NOTE DE JALON 2 — à l'attention d'Oumarou Sabaly, décideur produit

**En une phrase.** Le cœur du jeu existe et tient ses comptes au franc près dans tout ce que nous avons pu lui faire subir, à une exception grave et connue : si le moteur tombe réellement en panne pendant une manche, les joueurs de cette manche ne sont pas encore remboursés. Ce jalon n'est donc pas une version qu'on peut montrer à un joueur, et il n'y a d'ailleurs encore ni écran ni connexion pour le faire.

#### Ce que le jalon a produit

- **Le moteur de manches** : il enchaîne les manches, tire le point d'arrêt, décide chaque encaissement (manuel, automatique, d'office) et garde le point d'arrêt secret jusqu'à la fin.
- **Le service de mises** : il prend une mise seulement après avoir débité le portefeuille, la refuse et rembourse s'il le faut, calcule et verse les gains, rejoue un versement jusqu'à ce qu'il aboutisse, et clôt chaque manche.
- **Un portefeuille simulé**, qui imite celui de Bet360 et sait tomber en panne de toutes les façons que nous avons imaginées.
- **La base de données**, avec des garde-fous que le service lui-même ne peut pas retirer : plafond par manche, préavis de 24 heures sur cinq réglages, lignes d'argent jamais modifiées.
- **La configuration du jeu** et le préavis de 24 heures que vous avez décidé, appliqué par la machine.

Tout cela fonctionne ensemble : une manche complète se joue du début à la fin. Mais elle est **pilotée par des programmes de test**, pas par un joueur. La connexion des joueurs (jalon 3) et l'écran (jalon 4) restent à faire.

#### Ce qui est prouvé, et par qui

**Par le testeur indépendant (Seydou), avec ses propres essais et sa propre comptabilité, sans réutiliser ceux des développeurs :**

- **L'argent.** 3 920 manches, 25 431 mises, environ 204 millions de francs joués, **sans un franc d'écart** — avec des pannes du portefeuille tirées au hasard, des demandes envoyées en double ou douze fois, des événements livrés dans le désordre, trois copies du service en même temps, et le service de mises réellement tué en cours de manche.
- **Le secret.** Sur 185 manches, il a fouillé tout ce qui sort des deux services : jamais le point d'arrêt ni la graine avant la fin d'une manche.
- **L'équité.** Le taux de retour mesuré est bien 97 % pour toute mise à cible automatique, et le moteur décide exactement comme sa simulation indépendante sur 20 millions de mises.
- **Deux moteurs en même temps** : le second empêche le premier d'écrire quoi que ce soit.

**Par moi, à la relecture :** que les règles d'argent sont écrites une seule fois et au bon endroit (un seul calcul du gain ; jamais d'appel au portefeuille au milieu d'une écriture en base ; un gain et son versement enregistrés ensemble) ; les commandes de vérification du dépôt ; et j'ai vu se reproduire, dans mes deux exécutions, le défaut de panne décrit plus bas.

**Par les développeurs seulement — c'est sérieux, mais ce n'est pas une vérification indépendante :**

- la configuration du jeu, le préavis au niveau de la base, les comptes à droits limités (Mariam les a livrés après le passage du testeur) ;
- le refus d'une décision d'encaissement falsifiée ;
- la file qui rejoue les versements quand elle est partagée entre plusieurs copies du service ;
- les mesures de vitesse du moteur.

#### Ce qui n'est PAS prouvé, ou pas fait

1. **Une panne réelle du moteur en cours de manche n'est pas encore remboursée (écart EC-52).** Quand le moteur est tué pendant les mises ou pendant la course puis relancé, il ouvre une nouvelle manche et oublie l'ancienne : elle n'est jamais annulée, et ses mises restent débitées — 30 000 F et 25 000 F dans les essais. La règle de la spécification (« manche invalidée, mises remboursées ») n'est tenue aujourd'hui que lorsque le moteur, encore vivant, abandonne lui-même une manche. C'était prévu au plan pour le jalon 3 (tâche J3-K1, Koffi) ; je l'ai mise en tête de ce jalon, avec l'obligation de faire réussir les essais du testeur sans les modifier.
2. **Le débit tardif dépend de l'équipe du portefeuille Bet360 (écart EC-21, question P-3).** Si le portefeuille ne répond pas à temps, le jeu refuse la mise et annule le débit. Mais si le portefeuille applique quand même ce débit après coup, le joueur perd sa mise (5 000 F dans l'essai) pour une mise qui n'existe pas, et le jeu ne le voit pas. De notre côté tout ce qui peut être fait l'est ; **seule l'équipe du portefeuille peut fermer ce défaut**, en garantissant qu'un débit annulé ne peut plus être appliqué. Nous n'avons reçu aucune réponse.
3. **Rien n'a tourné** sous Docker, sur PostgreSQL 17 (la version prévue pour la production ; tout a tourné sur la 16), en HTTPS, contre le vrai portefeuille, ni en charge. Aucun de nos délais et seuils n'est mesuré dans des conditions réelles.
4. **Notre suite d'essais d'intégration est instable sur une petite machine (EC-55).** Elle échoue de temps en temps sur un essai différent, pour des raisons de minutage et non d'argent : une fois sur mes deux exécutions. Une suite qui échoue au hasard finit par ne plus être lue ; la corriger est la première tâche du jalon 3.
5. **N'importe quel programme qui atteint notre réseau interne peut écrire dans les échanges entre services** : ils ne sont pas encore authentifiés (jalon 3).
6. **Quand des milliers de joueurs visent le même multiplicateur**, le moteur met jusqu'à 75 millièmes de seconde à tous les encaisser ; un joueur qui encaisse à la main à ce moment-là est servi d'autant plus tard. À mesurer avec le vrai nombre de joueurs attendu, que nous n'avons pas.
7. **Je m'étais engagée à ne pas clore ce jalon sans une exécution sur PostgreSQL 17.** Elle n'a pas eu lieu : aucun de nos environnements n'a Docker. Je vous propose de clore quand même, en le sachant ; il faut une personne et une machine pour le faire une fois.

#### À faire vérifier par un humain avant mise en ligne

Liste à jour ; elle remplace celle du 2026-11-30. Aucun de ces points ne peut être clos par un agent. **Les fichiers à lire en premier**, par un développeur expérimenté, avec la raison :

| Priorité | Fichier | Pourquoi le lire |
| --- | --- | --- |
| 1 | `services/bets/src/engine-events.ts` | C'est là qu'une décision du moteur devient de l'argent : recoupement, mise encaissée et versement dans une même écriture, mises perdues ou remboursées. Une erreur ici paie à tort ou ne paie pas |
| 2 | `services/bets/src/service.ts` (placement, tentative de débit, réponse du débit) | Ordre « débit, puis mise » ; aucun débit après la fermeture ; l'annulation qui attend la fin du débit. Entre deux copies du service, cette attente repose sur une **marge de temps**, pas sur une preuve |
| 3 | `services/bets/src/payout.ts` et `wallet-outcomes.ts` | Le seul calcul du gain ; la table qui dit quoi faire de chaque réponse du portefeuille, dont l'annulation de sûreté |
| 4 | `services/bets/src/rollbacks.ts`, `credits.ts`, `credit-queue.ts` | Rejeu des remboursements et des versements : jamais deux fois, jamais abandonné. La file partagée n'a été vérifiée que par son auteure |
| 5 | `db/migrations/0002` à `0010`, en particulier `0007` et `0010` | Les derniers remparts : déclencheurs, contraintes, fonctions exécutées avec les droits du propriétaire, droits colonne par colonne. À faire lire par quelqu'un qui connaît PostgreSQL |
| 6 | `services/engine/src/redis/scripts.ts` | Le script unique par lequel le moteur écrit : c'est lui qui empêche deux moteurs d'écrire et qui garantit qu'un événement et son annonce partent ensemble |
| 7 | `services/engine/src/round-machine.ts` et `round-secret.ts` | L'arbitre du temps : heure d'un encaissement, instant d'arrêt, secret du point d'arrêt. Vérifier qu'aucune décision ne peut dépasser le point d'arrêt |
| 8 | `services/bets/src/config-service.ts` | Le préavis de 24 heures. **Il contient un paramètre d'essai qui avance l'horloge du contrôle** : à verrouiller avant toute mise en ligne (D-084) |
| 9 | `services/wallet-connector/src/client/` | Signature des appels, délais, lecture des réponses : tout ce qui touche le portefeuille réel |

Et, au-delà du code :

1. **Qui détient quoi en production** : le compte d'administration de PostgreSQL et le compte propriétaire des tables peuvent retirer tous les garde-fous ; qui a accès à Redis peut écrire dans les échanges entre services.
2. **Portefeuille réel** : jamais essayé en HTTPS ; réponses non authentifiées ; réponses à P-3 et à Q-25.
3. **Horloges** : l'écart entre l'horloge du moteur et celle de la base doit rester sous 5 secondes, sinon le préavis peut être violé de quelques secondes sans que personne le voie.
4. **Redis** : il porte les décisions d'encaissement entre le moteur et le service de mises. Sa configuration (ne rien effacer, tout conserver sur disque) est à relire par un exploitant.
5. **Infrastructure** : rien n'a tourné sous Docker ni sur PostgreSQL 17.
6. **Secret du point d'arrêt** : test d'intrusion par un tiers, une fois la connexion des joueurs écrite.
7. **Texte des règles montré aux joueurs** (préavis, manches invalidées, taux de retour : voir Q-26), à faire relire par le responsable conformité de Bet360.

#### Questions à trancher, avec ma recommandation

Dans l'ordre où elles pèsent.

1. **P-3 et Q-25 — à porter à l'équipe du portefeuille Bet360, dès maintenant.** P-3 : un débit annulé peut-il encore être appliqué ? Q-25 : un refus répète-t-il l'identifiant du mouvement refusé, et la réponse à une annulation dit-elle si de l'argent a réellement été rendu ? *Recommandation : les relancer cette semaine, en joignant les deux essais chiffrés (5 000 F et 6 000 F). Ce sont les deux seuls défauts d'argent dont la correction ne dépend pas de nous, et leur délai n'est pas entre nos mains. Pour Q-25 nous avons déjà mis en place une parade (une annulation de précaution après chaque mise refusée), qui coûte un appel de plus au portefeuille par refus.*
2. **Q-5 — qui relit le code d'argent, qui fait le test d'intrusion, qui déploie, et sur quelle machine.** *Recommandation : désigner dès maintenant le développeur qui relira, et lui donner la liste ci-dessus ; lui faire lancer une fois nos essais sur une machine équipée de Docker (une demi-journée).*
3. **Pic de joueurs attendu.** *Recommandation : donner un ordre de grandeur, même prudent. Il décide d'un travail sur le moteur (point 6 ci-dessus) et de tout l'essai de charge.*
4. **Q-13 — le jeton de session de Bet360** (format, durée, renouvellement) : il bloque la fin de la connexion des joueurs. *Recommandation : l'obtenir de l'équipe du portefeuille avec P-3.*
5. **R-8 — le pseudo masqué affiché dans le fil public** (format, et d'où vient le pseudo). *Recommandation : trois premières lettres du pseudo Bet360 suivies d'astérisques, si le portefeuille peut le fournir ; sinon un identifiant anonyme par manche.*
6. **Q-23 — gain que le portefeuille refuse de verser :** par quel canal le service client est-il alerté, et qui inscrit le versement ? *Recommandation inchangée : un canal déjà suivi par le service client et une adresse de secours ; inscription par son responsable.*
7. **Q-26 (nouvelle) — que dit-on du taux de retour ?** Un encaissement manuel rend en moyenne un peu moins de 97 % (96,5 % mesuré) ; c'est la conséquence des règles, pas un défaut. *Recommandation : l'écrire tel quel dans les règles, et faire valider la phrase par le responsable conformité.*
8. **Q-19 — limiter la fréquence des changements de marge et de plafonds.** *Recommandation inchangée : un changement par réglage et par sept jours, imposé par la machine.*
9. **Q-22 — le préavis doit-il couvrir aussi la mise minimale et la durée des mises ?** *Recommandation inchangée : oui pour les deux.*
10. **Q-24 et R-10 — une preuve datée, opposable à l'opérateur lui-même**, de l'annonce d'un changement et de la publication de la première empreinte. *Recommandation inchangée : un même horodatage public pour les deux ; à décider avant la mise en ligne, pas avant.*
11. **Les montants** (mise minimale et maximale, gain maximal, plafond par manche, multiplicateur maximal) et **Q-18** (renvois à ajouter à la spécification) : sans urgence pour le jalon 3.

#### Mon avis

**Clore le jalon 2 : oui, avec les réserves écrites ci-dessus, et à une condition de vocabulaire — « clos » veut dire « le socle est là et ses comptes sont justes », pas « prêt ».** Le but du jalon (« une manche complète se déroule entre le moteur, le service de mises, le portefeuille simulé et la base, pilotée par des tests, et aucune demande d'argent rejouée ne produit un second mouvement ») est atteint, et c'est le testeur indépendant qui le dit, pas seulement les développeurs. Le défaut de panne du moteur était prévu pour le jalon 3 ; ce qui a changé, c'est qu'il est maintenant mesuré, et que je refuse qu'il soit traité comme un détail.

**Démarrer le jalon 3 : oui, tout de suite, dans cet ordre.** D'abord trois petites choses qui remettent le chantier au propre (stabiliser les essais, compléter les contrats, faire confirmer par le testeur les corrections déjà faites). Puis, en premier chez Koffi, le remboursement après une panne réelle du moteur. Le reste du jalon (connexion des joueurs, lancement en une commande, rapprochement) peut avancer en parallèle. **Je ne proposerai pas de clore le jalon 3** tant que la panne du moteur n'est pas remboursée et confirmée par le testeur, que la suite d'essais n'est pas stable, et que nos essais n'ont pas tourné une fois sur PostgreSQL 17.

Rien de ce qui précède ne remplace la relecture par un développeur humain avant mise en ligne : elle reste obligatoire.

### Questions pour le décideur produit

Une nouvelle : **Q-26** (ce que le texte des règles dit du taux de retour ; recommandation au §8, point 7). Complétées dans l'index en tête du journal : Q-5, Q-23, Q-25, les paramètres (pic de joueurs), la ligne « Portefeuille » (P-3 chiffré). Aucune décision produit n'a été prise ici.

## 2026-12-01 — Coordinateur : clôture du jalon 2, fusion dans `main`

- Intégrée : la relecture de clôture J2-A2 d'Awa (décisions D-078 à D-089, note de jalon 2). Avis d'Awa et de Seydou : clore, sous réserves.
- Intervention du coordinateur dans `tests/` (à confirmer par Seydou en J3-S1) : l'essai `it.fails` « EC-41 (6) » (`documents.test.ts`) réussissait depuis la mise à jour du changelog et du README ; passé en `it`, corps inchangé.
- Vérifié par le coordinateur sur l'assemblage final : `typecheck`, `lint`, `build` réussis ; `npm test` : 2 291 réussis, 5 échecs attendus ; `npm run test:integration` : 346 réussis, 4 échecs attendus (une exécution, PostgreSQL 16 et Redis locaux).
- `j2/integration` est fusionnée dans `main`. « Clos » ne veut pas dire « prêt » : voir la note de jalon d'Awa et `docs/TEST-REPORT.md` §12 pour ce qui bloque la mise en ligne (EC-52, EC-21, exécution sous Docker / PostgreSQL 17, relecture humaine du code d'argent).

## 2026-12-01 — Koffi — tâches J3-CK1 (essais isolés) et J3-K1 (reprise après panne du moteur, moteur actif et secours)

**Fait.** Tout est dans `services/engine/` (branche `j3/koffi-k1`, trois commits de code, deux de documentation).

*J3-CK1 (D-088, EC-55).* `engine-redis.integration.test.ts` ne garde que la suite `adapters`, qui reste en passe parallèle : chaque moteur d'essai y porte **un nom de connexion propre** et publie sur **un canal de diffusion propre** (`createTestEngineIdentity`, `connectTestEngineRedis` dans `testing/redis-harness.ts` — le seul argument qui nomme le canal est remplacé en route, les scripts restent les vrais). Les suites qui emploient `MONITOR`, `PSUBSCRIBE *`, `CLIENT LIST` / `CLIENT KILL` ou mesurent des durées réelles (`monitor`, `secrecy`, `realtime`) sont dans `engine-redis.exclusive.integration.test.ts`, seconde passe. Une connexion n'est coupée que par son identifiant, trouvée sous le nom de l'essai. Plus aucun essai du moteur ne porte le nom `shivala-engine` : le contournement du banc du testeur (`serverIsBusy`) n'a plus rien à attendre en passe parallèle. `connectEngineRedis` accepte un nom de connexion (option, défaut inchangé). Essais de ce fichier : 31 comptés par vitest avant, 16 (passe parallèle) + 16 (seconde passe) après ; aucun n'est retiré.

*J3-K1, la reprise (D-086 point 3 ; EC-52, EC-53).* Elle est dans le démarrage du moteur assemblé, quelle que soit l'origine de l'époque.
- `redis/recovery.ts` : après la prise de l'époque, lecture de la fin du flux des événements (jusqu'à la dernière ouverture ou au dernier règlement), d'où l'état laissé : aucun, `BETTING`, `RUNNING`, `CRASHED`, « invalidée, pas archivée ». Recoupé avec l'état public et le curseur de chaîne ; s'ils se contredisent, le moteur ne démarre pas (six codes nouveaux, liste dans le README du moteur).
- `round-machine.ts` : `start()` reprend la manche au lieu d'en ouvrir une. `BETTING` ou `RUNNING` → **premier événement = `engine.round_voided`** (`ENGINE_FAILOVER`, `voidedInState` = l'état laissé, graine et point d'arrêt révélés), état public et `round.voided` dans le même lot ; puis `engine.round_settled` à `bets.round_closed` ; puis manche suivante à l'indice de chaîne suivant. `CRASHED` → rien d'écrit au démarrage, `engine.round_settled` à `bets.round_closed` (après ce qui reste de `crashedDurationMs`). Déjà invalidée → `engine.round_settled` (`voided: true`), jamais de seconde invalidation.
- `redis/engine-writer.ts` : une transition (`[curseur de chaîne] événement, état public, [annonce]`) n'est plus jamais coupée entre deux lots (`cutOf`). Sans cela, au-delà de 1 000 opérations en file, un arrêt entre deux lots laissait des événements et un état public qui se contredisent — ou un curseur de chaîne sans ouverture, donc un indice sauté.
- Le moteur ne déplace aucun argent : il écrit les événements, le service de mises les applique.

*J3-K1, actif et secours (D-059).* `redis/active-lock.ts` (verrou `shivala:engine:active-lock`, vie 3 s, renouvelé chaque seconde ; **la prise du verrou incrémente l'époque dans le même script**) et `engine-candidate.ts` (`createEngineCandidate` : secours, puis actif, une seule fois ; rend le verrou à l'arrêt propre ; s'arrête s'il perd le verrou). La configuration est lue avant la tentative ; tout autre refus de démarrer « brûle » une époque, ce qui est écrit dans le code et le README (D-078 point 5).

**La règle de reprise, en trois lignes.**
1. Ce qui fait foi est ce qui a été **écrit** : la dernière transition du flux, lue après la prise de l'époque (plus rien d'une époque inférieure ne peut alors s'écrire).
2. Résultat pas encore écrit (`BETTING`, `RUNNING`) : manche invalidée par le premier événement du nouveau moteur, graine révélée ; résultat écrit (`CRASHED`, ou déjà invalidée) : la manche est seulement menée à `SETTLED`.
3. Un seul lot atomique, sous condition d'époque et de numéro : rejouée, la reprise ne double rien ; faite par un moteur qui n'est plus le plus récent, elle n'écrit rien.

**Secret du point d'arrêt : pourquoi provoquer une panne ne rapporte rien — et ce qui reste.**
- La graine de la manche interrompue sort **dans le lot qui l'invalide**, pas avant (essais : rien dans Redis ni dans les journaux entre la prise de l'époque et ce lot). À cet instant plus rien ne se décide sur cette manche : le moteur refuse toute mise (`BETTING_CLOSED`) et tout encaissement, y compris ceux restés en file pendant la panne ; les encaissements conservés sont ceux **écrits avant l'arrêt**, à des multiplicateurs atteints quand la manche était encore scellée. Le résultat appris ne vaut donc plus rien pour cette manche.
- Il ne dit rien de la suivante : l'empreinte de la manche N+1 **est** la graine de la manche N (déjà le cas à chaque fin de manche) ; remonter à la graine N+1 demande d'inverser SHA-256. La reprise ne tire aucune autre graine avant `start()` (essais : aucune graine d'indice supérieur nulle part, pendant que la manche suivante est ouverte aux mises).
- Pour celui qui provoquerait la panne : une mise active est remboursée **au pair**. « Provoquer une panne au multiplicateur m » rapporte la mise si la manche tenait encore, rien sinon ; « encaisser à m » rapporte m fois la mise dans le même cas. La panne est toujours moins bonne que l'encaissement, et elle ne se choisit pas en connaissant l'arrêt : celui-ci n'est écrit nulle part avant d'être passé. La durée de la bascule ne dépend pas du résultat (vie du verrou constante ; lecture du flux proportionnelle au nombre d'événements, public).
- **Risques qui restent, à dire.** (a) Qui peut arrêter le moteur peut faire rembourser une manche que la maison aurait gagnée, ou priver les autres joueurs d'une manche en cours : c'est de la nuisance, pas un gain pour lui, mais c'est un coût ; (b) **l'opérateur**, qui connaît les graines, peut arrêter le moteur pour invalider une manche coûteuse : la reprise ne l'empêche pas, elle l'inscrit (motif `ENGINE_FAILOVER`, journal public, D-056 — limite déjà écrite par Awa) ; (c) qui peut supprimer la clé du verrou ou écrire l'époque dans Redis destitue le moteur actif : ces deux clés ne doivent être accessibles qu'au compte du moteur (D-060). La mesure « manches invalidées » et son seuil d'alerte (D-056 règle 5) sont la parade à (a) et (b) ; elles ne sont pas de mon ressort.

**Vérifié.** Depuis la racine, PostgreSQL 16.15 et Redis 7.0.15 locaux, machine à 2 processeurs.
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis. `npm test` : 99 fichiers, 2 324 réussis, 5 échecs attendus, 16 à faire (2 291 réussis à la clôture du jalon 2).
- `npm run test:integration` : **dix exécutions de suite** des deux passes sur l'arbre final. Passe parallèle (34 fichiers, 362 essais) : **neuf fois** 358 réussis, 1 échec attendu, et pour seuls échecs les trois `it.fails` du testeur devenus verts (ci-dessous) ; **une fois** (7e exécution) un échec de plus, hors de mon dossier : `services/bets/src/event-order.integration.test.ts`, « the transaction that applies an event is interrupted… » (curseur lu `[1, 5]` au lieu de `[1, 4]`) — l'essai sensible au temps déjà attribué à Mariam par D-088, qui n'emploie pas le moteur réel. Seconde passe (1 fichier, 16 essais) : **dix fois** 16 réussis. Avant J3-CK1, sur la même machine : 3 fichiers et 4 essais en échec dès la première exécution, dont une suite du moteur. La suite n'est donc pas encore « dix fois verte » au sens de la fiche J3-CK1 : il reste cet essai du service de mises, et le retrait du contournement par Seydou.
- **Essais du testeur qui changent d'état** (`tests/src/integration/service-crashes.integration.test.ts`, non modifié) — ces trois `it.fails` **réussissent** désormais, donc comptent en échec (« Expect test to fail ») à chaque exécution :
  1. « EC-52 OPEN — SPEC §8: engine killed in BETTING, then restarted: the interrupted round must be voided, its seed revealed, its active bets refunded, and no round left blocked » — manche invalidée (`ENGINE_FAILOVER`, `BETTING`), 3 mises `REFUNDED`, **30 000 F remboursés** (5 000 + 10 000 + 15 000), soldes 10 000 000 / 10 000 000 / 10 000 000, manche `SETTLED` en base.
  2. « EC-52 OPEN — … engine killed in RUNNING, then restarted: … » — manche invalidée (`ENGINE_FAILOVER`, `RUNNING`), 1 mise `CASHED` (encaissement confirmé avant la panne, payé une fois), 2 `REFUNDED`, **25 000 F remboursés** (10 000 + 15 000), manche `SETTLED`.
  3. « EC-53 OPEN — engine killed in CRASHED (after the crash, before the settlement), then restarted: the round must end SETTLED; today it stays CRASHED for ever in the database and in the events » — pas d'invalidation, 1 `CASHED`, 2 `LOST`, manche `SETTLED`.
  Les trois essais voisins « what holds today » restent verts : numérotation sans trou, époques croissantes, indices de chaîne 0, 1, 2, 3, rien payé deux fois, aucun joueur au-dessus de son dû. **C'est à Seydou de retourner ces trois essais.**
- **Conséquence pour la commande.** `npm run test:integration` enchaîne ses deux passes par `&&` : tant que ces trois essais comptent en échec, la première passe sort en erreur et **la seconde passe n'est pas lancée par la commande**. Je l'ai lancée à part à chaque fois (`vitest run --config vitest.integration.exclusive.config.ts`). Elle reviendra d'elle-même quand Seydou aura retourné les essais.
- **Idempotence**, prouvée par `round-machine.takeover.test.ts` (machine) et `redis/engine-takeover.integration.test.ts` (Redis réel) : moteur tué avant son premier lot → le suivant écrit la même invalidation (même `eventId`, même graine) ; tué juste après l'invalidation → le suivant n'invalide rien et règle ; tué après le règlement → seule la manche qu'il avait ouverte est invalidée. Sur cinq moteurs successifs : une invalidation et un règlement par manche, `seq` sans trou, indices de chaîne 0, 1, 2…, aucun `eventId` en double, événements appliqués une fois chacun par le service de mises d'essai.
- **Jamais la manche d'un moteur en fonction**, même fichier : un moteur lancé sous une époque non supérieure (5, 4, 1 contre 5) est refusé et n'écrit rien — flux, curseurs, état public, diffusion inchangés —, et le moteur en fonction termine sa manche (encaissement, arrêt, règlement) ; deux moteurs qui ont lu la même manche interrompue : celui de l'époque la plus ancienne n'écrit rien (`STALE_EPOCH`), une seule invalidation. Ce que la reprise ne décide pas : **qui** a le droit de prendre l'époque suivante pendant qu'un moteur vit. Avec une époque fournie, c'est celui qui lance le moteur ; avec le verrou, c'est sa durée de vie (un moteur figé plus de 3 s est destitué, et sa manche invalidée : voulu, D-059).
- **Graine vérifiable** : `verifyRound` rend `VERIFIED` sur la graine révélée par l'invalidation, contre l'empreinte publiée à l'ouverture (machine, Redis, secours).
- **Secours, mesuré** (`redis/engine-standby.integration.test.ts`, réglages par défaut) : moteur actif tué en `BETTING`, `RUNNING`, `CRASHED` → manche ouverte par le secours **2,2 à 2,9 s** après (30 mesures sur les dix exécutions : minimum 2 223 ms, maximum 2 938 ms ; critère : moins de 10 s) ; jamais deux manches ouvertes ; indices de chaîne monotones.

**Non vérifié.**
- Le secours sur des **processus réels** (`SIGKILL`, `SIGSTOP`) : mes essais tuent le moteur en coupant sa connexion et laissent le verrou expirer, ou le suppriment (« moteur figé »), dans un même processus. Il faut le point d'entrée du processus (J3-K2), puis le banc du testeur.
- Que l'alerte `ROUND_LEFT_OPEN` ne se lève plus dans ces scénarios (fiche J3-K1, « avec Mariam ») : je ne lis pas les alertes du service de mises.
- Dix exécutions de suite **sans** le contournement du banc du testeur : c'est Seydou qui le retire (J3-S1).
- Le balayage `MONITOR` de 1 000 manches (suite `secrecy`) ne comporte pas de reprise ; le secret de la reprise est contrôlé par une fouille de tout Redis, de la diffusion et des journaux, sans `MONITOR`.
- PostgreSQL 17 / Docker : toujours pas d'environnement.

**En suspens.**
- Le moteur qui reprend ne reconstruit pas le registre des mises de la manche interrompue : une demande d'encaissement relue reçoit `BET_NOT_FOUND` (pas `ROUND_NOT_RUNNING`). Aucun argent n'en dépend.
- `VERSION` du paquet (D-089), entrée `@shivala/engine/testing`, constantes du contrat, processus et mesures : J3-K2, non commencée.
- `RUNBOOK.md` : codes de refus de démarrage nouveaux et procédure de bascule (J5-K1).

**Demandes aux autres.**
- **Seydou.** Retourner les trois `it.fails` ci-dessus après vérification ; retirer le contournement `serverIsBusy` / `waitForQuietServer` et dire si la suite tient ; refaire EC-52 / EC-53 avec deux candidats (`createEngineCandidate`) dans deux processus, moteur actif tué puis figé.
- **Mariam (J3-M1).** Rien à changer pour la reprise : l'application de `engine.round_voided` écrit à l'époque suivante, le remboursement, et la réécriture de `bets.round_closed` jusqu'à `engine.round_settled` suffisent tels quels (c'est cette réécriture qui règle une manche laissée en `CRASHED` dont l'ancien moteur avait déjà lu la clôture). À vérifier de ton côté : `ROUND_LEFT_OPEN` ; et `RUNBOOK.md` §5, ligne « non couvert », une fois la correction confirmée par Seydou. Constaté une fois sur une machine chargée, sans rapport avec le moteur réel : `services/bets/src/event-order.integration.test.ts`, « the transaction that applies an event is interrupted… », manche lue `SETTLED` au lieu de `CRASHED` (essai sensible au temps déjà à ta fiche).
- **Awa.** (1) Contrat : le nom de la clé du verrou (`shivala:engine:active-lock`, aujourd'hui constante du moteur `ENGINE_ACTIVE_LOCK_KEY`) à porter dans `REDIS_KEYS` ; droits Redis : verrou et époque écrits par le seul compte du moteur (D-060, J3-A1). Aucun autre changement de contrat n'a été nécessaire. (2) D-079 : la troncature de `engine-events` ne doit jamais atteindre l'événement d'ouverture de la dernière manche (sinon le moteur refuse de démarrer, `LAST_ROUND_UNREADABLE`). (3) `npm run test:integration` : avec `&&`, un échec de la première passe masque la seconde ; à voir si les deux passes doivent toujours tourner. (4) `ARCHITECTURE.md` §5 (« État réel ») et `PLAN.md` à mettre à jour après confirmation du testeur.
- **Yao (J3-Y1).** Pendant une bascule (2 à 4 s), les demandes d'encaissement restent en file et reçoivent un refus `BET_NOT_FOUND` après l'invalidation ; le délai de 2 000 ms de D-080 (`SERVICE_UNAVAILABLE`) se déclenchera donc avant. Le joueur est remboursé par l'invalidation ; à savoir pour l'affichage.

**Questions pour le décideur produit.** Aucune nouvelle. Rappel, sans numéro nouveau : le seuil d'alerte sur la proportion de manches invalidées (D-056 règle 5) est la seule parade aux risques (a) et (b) ci-dessus.

## 2026-12-01 — Coordination : intégration de J3-CK1 et J3-K1 (Koffi)

- Branche `j3/koffi-k1` fusionnée dans `j3/integration`. Seuls `services/engine/` et le journal sont touchés.
- Vérifié après fusion, sur PostgreSQL 16 et Redis locaux : `typecheck`, `lint`, `build` réussis ; `npm test` 2 324 réussis, 5 échecs attendus ; `npm run test:integration` deux fois de suite, 361 réussis et 1 échec attendu en passe parallèle, 16/16 en seconde passe.
- Les trois essais du testeur « EC-52 OPEN » (`BETTING`, `RUNNING`) et « EC-53 OPEN » de `tests/src/integration/service-crashes.integration.test.ts` réussissent tels qu'écrits. Je les ai passés de `it.fails` à `it`, corps inchangé. **À confirmer par Seydou** (J3-S1), avec EC-50 a, EC-54, EC-41 (6).
- À reprendre : clé `shivala:engine:active-lock` à porter dans `REDIS_KEYS` avec les droits du seul compte moteur (Awa, J3-A0) ; secours à prouver sur des processus réellement tués (J3-K2) ; alerte `ROUND_LEFT_OPEN` non vérifiée ; encaissement relu pendant une reprise qui reçoit `BET_NOT_FOUND` (sans effet sur l'argent, à examiner par Seydou) ; essai sensible au temps de `services/bets/src/event-order.integration.test.ts` (Mariam), tombé une fois sur dix chez Koffi.

## 2026-12-02 — Awa — tâche J3-A0 (contrats d'ouverture du jalon 3) ; relecture de J3-CK1 et J3-K1

**Fait.** Branche `j3/awa-a0`. Cinq changements de contrat, un commit chacun, puis la configuration et les documents. Décisions **D-090 à D-094**.

1. **Quatre codes d'alerte** dans `OPERATIONAL_ALERTS` (D-090) : `STREAM_ENTRY_REJECTED`, `WALLET_DEBIT_ANOMALY`, `GAME_CONFIG_NOT_PUBLISHED`, `ROUND_LEFT_OPEN`. Dix-neuf codes.
2. **Page de `voidedRounds`** (D-090, EC-47 b) : refuse une manche en double, un ordre non décroissant, plus d'entrées que le total. `voidedRoundsTotalsSchema` extrait ; `voidedRoundsResponseSchema.entries` conservé (le protocole client s'en sert).
3. **Verrou du moteur actif** (D-091, demande de Koffi) : `REDIS_KEYS.engineActiveLock` = `shivala:engine:active-lock`. Tableau des droits Redis par compte de service dans D-091 : le verrou et l'époque au seul compte du moteur.
4. **Une session entre plusieurs passerelles** (D-092, EC-36) : `gateway-sessions.ts` — canal `sessions`, compteur `sessionGeneration`, titulaire par joueur, signal `gateway.session_opened`, règle `sessionIsReplacedBy`. **C'est ma proposition** : celle de Yao, prévue par la fiche, n'existait pas.
5. **Authentification des appels internes** (D-093) : secret partagé et HMAC-SHA256, même construction que pour le portefeuille ; `internal-auth.ts` fixe les quatre en-têtes et le texte signé. Choix pris sans Mariam ni Yao, qui n'ont pas commencé ; il se rediscute s'ils y trouvent un obstacle.
6. **`npm run test:integration`** : les deux passes tournent toujours (`scripts/test-integration.sh`, D-094 point 7).
7. `PLAN.md` (état de la vague 0, tableau des écarts, fiches J3-Y1, J3-M1, J3-K2, J3-A1, J3-S1, J3-S2), `ARCHITECTURE.md` (§5.5, §8.1, §8.10 et §8.11 nouveaux, §9.3), `CONVENTIONS.md` §8, `README.md`, `CHANGELOG.md`.

**Ce que Koffi a employé est-il au contrat ?** `ENGINE_FAILOVER` : oui, depuis le jalon 1 (`ROUND_VOID_REASONS`, et la contrainte de la base). `ROUND_LEFT_OPEN` : oui depuis aujourd'hui ; **personne ne la lève encore** — c'est au service de mises (J3-M1), pas au moteur, et Koffi ne l'emploie que dans son texte. Clé du verrou : portée au contrat aujourd'hui. Les six codes nouveaux de refus de démarrage sont des codes du moteur, pas du contrat : leur place est `RUNBOOK.md` (Koffi, J5-K1). **Ce qui manque et que je n'ajoute pas :** une alerte « plus de moteur actif » (constat K-2 ci-dessous) — à proposer par Koffi et Mariam.

**Relecture de J3-CK1 et J3-K1** (lecture de `redis/recovery.ts`, `redis/active-lock.ts`, `redis/startup.ts`, `engine-candidate.ts`, la reprise dans `round-machine.ts`, et de l'application des événements côté mises ; je n'ai rien corrigé). Verdict : **acceptées avec réserves** (D-094).

*Bloquant.* Aucun.

*Les deux questions de la mission.*
- **Une reprise peut-elle révéler une graine alors qu'une mise ou un encaissement de la manche peut encore être accepté ?** Une mise, oui, pendant le court instant où l'invalidation est écrite dans Redis et pas encore appliquée par le service de mises. **Un gain, non.** Le seul qui décide un encaissement est le moteur, et le nouveau refuse tout sur une manche invalidée ; l'ancien ne peut plus rien écrire (verrou et époque changent dans le même geste, et sa diffusion passe par le même script) ; le service de mises applique dans l'ordre et tient pour anomalie, sans paiement, un encaissement sur une manche invalidée (`engine-events.ts`, `#cashoutDecided`) ; la mise acceptée dans l'intervalle est remboursée par l'invalidation ou annulée par le refus du moteur, jamais les deux (table `ENGINE_EVENT_BET_EFFECTS`, `engine.bet_refused` sur `REFUNDED` : sans effet). **Lu, pas exécuté par moi sur ce scénario précis ; non vérifié par le testeur** → J3-S2.
- **`BET_NOT_FOUND` pour un encaissement relu pendant une reprise.** Sans effet sur l'argent, faux pour le joueur. Tranché par D-094 point 3 : refus qui parle de la manche (`ROUND_NOT_RUNNING` ou `CASHOUT_TOO_LATE`). Koffi, J3-K2.

*À corriger — Koffi, J3-K2.*
- **K-1.** Deux chemins mènent au rôle de moteur actif : le candidat (verrou) et l'époque fournie (`takeEpochAndReadPosition`), qui ignore le verrou. Mélangés, ils se destituent l'un l'autre et invalident deux manches. En exploitation : le candidat seul (D-094 point 4).
- **K-2.** Un secours qui prend le verrou puis refuse de démarrer (`STARTUP_REFUSED` : chaîne ou sel qui ne correspondent pas, curseurs incohérents) a déjà pris l'époque. Si le moteur en place n'était que lent, il est destitué et **il ne reste aucun moteur**, une manche ouverte, des mises débitées, et aucune alerte (`ROUND_LEFT_OPEN` ne peut pas se lever : aucune manche ne s'ouvre). Contrôle à blanc avant de demander le verrou ; sortie en erreur du processus ; alerte à proposer avec Mariam (D-094 point 5). **C'est le constat le plus sérieux de cette relecture ; il ne bloque pas la vague 1, il bloque la mise en ligne.**
- **K-3.** Encaissement pendant une reprise : D-094 point 3.
- **K-4.** `active-lock.ts` lit `REDIS_KEYS.engineActiveLock` (D-091) ; avec les constantes de flux déjà à ta fiche (`STREAM_PAYLOAD_FIELD`, `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME` sont encore redéfinies dans `scripts.ts`).
- **K-5.** Secours à prouver sur deux processus réels, l'actif tué puis figé (`SIGSTOP`) et relâché. Avec Seydou.

*Remarques — Koffi.*
- **K-6.** `readStartupPosition` fait sept lectures qui ne sont pas un instantané. C'est sans danger pour ce que le moteur écrit (l'époque est prise, plus personne n'écrit ses clés) ; ce ne l'est que tant que personne d'autre ne peut écrire dans `engine-events` : cela repose sur les droits Redis de D-091, pas encore en place.
- **K-7.** La durée d'une bascule a été mesurée sur de petites manches. La lecture du flux grandit avec le nombre d'événements de la manche (deux par mise au moins) : à mesurer avec des milliers de mises (J5-S3, J5-S4). Le renouvellement du verrou démarre avant cette lecture : bien.
- **K-8.** Vie du verrou de 3 s : un moteur ralenti plus de 3 s est destitué et sa manche invalidée. Valeur de départ acceptée, à régler sur mesure (D-094 point 9).
- **K-9.** Bien vu et bien fait : une transition n'est plus coupée entre deux lots ; la graine de la manche reprise sort dans le lot qui l'invalide et pas avant ; « une époque brûlée » est écrit là où il faut.
- **K-10.** J3-CK1 : le critère « dix exécutions vertes » n'est pas tenu (9 sur 10), et tu l'as écrit. L'échec restant n'est pas chez toi.

*À corriger — Mariam, J3-M1.*
- **M-1.** `ROUND_LEFT_OPEN` : à lever (déjà à ta fiche), et à constater absente dans les scénarios de reprise.
- **M-2.** `findVoidedRounds` lit la page puis les totaux, en deux requêtes : c'est le bon ordre, et le schéma en dépend désormais (D-090). Ne pas l'inverser, ou passer à un seul instantané.
- **M-3.** `event-order.integration.test.ts`, « the transaction that applies an event is interrupted… » : dernier obstacle connu à une suite stable (EC-55).
- **M-4.** Avec Koffi : qui alerte quand il n'y a plus de moteur actif ? Le service de mises voit une manche ouverte sans événement du moteur.
- **M-5.** `RUNBOOK.md` §5, ligne « Moteur tué pendant une manche » : à récrire avec Koffi **après** la confirmation de Seydou. Je n'y ai pas touché.

*Pour Yao, J3-Y1.* Le contrat de session (D-092) et la signature des appels (D-093) t'attendent ; dis au journal ce qui ne convient pas avant de coder. Pendant une bascule, un encaissement reçoit `SERVICE_UNAVAILABLE` (ton délai), puis un refus ; la manche est remboursée.

**Vérifié.** Depuis la racine, machine à 2 processeurs.
- `npm run lint`, `npm run build` : réussis.
- `npm test -w @shivala/protocol` (équivalent : `vitest run packages/protocol`) : 29 fichiers, **1 224 réussis**.
- `npm run test:integration` (PostgreSQL 16 et Redis 7 locaux, une exécution, sur l'arbre qui porte les cinq changements de contrat) : passe parallèle **361 réussis, 1 échec attendu** ; seconde passe **16 sur 16** ; les deux passes lancées par la nouvelle commande, code de sortie 0. Infrastructure arrêtée ensuite.
- `npm run typecheck` : **échoue, en un seul endroit**, `tests/src/contracts/secrecy.test.ts` ligne 1107 (`REVIEWED_KEYS` : il manque `engineActiveLock` et `sessionGeneration`). Les neuf autres espaces de travail et la racine passent.
- `npm test` : **5 échecs, tous dans `tests/src/contracts/`, tous attendus** ; 2 360 réussis, 3 échecs attendus, 16 à faire (2 324 réussis avant J3-A0).

**Pour Seydou — liste exacte, à traiter avant la vague 1.** Je n'ai modifié aucun de ces fichiers.

| Fichier | Essai | Pourquoi il échoue | Ce qu'il faut examiner |
| --- | --- | --- | --- |
| `spec-coverage.test.ts` | « D-055, D-056, D-058 to D-060: the alerts these decisions require all have a stable code » | Liste figée de 15 codes ; il y en a 19 | Les quatre codes de D-080 |
| `spec-coverage.test.ts` | « EC-36 — A-1 across gateway instances… » (`it.fails`) | Réussit : `REDIS_PUBSUB_CHANNELS` a une clé `sessions` | Le contrat `gateway-sessions.ts` ; l'écart reste ouvert jusqu'à l'essai à deux passerelles |
| `closing-decisions.test.ts` | « EC-47 — a page of the log should not be able to list a round twice… » (`it.fails`) | Réussit : le schéma refuse les deux cas | Clôture de EC-47 (b) |
| `closing-decisions.test.ts` | « FACTS — what the schema of the log does not enforce » | Ses trois constats sont devenus faux (doublon, ordre croissant, plus d'entrées que le total : refusés) | À retourner en constats de refus |
| `secrecy.test.ts` | « Redis: five keys, three streams and one broadcast channel… » | Sept clés au lieu de cinq ; deux canaux au lieu d'un. **Même cause que l'erreur de typage** (ligne 1107) | `engineActiveLock` (identifiant opaque d'un processus), `sessionGeneration` (compteur), canal `sessions` ; **et `shivala:session:owner:<joueur>`, clé par joueur absente de `REDIS_KEYS`**, que ta liste ne verra pas d'elle-même |

À confirmer aussi, comme prévu : EC-52 (deux essais), EC-53, EC-50 (a), EC-54, EC-41 (6), passés en `it` par le coordinateur.

**Non vérifié.**
- Rien de D-092 ni de D-093 n'est exécuté contre un service : ce sont des contrats, avec leurs essais de schéma et de règle ; la passerelle n'existe pas.
- Le raisonnement de D-094 point 2 (graine révélée, mise encore acceptée) : lecture du code seulement.
- Le secours sur deux processus réels ; dix exécutions de suite de la suite d'intégration (une seule ici).
- PostgreSQL 17 et Docker : toujours aucun environnement.

**En suspens.** La racine est rouge (`typecheck`, `npm test`) jusqu'au passage de Seydou, pour la seule raison ci-dessus : c'est ce que la fiche prévoyait (« dans la même vague »), et je le redis parce que cela bloque l'intégration. EC-36 reste ouvert (contrat écrit, rien d'essayé ; même jeton qui se reconnecte : Q-13). `RUNBOOK.md` §5 dit encore « non couvert ».

**Demandes aux autres.** Seydou : tableau ci-dessus, puis fiche J3-S1 (« Ajout J3-A0 »). Koffi : K-1 à K-5 (fiche J3-K2). Mariam : M-1 à M-5 (fiche J3-M1), vérification des signatures (D-093). Yao : D-092, D-093 (fiche J3-Y1). Coordinateur : ne pas fusionner cette branche dans `main` avant le passage de Seydou ; l'intégrer dans `j3/integration` avec lui.

**Questions pour le décideur produit.**
- **Q-27 (nouvelle) — quand on arrête volontairement le moteur, que devient la manche en cours ?** Aujourd'hui, elle est annulée et remboursée, et elle s'ajoute au journal public des manches invalidées (c'est la règle 3 de D-056, écrite quand la bascule n'existait pas). Chaque mise à jour du moteur annulerait donc une manche. *Recommandation : un arrêt volontaire attend la fin de la manche, n'en ouvre pas d'autre, puis passe la main ; seule une vraie panne annule une manche. L'arrêt immédiat reste possible en urgence et s'inscrit comme aujourd'hui.*
- Rappel, sans numéro nouveau : **Q-13** (jeton de session) conditionne maintenant deux choses de J3-Y1 — la durée de la session et le cas du joueur évincé qui se reconnecte avec le même jeton.


## 2026-12-02 — Coordination : intégration de J3-A0 (Awa)

- Branche `j3/awa-a0` fusionnée dans `j3/integration`. Vérifié après fusion : `lint` et `build` réussis ; `typecheck` 1 erreur et `npm test` 5 échecs (2 360 réussis), tous dans `tests/src/contracts/`, les listes figées du testeur dépassées par les ajouts de contrat D-090 à D-093 (liste exacte dans l'entrée d'Awa).
- La racine reste rouge jusqu'au passage de Seydou : c'est l'agent suivant. Rien d'autre ne se construit avant.
- Question ouverte pour le propriétaire du produit : Q-27 (arrêt volontaire du moteur en cours de manche).

## 2026-12-02 — Seydou — J3-S0 (tête de J3-S1) : listes figées après J3-A0, confirmations, attaques de la reprise après panne

**Fait.** Branche `j3/seydou-s0`. Je n'ai touché que `tests/`, `docs/TEST-REPORT.md` (§13, nouveau) et cette entrée. Aucun code d'un autre n'est modifié.

1. **Listes figées** (`tests/src/contracts/`) : les cinq essais et l'erreur de typage sont repris après examen de chaque ajout, sans rien affaiblir — sept clés Redis, la famille `shivala:session:owner:*` (que la liste ne voyait pas), deux canaux, dix-neuf codes d'alerte, page de `voidedRounds`. Détail et verdicts : `TEST-REPORT.md` §13.1.
2. **Confirmations** : EC-50 (a), EC-54, EC-41 (6), EC-52 (deux essais), EC-53, EC-47 (b), EC-46 (a) — **fermés, confirmés**, chacun après relecture de l'essai et du correctif, avec les essais qui manquaient. EC-49 : clos par décision (D-087), son `it.fails` devient un constat. **EC-36 : fermé au contrat seulement, ouvert à l'exécution.**
3. **J2-M5 vérifiée pour la base et les rôles** (`config-notice-roles.integration.test.ts`, en SQL, sous des comptes membres de `shivala_config` et de `shivala_bets`) ; le service de mises de mes essais de reprise tourne sous `shivala_bets`.
4. **Reprise après panne, sept essais d'attaque** (`takeover.exclusive.integration.test.ts`), moteurs en processus réels : tué pendant sa propre reprise, deux moteurs à la fois, trois candidats avec le verrou (actif tué puis figé), fenêtre entre la révélation de la graine et son application par le service de mises. **Aucun écart d'argent ni de secret.** Chiffres : `TEST-REPORT.md` §13.3.
5. **Banc** : contournement de EC-55 retiré (plus d'attente d'un serveur « calme ») ; mes deux fichiers à processus réels passent en seconde passe (D-088) ; un défaut de mon banc corrigé (`Tap.refresh` lisait deux fois en parallèle).

**Vérifié.** Depuis la racine, PostgreSQL 16.15 et Redis 7.0.15 locaux (`npm run dev:infra:local`, arrêtés ensuite), machine à 2 processeurs.
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis.
- `npm test` : 103 fichiers, **2 369 réussis, 3 échecs attendus** (EC-43, EC-50 au contrat portefeuille, EC-56), 16 à faire.
- `npm run test:integration`, **cinq exécutions de suite**, toutes de code 0 : passe parallèle 359 réussis et 2 échecs attendus (EC-21, EC-57), seconde passe 31 sur 31. Deux exécutions rouges avant, pendant ma mise au point : tableau au §13.5.

**Non vérifié.** Le contrôle du préavis par le service de configuration (verdict rendu une fois, annonce validée en retard) ; D-093 (aucun appelant, aucun appelé) ; D-092 à l'exécution (aucune passerelle) ; les constats K-1 et K-2 d'Awa (non exercés) ; une reprise sur une manche de milliers de mises ; service de mises et moteur tués ensemble ; PostgreSQL 17 et Docker.

**Écarts nouveaux.**
- **EC-56** (mineur, Awa) : le README de `@shivala/protocol` est en retard sur J3-A0 (« quinze codes », ni `gateway-sessions.ts` ni `internal-auth.ts`).
- **EC-57** (moyen, disponibilité, aucun argent ; Mariam et Yao) : l'attente de 400 ms de D-083 se paie en relectures ; des mises sur des manches inexistantes retardent puis font refuser une mise réelle (136 ms sans afflux, 600 à 850 ms ou refus avec 1 000 ; refus avec 150 quand la machine est chargée).

**Demandes aux autres.**
- **Mariam (J3-M1).** (1) EC-57 : attendre l'événement au lieu de relire la base, borner le nombre d'attentes. (2) Trois essais instables, nommés au §13.5 : `db/src/game-config.integration.test.ts` « leaves the other keys without notice… » — **cause trouvée** : deux insertions dans la même milliseconde depuis que `0010` coupe `valid_from` à la milliseconde ; `cashout.integration.test.ts` « the wallet is down for the whole round… » ; `event-order.integration.test.ts` « the transaction that applies an event is interrupted… » (non reproduit chez moi). (3) Lever `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` : aucun service ne les lève, mon essai `spec-coverage` les nomme et changera d'état le jour où ils le seront (à me signaler). (4) `RUNBOOK.md` §5 peut être récrit : EC-52 et EC-53 sont confirmés.
- **Koffi (J3-K2).** Rien à reprendre dans la reprise. K-2 reste le point à ne pas perdre ; le compteur du moteur pour `STREAM_ENTRY_REJECTED` ; `BET_NOT_FOUND` pendant une reprise, constaté 7 fois sur 7 (D-094 point 3). Mon banc sait lancer un candidat en processus (`startEngineProcess(bench, 'LOCK')`) : l'essai à deux processus demandé « après J3-K2 » existe déjà pour l'actif tué puis figé ; je le rejouerai sur ton point d'entrée.
- **Yao (J3-Y1).** Avant de coder le contrat de session : que fait une passerelle qui relit un titulaire du même joueur de génération **inférieure** qui n'est pas sa connexion (compteur perdu) ? La règle 3 ne le dit pas, et `sessionIsReplacedBy` laisse alors deux sessions sans fin. EC-57 : refuser à la passerelle une mise sur une manche qu'elle n'a pas annoncée.
- **Awa.** EC-56 ; le point ci-dessus sur D-092 ; `engineActiveLock` n'a aucun schéma de valeur — acceptable, mais c'est la seule clé écrite par le détenteur des graines dont le contenu n'est borné par rien au contrat.
- **Coordinateur.** Mes fichiers `service-crashes` et `takeover` s'appellent maintenant `*.exclusive.integration.test.ts` ; la commande ne change pas, sa seconde passe dure environ quatre minutes.

**Questions pour le décideur produit.** Aucune nouvelle. Q-27 (arrêt volontaire du moteur) pèse plus lourd maintenant que la reprise est prouvée : chaque arrêt annule et rembourse bien la manche en cours, perdants compris.


## 2026-12-02 — Coordination : intégration de la passe de Seydou (J3-S0)

- Branche `j3/seydou-s0` fusionnée dans `j3/integration`. Seuls `tests/`, `docs/TEST-REPORT.md` et le journal sont touchés.
- Vérifié après fusion : `typecheck`, `lint`, `build` réussis ; `npm test` 2 369 réussis, 3 échecs attendus (EC-43, EC-50 au contrat portefeuille, EC-56) ; `npm run test:integration` code 0 : 359 réussis et 2 échecs attendus (EC-21, EC-57), seconde passe 31/31.
- La base est verte. Fermetures confirmées par le testeur : EC-41 (6), EC-46 a, EC-47 b, EC-50 a, EC-52, EC-53, EC-54. EC-36 fermé au contrat seulement. EC-55 toujours ouvert.
- À ne pas perdre avant la vague 1 : K-2 (Koffi, J3-K2) ; alertes `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` sans émetteur (Mariam, J3-M1) ; EC-57 (Mariam, Yao) ; amendement de D-092 pour le compteur de générations perdu (Awa, avant J3-Y1) ; EC-56 (Awa) ; deux essais instables de Mariam (`db/src/game-config.integration.test.ts`, `services/bets/src/cashout.integration.test.ts`).
- Q-27 toujours en attente du propriétaire du produit.

## 2026-12-02 — Awa — intégration Bet360 simulée (décision produit du jour) ; amendement de D-092 ; EC-56

**Décision du propriétaire du produit, mot pour mot.** « simuler un contrat d'intégration avec un compte Jon Do qui à 5 000 000 de FCFA dans son compte pour ne pas que cela soit un point bloquant ». Lecture retenue par le coordinateur, que je reprends : Bet360 n'a pas répondu sur l'intégration ; on simule donc **le côté Bet360**, en développement seulement, et on le remplacera le jour de sa réponse sans toucher au reste.

**Fait.** Branche `j3/awa-sim`, quatre commits. Décisions **D-095 à D-098**. Je n'ai touché que les contrats (`packages/protocol/src/shared`, `src/internal`), `packages/protocol/package.json` et son README, `.env.example`, `docs/` et `CHANGELOG.md`.

1. **D-095 — D-092 amendée** (constat de Seydou : compteur de générations perdu → deux sessions sans fin). Un titulaire **relu dans Redis** fait foi quelle que soit sa génération (`judgeHolderReread`) ; le compteur se porte au-dessus du titulaire en place (`nextSessionGeneration`). Deux sessions coexistent 5 s au plus, plus jamais sans fin. `sessionIsReplacedBy` ne change pas.
2. **D-096 — jeton de session simulé ; Q-13 levée par simulation, à confirmer par Bet360.**
3. **D-097 — garde-fous** : la simulation ne tourne ni n'est acceptée hors développement.
4. **D-098 — plateforme simulée (Mariam), compte Jon Do, réponses provisoires à P-1, P-2, P-3.**
5. **Contrat.** De production, exporté par la racine : `internal/session-admission.ts` (session vérifiée, admission, mode d'intégration, reconnaissance de la simulation) et un vingtième code d'alerte, `SIMULATED_TOKEN_PRESENTED`. Simulé, **entrée à part** `@shivala/protocol/simulated` : `internal/simulated/` (jeton, route `POST /sim/session`, `JON_DO_DEMO_ACCOUNT`, clé de développement publiée, réglages, `listSimulationStartRefusals`, jeton de référence).
6. **Documents.** `docs/INTEGRATION-SIMULEE.md` (nouveau : partie A, ce que nous proposons à Bet360 ; partie B, les hypothèses de simulation ; partie C, remplacer la simulation). `WALLET-API.md` : un renvoi seulement — **le contrat transmis à Bet360 n'est pas modifié**, ses quatorze questions non plus. `PLAN.md` : fiche nouvelle **J3-M0** (Mariam), J3-Y1 complétée, J3-A1, J3-S1, J3-S2, état des écarts, décisions attendues. `ARCHITECTURE.md` §8.10. README de `@shivala/protocol` (**EC-56**). `.env.example` : `BET360_INTEGRATION_MODE=simulated` remplace `WALLET_MODE=mock`, qu'aucun code ne lisait.

**Le jeton simulé, en trois lignes.**
- `shsim1.<contenu>.<signature>` : un mot fixe qui le dit simulé ; le contenu en clair (joueur, pseudo, devise XOF, session Bet360, émission, expiration, émetteur, clé) ; un HMAC-SHA256 par une clé de développement publiée. La passerelle le vérifie sans appel réseau.
- Il vit 5 minutes et sert à **ouvrir** une connexion : vérifié une fois ; une connexion ouverte n'est pas coupée quand il expire ; le client en demande un neuf avant chaque connexion (`POST /sim/session`).
- Un jeton émis avant l'ouverture de la session en cours du compte ne la remplace pas : le client évincé qui revient avec son ancien jeton est refusé (seconde moitié de EC-36).

**Ce qui est décidé par le produit, et ce qui ne l'est pas.** Décidé : simuler, et le compte Jon Do à 5 000 000 F CFA. **Tout le reste est un choix technique provisoire de ma part** — forme et durée du jeton, connexion gardée à l'expiration, règle du jeton plus ancien, réponses à P-1, P-2, P-3 : des hypothèses de simulation, écrites comme telles partout, et qu'une réponse de Bet360 peut contredire.

**Choix à relire, avec leurs limites.**
- **Pas un JWT.** Un format à nous, trois parties : rien qu'une bibliothèque interpréterait à notre place. Si Bet360 livre un JWT, seul le module de vérification change.
- **`POST /session/validate` est toujours appelé** (SPEC §6 inchangée) : il dit si le compte est bloqué et donne `limits`. La passerelle compare sa réponse au jeton : EC-50 (d) est fermé **en simulation seulement**.
- **La règle du jeton plus ancien compare deux horloges** (plateforme, passerelle) et ne peut rien contre un client qui redemande un jeton neuf en boucle : cela, seul Bet360 peut l'empêcher. Écrit dans D-096.
- **Un vingtième code d'alerte.** J'aurais pu l'éviter pour ne pas toucher aux listes du testeur ; je l'ai gardé : un jeton de développement présenté à un service réel est un fait d'exploitation, sa place est au contrat.
- **La clé de développement est dans le dépôt, exprès.** Tout le monde peut signer un jeton Jon Do : c'est ce qui rend les verrous de D-097 obligatoires, et non décoratifs.
- **Le pseudo vient du jeton.** Cela donne une source au pseudo de R-8 en simulation ; son format masqué reste à trancher. Je n'ai rien ajouté à l'API des mises.

**Vérifié.** Depuis la racine, sans PostgreSQL ni Redis.
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis. Le paquet construit résout `@shivala/protocol/simulated` sous Node.
- `npm test` : 107 fichiers, **2 457 réussis, 2 échecs, 3 échecs attendus**, 16 à faire (2 369 réussis avant). `@shivala/protocol` seul : 1 314 essais, tous réussis.
- **Les deux échecs, tous deux dans `tests/src/contracts/spec-coverage.test.ts`, que je n'ai pas modifié, et pour une seule cause — le vingtième code d'alerte :**
  1. « D-055, D-056, D-058 to D-060: the alerts these decisions require all have a stable code » — la liste figée compte dix-neuf codes ; `SIMULATED_TOKEN_PRESENTED` n'y est pas.
  2. « J3-S0 — a code in the contract is not an alert: which codes no service raises today (ROUND_LEFT_OPEN, STREAM_ENTRY_REJECTED) » — le nouveau code n'est levé par aucun service (la passerelle n'existe pas) : il s'ajoute aux deux attendus.
- **Un essai qui ne change pas d'état alors que son écart est corrigé :** `tests/src/contracts/documents.test.ts`, l'`it.fails` « EC-56 ». Le README satisfait ses trois contrôles (plus de « quinze codes », `gateway-sessions.ts`, `internal-auth.ts`), mais sa première ligne exige dix-neuf codes d'alerte : il reste donc en « échec attendu », pour cette ligne seule. **À dire clairement à Seydou : EC-56 est corrigé, et son essai ne le montre pas.**
- Aucune liste figée n'est touchée par le contrat simulé lui-même : placé dans une entrée à part, il n'ajoute ni clé Redis, ni canal, ni fonction de clé, ni message.

**Non vérifié.**
- `npm run test:integration` : pas lancé (aucun code de service n'a changé ; pas d'infrastructure démarrée dans cette session).
- **Rien n'est mis en œuvre.** Ni la plateforme simulée, ni la vérification du jeton, ni les verrous : ce sont des contrats et des fonctions pures. Le jeton de référence est recalculé par mon essai avec `node:crypto` ; personne d'autre ne l'a encore produit ni accepté.
- La règle du jeton plus ancien et la réparation du compteur ne sont prouvées que sur les fonctions : le script Redis qui les enchaîne est à écrire (J3-Y1) et à attaquer (J3-S1).
- Le navigateur : le contrat simulé emploie `atob`, `btoa`, `TextEncoder`, `TextDecoder`, présents dans tout navigateur récent ; pas exécuté dans un navigateur.

**Demandes aux autres.**
- **Seydou, avant la vague 1.** (1) Les deux essais de `spec-coverage.test.ts` ci-dessus. (2) L'`it.fails` EC-56 : le retourner, vingt codes. (3) L'essai « EC-36 — FACTS » : ses assertions restent vraies (elles portent sur `sessionIsReplacedBy`, le signal), son commentaire « two sessions, with no end » ne l'est plus — D-095 ; à attaquer : `judgeHolderReread`, `nextSessionGeneration`. (4) À examiner comme tu l'as fait pour les clés Redis : l'entrée `@shivala/protocol/simulated` — rien d'elle ne doit être joignable par la racine (j'ai un essai ; le tien vaut mieux), et aucune de ses valeurs n'est un secret.
- **Mariam — J3-M0, en premier.** Fiche complète dans `PLAN.md`. En bref : la route `POST /sim/session`, le jeton reconnu par `session/validate`, Jon Do créé au démarrage (idempotent) et sa remise à zéro, les réglages P-1 à P-3 lus du contrat, les refus de démarrer — **et le portefeuille simulé lui-même, qui ne refuse aujourd'hui que `NODE_ENV=production`**. Ton premier essai : produire exactement `SIMULATED_SESSION_TOKEN_EXAMPLE`. Ton dernier : Jon Do mise, encaisse, perd, annule, est remboursé, et son solde est juste au franc près, compté de trois façons.
- **Yao — J3-Y1.** Fiche complétée dans `PLAN.md`. En bref : **un seul module** lit un jeton et rend une `VerifiedSession` ; lui seul importe `@shivala/protocol/simulated` ; en mode `real` la passerelle refuse de démarrer tant que Bet360 n'a pas répondu. Le geste atomique d'acceptation gagne deux lectures (`sessionMayReplaceHolder`, `nextSessionGeneration`), la relecture passe par `judgeHolderReread`. La transmission du jeton est à toi (`PROTOCOL.md`) : jamais dans l'URL. Tu n'attends pas Mariam : le jeton de référence suffit pour commencer.
- **Inès — J4.** Le client demandera son jeton à `POST /sim/session` (réponse : `simulatedSessionResponseSchema`) avant **chaque** connexion, et n'a jamais à lire le jeton. Après 4002 : un jeton neuf, puis reconnexion. Après 4001 : rien de lui-même, comme aujourd'hui.
- **Koffi.** Rien.
- **Coordinateur.** `npm test` est rouge à la racine jusqu'au passage de Seydou, pour la raison dite. `packages/protocol/package.json` a une seconde entrée (`./simulated`), sur le modèle de `@shivala/wallet-connector/simulated`.

**Ce qu'il faudra obtenir de Bet360 pour remplacer la simulation** (`INTEGRATION-SIMULEE.md` §C.1). (1) Le jeton : forme, vérification, durée, et six informations — joueur, devise, expiration, émission, session, pseudo. (2) Que faire d'une connexion ouverte à l'expiration ; comment obtenir un jeton neuf après une coupure. (3) Une garantie contre le va-et-vient de deux appareils d'un même compte. (4) Les réponses à P-1, P-2 et surtout **P-3**, et à Q-25. (5) Un environnement de test et un compte d'essai. (6) Le format réel de l'identifiant d'un joueur.

**Questions pour le décideur produit.** Aucune nouvelle. Deux rappels. **La simulation ne lève aucune condition de mise en ligne** : le vrai jeton, P-3 (EC-21) et Q-25 attendent toujours Bet360, et c'est leur délai, pas le nôtre, qui fixera la date. **R-8** (format du pseudo masqué) devient la seule décision produit qui pèse encore sur le jalon 3 ; recommandation inchangée : trois premières lettres du pseudo suivies d'astérisques — « Jon*** ».

## 2026-12-02 — Coordination : intégration du contrat d'intégration simulée (Awa, D-095 à D-098)

- Décision du propriétaire du produit, mot pour mot : « simuler un contrat d'intégration avec un compte Jon Do qui à 5 000 000 de FCFA dans son compte pour ne pas que cela soit un point bloquant ».
- Branche `j3/awa-sim` fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 457 réussis, 3 échecs attendus et **2 échecs connus** dans `tests/src/contracts/spec-coverage.test.ts` (liste figée à dix-neuf codes d'alerte, vingt désormais avec `SIMULATED_TOKEN_PRESENTED`). À mettre à jour par Seydou à son prochain passage, avec l'`it.fails` EC-56.
- Agent suivant : Mariam, fiche J3-M0 (plateforme simulée et compte Jon Do), puis Yao (J3-Y1).

## 2026-12-02 — Coordination : intégration de J3-M0 (Mariam), session interrompue

- La session de Mariam a été coupée par un redémarrage du serveur après deux commits (`62fa876` plateforme simulée, compte Jon Do et verrous de D-097 ; `a877c4c` parcours de Jon Do de bout en bout). Elle n'a écrit ni entrée de journal ni rapport, et n'a pas traité ses deux essais instables. Le coordinateur a vérifié et intégré.
- Après fusion, 32 essais d'intégration du testeur échouaient pour une seule cause : `tests/src/integration/bench.ts` créait le portefeuille simulé avec `env: {}`, que D-097 refuse désormais. Le coordinateur a remplacé cet argument par `{ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' }` (une ligne). **À confirmer par Seydou.**
- Vérifié ensuite : `typecheck`, `lint`, `build` réussis ; `npm test` 2 514 réussis, 3 échecs attendus et les 2 échecs connus de `spec-coverage.test.ts` (vingtième code d'alerte, à Seydou) ; `npm run test:integration` code 0 : 360 réussis et 2 échecs attendus, seconde passe 31/31.
- Décision du propriétaire du produit (2026-12-02) : « Allez finaliser tout. et donner moi la main pour que je puisse tester en tant que Jon Do ». Le coordinateur enchaîne sans pause entre les agents, et lance en parallèle la vague 1 (Koffi J3-K2, Mariam J3-M1, Yao J3-Y1 et J3-Y2) et le socle du client (Inès, J4). Priorité : le chemin le plus court vers une partie jouable par Jon Do ; le durcissement vient après.

## 2026-12-02 — Koffi — tâche J3-K2 (processus du moteur, chaîne de démonstration, contrôle à blanc avant le verrou, mesures)

**Fait.** Tout est dans `services/engine/` (branche `j3/koffi-k2`, cinq commits de code, un de documentation). Priorité donnée au chemin le plus court vers une partie jouable : le processus d'abord, les corrections d'Awa ensuite.

*Le processus du moteur.* `src/process/` : `main.ts` (exécutable), `engine-process.ts`, `config.ts`, `json-logger.ts`, `seed-chain-store.ts`, `seed-chain-cli.ts`.

```bash
# Une fois : la chaîne de démonstration (fichier ignoré par git, mode 0600 ; jamais remplacé)
NODE_ENV=development npm run seed-chain:demo -w @shivala/engine
# Le moteur (sources, sans construction). npm le lance dans services/engine/ : les chemins relatifs partent de là.
NODE_ENV=development REDIS_URL=redis://127.0.0.1:6379 PUBLIC_SALT=dev-public-salt-not-for-production \
  SEED_CHAIN_SOURCE=file SEED_CHAIN_FILE=seed-chain.demo.json npm run start:dev -w @shivala/engine
# Variante sur les fichiers construits : npm run build, puis npm run start -w @shivala/engine
```

- Variables lues, et aucune autre : `NODE_ENV`, `REDIS_URL`, `PUBLIC_SALT`, `SEED_CHAIN_SOURCE` (`file` | `ephemeral` | `vault`, **sans défaut**), `SEED_CHAIN_FILE`, `SEED_CHAIN_LENGTH`, `LOG_LEVEL`, `ENGINE_STOP_MODE`, `ENGINE_STOP_TIMEOUT_MS`, `ENGINE_METRICS_INTERVAL_MS`, `ENGINE_LOCK_LIFE_MS`, `ENGINE_LOCK_RENEW_INTERVAL_MS`, `ENGINE_LOCK_ACQUIRE_INTERVAL_MS`. Les deux commandes de lancement lisent aussi le `.env` de la racine s'il existe (l'environnement l'emporte). Tableau complet et codes de sortie : README du moteur, « Processus du moteur ».
- Le processus est **toujours un candidat sous verrou** (K-1) : secours, contrôle à blanc, verrou et époque, reprise de la manche laissée, manches en continu. Il s'arrête proprement sur `SIGTERM` / `SIGINT`, journalise une ligne JSON par événement, et **se termine avec un code au lieu de boucler** (0 demandé, 64 configuration, 65 démarrage refusé, 69 Redis injoignable, 70 arrêt de lui-même) : le relancer est le rôle de ce qui le supervise.
- `file` et `ephemeral` sont refusés hors développement ; `vault` est la seule source hors développement et **aucun coffre n'est mis en œuvre** (interface `SeedVault`) : le processus refuse alors de démarrer. Le moteur ne peut donc pas être mis en ligne par mégarde avec une chaîne de développement.
- **Pourquoi un fichier plutôt que la chaîne jetable.** Une chaîne `ephemeral` est perdue avec le processus : au redémarrage le moteur ne tient plus la chaîne de la manche laissée et refuse de démarrer, tant que Redis n'est pas vidé. Le fichier de démonstration survit au redémarrage : c'est ce qu'il faut pour jouer.

*Corrections demandées par Awa (D-094).*
- **K-1, un seul chemin.** Le processus ne passe que par `createEngineCandidate`. `createEngineRuntime` (époque fournie) refuse de tourner hors `development` / `test` (`SUPPLIED_EPOCH_FORBIDDEN_OUTSIDE_DEVELOPMENT`), avant de toucher Redis.
- **K-2, jamais de verrou pour rien.** Avant de demander le verrou, le candidat contrôle **en lecture seule** tout ce que le démarrage contrôlera (`probeStartupPosition`, `checkStartup` : configuration, curseurs, manche laissée, chaîne et sel) — dès son lancement, quel que soit le détenteur du verrou, puis à chaque fois qu'il trouve le verrou libre. Refus : il se termine avec le code, **sans verrou ni époque** ; le moteur en place n'est pas destitué ; le processus sort en 65. La lecture n'étant pas un instantané, le curseur des événements est lu avant et après : s'il a bougé, la lecture ne prouve rien et est refaite (au plus quatre fois de suite verrou libre, puis le contrôle fait sous l'époque tranche). Le contrôle est refait après la prise ; s'il échoue alors, le verrou est rendu aussitôt et le journal dit `lockTaken: true`.
- **Ajout, non demandé mais de même nature :** une chaîne qui n'est pas celle en usage est refusée **même sans manche en cours** (`SEED_CHAIN_MISMATCH`) — l'empreinte publiée pour la dernière manche ouverte doit être celle de la chaîne à cet indice. Sans cela, un candidat mal configuré lancé entre deux manches passait le contrôle.
- **K-3.** Tant que la manche vivante est une manche reprise, toute demande d'encaissement reçoit `ROUND_NOT_RUNNING` (laissée en `BETTING`, `RUNNING` ou invalidée) ou `CASHOUT_TOO_LATE` (laissée en `CRASHED`), jamais `BET_NOT_FOUND`.
- **K-4.** `active-lock.ts` lit `REDIS_KEYS.engineActiveLock` ; `STREAM_PAYLOAD_FIELD`, `ENGINE_CONSUMER_GROUP`, `ENGINE_CONSUMER_NAME` viennent du contrat.
- **K-5, pour ma part.** Deux processus de ce point d'entrée, l'actif tué par `SIGKILL` : manche ouverte par le secours en 2,4 à 3,3 s (quatre mesures) (critère : moins de 10 s). `SIGSTOP` puis relâche sur ce point d'entrée : à Seydou.

*Reste de la fiche.* Mesures (ligne `engine_metrics`, cadence constante) : rôle, verrou tenu, époque ; retard de la boucle d'événements ; durée d'un tour de sondage ; délai lecture → décision d'un encaissement ; entrées de flux écartées par flux (D-080) ; écart d'horloge avec **Redis**. `VERSION` = `0.2.0`. Entrée `@shivala/engine/testing`. Borne de la mémoire des réponses d'encaissement écrite au README (200 000 par manche, environ 30 Mo au plafond).

**Q-27 n'est pas tranchée : l'arrêt est un réglage, la règle en vigueur est le défaut.** `ENGINE_STOP_MODE=immediate` (défaut) : comportement d'hier, inchangé — le moteur s'arrête, rend le verrou, la manche en cours est invalidée par le suivant (`ENGINE_FAILOVER`). `ENGINE_STOP_MODE=after-round` : le moteur finit sa manche, n'en ouvre pas d'autre, puis passe la main ; rien n'est invalidé ; passé `ENGINE_STOP_TIMEOUT_MS` (120 s) ou au second signal, l'arrêt redevient immédiat. Les deux sont essayés. **Appliquer la décision du propriétaire du produit, quelle qu'elle soit, c'est changer une valeur par défaut** (`stopMode` dans `src/process/config.ts`, ou la variable dans le déploiement).

**Secret.** Le journal ne reçoit ni graine ni point d'arrêt, à aucun moment (pas même après la fin de la manche) ; l'URL de Redis n'est jamais journalisée ; la commande de chaîne n'affiche que chemin, longueur et engagement public. Le contrôle à blanc d'un secours ne lit que des faits publics ; quand la manche laissée est scellée, sa graine est tirée dans une machine jetée aussitôt, et rien n'en sort. L'essai sur processus réel fouille la sortie du processus (aucune graine de la chaîne, aucun champ de résultat) et tout Redis après l'arrêt (rien de la manche en cours ni des suivantes).

**Défaut trouvé par mes propres essais, corrigé.** Un client Redis dont la première connexion échoue continuait d'essayer et **gardait le processus en vie** : lancé sans Redis, le moteur ne sortait jamais. `connectEngineRedis` ferme désormais le client avant de rendre l'erreur.

**Vérifié.** Depuis la racine, PostgreSQL 16.15 sur 5441 et Redis 7.0.15 sur 6381 (les miens, arrêtés ensuite), machine à 2 processeurs partagée avec trois autres agents (charge 6 à 7).
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis (arbre final).
- `npm test` : 113 fichiers, **2 565 réussis, 3 échecs attendus, 16 à faire, et les 2 échecs connus** de `tests/src/contracts/spec-coverage.test.ts` (vingtième code d'alerte, à Seydou) ; aucun autre. 2 514 réussis avant cette tâche.
- `npm run test:integration` : **deux exécutions entières, aucune de code 0**, chacune pour **un** essai du testeur sensible au temps, pas le même d'une fois à l'autre, sur une machine à la charge de 6 à 14 :
  1. première exécution (avant mes deux derniers correctifs) : passe parallèle 362 réussis, 2 échecs attendus, 2 échecs — `tests/src/integration/secrecy.integration.test.ts`, « 25 rounds in real time… » (écart ouverture → départ de 4 ms pour 2 admis), et **un des miens** (`engine-redis.integration.test.ts`, démarrage : mon essai employait une empreinte fictive, refusée à juste titre par le nouveau contrôle de chaîne ; essai corrigé) ; seconde passe 43 sur 44, **un des miens** (« exits in error when Redis does not answer » : le défaut du client Redis décrit plus haut, corrigé) ;
  2. seconde exécution, arbre final : passe parallèle 35 fichiers, **363 réussis, 2 échecs attendus, 1 échec** — `tests/src/integration/opening-race.integration.test.ts`, « the facts: the refusal moves no money… » (la première mise de la série reçoit `BETTING_CLOSED` au lieu d'être acceptée, et encore au rejeu) ; **seconde passe 4 fichiers, 44 sur 44**.
  Ces deux fichiers du testeur, relancés seuls trois fois de suite sur l'arbre final : 3 fois verts (4 réussis, 1 échec attendu). Je n'ai pas modifié `tests/`. **Je ne peux pas affirmer que mes changements n'y sont pour rien** : je constate qu'ils passent seuls et échouent, pas le même à chaque fois, quand quatre agents chargent la machine.
- Mes fichiers d'intégration seuls, arbre final : passe parallèle 3 fichiers, 48 sur 48 ; seconde passe 2 fichiers, 29 sur 29.
- **Le processus lancé comme le fera l'opérateur** (`process/engine-process.exclusive.integration.test.ts`, 13 essais, lignes de commande lues dans `package.json`) : au moins trois manches jouées, arrêt sur `SIGTERM` en moins de 5 s avec le code 0, verrou rendu, une seule époque ; relance sur le même fichier de chaîne : la manche laissée est invalidée par le premier événement (`ENGINE_FAILOVER`, graine du fichier) ; `after-round` : dernière écriture `engine.round_settled`, le suivant ouvre sans rien invalider ; sept refus de configuration (code 64) ; Redis injoignable (code 69).
- **Secours sur deux processus réels, mesuré** : actif tué par `SIGKILL`, manche ouverte par le secours 2 396, 3 340, 2 466 et 2 531 ms après (quatre exécutions ; critère : moins de 10 s). Processus à une autre chaîne lancé à côté d'un moteur sain : code 65, époque inchangée, le secours sain n'a rien pris.
- `npm run start` (fichiers construits) : lancé à la main, journal JSON, arrêt propre sur `SIGTERM`. `@shivala/engine/testing` se résout sur les fichiers construits.

**Non vérifié.**
- Une partie de bout en bout avec le **vrai** service de mises et le processus du moteur : mes essais jouent le service de mises par une doublure (configuration publiée, manches closes). L'essai Jon Do de Mariam emploie `createEngineRuntime`, pas le processus.
- `npm run start` (fichiers construits) n'est pas dans un essai automatique : lancé à la main, arrêt propre constaté. L'essai automatique lance `start:dev`, ligne de commande lue dans `package.json`.
- `SIGSTOP` sur deux processus de ce point d'entrée ; une reprise avec des milliers de mises (K-7) ; le cas des 10 000 cibles identiques (non remesuré) ; PostgreSQL 17 et Docker.
- L'écart d'horloge avec la **base** (D-071) : le moteur ne lit aucune base ; il mesure l'écart avec Redis.

**En suspens.**
- **EC-51** (`verify-round -h`) : le code est dans `packages/fairness`, hors du dossier autorisé pour cette passe. Non fait.
- Les doublures restent exportées par l'entrée principale (marquées dépréciées) tant que les autres n'ont pas changé leurs imports.
- Alerte « plus de moteur actif » : proposition ci-dessous, rien au contrat. Coffre de secrets réel. `RUNBOOK.md` (codes de refus, codes de sortie) : J5-K1.

**Demandes aux autres.**
- **Awa (J3-A1, `npm run dev`).** (1) Générer la chaîne si le fichier manque (`seed-chain:demo` refuse de remplacer un fichier : l'appel est sans danger), puis lancer `start:dev` avec `SEED_CHAIN_SOURCE=file`. `.env.example` dit encore `SEED_CHAIN_SOURCE=ephemeral` : à remplacer par `file` et `SEED_CHAIN_FILE=seed-chain.demo.json`, sinon chaque redémarrage du moteur demandera de vider Redis. (2) Superviser : relancer sur 69 et 70, **pas** sur 64 ni 65. (3) Lancer le service de mises avant ou avec le moteur : sans configuration publiée le moteur attend (`standby_without_game_config`), sans clôture il ne passe pas à la manche suivante. (4) **Proposition d'alerte, avec Mariam** : `ENGINE_HEARTBEAT_MISSING`, levée par le service de mises ou la passerelle quand `sync.heartbeat` manque plus longtemps que `engineFailoverMaxMs`. C'est le seul signal qui ne dépende pas d'un moteur vivant ; les lignes `engine_process_exiting` (niveau `error`) et `engine_metrics` (`role`, `holdsLock`) en sont deux autres. (5) Redis vidé alors que la base garde des manches : le moteur refuse de démarrer (`CHAIN_CURSOR_MISSING`, repère du service de mises) — `npm run dev:down` doit vider les deux, ou aucun.
- **Seydou.** (1) Un encaissement pendant une reprise reçoit `ROUND_NOT_RUNNING` ou `CASHOUT_TOO_LATE` : si un de tes essais attend `BET_NOT_FOUND`, il change. (2) Un candidat à la mauvaise chaîne ne prend plus ni verrou ni époque (`engineEpoch: null`) : plus d'époque brûlée dans ce cas. (3) Ton essai à deux candidats, à rejouer sur `start:dev` avec `SIGSTOP`. (4) Imports vers `@shivala/engine/testing`. (5) `tests/src/integration/secrecy.integration.test.ts`, « 25 rounds in real time… » : et `opening-race.integration.test.ts`, « the facts… » : chacun est tombé une fois sur deux exécutions entières, machine chargée ; verts trois fois de suite seuls. À regarder de ton côté (détail dans « Vérifié »).
- **Mariam.** Imports vers `@shivala/engine/testing` ; l'alerte ci-dessus ; `clockAheadOfRedisMs` du moteur plus ton écart Redis / base donne l'écart de D-071.
- **Yao.** Pendant une reprise, le refus d'un encaissement est `ROUND_NOT_RUNNING` ou `CASHOUT_TOO_LATE` (après ton délai de 2 000 ms).

**Questions pour le décideur produit.** Aucune nouvelle. **Q-27 reste ouverte** : les deux réponses sont écrites et essayées, la règle actuelle reste appliquée tant qu'elle n'est pas tranchée.
## 2026-12-02 — Yao — J3-Y1, J3-Y2, J3-Y3 : la passerelle, son processus, protocole version 7

**En bref.** La passerelle existe et tourne : `npm run start -w @shivala/gateway`. Un client WebSocket qui présente un jeton de Jon Do délivré par `POST /sim/session` reçoit `state.sync`, voit une manche s'ouvrir, mise, encaisse et reçoit `bet.cashed` — sur le vrai moteur, le vrai service de mises et le Bet360 simulé, dans un même essai. Mesuré sur une exécution : mise de 10 000, encaissée à 1,57x, gain 15 700, solde **5 005 700** au portefeuille, en base et dans les messages reçus (manche arrêtée à 20,77x).

**Protocole version 7 — à valider par Awa.** Un seul message ajouté : `session.open`, client → serveur, **première trame** de toute connexion : `{"type":"session.open","protocolVersion":7,"token":"<jeton>"}`, attendue 5 secondes. Le jeton n'est jamais dans l'URL (une adresse `/ws?…` est refusée, HTTP 400). Réponses : `state.sync` puis `history.rounds` ; 4005 sans message si la version n'est pas 7 ; `error` / `UNAUTHENTICATED` puis 4002 pour tout refus du jeton ; `error` / `SERVICE_UNAVAILABLE` puis 1013 si le portefeuille ou le service de mises ne répond pas. `PROTOCOL.md` §1, §3.6, §6.17. Aucun message serveur → client ne change de forme.

**J3-Y1.** Un seul module lit le jeton (`session-verifier.ts`, seul à importer `@shivala/protocol/simulated` : un essai d'imports le prouve). Contrôles 0 à 5 dans l'ordre du contrat ; contrôle 6 et « un compte, une session » dans un script Redis atomique, comparé aux fonctions du contrat sur 63 cas. Relecture toutes les 5 s par `judgeHolderReread`. Chaque refus de la fiche a son essai (même message au client, raison au journal). Client évincé qui revient avec son jeton : refusé, son remplaçant reste. Compteur perdu : une seule session en moins de 6 s. Jeton cherché dans tout Redis, dans les messages publiés et dans le journal : absent. Mode `real` : la passerelle refuse de démarrer. Appels à l'API des mises signés selon `internal-auth.ts`.

**J3-Y2.** Diffusion à tous, remise au seul joueur concerné, `state.sync` à la connexion (solde lu une fois au portefeuille, D-073) et sur `state.request` (jamais le portefeuille), `history.rounds` gardé le temps d'une manche, client lent coupé (4004) sans retarder les autres. **Le battement est celui du moteur**, transmis tel quel (`PROTOCOL.md` §7.1, D-053) : la passerelle n'en émet pas de son cru. Deux passerelles sur un vrai Redis : un événement publié une fois est reçu une fois par chaque client.

**J3-Y3.** Limite de débit par joueur (10/s, rafale 20, fermeture 4003 après 20 refus de suite), message de 1 Mio refusé sans être analysé (1009), 20 connexions par adresse, ping, mesure des connexions (`GET /healthz`, `measures()`), EC-57 : une mise sur une manche jamais annoncée ne part pas au service de mises, et quatre demandes au plus par joueur y restent ouvertes. **Proposition pour `requestsPerSecondLimit` : 10** (deux emplacements, mise, annulation, encaissement et `state.request` par manche tiennent dans 6) — non mesurée en charge.

**Choix à relire (Awa).**
1. `PLAYER_BLOCKED` à l'ouverture : `error` / `PLAYER_BLOCKED` puis fermeture **4002** (le catalogue des fermetures dit `UNAUTHENTICATED` pour 4002).
2. Portefeuille ou mises injoignable à l'ouverture : fermeture **1013**, code standard, hors du catalogue 4000-4999.
3. La passerelle lit `REDIS_KEYS.roundSnapshot` et rien d'autre de la configuration : sa limite de débit est donc une variable d'environnement, pas la clé `requestsPerSecondLimit` de `game_config` (droits Redis de D-091).
4. Secret des appels internes : le texte de `INTERNAL_AUTH_SECRET` en UTF-8, comme le fait le connecteur pour sa clé.

**Essais du testeur cassés par la version 7** (listes figées, non modifiées) :
- `tests/src/contracts/documents.test.ts` — « the document states the protocol version the code exports… » (`toBe(6)`) ; « EC-41 (6) CLOSED… » (`CHANGELOG.md` et `packages/protocol/README.md` ne disent pas « version 7 »).
- `tests/src/contracts/closing-decisions.test.ts` — « no command voids a round… » (liste des six messages client).
- `tests/src/contracts/idempotency.test.ts` — « my reading of which client messages move money… » (même liste) ; « a client message can never name a player… » (refuse tout champ nommé `token`).

Des deux échecs connus de `spec-coverage.test.ts`, un disparaît (la passerelle lève `SIMULATED_TOKEN_PRESENTED`) ; l'autre reste (vingtième code d'alerte).

**Demandes aux autres.**
- **Coordinateur :** ajouter « protocole version 7 » à `CHANGELOG.md` et « Protocole version 7 » à `packages/protocol/README.md` ; ajouter à `.env.example` `BETS_BASE_URL`, `INTERNAL_AUTH_KEY_ID`, `INTERNAL_AUTH_SECRET`, `GATEWAY_ALLOWED_ORIGINS`. `WALLET_HMAC_KEY=dev-only-not-a-secret` y fait 21 octets : la passerelle le refuse (32 au moins), comme le simulateur ; le laisser non défini en développement.
- **Mariam (J3-M1) :** la passerelle signe avec la clé `gateway-dev` et le secret `dev-only-not-a-secret:shivala-internal-gateway:v1` par défaut en développement ; la cible signée est le chemin tel qu'envoyé. Mon essai du client vérifie la signature avec un vérificateur écrit depuis le contrat ; l'essai commun contre ton vrai serveur reste à faire dès que ta vérification est intégrée. **La plateforme simulée ne répond pas aux requêtes entre origines (CORS)** : une page servie par Vite ne peut pas appeler `POST /sim/session` directement.
- **Inès (J4) :** version 7 ci-dessus ; envoyer `session.open` dans l'événement d'ouverture de la WebSocket. Pour `POST /sim/session`, passer par le serveur de développement de Vite (proxy) tant que le simulateur n'a pas de CORS.
- **Seydou :** les cinq essais ci-dessus ; EC-36 à rejouer sur la vraie passerelle (`session-registry.integration.test.ts` montre les cas).

**Vérifié, non vérifié.** Exécuté : `typecheck`, `lint`, `build` réussis ; `npm test` 2 665 réussis, 7 échecs — les cinq ci-dessus, l'échec connu de `spec-coverage`, et `services/bets/src/payout.test.ts` (essai de propriété, délai de 5 s dépassé sur une machine chargée par quatre sessions ; il passe avec un délai plus long) ; `npm run test:integration` deux fois en entier : mes 11 essais passent à la seconde, chaque fois un ou deux délais dépassés dans des suites que je n'ai pas touchées (`db/src/bets`, `services/bets/src/round-outcome`, puis `services/engine/src/redis/engine-redis`, qui passe seule). À la première, mon essai de bout en bout a échoué : il supposait que `bet.accepted` arrive avant `round.started` ; corrigé. Processus réel lancé, sondé par WebSocket, arrêté par `SIGTERM` (code 0). **Non vérifié :** la passerelle contre les processus réels du moteur et du service de mises (ils n'existent pas encore : montés en bibliothèque dans l'essai) ; contre la vérification de signature de Mariam ; dans un navigateur ; en charge ; la limite par adresse derrière un répartiteur.

**Reste.** `parameters.announced` et `feed.bet` ne sont transmis que si leur émetteur les publie (R-8). La troncature du flux `engine-commands` (D-079) n'est pas à la passerelle. Fichier de droits Redis du compte des passerelles : J3-A1.
## 2026-12-02 — Inès — J4 : client jouable contre le serveur scripté (J4-I1 à J4-I4, J4-I5 en grande partie, gabarit 360 px de J4-I6)

**Fait.** Branche `j4/ines-i1`. Je n'ai touché que `apps/game-client/`, `package-lock.json` et cette entrée. Aucun changement de protocole.

1. **J4-I1 — socle et serveur scripté.** Vite et TypeScript, sans cadre ; rendu en **Canvas 2D**. Premier chargement mesuré : **117 533 octets** (37 922 compressés), limite 1 Mo (`npm run size`). Serveur scripté (`dev-server/`, logique sans entrée/sortie dans `src/scripted/`) : protocole version 6, chaque message validé dans les deux sens par `@shivala/protocol`, manches en boucle sur la chaîne de graines de test de `@shivala/fairness` (elles se vérifient), Jon Do et ses 5 000 000 F fictifs, `POST /sim/session`, idempotence, encaissements manuels, automatiques et d'office, manche invalidée, fermetures 4001 et 4002. Scénarios par variables (`SCRIPTED_FORCED_CRASH_POINTS`, `SCRIPTED_VOID_EVERY`). Démonstration autonome : `npm run demo -w @shivala/game-client`.
2. **J4-I2 — connexion et état local.** Jeton neuf avant chaque connexion, remis en premier message ; reconnexion à délai croissant (0,5 s à 8 s) ; reprise par `state.sync` ; horloge du serveur estimée sur `serverTime` ; multiplicateur calculé avec `multiplierCentsAt` de `@shivala/fairness`, `startedAt` et le `growthRatePerMs` de la manche ; demande sans réponse rejouée au même `requestId` ; nouvel identifiant après `REQUEST_ID_CONFLICT` ; mise « à confirmer » et `state.request` (§5.3) ; contrôles de `history.rounds` (§6.8, règles 3 et 4). **Un seul module** pour le jeton et la connexion : `src/net/session.ts`, réglé par `VITE_…` (tableau dans le README du client).
3. **J4-I3 — scène.** Aventurier adulte et quatre animaux (phacochère, rhinocéros, panthère, tigre), quatre décors aux paliers 2x, 10x, 100x, parallaxe ; tout est dessiné en code, rien n'est repris d'un jeu existant. Pendant la course, l'image ne dépend que du temps écoulé ; la capture ne vient que de `round.crashed`. Mode allégé ; aucun son.
4. **J4-I4 — panneaux.** Deux emplacements, raccourcis, encaissement automatique, Miser / Annuler / Encaisser avec le gain possible (estimation marquée « ≈ »), mise prévue pour la manche suivante, solde des seuls messages du serveur, un libellé français par code d'erreur, bornes de saisie lues dans `publicConfig`.
5. **J4-I5 — historique et équité.** Bandeau des derniers multiplicateurs ; page d'équité qui refait le calcul dans le navigateur, étape par étape, avec la marge et le maximum de la manche, et n'écrit « Manche vérifiée » que sur `VERIFIED` ; valeurs en vigueur (`parameters.schedule`) et journal des manches invalidées (`voided.rounds`, première page).

**Vérifié.**
- Depuis la racine : `npm run typecheck`, `npm run lint`, `npm run build` réussis ; `npm test` : 2 684 réussis, 3 échecs attendus, et les **2 échecs connus** de `tests/src/contracts/spec-coverage.test.ts` (pas les miens). Essais du client : 12 fichiers, 171 essais.
- **Vu à l'écran**, Chromium sans tête (Playwright avec le Chrome de la machine), en 1280 × 800 et en 360 × 740 tactile (`npm run screenshots`) : mise sur les deux emplacements, annulation, encaissement manuel et automatique, perte, manche invalidée et remboursée, page d'équité ; **solde juste au franc à chaque étape** ; rien ne déborde ni ne se chevauche ; aucune erreur dans la console. Captures dans `apps/game-client/docs/` (`bureau-1-mises.jpg` à `bureau-8-…`, `mobile-360-…`, `paliers-1.jpg` à `paliers-4.jpg`). Vérifié aussi par deux scripts de navigateur ponctuels (non conservés) : deux onglets (le premier affiche « session ouverte ailleurs » et ne revient pas seul ; « Reprendre ici » évince le second), coupure du réseau en pleine course (reprise avec la mise et le multiplicateur).
- Le contrôle visuel a trouvé et fait corriger : des heures non entières émises par le serveur scripté, des raccourcis de mise qui débordaient en 360 px, les gains affichés par-dessus le multiplicateur sur téléphone.

**Non vérifié.**
- **Rien contre la vraie passerelle ni la vraie plateforme simulée** : la forme du premier message (version 7) n'est pas écrite. Le message par défaut `{"type":"session.open","token":…,"protocolVersion":6}` est **une hypothèse de ma part**.
- Mode allégé : mesuré seulement dans Chromium sans tête sur cette machine, processeur bridé ×4 par les outils du navigateur — 54 images par seconde, 95 % des images en 33 ms ou moins. **Aucun vrai téléphone.**
- Poids de PixiJS et de Phaser : **non mesurés** (non installés). Le choix de Canvas 2D repose sur le poids obtenu, pas sur une comparaison chiffrée.
- Profil « 3G lente », dix manches sans erreur sur la pile réelle (J4-I6).

**Écarts et limites connus.**
- Le nom affiché « Cavale » est provisoire (Q-7).
- Un message que le client ne sait pas valider l'arrête (« rechargez la page ») : c'est la règle de `PROTOCOL.md` §3, et c'est ce qui se passera si la passerelle parle la version 7 à un client construit sur la version 6.
- Page d'équité : pas de contrôle du préavis manche par manche, journal des manches invalidées limité à la première page ; le client ne recontrôle pas qu'une page de `voided.rounds` ne contient pas la manche en cours (le schéma le fait pour `openRoundId`).
- Le serveur scripté n'est pas la passerelle : ni limite de débit, ni portefeuille, ni perte de messages simulée.

**Demandes aux autres.**
- **Yao (J3-Y1).** La forme exacte du premier message et de sa réponse éventuelle, le chemin WebSocket de la passerelle, et si elle contrôle l'en-tête `Origin` (le client passe par le relais de Vite : origine `http://127.0.0.1:5273`). Borne haute de `growthRatePerMs` (reste de EC-48) : je propose **0,0006 par milliseconde** (dix fois la valeur actuelle : 2x en 1,2 s) ; au-delà le multiplicateur saute de plus de 1 % par image à 60 images par seconde et un encaissement manuel n'a plus de sens.
- **Mariam.** Le port de la plateforme simulée (`VITE_PLATFORM_PROXY_TARGET`) ; le client appelle `POST /sim/session` avec `sessionId` `null`, puis celui reçu, et repart de `null` sur `UNKNOWN_SESSION`.
- **Awa.** Consigner le choix Canvas 2D et Vite (J4-I1) ; trancher Q-7 (nom) ; dire si la mise « prévue pour la manche suivante » (confort du client, annulable, envoyée à l'ouverture des mises) est acceptée.
- **Seydou (J4-S1).** `apps/game-client/scripts/screenshots.ts` peut servir de base aux essais de bout en bout ; `playwright-core` (licence Apache-2.0) est ajouté aux dépendances de développement du client, sans navigateur téléchargé.
## 2026-12-02 — Mariam — tâche J3-M0 (plateforme Bet360 simulée, compte Jon Do), entrée écrite après coup

Entrée écrite au début de la session suivante, à partir du code : la session de J3-M0 a été coupée avant le journal. Commits `62fa876` et `a877c4c`, déjà fusionnés et vérifiés par le coordinateur (entrée précédente).

**Fait** (`services/wallet-connector/src/simulated/`, exporté par `@shivala/wallet-connector/simulated` seulement).
- **Plateforme simulée** (`platform.ts`, `session-token.ts`) : `POST /sim/session`, dans le même processus et sur le même serveur local que le portefeuille simulé (`createSimulatedBet360`). Nouvelle session, jeton neuf d'une session connue, trois refus du contrat. Horloge et identifiant de session injectables ; le jeton de référence du contrat est reproduit à l'identique.
- **`POST /session/validate` reconnaît un jeton simulé** : forme, signature comparée en temps constant, instants, compte de démonstration seulement. `ledger.setSession` reste pour les essais existants.
- **Compte Jon Do** (`sim-jon-do`, 5 000 000 XOF) : créé avec le portefeuille, de façon idempotente ; `resetDemoAccount` (fonction, jamais une route) ramène le solde sans effacer la mémoire des `txId`.
- **Réglages P-1 à P-3** lus et validés par le contrat.
- **Verrous D-097** (`guards.ts`) : le portefeuille **et** la plateforme refusent d'être créés dès que `listSimulationStartRefusals` rend un motif (`NODE_ENV` autre que `development` ou `test`, mode absent ou `real`, clé ou secret qui n'est pas de développement, compte qui n'est pas `sim-…`) ; écoute sur `127.0.0.1` seulement.
- **Lancement** : `npm run simulator -w @shivala/wallet-connector` (`cli.ts`, `startSimulatorFromEnv`). Il n'écrit jamais un jeton.
- **Critère du propriétaire du produit** : `services/bets/src/jon-do.integration.test.ts` — Jon Do, nommé par un jeton délivré par la plateforme et validé par le portefeuille, mise et encaisse à 2,00x, perd, annule, est remboursé sur une manche invalidée, sur le vrai moteur et le vrai service de mises ; solde lu au portefeuille après chaque étape, 5 005 000 à la fin, compté de trois façons égales au franc.

**Conséquence chez un autre.** Le banc du testeur créait le portefeuille simulé avec `env: {}`, que D-097 refuse : corrigé par le coordinateur (une ligne), à confirmer par Seydou. J'aurais dû le signaler avant la fusion.

**Non fait dans cette session-là, repris en J3-M1.** Les deux essais instables de `TEST-REPORT.md` §13 ; le processus du service de mises ; l'essai commun avec la passerelle (J3-Y1).

## 2026-12-02 — Mariam — tâche J3-M1 (processus du service de mises, authentification interne, mesures, fil public, configuration de démonstration)

Branche `j3/mariam-m1`. Dossiers touchés : `services/bets/`, `services/wallet-connector/`, `db/`, et cette entrée. Priorité tenue : le chemin le plus court vers une partie jouable par Jon Do ; le durcissement restant est listé à la fin.

**Fait.**

1. **Le processus du service de mises** — `npm run start -w @shivala/bets` (`src/main.ts`, `process.ts`, `process-config.ts`). Configuré par variables d'environnement seulement (tableau dans le README du service). Ordre du démarrage, chaque étape devant tenir avant la suivante : environnement jugé avant toute connexion → migrations appliquées (développement) ou vérifiées → `config.start()` → groupe de lecture créé **avant** `recover()` (D-078, D-085) → `recover()` → boucles → API interne en dernier. Il lit le flux du moteur, publie `bet.cashed`, `feed.bet`, `feed.cashout`, `balance.updated`. SIGTERM : arrêt propre, code 0. Codes de sortie : 2 pour un refus de démarrer (le message nomme la variable, jamais une valeur).
2. **Le processus du Bet360 simulé** — `npm run simulator -w @shivala/wallet-connector` : `cli.ts` de J3-M0 le faisait déjà ; vérifié par un essai qui lance la commande (écoute sur 127.0.0.1, Jon Do à 5 000 000, refus hors développement et hors mode simulé, aucun jeton écrit), et documenté dans le README du connecteur, où il manquait. Ajout : `npm run balance -w @shivala/wallet-connector` lit le solde de Jon Do au portefeuille simulé.
3. **Configuration de DÉMONSTRATION du jeu** — `npm run seed:demo -w @shivala/db` (`db/seeds/demo-game-config.sql`). **Ce que j'ai choisi, et ce ne sont pas des décisions produit (D-038) :** mise de 100 à 100 000 XOF ; 2 emplacements ; gain maximal par mise 5 000 000 XOF ; multiplicateur maximal 1 000,00x ; exposition maximale d'une manche 50 000 000 XOF ; marge 3 % ; 6 s de mises, 3 s de pause, 2,00x en 11,6 s environ ; 10 requêtes par seconde. Ce sont exprès les valeurs de `TEST_GAME_CONFIG`, avec lesquelles tout a été essayé ; un essai contrôle l'égalité des deux fichiers. La commande refuse, avant toute connexion, hors `NODE_ENV=development|test` **et** `BET360_INTEGRATION_MODE=simulated` ; c'est une insertion ordinaire, déclencheurs actifs, sans contournement de rôle ni de préavis.
4. **Authentification interne (D-093)** — `src/internal-auth.ts`, selon `internal-auth.ts` du contrat, à la lettre : quatre en-têtes, sept lignes, vérification sur les octets reçus **avant** lecture du corps, dans l'ordre du contrat, comparaison en temps constant, fenêtre de 30 s, mémoire de 90 s ; `401 {"error":"UNAUTHENTICATED"}` sans détail, cause au journal. Une clé n'ouvre que ses routes : `BETS_INTERNAL_AUTH_KEYS` (passerelle, les six routes), `BETS_OPS_AUTH_KEYS` (exploitation). Hors développement : refus de démarrer sans secret, avec un secret de développement, ou si un secret est partagé entre deux appelants ou avec le portefeuille. Exemple d'appel signé (shell, `openssl`) dans le README, **exécuté à la main contre le processus : accepté**.
5. **Alertes** — `ROUND_LEFT_OPEN` levée à l'ouverture d'une manche quand une autre n'est ni `SETTLED` ni invalidée ; `STREAM_ENTRY_REJECTED` levée pour une entrée du flux qui n'est pas un message, qui est désormais **acquittée** (elle restait en attente sans fin). `BETS_LOCAL_ALERTS` vidée (D-090).
6. **Mesures** — `GET /ops/v1/measures` : exposition de la manche, RTP glissant, crédits en attente, manches invalidées (nombre, proportion glissante), mises annulées par joueur et par manche, débits à surveiller, gains à verser et en retard, délai des appels au portefeuille, alertes par code. Ratios en points de base entiers.
7. **Accès du service client (D-066)** — `GET /ops/v1/refused-credits`, `POST /ops/v1/refused-credits/payouts` (409 au second envoi).
8. **`feed.bet`** — publié quand la mise devient `ACTIVE`. **R-8 n'est pas tranchée : format et source sont provisoires.** Format : trois premiers caractères du pseudo puis `***` (« Jon\*\*\* »), réglable. Source : une table donnée au processus, qui contient Jon Do en mode simulé.
9. **Les essais instables** (`TEST-REPORT.md` §13), cause corrigée dans chacun :
   - `game-config` « leaves the other keys without notice… » : deux insertions de la même clé « maintenant » tombaient dans la même milliseconde ; la seconde est placée 5 ms après.
   - `cashout` « the wallet is down for the whole round… » : l'essai lisait la base juste après l'état **de la doublure du moteur** ; il attend la manche de la base, puis affirme un état (manche soldée **pendant que** les deux gains sont encore à verser).
   - `event-order` « the transaction that applies an event is interrupted… » : la doublure soldait la manche derrière l'assertion ; elle ne solde plus dans cet essai, qui affirme `CRASHED` puis `SETTLED` dans l'ordre.
   - **Un quatrième, trouvé aujourd'hui** : `payout.test.ts`, la propriété sur 200 000 cas faisait un million d'appels à `expect` et dépassait 5 s sur la machine chargée (échec sur la durée, pas sur un gain). Comparaisons simples, une assertion à la fin : 0,5 s.

**Un changement de schéma, à relire.** Migration `0011` : `GRANT SELECT ON migrations TO shivala_bets`. Sans elle, le service connecté sous son rôle (D-075) ne pouvait pas vérifier que le schéma est celui de son code : il échouait sur un droit. Lecture seule ; un essai prouve qu'il ne peut ni écrire le registre ni le vider.

**Vérifié.** Infrastructure à moi (PostgreSQL 5442, Redis 6382), machine partagée et chargée (charge moyenne de 6 à 10).
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis.
- `npm test` : 112 fichiers, **2 565 réussis, 2 échecs, 3 échecs attendus**, 16 à faire. Les 2 échecs sont les **échecs connus** de `tests/src/contracts/spec-coverage.test.ts` (liste figée du testeur), et rien d'autre.
- **L'essai demandé** — `services/bets/src/process.exclusive.integration.test.ts`, seconde passe : les trois commandes npm sont lancées telles quelles, chacune dans son processus ; le service de mises se connecte sous un compte membre de `shivala_bets` seulement, migrations vérifiées ; le **vrai moteur** (`createEngineRuntime`, horloge manuelle) trouve dans Redis la configuration publiée par le processus ; Jon Do, muni d'un jeton de la plateforme validé par le portefeuille, mise 10 000 (demande envoyée deux fois : un seul débit, 4 990 000), encaisse à 2,00x (5 010 000) ; solde du portefeuille égal au compte fait depuis `wallet_tx` ; `feed.bet` et `feed.cashout` portent « Jon\*\*\* » ; les mesures bougent pendant la manche ; appels non signés, mal signés, signés par un autre, rejoués : 401 ; SIGTERM : arrêt propre.
- `npm run test:integration` en entier, **deux fois : code 1 les deux fois**, chaque fois pour **un seul** essai de la passe parallèle, différent, qui n'est pas à moi et qui réussit seul : `tests/…/opening-race` (voir plus bas), puis `services/engine/src/redis/engine-redis.integration.test.ts` « a series of rounds… » (délai de 30 s dépassé ; seul : 16 réussis en 3,5 s). Passe parallèle : 366 réussis, 1 échec, 2 échecs attendus. Seconde passe : **36 réussis sur 36** les deux fois. Charge moyenne de la machine pendant ces exécutions : 7 à 10 (quatre agents). **Troisième exécution de la passe parallèle, charge retombée à 3 : code 0, 35 fichiers, 367 réussis, 2 échecs attendus.** Je n'ai donc pas obtenu la commande entière verte en une fois ; mes fichiers sont verts dans les trois exécutions.

**Non vérifié.**
- **Le moteur comme processus** : il n'existe pas dans cette branche (J3-K2). Le moteur de l'essai est le vrai, lancé par l'essai sur une horloge manuelle, pas par une commande.
- **La passerelle** : l'essai joue son rôle. L'essai commun avec Yao (un jeton de la plateforme accepté par la vraie passerelle, un appel signé par elle accepté par ce service) reste à faire.
- Deux processus du service de mises lancés par la commande en même temps : essayé sur deux instances dans un même processus d'essai (une seule mise pour une demande rejouée), pas sur deux commandes.
- La file BullMQ sous un arrêt brutal du processus : essayée en J2 dans le banc, pas par la commande.

**Deux essais qui ne sont pas à moi, tombés une fois chacun sous charge, non reproduits.** `services/engine/src/redis/engine-redis.integration.test.ts` « a series of rounds: seq 1, 2, 3… » (délai dépassé ; à Koffi). Et `tests/src/integration/opening-race.integration.test.ts` « the facts: the refusal moves no money… » : la première mise a reçu `BETTING_CLOSED` (horloge réelle, première manche) dans l'exécution complète, sous charge ; trois exécutions seules ensuite : vertes. Sensible au temps ; à Seydou.

**Demandes aux autres.**
- **Seydou.** (1) `spec-coverage.test.ts`, « which codes no service raises today » : `ROUND_LEFT_OPEN` et `STREAM_ENTRY_REJECTED` sont levées ; la liste attendue se réduit à `SIMULATED_TOKEN_PRESENTED`, puis à rien quand la passerelle la lèvera. (2) L'essai ci-dessus. (3) À attaquer : `InternalCallVerifier` (J3-S2), et le fait qu'une entrée illisible du flux est maintenant acquittée.
- **Yao.** Le contrat que j'applique est celui du fichier, rien de plus. Deux points qui se voient à l'usage : signer **les octets envoyés**, et une valeur à usage unique neuve à **chaque** envoi, rejeu d'un même `requestId` compris (les mêmes en-têtes rejoués reçoivent 401). Cible signée : le chemin tel qu'envoyé (`/internal/v1/…`). Clé : `BETS_INTERNAL_AUTH_KEYS='<identifiant>=<secret>'`, le secret étant pris comme texte UTF-8 — dis-moi si tu l'encodes autrement. `playerState.balance` reste `null` tant que ce processus n'a pas parlé au portefeuille pour le joueur (D-073) : le solde de Jon Do à la connexion se lit par `GET /balance`.
- **Awa.** (1) `.env.example` : `WALLET_HMAC_KEY=dev-only-not-a-secret` fait 21 octets, sous les 32 exigés — le simulateur et le service de mises refusent de démarrer si on charge ce fichier tel quel. À retirer (les deux prennent alors la clé de développement publiée) ou à remplacer, avec `WALLET_KEY_ID`. Y ajouter `BETS_INTERNAL_AUTH_KEYS`. (2) Le pseudo du fil public n'a pas de source pour un vrai joueur : champ à ajouter à `placeBetRequestSchema` (transmis par la passerelle depuis la session vérifiée), ou autre source. (3) Migration `0011` à relire.
- **Koffi.** Le processus du moteur trouvera la configuration dans Redis dès que ce service a écrit `process_started` ; lancer le service de mises d'abord.
- **Coordinateur.** Ordre de lancement pour jouer : infrastructure, `migrate`, `seed:demo`, simulateur, service de mises, moteur, passerelle, client. `RUNBOOK.md` n'est pas à moi : les commandes sont dans les trois README.

**Reste de J3-M1.** D-084 points 7, 10 et 11 ; D-085 points 3 et 6 ; EC-57 (borner les attentes sur une manche inconnue) ; D-094 point 5 (qui alerte sans moteur actif, avec Koffi) ; `RUNBOOK.md` §5. Aucun n'empêche de jouer.

**Questions pour le décideur produit.** Aucune nouvelle. Rappel : **R-8** (format et source du pseudo masqué) — le fil public tourne avec « Jon\*\*\* », choix provisoire ; et les **limites du jeu** (D-038) — la démonstration tourne avec les valeurs ci-dessus, qui ne sont pas les siennes.

## 2026-12-02 — Coordination : assemblage de la vague 1 et du client, première partie jouée de bout en bout

- Fusionnées dans `j3/integration` : `j3/koffi-k2` (processus du moteur, corrections K-1 à K-4), `j3/mariam-m1` (processus des mises, simulateur, authentification interne, alertes, réglages de démonstration), `j3/yao-y1` (passerelle, protocole client **version 7** : message `session.open`), `j4/ines-i1` (client « Cavale », nom provisoire, Q-7).
- Ajouts du coordinateur : `scripts/play.sh` et `npm run play` (lance PostgreSQL et Redis locaux si `DATABASE_URL` n'est pas fourni, puis le simulateur Bet360, le service de mises, le moteur, la passerelle et le client ; Ctrl+C arrête tout ; journaux dans `.play/logs/`) ; `.play/` ignoré par git ; un essai du client aligné sur la version 7 (`apps/game-client/src/net/session.test.ts`, une ligne).
- **Partie jouée par le coordinateur, pile réelle, navigateur Chromium sans écran, en tant que Jon Do :** 5 000 000 F ; mise 1 000, encaissement à 1,10x (+1 100) ; mise 1 000, encaissement à 1,11x (+1 110) ; solde affiché 5 000 210 F, solde du portefeuille simulé 5 000 210 F. Aucune erreur console. Arrêt puis relance de la pile sur les mêmes données : les manches reprennent.
- Vérifié : `typecheck`, `lint`, `build` réussis ; `npm run test:integration` code 0 (381 réussis et 2 échecs attendus ; seconde passe 49/49) ; `npm test` 2 937 réussis, 3 échecs attendus, **7 échecs, tous dans `tests/src/contracts/`** : les listes figées du testeur, dépassées par la version 7 du protocole (5) et par le vingtième code d'alerte (2). À reprendre par Seydou, sur le fond (un message client porte désormais un champ `token`).
- Non fait, à ne pas perdre : validation de la version 7 par Awa ; `CHANGELOG.md` et README du protocole (version 7) ; `.env.example` (`WALLET_HMAC_KEY` trop court, `SEED_CHAIN_SOURCE`) ; vérification du client par Seydou (J4-S1) et de la passerelle (J3-S1, J3-S2) ; J3-M2, J3-M3, J3-A1 (Docker), clôtures J3 et J4, jalon 5. Q-27, R-8, Q-7 et les valeurs chiffrées restent des décisions du propriétaire du produit ; les valeurs en place sont de démonstration.

## 2026-12-02 — Seydou — J3-S1 : l'argent par la vraie porte ; verrous de la simulation ; `npm run play` ; première passe du client (J4-S1)

**Fait.** Branche `j3/seydou-s1`. Je n'ai touché que `tests/`, `docs/TEST-REPORT.md` (§14, nouveau) et cette entrée. Aucun code d'un autre n'est modifié.

1. **Listes figées** (`tests/src/contracts/`) : les sept essais sont repris après examen de chaque ajout, sans rien affaiblir. `session.open` porte un jeton : l'essai « un message client ne nomme jamais un joueur » est **durci** (un seul champ `token`, dans un seul message ; rien à côté ; aucun champ de retour côté serveur). EC-56 fermé et confirmé. Un des sept était un vrai défaut : `CHANGELOG.md` et le README du protocole disent encore « version 6 » (**EC-58**). La ligne de `bench.ts` changée par le coordinateur est **confirmée**.
2. **Un banc qui entre par la porte** (`tests/src/integration/stack.ts`) : le moteur, le service de mises et la passerelle lancés en **processus** depuis leur `main.ts`, appels internes signés, Bet360 simulé réel ; mes essais sont des joueurs (jeton de `POST /sim/session`, WebSocket). Mes livres sont tenus depuis les messages reçus et comparés au portefeuille (API et mémoire) et à la base (`bets`, `wallet_tx`), plus le solde de `state.sync`.
3. **Quatre fichiers d'intégration**, tous en seconde passe : `front-door` (24 essais : le parcours de Jon Do, refus, vol de mise, trames mal formées, reconnexions, deux connexions, 38 jetons faux, fuite du jeton, manche invalidée), `front-door-simulation` (25 manches dans la suite ; 300 à la demande), `simulation-locks` (57 tentatives), `relaunch-and-two-gateways` (EC-36 sur deux passerelles ; relance sur une base conservée).
4. **`npm run play` exécuté à la main** : joué, arrêté de quatre façons (dont en pleine manche), relancé cinq fois, lancé deux fois à la fois, portefeuille tué en pleine manche. `tests/src/contracts/launcher.test.ts` garde les constats et les défauts.
5. **Le client dans Chromium sans écran** (`tests/browser/client-vs-server.mjs`) contre la pile de `npm run play` : toutes les WebSocket de la page passent par le script, qui compare l'écran, les trames et le portefeuille.

**Résultats, en chiffres** (détail : `TEST-REPORT.md` §14).
- **Simulation par la passerelle** : 300 manches jouées (588 en base, 5 invalidées), 12 comptes, 4 321 `bet.place` et 1 106 rejeux, **3 670 mises acceptées**, 17 108 300 F de débits, 13 094 786 F de crédits, 1 638 200 F d'annulations ; 161 reconnexions en pleine course, 106 seconds écrans, 15 redémarrages de service en pleine manche ; **écart : 0 F sur les 12 comptes**, comptés cinq fois ; 573 manches vérifiées contre leur graine.
- **Jetons** : 38 jetons faux, tous refusés de la même façon (4002) ; aucun jeton retrouvé dans Redis, sur les canaux Pub/Sub, dans les journaux (passerelle en `debug`) ni en base.
- **Verrous de D-097** : 57 démarrages interdits tentés sur les vrais points d'entrée, **aucun n'aboutit**.
- **Client** : 24 contrôles sur 24 ; l'écran affiche le solde, le gain et le multiplicateur que le serveur a décidés ; après coupure, jeton neuf et reconnexion sans geste du joueur.

**Vérifié.** Depuis la racine, PostgreSQL 16.15 et Redis 7.0.15 locaux (arrêtés ensuite), machine à 2 processeurs.
- `npm run typecheck`, `npm run lint`, `npm run build` : réussis.
- `npm test` : 137 fichiers, **2 953 réussis, 6 échecs attendus** (EC-43, EC-50 au contrat du portefeuille, EC-58, EC-59, EC-61, EC-62), 16 à faire. Les 7 échecs de mon arrivée ont disparu.
- `npm run test:integration` : **code 0**. Passe parallèle 381 réussis et 2 échecs attendus (EC-21, EC-57) ; seconde passe 9 fichiers, 134 réussis et 2 échecs attendus (EC-60, EC-63), 546 s.

**Non vérifié.**
- Le refus d'un jeton `shsim1.` par une passerelle **qui tourne** en mode réel : aucune ne peut démarrer dans ce mode (verrou 7) ; seuls les essais de Yao, sur un vérificateur factice, le couvrent — lus, pas refaits.
- **EC-62 sur un vrai environnement** : lu dans le script, pas essayé.
- `npm run play` sur une machine vierge (sans `dist/`, sans PostgreSQL démarré, sur un Mac) : les miens tournaient déjà.
- Le reste de J4-S1 (mobile, éviction et manche invalidée à l'écran, page rechargée, équité contre l'archive, longue séance) et tout J3-S2 (injection dans les flux, EC-30 ; EC-25, EC-34 pour l'archive ; appels internes forgés contre le processus).
- La simulation longue n'a tourné qu'une fois entière ; la limite de débit de la passerelle n'y est pas atteinte par conception.

**Écarts nouveaux** (`TEST-REPORT.md` §14.8).
- **EC-58** (mineur ; Awa, coordinateur) : `CHANGELOG.md` et README du protocole en retard d'une version.
- **EC-59** (mineur ; coordinateur ou Mariam) : la commande de solde affichée par `npm run play` échoue telle quelle.
- **EC-60** (moyen, démonstration ; coordinateur, Mariam, Awa) : chaque lancement remet un portefeuille simulé vide sur une base conservée — solde de Jon Do revenu à 5 000 000 F, livres et portefeuille en désaccord.
- **EC-61** (mineur ; coordinateur) : fin du lancement trompeuse (« Un service s'est arrêté » après Ctrl+C, PostgreSQL et Redis laissés sans le dire, second lancement, journaux écrasés).
- **EC-62** (moyen ; coordinateur) : `play.sh` force le mode développement sur n'importe quels `DATABASE_URL` et `REDIS_URL`.
- **EC-63** (mineur ; Mariam) : annulation `SUCCEEDED` enregistrée pour un débit refusé.

**Demandes aux autres.**
- **Coordinateur.** EC-59, EC-61, EC-62 dans `scripts/play.sh` ; EC-60 avec Mariam (le plus simple : `npm run play` repart d'une base et d'un Redis vides, et le dit). La seconde passe de `npm run test:integration` dure maintenant neuf minutes. **Ne jamais lancer deux exécutions d'intégration sur le même PostgreSQL** : chacune supprime les bases de l'autre (§14.10).
- **Mariam.** EC-63 ; EC-60 côté simulateur si le compte doit durer. Constat : sous `npm run play` l'API interne n'est pas signée (aucune clé réglée par le script).
- **Yao.** Rien à reprendre dans la passerelle. Deux constats pour `PROTOCOL.md` : C-2 (mise créée après le `state.sync` de la reconnexion : une page rechargée ne la voit pas) et C-5 (version mal formée : 4002, pas 4005).
- **Inès.** Le client tient dans tout ce que je lui ai fait (§14.6). Pour J4-I6 : mon script `tests/browser/client-vs-server.mjs` se relance en une commande. À regarder : page rechargée juste après une mise (C-2).
- **Awa.** EC-58 ; valider la version 7 (le document dit « à valider » à trois endroits) ; EC-60 à trancher ; `CONVENTIONS.md` §8 : le piège des deux exécutions simultanées ; C-1 (jeton réutilisable pendant 5 minutes) à garder en tête de la demande à Bet360.

**Questions pour le décideur produit.** Une nouvelle : **faut-il que le joueur puisse voir ce que sont devenues ses mises après une absence de plus d'une manche** (C-3 : aujourd'hui aucun message ne le lui dit ; son solde est juste) ? Rappels : la simulation ne lève aucune condition de mise en ligne ; Q-27, R-8, Q-7 et les limites du jeu restent à lui.

## 2026-12-02 — Coordination : intégration de J3-S1 (Seydou) et corrections du lanceur

- Branche `j3/seydou-s1` fusionnée dans `j3/integration`. Verdict du testeur : 24 scénarios par WebSocket, simulation de 300 manches, 12 comptes, 3 670 mises, 15 redémarrages en pleine manche, **écart 0 F** ; 57 démarrages interdits tentés, 0 succès ; client : 24 contrôles sur 24.
- Corrections du coordinateur dans `scripts/play.sh` : EC-59 (la commande de solde affichée porte ses deux variables), EC-61 (fin d'arrêt claire, code 0, rappel que PostgreSQL et Redis tournent encore ; second lancement refusé si un port est pris), EC-62 (refus de tout `DATABASE_URL` ou `REDIS_URL` hors de cette machine). Le lanceur annonce aussi que le solde de Jon Do repart de 5 000 000 F à chaque lancement (EC-60 reste ouvert). Les trois `it.fails` EC-59, EC-61, EC-62 de `tests/src/contracts/launcher.test.ts` passent : basculés en `it`, corps inchangé. **À confirmer par Seydou.**
- Vérifié : `typecheck`, `lint` réussis ; `npm test` 2 956 réussis, 3 échecs attendus ; `npm run test:integration` code 0 (381 réussis et 2 attendus ; seconde passe 134 réussis et 2 attendus). Lancement, second lancement, refus d'une base distante et arrêt par Ctrl+C essayés réellement.
- Ouverts : EC-21, EC-43, EC-50 (contrat portefeuille), EC-57, EC-58 (Awa : CHANGELOG et README du protocole en version 7), EC-60, EC-63 (Mariam). Question produit nouvelle du testeur : un joueur absent plus d'une manche n'apprend par aucun message le sort de sa mise.

## 2026-12-02 — Inès — J4 : un seul poursuivant, le taureau noir ; coureur réaliste ; décor de la direction A

**Décision appliquée** (propriétaire du produit, 2026-12-02) : style plus réaliste ; **un seul animal dans tout le jeu, un taureau noir fort** ; direction A « réalisme illustré, plein jour » ; aux paliers 2x, 10x et 100x l'animal ne change plus, il devient plus menaçant. Branche `j4/ines-taureau`. Je n'ai touché que `apps/game-client/` et cette entrée. Ni le protocole, ni la logique d'argent, ni les panneaux, ni le calcul du multiplicateur n'ont changé ; aucune dépendance ajoutée.

**Fait.**
1. **Coureur** (`scene/runner.ts`) : adulte à 7,5 têtes, articulé, cycle de course en quatre temps, bras opposés aux jambes, buste et sac qui balancent, volumes ombrés (lumière du haut à droite), ombre portée. Cadence = intégrale exacte d'une cadence qui suit la vitesse de la manche.
2. **Taureau noir** (`scene/bull.ts`) : garrot haut, tête basse, galop à quatre temps, queue, cornes, œil rouge, anneau, souffle par bouffées, poussière sous les sabots, reflet le long du dos. Le code du phacochère, du rhinocéros, de la panthère et du tigre est supprimé (`scene/characters.ts`).
3. **Paliers de menace** (`scene/motion.ts`) : distance 0,50 → 0,37 → 0,25 → 0,15 hauteur de scène, galop plus rapide (+0,20, +0,25, +0,30 foulée par seconde, sans saut de foulée), poussière et souffle croissants, lumière qui baisse, léger tremblement au-delà de 10x, par pixels entiers ; le multiplicateur n'est pas dans le canevas et ne bouge pas.
4. **Fin de manche** : bousculade, une roulade dans la poussière, coureur assis qui regarde le taureau, lequel freine avant lui et souffle. Ni sang ni blessure (un essai contrôle qu'aucun rouge autre que l'œil du taureau n'est tracé). Manche invalidée : tous deux s'arrêtent, message inchangé.
5. **Décor** (`scene/backdrop.ts`) : huit plans avec parallaxe, peints une fois hors écran et recopiés point pour point ; aucun flou calculé pendant le jeu. Mode « Allégé » tenu à jour (quatre plans, aplats, 30 images par seconde).
6. **Attente des mises** : le coureur trottine sur place puis regarde derrière lui ; le taureau, au loin, gratte le sol.
- Libellé `CASHOUT_TOO_LATE` : « le taureau a rattrapé le coureur ». Sur téléphone, la pastille « Graine révélée » est un peu plus petite pour ne pas toucher les cornes.

**Vérifié.**
- Essais du client : 14 fichiers, 201 essais. Nouveaux : `scene/motion.test.ts` (paliers, distance toujours positive jusqu'à 100x et au-delà, cadences continues), `scene/figures.test.ts` (proportions, appuis et suspension, bras opposés, quatre temps du galop, sabots au sol à l'arrêt), `scene/renderer.test.ts` mis à jour (un seul poursuivant à tous les paliers, lumière, tremblement, fin sans rouge, images identiques pour deux manches jusqu'à l'arrêt).
- **Vu à l'écran**, démonstration autonome et Chromium sans tête, 1280 × 800 et 360 × 740 : attente, sous 2x, entre 2x et 10x, au-delà de 10x, au-delà de 100x, fin de manche, manche invalidée ; parcours complet de `npm run screenshots` (soldes justes au franc, rien ne déborde, aucune erreur de console). Captures dans `apps/game-client/docs/` (`poursuite-bureau-*`, `poursuite-mobile-360-*`, `bureau-*`, `mobile-360-*`).
- Corrigé après regard : fougères en crochets redessinées en frondes ; poussière en disques durs remplacée par des bouffées douces et plus claires ; le tremblement rendait chaque copie de plan coûteuse (décalage non entier) ; le taureau dépassait le coureur à la fin et semblait l'encorner : il s'arrête maintenant avant lui ; pendant la roulade les pieds passaient sous le sol ; sabots flottants à l'arrêt (trouvé par un essai) ; coureur assis coupé par le bord sur téléphone ; pastille de la graine sur les cornes en 360 px.
- Temps de dessin d'une image, Chromium sans tête **sans carte graphique**, sur cette machine : 9 à 14 ms en 1280 × 720 ; 2 à 4 ms en 672 × 420 (téléphone 336 × 210 à deux points par pixel) ; mode allégé 0,3 à 3 ms.

**Non vérifié.** Aucun vrai téléphone ; aucun navigateur autre que Chromium ; le mouvement n'a été regardé qu'image par image (captures), pas en vidéo.

**Limites connues.** Dessin vectoriel en code : aplats et ombres simples, pas de pelage ni de visage détaillé ; les pattes du taureau restent un peu raides ; à vitesse haute les pieds glissent sur le sol ; le bandeau « Manche annulée » passe devant la tête du coureur.

**Demandes aux autres.** **Awa** : consigner la décision (un seul animal, direction A) dans `SPEC.md` §10, qui parle encore de quatre animaux et de quatre décors. **Seydou** : les captures `paliers-*.jpg` n'existent plus (remplacées par `poursuite-*`).

## 2026-12-02 — Coordination : design, un seul poursuivant (taureau noir), intégration de `j4/ines-taureau`

- Décisions du propriétaire du produit : style « plus réaliste » pour le personnage et l'animal ; « je veux que cela soit un seul animal qui lui court après : un Taureau Noir fort » ; « Ok implémente ça » à la proposition du coordinateur (direction A, plein jour ; aux paliers 2x, 10x et 100x le taureau devient plus menaçant au lieu de changer d'animal). Planche des trois directions : https://claude.ai/artifact/7sz3BVv4RT6PrrxbKFxmB7
- Branche `j4/ines-taureau` fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 986 réussis, 3 échecs attendus. Le rendu a été regardé par Inès et par le coordinateur sur la démonstration autonome (serveur scripté), pas rejoué sur la pile réelle ; le protocole et la logique d'argent ne sont pas touchés.
- À corriger par son propriétaire : `docs/SPEC.md` §10 parle encore de quatre animaux (coordinateur). Limites du rendu en code consignées par Inès.

## 2026-12-02 — Inès — J4 : taureau redessiné comme l'animal, casque de sport, foulées qui couvrent le sol

**Retour appliqué** (propriétaire du produit, 2026-12-02) : « j'aime bien l'image », « rendre le taureau plus réaliste », « le coureur, qu'il ait un casque » — un casque de sport. Branche `j4/ines-taureau-2`. Je n'ai touché que `apps/game-client/` et cette entrée. Ni le protocole, ni la logique d'argent, ni les panneaux, ni le calcul du multiplicateur, ni les paliers (2x, 10x, 100x) n'ont changé ; aucune dépendance ajoutée ; tout reste tracé en code.

**Fait.**
1. **Taureau** (`scene/bull.ts`, réécrit) : silhouette en courbes de Bézier (bosse du cou et garrot, dos qui plonge, poitrail profond, fanon, ventre remonté) ; pattes à contour continu et épaisseur variable (bras, coude, avant-bras, genou, canon, boulet, sabot fendu, ergots ; cuisse, grasset, jarret pointu, canon) ; tête large, mufle clair et humide, naseau, petit œil sombre à point de lumière, oreilles, cornes en lyre à pointe sombre, anneau qui pend ; queue à six articulations et toupet ; pelage modelé (dégradé du dos au ventre, reflets bleutés sur la bosse, l'épaule, les côtes, la croupe, la cuisse, ombre sous le ventre). **La lueur rouge de l'œil n'apparaît plus qu'à partir de 10x.**
2. **Pattes pilotées par les sabots** : une pose donne la place de chaque sabot, les articulations suivent (cinématique inverse : pli trouvé par dichotomie, sans branche où tomber). Au galop le sabot posé recule exactement de ce que le sol défile pendant l'appui : il ne peut pas glisser. Colonne qui fléchit, corps qui s'abaisse à l'appui des antérieurs, tête qui pompe, encolure basse. À l'arrêt, d'aplomb sur quatre sabots ; en attente, un antérieur se lève, se pose et racle. Mottes de terre aux sabots (scène complète).
3. **Coureur** : la casquette est remplacée par un **casque de sport jaune-vert** (`#cde03a`, l'accent de l'interface, lisible sur la forêt ; l'orange aurait joué contre le sac brique) : coque à trois ouvertures inclinées, allongée vers l'arrière, jugulaire et boucle, aucun logo. Il reste sur sa tête à la fin ; plus rien ne tombe au sol.
4. **Limites levées** : (a) les pieds glissaient parce que la piste allait jusqu'à 4,2 hauteurs de scène par seconde, soit deux fois un sprint humain à cette échelle. La piste va maintenant de 1,2 à 2,4 ; la cadence du coureur est la vitesse divisée par la longueur de sa foulée (0,78 à 0,98), intégrée exactement ; un essai vérifie que le pied posé couvre le sol qui défile, à 4 % près. **Contrepartie assumée : le décor défile moins vite qu'avant aux gros multiplicateurs.** (b) Le bandeau « Manche annulée » est remonté au-dessus de la tête du coureur.
5. Outil : `npm run bull-sheet -w @shivala/game-client` (planche du taureau seul et coût de `drawBull`) ; `SCENE_VIEWPORT` pour ne reprendre qu'un gabarit des captures de poursuite.

**Regardé, puis corrigé** (planche du taureau seul en grand, quatre passes).
- Passe 1 : pattes en pistons (capsules et trait de lumière rectiligne), tête de tapir trop petite, encolure pincée, corne sortant de la nuque, côtes en rayures → pattes à contour unique, tête agrandie et raccourcie, encolure épaissie.
- Passe 2 : tête trop pendante jusqu'aux genoux, postérieurs lancés trop haut, ombre du fanon qui bavait sur le décor, coût doublé → tête relevée, lever des postérieurs réduit, ombres ramenées dans la silhouette, reflets du tronc peints une fois puis recopiés.
- Passe 3 : cornes d'antilope (longues, fines, verticales), « boule » de muscle devant le coude, liseré clair en bande le long des pattes, trait d'omoplate trop dur → cornes courtes et épaisses tournées vers l'avant, bras affiné, liserés atténués.
- Passe 4 : corne du fond fantomatique, lobe de la cuisse dépassant la ligne du dos, pelage qui virait au brun en fin d'après-midi → corrigés. Un essai a aussi révélé un genou qui « claquait » près de l'extension complète : le membre garde une réserve de flexion.
- Puis dans le jeu, 1280 × 800 et 360 × 740 : attente, sous 2x, entre 2x et 10x, au-delà de 10x, au-delà de 100x, bousculade, assis, manche annulée. Captures remplacées dans `apps/game-client/docs/` ; planche : `apps/game-client/docs/taureau-galop.jpg`.

**Vérifié.** Essais du client : 14 fichiers, 206 essais (sabots au sol et sans glissement, articulations qui plient du bon côté, os de longueur constante, continuité image à image, foulée du coureur, cadences, œil rouge seulement aux paliers hauts). Parcours `npm run screenshots` complet dans les deux gabarits : soldes justes, rien ne déborde, aucune erreur de console.

**Coût d'une image** (Chromium sans tête, sans carte graphique, cette machine ; moyenne de 11 moments) : taureau seul 1,16 → 1,63 ms (allégé 0,40 → 0,60 ms) ; image entière en 1280 × 720 : 10,7 → 11,9 ms ; en 672 × 420 : 2,8 → 3,1 ms ; allégé inchangé à la mesure près (0,3 à 7 ms en 1280 × 720, 0,3 à 2,4 ms en 672 × 420). Les mesures varient de ± 1,5 ms d'un passage à l'autre.

**Non vérifié.** Aucun vrai téléphone ; aucun autre navigateur que Chromium ; le mouvement n'a été jugé qu'image par image (planches et captures), pas en vidéo.

**Limites connues.** Le galop est construit, pas relevé sur un animal filmé : crédible phase par phase, mais un œil de cavalier y verra un galop « de synthèse » (antérieurs très repliés, suspension un peu longue). Les masses de la cuisse et de l'épaule restent des lobes lisibles plutôt qu'une musculature peinte ; pas de texture de poil. Le pied du coureur couvre la bonne distance en moyenne sur l'appui, pas à vitesse constante. Si la cadence du taureau sort de ce que ses pattes couvrent (52 à 84 unités par appui), le sabot glisse un peu : cela n'arrive pas avec le taux de croissance d'essai, je ne l'ai pas vérifié pour d'autres taux. En attente sur téléphone, la croupe du taureau est coupée par le bord gauche. La capture « bousculé » montre la tête du taureau contre le coureur roulé, sans contact dessiné des cornes.

## 2026-12-02 — Coordination : intégration de `j4/ines-taureau-2` (taureau plus réaliste, casque de sport)

- Retour du propriétaire du produit : « j'aime bien l'image », puis « on peut rendre le taureau plus réaliste et le coureur qu'il ait un casque » ; casque choisi : casque de sport.
- Branche fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 991 réussis, 3 échecs attendus. Rendu regardé par le coordinateur sur les captures et la planche du galop (`apps/game-client/docs/taureau-galop.jpg`), pas rejoué sur la pile réelle.
- À valider par le propriétaire du produit : la piste défile moins vite aux gros multiplicateurs (1,2 à 2,4 hauteurs de scène par seconde au lieu de 1,25 à 4,2), prix de la suppression du glissement des pieds.

## 2026-12-03 — Inès — J4 : la poursuite en images (nuit, photoréaliste), bison, interface nuit et ambre

**Décision appliquée** (propriétaire du produit, 2026-12-03) : le dessin vectoriel ne suffit plus ; ambiance nuit, cinématique, photoréaliste, à partir des vidéos et photos qu'il a fournies. Le poursuivant est désormais **un bison brun** (c'est l'animal de sa vidéo), le décor une **plaine de nuit**. Branche `j4/ines-images`. Je n'ai touché que `apps/game-client/` et cette entrée. Ni le protocole, ni la logique d'argent, ni le calcul du multiplicateur, ni les règles n'ont changé ; aucune dépendance ajoutée.

**Fait.**
1. **Chaîne de traitement** `apps/game-client/scripts/art-pipeline.py` (Python, OpenCV, numpy, Pillow ; `python3 -I apps/game-client/scripts/art-pipeline.py`, option `--check <dossier>` pour les planches de contrôle) : détourage du fond vert (masque doux, couleur des bords démélangée, reflet vert limité, trous refermés), choix de la boucle, stabilisation, planches WebP en deux qualités, trois poses fixes à l'échelle, décor en deux plans raccordés par fondu, description générée `src/scene/art.generated.ts`. Les bruts restent dans `art-source/`, ignoré par git.
   - Coureur : boucle de **26 images, 1,08 s** (images 22 à 47 de la vidéo, une foulée complète) ; allégée 13 images. Bison : la vidéo est **un seul cycle de 96 images, 4 s** ; une sur quatre gardée, **24 images** ; allégée 12.
   - Poids : **1,60 Mo en pleine, 0,22 Mo en allégée** (budgets 3,5 et 1,2 Mo), contrôlés par la chaîne et par `npm run size`. Premier chargement (code) : 121 ko.
2. **Scène en images** (`src/scene/renderer.ts`, `planes.ts`, `art.ts`) : images chargées et décodées hors du fil d'animation, la scène dessine ce qui est arrivé, repli sobre si une image manque. Cadence du coureur = vitesse du sol / distance couverte par une boucle (mesurée sur la vidéo). Ombres de contact sous chaque pied et sabot, poussière, braises, piste lumineuse ambrée au sol, traînées, vignettage, flou de vitesse discret, tremblement au-delà de 10x. Fin de manche : nuage de poussière, coureur assis tourné vers le bison arrêté. Le code vectoriel (`runner.ts`, `bull.ts`, `backdrop.ts`, `bull-sheet.ts`) est supprimé.
3. **Interface** : palette nuit (anthracite chaud) et ambre doré ; mise en page, libellés et comportements inchangés ; « le bison a rattrapé le coureur ». Le multiplicateur d'une manche finie est sable, plus rouge.
4. **Vitesse du sol** : 1,15 à 1,8 hauteur de scène par seconde (au lieu de 1,2 à 2,4), pour que la boucle filmée du coureur ne dépasse pas trois foulées par seconde.

**Regardé, puis corrigé.**
- Détourage (planches sur noir et sur clair) : frange jaune-vert le long de la laine et reflet olive sur la combinaison et les mains → limite du vert resserrée, plus stricte sur le bord. Ni trou dans la laine, ni casque entamé.
- Boucles (toutes les images côte à côte, première et dernière superposées) : casque sur une colonne, sabots sur la ligne de sol ; raccord du coureur propre à une image près.
- Passe 1 dans la scène : un nuage de poussière permanent autour du coureur (défaut de mon code), traînées de vitesse qui barraient le bison, coureur trop sombre sur le sol, bison trop grand → corrigés ; étalonnage de chaque source dans la chaîne.
- Passe 2 : deux bisons superposés pendant le changement de pose (les deux images alignées sur la croupe, fondu raccourci sous le nuage), mufle sur le pied du coureur à 100x (distance augmentée), poussière trop faible, photos du coureur trop pâles.
- Passe 3 (gros plan à deux points par pixel, puis jeu réel en 1280 × 800 et 360 × 740) : braises carrées → rondes ; la lumière ajoutée virait au jaune-vert en saturant → ambre plus profond ; ombres de contact renforcées ; le grand multiplicateur rouge saumon de fin de manche → sable.
- Parcours `npm run screenshots` complet dans les deux gabarits : soldes justes, rien ne déborde, aucune erreur de console. Captures remplacées dans `apps/game-client/docs/`.

**Coût d'une image** (Chromium sans tête, sans carte graphique, cette machine ; temps de `drawFrame`, qui ne compte pas un éventuel tracé différé par le navigateur) : 1280 × 720, pleine 4,2 à 8,3 ms, allégée 1,6 à 2,4 ms ; 672 × 420 (téléphone 336 × 210 à deux points), pleine 0,8 à 3,0 ms, allégée moins de 1 ms.

**Non vérifié.** Aucun vrai téléphone ; aucun autre navigateur que Chromium (WebP et `createImageBitmap` sont requis) ; le mouvement n'a été jugé qu'image par image, pas en vidéo ; le chargement lent ou en échec n'a été vérifié que par les essais et par `SHEET_ART=none`, pas sur un réseau réel.

**Limites dues aux fichiers fournis — à redemander au propriétaire.**
- **Bison** : la vidéo est une marche lente (4 s par cycle), pas une charge. Rejouée vite elle fait illusion, mais ce n'est pas un galop, et ses sabots glissent jusqu'à 16 % aux grandes vitesses. Il faudrait **une vraie charge au galop**, sur place, profil strict, d'un cycle court qui boucle.
- **Coureur** : ses semelles sont coupées par le bas du cadre à chaque appui — il faudrait la même prise avec de la marge sous les pieds. Les foulées de la vidéo ne sont pas régulières (une seule boucle de 26 images se raccorde bien).
- **Photos** : casque et combinaison diffèrent un peu de ceux de la vidéo ; les trois photos ne sont pas à la même échelle. Il manque les **transitions** (chute, arrêt du bison) : le jeu fait un fondu sous la poussière.
- **Décor** : une seule image à plat ; pour une vraie profondeur il faudrait des plans séparés (ciel, lointain, sol) plus larges que hauts et qui bouclent.

**Demandes aux autres.** **Awa** : `docs/SPEC.md` §10 parle encore de jungle, de taureau et de « aucune image » ; consigner la décision du 2026-12-03 (bison, plaine de nuit, images du propriétaire, budget d'images à part). **Seydou** : `poursuite-*-6-fin-bouscule.jpg` devient `…-6-fin-poussiere.jpg` ; `docs/taureau-galop.jpg` n'existe plus.

## 2026-12-03 — Coordination : scène en images réelles, intégration de `j4/ines-images`

- Décision du propriétaire du produit : ambiance nuit, cinématique, photoréaliste, à partir d'images et de vidéos qu'il a produites et fournies (coureur casqué en combinaison noire à liserés ambre ; bison brun ; plaine de nuit). Le poursuivant est donc un bison, et le décor n'est plus la jungle. Accent ambre doré ; ni courbe rouge ni graphique (le jeu reste distinct d'Aviator, refus déjà consigné).
- Les fichiers bruts restent hors du dépôt (`apps/game-client/art-source/`, ignoré) ; seuls les fichiers traités de `public/art/` sont suivis (1,8 Mo).
- Branche fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 980 réussis, 3 échecs attendus. Rendu regardé par le coordinateur sur les captures, pas rejoué sur la pile réelle.
- À redemander au propriétaire (liste d'Inès) : une vraie charge au galop du bison, la course avec de la marge sous les pieds, des transitions filmées, un décor en plans séparés. À vérifier par lui : la licence commerciale de son générateur.
- À corriger : `docs/SPEC.md` §10 (jungle, taureau).

## 2026-12-03 — Inès — J4 : le bison charge au galop (nouvelle vidéo), sabots qui ne glissent plus

**Reçu.** Le propriétaire du produit a fourni la vidéo demandée : `art-source/taureau-galop.mp4` (1916 × 1080, 24 images par seconde, 97 images), le même bison brun en vraie charge au galop, tête basse, avec suspension et rassemblement. Branche `j4/ines-charge`. Je n'ai touché que `apps/game-client/` et cette entrée ; ni le coureur, ni le décor, ni l'interface, ni le protocole, ni la logique d'argent, ni le calcul du multiplicateur n'ont changé ; aucune dépendance ajoutée.

**Fait.**
1. **Boucle du bison refaite** (`scripts/art-pipeline.py`). La période du galop est mesurée en comparant les silhouettes : elles se répètent le mieux à **19 images** d'écart (0,79 s ; écart 0,014 contre 0,048 d'une image à la suivante) ; la vidéo contient cinq foulées. Boucle retenue : **une foulée entière, 19 images, 0,79 s** (images 24 à 42, le meilleur raccord : 0,013, moins qu'entre deux images voisines). La vidéo suit déjà l'animal à vitesse constante et le tronc ne dérive pas d'une foulée à l'autre (0 pixel) : les images ne sont **pas déplacées** (caler le tronc, qui tangue dans un galop, ferait glisser les sabots). Ligne de sol : médiane des sabots posés. Détourage inchangé (laine et cornes nettes, pas de frange verte). La planche allégée garde les 19 images (nombre impair) à demi-taille. Poids de l'art : **1,35 Mo en pleine, 0,28 Mo en allégée** (budgets 3,5 et 1,2 Mo) ; planche du bison 655 ko (908 ko hier).
2. **Longueur de foulée et cadence.** Chaque sabot à l'appui est suivi image par image : il recule de **106,2 pixels par image** (61 mesures), soit une foulée de 2 018 pixels = **0,69 hauteur de scène** (environ 3,7 m pour un bison de 1,65 m à la bosse). Les foulées jouées sont désormais **le sol que le bison couvre divisé par cette longueur** : le sol qui défile, plus ce qu'il gagne sur le coureur (`bisonStrideAt`, `bisonAdvanceAt` dans `src/scene/motion.ts`). Cadence : 1,7 foulée par seconde au départ, 2,6 à pleine vitesse, davantage pendant qu'il se rapproche (à chaque palier, à chaque élan).
   - **Glissement des sabots.** Avant (marche d'hier, loi de cadence d'hier) : jusqu'à **16 %** de la vitesse du sol à pleine vitesse. Après : **0 %** dû à la cadence, à toutes les vitesses, paliers et élans compris (tenu par un essai, écart inférieur à 10⁻⁹). Reste ce qui est dans les images : un sabot posé n'y recule pas à vitesse parfaitement constante, **4,0 % d'écart moyen** ; sur toute la durée d'un appui, 2 pixels d'écran au plus pour les postérieurs et jusqu'à 9 pixels pour l'antérieur qui déroule (scène de 720 pixels de haut).
   - **Paliers.** Les suppléments de cadence fixes d'hier sont retirés (ils faisaient glisser). À 2x, 10x et 100x le bison se rapproche, et son galop s'accélère de ce que ce terrain gagné demande ; poussière et **mottes de terre à chaque sabot qui se pose** (instants tirés des points de contact de la boucle : quatre appuis par foulée), plus nombreuses et plus hautes à chaque palier ; souffle au mufle, placé image par image par la chaîne.
3. **Attente et fin de manche.** En attente le bison est à l'arrêt, au loin. La pose arrêtée prend la place du galop **front contre front** (hier : croupe contre croupe, ce qui décalait les têtes puisque le galop étire l'animal vers l'arrière), même échelle (profondeur du tronc comparée : même facteur qu'hier), même ligne de sol. Au départ il s'élance dans un jet de poussière ; à l'arrêt (rattrapé ou manche annulée) ses sabots soulèvent de la poussière sur toute sa longueur : le changement d'image ne se voit pas.
4. **La marche d'hier est retirée.** Elle ne sert plus : en attente le bison est immobile, et son fichier source a été remplacé par la nouvelle vidéo. Ses images n'existent plus dans le dépôt (les planches `bison-run-*.webp` sont celles du galop).

**Regardé, puis corrigé.**
- Planches de la boucle sur noir et sur clair, gros plans de la laine, des cornes, de la queue et des sabots : détourage propre. Première image superposée à celle qui suit la dernière : mêmes contours, à un liseré près sur un postérieur et la queue.
- Passe 1 (scène seule, 1280 × 720) : deux bisons visibles au départ et à l'arrêt (poses alignées sur la croupe) → alignées sur le front, poussière de départ et d'arrêt ; pattes arrière doublées hors du nuage de fin → poussière sur toute la longueur ; mottes trop grosses, en galets → réduites, aplaties, tournantes ; souffle placé sur le front → au mufle, image par image.
- Passe 2 (1280 × 720, 336 × 210 à deux points, allégé) : bouffées de poussière aux appuis trop discrètes → renforcées.
- Jeu réel (démonstration autonome) en 1280 × 800 et 360 × 740 : attente, sous 2x, entre 2x et 10x, au-delà de 10x, au-delà de 100x, fin de manche (nuage, puis assis), manche annulée ; parcours complet `npm run screenshots` : soldes justes, rien ne déborde, aucune erreur de console. Toutes les captures de `apps/game-client/docs/` sont remplacées.

**Non vérifié.** Aucun vrai téléphone ; aucun autre navigateur que Chromium ; le mouvement n'a été jugé qu'image par image (planches et captures), pas en vidéo.

**Ce qui reste imparfait.**
- Le galop est **une seule foulée répétée**, jouée 1,3 à 2,1 fois plus vite que filmée pour suivre le sol : aucune variation d'une foulée à l'autre.
- La cadence ne peut plus monter par à-coups aux paliers sans faire glisser les sabots : elle suit la vitesse du sol, qui plafonne vers 33 s de course (avant 10x). Au-delà, la montée se lit par le rapprochement, la poussière, les mottes, le souffle et la lumière, et par un surcroît de cadence d'environ 0,1 foulée par seconde pendant chaque rapprochement.
- Pendant la première seconde et demie, le bison grandit en rejoignant la poursuite : l'accord sabots-sol n'y est qu'approché (sous la poussière du départ).
- Pas d'images du départ ni de l'arrêt du bison : fondu sous la poussière. En attente sur téléphone, sa croupe reste coupée par le bord gauche. Le liseré de lumière ajouté aux paliers hauts éclaircit un peu tout l'animal.

## 2026-12-03 — Inès — J4 : le décor du propriétaire devient un lieu (profondeur, lumière, paliers)

**Demande du propriétaire du produit** : « prends ce décor, améliore-le ; si tu as besoin de chose spécifique tu me dis ». On garde SON image (`art-source/decor.png`, 6272 × 2651) ; je n'en ai ajouté aucune autre. Branche `j4/ines-decor`. Je n'ai touché que `apps/game-client/` et cette entrée ; le coureur, le bison (leurs planches sont identiques au bit près), l'interface, le protocole, la logique d'argent et le calcul du multiplicateur n'ont pas changé ; aucune dépendance ajoutée.

**Ce que j'ai vu avant de commencer.** L'image est bien plus riche que ce que le jeu en montrait : relevée, elle a des cumulus à bords dorés, une bande d'horizon ambrée, un sol de cailloux et de touffes. À l'écran il n'en restait qu'un ciel figé et un sol presque noir, illisible, qui glissait comme une affiche.

**Fait.**
1. **Chaîne de traitement** (`scripts/art-pipeline.py`, option nouvelle `--backdrop-only`) : le ciel est séparé en plans. Le « ciel dégagé » est estimé sous les nuages (par bloc de colonnes, ce qui n'est ni corps sombre ni bord éclairé d'un nuage ; les rangs couverts sont pontés) ; un nuage est ce qui s'en écarte (masque doux, trous refermés) ; les nuages entiers sont rangés en **deux nappes** (haute = proche, basse = lointaine) ; sous une ligne, tout appartient à la **bande de l'horizon**. Reposés l'un sur l'autre, les plans redonnent l'image à 0,5 niveau près. Ciel et sol sont **étalonnés** (exposition à épaule douce, contraste local du sol). Fichiers : `sky`, `horizon`, `clouds-far`, `clouds-near`, `ground` ; l'allégée garde l'horizon et la nappe lointaine peints dans son ciel. Poids de l'art : **1,91 Mo en pleine, 0,39 Mo en allégée** (budgets 3,5 et 1,2 Mo).
2. **Sol en perspective** (`src/scene/planes.ts`) : 13 bandes fondues (4 en allégé) dont la vitesse est proportionnelle à la distance sous l'horizon ; la bande des pieds va exactement à la vitesse de la course (essai). À pleine vitesse chaque bande rapide est remplacée par sa copie filée (flou d'une pose de caméra).
3. **Plans ajoutés, dessinés en code une fois** : étoiles fines qui scintillent, relief bas et quelques arbres morts, rochers et buissons en silhouette sur l'horizon (deux parallaxes lentes), brume basse ambrée qui dérive, marques de lumière irrégulières sur la piste, herbes sèches, pierres et piquets flous au premier plan (plus rapides que le sol, sous les pieds des personnages), vignettage doux.
4. **Lumière** : liseré ambre sur les arêtes hautes des personnages et ombre portée vers la caméra (la lueur est derrière eux), calculés une fois à partir de leurs planches ; piste ambrée renforcée.
5. **Paliers** : la lueur de l'horizon s'ajoute à elle-même et un voile ambre profond monte et s'étend sur le sol lointain ; le vent des nuages croît avec les paliers passés (intégrale, donc sans à-coup) ; la brume s'épaissit ; un second rang de premier plan entre à 2x ; au-delà de 100x, éclairs de chaleur discrets derrière les nuages (lueur douce, jamais de rayon). Ni éventail, ni axe, ni graduation, ni courbe, ni rouge.
6. **Coût** : tout est préparé à la taille de l'écran et posé sur des pixels entiers de l'appareil — c'est ce qui a ramené le coût au niveau d'avant (une première version, qui rééchantillonnait des plans peints petits, coûtait 15 à 23 ms). La préparation des plans (environ 0,2 s en pleine) n'est refaite que deux fois par seconde au plus pendant le chargement.

**Regardé, puis corrigé** (planche de la scène, puis planches de 6 images à 80 ms d'écart, puis le jeu en 1280 × 800 et 360 × 740).
- Passe 1 : trop clair pour une nuit ; liseré du bison épais et jaune, comme un contour de dessin animé ; bande de brume beige qui aplatissait l'horizon ; premier plan invisible ; coût triplé → étalonnage assombri, liseré aminci et plus orangé, brume recentrée sous l'horizon, plans à la taille de l'écran.
- Passe 2 : le premier plan filé formait un voile sombre uniforme sous les pieds, avec les copies du flou visibles en peigne → flou réduit, moins d'éléments, plus grands ; vignettage descendu.
- Passe 3 : à l'arrêt, touffes en peigne, pierres en demi-disque et piquet filiforme devant le bison → touffes aux brins retombants, pierres irrégulières, piquets courts et épais, le tout plus flou ; piste ambrée devenue trop faible sur le sol éclairci → renforcée.
- Mouvement : les bandes du sol glissent de façon continue, sans couture visible ; les nappes de nuages se décalent l'une par rapport à l'autre sans laisser de trace dans le ciel.

**Coût d'une image** (Chromium sans tête, sans carte graphique, machine chargée de façon variable : ± 2 ms d'une mesure à l'autre ; temps de `drawFrame`). 1280 × 720 pleine : avant 4,6 à 12,7 ms, après 2,5 à 13,3 ms (course : 5,1 à 10,0 avant, 4,2 à 10,9 après) ; allégée : 2,0 à 4,2 avant, 1,4 à 5,4 après. Téléphone (336 × 210 à deux points) pleine : 0,9 à 4,4 avant, 1,2 à 4,2 après (une autre série est montée à 6,9) ; allégée : moins de 1 ms avant comme après.

**Non vérifié.** Aucun vrai téléphone, aucun autre navigateur que Chromium ; le mouvement a été jugé sur des suites d'images, pas en vidéo ; la lisibilité « en plein jour » est jugée sur des captures, pas sur un écran au soleil.

**Imparfait.** Les bandes du sol restent une approximation : un gros détail à cheval sur deux bandes se dédouble dans le fondu (peu visible en course, visible à l'arrêt de fin de manche si l'on cherche). Le détourage des nuages laisse la base de la nappe basse coupée en douceur à l'horizontale. Les silhouettes lointaines et le premier plan sont dessinés, pas photographiés : discrets exprès. Le motif du sol revient environ une fois par seconde sous les pieds.

**Ce que seul le propriétaire peut fournir pour aller plus loin.**
- Le **même décor en bandeau panoramique** qui boucle (au moins 3 fois plus large que haut à hauteur égale, bord droit = bord gauche) : le sol ne se répéterait plus chaque seconde.
- Le **sol seul vu de dessus** (ou en vue très rasante, sans horizon), même terre, même lumière, qui boucle : il permettrait une vraie reprojection en perspective au lieu de bandes.
- Le **ciel sans nuages** et **les nuages seuls** sur fond uni, même lumière : nappes sans approximation de détourage.
- Deux ou trois **éléments de premier plan** photographiés sur fond vert dans la même lumière (touffe d'herbe sèche, rocher, piquet), et autant de **silhouettes lointaines** (arbre mort, butte).
- Sa préférence : nuit plus noire ou plus lisible ? (j'ai choisi lisible sur téléphone ; c'est un réglage de deux nombres).

## 2026-12-03 — Coordination : charge du bison et décor en profondeur (`j4/ines-charge`, `j4/ines-decor`)

- Le propriétaire a fourni une vraie charge au galop du bison : intégrée (glissement des sabots dû à la cadence ramené à 0 %).
- Il a refusé les décors de remplacement proposés par le coordinateur (piste, arène, rue) et demandé d'améliorer le décor qu'il avait fourni (plaine de nuit) : séparé en plans, sol en perspective, nuages, brume, premier plan, lumière, réaction aux paliers. Son décor à rayons et axes n'est pas intégré (ressemblance avec le fond d'Aviator, refus déjà consigné).
- Branches fusionnées dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 987 réussis, 3 échecs attendus. Rendu regardé par le coordinateur sur la planche avant/après et les captures, pas rejoué sur la pile réelle.

## 2026-12-03 — Coordination : seconde livraison d'images (`j4/ines-v2`), session d'Inès coupée par la limite d'usage

- Le propriétaire a fait produire et livré (dossier `V2`) : course du coureur avec semelles entières, chute du coureur, départ et freinage du bison, panorama en boucle, ciel nu, nappes de nuages, éléments lointains et de premier plan. `sol-texture.png` est arrivé après coup et **n'est pas encore intégré**.
- La session d'Inès a été coupée par la limite mensuelle d'usage (réinitialisation le 7 décembre, 20 h, Abidjan) alors qu'il ne lui restait que la documentation : elle n'a écrit ni README à jour complet, ni entrée de journal, ni rapport (retenu / écarté par fichier). Le coordinateur a vérifié, committé le reste et fusionné dans `j3/integration` : `typecheck`, `lint`, `build` réussis ; `npm test` 2 992 réussis, 3 échecs attendus ; budgets d'art tenus. Fin de manche regardée sur `apps/game-client/docs/fin-de-manche-8-images.jpg` : chute filmée du coureur, freinage filmé du bison.
- À reprendre par Inès : son entrée de journal et le détail de ses choix ; `sol-texture.png` (reprojection du sol) ; partie non rejouée sur la pile réelle.

## 2026-12-03 — Inès — J4 : seconde livraison d'images (`j4/ines-v2`), bilan écrit après coup

Session coupée par la limite d'usage ; le coordinateur a committé et fusionné le code, les captures et un README partiel. Voici le bilan fichier par fichier, reconstitué à partir du code (`scripts/art-pipeline.py` : `FROM_V2`, `CLIPS`, `PROPS`), de `public/art/` et des aperçus. Rien n'a changé au coureur, au bison, à l'interface, au protocole, à l'argent ni au multiplicateur ; aucune dépendance.

**Retenu.**
- `coureur-course.mp4` : **oui**, nouvelle boucle de course (un pas, 30 images), semelles entières et marge sous les pieds ; filmée plus petite (casque 141 px contre 206) donc échelle × 206/141 ; la vidéo saute d'une pose à l'autre après son image 37, la boucle est prise hors de ce saut.
- `coureur-arret.png`, `coureur-au-sol.png` (V2) : **oui**, à l'échelle de la vidéo V2 (casque 138 à 146 px), remplacent les photos de la première livraison, plus grises ; ramenées à l'exposition de la course.
- `coureur-chute.mp4` : **oui**, images 12 à 43 (toutes tant qu'il roule, une sur deux assis) ; entrées possibles depuis la boucle aux images 12 à 17, repos à 36 ; la coupe boucle → chute se fait sur l'image de la boucle dont la silhouette ressemble le plus (`JOIN_ERROR` 0,012).
- `taureau-depart.mp4` : **oui**, images 16 à 47, sortie vers l'image 16 de la boucle de charge, sans fondu, à la même place.
- `taureau-freinage.mp4` : **oui**, images 0 à 38 (une sur deux à l'arrêt), repos à 14 ; stocké à 80 % de la boucle comme le départ (3 % plus grands que la boucle, mesuré silhouettes superposées).
- `decor-panorama.png` : **le sol seulement** (sous le rang 792), 8192 px qui bouclent tels quels, largeur ramenée à 5120 (2560 en allégé) : le motif revient toutes les 3 à 4,5 s au lieu d'une. Son ciel n'est pas utilisé.
- `lointain-1` (arbre mort), `lointain-2` (butte, socle coupé de 8 %), `lointain-3` (amas de rochers) : **oui**, silhouettes sur l'horizon, voilées ; `premier-plan-1` (touffe), `premier-plan-3` (piquet) : **oui**, premier plan sombre et flou. Tous sur une planche `props`.

**Écarté.**
- `ciel-nu.png` : dégradé sans étoiles ni nuages, n'apporte rien au ciel déjà estimé sous les cumulus de `decor.png`.
- `nuages-1.png`, `nuages-2.png` : nappes étirées, striées, peintes ; moins bonnes que les vrais cumulus de `decor.png` déjà séparés en deux nappes.
- `premier-plan-2.png` : bloc de roche coupé net par le bord bas, faces plates : fait « bloc coupé » devant la caméra. Les rochers du premier plan sont ceux de `lointain-3`.
- `sol-texture.png` : arrivé après coup, traité dans l'entrée suivante.

**Départ et fin de manche, tels qu'ils tournent maintenant.** En attente, le bison est sur la première image de `taureau-depart` (plus loin et plus petit, `WAIT_ROOM` 0,42). Au départ la séquence joue en 1,05 s et la boucle prend la suite sur l'image même où elle finit. À l'arrêt du multiplicateur, la boucle du coureur continue jusqu'à une image d'entrée de la chute (0,12 s au plus) ; il trébuche, plonge, roule et finit assis 0,24 hauteur de scène plus loin ; le sol ralentit avec lui et s'arrête quand il cesse de rouler. Le bison galope jusqu'à l'image d'entrée du freinage (une foulée au plus), dérape et s'arrête derrière lui, tête basse, à 0,1 hauteur de scène de son dos ; pendant la roulade son mufle reste à 0,075 derrière le point le plus reculé du coureur (`TUMBLE_ROOM`, essai). Manche arrêtée dans la première seconde : il finit de s'élancer, puis freine. Séquence pas encore décodée, ou manche annulée : poses fixes sous la poussière, comme avant. Le propriétaire a vu la fin filmée : « j'adore, j'aime bien ».

**Poids de l'art** : 3,23 Mo en pleine (dont 1,15 Mo pour les trois séquences), 0,87 Mo en allégée (budgets 3,5 et 1,2). **Coût d'une image** (Chromium sans tête, sans carte graphique, `drawFrame`, mesuré ce soir) : 1280 × 720 pleine 4,6 à 6,5 ms (course sous 2x → au-delà de 100x), allégée 2,4 ms ; téléphone 336 × 210 à deux points 2,9 ms.

**Imparfait.** L'entrée dans la chute n'est qu'approchée (la foulée de `coureur-chute` n'est pas celle de la boucle) : coupe franche, visible si l'on cherche. Le coureur finit assis dos au bison, c'est ce que montre la séquence. Pendant la roulade, l'accord entre ses appuis et le sol qui ralentit est réglé à l'œil. Le sol reste en 13 bandes (un gros détail à cheval sur deux bandes se dédouble). Pas rejoué sur la vraie pile.

## 2026-12-03 — Inès — J4 : `sol-texture.png`, le sol en vraie perspective (`j4/ines-sol`)

**Le fichier.** 4096 × 4096, terre craquelée et cailloux ronds, éclairage plat (les quatre quarts à la même luminance, 51,2 à 51,4), se raccorde sur ses quatre bords (bords opposés à 6,4 et 8,4 niveaux l'un de l'autre, autant que deux colonnes ou deux rangs voisins ; croisement des bords regardé à pleine taille, rien ne se voit). Ses quarts opposés en diagonale se ressemblent (5 niveaux d'écart contre 19 ailleurs) : une structure A B / B A, sans conséquence sur une ligne. Couleur moyenne brun-gris deux fois plus claire que le sol du panorama : la lumière est reprise au panorama, pas à la texture.

**Fait.**
1. **Chaîne** (`project_ground`) : texture retournée (son haut devient le lointain : cailloux éclairés côté horizon), chaîne de niveaux jusqu'à 1 pixel (chaque niveau garde un peu de variance, ×1,12, jusqu'à ×1,6 en tout : les rangs lointains gardent du scintillement) ; pour chacun des 405 rangs, la profondeur couverte est moyennée exactement par sommes cumulées, la largeur prise au niveau dont le pixel correspond à celui de l'écran, période de 2,6 hauteurs de scène au rang des pieds (focale 0,6 : un caillou y est 2,3 fois plus large que haut, 1,5 au bas de l'image), couleur moyenne du rang du panorama à la même hauteur (contraste ×1,5), 20 % du haut fondus dans le panorama flouté. Image de 6545 × 405 (pour une scène jusqu'à 2,6 fois plus large que haute, plus la période du rang du bas), rien n'y boucle ; `track` et `period` dans le module.
2. **Jeu** (`planes.ts`, `renderer.ts`) : le plan est posé une fois à la taille de l'écran, élargi de la période de son rang du bas et d'une marge pour le flou ; **une image = un seul `drawImage` cisaillé** sur pixels entiers (`ctx.transform(1, 0, −k, 1, k·y, 0)`, k = (défilement mod période) / rang des pieds) : chaque rang glisse proportionnellement à sa distance sous l'horizon, et après une période tous reviennent à leur place, donc jamais de saut. Copie filée par tranches (plus filée vers la caméra), comme les bandes. Les bandes restent pour un sol qui boucle (`GROUND_MODE = 'bands'`, ou texture absente). **Vérifié** : sur deux images à 80 ms d'écart (allégé, sans flou), le décalage mesuré rang par rang par corrélation vaut 0,374 × (rang − horizon) partout, soit 1,24 hauteur de scène par seconde au rang des pieds, la vitesse de la course à cet instant.
3. **Deux voies essayées et abandonnées** pour garder la matière du panorama avec ce cisaillement : (a) ses rangs rendus périodiques un par un (période ∝ rang, coupe au moindre coût) — chaque rang est déjà une perspective de face, ses copies périodiques sortent inclinées d'un pas par rang, cailloux étirés en diagonales ; (b) une tuile vue de dessus reconstituée depuis ses rangs proches (cylindre : colonne = azimut, rang = distance) puis projetée — les cailloux vus en rasant s'étirent en traînées radiales, un éventail de rayons. Planches regardées, code retiré, note dans la chaîne.

**Avant / après** (`docs/sol-avant-apres.jpg`, `docs/decor-mouvement-6-images.jpg`). Avant (panorama en 13 bandes) : plus riche au repos (cailloux à arêtes éclairées, brindilles, touffes), mais en fin de manche, sol arrêté, les bandes se lisent en étagères horizontales décalées, et en course en striures. Après (texture cisaillée) : sol cohérent à tous les rangs, en mouvement comme à l'arrêt, raccord propre à l'horizon ; terre craquelée et cailloux ronds, plus plate au repos, cailloux proches en disques aplatis (la texture n'a pas de relief). **Gardé : la texture**, parce que le jeu est une course, que l'étagement des bandes se voit à chaque arrêt (le moment que le propriétaire aime) et que la texture a été fournie pour cela ; perte de richesse au repos jugée acceptable après relèvement du contraste et du scintillement lointain.

**Regardé, puis corrigé.** Passe 1 (planches) : sol trop plat, cailloux disparus à mi-distance → contraste ×1,25 → ×1,5, focale 0,75 → 0,6, période 2,8 → 2,6 ; puis variance gardée par niveau. Passe 2 (jeu réel, démonstration autonome, 1280 × 800 et 360 × 740 : attente, départ, sous 2x, entre 2x et 10x, au-delà de 10x, au-delà de 100x, chute, assis, fin de manche en 8 images ; parcours complet `npm run screenshots` : soldes justes, rien ne déborde, aucune erreur de console) : rien à reprendre sur le sol ; toutes les captures de `docs/` remplacées. **Retouches connues** : en attente sur téléphone (360 × 740) la croupe du bison est entière, à 10 % du bord gauche (l'image debout de `taureau-depart` et `startGap` règlent cela depuis V2) ; le rocher `premier-plan-2` n'est pas utilisé (écarté en V2 : bloc coupé). Rien à faire.

**Poids de l'art** : 3,34 Mo en pleine (sol 0,67 Mo, contre 0,57), 0,86 Mo en allégée (sol 0,10). **Coût d'une image** (Chromium sans tête, sans carte graphique, ± 1 ms) : 1280 × 720 pleine 4,3 à 6,2 ms en course (avant 4,6 à 6,5), attente 3,0 à 3,6 (3,2 à 3,4) ; allégée 2,4 (2,4) ; téléphone 336 × 210 à deux points 2,5 (2,9), allégé 0,65. Un `drawImage` cisaillé coûte 1,0 ms contre 0,44 pour les 13 bandes (mesure isolée), noyé dans le bruit de la scène. Préparation des plans inchangée (0,45 à 0,55 s la première fois, 30 ms ensuite).

**Non vérifié.** Aucun vrai téléphone ; Chromium seulement ; mouvement jugé sur suites d'images. **Imparfait.** Cailloux proches en disques plats ; motif qui revient toutes les 2,6 hauteurs de scène (1,4 à 2,3 s) ; scène plus large que 2,6 fois sa hauteur : seconde copie du plan à droite, avec couture ; en allégé à 1280 de large, le plan (3272 × 202) est agrandi 1,5 fois, un peu mou. Le plan préparé occupe 14 Mo de mémoire par copie en 1280 × 800 à deux points (deux copies en pleine).

## 2026-12-03 — Coordination : intégration de `j4/ines-sol` (bilan V2, sol en vraie perspective)

- Inès a rendu le bilan de la livraison V2 (retenus : course, poses, chute, départ, freinage, sol du panorama, éléments lointains, herbe, piquet ; écartés : ciel nu, nappes de nuages, rocher, ciel du panorama) et intégré `sol-texture.png` en vraie perspective (un seul `drawImage` cisaillé). Agents désormais lancés depuis Fable 5.1 (limite d'usage de Fable 5.2 atteinte le 3 décembre).
- Branche fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 2 992 réussis, 3 échecs attendus ; art 3,34 Mo / 0,86 Mo. Rendu regardé par le coordinateur sur `docs/sol-avant-apres.jpg`. Toujours pas de partie rejouée sur la pile réelle depuis le passage aux images : à faire.
- Partie rejouée par le coordinateur sur la pile réelle (`npm run play`, Chromium sans écran) avec le visuel en images : deux mises de 1 000 F encaissées à 1,20x et 1,18x, solde affiché 5 000 300 F, portefeuille simulé 5 000 300 F ; aucune erreur console.

## 2026-12-03 — Inès — J4 : finitions (`j4/ines-finitions`) : le son, le sol, le nom

**Reprise.** La session précédente, coupée par la limite d'usage, avait laissé `src/audio/` non committé : relu et **gardé** (table unique, règles séparées du moteur Web Audio, synthèse déterministe), avec quatre corrections — une erreur de type (`Float32Array`), des **clics** à la fin de chaque note coupée (vus sur les spectrogrammes des WAV : relâchement de 25 ms, puis fondu de fin sur chaque son ponctuel, essai), un souffle trop sifflant (filtré), et le galop qui ne savait pas où en était la foulée dessinée (`drawFrame` la rend maintenant, la boucle démarre dessus).

**Fait.**
1. **Son** (`src/audio/`) : coupé par défaut ; bouton « Son » (icône + état, `aria-pressed`, clavier, icône seule sur téléphone) et volume général ; choix gardé dans le stockage local sous `try/catch` ; rien avant un geste ; un choix par qualité (l'« Allégé » reste muet tant qu'on n'y a pas activé le son) ; page cachée muette. Dix sons provisoires synthétisés derrière **une** table (`catalogue.ts`) : un fichier écrit dans la table remplace le son synthétisé, sans rien toucher d'autre. **Preuves** : 57 essais (chaque événement → le bon son, une manche entière image par image donne exactement `mise acceptée, 5 tics, top, souffle, encaissement, souffle, rattrapé` ; rien avant le geste ; rien en allégé non activé ; stockage qui lève une exception ; sons finis, sans saturation, boucles sans clic, appuis du galop aux instants où les sabots se posent dans la vidéo) ; rendu hors ligne par le moteur du jeu dans Chromium sans tête : `docs/sons/*.wav` (3 à 63 Ko), regardés en forme d'onde et spectrogramme. Liste des fichiers à demander au propriétaire : README, « Le son ».
2. **Sol** : relief des cailloux pré-calculé dans la chaîne (`relief` : dômes éclairés en rasant depuis l'horizon, bord inférieur sombre, ombre courte vers la caméra ; fissures exclues par une ouverture morphologique) ; **plaques** de terre plus sombre ou poussiéreuse, sur 1,618 fois la période des cailloux (le motif ne revient plus identique) ; planche `docs/sol-retouches-avant-apres.jpg`. Art 3,34 Mo / 0,87 Mo.
3. **Nuit** : `NIGHT_GRADE` dans `src/scene/grade.ts`, `actuel` par défaut (inchangé), préréglages `sombre` et `lisible` (décor seul), essayables par `?nuit=`.
4. **Nom** : `src/brand.ts`, écrit dans l'en-tête et l'onglet par `vite.config.ts` ; valeur inchangée (« Cavale »).

**Regardé, puis corrigé.** Passe 1 (WAV) : clics de fin de note, souffle sifflant → corrigés. Passe 2 (planches du sol) : cailloux en « cratères » (bord sombre sur toute la moitié proche) → assombrissement limité au bord, ombre portée renforcée ; préparation des plans passée de 0,5 à 1,1 s à cause des plaques → calculées à demi-résolution (0,7 s). Passe 3 (jeu réel, démonstration autonome, bureau et 360 × 740, son activé : attente, départ, sous 2x, 2x–10x, au-delà de 10x et de 100x, chute, assis, manche annulée ; aucune erreur console, rien ne déborde) : réglette du volume trop large sur téléphone (cachait l'historique) → 50 px. Contrastes de l'ambre calculés : tous entre 5,7:1 et 12,5:1, rien à changer. Image en course 1280 × 720 pleine : 6,3 ms (avant 4,3 à 6,2).

**Imparfait.** Sons provisoires, jamais écoutés sur un vrai appareil (seulement en WAV) ; le galop n'est calé sur la foulée qu'à son démarrage (dérive possible sur une très longue course) ; quelques gros cailloux mal détourés gardent une encoche sombre ; Chromium sans tête se croit lent et passe en « Allégé » : la passe 3 a vu le jeu en allégé, la qualité pleine a été vue sur les planches. Sur téléphone, avec le son actif, la bande d'historique ne montre plus que deux manches.

## 2026-12-03 — Coordination : finitions d'Inès (`j4/ines-finitions`), agents passés sur Opus

- La limite d'usage Fable (5.2 puis 5.1) a coupé Inès et Seydou ; à la demande du propriétaire du produit (« utiliser opus »), les deux ont été relancés sur Opus 5.5 et ont repris leur travail non committé.
- Finitions fusionnées dans `j3/integration` : son synthétisé provisoire (coupé par défaut, bouton « Son », table unique `apps/game-client/src/audio/catalogue.ts`, écoutes dans `apps/game-client/docs/sons/`), relief des cailloux et variation du sol, réglage de nuit `NIGHT_GRADE`, nom du jeu en un seul endroit (`apps/game-client/src/brand.ts`, valeur « Cavale » inchangée). `typecheck`, `lint`, `build` réussis ; `npm test` 3 049 réussis, 3 échecs attendus.
- La vérification J4-S1 de Seydou porte sur la base d'avant ces finitions ; elle est en cours.
## 2026-12-04 — Seydou — J4-S1 : le client en images, dans Chrome, sur la pile réelle

**Fait.** Branche `j4/seydou-s1`, reprise d'une session coupée par la limite d'usage (ses fichiers non committés relus : banc `browser.ts` gardé et complété, `client-screen` corrigé — un sel d'oracle, une fenêtre restée ouverte, des sockets d'intrus comptées comme celles de la page). Je n'ai touché que `tests/`, `docs/TEST-REPORT.md` (§15, nouveau) et cette entrée. Aucun code d'un autre n'est modifié.

1. **L'écran dit ce que le serveur décide** (`client-screen.exclusive…`, Chrome sans écran, pile en processus, toutes les WebSocket de la page interceptées) : solde, gain « ≈ » avant encaissement, gain crédité, multiplicateur d'arrêt, historique, fil en direct, journal des invalidées, page d'équité — comparés aux trames, au portefeuille, à la base et à mon oracle. Dernière exécution : 15 manches, 9 mises, 24 200 F débités, 25 960 F crédités, **0 F d'écart**. La page n'a envoyé que les champs du protocole (8 trames, ni solde, ni gain, ni multiplicateur).
2. **Ce que la page ne peut pas faire** : DOM, stockage et globales récrits, 11 trames forgées, rejeu d'encaissement, mise d'un autre, mise en course, limites, 60 mises d'un coup, connexion parallèle : tout refusé, aucun franc bougé.
3. **Conditions dégradées** (`client-degraded.exclusive…`) : coupure (retour en 0,5 s, jeton neuf), rechargement (encaissable 0,6 s après), éviction par un téléphone, manche invalidée, `bet.cashed` perdu, aucune image, images 8 s en retard, onglet caché ou gelé : écran juste, 0 F d'écart ; sauf l'affichage après un gel pendant l'arrêt (EC-65).
4. **Téléphone et poids** (`tests/browser/mobile-and-weight.mjs`, contre `npm run play`) : 360 × 740 au doigt, tout atteignable, rien de coupé ; lot de production 50 Ko de code, 3,3 Mo d'images en pleine, 0,85 Mo en allégée, jouable en 0,35 à 0,47 s, 9,9 s en 3G lente ; ~3 ms de fil principal par image en pleine, ~1,5 ms en allégée, 212 à 676 Mio de mémoire de rendu (rendu logiciel : ordres de grandeur seulement).
5. **Originalité** : ni nom tiers, ni texte sur le canevas, 0 % de rouge saturé dans la course, ni courbe, ni axes, ni rayons.
6. **`npm run play`** sur mes ports : prêt en 30 s (39 s après un redémarrage de la machine), 24 contrôles sur 24, arrêt propre en 1,5 s. EC-61 et EC-62 confirmés corrigés.

**Vérifié** depuis la racine : `typecheck`, `lint`, `build` réussis ; `npm test` 140 fichiers, 2 996 réussis, 4 échecs attendus (EC-43, EC-50, EC-58, EC-66) ; `npm run test:integration` code 0 (381 réussis et 2 attendus ; seconde passe 11 fichiers, 156 réussis et 6 attendus : EC-60, EC-63, EC-64, EC-65, EC-67, EC-68 ; 1 109 s).

**Non vérifié.** Aucun vrai téléphone ni autre navigateur ; coût d'une image aux paliers hauts ; longue séance ; inspection du lot livré pour le secret du point d'arrêt (seules les trames). Par deux fois la machine a redémarré pendant la passe (PostgreSQL, Redis et `npm run play` tués sans trace) : essais refaits.

**Écarts nouveaux** (`TEST-REPORT.md` §15.7).
- **EC-64** (mineur ; Koffi, Yao) : un encaissement rejoué après sa décision n'a pas de réponse du moteur ; la passerelle dit `SERVICE_UNAVAILABLE` alors que la mise est encaissée.
- **EC-65** (moyen, affichage ; Inès) : onglet gelé pendant l'arrêt → au réveil, 0,4 s d'un multiplicateur jamais atteint (jusqu'à 10,58x pour un arrêt à 1,78x).
- **EC-66** (moyen, démonstration ; coordinateur, Inès) : sous `npm run play`, la page d'équité propose un autre sel que le moteur : toutes les manches « ✘ échec ».
- **EC-67** (moyen ; Inès) : « argent fictif · 18+ » masqué sur téléphone.
- **EC-68** (mineur ; Inès) : cibles tactiles sous 44 px sur téléphone.

**Demandes aux autres.** **Coordinateur** : EC-66 avant toute démonstration (`VITE_PUBLIC_SALT="$PUBLIC_SALT"` dans le bloc du client de `play.sh`) ; la seconde passe d'intégration dure maintenant 18 minutes. **Inès** : EC-65, EC-67, EC-68 ; mes deux fichiers se relancent seuls (`npx vitest run --config vitest.integration.exclusive.config.ts tests/src/integration/client-`). **Koffi, Yao** : EC-64. **Awa** : SPEC §10 et §9 (« < 1 Mo » : tenu par le lot de production, images à part) à mettre au niveau de la décision du 3 décembre.

**Avis.** Le jeu peut être montré : l'argent y est juste partout où je l'ai poussé. À corriger avant : EC-66. Ce qui gênerait un joueur : sur téléphone, l'absence d'avertissement et de petites cibles ; après un passage en arrière-plan, un multiplicateur fantôme d'une demi-seconde.

## 2026-12-04 — Coordination : intégration de J4-S1 (Seydou) et correction d'EC-66

- Branche `j4/seydou-s1` fusionnée. Verdict du testeur : 43 manches, écart 0 F entre l'écran, ses comptes, le portefeuille et la base ; aucune attaque depuis la page ne fait bouger un franc ; conditions dégradées justes sauf EC-65. Nouveaux écarts : EC-64 (Koffi, Yao), EC-65, EC-67, EC-68 (Inès), EC-66 (coordinateur).
- EC-66 corrigé par le coordinateur : `scripts/play.sh` passe `VITE_PUBLIC_SALT="${PUBLIC_SALT}"` au client. Essai `launcher.test.ts` basculé de `it.fails` à `it`, corps inchangé (**à confirmer par Seydou**). Vérifié sur la pile réelle dans Chromium : la page d'équité ne montre plus aucun « échec ».
- `typecheck` réussi ; `npm test` vert, échecs attendus seulement.

## 2026-12-04 — Inès — EC-65, EC-67, EC-68 et l'historique sur téléphone (`j4/ines-mobile`)

**Fait.**
1. **EC-65** (`src/state/clock.ts`) : l'écran lit `ServerClock.displayNow()`. Après un silence de la page (aucune image ni message depuis 300 ms visible, 1,5 s cachée : onglet gelé, téléphone qui suspend l'onglet), le temps affiché **reste où il était** tant qu'un message envoyé après le réveil n'a pas été lu ; une manche arrêtée entre-temps montre aussitôt son point d'arrêt. Les messages lus en retard ne tirent plus l'horloge en arrière. Le temps tenu est celui que la scène a **dessiné** (en allégé, les panneaux lisaient un cadre plus tôt). Sans aucun message, l'affichage s'arrête 3 s après la dernière heure serveur, et le modèle borne la course au maximum publié : une page évincée restée en course levait `FairnessInputError` à chaque image après ~2,5 min (vu sur la pile réelle pendant la vérification).
2. **EC-67** : sur téléphone le pied « Jeu de démonstration · argent fictif · 18+ » est une fine barre tenue en bas de l'écran (`sticky`), toujours visible, à sa place en fin de page.
3. **EC-68** : toutes les cibles tactiles du téléphone ≥ 44 × 44 px (Allégé, Son, volume, Équité, pastilles d'historique, montants rapides, ½, ×2, champs, bascule, graine révélée, lignes et champs de la page d'équité) ; pastilles et boutons gardent leur taille dessinée dans une bande transparente.
4. **Historique, son actif** : « Vérifier l'équité » devient « Équité » sur téléphone (nom complet pour les lecteurs d'écran), pastilles et volume plus étroits : 3 manches et plus au lieu de 2.

**Vérifié.** Essais unitaires de l'horloge (gel, messages en attente, onglet caché, silence, cadre dessiné) et du modèle. Démonstration autonome dans Chromium sans tête : `npm run screenshots` complet (bureau et 360 × 740 son actif, contrôles téléphone ajoutés au script) ; captures `mobile-360-*` refaites et regardées ; bureau inchangé. Gel CDP de 14 s à travers l'arrêt : avant la correction 4,18x affiché pour un arrêt à 2,60x, après aucun texte au-dessus du point d'arrêt. Pile réelle : `client-degraded` 10 réussis ; les `it.fails` **EC-65, EC-67, EC-68 passent désormais** (comptés en échec, à basculer par Seydou), EC-64 reste attendu. Racine : `typecheck`, `lint`, `build` réussis ; `npm test` 3 065 réussis, 3 échecs attendus.

**Imparfait.** Après une longue tâche (> 300 ms, ex. préparation des plans) l'affichage peut attendre le battement suivant (≤ 1 s) ; page sur téléphone 790 px de haut pour 740 (le bouton de la mise 2 demande un défilement, comme avant) ; aucun vrai téléphone.

## 2026-12-04 — Coordination : intégration de `j4/ines-mobile` (EC-65, EC-67, EC-68)

- Branche fusionnée. Les trois essais de Seydou EC-65, EC-67, EC-68 de `tests/src/integration/client-degraded.exclusive.integration.test.ts` passent : basculés de `it.fails` à `it`, corps inchangé (**à confirmer par Seydou**). `typecheck`, `lint`, `build` réussis ; `npm test` 3 065 réussis, 3 échecs attendus.
- Rejoué par le coordinateur, ce fichier donne 12 réussis, 1 attendu (EC-64) et **1 échec** : « hidden 2 s within the race, hidden across the crash, frozen 2 s within the race… » s'arrête sur « no round reaching 7,00x in 25 rounds ». C'est la précondition de l'essai (il attend une manche à 7x ou plus) qui n'est pas tenue sur la base fraîche de cette machine (deux fois de suite, même chaîne de démonstration) : pas un défaut du client constaté. **À Seydou** : rendre cette précondition indépendante du tirage (chaîne choisie, ou plus de manches).

## 2026-12-04 — Inès — La fin de manche en une seule prise : le bison rattrape et percute le coureur (`j4/ines-impact`)

Demande du propriétaire : « il manque de réalisme quand le bison rattrape le coureur et le cogne ». Nouvelle prise fournie : `art-source/v3/impact.mp4` (72 images, fond vert, les deux ensemble). Rien de changé au protocole, à l'argent, au multiplicateur, à l'interface, au décor ; au son, seul l'instant du « rattrapé ». Aucune dépendance.

**Chaîne** (`scripts/art-pipeline.py`, `IMPACT`, `process_impact`). Détourage qui garde ouverts les trous du fond (le bouchage des petits trous fermait en noir le vert entre un bras et le corps, entre ses jambes et la tête du bison : seuls les reflets, moins verts que le fond, sont bouchés). Le violet des ombres (déjà dans les pixels de la vidéo : patte arrière lointaine, combinaison) est ramené au brun sombre des boucles — un premier essai (bleu plafonné au vert) donnait une tache rouge sur la patte, écarté. Échelle : silhouettes des premières images posées sur les boucles, le bison s'y pose à 0,61, le coureur à 0,70 ; échelle commune 0,65, et tant qu'ils sont séparés (images 0 à 6) chacun part de l'échelle de sa boucle et la rejoint, autour de son point de sol côté l'autre (l'écart est gardé). Gains : bison 1,2, coureur 1,55 tant qu'il est séparé puis celui du bison ; un peu moins de rouge (la prise est plus rouge que les boucles). Ligne de sol : sabots plantés (rang 923). Pour le jeu : tables d'entrée (images 0 à 3 posées sur chaque image des deux boucles : erreur, décalage), sol survolé par la caméra de la prise image par image (sabots plantés : 59 px par image au début, nul après l'image 47), image du contact 8, repos 47. 48 images puis 4 du repos, stockées à 68 %. `coureur-chute` et `taureau-freinage` retirés (budget).

**Jeu** (`renderer.ts`, `motion.ts` : `planImpact`). À l'arrêt, le coureur court encore ; le bison finit de s'élancer s'il s'élançait (2,4 fois plus vite), puis comble l'écart sur sa boucle (0,09 à 0,4 s, foulées accélérées du sol gagné) jusqu'à la place où le bison de la prise se pose ; l'instant est choisi pour que les deux boucles soient sur des images proches des premières de la prise (moindre écart des silhouettes, un peu d'attente coûtant un peu). Puis la prise, posée sur la boucle du coureur, d'abord jouée aussi vite que le sol de la course l'exige (≤ 3 fois) puis à 1,35 fois ; le sol avance exactement du sol survolé par la caméra de la prise et s'arrête avec le bison ; la dernière image reste jusqu'à la manche suivante. Son « rattrapé » et petite secousse sur l'image du contact (`FrameReport.caught` → `AudioSnapshot.caughtShown`). Repli (prise pas encore décodée, pleine comme allégée) : l'ancienne fin sans film, poses sous la poussière ; manche annulée inchangée. Corrigé au passage : une manche arrêtée à 1,00x (jamais vue en course) était prise pour une reconnexion et sautait directement à la pose finale (`view.ts`).

**Regardé, puis corrigé.** Passe 1 (planches de la prise sur noir et clair, puis la coupe image par image) : bison 6 % plus gros à la coupe → échelles convergentes ; laine trop orangée → étalonnage ; patte violette → brun (après un essai rouge). Passe 2 (jeu réel, démonstration autonome, 1280 × 800 et 360 × 740, arrêt à 120x et à 1,00x) : à 1,00x, saut immédiat à la pose finale (voir plus haut), puis fin trop lente (encore en train de rouler quand la manche suivante s'ouvre, la manche arrêtée ne dure que 3 s) → départ du bison hâté, approche plafonnée à 0,4 s, fin de prise à 1,35 fois. Planches : `apps/game-client/docs/fin-de-manche-12-images.jpg`, `…-mobile-360.jpg`, `…-1x.jpg`, `…-mobile-360-1x.jpg` ; captures `poursuite-*` refaites.

**Poids de l'art** : 3,43 Mo en pleine (prise 0,86), 0,94 Mo en allégée (prise 0,34). Racine : `typecheck`, `lint`, `build` réussis ; `npm test` 3 066 réussis, 3 échecs attendus.

**Imparfait.** À la coupe, la pose du coureur n'est qu'approchée (aucune image de sa boucle ne ressemble à son pas dans la prise) et ses jambes ralentissent ; sa luminosité baisse un peu au contact ; une fois l'échelle commune atteinte il est 7 % plus petit que dans sa boucle. À 1,00x le bison grandit vite en chargeant depuis le lointain. Sur téléphone, soulevé, son casque passe sous la pastille « Graine révélée ». Aucun vrai téléphone ; son pas réécouté.

## 2026-12-04 — Coordination : fin de manche en une prise (`j4/ines-impact`)

- Le propriétaire a trouvé le choc peu réaliste et fait produire `impact.mp4` (bison et coureur dans le même plan : percussion, coureur soulevé, roulade, assis indemne). Inès l'a intégré à la place de la chute et du freinage filmés séparément (retirés pour tenir le budget : art 3,43 Mo / 0,94 Mo).
- Branche fusionnée dans `j3/integration`. `typecheck`, `lint`, `build` réussis ; `npm test` 3 066 réussis, 3 échecs attendus. Regardé par le coordinateur sur `apps/game-client/docs/fin-de-manche-12-images.jpg`. Pas rejoué sur la pile réelle ; jamais vu sur un vrai téléphone.

## 2026-12-04 — Coordination : « Rattrapé ! » synchronisé avec le contact

- Remarque du propriétaire : décalage entre l'impact et le « Rattrapé ! ». Le libellé s'affichait dès l'arrêt du multiplicateur, avant que le bison touche le coureur dans la prise filmée. Correction du coordinateur dans `apps/game-client/src/scene/view.ts` : le libellé attend l'image du contact (même signal que le son et la secousse) ; le multiplicateur final s'affiche toujours immédiatement. Vérifié dans la démonstration : libellé absent à 15 et 258 ms, présent à partir de 469 ms, à l'image du choc. `npm test` 3 066 réussis, 3 échecs attendus. **À relire par Inès.**

## 2026-12-04 — Inès — La musique et les sons du propriétaire (`j4/ines-musique`)

Demande du propriétaire : « la musique du jeu se trouve là, merci de l'implémenter » (17 MP3 dans `apps/game-client/art-source/audio/`, hors dépôt). Rien de changé au protocole, à l'argent, à la scène, aux images. Aucune dépendance.

**Analyse** (impossible d'écouter : ffmpeg, numpy — niveaux, silences, spectre, rythme, raccords, comparaison du son décodé). **Aucun doublon dans cette livraison** : contrairement à ce qui était annoncé, `taureau-galop-boucle` et `coureur-course-boucle` n'ont ni les mêmes octets (md5 différents) ni le même son (corrélation 0,10) ; `taureau-depart`, `taureau-freinage`, `coureur-chute` non plus (≤ 0,17). Aucun silence notable (0 à 36 ms). Musique : boucle propre de 32 battements à 60/min, très grave (91 % sous 150 Hz). Galop : creux de 12 dB entre 0,6 et 1,6 s, aucune foulée régulière. Vent et galop sautaient au raccord.

**Fait.** `scripts/sound-pipeline.py` (reproductible) : segments, mono sauf la musique, silences coupés, boucles fondues sur elles-mêmes, −16 LUFS pour tous (crête ≤ −1,5 dBFS), MP3 64 kb/s mono / 96 kb/s stéréo : **680 Kio** (budget 1,2 Mo ajouté à `npm run size`), téléchargés seulement son activé et après la première image. Table `catalogue.ts` : chaque fichier sur un événement (voir README « Le son ») — nouveaux : musique (fondu 2,5 s), tension (0 à 1x → pleine à 10x, la musique recule d'autant), pas du coureur, palier, clic, gros gain (≥ 10x OU ≥ 50 000 F, `BIG_WIN`), chute (+0,45 s après le choc), perdu (+1,3 s, seulement pour une mise perdue de la manche), départ du bison (au départ), freinage (manche annulée en course). Le choc tombe sur l'image du contact. Restent synthétisés : souffle, mise refusée, manche annulée. Mixage : niveau de chaque son dans la table, bus musique / effets, volume général, limiteur doux ; panneau « Réglages du son » (trois réglettes de 44 px) ouvert par un bouton à côté de « Son ».

**Vérifié.** Essais : chaque événement → son fichier, son bus, son instant ; rien avant le geste ; un fichier par son ; repli sur le synthétisé (absent, injoignable, illisible). Rendu hors ligne d'une manche complète (Chromium, fichiers décodés par le navigateur) : `apps/game-client/docs/sons/manche-complete.wav` (28 s, 1,2 Mo), crête −2,5 dBFS. Démonstration : 0 fichier son avant l'activation, 17 après ; panneau au bureau et en 360 × 740 (aucune cible sous 44 px, rien ne déborde, 3 manches d'historique visibles son activé), aucune erreur console. Racine : `typecheck`, `lint`, `build` réussis ; `npm test` 3 087 réussis, 3 échecs attendus ; `size` tenu.

**Imparfait.** Jamais écouté (ni sur un appareil) ; rendu en mono. Galop et pas suivent une cadence, pas les sabots ni les pieds. Musique peu audible sur un haut-parleur de téléphone. La boucle de tension (8,5 s) se répète au-delà de 10x. Le limiteur de Web Audio ajoute un léger gain de compensation (~1,7 dB).

## 2026-12-04 — Coordination : musique et sons du propriétaire (`j4/ines-musique`)

- Le propriétaire a fourni 17 fichiers audio (`Documents/game/music`). Inès les a traités (niveaux à −16 LUFS, boucles sans clic, 680 Kio chargés seulement à l'activation du son) et branchés ; panneau Général / Musique / Effets. Restent synthétisés : souffle, mise refusée, manche annulée.
- Correction du coordinateur : il avait annoncé au propriétaire deux fichiers identiques (galop et course) sur la seule foi de leur taille ; ils sont distincts (md5 et analyse d'Inès). Aucun fichier écarté.
- Branche fusionnée dans `j3/integration`. `typecheck`, `lint`, `build`, `size` réussis ; `npm test` 3 087 réussis, 3 échecs attendus. Mixage jamais écouté par personne de l'équipe : à valider à l'oreille par le propriétaire (`apps/game-client/docs/sons/manche-complete.wav`).

## 2026-12-04 — Coordination : musique dès l'ouverture, compte à rebours sonore

- Demande du propriétaire : la musique d'ambiance dès que le jeu démarre, et le compte à rebours avant le départ. Corrections du coordinateur dans `apps/game-client/src/audio/` : son ACTIF par défaut (bureau et allégé ; le joueur peut toujours le couper, choix mémorisé), la musique part au premier toucher n'importe où sur la page (les navigateurs interdisent tout son avant un geste) ; le tic sonne à chaque seconde de toute l'attente des mises (au lieu des cinq dernières). Essais audio adaptés à la nouvelle règle (`engine.test.ts`, `cues.test.ts`). Vérifié dans Chromium : bouton « Son activé » à l'ouverture, contexte audio lancé et `musique.mp3` chargé dès le premier clic. `npm test` 3 088 réussis, 3 échecs attendus. **À relire par Inès.**

## 2026-12-04 — Coordination : la musique d'ambiance seule, pour l'instant

- Demande du propriétaire : « supprimer tous les sons et musiques et garder uniquement musique-ambiance.mp3 pour l'instant ». Le coordinateur a ajouté `ACTIVE_SOUNDS` dans `apps/game-client/src/audio/catalogue.ts` (valeur : la musique seule). Les autres sons restent décrits, branchés et testés, mais ne sont ni téléchargés ni joués (aucun son synthétisé de remplacement) ; la musique ne baisse plus pendant la course. Remettre un son = ajouter son nom à cet ensemble. Les essais existants passent la liste complète ; un essai nouveau vérifie la règle par défaut. Vérifié dans Chromium : seul `musique.mp3` est téléchargé. `npm test` 3 089 réussis, 3 échecs attendus. **À relire par Inès.**
- Le même jour, à la demande du propriétaire, le son de l'impact (`crash-impact.mp3`, `caught`) est remis : `ACTIVE_SOUNDS` = musique + impact. Il tombe sur l'image du contact. Vérifié dans Chromium : seuls `musique.mp3` et `impact.mp3` sont téléchargés.
- Toujours le 4 décembre : le propriétaire fournit `depart-ding-hotesse.mp3` pour le départ après le compte à rebours. Traité par `scripts/sound-pipeline.py` en `public/sounds/depart.mp3` (à la place de `depart-manche.mp3`, inscrit dans `SKIPPED` ; `depart-ding-dong-ascenseur.mp3`, livré à côté, aussi) et activé : `ACTIVE_SOUNDS` = musique, départ, impact. Le tic du compte à rebours reste coupé. `npm test` 3 089 réussis, 3 échecs attendus.
- Toujours le 4 décembre : l'impact jugé « assez violent » par le propriétaire est adouci : aigus filtrés au-dessus de 1 800 Hz et attaque arrondie sur 35 ms (`scripts/sound-pipeline.py`), niveau dans le mélange divisé par deux (`catalogue.ts`, gain 0,5). `npm test` 3 089 réussis, 3 échecs attendus.

## 2026-12-04 — Awa — conception du back-office et de la plateforme multi-opérateurs (D-099 à D-112)

Branche `j6/awa-backoffice`. Documentation seulement : je n'ai touché que `docs/` (hors `SPEC.md`, `TEAM.md`, `TEST-REPORT.md`) et `CHANGELOG.md`. Aucun code, aucun contrat, aucune migration.

**Fait.**

1. **Décision du propriétaire du produit, inscrite** (D-099, remplace D-033) : « il faut les back-offices maintenant » ; exploitation par Bet360 **et** des opérateurs tiers ; les quatre modules dans la première version. D-033 est marquée remplacée (tableau et entrée) ; l'index des questions (en tête de ce journal) a une ligne « Back-office » dans les closes, et Q-12 y renvoie.
2. **Lecture de l'existant**, documents et code. Constat central : **le jeu est déjà en manches partagées** — un moteur, une chaîne, une manche diffusée à toutes les passerelles — et **le moteur ignore joueurs et devises** (il ne reçoit que le seuil d'encaissement d'office de chaque mise). Tout le reste est mono-opérateur : seize clés globales, `CURRENCIES = ['XOF']`, un portefeuille (une URL, une clé), un plafond par manche, un joueur nommé par son seul identifiant, aucune notion d'utilisateur humain, de suspension ni de blocage côté jeu.
3. **`docs/BACKOFFICE.md`** (nouveau) : le dossier de conception, avec une première page pour décider. Architecture multi-opérateurs (options et recommandation sur les manches, l'hébergement, les devises, l'isolation des données), rôles et droits par portée, double validation, journal d'audit chaîné, les quatre modules écran par écran plus l'administration, définitions exactes des chiffres (GGR, marge réelle et théorique, exposition, résultat en direct, journée comptable, clôture), API du back-office et API du lanceur, embarquement d'un opérateur et kit de conformité du portefeuille, sécurité, ce que l'existant couvre et ce qu'il faut changer composant par composant, ce qui n'est pas dans la V1, dix questions.
4. **`DECISIONS.md`** : D-099 à D-112. Actées pour la conception : D-100 (la conception d'abord, porte d'entrée de J6), D-101 (un joueur = opérateur + identifiant), D-105 (une base, `operator_id`, sécurité au niveau des lignes pour le back-office), D-106 à D-109 (réglages par portée avec préavis et double validation, pause et suspension, rôles et audit, définitions des chiffres). **Proposées, en attente d'une réponse** : D-102 (Q-28), D-103 (Q-29), D-104 (Q-30), D-110 pour l'authentification (Q-31), D-111 (lancement par ticket, à confirmer avec le premier tiers), D-112 (Q-37).
5. **`PLAN.md`** : jalon 6 (§8 bis), **20 tâches en 6 vagues**, plus 3 conditionnelles si plusieurs salles doivent tourner dès la V1. Awa 2, Mariam 5, Koffi 1, Yao 2, Inès 7, Seydou 3. Critères d'acceptation vérifiables par tâche ; vérification indépendante de Seydou (cloisonnement et argent à deux opérateurs, sécurité du back-office, chiffres recalculés par une seconde implémentation). **J6 après la clôture de J3 ; J5 passe après J6.** Vue d'ensemble, tableau de synthèse et §10 mis à jour.
6. `ARCHITECTURE.md` §10 (renvoi, rien n'est construit) ; `CHANGELOG.md` (entrée « Conception — jalon 6 »).

**Vérifié.** `npm ci` (les dépendances manquaient dans cette copie de travail), puis `npm test` depuis la racine, avant et après mes changements : **144 fichiers, 3 089 réussis, 3 échecs attendus, 16 à faire**, identique. Aucun essai de document du testeur n'a réagi. Je n'ai lancé ni `typecheck`, ni `lint`, ni `build`, ni `test:integration` : aucun fichier qu'ils lisent n'a changé.

**Non vérifié.** Rien de la conception n'est éprouvé par du code. En particulier : la charge d'une salle partagée par plusieurs opérateurs (J5-S4), le coût réel de la sécurité au niveau des lignes sur les lectures du back-office, et les exigences des régulateurs (je n'ai consulté aucune source réglementaire : ce sont des questions, Q-32).

**En suspens.**
- La validation du dossier par le propriétaire et ses réponses à Q-28, Q-29, Q-30, Q-31, Q-34, Q-37 : **porte d'entrée de tout J6** (D-100).
- `TEAM.md` ne connaît pas `apps/backoffice` ni `services/backoffice-api` : seul le propriétaire peut l'écrire (Q-37).
- `RUNBOOK.md` (Mariam, Koffi) dit encore « aucun back-office n'existe dans cette version (D-033) » : c'est **toujours vrai** jusqu'à la livraison de J6 ; à reprendre par ses auteurs à la clôture de J6.
- Les écarts ouverts de `TEST-REPORT.md` restent ceux du testeur ; aucun n'est touché ici. EC-21 (P-3) pèse davantage avec des tiers : chaque portefeuille d'opérateur devra y répondre (kit de conformité, J6-M5).

**Demandes aux autres.**
- **Tous** : rien à faire avant la validation du propriétaire. Lire `BACKOFFICE.md` §10 (ce qui change chez vous) et signaler au journal toute objection avant J6-A1.
- **Mariam** : relire §6 (définitions des chiffres) et §10.2 (schéma) ; ce sont des calculs d'argent, je veux ton avis avant de les figer au contrat.
- **Yao** : relire §7 et §8.3 (API du back-office, lanceur par ticket, protocole version 8).
- **Koffi** : relire §5.1 (pause) et §10.5 ; la pause dépend de Q-27.
- **Inès** : relire §5 (les écrans) ; le socle J6-I1 peut commencer contre des doublures dès J6-A1.
- **Seydou** : relire §4 et §9 pour préparer J6-S1 et J6-S2 ; dire si une règle n'est pas vérifiable telle qu'écrite.

**Questions pour le décideur produit.** Dix nouvelles, Q-28 à Q-37, chacune avec la recommandation de l'équipe (`BACKOFFICE.md` §12 et index en tête de ce journal) :
- **Q-28** manches partagées ou séparées → *partagées, dans une salle commune ; une salle séparée sur exigence d'un régulateur ou d'un contrat*.
- **Q-29** hébergement → *plateforme centrale ; installation nationale seulement sur exigence légale*.
- **Q-30** devises → *un opérateur = une devise ; XOF et XAF ; aucune conversion d'argent ; consolidation en XOF*.
- **Q-31** connexion au back-office → *comptes propres et code à usage unique pour tous ; SSO plus tard*.
- **Q-32** régulateurs, pays par pays → *obtenir d'abord le format du rapport LONACI ; réunir les exigences de chaque pays avant d'y embarquer un opérateur*.
- **Q-33** modèle commercial avec les tiers → *chaque opérateur paie ses gagnants et ses taxes ; la plateforme facture un pourcentage du GGR mensuel positif avec report des mois négatifs ; la V1 produit le relevé*.
- **Q-34** séparer Bet360 plateforme et Bet360 opérateur → *oui ; deux ou trois super-administrateurs nommés*.
- **Q-35** préavis aux opérateurs avant un changement de marge de la salle partagée → *30 jours par contrat ; 24 heures restent le minimum machine*.
- **Q-36** fil public d'une salle partagée → *tous les joueurs, pseudos masqués, sans nom d'opérateur, avec la devise*.
- **Q-37** qui construit → *Inès l'interface, Yao l'API et le lanceur ; `TEAM.md` à compléter par le propriétaire*.
Rappel : **Q-27** (arrêt volontaire du moteur) conditionne la pause du back-office ; **D-038** (limites du jeu) devient « les limites de chaque opérateur ».

## 2026-12-04 — Awa — J6-A1 : réponses du propriétaire, contrats du multi-opérateurs et du back-office

Branche `j6/awa-a1`. Dossiers touchés : `docs/` (hors `SPEC.md`, `TEAM.md`, `TEST-REPORT.md`), `CHANGELOG.md`, `packages/protocol/` (`src/shared/`, `src/internal/multi-operator/` et `src/backoffice/`, nouveaux ; `package.json` pour deux entrées ; README ; l'essai de l'entrée simulée).

**Fait.**

1. **Réponses du propriétaire inscrites** (D-113 à D-117) : dossier `BACKOFFICE.md` **validé**, construction lancée ; « pour les devises : XOF, euro, dollars » (D-114 : XOF exposant 0, EUR et USD exposant 2, montants en unités mineures, gain arrondi au centime inférieur en EUR et USD) ; consolidation par devise, consolidé seulement indicatif au taux saisi et daté (D-115) ; « oublie les exigences réglementaires » (D-116 : Q-32 retirée, exports génériques CSV seulement) ; recommandations validées en bloc (D-117 : relevé mensuel avec report des mois négatifs, deux super-administrateurs au moins, préavis de 30 jours aux opérateurs appliqué par le back-office, fil commun). Forme du contrat : D-118. Précondition « après la clôture de J3 » levée ; ce qui reste de J3 est listé dans `PLAN.md` §8 bis.
2. **Documents.** `BACKOFFICE.md` (devises, consolidation, réglementaire retiré, §6.7 relevé mensuel, §10.7) ; `PLAN.md` §8 bis réécrit (fiches J6 ajustées, tableau « Devises à centimes : ce que chaque service doit migrer », règle de migration, J6-M5 réduite au contrat 1.1, J6-K2/M6/Y3 hors V1) ; `ARCHITECTURE.md` §10 ; index des questions.
3. **J6-A1, contrats** (détail : `CHANGELOG.md`). Racine : opérateurs, salles, joueur = (opérateur, identifiant), `CURRENCIES` = XOF, EUR, USD avec leurs exposants, montants en unités mineures avec leur devise, `parseDecimalAmount`, portée des seize clés, configurations de salle et d'opérateur, plages autorisées, codes et alertes **réservés**. Entrée `@shivala/protocol/multi-operator` : contrats internes multi-opérateurs sous les mêmes noms que les mono-opérateurs (`/internal/v2`, `roomId` partout, pause et reprise, lanceur, `/ops/v2`, noms Redis par salle). Entrée `@shivala/protocol/backoffice` : rôles, droits (`BACKOFFICE_ACTIONS`, `mayPerform`, `mayApprove`), 47 routes `/bo/v1` avec schémas et exemples, erreurs, relevé mensuel, consolidé indicatif, journal d'audit chaîné.

**Vérifié.** Depuis la racine, après le dernier commit de code : `npm run typecheck` 0, `npm run lint` 0, `npm run build` 0, `npm test` 0 — **150 fichiers, 3 254 réussis, 3 échecs attendus, 16 à faire** (au début de la conception : 144 fichiers, 3 089). **Aucun essai du testeur n'échoue** : j'ai gardé hors des catalogues vivants ce qui aurait cassé ses listes figées (`ERROR_CODES`, vingt alertes) et le client de jeu (`ERROR_LABELS` exhaustif). Un essai à moi (`internal/simulated/platform.test.ts`, liste des entrées du paquet) mis à jour pour les deux entrées nouvelles. Je n'ai pas lancé `npm run test:integration` : aucun service ni migration ne change.

**Non vérifié.** Rien n'est encore mis en œuvre : les contrats ne sont éprouvés que par leurs essais et leurs exemples. Le coût réel des montants à centimes dans le service de mises (produits en `BigInt`) se verra en J6-M3.

**En suspens.**
- **Q-38** (nouvelle) : le kit de conformité du portefeuille, retiré comme demandé avec le réglementaire, n'était pas réglementaire (D-116).
- Q-27 (pause en fin de manche, provisoire), R-8 (format du pseudo masqué), `TEAM.md` (deux dossiers nouveaux, à écrire par le propriétaire).
- Codes réservés à faire entrer dans les catalogues vivants par un commit d'Awa, avec la tâche qui les lève (`GAME_SUSPENDED` et `PLAYER_EXCLUDED` avec J6-Y1 et J6-I7).
- Ma relecture de la version 7 du protocole, à faire avec la version 8 (J6-Y1).

**Demandes aux autres (vague 1, prête à lancer).**
- **Mariam — J6-M1** (schéma, `db/`) et **J6-M2** (connecteur multi-portefeuilles, `demo-xof` et `demo-eur`) : après J3-M2 si possible ; lire le tableau « Devises à centimes ».
- **Koffi — J6-K1** (salle, configuration de salle, pause et reprise ; noms Redis `roomRedisKeys`).
- **Yao — J6-Y1** (passerelle, protocole 8 avec moi, lanceur) ; puis J6-Y2.
- **Inès — J6-I1** (socle de `apps/backoffice` contre des doublures tirées de `BACKOFFICE_API` et `BACKOFFICE_EXAMPLES`).
- **Seydou** — rien à reprendre dans `tests/src/contracts/` aujourd'hui. Pour J6-S1 : les noms Redis et constructeurs de clés de l'entrée `multi-operator` échappent à la liste figée de `secrecy.test.ts`, qui ne lit que la racine (D-118) ; à relire. À J6-M5 : `wallet-contract.test.ts` exige que `session/validate` refuse EUR ; il faudra le reprendre quand le contrat 1.1 l'acceptera.

**Questions pour le décideur produit.** **Q-38** — voulait-il retirer aussi le kit de conformité technique du portefeuille d'un opérateur (essai de signature, d'idempotence, du débit tardif P-3), ou seulement le réglementaire ? *Recommandation : le garder, sous le nom « recette technique du portefeuille », dès qu'un premier opérateur tiers est en vue.*

## 2026-12-05 — Coordination : J6-A1 intégré, TEAM.md complété, vague 1 lancée

- `j6/awa-a1` fusionnée (D-113 à D-118) ; `typecheck`, `lint`, `build` réussis ; `npm test` 3 254 réussis, 3 échecs attendus.
- `docs/TEAM.md` complété par le coordinateur (Q-37) : `services/backoffice-api/` à Yao, `apps/backoffice/` à Inès.
- Q-38 tranchée par le coordinateur, question purement technique : la recette technique du portefeuille d'un opérateur tiers (signature, idempotence, débit tardif) est GARDÉE sous ce nom ; elle n'est pas une exigence réglementaire. À confirmer par le propriétaire.
- Vague 1 lancée en parallèle : Mariam (J6-M1 puis J6-M2), Koffi (J6-K1), Yao (J6-Y1), Inès (J6-I1).

## 2026-12-05 — Inès — J6-I1 : socle de l'application du back-office (`j6/ines-i1`)

Dossiers touchés : `apps/backoffice/` (nouveau) ; à la racine, **seulement** `package.json` (ajout de `apps/backoffice` à `workspaces`, rien d'autre) et `package-lock.json` (le lien du nouvel espace de travail ; aucun paquet téléchargé). Les commandes de la racine (`typecheck`, `lint`, `build`, `test`) couvraient déjà tout espace de travail : l'application y entre sans autre changement.

**Fait (fiche J6-I1, critère par critère).**
- **Connexion et second facteur** : mot de passe puis code à usage unique (ou code de secours), contrôles avant envoi, messages en français, verrouillage après cinq échecs simulé ; rien de saisi n'est gardé.
- **Navigation selon les droits** : quatre modules et administration, chaque écran lié à ses actions du contrat ; menu filtré par `mayPerform` pour la portée choisie ; un écran ouvert par son adresse sans le droit dit « Accès refusé ».
- **Choix de l'opérateur** : liste « Tous les opérateurs » + opérateurs pour la plateforme ; portée fixée, sans choix, pour un utilisateur d'opérateur.
- **Tableaux paginés** : pagination par curseur (pile des curseurs), premier tableau : opérateurs (E1) ; empilé en fiches sous 640 px.
- **Montants par devise** : « 5 000 F CFA », « 12,34 € », « 3,00 $ » selon `CURRENCY_EXPONENTS` (par `formatMinorUnits`) ; saisie par `parseDecimalAmount` ; **une saisie XOF avec des centimes est refusée avant envoi**, et toute entrée hors contrat n'est jamais envoyée (le client contrôle params, requête et corps par les schémas stricts de `BACKOFFICE_API`).
- **Aucune donnée en dur** : tout ce qui s'affiche vient de l'API ; la doublure répond aux **47 routes** depuis `BACKOFFICE_EXAMPLES` (et une copie pour `demo-xof`, avec la configuration de `TEST_OPERATOR_GAME_CONFIGS`), contrôle les droits comme le serveur (403 hors portée), trois scénarios (normal, vide, panne) ; chaque réponse de la doublure, pour chaque compte, passe le schéma de sa route.
- **Aucun secret dans le navigateur** hors du cookie de session : la valeur anti-falsification reste en mémoire ; essai qui interdit stockage, cookies, `innerHTML`, `fetch` hors du transport HTTP, et toute ressource d'une autre origine.
- Tableau de bord A1 (cadre : par opérateur, dans sa devise, exposition sur plafond, résultat, pire cas, GGR provisoire), états vide et d'erreur ; accessibilité (lien d'évitement, focus sur le titre, menu au clavier, contraste ≥ 4,5:1 vérifié depuis la feuille de style) ; budget de taille dans `build`.

**Choix techniques.** Pas de cadre d'interface : TypeScript et un assistant DOM de 30 lignes, comme le client de jeu (aucune dépendance nouvelle ; texte jamais interprété comme du balisage ; compatible avec une politique de sécurité du contenu stricte). Dépendances : `@shivala/protocol`, `valibot` (déjà au dépôt, MIT) ; `vite` et `playwright-core` en développement (déjà au dépôt).

**Vérifié.** Depuis la racine : `npm run typecheck` 0, `npm run lint` 0, `npm run build` 0 (premier chargement 112 788 o, limite 200 000 ; construction 118 524 o, limite 300 000), `npm test` 0 — **159 fichiers, 3 347 réussis (3 254 + 93 du back-office), 3 échecs attendus, 16 à faire**. Une première exécution a vu un essai du client de jeu (`renderer.test.ts`) dépasser 5 s sous la charge de la machine partagée ; il passe seul et à la seconde exécution complète. Vérification visuelle : application lancée sur 5473, Chromium sans tête, 1440×900 et 390×844, cinq comptes ; deux passes regard → correction (montant et « F CFA » sur une ligne, déconnexion dans le menu sur téléphone, tableaux en fiches, anneau de focus des titres, titre distinct pour l'accès refusé). Le script vérifie aussi : aucune page plus large que l'écran, aucune erreur de console, aucune requête vers une autre origine. Captures : `apps/backoffice/docs/`.

**Non vérifié.** Rien face à l'API réelle (J6-Y2 n'existe pas) ; pas de lecteur d'écran réel (structure et attributs seulement) ; le flux SSE du direct (J6-I2).

**En suspens.**
- Avec **Yao (J6-Y2)** : le nom de l'en-tête anti-falsification (le contrat ne le nomme pas ; j'ai pris `X-CSRF-Token`) et l'encodage des requêtes `GET` (une clé par champ non nul, tableaux répétés) ; `src/api/http.ts` est écrit et testé, pas utilisé.
- Avec **Awa** : le contrat type ses routes en `GenericSchema` ; l'application retrouve les types de ses réponses par les mêmes schémas du contrat (essai qui vérifie que chaque exemple passe les deux). Un `BACKOFFICE_API` qui garderait le type de chaque schéma éviterait ce double.
- Les écrans des tâches J6-I2 à J6-I6 annoncent leur tâche ; aucun contenu inventé.

**Demandes aux autres.** Yao : confirmer ou corriger les deux points ci-dessus avant de brancher J6-I2. Seydou (J6-S2) : `src/ui/hygiene.test.ts` liste les règles du navigateur tenues par l'application.

## 2026-12-05 — Coordination : J6-I1 intégré

- Fusion de `j6/ines-i1` (socle `apps/backoffice`, doublure des 47 routes, 93 nouveaux tests). typecheck, lint, build verts ; `npm test` 3 346 réussis, 3 échecs attendus, 1 dépassement de délai.
- Ce dépassement : `renderer.test.ts` (« ends a round in one take »), 5 s dépassées sur une machine à 2 processeurs chargée à 14 par trois agents en parallèle ; le code n'est pas touché par J6-I1. Pour Seydou : envisager un délai propre à ce test.
- À trancher entre Yao et Inès : nom de l'en-tête anti-falsification (`X-CSRF-Token` provisoire) et encodage des `GET`. Pour Awa : les types de réponse ne sont pas exportés par le contrat.
## 2026-12-05 — Koffi — J6-K1 : salle, configuration de salle, pause et reprise (`j6/koffi-k1`)

Dossier touché : `services/engine/` seulement (et cette entrée). Aucun contrat modifié.

**Fait (fiche J6-K1).**
1. **La salle** (`src/room.ts`). Deux contrats, un moteur, le temps que les services migrent (D-118) : **mono-opérateur, par défaut, inchangé** (noms globaux, contrats de la racine, `npm run play` intact) ; **salle**, activée par `ENGINE_ROOM_ID=main` : noms `shivala:room:main:…` (`roomRedisKeys`, `roomRedisStreams`, `roomPubSubChannels`), contrats de `@shivala/protocol/multi-operator`, `roomId` dans chaque événement, l'état public, la diffusion, les journaux de démarrage et `engine_metrics` ; une entrée d'une autre salle est refusée. Le moteur ne lit plus que la **configuration de salle** (`bets.room_config_published`, clé `roomConfig`) ; `engine.round_opened.config` = configuration de salle ; `publicConfig` réduite à `growthRatePerMs`. Une mise appartient au couple (opérateur, joueur) ; `engine.cashout_decided` porte `operatorId`, un refus d'encaissement va au (opérateur, joueur). Argent : rien à migrer (`amount` opaque, `forcedCashoutCents` reçu).
2. **Pause et reprise** (D-107 ; **la pause « en fin de manche » est provisoire tant que Q-27 n'est pas tranchée** ; `ENGINE_STOP_MODE` et son défaut `immediate` ne changent pas). `ops.room_pause_requested` → état `PAUSE_REQUESTED` aussitôt ; la manche en cours va au bout exactement comme sans pause ; à son règlement, `PAUSED` : plus aucune manche, aucune graine tirée, aucune sortie. `ops.room_resume_requested` → `OPEN` et la manche suivante s'ouvre aussitôt à l'indice suivant (avant la fin de la manche, la reprise annule la pause). Un seul effet par `requestId`. L'état (`RoomPlayState` : salle, état, instant, requête, auteur ; **ni graine ni point d'arrêt**) est écrit dans `roomRedisKeys(salle).playState` par le script d'écriture, sous condition d'époque (opération `P`). **Reprise après panne inchangée** ; le successeur relit l'état : salle en pause → démarre en pause sans tirer de graine ; pause demandée → traite la manche laissée (invalidée comme avant), puis se met en pause ; état illisible → refus (`PLAY_STATE_INVALID`).
3. README du moteur : section « Salle, pause et reprise », variable `ENGINE_ROOM_ID`, mesures `roomId` et `playState`.

**Vérifié.** Essais nouveaux : `round-machine.pause.test.ts` (horloge simulée : pause pendant `BETTING` et `RUNNING`, rien après, aucune graine ; reprise à l'indice suivant ; pause rejouée deux fois, et relue après la reprise → un seul effet ; pause puis panne → le secours reste en pause ; secret de l'état « en pause » ; **10 000 manches en salle avec une centaine de pauses** : états dans l'ordre, indices sans trou) ; `room.test.ts` ; `redis/engine-room.integration.test.ts` (Redis réel : pause, panne, successeur en pause, reprise, aucun nom global écrit). Les 10 000 manches de l'essai d'ordre des états existant passent (contrat par défaut). Essais du moteur mis à jour (mes listes) : membres publics (`playState`), champs de `status` (`roomId`, `playState`), exports, champs de `engine_metrics`. Racine : `typecheck`, `lint`, `build` réussis ; `npm test` **3 282 réussis, 3 échecs attendus, 16 à faire** (départ : 3 254) ; `npm run test:integration` (PostgreSQL 5441, Redis 6381) **vert en entier** : passe parallèle 382 réussis, 2 échecs attendus ; passe exclusive 161 réussis, 3 échecs attendus. Un premier passage, machine très chargée (charge ~12), avait vu tomber `real-engine.integration.test.ts` (temps réel, `BETTING_CLOSED`) et `renderer.test.ts` du client (délai de 5 s) : verts seuls et au passage suivant. Aucun essai de `tests/` modifié ni cassé.

**Non vérifié.** Le contrat de salle n'a tourné qu'avec des doublures : ni le service de mises ni la passerelle ne lisent encore les noms de la salle. Charge d'une salle partagée : J5-S4.

**Imparfait.** Les `requestId` appliqués sont gardés en mémoire (10 000) ; après une bascule, seul celui de l'état courant est connu : une commande ancienne **réécrite** par l'API après une bascule aurait un effet. `round.betting` d'une salle est vérifié dans `room.ts` champ par champ (aucun schéma au contrat).

**Demandes aux autres.**
- **Awa (contrat)** : (1) mettre au contrat (protocole 8, avec Yao) le `round.betting` d'une salle avec `roomPublicConfigSchema` — aujourd'hui vérifié localement (`validateRoomEngineMessage`) ; (2) un message de diffusion du changement d'état de la salle (proposé : `room.play_state` avec `RoomPlayState` sans `requestedBy`), sans quoi la passerelle doit relire la clé ; (3) Seydou, J6-S1 : la clé `playState` échappe à la liste figée de `secrecy.test.ts`.
- **Mariam (J6-M3)** : publier `bets.room_config_published` sur `roomRedisStreams('main').betsEvents` et la clé `roomConfig` ; lire les événements de la salle (`operatorId` dans `engine.cashout_decided`, `config` de salle dans `engine.round_opened`) ; `bets.round_closed` avec `roomId`. En pause, aucune manche : refuser les mises avant (état de la salle) plutôt que d'attendre `ROUND_NOT_FOUND`.
- **Yao (J6-Y1, J6-Y2)** : diffusion sur `roomPubSubChannels('main').broadcast` ; audience `PLAYER` avec `operatorId` ; l'API du back-office écrit `ops.room_pause_requested` / `ops.room_resume_requested` sur `roomRedisStreams(salle).engineCommands`, un `requestId` neuf par action et jamais réémis une fois appliqué ; la réponse `roomPlayStateSchema` se lit dans la clé `playState`.
- **Inès** : trois états, `OPEN`, `PAUSE_REQUESTED` (jusqu'à la fin de la manche en cours, quelques secondes à quelques minutes), `PAUSED`.
- **Coordinateur** : le jour de l'intégration de J6-M3 et J6-Y1, lancer le moteur avec `ENGINE_ROOM_ID=main` (et données de développement effacées), puis en faire le défaut à J6-A2.
- **Koffi / Mariam** : `RUNBOOK.md` (« aucun back-office ») à reprendre à la clôture de J6.

**Questions pour le décideur produit.** Aucune nouvelle. **Q-27 reste ouverte** : la pause du back-office suit sa recommandation (fin de manche), marquée provisoire ; l'arrêt du processus reste un réglage, défaut inchangé.

## 2026-12-05 — Coordination : J6-K1 intégré

- Fusion de `j6/koffi-k1` (salle partagée, pause et reprise du jeu). typecheck, lint, build verts ; `npm test` 3 375 réussis, 3 échecs attendus (le dépassement de délai de `renderer.test.ts` noté plus haut ne s'est pas reproduit, machine moins chargée).
- Le mode salle reste inactif tant que `ENGINE_ROOM_ID` n'est pas posé : à activer dans `npm run play` après l'intégration de J6-M3 et J6-Y1. `test:integration` complet sera relancé à la fin de la vague 1.
- Pause provisoire « en fin de manche » tant que Q-27 n'est pas tranchée. Pour Awa : `round.betting` d'une salle et un message de changement d'état de salle à mettre au contrat.
## 2026-12-05 — Mariam — J6-M1 et J6-M2 : schéma multi-opérateurs, cloisonnement par la base, un portefeuille par opérateur

Branche `j6/mariam-m1`. Dossiers touchés : `db/`, `services/wallet-connector/`, `services/bets/` (deux lignes de lecture de la configuration et un essai de miroir), cette entrée.

**Fait — J6-M1 (`db/`, migrations `0012` et `0013`, aucune ancienne modifiée).**
1. **Opérateurs et salles** : `rooms` (`main`), `operators` (devise XOF/EUR/USD, fuseau et salle fixés à la création, statut DRAFT → TEST → LIVE → CLOSED), plages autorisées et pourcentage de la plateforme (ajout seul, datés), portefeuilles par environnement et **références** de clés (jamais un secret ; deux clés valides au plus par usage ; une empreinte n'est jamais partagée entre opérateurs) ; `rounds.room_id`, indice de chaîne unique par salle.
2. **Argent** : `operator_id` et `currency` obligatoires et immuables sur `bets`, `wallet_tx`, `round_exposure`, `refused_credits`, `refused_credit_payouts` ; **la devise d'une ligne est celle de son opérateur** (déclencheur : une mise EUR d'un opérateur XOF est refusée, `bets_currency_of_operator`) ; montants `BIGINT` d'unités mineures, aucune colonne `NUMERIC` ni flottante ; un emplacement par (manche, opérateur, joueur, emplacement) ; **un compteur d'exposition par (manche, opérateur)**, ouvert à la première mise de l'opérateur avec son `maxRoundExposure` en vigueur à l'ouverture de la manche (même contrainte, même arbitre, D-061) ; `players` tenu par la base.
3. **Configuration par portée** : `game_config.room_id` ou `operator_id` (exactement un, selon `GAME_CONFIG_KEY_SCOPES`) ; préavis de 24 h, « première ligne » et quatre changements en attente **par (portée, clé)** ; devise d'opérateur immuable.
4. **Back-office** : état du jeu (pause de salle, suspension d'opérateur), blocages (déblocage seulement avec la demande `PLAYER_UNBLOCK` validée de ce joueur), notes ; demandes à deux personnes et décision unique (la base refuse que l'auteur valide ou refuse sa propre demande, et toute décision après 72 h hormis l'expiration) ; utilisateurs (mot de passe haché scrypt, second facteur **chiffré** : chiffré + référence de clé), rôles avec portée, codes de secours et sessions hachés, deux super-administrateurs actifs au moins dès qu'il y en a deux ; taux (texte décimal, datés), journées closes, ajustements, relevés mensuels (égalités de D-117 imposées), exports.
5. **`audit_log` enrichi et chaîné** : opérateur, utilisateur et portée, objet, avant/après, motif, requête, adresse ; `sequence`, `previous_hash`, `hash` calculés par la base (l'appelant ne choisit rien) ; `audit_log_verify_chain(de, à)` donne la première séquence rompue ; recopie TypeScript du calcul (`auditLineHash`) pour une vérification indépendante.
6. **Rôle `shivala_backoffice` et sécurité au niveau des lignes** sur les 30 tables et vues d'opérateur : chaque transaction fixe `set_config('shivala.scope_operator_ids', '<op>[,<op>…]' | '*', true)` (`SET_BACKOFFICE_SCOPE_SQL`) ; sans portée ou mal formée : aucune ligne d'opérateur. Le rôle n'écrit que ses tables, jamais `bets`, `wallet_tx`, `rounds`, `game_config`, ne lit ni `rounds.config` ni le registre du moteur ni les hachés de mot de passe (deux fonctions `backoffice_user_credentials…` pour l'authentification). Les services voient tout, comme avant.
7. **Migration des données existantes, sans perte** : toutes les lignes d'avant J6 vont à l'opérateur de démonstration `demo-xof` (XOF, créé par `0012`), les manches à `main`, les seize clés se répartissent entre `main` et `demo-xof`, les lignes d'audit sont chaînées dans leur ordre. **Transition (D-118)** pour que l'existant tourne tel quel : `bets.operator_id` vaut par défaut l'opérateur hérité (`shivala_legacy_operator_id()`), les autres tables d'argent prennent l'opérateur de leur mise, une ligne de configuration sans portée prend celle de sa clé, une manche de configuration mono-opérateur (avec `maxRoundExposure`) ouvre le compteur de `demo-xof` comme avant ; `GAME_CONFIG_ROWS_SQL` et `findNoticeBoundValuesAt` (service de mises) ne lisent que `main` et `demo-xof`. `seed:demo` installe en plus `demo-eur` (limites en centimes de `TEST_OPERATOR_GAME_CONFIGS`).

**Fait — J6-M2 (`services/wallet-connector/`).**
1. **Contrat portefeuille `1.1.0-draft.1`** dans le connecteur (`schemas-v1-1.ts`, `WALLET_CALLS_V1_1`) : montants en unités mineures, `currency` obligatoire dans les mouvements et **répétée par chaque réponse `OK`** (vérifiée comme `txId`) ; `session/validate` et `balance` répondent la devise du compte. Le contrat 1.0 et `HttpWalletClient` sont inchangés (même transport signé, extrait en `WalletHttpTransport`).
2. **`createOperatorWallets`** : un client signé par opérateur (URL, clé, délais, connexions, mesures par opérateur), choisi par `operatorId` ; aucun appel sans opérateur ; mouvement dans une autre devise refusé avant envoi ; session dans une autre devise refusée (`CURRENCY_MISMATCH`) ; refus de démarrer hors développement si un opérateur actif n'a pas sa clé, partage un identifiant ou un secret, ou porte un secret de développement ; lecture par l'environnement (`WALLET_OPERATORS`, `WALLET_<OP>_*`).
3. **Plateforme simulée à deux opérateurs** : `demo-xof` (Jon Do, 5 000 000 F) et `demo-eur` (Jane Doe, `sim-jane-doe`, 5 000,00 € = `500000`), chacun sur son serveur, portefeuille 1.1 en unités mineures, jeton opaque (`POST /sim/session`), **lanceur simulé** (`POST /sim/launch` : jeton, puis `POST /operator/v1/launch` signé avec la clé de lanceur de l'opérateur, en-têtes `x-operator-*`, `buildOperatorSigningText`) ; `npm run simulator:operators`. Garde-fous de D-097 inchangés.

**Vérifié.**
- Essais nouveaux : `db/src/multi-operator.integration.test.ts` (26), `multi-operator-migration.integration.test.ts` (5), `audit-chain.test.ts` (4), `services/bets/src/schema-mirror-multi-operator.test.ts` (12, miroir des listes de la base contre les contrats de J6-A1), `services/wallet-connector/src/operator-wallets.test.ts` (16).
- Critères de J6-M1 : sous `shivala_backoffice` avec la portée de A, **aucune ligne de B par aucune des relations que le rôle peut lire** (liste tirée des droits de la base, chaque table d'opérateur garnie de lignes de B), même par des requêtes écrites pour B ; refus `42501` pour écrire `bets`, `wallet_tx`, `rounds`, `game_config`, supprimer, tronquer, désactiver ou remplacer une politique, prendre un autre rôle, `row_security = off` ; deux mises de A (XOF) et B (EUR) au bord de leur plafond, transactions ouvertes en même temps, puis dix mises simultanées : chaque plafond tient seul ; mise EUR en devise XOF refusée ; `maxBet` de A à 23 h 59 min 59 s refusé, à 24 h accepté, B intact ; cinquième changement en attente de (A, `maxBet`) refusé, B garde les siens ; une ligne d'audit modifiée par un super-utilisateur (déclencheurs coupés), supprimée, ou réécrite avec sa propre empreinte : la vérification donne la séquence rompue (base et TypeScript d'accord).
- Critères de J6-M2 : un débit de A part vers l'URL de A signé de la clé de A (signature vérifiée, celle de B échoue), B ne reçoit rien ; la réponse de B à une requête de A (autre `txId`, ou autre devise) est illisible, alerte immédiate ; un débit de 1 (0,01 €) passe et se retrouve au centime dans le solde simulé ; une session `demo-eur` à laquelle le portefeuille répond `XOF` est refusée ; pendant que cinq appels à A pendent (A limité à une connexion), vingt appels à B répondent en moins de 1,5 s ; les 275 essais existants du connecteur passent.
- Depuis la racine, après le dernier commit de code : `npm run typecheck` 0, `npm run lint` 0, `npm run build` 0. `npm test` : 153 fichiers, **3 285 réussis**, 3 échecs attendus, 16 à faire, **1 échec** hors de mes dossiers : `apps/game-client/src/scene/renderer.test.ts` « ends a round in one take… » dépasse son délai de 5 s quand toute la suite tourne (3,8 s seul ; il passe seul, et a passé dans une exécution précédente) — à regarder par Inès. Aucun essai du testeur ne tombe (`wallet-contract.test.ts` gèle `WALLET_ECHOED_FIELDS` : la liste 1.0 est restée telle quelle, celle de 1.1 est à part). `npm run test:integration` en entier sur PostgreSQL 16 (port 5442) et Redis (6382) : **vert**, passe parallèle 40 fichiers, 412 réussis + 2 échecs attendus ; passe exclusive 11 fichiers, 161 réussis + 3 échecs attendus. Une exécution précédente avait deux échecs : `seed:demo` qui installait aussi `demo-eur` (corrigé : commande à part, `seed:demo-operators`) et un essai à délai du moteur sur Redis (passé seul et à l'exécution suivante).

**Non vérifié.** La suite d'intégration **trois** fois de suite (EC-55) : faite une fois verte en entier (et les essais de `db/` et du service de mises plusieurs fois) ; la machine est partagée par quatre agents et des essais à délai d'autres dossiers expirent parfois sous la charge. Le lanceur simulé n'est éprouvé que contre une doublure : la route réelle est celle de Yao (J6-Y1).

**En suspens.**
- Les défauts de transition (opérateur hérité, portée par défaut, compteur ouvert à l'insertion d'une manche mono-opérateur) tombent quand le service de mises nomme l'opérateur (J6-M3), par une migration nouvelle.
- Les lignes d'audit écrites par le service de mises (`appendAuditLog`) n'ont pas encore d'`operator_id` : seule la plateforme les voit ; J6-M3 le renseignera.
- `docs/WALLET-API.md` 1.1 (J6-M5) : écrire la répétition de `currency` dans la réponse `OK` et le refus `INVALID_REQUEST` d'un mouvement dans une autre devise, que le connecteur et le portefeuille simulé font déjà.

**Demandes aux autres.**
- **Awa (contrat, je n'ai rien changé)** : (1) `@shivala/protocol/simulated` ne connaît que XOF (`demoAccountSchema`, revendications du jeton simulé) : les opérateurs simulés de J6-M2 remettent donc un jeton **opaque** (chemin du lanceur, D-111) et ne passent pas par le jeton `shsim1` de la version 7 ; à trancher : étendre ce contrat à `operatorCurrencySchema` et `operatorId`, ou réserver le jeton signé au protocole 7. (2) La forme de la portée du back-office (`shivala.scope_operator_ids` : identifiants séparés par des virgules, `*` pour la plateforme) mériterait une constante dans `@shivala/protocol/backoffice` ; elle est aujourd'hui dans `@shivala/db` (`DB_BACKOFFICE_SCOPE_SETTING`, `DB_PLATFORM_SCOPE`, `backofficeScopeSettingValue`). (3) Confirmer que la signature d'un appel d'opérateur porte le préfixe `v1=` comme les appels internes (le lanceur simulé l'envoie ainsi).
- **Yao (J6-Y1, J6-Y2)** : chaque transaction sous `shivala_backoffice` commence par `SET_BACKOFFICE_SCOPE_SQL` ; `SELECT *` sur `backoffice_users` et `rounds` est refusé (colonnes accordées une à une) ; l'authentification lit `backoffice_user_credentials(email)` et `…_by_id(id)` ; une ligne d'audit s'écrit sans `sequence` ni empreinte (la base les pose) ; vérification : `AUDIT_CHAIN_CHECK_SQL`. Pour le lanceur : `createOperatorWallets(...).validateSession(operatorId, { token })` rend `CURRENCY_MISMATCH` quand le portefeuille répond une autre devise ; les opérateurs simulés appellent `OPERATOR_LAUNCHER_URL`.
- **Koffi (J6-K1)** : une manche dont la configuration ne porte plus `maxRoundExposure` (configuration de salle) est acceptée ; aucun compteur n'est ouvert à sa création ; `rounds.room_id` vaut `main` par défaut ; l'indice de chaîne est unique par salle (même nom de contrainte).
- **Seydou** : aucun essai de `tests/` modifié ; `secrecy` parcourt désormais 37 tables ; pour J6-S1 : `multi-operator.integration.test.ts` montre la méthode (liste des relations tirée de `information_schema`), à reprendre par la vraie porte.
- **Inès** : rien.

## 2026-12-05 — Coordination : J6-M1 et J6-M2 intégrés

- Fusion de `j6/mariam-m1` (schéma multi-opérateurs, migrations 0012-0013, cloisonnement par la base, connecteur multi-portefeuilles, plateforme simulée `demo-xof` + `demo-eur`). typecheck, lint, build verts ; `npm test` 3 407 réussis, 3 échecs attendus.
- `test:integration` complet sur J6-K1 + J6-M1/M2 réunis, machine calme : 413 réussis (2 échecs attendus) puis passe exclusive 161 réussis (3 échecs attendus). Un passage vert ; EC-55 (trois de suite) reste à faire par Seydou.
- `seed:demo` est renommé `seed:demo-operators` : vérifier `scripts/play.sh` à l'intégration de J6-Y1.
## 2026-12-05 — Yao — J6-Y1 : passerelle multi-opérateurs, protocole version 8, lanceur des opérateurs (`j6/yao-y1`)

Dossiers touchés : `packages/protocol/src/client/` (dont `v8/`, nouveau), `services/gateway/`, `docs/PROTOCOL.md` (§3.7, §9), cette entrée. `services/backoffice-api/` n'est pas commencé (J6-Y2).

**Fait.**

1. **Protocole version 8**, à côté de la version 7 (même principe que D-118) : espace de noms `protocolV8` de `@shivala/protocol` ; la racine reste à 7 (`PROTOCOL_VERSION = 7`), celle du client de jeu jusqu'à J6-I7. `PROTOCOL.md` §3.7 (tableau des changements) et §9 (message par message, exemples marqués `json v8`, validés par `npm test`).
2. **Passerelle multi-opérateurs.** Un joueur est (opérateur, identifiant) : titulaire, clé (`shivala:session:player:<op>:<joueur>`) et signal de l'entrée `multi-operator` ; un portefeuille et un vérificateur de jeton **par opérateur** ; chaque `state.sync` porte la devise, l'exposant, la configuration publique et l'état du jeu **de l'opérateur du joueur** ; diffusion par audience `ALL` / `OPERATOR` / `PLAYER` ; `game.state` (suspension, exclusion, pause ; audience contrôlée contre la portée) ; refus anticipés `GAME_SUSPENDED` et `PLAYER_EXCLUDED` sans appel au service de mises ; connexions comptées par opérateur et par version (`measures()`).
3. **Lanceur** `POST /operator/v1/launch` (même port que la WebSocket) : signature `x-operator-*` vérifiée dans l'ordre de D-093 (en-têtes et clé, signature en temps constant, ±30 s, nonce), `operatorId` = celui de la clé, jeton validé par le portefeuille de cet opérateur, ticket de 256 bits, 60 s, à usage unique, dans le **fragment** de l'URL (`https://<jeu>/?operator=<id>#ticket=<ticket>`). Redis n'en garde que l'empreinte SHA-256 avec la session vérifiée (`GETDEL` à la première présentation).
4. **Transition, rien de cassé.** La passerelle parle 7 et 8 : une session de version 7 est une session de l'opérateur par défaut (`GATEWAY_DEFAULT_OPERATOR_ID` : `demo-xof` en développement, `bet360-ci` ailleurs), en XOF, servie par `toVersion7`. Elle sert aussi les deux générations de voisins : moteur mono-opérateur (noms globaux) ou de salle (`shivala:room:main:…`, lu d'abord), service de mises `/internal/v1/` (par défaut, `legacyBetsApi`) ou `/internal/v2/` (`BETS_INTERNAL_API_VERSION=v2`). Jon Do, `npm run play` et le banc du testeur tournent sans changement de leur côté.

**Ce qui change de la version 7 à la version 8 (pour J6-I7).**
- `session.open` : `{ type, protocolVersion: 8, operatorId, credential }`, `credential` = `{ kind: 'TICKET', ticket }` (43 caractères base64url, lu dans le fragment de l'URL de lancement, une fois) ou `{ kind: 'TOKEN', token }` (jeton remis par la page de l'opérateur). Plus de `token` au premier niveau. Reconnexion : un **nouveau ticket**, demandé à la page de l'opérateur.
- Tous les montants (`amount`, `payout`, `balance`, limites) : **entiers d'unités mineures** de la devise de la session (1234 = 12,34 €). Mêmes noms de champs.
- `state.sync` : + `currency`, `currencyExponent`, `operatorConfig` (`currency`, `minBet`, `maxBet`, `maxPayoutPerBet` de l'opérateur du joueur), `gameState` (`room` : OPEN / PAUSE_REQUESTED / PAUSED ; `operator` : ACTIVE / SUSPENDED ; `player` : ACTIVE / EXCLUDED). `round.publicConfig` ne porte plus que `growthRatePerMs`.
- `round.betting` : `publicConfig` réduit à `growthRatePerMs` (les bornes de saisie viennent de `state.sync.operatorConfig`).
- `feed.bet`, `feed.cashout` : + `currency` (fil commun à la salle, aucun nom d'opérateur).
- `bet.rejected`, `error` : codes `GAME_SUSPENDED`, `PLAYER_EXCLUDED` en plus.
- Nouveau `game.state` : `{ type, scope: 'ROOM'|'OPERATOR'|'PLAYER', state, sinceMs }`, jamais le motif.
- Inchangés : tous les autres messages, les codes de fermeture, l'ordre d'ouverture. Un frame de version 7 qui annonce 8 (ou l'inverse) : 4005.

**Essais de la passerelle réécrits** (aucun essai du testeur ni du client de jeu modifié, aucun n'échoue) : `gateway.admission.test.ts` (titulaires sous `demo-xof/sim-jon-do` ; l'essai des versions refuse 6, 8 avec un frame de version 7, un frame de version 8 annonçant 7, et 9) ; `config.test.ts` (opérateur par défaut, variables nouvelles) ; `small.test.ts` (où le jeton et le ticket sont nommés) ; `internal-signature.test.ts` (client `v1` renommé `HttpLegacyBetsClient`, essai du client `v2`) ; `session-registry.integration.test.ts` (titulaire multi-opérateurs) ; `protocol-doc.test.ts` (blocs `json v8`). Nouveaux : `gateway.multi-operator.test.ts`, `launcher.test.ts`, `versions.test.ts`, `version-8.test.ts`, deux essais d'intégration (registre à deux opérateurs, tickets dans Redis ; lanceur du processus assemblé).

**Vérifié.** Depuis la racine, sur le dernier code : `typecheck`, `lint`, `build` réussis ; `npm test` **154 fichiers, 3 337 réussis, 3 échecs attendus, 16 à faire** (départ : 3 254) ; aucun essai du testeur ni du client de jeu touché ni en échec. `npm run test:integration` (PostgreSQL 5443, Redis 6383), trois passages complets. Le premier a montré 3 échecs de mon fait, corrigés : `front-door` (un frame de version 7 annonçant 8 doit fermer en 4005) et `simulation-locks` ×2 (un environnement de production complet avant J6 doit le rester : `bet360-ci` par défaut). Dernier passage : **passe exclusive verte** (11 fichiers, 161 réussis, 3 attendus) ; passe parallèle 383 réussis, 2 attendus, **1 échec** : `opening-race` (« la même demande rejouée est acceptée »), banc moteur + mises sans passerelle, première mise de la première manche à `BETTING_CLOSED` sous charge (machine à 2 processeurs, charge 4 à 13, quatre agents) ; relancé seul : vert. Au passage précédent, EC-65 et deux essais d'écran du client avaient échoué de même, puis passé seuls ou au passage suivant. **Aucun passage complet entièrement vert** : chaque essai a passé au moins une fois sur le dernier code.

**Non vérifié.** `npm run play` non lancé à la main (ports partagés avec les autres agents) : son chemin (processus réels, client de version 7) est celui des essais `front-door` du testeur, verts. Aucun opérateur réel ; aucun navigateur en version 8 (le client n'existe pas encore).

**Demandes à Awa (contrat interne, je n'y ai pas touché).**
1. `playerStateResponseSchema` (`/internal/v2/`) : ajouter `operatorConfig` (`operatorPublicConfigSchema`) et l'état du jeu du joueur (`operator`, `player`). Sans cela la passerelle n'a pas de source durable : limites de développement (`TEST_OPERATOR_GAME_CONFIGS`, refusées hors développement) ou celles de l'instantané du moteur mono-opérateur ; suspension et exclusion apprises par la diffusion, oubliées au redémarrage d'une passerelle.
2. Famille de clés des tickets `shivala:launch-ticket:<sha256>` (valeur : session vérifiée, 60 s) à inscrire dans l'entrée `multi-operator`, avec les droits D-091 du compte des passerelles ; à relire par Seydou en J6-S1 (hors de la liste figée de `secrecy.test.ts`).
3. `launchResponseSchema.launchUrl` n'admet que `https` : en développement, la page Vite (`http://127.0.0.1:5273`) ne peut pas y figurer ; et `LAUNCH_EXAMPLES.launched` met le ticket dans la requête : je le mets dans le fragment (non transmis aux serveurs), à aligner.
4. Qui publie `game.state`, sur quel canal (`roomPubSubChannels(roomId).broadcast`) et avec quelle audience (ROOM → ALL, OPERATOR → OPERATOR, PLAYER → PLAYER) : à écrire au contrat (moteur pour la salle, J6-K1 ; API du back-office pour l'opérateur et le joueur, J6-Y2).
5. `GAME_SUSPENDED`, `PLAYER_EXCLUDED` dans `ERROR_CODES` avec J6-I7 (la version 8 les liste déjà, `ERROR_CODES_V8`).
6. Le pseudo : `session/validate` ne le rend pas ; le lanceur le prend du jeton (simulé). Pour un vrai opérateur, il faut `displayName` dans `session/validate` 1.1 ou dans la demande de lancement (R-8).
7. Relecture des versions 7 et 8 ; à J6-A2, la racine passe à 8 et la version 7 disparaît (avec `legacyBetsApi`, `toVersion7`, les noms globaux).

**Demandes aux autres.** **Mariam** (J6-M2) : la plateforme simulée peut appeler le lanceur avec la clé de développement `dev-sim-launch-demo-xof` (secret dans `GATEWAY_DEV_DEFAULTS.launchKeys`) ; les jetons simulés sont XOF seulement (`currencySchema`) : `demo-eur` demande des jetons EUR ; J6-M3 : `BETS_INTERNAL_API_VERSION=v2` et `GATEWAY_OPERATORS` pour brancher `demo-eur`. **Koffi** (J6-K1) : la passerelle lit `roomRedisKeys('main').roundSnapshot` et `.playState`, écoute `roomPubSubChannels('main').broadcast` (messages de version 8) et écrit l'encaissement dans `roomRedisStreams('main').engineCommands` dès qu'elle voit l'instantané de salle ; publier `game.state` (`ROOM`) à la pause. **Inès** (J6-I7) : la liste ci-dessus. **Seydou** (J6-S1) : tickets d'un opérateur présentés pour l'autre (`launcher.test.ts` le fait sur doublures).

## 2026-12-05 — Coordination : J6-Y1 intégré, vague 1 terminée

- Fusion de `j6/yao-y1` (passerelle multi-opérateurs, protocole client v8 à côté de la v7, lanceur `POST /operator/v1/launch`). typecheck, lint, build verts ; `npm test` 3 490 réussis, 3 échecs attendus.
- `test:integration` sur la vague 1 entière : passe partagée 415 réussis, 2 échecs attendus, 1 échec ; passe exclusive 161 réussis, 3 échecs attendus.
- L'échec : `opening-race` (EC-54), la première mise d'une série arrive après les 700 ms de mises et reçoit `BETTING_CLOSED`, même rejouée. Yao ne touche ni au moteur ni aux mises ; seul, l'essai passe 5 fois sur 5. Sensibilité à la charge de la passe partagée (Yao l'avait vue aussi). Pour Seydou : mesurer et isoler cet essai ou allonger sa fenêtre.
- Vague 1 close : J6-M1, J6-M2, J6-K1, J6-Y1, J6-I1. Suivante : vague 2 (J6-M3, J6-Y2, J6-M5).
## 2026-12-05 — Inès — J6-I7 : client de jeu en protocole version 8 (`j6/ines-i7`)

Dossier touché : `apps/game-client/` seulement (et cette entrée). Aucun contrat, aucun script de la racine modifié.

**Fait (fiche J6-I7).**
1. **Protocole 8** : `src/net/protocol.ts`, seule porte du client vers `protocolV8` ; tout message reçu passe par `protocolV8.parseServerMessage` (un `state.sync` de version 7 met le client en « mise à jour requise »). `session.open` : `{ protocolVersion: 8, operatorId, credential }`.
2. **Lancement par ticket** : `?operator=<id>#ticket=<ticket>` lu une fois, fragment effacé (`history.replaceState`), `credential: TICKET` envoyé **une seule fois** ; connexion perdue ensuite : écran « relancez le jeu depuis le site de votre opérateur » (nouvel état `RELAUNCH`), jamais le même ticket. Sans ticket (`npm run play`) : jeton neuf de `/sim/session` avant chaque connexion, `credential: TOKEN`, opérateur `?operator=`, sinon `VITE_OPERATOR_ID`, sinon **`demo-xof`** (`DEFAULT_OPERATOR_ID`, l'opérateur par défaut de la passerelle de développement) : **`scripts/play.sh` n'a besoin d'aucun changement.**
3. **Argent** : `src/format/money.ts` (unités mineures ↔ texte selon `currency` et `currencyExponent` du `state.sync`) ; saisie convertie par `parseDecimalAmount` (« 12,345 » refusé, « 12,34 » part en `1234` ; en F CFA seuls des chiffres se tapent) ; bornes et gain maximal de `state.sync.operatorConfig` ; boutons de mise rapide dans la devise (500 / 1 000 / 5 000 / 10 000 F ; 1 / 2 / 5 / 10 €) ; fil : chaque montant dans **sa** devise ; page d'équité : limites dans la devise de la session. En XOF, chaque texte est celui d'avant (essai qui compare aux anciennes fonctions).
4. **État du jeu** (`state.sync.gameState`, `game.state`) : bandeau sur la scène sans recharger (pause demandée, pause, suspension, exclusion ; jamais de motif) ; plus de mise proposée (« Jeu en pause », « Mises suspendues », « Mises impossibles », « Pause après cette manche ») ni envoyée ; mise gardée pour la manche suivante abandonnée ; annulation et encaissement des mises en jeu toujours possibles. Libellés de `GAME_SUSPENDED` et `PLAYER_EXCLUDED` (typés sur `ERROR_CODES_V8`).
5. **Serveur scripté en version 8** : `SCRIPTED_OPERATOR` (`demo-xof`, `demo-eur`), tickets `POST /sim/launch`, back-office simulé `POST /sim/game-state` (pause en fin de manche, suspension, exclusion).

**Vérifié.** Essais du client : 18 → 19 fichiers, nouveaux essais (argent, ticket, `RELAUNCH`, euros, pause, suspension, exclusion, `GAME_SUSPENDED` du serveur, refus d'un `state.sync` de version 7). Depuis la racine : `typecheck`, `lint`, `build` réussis ; `npm test` **3 521 réussis, 3 échecs attendus, 16 à faire, 1 échec : `renderer.test.ts` « ends a round in one take » (délai de 5 s, 5,6 à 7,9 s sous une charge de 6 à 8)** ; relancé seul : même dépassement tant que la charge reste haute ; avec `--testTimeout=30000` : 14/14. Je n'ai pas touché `src/scene/`. **Vraie pile** (`scripts/play.sh` lui-même, ports 18180-18182 et 15373, PostgreSQL 5445, Redis 6385), Chromium 1440×900 et 390×844 : premier message `session.open` v8 `demo-xof`/`TOKEN` ; solde « 5 000 000 F CFA », « Mise (F CFA) », mêmes boutons ; mise de 2 000 F, encaissée à 1,05x (2 100 F), solde crédité ; `game.state` `OPERATOR`/`SUSPENDED` publié sur `shivala:room:main:pubsub:broadcast` → bandeau et « Mises suspendues » sans rechargement, levé par `ACTIVE`. **Euros** (serveur scripté `demo-eur`, lancé par ticket) : « 5 000,00 € », « 12,345 » refusé, `bet.place` de `1234`, encaissement 13,08 €, pause et exclusion. Captures : `apps/game-client/docs/v8-*.jpg`. Tout arrêté, base effacée.

**Non vérifié / ce qui casse ailleurs.** `npm run test:integration` non lancé (machine partagée). **Deux essais du testeur doivent tomber** (`tests/src/integration/client-screen.exclusive.integration.test.ts`) : « opening: … the first frame is session.open (version 7) … » (attend `protocolVersion: 7`) et « the page never sent a balance … every frame … has exactly the fields of the protocol » (`CLIENT_FRAME_KEYS['session.open']` de `tests/src/integration/browser.ts` = clés de version 7 ; en version 8 : `credential`, `operatorId`, `protocolVersion`, `type`). « a second connection opened from the page with the page's own (already used) token » forge un `session.open` de version 7 : il passe encore tant que la passerelle parle 7. `demo-eur` sur la vraie pile : impossible avant J6-M3 (la passerelle refuse `GATEWAY_OPERATORS` avec le service de mises `/internal/v1/`).

**Demandes aux autres.**
- **Seydou** : mettre à la version 8 les deux essais ci-dessus et `CLIENT_FRAME_KEYS`.
- **Awa** : (1) `GAME_SUSPENDED`, `PLAYER_EXCLUDED` dans `ERROR_CODES` — mes libellés sont prêts, l'essai du client compare déjà à `ERROR_CODES_V8` ; (2) le **message de page** par lequel la page de l'opérateur remettrait un nouveau ticket à la reconnexion (forme, origine vérifiée) : sans lui, le client demande de relancer le jeu ; (3) le **pseudo** n'arrive pas avec un ticket (ni `state.sync` ni le lancement ne le portent) : la case du nom reste vide.
- **Mariam (J6-M3)** : une fois `/internal/v2/` là, le même client sert `demo-eur` sans changement (`?operator=demo-eur`).
- **Yao** : rien d'obligatoire ; la passerelle accepte bien `TOKEN` pour `demo-xof` en développement.

**Questions pour le décideur produit.** Aucune.

## 2026-12-05 — Coordination : J6-I7 intégré

- Fusion de `j6/ines-i7` (client de jeu en protocole 8 : devise et limites de l'opérateur, pause, suspension, exclusion, lancement par ticket). Sans ticket, l'opérateur par défaut est `demo-xof` : `npm run play` est inchangé pour Jon Do, vérifié par Inès sur la vraie pile. typecheck, lint, build verts ; `npm test` 3 521 réussis, 3 échecs attendus.
- `renderer.test.ts` (« ends a round in one take ») : délai propre de 30 s, contenu inchangé. Il dépassait 5 s à chaque suite complète lancée pendant que des agents travaillent (2 processeurs) ; seul, il prend environ 4 s.
- `test:integration` non relancé : deux essais de `client-screen.exclusive` attendent encore `session.open` en version 7. Seydou, prévenu, les adapte dans sa branche (avec `CLIENT_FRAME_KEYS`).
- Pour Awa (relevé par Inès) : `GAME_SUSPENDED` et `PLAYER_EXCLUDED` à ajouter à `ERROR_CODES` ; message de remise d'un nouveau ticket par la page de l'opérateur ; pseudo absent d'un lancement par ticket.

## 2026-12-05 — Yao — J6-Y2 : API du back-office (`j6/yao-y2`)

Dossiers touchés : `services/backoffice-api/` (nouveau), `services/gateway/` (présence des connexions par opérateur, `presence.ts`), cette entrée. À la racine, **seulement** `package.json` (`services/backoffice-api` dans `workspaces`) et `package-lock.json` (le lien du nouvel espace de travail ; aucun paquet téléchargé). Aucun contrat modifié, aucun fichier de `tests/` touché. `docs/TEAM.md` déjà à jour (Q-37).

**Fait (fiche J6-Y2).** Le service de D-110, documenté dans `services/backoffice-api/README.md`.
- **Comptes et session** : mot de passe scrypt ; second facteur TOTP obligatoire, secret chiffré AES-256-GCM (lié au compte), codes de secours hachés ; un code sert une fois par pas ; session de 256 bits (`__Host-shivala-bo`, `HttpOnly`, `Secure`, `SameSite=Strict`), 30 min d'inactivité, 10 h au plus, **remplacée** au second facteur (pas de fixation) ; verrouillage à 5 échecs (15 min, sessions closes) ; 30 tentatives / 5 min par adresse.
- **Décisions pour Inès** : en-tête anti-falsification **`X-CSRF-Token` gardé** (valeur `me.csrf`, routes `writes: true`) ; encodage des `GET` **tel qu'elle l'a écrit** (un champ nul omis, tableau répété, entiers décimaux, `true`/`false`) — `src/http-codec.ts`, essai aller-retour sur l'exemple de chaque route.
- **Droits** : `mayPerform` sur la cible de chaque route (`RouteTarget`), `mayApprove` pour décider ; `403` hors portée sans dire si l'objet existe ; réauthentification (5 min) pour valider, pour `MANAGE_USER` et `EXPORT_REPORTS`.
- **Base (points de Mariam)** : chaque transaction prend `SET LOCAL ROLE shivala_backoffice` puis `SET_BACKOFFICE_SCOPE_SQL` avant toute requête ; `backoffice_users` et `rounds` lus colonne par colonne ; authentification par `backoffice_user_credentials…`. `SELECT … FOR UPDATE` étant refusé au rôle, deux décisions d'une demande s'ordonnent par un verrou consultatif de transaction.
- **Double validation, préavis, audit** : propose / valide / refuse / retire / expire (72 h, balayage chaque minute) ; effets écrits par l'API (plages, part de la plateforme, taux, statut, portefeuille, déblocage, rôles, réinitialisation du second facteur) ; 30 jours pour la marge et le multiplicateur maximal de la salle (`OPERATOR_NOTICE_TOO_SHORT`) ; deux super-administrateurs gardés (`LAST_SUPER_ADMINS`, API puis base) ; une ligne d'audit par écriture dans la même transaction, lectures sensibles et connexions inscrites ; rejeu d'un `requestId` : même réponse, aucune seconde ligne (Redis, 72 h).
- **Pause (point de Koffi)** : `ops.room_pause_requested` / `ops.room_resume_requested` avec un `requestId` **neuf du service**, jamais réémis (un rejeu du client est servi par le magasin de rejeu) ; réponse lue dans `playState` quand le moteur y a écrit cette commande, sinon l'état demandé (`PAUSE_REQUESTED`, `OPEN`). Suspension et blocage : `game.state` publié pour la passerelle.
- **Direct** : JSON et SSE (une mise à jour par seconde), par portée ; jamais de point d'arrêt d'une manche en cours ; joueurs connectés lus dans les hachages de présence que **la passerelle publie désormais** toutes les 5 s (`shivala:gateway:presence:<id>`, 15 s de vie).
- **Comptes de démonstration** : `npm run demo -w @shivala/backoffice-api` (développement seulement) : deux super-administrateurs, administrateur et risques `demo-xof`, administrateur `demo-eur` ; mot de passe `demo-backoffice-2026`, secret TOTP `SHIVALADEMOBACKOFFICEDEVONLY2345` (publics, README), code courant par `npm run totp -w @shivala/backoffice-api`.

**Routes.** 47 au contrat : **39 servies**, dont 2 en partie ; **8 « non disponibles »** (`503 SERVICE_UNAVAILABLE`) : `reports/summary`, `reports/days`, `reports/monthly`, `reports/consolidated`, `POST /exports`, `GET /exports/{id}` (J6-M4) ; `…/players/{playerId}/balance`, `POST …/wallet/test` (l'API ne détient pas les clés des portefeuilles ; aucune route du service de mises). En partie : validation d'un **réglage** (`applyConfigChange`, J6-M3), d'une **création d'opérateur** ou d'une **rotation de clés** (contrat), et `POST …/refused-credits/{betId}/payouts` (J6-M3) répondent `503` sans rien écrire.

**Vérifié.** `services/backoffice-api/src/backoffice-api.integration.test.ts` (20 essais, PostgreSQL et Redis réels, critère par critère) : chacune des 47 routes refuse sans session (`401`), sans second facteur (`401 SECOND_FACTOR_REQUIRED`), sans le droit (`403`, toutes les routes qu'un lecteur seul ne peut pas employer), hors portée (`403` pour `demo-eur` comme pour un opérateur inexistant) ; l'auteur ne valide jamais sa demande, même en rejouant (`422 OWN_REQUEST`) ; validation sans réauthentification refusée ; désactivation de l'avant-dernier super-administrateur refusée ; marge de la salle à 29 jours refusée, à 30 acceptée ; chaque route qui écrit laisse exactement une ligne d'audit, sa répétition aucune, un autre corps `409` ; aucune réponse ni ligne du journal ne contient mot de passe, empreinte, secret, valeur de session ou anti-falsification ; cinq échecs → verrouillage ; un opérateur ne voit ni joueurs, ni chiffres, ni demandes de l'autre ; vérification `VERIFIED` d'une manche réelle et `FAILED` d'une manche falsifiée ; commande de pause lue dans le flux. Unitaires : TOTP sur les vecteurs de la RFC 6238, scrypt, AES-GCM, encodage et routage des 47 routes, configuration, présence de la passerelle. Le service réel a été lancé sur un port éphémère et parcouru à la main (connexion, code, direct, opérateurs).
Depuis la racine : `npm run typecheck` 0, `npm run lint` 0, `npm run build` 0 ; `npm test` **3 509 réussis, 3 échecs attendus, 1 échec** : `renderer.test.ts` (délai, charge ~8) — **vert seul**. `npm run test:integration` (PostgreSQL 5443, Redis 6383) : passe partagée 434 réussis, 2 échecs attendus, **2 échecs** : `opening-race` (connu) et `session-registry.integration.test.ts` « COUNTER AND HOLDER LOST » (compte de régressions, deux passerelles construites sans `main.ts` : la présence n'y tourne pas) — **les deux verts seuls** ; passe exclusive 161 réussis, 3 échecs attendus.

**Non vérifié.** Face à l'application d'Inès dans un navigateur ; le flux SSE au-delà du premier événement en essai ; la charge.

**En suspens / demandes.**
- **Awa (contrat)** : (1) invitation et enrôlement d'un utilisateur créé (aucune route : un compte créé par l'API ne peut pas se connecter) ; (2) `applyConfigChangeRequestSchema` refuse `currency`, nécessaire à la configuration initiale d'un opérateur ; (3) rotation de clés : génération, coffre, secret montré une fois ; (4) solde d'un joueur et essai du portefeuille par le service de mises ; (5) noms Redis du back-office (`shivala:backoffice:request:…`, `…:totp:…`) et de la présence des passerelles, avec leurs droits.
- **Mariam (J6-M3, J6-M4)** : servir `/ops/v2/config/apply` et `/ops/v2/refused-credits/payouts` (le client signé est prêt : `BACKOFFICE_OPS_KEY_ID`/`_SECRET`, `BETS_OPS_URL`) ; écrire la demande dans la ligne de `game_config` pour remplir `proposedBy`/`approvedBy` des réglages ; rapports et exports pour les 6 routes de J6-M4 ; `walletLatencyP95Ms` par opérateur.
- **Inès** : adresse `127.0.0.1:8090` derrière le mandataire de Vite (même origine), page sur `localhost:5473` ou `127.0.0.1:5473` ; `X-CSRF-Token` ; encodage inchangé ; comptes et code : README du service.
- **Seydou (J6-S2)** : `services/backoffice-api/src/testing/harness.ts` démarre le service réel sur un port éphémère ; `session-registry` « COUNTER AND HOLDER LOST » à surveiller sous charge.

## 2026-12-05 — Mariam — J6-M5, J3-M2, J6-M3 (partielle) : contrat portefeuille 1.1, rapprochement par opérateur, mises de deux opérateurs (`j6/mariam-m3`)

Dossiers touchés : `docs/WALLET-API.md`, `services/wallet-connector/`, `services/bets/`, cette entrée. Ni `db/`, ni `scripts/`, ni `tests/`.

**J6-M5 — contrat portefeuille `1.1.0` (fait).** `WALLET-API.md` §12, **nouvelle version** : les §1 à §11 restent la `1.0.0-draft.2` transmise à Bet360, inchangée (ligne d'historique et ligne d'en-tête ajoutées). §12 : `amount` en unités mineures (tableau XOF/EUR/USD, gain arrondi au centime inférieur : 12,34 € à 1,37x → `1690`), `currency` obligatoire dans `debit`, `credit`, `rollback` et répétée par la réponse `OK`, `session/validate` et `balance` dans la devise du compte, mouvement sans devise ou dans une autre devise → `400 INVALID_REQUEST` sans effet, une clé par opérateur et par environnement, P-1 à P-14 posées à chaque opérateur, pas de kit de conformité (D-116, `BACKOFFICE.md` §8.4 comme fiche de recette). `WALLET_CONTRACT_VERSION_V1_1` = `1.1.0`. Exemples `WALLET_API_EXAMPLES_V1_1` ; les blocs du §12 sont marqués `json v1.1` (comme les `json v8` de `PROTOCOL.md`) et validés contre les schémas 1.1 par `wallet-api-doc.test.ts`, les blocs `json` restent ceux de 1.0 (l'essai du testeur qui valide chaque bloc `json` contre 1.0 passe). Portefeuille simulé : refus de `credit` et `rollback` sans devise, dans une autre devise ou à montant décimal ajoutés à l'essai (le débit l'était déjà).

**J3-M2 — rapprochement quotidien, directement par opérateur (fait).** `services/bets/src/reconciliation*.ts`, `reconcile-command.ts`, commande `npm run reconcile -w @shivala/bets -- --operator <id> (--day AAAA-MM-JJ | --watch-list) (--statement <fichier> | --simulator <origine>) [--json]`. Journée de 0 h à 24 h dans le fuseau de l'opérateur (calculée par la base). Ordre de D-057 : liste de surveillance d'abord (`--watch-list` seule possible), puis la journée, puis les gains au crédit refusé (D-066 : dus, en retard avec `REFUSED_CREDIT_PAYOUT_OVERDUE`, versés retrouvés ou non au relevé). Écarts nommés (mise, joueur, montant, `txId`) : `LATE_DEBIT_APPLIED` (EC-21, alerte `LATE_DEBIT_REPORTED`), `REFUSED_DEBIT_APPLIED` (D-076, même alerte), `SAFETY_ROLLBACK_REFUNDED` listé à part (D-081), absent d'un côté, en double, montant/joueur/devise différents, mouvement non abouti, versement manuel absent. Un débit surveillé jamais appliqué (`NOT_APPLICABLE`) ou appliqué puis rendu (`SUCCEEDED`) sort de la liste ; ligne `audit_log` avec `operator_id` pour chaque sortie et chaque écart. Code de sortie 0 / 1 (écart) / 2 (ne peut pas tourner). Relevé : `walletStatementSchema` (`@shivala/wallet-connector`, nouveau), mouvements datés dans le portefeuille simulé, `deleteMovementByHand`, `POST /sim/statement` des opérateurs simulés. **Validation** : journée saine → aucun écart (5 mouvements concordants) ; mouvement supprimé à la main du simulateur → `MISSING_AT_WALLET` nommé ; simulateur en « débit tardif appliqué » (scénario d'EC-21, rejoué dans mon essai, pas celui du testeur) → `LATE_DEBIT_APPLIED` (mise, joueur, 5 000 F) et `LATE_DEBIT_REPORTED`, sur la liste seule et sur la journée ; P-3 respecté → liste soldée ; refus croisé de D-081 → listé à part.

**J6-M3 — mises multi-opérateurs (partielle).** Fait : `placeBetV2`, `cancelBetV2`, `playerStateV2` et routes `/internal/v2` (`place`, `cancel`, `players/state`, `rounds/recent`, `rounds/voided`) à côté de `v1` ; la mise porte son opérateur et sa devise, **nommés par le service** ; devise de la demande ≠ celle de l'opérateur ou opérateur inconnu → `400` (`BetRequestInvalidError`), rien d'enregistré ni de débité ; opérateur suspendu ou salle en pause (`PAUSE_REQUESTED`, `PAUSED`, port `roomPlayState`) → `GAME_SUSPENDED` ; joueur bloqué → `PLAYER_EXCLUDED` ; limites et plafond de gain de l'opérateur en vigueur à l'ouverture de la manche (`findOperatorLimitsAt`) ; exposition par (manche, opérateur) par la base ; chaque débit, crédit, annulation vers le portefeuille de l'opérateur de la mise (`BetsWallet` : client 1.0 pour `demo-xof`, clients 1.1 `operatorWallets`) ; soldes connus par (opérateur, joueur). La voie `v1` est inchangée (opérateur hérité, XOF).
**Essai à deux opérateurs** (`two-operators.integration.test.ts`, moteur doublure, deux portefeuilles simulés 1.1 sur leurs serveurs) : manche invalidée avec 3 000 F et 0,01 € remboursés ; même manche avec Jon Do 10 000 F encaissés à 1,37x (13 700) et 2 500 F à la cible 2,00x (5 000), Jane Doe 12,34 € à 1,37x → **16,90 € (`1690`)** et 5,00 € perdus ; 200,00 € refusés `AMOUNT_ABOVE_MAX` (maxBet de `demo-eur`) alors que 20 000 F passent chez `demo-xof` ; Jane bloquée pendant la manche : ses gains payés, sa mise suivante `PLAYER_EXCLUDED` ; rejeu de chaque mise et de chaque mouvement réussi : aucun nouveau mouvement ; **soldes = compte fait depuis `wallet_tx` de chaque opérateur, à l'unité mineure : Jon 4 986 200 F, Jane 499 956 (4 999,56 €)** ; un compteur d'exposition par (manche, opérateur) dans sa devise. Aussi : suspension et pause → `GAME_SUSPENDED` ; `/internal/v2` en HTTP.
**Pas fait (reste de J6-M3)** : le mode salle (publier `bets.room_config_published` et lire/écrire sur `roomRedisStreams('main')`, événements du moteur de salle avec `operatorId`, `bets.round_closed` avec `roomId`) ; les routes de `BETS_OPS_API` multi-opérateurs (appliquer un changement validé sous `shivala_config`, mesures et gains à verser par opérateur) ; fil public et mesures avec la devise ; `drawParameterSchedule` v2 ; audience `PLAYER` avec `operatorId` ; l'essai de bout en bout ne passe donc pas par le moteur réel en mode salle. **Valeurs par défaut transitoires de J6-M1 non retirées** : la fiche ne le demande pas, et la voie `v1` (passerelle, `npm run play`, essais du testeur) s'appuie encore sur l'opérateur hérité ; à retirer avec la voie `v1` (J6-A2).

**Vérifié (depuis la racine, dernier code).** `typecheck`, `lint`, `build` : 0. `npm test` : 170 fichiers, 3 508 réussis, 3 échecs attendus, 16 à faire, **1 échec** : `apps/game-client/src/scene/renderer.test.ts` (« ends a round in one take », délai de 5 s), qui échoue aussi seul pendant que la machine est chargée (charge 6 à 8 sur 2 processeurs) ; je n'ai rien touché dans `apps/`. `npm run test:integration` (PostgreSQL 5442, Redis 6382) : passe partagée 419 réussis, 2 attendus, 6 échecs (délais, `BETTING_CLOSED`, alertes de délai : `db/bets`, `real-engine`, `round-outcome`, `session-registry` de la passerelle, `opening-race`, `secrecy`), **les six fichiers relancés ensemble : 61 réussis, 1 attendu, aucun échec** ; passe exclusive 158 réussis, 3 attendus, 3 échecs dans `client-degraded` (navigateur) ; relancé seul : 12 réussis, **1 échec, EC-65 « frozen across the crash »** (écart d'horloge de la page de 8 s, charge 6) — client de jeu, déjà vu sensible à la charge (entrée de Yao). Aucun essai de `tests/` ne casse du fait de ces changements.

**Pour Yao.** `/internal/v2` est servie (`BETS_INTERNAL_API_VERSION=v2`) : `400` pour une devise qui n'est pas celle de l'opérateur (à traduire en `INVALID_MESSAGE`) ; `GAME_SUSPENDED`, `PLAYER_EXCLUDED` en `bet.rejected`. `playerStateV2` ne porte pas encore `operatorConfig` ni l'état du jeu (sa demande 1 à Awa). La salle en pause n'est refusée que si le port `roomPlayState` est branché (le processus ne le branche pas encore : mode salle à faire). **Pour Inès** : rien. **Pour Seydou** : aucun essai de `tests/` modifié ni cassé ; EC-21 : mon essai d'intégration montre que le rapprochement nomme la mise, le joueur et le montant — à confirmer avec le banc du testeur (`npm run reconcile` contre `POST /sim/statement`). **`npm run play`** : inchangé (voie `v1`, moteur mono-opérateur) ; le mode salle (`ENGINE_ROOM_ID=main`) ne doit **pas** encore y être activé : le service de mises ne lit ni n'écrit les noms de la salle.

**Demandes à Awa.** (1) Le relevé du portefeuille (`walletStatementSchema`) est la forme que le jeu lit en attendant P-9 : à confirmer, ou à mettre au contrat. (2) Une alerte pour un écart de rapprochement autre qu'un débit tardif (proposé : `RECONCILIATION_DISCREPANCY`, `IMMEDIATE`) ; aujourd'hui seuls `LATE_DEBIT_REPORTED` et `REFUSED_CREDIT_PAYOUT_OVERDUE` sont levés. (3) `drawParameterScheduleResponseSchema` v2 : dire quelles valeurs d'opérateur il porte pour un joueur.

## 2026-12-05 — Coordination : J6-Y2, J6-M5, J3-M2 et première partie de J6-M3 intégrés

- Fusion de `j6/yao-y2` (service `services/backoffice-api/`, 47 routes : 39 servies dont 2 en partie, 8 « non disponibles » en attente de J6-M3/J6-M4 ou d'un contrat) puis de `j6/mariam-m3` (contrat portefeuille 1.1 au §12 de `WALLET-API.md`, la 1.0 transmise à Bet360 inchangée ; `npm run reconcile` par opérateur ; voie `/internal/v2` des mises, devise et limites par opérateur, suspension, pause et blocage).
- typecheck, lint, build verts ; `npm test` 3 561 réussis, 3 échecs attendus. `test:integration` attend les adaptations de Seydou au protocole 8.
- Reste de J6-M3 (Mariam) : mode salle, routes d'exploitation par opérateur, fil et mesures avec devise, `drawParameterSchedule` v2. Puis J6-M4.
- Demandes de contrat en attente pour Awa, relevées par Inès, Yao, Mariam et Koffi : à traiter en un lot (enrôlement du second facteur d'un utilisateur créé par l'API en premier).

## 2026-12-05 — Mariam — fin de J6-M3 et J6-M4 : mode salle, routes d'exploitation, rapports et exports (`j6/mariam-m3b`)

Dossiers touchés : `services/bets/`, `db/` (migration `0014`, `GAME_CONFIG_ROWS_OF_OPERATOR_SQL`, deux essais qui listent les migrations), cette entrée. Ni `tests/`, ni `scripts/`, ni `services/backoffice-api/`. **`j3/integration` fusionnée dans la branche à l'invitation du coordinateur** (lot J6-A3 d'Awa, moteur de Koffi), puis alignement sur le contrat.

**Fin de J6-M3 (fait).**
- **Mode salle** (`src/room-mode.ts`), activé par `ENGINE_ROOM_ID=main` (variable du moteur ; autre valeur refusée, D-102) : flux et clés `shivala:room:main:…`, contrats `multi-operator` dans les deux sens ; `operatorId` de `engine.cashout_decided` recoupé avec la mise (`OPERATOR_MISMATCH`) ; `engine.round_opened` complété par les clés de l'opérateur hérité de la même version ; `bets.bet_placed` avec opérateur et devise, `bets.round_closed` avec `roomId`, `bets.room_config_published` et `config:current` de la salle ; diffusion protocole 8 sur le canal de la salle (audience `PLAYER` avec `operatorId`, fil avec devise, annonce d'une limite aux seuls joueurs de l'opérateur) ; pause lue dans `play-state` (illisible → aucune mise). En mono-opérateur, un message qui concerne un autre opérateur n'est pas publié.
- **Routes `/ops/v2`** (`src/ops-v2.ts`) : `config/apply` sous `shivala_config` (`BETS_CONFIG_DATABASE_URL`, sinon `503`), avec `change_request_id`, `proposed_by`, `approved_by` (0014), idempotent, refus `NOTICE_TOO_SHORT` / `PENDING_CHANGES_EXCEEDED` / `INCOHERENT_LIMITS` / `SCOPE_UNKNOWN` ; `measures` par opérateur dans sa devise avec `walletLatencyP95Ms` (fenêtre d'une minute) ; `refused-credits` et `payouts` par opérateur. Les clés de la passerelle couvrent désormais `/internal/v2` (avant : refusées dès que l'authentification était active). `/ops/v1/measures` ne compte plus que l'opérateur hérité, en XOF. Portefeuilles 1.1 du processus par `WALLET_OPERATORS`.
- **`drawParameterSchedule` v2** sur `/internal/v2/config/draw-parameters` (`scheduleOfOperator`) : paramètres de la salle, limites de l'opérateur du joueur, ses changements jugés (D-072) d'abord.
- **Essai à deux opérateurs avec le vrai moteur en mode salle** (`src/room-engine.integration.test.ts`, moteur de J6-K1 `engineRoom('main')` à horloge manuelle, service de configuration réel, deux portefeuilles simulés 1.1) : 12 001 F refusés `AMOUNT_ABOVE_MAX` (maxBet `demo-xof` 12 000) et 12 001 centimes acceptés chez `demo-eur` ; manche invalidée (3 000 F, 0,01 €, 120,01 € rendus) ; Jon 10 000 F à 1,37x → 13 700, 2 500 F à la cible 2,00x → 5 000 ; Jane 12,34 € à 1,37x → **1 690** ; Jane bloquée en cours de manche : payée, puis `PLAYER_EXCLUDED` ; encaissement demandé sous un autre opérateur refusé par le moteur ; rejeu de chaque mise et de chaque mouvement : aucun nouveau mouvement ; **soldes = compte depuis `wallet_tx` de chaque opérateur : Jon 5 006 200 F, Jane 499 956 (4 999,56 €)** ; messages relayés valides en protocole 8. Second essai : pause demandée au moteur → `GAME_SUSPENDED`. Vérifié aussi à la main avec les **vrais processus** (`node services/bets/dist/main.js` et `services/engine/dist/process/main.js`, `ENGINE_ROOM_ID=main`, base et Redis neufs) : trois manches ouvertes, deux soldées, aucune erreur.

**J6-M4 (fait)** — `@shivala/bets/reports` (`src/reports/`), définitions du §6 exactement ; nombre de manches = manches de la salle terminées dans la journée (§6 ne le définit pas). Lecture (utilisable sous `shivala_backoffice`, la sécurité par lignes s'applique ; hors portée → `ReportScopeError`) : `reportSummary` (un groupe par devise), `reportDays` (close figée ou ouverte calculée, pages), `reportMonthly` (relevé émis, ou calculé et `provisional`), `reportConsolidated` (une ligne par jour et devise, au taux du jour, `null` sans taux). Écriture par le service (`startReportsCloser`, chaque minute) : clôture 2 h après la fin de la journée dans le fuseau de l'opérateur, en ajout seul, empreinte du contenu et tête du journal d'audit, ligne `accounting_day.closed` ; recalcul des journées closes (alerte réservée `DAILY_CLOSE_RECOMPUTE_MISMATCH`, journalisée) ; relevés des mois complets avec report (D-117). Ajustements datés (`recordDayAdjustment`). Exports CSV (`;`, UTF-8, unités mineures + `currency` + unités principales, déterministes) : `DAYS`, `BET_DETAILS`, `MONTHLY_STATEMENTS`, `CONSOLIDATED` ; `createExport` / `readExportStatus` / `readExportFile`, contenu dans `export_files` (0014, empreinte vérifiée par la base, lien 24 h). Aussi `/ops/v2/players/balance` et `/ops/v2/wallets/test` (le service seul détient les clés).
**Validation** (`src/reports/reports.integration.test.ts`, jeu écrit à la main, chaque chiffre calculé en commentaire) : quatre manches, dont une invalidée avec un encaissement acquis, une à cheval sur minuit à Paris, une à cheval sur minuit à Abidjan, un crédit refusé puis versé à la main après la clôture, des mises EUR à centimes. Ex. XOF 31/01 : mises 19 000, gains 19 800, GGR −800, remboursements 1 000 ; EUR 01/02 : 1 333 / 2 000 / −667, marge −5 004 pb, théorique 275 pb ; synthèse XOF −2 700 (−1 094 pb), EUR −1 118 (−4 347 pb), jamais additionnées. Quatre journées closes, recalcul identique, versement après clôture sans effet, ajustement → `CLOSED_WITH_ADJUSTMENT`, réécriture refusée. Consolidé : −451 c → −2 959 F (655,957 du 01/01), −667 c → −4 336 F (650 du 01/02), francs sans taux vers EUR → vide. Export rejoué : même fichier, même empreinte. Relevé sur trois mois (USD) : +100 000 → part 15 000 ; −250 000 → report 250 000 ; +400 000 → base 150 000, part 30 000 (taux 20 %). Mur entre opérateurs vérifié sous le rôle du back-office.

**Vérifié (depuis la racine).** `typecheck` 0, `lint` 0, `build` 0 ; `npm test` : 177 fichiers, **3 579 réussis, 3 échecs attendus**, 0 échec. `test:integration` (5442/6382) : passe partagée 451 réussis, 2 attendus, 4 échecs sous charge (`db/bets` délai de 30 s, `round-outcome`, `opening-race`, et mon `room-engine` : alerte de soumission à 400 ms, seuil relevé depuis comme l'essai `real-engine`) — **les quatre relancés seuls : 51 réussis, 1 attendu, 0 échec** ; passe exclusive (sur la branche avant fusion, machine chargée, 1 h 10) : 117 réussis, 3 attendus, 42 échecs dans trois fichiers — `front-door` (délai puis cascade ; **relancé seul : 23 réussis, 1 attendu**), `client-screen` et `client-degraded` (navigateur, protocole 8, chez Seydou ; non relancés, 20 min chacun). Après fusion et alignement : `typecheck`, `lint`, `build` 0 ; `npm test` 3 673 réussis, 3 attendus, 1 échec (mon essai de configuration, corrigé depuis) ; passe partagée de `services/bets` et `db` : 354 réussis, 0 échec.

**Pour Yao (à brancher).** `reports/summary|days|monthly|consolidated` → fonctions du même nom de `@shivala/bets/reports`, dans sa transaction ; `POST /exports` → `createExport` (il inscrit l'empreinte au journal), `GET /exports/{id}` → `readExportStatus`, fichier → `readExportFile` ; `…/players/{playerId}/balance` et `POST …/wallet/test` → `/ops/v2/players/balance`, `/ops/v2/wallets/test` ; validation d'un réglage → `/ops/v2/config/apply` ; versement → `/ops/v2/refused-credits/payouts`. `ReportScopeError` → `403`.

**Suites / demandes.**
- **Aligné sur J6-A3 après fusion** : `/ops/v2/players/balance` (`OK` / `PLAYER_NOT_FOUND` / `WALLET_UNAVAILABLE`), `/ops/v2/wallet/test` (`requestId`, `environment`, codes d'échec ; le processus tient les portefeuilles d'un environnement : `TEST` en développement), `/ops/v2/operators/config/initialize` (sept clés d'un coup sous `shivala_config`, une fois), `…/draw-parameters-v2` (portée de chaque changement). Avec le moteur de Koffi fusionné, l'essai en mode salle passe et montre la pause : `PAUSE_REQUESTED` → fin de manche → `bets.round_closed` (`roomId`, `roundId`, `voided`) → `PAUSED`. **Reste de J6-A3 pour moi, non fait** : `playerStateV2` (`…/state-v2`, `operatorConfig`, `gameState`), lever `RECONCILIATION_DISCREPANCY`, `displayName` facultatif dans `session/validate` 1.1, §12 de `WALLET-API.md` pour `walletStatementSchema`, miroir des constantes de portée dans `db/`.
- **Awa** : `consolidatedAmountSchema` n'a pas de date de la journée (le consolidé est par jour : ordre documenté en attendant) ; faire entrer `DAILY_CLOSE_RECOMPUTE_MISMATCH` dans `OPERATIONAL_ALERTS`.
- **`npm run play` en mode salle** (non modifié, Jon Do inchangé) : exporter `ENGINE_ROOM_ID=main` (moteur et mises) ; passerelle `BETS_INTERNAL_API_VERSION=v2` et `GATEWAY_DEFAULT_OPERATOR_ID=demo-xof` ; données neuves (autre base, p. ex. `shivala_room`, et autre base Redis, p. ex. `redis://127.0.0.1:6379/1`, et une chaîne `.play/seed-chain.room.json`), sinon curseur du moteur et index de chaîne en conflit ; pour Jane (EUR) en plus : `seed:demo-operators`, `simulator:operators` avec `SIM_OPERATOR_DEMO_XOF_PORT`/`…EUR_PORT` hors 8090 (back-office), et `WALLET_OPERATORS=demo-eur` + `WALLET_DEMO_EUR_CURRENCY=EUR` + `WALLET_DEMO_EUR_BASE_URL=http://127.0.0.1:<port>/wallet/v1` pour le service de mises.
## 2026-12-05 — Awa — J6-A3 : lot des demandes de contrat (`j6/awa-contracts2`)

Dossiers touchés : `packages/protocol/src/` (hors `client/`), `packages/protocol/README.md`, `CHANGELOG.md`, `docs/DECISIONS.md` (D-119 à D-129), `docs/PLAN.md` (§8 bis : J6-A3, état de J6, suites par personne), `docs/BACKOFFICE.md` (§7.2, §7.4, §8.3, §10.7), cette entrée. Aucun code de service ni d'application, aucun essai d'un autre propriétaire modifié. Session coupée par le redémarrage du serveur après les six commits ; reprise pour les vérifications et cette entrée.

**Les demandes, numérotées, et leur sort** (T = traitée par un changement de contrat ; R = refusée ; V = renvoyée).

| # | Qui, où | Demande | Sort |
| --- | --- | --- | --- |
| 1 | Inès, J6-I1 | Types des réponses du back-office exportés | T : `BACKOFFICE_API_TYPED` (mêmes objets ; `BACKOFFICE_API` garde son type), `BackofficeResponse<…>`, `BackofficeBody`, `BackofficeQuery`, `BackofficeParams`, `BackofficeAny…` (D-119) |
| 2 | Inès, J6-I7 (1) | `GAME_SUSPENDED`, `PLAYER_EXCLUDED` dans `ERROR_CODES` | T (D-119) ; `BET_REJECTION_CODES` (v7, figé par `PROTOCOL.md` §5.10) inchangé ; `RESERVED_MULTI_OPERATOR_ERROR_CODES` vide pour que `ERROR_CODES_V8` ne double rien |
| 3 | Inès, J6-I7 (2) | Message de page pour un nouveau ticket | T : `operator-page.ts`, `embedOrigin` facultatif au lancement (D-123) |
| 4 | Inès, J6-I7 (3) | Pseudo absent d'un lancement par ticket | T : D-124, `DISPLAY_NAME_FALLBACK` ; suites chez Mariam (`session/validate` 1.1) et Yao (`state.sync`) |
| 5 | Koffi, J6-K1 (1) | `round.betting` d'une salle au contrat | T : `roomEngineMessageSchema`, `roomEngineBroadcastSchema` (D-121) |
| 6 | Koffi, J6-K1 (2) | Message de changement d'état de la salle | T autrement : c'est `game.state` `ROOM` de la v8, publié par le moteur ; pas de `room.play_state` (D-121) |
| 7 | Koffi, J6-K1 (3) | Clé `playState` hors de la liste figée | V : Seydou, J6-S1 |
| 8 | Mariam, J6-M1/M2 (1) | Jeton simulé limité à XOF | R : `shsim1` reste au protocole 7 et à `demo-xof` (D-129) |
| 9 | Mariam, J6-M1/M2 (2) | Constante de la portée du back-office | T : `scope.ts` (`BACKOFFICE_DB_SCOPE_SETTING`, `BACKOFFICE_PLATFORM_SCOPE`, `backofficeDbScopeValue`) |
| 10 | Mariam, J6-M1/M2 (3) | Préfixe `v1=` de la signature d'opérateur | T : confirmé, `OPERATOR_AUTH_SIGNATURE_PREFIX`, `…_PATTERN` |
| 11 | Mariam, J3-M2 (1) | `walletStatementSchema` | V : contrat portefeuille, chez Mariam (`WALLET-API.md` §12, forme provisoire de P-9, D-128) |
| 12 | Mariam, J3-M2 (2) | Alerte `RECONCILIATION_DISCREPANCY` | T : réservée, `IMMEDIATE` (D-128) |
| 13 | Mariam, J6-M3 (3) | `drawParameterSchedule` v2 | T : `drawParameterScheduleResponseSchemaV2`, route `…/draw-parameters-v2` (D-122) |
| 14 | Yao, J6-Y1 (1) | `playerState` avec limites et état du jeu | T : `playerStateResponseSchemaV2`, route `…/players/state-v2` (D-122) |
| 15 | Yao, J6-Y1 (2) | Clés des tickets | T : `platform-keys.ts` (D-125) |
| 16 | Yao, J6-Y1 (3) | `launchUrl` `http` en développement ; ticket dans le fragment | T : boucle locale admise ; `ticket=` refusé dans la requête ; exemple corrigé (D-123) |
| 17 | Yao, J6-Y1 (4) | Qui publie `game.state`, où, pour qui | T : `GAME_STATE_PUBLICATION`, `gameStateBroadcastSchema` (D-121) |
| 18 | Yao, J6-Y1 (5) | Les deux codes dans `ERROR_CODES` | T (= n° 2) |
| 19 | Yao, J6-Y1 (6) | Pseudo d'un vrai opérateur | T (= n° 4) |
| 20 | Yao, J6-Y1 (7) | Relecture des versions 7 et 8 | V : Awa, J6-A2 |
| 21 | Yao, J6-Y2 (1) | Enrôlement d'un utilisateur créé (urgent) | T : `issueInvitation`, `startEnrollment`, `confirmEnrollment` dans `BACKOFFICE_API_ADDITIONS`, aucun code d'erreur nouveau (D-120) |
| 22 | Yao, J6-Y2 (2) | `currency` de la configuration initiale | T : route `initializeOperatorConfig` (D-126) ; `applyConfigChange` refuse toujours `currency` |
| 23 | Yao, J6-Y2 (3) | Rotation de clés : génération, coffre, secret montré une fois | R : aucun secret de portefeuille ou de lanceur dans le back-office en V1 ; procédure d'exploitation (D-127) |
| 24 | Yao, J6-Y2 (4) | Solde d'un joueur, essai du portefeuille | T : `playerBalance`, `testOperatorWallet` dans `BETS_OPS_API_ADDITIONS` (D-126) |
| 25 | Yao, J6-Y2 (5) | Noms Redis du back-office et de la présence | T : `platform-keys.ts`, `PLATFORM_REDIS_RIGHTS` (D-125) |

Bilan : **20 traitées (dont 2 doublons), 2 refusées, 3 renvoyées.**

**Compatibilité.** Rien ne casse : ajouts, versions nouvelles à côté (`…V2`), catalogues nouveaux (`…_ADDITIONS`) pour ne pas changer les comptes figés par l'API (47 routes), la passerelle (6 routes internes) et le testeur (20 alertes). Un seul resserrement : un `launchUrl` dont la requête porte `ticket=` est refusé (la passerelle n'en produit pas ; une première version qui exigeait aussi un vrai ticket dans le fragment faisait tomber la doublure du lanceur de Mariam : corrigée, la forme complète est `launchUrlKeepsTicketInFragment`). La v7 accepte désormais les deux codes dans `error` (elle ne les reçoit pas de la passerelle).

**Vérifié.** Depuis la racine, sur le dernier commit : `npm run typecheck` 0, `npm run lint` 0, `npm run build` 0, `npm test` 0 — **178 fichiers, 3 606 réussis, 3 échecs attendus, 16 à faire** (départ : 3 561). Avant le redémarrage, `npm run lint` avait été tué deux fois par manque de mémoire (machine partagée, aucune mémoire d'échange) ; mesuré, le pic d'ESLint n'est pas plus haut qu'à la base (1,8 Go contre 2,3 Go sur le même sous-ensemble). `test:integration` non lancé : aucun service ni migration ne change.

**Non vérifié.** Aucun service ne sert encore les routes ajoutées ; les contrats ne sont éprouvés que par leurs essais et leurs exemples. Le fichier de déclarations de `routes.ts` grossit (environ 650 Ko) avec les types gardés.

**Demandes aux autres** (détail : `PLAN.md` §8 bis, « Suites de J6-A3 »).
- **Yao** : servir les trois routes d'enrôlement (**urgent**, rejeu sans le jeton) ; brancher `initializeOperatorConfig`, `playerBalance`, `testOperatorWallet` à la place des `503` ; `KEY_ROTATION` validée sans appel ; publier `game.state` `OPERATOR`/`PLAYER` selon `gameStateBroadcastSchema` ; passerelle : lire `playerStateV2`, `drawParameterScheduleV2`, ajouter `displayName` à `state.sync` v8, porter `embedOrigin`, importer les noms Redis du contrat ; `PROTOCOL.md` : les deux codes sont dans `ERROR_CODES`.
- **Mariam** : servir `playerStateV2`, `drawParameterScheduleV2` et les trois routes d'exploitation ; lever `RECONCILIATION_DISCREPANCY` ; `displayName` facultatif dans `session/validate` 1.1 ; `walletStatementSchema` décrit dans `WALLET-API.md` §12 ; miroir des constantes de portée dans un essai de `db/`.
- **Koffi** : publier `game.state` `ROOM` à chaque écriture de `playState` ; remplacer `validateRoomEngineMessage` par `roomEngineBroadcastSchema`.
- **Inès** : écrans d'invitation et d'enrôlement, doublures depuis `BACKOFFICE_ADDITION_EXAMPLES` ; `BackofficeResponse<…>` au lieu de la double dérivation ; client de jeu : nouveau ticket par la page de l'opérateur (`readLaunchLocation`, `operator-page.ts`), puis `displayName`.
- **Seydou** : J6-S1, relire `playState` et `platform-keys.ts` ; à J6-A2, avec Awa, les huit alertes réservées dans `OPERATIONAL_ALERTS` et ses listes.

**Questions pour le décideur produit.** Aucune nouvelle. R-8 (format du pseudo masqué) et Q-27 restent ouvertes.
## 2026-12-05 — Inès — J6-I2 à J6-I6 : back-office branché sur la vraie API (`j6/ines-i2`)

Dossier touché : `apps/backoffice/` seulement (et cette entrée). Aucun contrat, aucun service, aucun essai de `tests/` modifié.

**Fait.**
- **Vraie API** : transport HTTP de même origine (mandataire de Vite `/bo/v1` → `VITE_BO_API_TARGET`, défaut `127.0.0.1:8090`), `X-CSRF-Token` = `me.csrf`, encodage des `GET` convenu, direct par SSE (événements `live`, chacun validé par le contrat). La **doublure** devient un mode de développement explicite (`?doublure`, `VITE_BO_API=double`) ou le repli quand aucune API ne répond en développement (bandeau) ; une construction de production parle toujours à l’API (`src/api/mode.ts`).
- **Lancement local** : `npm run dev:full -w @shivala/backoffice` (infra jetable si `DATABASE_URL` absent, migrations, `seed:demo`, `seed:demo-operators`, comptes, API, page sur `127.0.0.1:5473`) ; ordre à la main dans le README.
- **Écrans**, dans l’ordre de la fiche : A1 direct en continu, A2 mises de la manche (actualisées toutes les 2 s), A3 manches terminées, A4 pause de la salle (`OPEN` → `PAUSE_REQUESTED` → `PAUSED`, reprise ou annulation) et suspension d’un opérateur ; B1 réglages, annonces et plages, B2 proposition (contrôles avant envoi, préavis dit : 30 jours salle, 24 h limites liées), B3 file à deux (l’auteur n’a jamais « Valider »), B4 historique ; D1 recherche, D2 fiche (blocage, déblocage à deux, mises et mouvements, notes), D4 gains à verser, D5 vérification ; C1 synthèse et relevé mensuel, C2 journées, C3 par manche, C4, C5 exports, consolidé « indicatif », C6 taux ; E1 opérateurs (proposition de création, devise figée), E2 fiche et portefeuille (jamais de secret), E3 utilisateurs et rôles, E4 journal d’audit et chaîne. Routes « non disponibles » : état « Bientôt disponible » neutre, rien d’écrit. Une fenêtre de confirmation par action, code redemandé quand l’API l’exige, un `requestId` par contenu. Écrans chargés par module (premier chargement 139 kB).

**Vérifié sur la vraie pile** (PostgreSQL 5445, Redis 6385, API 18490, page 15473, `npm run play` sur 18180-18182/15373, Chromium 1440×900 et 390×844, `npm run check:api`, captures `apps/backoffice/docs/api-*.png` regardées) : connexion mot de passe + TOTP ; direct en continu avec les mises de Jon Do (exposition 2 200 000 F CFA = 5 000 × 40x + 2 000 × 1000x, pire cas −2 193 000 F CFA, conformes au §6.4) ; plages autorisées proposées par `superadmin`, **validées par `superadmin2`** (code redemandé), visibles en B1 et B4 ; l’auteur n’a pas de bouton « Valider » ; validation d’un **réglage** : « bientôt disponible » (503) ; blocage de Jon Do puis déblocage validé par la seconde personne ; manche réelle `VERIFIED`. **Pause** : avec un moteur en mode salle (`ENGINE_ROOM_ID=main`, configuration de salle posée à la main dans Redis, faute du service de mises en mode salle), pause → `PAUSE_REQUESTED` lu par le moteur, reprise → `OPEN` ; **`PAUSED` non atteint** : la manche ne se règle pas sans `bets.round_closed` (J6-M3). Depuis la racine : `typecheck` 0, `build` 0, `npm test` 3 600 réussis + 3 échecs attendus ; `npm run lint` tué par la mémoire de la machine (code 137, deux fois), `eslint` dossier par dossier : 0 partout.

**Pour Yao (défauts de l’API, non corrigés).**
1. `GET /bo/v1/rooms/{roomId}/settings` : `403` même pour un super-administrateur (`VIEW_SETTINGS` vise un opérateur, la route une salle : `mayPerform` refuse toujours) — aussi pour Awa (contrat). L’écran ne propose donc pas la lecture de la salle, seulement la proposition.
2. `GET /bo/v1/audit` omet les lignes dont l’action n’est pas au contrat (ici 23 lignes `game_config.inserted` du `seed:demo`) ; la vérification de chaîne dit « 1 à 34 intacte » sur les seules lignes servies.
3. Direct : un instantané de manche périmé (moteur arrêté) donne un multiplicateur public extrapolé sans borne (7 231x > `maxMultiplierCents`), sans signe de péremption.
4. `BACKOFFICE_PUBLIC_SALT` par défaut ≠ `PUBLIC_SALT` de `npm run play` : une manche réelle est `FAILED` en développement (`dev:full` passe le bon sel).

**Non fait / reste.** `PAUSED` de bout en bout et la validation d’un réglage (J6-M3) ; rapports, exports, solde, essai du portefeuille, versement (503) ; création d’opérateur jusqu’à la production (validation `OPERATOR_CREATION` en 503) ; secret montré une fois (rotation de clés sans contrat) ; suspension d’un opérateur non exercée à l’écran sur la vraie pile ; pas de lecteur d’écran réel. Tout ce que j’ai lancé est arrêté, base effacée.

## 2026-12-05 — Coordination : reprise après redémarrage ; J6-A3 et J6-I2 à I6 intégrés

- Le serveur a redémarré vers 6 h et arrêté les quatre agents ; leur travail était commité (Inès : 68 fichiers en cours, commités à la reprise). Tous relancés depuis leur transcription.
- Fusion de `j6/awa-contracts2` (lot J6-A3 : 25 demandes, D-119 à D-129, aucune question nouvelle) puis de `j6/ines-i2` (écrans I2 à I6 branchés sur la vraie API ; `npm run dev:full -w @shivala/backoffice`, page http://127.0.0.1:5473/). typecheck, lint, build verts ; `npm test` 3 645 réussis, 3 échecs attendus.
- `npm run lint` : eslint typé dépassait le tas par défaut de Node (≈ 2 Go) sur le dépôt entier, et le système le tuait quand trois agents tournaient. La commande racine donne désormais 5 Go à eslint (`node --max-old-space-size=5120 …/eslint.js .`).
- Suites : Yao (enrôlement du second facteur, défauts relevés par Inès, routes et `game.state` de J6-A3), Koffi (`game.state` `ROOM`), Inès (écrans d'enrôlement, types `BackofficeResponse`), Mariam et Seydou en cours.

## 2026-12-05 — Koffi — J6-K2 : `game.state` de la salle, droits Redis, pause et configuration de salle (`j6/koffi-k2state`)

Dossier touché : `services/engine/` seulement (et cette entrée). Aucun contrat modifié, aucun essai de `tests/` touché.

**Fait.**
1. **D-121.** À chaque écriture de la clé `playState`, le moteur publie dans le **même lot atomique** `game.state` portée `ROOM`, audience `ALL`, même `sinceMs`, sans `requestId`, auteur ni motif (`OPEN` au premier démarrage d'une salle, `PAUSE_REQUESTED`, `PAUSED`, `OPEN` à la reprise ; rien pour une commande sans effet ou rejouée, rien pour un successeur qui démarre dans une salle déjà en pause). `validateRoomEngineMessage` retiré : toute diffusion du moteur d'une salle est vérifiée par `roomEngineBroadcastSchema`. Essais : `round-machine.game-state.test.ts` (7), ordre mis à jour dans `round-machine.pause.test.ts`.
2. **D-125.** Les noms du moteur viennent tous de `roomRedisKeys` / `roomRedisStreams` / `roomPubSubChannels` ; le moteur n'appartient à aucune famille de `PLATFORM_REDIS_RIGHTS` et n'y touche pas. **Défaut trouvé et corrigé** : le script d'écriture déclarait le canal de diffusion comme une **clé** ; sous un compte Redis restreint aux noms de la salle, la première écriture était refusée (`NOPERM`). Le canal passe en argument (`ARGV`). Preuve : `redis/engine-room-state.integration.test.ts` fait tourner le moteur sous un compte ACL limité à sa salle (configuration en lecture seule `%R~`, canal `&`, rien de global ni de la plateforme) : manches, pause, panne, reprise, sans un refus ; le même compte est refusé sur la configuration, un ticket, la présence, le back-office, une session, un flux global.
3. **Constats d'Inès (J6-I4).**
   (a) **Moteur en mode salle sans configuration de salle : il ATTEND** (c'était déjà le cas, en silence après une ligne). Ni verrou, ni époque, ni graine, ni manche ; `standby_without_game_config` aussitôt puis toutes les 30 s (`roomId`, `reason` `MISSING`/`INVALID` + `invalidFields`, `configKey` = `shivala:room:main:config:current`, `expectedEvent` = `bets.room_config_published`, `waitedMs`) ; `standby_game_config_found` à l'arrivée. Il ne lit jamais la configuration mono-opérateur. Choix d'attendre plutôt que refuser : démarrer avant le service de mises n'est pas une panne, et un refus (code 65, « ne pas relancer ») bloquerait un superviseur. Documenté dans `services/engine/README.md` (`RUNBOOK.md` n'est pas à moi seul).
   (b) **`PAUSE_REQUESTED` → `PAUSED`** : vérifié sur Redis réel avec un faux règlement. Le passage se fait au règlement de la manche en cours, **et seulement** sur `bets.round_closed` lu sur `shivala:room:main:stream:bets-events` (champ `payload`), conforme à `betsEventSchema` de `@shivala/protocol/multi-operator`, avec `roomId: "main"`, le `roundId` de la manche en cours et `voided` égal à son sort. Dix minutes sans cette clôture : la salle reste `PAUSE_REQUESTED` (la manche attend en `CRASHED`). Ne la font pas avancer : clôture sur le flux global `shivala:stream:bets-events`, sans `roomId`, d'une autre salle, d'une autre manche, au mauvais `voided`. Avec la bonne clôture : `PAUSED` au pas suivant, dans le lot du règlement. **Côté moteur, rien ne manque** : Inès voyait l'effet de l'absence de J6-M3.

**Vérifié (depuis la racine, dernier code).** `typecheck` 0 ; `npm test` 0 — 183 fichiers, **3 656 réussis**, 3 échecs attendus, 16 à faire (départ 3 645) ; `lint` 0 ; `build` 0. Essais d'intégration du moteur (`npm run test:integration -- services/engine`, PostgreSQL 5446, Redis 6386) : passe parallèle 5 fichiers, 53 réussis ; passe exclusive 2 fichiers, 29 réussis. `test:integration` complet non lancé (machine partagée). Infrastructure arrêtée et effacée.

**Non vérifié.** Ni le service de mises ni la passerelle ne tournent encore en mode salle : le bout en bout avec le vrai service de mises reste à faire après J6-M3.

**Demandes aux autres.**
- **Mariam (J6-M3, mode salle)** — exactement ce dont la pause a besoin : (1) publier la configuration de salle dans `shivala:room:main:config:current` (`roomGameConfigSnapshotSchema`, `roomId: "main"`) et `bets.room_config_published` sur `shivala:room:main:stream:bets-events` ; (2) pour **chaque** manche terminée (`engine.round_crashed` ou `engine.round_voided` lu sur `shivala:room:main:stream:engine-events`, groupe `bets`), écrire **sur ce même flux de salle** `bets.round_closed` avec `roomId: "main"`, `roundId`, `voided` = `true` seulement pour une manche invalidée, champ `payload`. Sans (2), toute pause reste `PAUSE_REQUESTED` et aucune manche suivante ne s'ouvre. (3) Le compte Redis du service de mises n'a pas à toucher `play-state` (écrit par le moteur seul) : lire la clé pour refuser les mises suffit.
- **Yao** : `game.state` `ROOM` arrive sur `shivala:room:main:pubsub:broadcast`, enveloppe `{ audience: { kind: "ALL" }, message: { type: "game.state", scope: "ROOM", state, sinceMs } }` ; la clé `play-state` reste la source de vérité pour `state.sync`.
- **Seydou (J6-S1)** : le compte du moteur d'une salle et ses motifs ACL sont dans l'essai d'intégration ci-dessus et dans le README du moteur ; à reprendre pour le fichier de droits.
- **Awa** : aucune demande de contrat. Remarque : le tableau de D-091 gagnerait une ligne `playState` (moteur : écriture ; mises, passerelle, back-office : lecture) et la mention « le canal de diffusion n'est jamais déclaré comme clé d'un script ».

## 2026-12-05 — Coordination : suite de J6-K1 intégrée (Koffi)

- Fusion de `j6/koffi-k2state` : `game.state` portée `ROOM` (D-121), correction `NOPERM` du script d'écriture sous un compte Redis limité à la salle (D-125), moteur en mode salle qui attend sa configuration au lieu de tourner à l'aveugle. typecheck, build verts ; `npm test` 3 656 réussis, 3 échecs attendus ; lint vert sur la branche de Koffi (même base, moteur seul), non relancé ici faute de mémoire libre.
- Pour Mariam (transmis) : le passage à `PAUSED` ne vient que de `bets.round_closed` (`roomId: "main"`) dans `shivala:room:main:stream:bets-events`, et la configuration de salle de `bets.room_config_published`.

## 2026-12-05 — Coordination : fin de J6-M3 et J6-M4 intégrées (Mariam)

- Fusion de `j6/mariam-m3b` : mode salle des mises (`ENGINE_ROOM_ID=main`, `bets.room_config_published`, `bets.round_closed`), routes `/ops/v2` par opérateur, fil et mesures avec devise, `drawParameterSchedule` v2 ; rapports, clôtures, relevé mensuel, consolidé indicatif et exports CSV dans `@shivala/bets/reports` (J6-M4). Essai à deux opérateurs avec le vrai moteur en mode salle : soldes égaux à `wallet_tx` (Jon Do 5 006 200 F, Jane Doe 4 999,56 €), pause jusqu'à `PAUSED`.
- typecheck, build verts ; `npm test` 3 674 réussis, 3 échecs attendus ; lint des dossiers de Mariam vert (lint complet tué faute de mémoire pendant que deux agents tournent ; à relancer machine libre).
- `test:integration` complet non relancé depuis le protocole 8 : attend les adaptations de Seydou.
- Choix de Mariam à faire valider : nombre de manches d'une journée = manches de la salle terminées dans la journée (§6 ne le définit pas).
- Activer le mode salle dans `npm run play` : notes de Mariam (variables, données neuves, opérateur `demo-eur`) ; à faire par le coordinateur une fois Yao intégré.
- Pour Yao (suite) : brancher les fonctions `reports/*`, `createExport`, `readExportStatus`, `readExportFile` et les routes `/ops/v2` à la place des 503.
## 2026-12-05 — Seydou — suites de la vague 1 : essais basculés, essai à 7x, essais sensibles à la charge, EC-55, client en version 8 (`j6/seydou-w1`)

Dossiers touchés : `tests/` ; hors de mes dossiers, **seulement** la ligne EC-55 du tableau des écarts de `docs/PLAN.md` (état tenu là) et cette entrée. Les écarts EC-59 à EC-70 sont tenus dans `TEST-REPORT.md`, que je n'ai pas modifié ici : leur état est ci-dessous. Branche fusionnée avec `j3/integration` trois fois (J6-I7, puis vague 2, puis J6-M3/M4 et J6-A3).

**1. Les sept essais basculés par le coordinateur.**
- **EC-59, EC-61, EC-62, EC-66** (`launcher.test.ts`) : confirmés ; ils ne lisaient que le texte du script, j'ai ajouté de quoi les **exécuter** : la commande de solde affichée, avec ses seules variables, lit 5 000 000 F chez un Bet360 simulé (et sans elles est refusée) ; le lanceur, lancé jusqu'à sa construction dans une copie (sans `npm`), refuse un `DATABASE_URL` et un `REDIS_URL` d'une autre machine avant toute construction, accepte `127.0.0.1` et `localhost`, et finit sur « Tout est arrêté. », code 1 ; EC-66 : le client lit bien `VITE_PUBLIC_SALT`, le moteur `PUBLIC_SALT`. Reste d'EC-61, mineur : les journaux de `.play/logs/` sont écrasés à chaque lancement.
- **EC-69 (nouveau, mineur ; coordinateur)** : le garde-fou d'EC-62 juge le texte, pas l'hôte : `redis://127.0.0.1.cache.example:6379`, `redis://127.0.0.1@cache.example:6379` et `postgres://u:p@127.0.0.1:5432/db?host=db.example` passent (`it.fails`). Correction : `new URL`, comparer le nom d'hôte, refuser un paramètre `host`.
- **EC-65** : confirmé, mais l'essai ne prouvait pas toujours son nom : une manche arrêtée au-dessus de 8,4x faisait d'un essai « à travers l'arrêt » un essai « pendant la course », sans le dire ; son nom décrivait le défaut. Désormais la manche est choisie dans la chaîne ([3x, 6x)), l'essai **vérifie** que l'arrêt tombe pendant l'absence, et il est renommé « EC-65 CLOSED — … never shows a multiplier the round did not reach ».
- **EC-67** : confirmé, et l'avertissement est maintenant exigé **dans l'écran** (360 × 740) en haut et en bas de page. **EC-68** : confirmé (liens, listes et boutons ARIA comptés aussi).
- **EC-70 (nouveau, mineur ; Inès)** : le pied rendu collant pour EC-67 recouvre le centre du bouton de mise du second panneau sur le premier écran d'un téléphone (« action » 322 × 54, centre à y = 717 : `elementFromPoint` y trouve `footer.foot`) ; `it.fails`.
- `bench.ts` (`{ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' }`) : juste ; le banc nomme la simulation, les verrous de D-097 ne sont pas contournés (environnement littéral, pas celui du terminal).

**2. L'essai « hidden 2 s within the race… »** : la précondition « une manche à 7x dans les 25 suivantes » est remplacée par la **lecture de la chaîne en avance** (fichier de chaîne de la pile et sel public, le même oracle que pour tous les points d'arrêt vérifiés) : l'essai attend la première manche de la chaîne qui convient, au plus 120 manches (aucune à 7x en 120 : ~1,7e-8), délai de l'essai calculé en conséquence. Les cinq autres essais du fichier qui attendaient une manche longue font de même.

**3. Essais sensibles à la charge** (causes mesurées pendant que les autres agents travaillaient, charge 4 à 16) :
- `opening-race` (EC-54) : la première mise de la série passait par un chemin froid (première connexion, premier appel au portefeuille) et dépassait les 650 ms de mise utiles. Phase de mises de 1 500 ms, une mise de préchauffage sur la première manche **dont la première réponse compte encore pour EC-54** (jamais `ROUND_NOT_FOUND`), temps de chaque mise rapporté ; les essais d'afflux (EC-57) gardent 700 ms. Seul : 3 sur 3, 40 à 130 ms par mise.
- **Client dans Chrome** : (a) le moteur unique de la pile perdait son verrou sous la charge (`engine_lock_lost`, sortie 70) et, sans moteur de secours, plus aucune manche : tous les essais suivants expiraient sur « a new round ». Verrou de 15 s dans les deux fichiers du client (la reprise n'y est pas le sujet ; elle l'est dans `takeover` et `service-crashes`). (b) Texte peint en retard sur la courbe : borne de 250 ms **en retard** (jamais en avance : 60 ms), et après un gel, la valeur tenue au réveil (correction d'EC-65) admise dans la seconde qui suit. (c) Au-delà de l'arrêt : borné par l'arrivée **mesurée** de `round.crashed` à la page, jamais moins strict que 60 ms. (d) `client-screen` : libellé « Annuler la mise » attendu (5 s au plus) ; solde réécrit relu dans la même évaluation.
- `secrecy` : moins de captures que de manches à charge 16 (21 pour 25) : l'observation continue, bornée à 90 s, jusqu'à dépasser le nombre de manches. `processes.ts` : 60 s pour qu'un processus dise READY (20 s dépassées à charge 12). `stack.ts` : sorties des processus gardées si `S1_PROC_LOG_DIR` est posé (c'est ce qui a montré le verrou perdu).
- **Pour Inès** (`renderer.test.ts`, « ends a round in one take », 4,97 s seul à charge 3) : le coordinateur lui a donné un délai propre de 30 s ; je recommande en plus de l'alléger : ~4 800 images enregistrées, et un `expect` par entrée de chaque journal de dessin pour la couleur rouge ; rassembler les écarts dans un tableau et un seul `expect` par image (ou par essai), et ne pas avancer de 10 ms au-delà de la durée d'une image de la prise.

**4. EC-55** : trois passages complets consécutifs (après mes corrections, fusion de la vague 2) : **aucun entièrement vert**. Passe exclusive : verte aux passages 1 et 3 (161 réussis, 4 attendus), un échec au 2 (au-delà de l'arrêt, 70 ms, corrigé ensuite). Passe parallèle : 444 réussis et 1 ou 2 échecs à chaque fois, **aucun dans `tests/`** :
- **Koffi** : `services/engine/src/redis/engine-redis.adapters.suite.ts` « a series of rounds… » dépasse 30 s **3 fois sur 3** (et 2 sur 2 la veille) : délai propre (≥ 90 s) ou moins de manches. Et, à trancher : un moteur seul qui perd son verrou sous la charge s'arrête pour de bon (sortie 70) même si personne ne l'a pris ; sans superviseur ni secours, le jeu s'arrête.
- **Mariam** : `db/src/bets.integration.test.ts` « accepts every transition… » (30 s, 1 sur 3 ; 2 sur 3 la veille) ; vus une fois : `services/bets/src/placement.integration.test.ts` « tells the activation listener once… » (aucune activation au retour de `placeBet` : l'écouteur est-il appelé après la réponse ?) et `services/bets/src/engine-stream.integration.test.ts` (entrée illisible mise de côté).
- **Yao** : `services/gateway/src/session-registry.integration.test.ts` « COUNTER AND HOLDER LOST… » (régression du compteur comptée 0 fois au lieu de 1, une fois).

**5. Client en version 8 (J6-I7, demande du coordinateur).** `browser.ts` : tout ce que reçoit la page est jugé par les schémas de la version 8 ; `CLIENT_FRAME_KEYS` (`session.open` : `credential`, `operatorId`, `protocolVersion`, `type`) et, en plus, chaque trame de la page doit passer le schéma strict `protocolV8.clientMessageSchema` (ce qui juge aussi l'intérieur de `credential`). `client-screen` : ouverture en version 8, opérateur `demo-xof`, `credential` `{ kind: 'TOKEN', token }`, session en XOF exposant 0 ; la recherche des mots interdits laisse le `credential` de côté, que le schéma strict juge ; les deux attaques par seconde connexion envoyées en version 8. 14 sur 14.

**6. Trous évidents de couverture de la vague 1** (pour J6-S1 à S3 et les propriétaires ; rien écrit) :
- J6-Y1 : rejeu d'un appel signé du lanceur sur **deux** passerelles (le nonce est-il partagé ?) ; deux présentations **simultanées** d'un même ticket ; lancement pour un opérateur suspendu ou fermé ; exclusion ou suspension oubliée au redémarrage d'une passerelle (connue, sans essai qui la constate) ; taille et débit des appels au lanceur.
- J6-M1 : écritures **concurrentes** dans `audit_log` (chaîne fourchue ?) ; portée à deux opérateurs `A,B` et valeurs de portée hostiles ; fuite de portée par une connexion réutilisée d'un pool (au-delà de `SET LOCAL`) ; migration sur un volume réaliste.
- J6-M2 : HTTPS jamais essayé ; rotation à deux clés valides côté connecteur ; montants EUR près des bornes.
- J6-K1 : commande ancienne réécrite après une bascule (effet double, connu) sans `it.fails` qui le constate ; pause de bout en bout à travers passerelle et service de mises (vague 2).
- J6-I1 : rien contre l'API réelle (J6-Y2 maintenant là) ; expiration de session et oubli de la valeur anti-falsification ; aucun lecteur d'écran réel.

**Vérifié.** Depuis la racine, après la dernière fusion (`5cb8106`) : `typecheck` 0, `lint` 0 (une première exécution tuée faute de mémoire, la seconde verte), `build` 0, `npm test` 0 — **185 fichiers, 3 677 réussis, 4 échecs attendus (dont EC-69), 16 à faire**. Après cette dernière fusion, la passe parallèle des fichiers de `tests/` (7 fichiers, 22 réussis, 2 attendus) ; les trois passages complets ont tourné sur la fusion précédente (`c71b2e6`).

**Non vérifié.** EC-55 vert : impossible tant que les essais de Koffi et de Mariam ci-dessus expirent ; `client-degraded` avec la dernière borne (arrivée de `round.crashed`) n'a tourné qu'une fois dans une passe complète.

## 2026-12-05 — Coordination : suites de la vague 1 intégrées (Seydou) ; EC-69 fermé

- Fusion de `j6/seydou-w1` : sept essais basculés confirmés (quatre renforcés, exécution réelle du lanceur), essai 7x déterministe (lecture de la chaîne à l'avance), essais sensibles à la charge corrigés (`opening-race`, client dans Chrome, `secrecy`, `processes.ts`), `client-screen` en protocole 8, EC-69 et EC-70 ouverts.
- EC-69 fermé : le garde-fou d'adresse de `scripts/play.sh` juge l'hôte (après le dernier `@`, sans le port) et refuse un paramètre `host`/`hostaddr`, en bash seul (l'essai lance le script sans `node`). EC-70 (pied collant sur téléphone) reste pour Inès.
- typecheck, lint (complet, machine libre), build verts ; `npm test` 3 678 réussis, 3 échecs attendus (EC-70 compris).
- EC-55 : 0 passage complet vert sur 3 ; restent les délais d'essais de Koffi (`engine-redis.adapters.suite` « a series of rounds », 3 sur 3), de Mariam (`db/bets` « transitions », `placement`, `engine-stream`) et de Yao (`session-registry`). Pour Koffi aussi : un moteur seul qui perd son verrou s'arrête pour de bon.

## 2026-12-05 — Coordination : enrôlement du second facteur et défauts de l'API intégrés (Yao)

- Fusion de `j6/yao-y3fix` : enrôlement en trois étapes (D-120 : invitation 24 h, début, confirmation, secrets et codes de secours montrés une fois), quatre défauts relevés par Inès corrigés (réglages de la salle lisibles, audit des lignes système, multiplicateur borné et `null` moteur arrêté, sel public aligné sur `npm run play`), `game.state` opérateur et joueur, `displayName`, `embedOrigin`, rotation de clés, client des routes D-126.
- typecheck, lint, build verts ; `npm test` 3 692 réussis, 3 échecs attendus.
- Yao a été bloqué par une demande d'autorisation restée sans réponse : son entrée de journal n'a pas été écrite (ce résumé la remplace) et sa base a été arrêtée par le coordinateur. Relancé pour brancher rapports, exports, `/ops/v2`, `/internal/v2`, `playerStateV2` et `drawParameterScheduleV2`.

## 2026-12-05 — Yao — les 503 remplacés par J6-M3/J6-M4 ; `/internal/v2` v2 dans la passerelle ; ordre de la création d'un opérateur (`j6/yao-y3fix`)

Dossiers touchés : `services/backoffice-api/`, `services/gateway/`, cette entrée ; à la racine, `package-lock.json` (une ligne : `@shivala/bets` devient une dépendance de l'API). Ni `services/bets/`, ni `db/`, ni `tests/`, ni un contrat.

**Fait.**
- **Rapports** `reports/summary`, `days`, `monthly`, `consolidated` : fonctions de `@shivala/bets/reports` dans la transaction de la requête (rôle `shivala_backoffice`, portée fixée) ; `ReportScopeError` → `403`.
- **Exports** : `POST /bo/v1/exports` → `createExport` (construit et rangé aussitôt ; audit `EXPORT_REPORTS` avec l'empreinte) ; `GET /bo/v1/exports/{id}` → `readExportStatus` ; `GET /bo/v1/exports/{id}/file` (le `downloadPath`) → `readExportFile` : session vérifiée, `EXPORT_REPORTS`, lien non expiré, `text/csv`, `x-content-sha256`, audit `EXPORT_DOWNLOADED`.
- **Routes `/ops/v2`** : solde (`players/balance`), essai du portefeuille (`wallet/test`), validation d'un réglage (`config/apply`), versements (`refused-credits/payouts`) passaient déjà par le client signé ; ils répondent dès que le service de mises sert la route. **Création d'un opérateur** : branchée (`operators/config/initialize`), voir l'accord ci-dessous.
- **Passerelle** : `playerStateV2` (limites de l'opérateur et état du jeu durables, la salle lue par la passerelle) et `drawParameterScheduleV2` (`maxBet`, `maxPayoutPerBet` en vigueur) demandés sur `/internal/v2` ; un `404` du service de mises (`NOT_SERVED`) ramène, une fois pour toutes, aux routes de J6-Y1 (`bets_route_not_served`) ; un autre refus de `playerStateV2` ne vaut que pour l'appel. `BETS_INTERNAL_API_VERSION` reste `v1` par défaut (`npm run play` et le banc du testeur inchangés) ; `v2` est utilisable.

**Accord avec Mariam : ordre des deux écritures de la création d'un opérateur** (sans changer `services/bets/`, d'après `initializeOperatorConfig` de `src/ops-v2.ts`, qui exige un opérateur déjà en base, vérifie sa devise et rejoue par `changeRequestId`) :
1. l'API, dans **une** transaction validée : contrôles d'une validation (deux personnes, réauthentification, plages, salle), puis `operators` (`DRAFT`), `operator_allowed_ranges` et `operator_fee_rates` marqués du `change_request_id` ;
2. l'API appelle `/ops/v2/operators/config/initialize` (`requestId` de la validation, `changeRequestId`, configuration initiale, auteur et validateur) ; le service de mises écrit les sept clés sous `shivala_config`, une fois ;
3. l'API écrit la décision `APPROVED` et sa ligne d'audit.
Un échec à l'étape 2 (`503`, ou un refus : `SCOPE_UNKNOWN` → `404`, `ALREADY_INITIALIZED` ou `CURRENCY_MISMATCH` → `409`) laisse la demande **proposée** et l'opérateur `DRAFT` **sans configuration** (aucun joueur ne peut y jouer) ; une nouvelle validation reprend à l'étape 2 (l'étape 1 reconnaît l'opérateur qu'elle a créé par son `change_request_id`) et le service de mises rend `APPLIED` au rejeu. **Mariam : à confirmer dans ton entrée** ; si tu préfères que `initializeOperatorConfig` crée aussi l'opérateur, c'est un changement de contrat pour Awa.

**Routes encore en `503`** : aucune quelles que soient les données. En `503` tant que le service de mises ne répond pas la route appelée : validation d'un réglage, d'une création d'opérateur, versement, solde (aussi `WALLET_UNAVAILABLE`), essai du portefeuille.

**Vérifié.** `bets-wiring.integration.test.ts` : l'API contre le **vrai serveur HTTP** du service de mises (`createBetsHttpServer`, routes `opsV2`, base du fichier d'essai, connexion membre de `shivala_config`) : rapports dans la portée (`403` pour un autre opérateur, un opérateur inexistant, le consolidé sans droit), export construit, relu, fichier téléchargé à l'empreinte près et audité deux fois, réglage appliqué avec auteur et validateur, création d'opérateur interrompue puis reprise (sept clés, une décision), solde `503` et essai échoué inscrit faute de portefeuille dans le processus (essai sans l'authentification interne : `InternalCallVerifier` n'est pas exporté par `@shivala/bets`). Passerelle : `gateway.bets-v2.test.ts` (doublure). Depuis la racine : `typecheck` 0, `build` 0, `lint` 0, `npm test` **3 695 réussis, 3 échecs attendus** ; `test:integration` complet (PostgreSQL 5443, Redis 6383) **vert** : passe partagée 470 réussis, 2 attendus ; passe exclusive 161 réussis, 4 attendus.

**Pour Mariam.** (1) Accord ci-dessus. (2) Quand tu serviras `…/players/state-v2`, ajoute-le à `BETS_GATEWAY_PATHS` (aujourd'hui seul `drawParameterScheduleV2` y est) : sinon `401`, que la passerelle traite comme un refus d'un appel (elle revient à `playerState`, sans casser la session). **Pour Awa.** Les demandes du README du service (droit de lecture d'une salle, événement d'audit des lignes des services, « moteur muet » au direct, noms Redis de l'enrôlement, `parameters.schedule` v8 depuis `drawParameterScheduleV2`). **Pour Inès.** Le fichier d'un export est à `downloadPath` (`GET`, même cookie, pas d'en-tête anti-falsification) ; `GET /exports/{id}` demande une réauthentification de moins de 5 min (`EXPORT_REPORTS`). **Pour le coordinateur.** Passer `npm run play` et le banc à `BETS_INTERNAL_API_VERSION=v2` est possible ; non fait ici (scripts et essais hors de mes dossiers).

## 2026-12-05 — Coordination : branchements de l'API du back-office intégrés (Yao)

- Fusion de `j6/yao-y3fix` (suite) : rapports, exports (`GET /exports/{id}/file` ajouté), solde, essai du portefeuille, validation d'un réglage, versements et création d'opérateur passent par `@shivala/bets/reports` et `/ops/v2`. Plus aucune route en 503 par principe : seulement quand le service appelé ne répond pas. Passerelle prête pour `/internal/v2` (`BETS_INTERNAL_API_VERSION`, `v1` par défaut, repli si `playerStateV2` manque).
- typecheck, build verts ; `npm test` 3 695 réussis, 3 échecs attendus. Chez Yao sur la même base : lint vert et `test:integration` complet vert (470 + 161) — premier passage complet entièrement vert depuis le protocole 8.
- Pour Mariam : servir `playerStateV2` (et l'ajouter à `BETS_GATEWAY_PATHS`), confirmer l'ordre de création d'un opérateur (DRAFT → `initialize` → décision). Pour Awa : demandes de contrat au README de `services/backoffice-api/`.
- Suite coordinateur : mode salle et second opérateur dans le lancement de démonstration.
## 2026-12-05 — Inès — J6 : écrans d'enrôlement (D-120), types du contrat, EC-70, `renderer.test.ts` (`j6/ines-enrol`)

Dossiers touchés : `apps/backoffice/`, `apps/game-client/` ; hors d'eux, **un seul mot** dans `tests/` (EC-70, `it.fails` → `it`) et cette entrée.

**Fait.**
1. **Enrôlement (D-120).** Administration (E3) : « Inviter » sur un compte actif non enrôlé et aussitôt après une création ; code redemandé ; lien `<back-office>/enrolement#invitation=<jeton>` **affiché une fois** avec « Copier le lien » ; réponse rejouée (`invitationToken: null`) : « Lien déjà remis », et « Émettre une nouvelle invitation » ; `409` expliqué. Page publique `/enrolement` : jeton lu dans le fragment et **effacé de la barre d'adresse avant tout appel** ; étapes 2 et 3 sans session ni `X-CSRF-Token` ; mot de passe saisi deux fois ; **QR code dessiné dans la page** par un encodeur maison (`src/enrol/qr.ts`, niveau M, versions 1 à 40 : vecteurs de la norme, et 250 symboles relus par le lecteur QR d'OpenCV) ; clé à la main ; dix codes de secours une fois (copier, télécharger en texte, case « en lieu sûr » avant la connexion). Refus : lien plus valable (expiré, utilisé, remplacé, compte désactivé — l'API ne dit pas lequel, la page le dit ainsi), code refusé, secret expiré (15 min : retour au mot de passe), compte verrouillé, trop de tentatives. La doublure sert les trois routes. `npm run check:enrolment`.
2. **Types** : `ResponseOf<T>` = `BackofficeAnyResponse<T>` du contrat ; la table de schémas de l'application est supprimée ; client et doublure sur `BACKOFFICE_API_ALL`.
3. **EC-70** : sur téléphone, « argent fictif · 18+ » sous le nom du jeu (haut) et dans le pied à la fin de la page, à sa place (plus de pied collant) ; la bande des dernières manches ne montre que les pastilles entières (une pastille coupée était sous les boutons du son et de l'équité : l'essai l'aurait vu après assez de manches). Essai de Seydou passé à `it`.
4. **`renderer.test.ts`** (« ends a round in one take ») : un dessin par image au lieu de trois, un `expect` par image (défauts rassemblés et nommés avec leur image) ; **3,4–4,0 s → 1,6–2,0 s** (charge 2 à 3) ; un défaut planté est signalé avec son image.
5. `dev:full` : s'arrête aussitôt sur un signal (il annonçait à tort « un service s'est arrêté »).

**Vérifié sur la vraie pile** (PostgreSQL 5445, Redis 6385, API 18490, page 15473, Chromium) : `superadmin` crée `enrole.…@demo.shivala.invalid` (demo-xof, service client) et l'invite ; dans un autre navigateur (390×844) la personne ouvre le lien (adresse sans fragment ensuite), choisit son mot de passe, lit le secret, un code faux (refus affiché) puis le bon calculé par le script à partir du secret affiché ; dix codes, fichier téléchargé relu ; **connexion** du nouvel utilisateur (mot de passe + code) ; le même lien est ensuite refusé ; une seconde invitation finit « Compte verrouillé » au cinquième code faux (401 ×4 puis 423) ; le QR code de la capture, relu par OpenCV, rend l'URI `otpauth://` du secret affiché ; le jeton n'apparaît dans aucune adresse demandée. Captures `apps/backoffice/docs/enrolement-*.png`. **EC-70** : serveur scripté, 360×740, 375×667, 390×844, 412×915, aucune commande couverte en haut ni en fin de page, rien sous 44 px ; `client-degraded` entier sur la vraie pile : 14 réussis, 1 échec attendu (791 s) ; captures `apps/game-client/docs/ec70-mobile-*.png`. Depuis la racine : `typecheck` 0, `npm test` 0 (**3 725 réussis**, 3 échecs attendus, 16 à faire), `lint` 0 (une fois), `build` 0 (premier chargement du back-office 142 kB). Tout ce que j'ai lancé est arrêté, base effacée.

**Pour Yao (et Awa).** `createUser` rend `invitationExpiresAtMs` (création + 24 h) alors qu'aucune invitation n'existe avant `issueInvitation` : valeur trompeuse (mon écran l'affichait ; il ne le fait plus). À rendre `null` ou retirer à J6-A2. Rien d'autre de faux vu sur les trois routes.

**Non fait / reste.** Pas de lecteur d'écran réel ; le déploiement doit servir `index.html` pour `/enrolement` (README) ; la doublure ne permet pas de se connecter après un enrôlement (elle n'est pas l'API).

## 2026-12-05 — Coordination : écrans d'enrôlement et EC-70 intégrés (Inès)

- Fusion de `j6/ines-enrol` : invitation et page publique d'enrôlement (QR code dessiné par un encodeur maison, relu par OpenCV), types `BackofficeResponse` du contrat, EC-70 fermé (pied non collant sur téléphone, bande des manches sans pastille coupée), `renderer.test.ts` deux fois plus rapide, `dev:full` qui s'arrête net.
- typecheck, build verts ; `npm test` 3 728 réussis, 3 échecs attendus ; lint vert chez Inès sur la même base.
- Pour Yao et Awa : `createUser` renvoie `invitationExpiresAtMs` alors qu'aucune invitation n'existe encore.

## 2026-12-05 — Coordinateur — `npm run play:full` : le jeu et le back-office ensemble, en mode salle (`j6/coord-playfull`)

Fichiers : `scripts/play-full.sh`, `scripts/play-full-helpers.mjs`, `package.json` (scripts `play:full`, `play:full:code`, `play:full:effacer`), `.gitignore` (`.play-full/`), `docs/DEMO.md`, `docs/demo/`. `scripts/play.sh` et `tests/` inchangés.

**Fait.** `npm run play:full` (développement seulement, garde-fous de `play.sh` : D-097, garde par hôte d'EC-69, refus d'un port pris, Ctrl+C, journaux `.play-full/logs/`) démarre son propre PostgreSQL et son propre Redis (5433, 6380, dossier `$TMPDIR/shivala-play-full-*`, base `shivala_full`, chaîne `.play-full/seed-chain.full.json`), migrations, `seed:demo`, `seed:demo-operators`, un accès membre de `shivala_config` (`BETS_CONFIG_DATABASE_URL`), les comptes du back-office ; puis Bet360 simulé (Jon Do, 7082), opérateurs simulés (`demo-eur` 7084), mises (7081) et moteur en salle `main`, passerelle (7080, `BETS_INTERNAL_API_VERSION=v2`, `GATEWAY_OPERATORS` demo-eur, clé de lanceur demo-eur), jeu (7273), API du back-office (7090, clés `/ops/v2` signées) et sa page (7473), et une page d'accueil (7070) qui joue le site des opérateurs (Jane par ticket via `POST /sim/launch`). Tous les ports : variables `PLAY_FULL_*_PORT`. `npm run play:full:code` donne le code à usage unique ; `npm run play:full:effacer` efface ses données (pas celles de `play`).

**Vérifié de bout en bout** (Chromium sans tête, ports 27xxx, après fusion de `j3/integration`) : démarrage 79 s à froid, 57 s ensuite ; Jon Do mise 1 000 F et encaisse (1 010 F, solde 5 000 010 F) ; super-administrateur connecté (code calculé) ; direct et A2 : mise de Jon visible, carte EUR vide ; pause → `PAUSE_REQUESTED` → `PAUSED` (Redis, back-office, bandeau « Le jeu est en pause » du jeu, aucune manche en 8 s) → reprise → nouvelle manche en 1,7 s ; réglage `maxBet` de demo-xof proposé par `superadmin`, validé par `superadmin2`, écrit avec auteur et validateur ; synthèse, journées, consolidé affichés ; relance avec données gardées ; Ctrl+C propre ; seconde instance refusée. Captures : `docs/demo/`.

**Échoué / manques (services non modifiés).**
- **Yao** — `services/gateway/src/session-verifier.ts` : en mode simulé, seul le jeton signé `shsim1` est lu ; le jeton opaque d'un opérateur simulé (`shop1.…`, D-111, D-129) est refusé `TOKEN_MALFORMED` sans demander au portefeuille de l'opérateur. Le lanceur répond donc `TOKEN_REFUSED` à `demo-eur` : **Jane Doe ne peut pas jouer** (12,34 € non vérifiés).
- **Awa / Yao** — `earliestSettingEffectiveAtMs` (`packages/protocol/src/backoffice/change-requests.ts`) rend exactement validation + 24 h ; la base (`game_config_draw_parameter_notice`) juge à son propre instant, un peu plus tard : un réglage proposé « au plus tôt » est toujours refusé `NOTICE_TOO_SHORT` à la validation. Contourné dans DEMO.md (date explicite).
- **Mariam** — `/internal/v2/players/state-v2` non servi (401 avec les clés internes) : la passerelle revient à `playerState` (journal `bets_call_failed`), sans effet visible.

## 2026-12-05 — Awa — Réglage « au plus tôt » refusé par la base : marge explicite (D-130) (`j6/awa-notice`)

Fichiers : `packages/protocol/src/backoffice/change-requests.ts`, `examples.ts`, `backoffice.test.ts` ; `docs/DECISIONS.md` (D-130), `docs/BACKOFFICE.md` (B2), `docs/DEMO.md` (§ e et § 8). Aucun fichier de service, de base ni d'application.

**Défaut.** `earliestSettingEffectiveAtMs` rendait validation + 24 h exactement (horloge de l'API) ; la base recompte à l'insertion, à son horloge, un appel plus tard : toujours `NOTICE_TOO_SHORT`.

**Règle retenue (D-130).** `SETTING_NOTICE_CLOCK_MARGIN_MS` = 60 000. Au plus tôt, pour une clé liée : validation + 24 h + 60 s ; salle (Q-35) : validation + 30 jours, inchangé ; autre clé : la validation. Nouvelle fonction `settingNoticeRefusal(scope, keys, effectiveAtMs, approvedAtMs)` → `'OPERATOR_NOTICE_TOO_SHORT' | 'NOTICE_TOO_SHORT' | null` : une date demandée est tenue au même seuil. La base garde exactement 24 h : le préavis réel n'est jamais plus court. Exemple `approveChangeRequest` aligné (effet = validation + 24 h + 60 s, annonce de la base 40 ms après la validation).

**Essais de contrat** (`backoffice.test.ts`) : l'instant « au plus tôt » est accepté par la règle de la base (`satisfiesDrawParameterNotice`) pour une insertion de 0 à 60 s après la validation, refusé au-delà ; jamais moins de 24 h ; le défaut d'origine (validation + 24 h, insertion 1 ms plus tard) est refusé ; marge une seule fois pour plusieurs clés ; marge > garde de publication + tolérance de validation (5 s + 5 s) ; `settingNoticeRefusal` aux bornes (−1 ms, au plus tôt, 30 jours, clé libre) ; l'exemple d'une validation respecte le préavis.

**Pour Yao** (`services/backoffice-api/src/handlers/change-requests.ts`) :
1. Remplacer `checkNotice(...)` par `const refusal = settingNoticeRefusal(payload.scope, keys, effectiveAtMs, nowMs); if (refusal !== null) throw new ApiError(refusal);` (import depuis `@shivala/protocol/backoffice`) et supprimer `checkNotice` : sinon une date explicite entre validation + 24 h et + 24 h 01 passe l'API et peut être refusée par la base.
2. Garder `payload.requestedEffectiveAtMs ?? earliestSettingEffectiveAtMs(payload.scope, keys, nowMs)` avec le **même** `nowMs` que le contrôle (déjà le cas) ; le prendre juste avant l'appel `applyConfigChange`, pas plus tôt dans la transaction.
3. Essai dans `bets-wiring.integration.test.ts` (vraie base) : réglage `maxBet` avec `requestedEffectiveAtMs: null`, validé → `APPLIED`, `effectiveAtMs − announcedAtMs ≥ 24 h` ; et une date explicite à validation + 24 h → `422 NOTICE_TOO_SHORT` sans ligne écrite.
4. Exploitation : horloge de l'hôte de l'API synchronisée (NTP) à 5 s de la base, comme le moteur (D-071).

**Pour Mariam** (`db/`, `services/bets`) : rien d'obligatoire. Ne **pas** reporter la marge dans `game_config_draw_parameter_notice` ni dans le recontrôle de `game-config.ts` (24 h exactes, c'est le minimum dû aux joueurs). À confirmer en vérifiant avec Yao l'essai 3 sur la vraie base ; `ops-v2` traduit déjà la contrainte en `NOTICE_TOO_SHORT`.

**Pour le coordinateur.** DEMO.md garde la date explicite (§ e, § 8) jusqu'à l'adaptation de Yao, sa vérification sur la vraie base et un nouveau `npm run play:full` ; ensuite retirer les deux mentions. `packages/protocol/README.md` et `CHANGELOG.md` (hors de mes dossiers) : ajouter `SETTING_NOTICE_CLOCK_MARGIN_MS` et `settingNoticeRefusal`.

## 2026-12-05 — Yao — Jane Doe joue : jetons opaques des opérateurs validés par leur portefeuille ; D-130 dans l'API du back-office (`j6/yao-simtoken`)

Dossiers touchés : `services/gateway/`, `services/backoffice-api/`, `docs/PROTOCOL.md` (§9.2), une capture dans `docs/demo/`, cette entrée.

**Cause (deux défauts, tous deux dans la passerelle).** (1) `session-verifier.ts`, en mode simulé, ne lisait que le jeton signé `shsim1` : le jeton opaque `shop1.…` de `demo-eur` était refusé `TOKEN_MALFORMED` sans interroger son portefeuille, d'où `TOKEN_REFUSED` au lanceur. (2) `main.ts` parlait le contrat 1.0 à tous les portefeuilles ; 1.0 ne connaît que le XOF et lit une réponse en EUR comme illisible : même corrigé (1), Jane aurait reçu `SERVICE_UNAVAILABLE`.

**Correction.** Un jeton qui ne commence pas par `shsim1.` est celui d'un opérateur (D-111, D-129) : forme du contrat (`operatorPlayerTokenSchema`, sinon `TOKEN_MALFORMED` sans appel), puis `session/validate` du portefeuille **de cet opérateur** (un vérificateur par opérateur), qui seul dit le joueur et la devise ; refus traduits sans détail (D-050) ; pseudo donné par le portefeuille (`displayName` de `session/validate` 1.1, servi par Mariam depuis la fusion) s'il en est un, sinon « Joueur » (D-124) ; `sessionId` = HMAC du jeton sous une clé tirée au démarrage (`op-…`, ne dit rien du jeton) ; session émise maintenant, 60 s. Un jeton `shsim1.` garde son chemin strict (signature, instants) et n'atteint jamais le portefeuille comme jeton opaque ; hors mode simulé rien ne change (D-097). `createGatewayWallet` : contrat 1.0 pour l'opérateur par défaut, `OperatorWalletClient` (1.1) pour les autres. Limite, comme D-096 (b) : un même jeton opaque représenté après une éviction est une nouvelle vérification et remplace la session (le ticket, lui, ne sert qu'une fois).

**D-130 (demande du coordinateur).** `checkNotice` remplacé par `settingNoticeRefusal` du contrat (proposition et validation). Essai sur la vraie base (`bets-wiring.integration.test.ts`, horloge de l'API figée par `startHarness({ nowMs })`) : `maxBet` sans date appliqué (préavis compté par la base ≥ 24 h, entrée en vigueur à validation + 24 h + 60 s) ; date à validation + 24 h exactement refusée `422 NOTICE_TOO_SHORT`, rien d'écrit. Avec l'ancien `checkNotice`, ce second cas était accepté (vérifié).

**Vérifié.** Essais : vérificateur (jeton valide, invalide, hors forme, `shsim1` falsifié jamais envoyé au portefeuille, jeton d'un opérateur présenté à l'autre), lanceur avec les vrais vérificateurs (EUR lancé et joué ; jeton de demo-xof présenté par demo-eur et l'inverse : `TOKEN_REFUSED` ; clé de demo-xof nommant demo-eur : 401), et les vrais opérateurs simulés par HTTP avec le vrai client de portefeuille (`session-verifier.operators.test.ts`). **`npm run play:full` réel** (ports 37xxx, 35433, 36380), Chromium sans tête : Jane Doe lancée par ticket (`/jouer/jane-doe`), 5 000,00 €, mise de 12,34 € (solde 4 987,66 €), encaissée à 1,04x : 12,83 €, solde 5 000,49 € ; fil « Jan*** mise 12,34 € » ; back-office (superadmin), tableau de bord en direct : carte « Démonstration EUR », 1 joueur, « Mises de la manche 12,34 € · 1 mise ». Capture : `docs/demo/jane-doe-mise-encaissement-direct.png`. Aucun jeton dans les journaux. Second passage : `maxBet` de demo-xof proposé par `superadmin` **sans date**, validé par `superadmin2` : **accepté**, « en vigueur le 06/12/2026 14:47 » (validation 14:46 + 24 h + 1 min). Tout ce que j'ai lancé est arrêté, données effacées. Troisième passage, après la fusion de `j3/integration` (`playerStateV2` de Mariam) : Jane lance, mise 12,34 €, encaisse (14,31 € à 1,16x) ; **plus aucun `bets_call_failed`** dans le journal de la passerelle (le premier passage en avait un : le repli vers `playerState`) : `playerStateV2` est servi et employé. Racine, en fin de travail : `typecheck` 0, `npm test` **3 753 réussis**, 3 échecs attendus, `build` 0, `lint` 0. Intégration (PostgreSQL 35443, Redis 36390) : `services/backoffice-api` et `services/gateway` 45 réussis.

**Création d'un opérateur rejouée (Mariam, J6-M4 a).** Déjà le cas : l'API envoie à `initializeOperatorConfig` la configuration lue dans la demande rangée (`change_requests`, en ajout seul), jamais celle de l'appel (dont le corps ne porte que `requestId`). Fixé par un essai sur la vraie base : les deux appels (échoué puis repris) portent la configuration de la demande ; une modification de la demande est refusée par la base.

**Pour le coordinateur.** `docs/DEMO.md` §8 (« Jane Doe ne peut pas encore jouer ») et la remarque sur la date à remplir (§b réglages) sont à retirer ; `docs/demo/jane-doe-lancement-refuse.png` devient obsolète. **Pour Inès.** La session de Jane porte « Jane Doe » (`state.sync.displayName`, essai `session-verifier.operators.test.ts`) ; l'écran du jeu ne l'affiche nulle part aujourd'hui.
## 2026-12-05 — Mariam — `playerStateV2` servi ; ordre de création d'un opérateur ; reste de J6-A3 (`j6/mariam-statev2`)

Dossiers touchés : `services/bets/`, `services/wallet-connector/`, `docs/WALLET-API.md`, cette entrée. Ni `tests/`, ni un contrat partagé.

**Fait.**
1. **`playerStateV2` (D-122)** servi sur `/internal/v2/players/state-v2` (`BetsService.playerStateWithGame`) : la réponse de `playerState` v2 de `/internal/v2`, plus `roomId` (celle de l'opérateur en base), `operatorConfig` et `gameState`. Limites : celles de la manche de la salle en `BETTING` (en vigueur à son ouverture, celles qui jugent une mise, D-030) ; entre deux manches, celles en vigueur à l'instant (horloge de la base) ; l'opérateur historique `demo-xof`, comme dans `placeBet`, celles de la configuration de sa manche. `gameState` : la salle par la même lecture de `play-state` qui refuse les mises, la suspension de l'opérateur et le blocage du joueur tels que le back-office les a écrits ; jamais un motif ni un auteur. Opérateur inconnu : `400` ; opérateur créé sans configuration (pas encore d'`initialize`) : `503`, jamais de limites inventées. **`BETS_GATEWAY_PATHS` prend toutes les routes de `BETS_INTERNAL_API_ADDITIONS`** : la clé de la passerelle n'a plus `401`. Essais : `player-state-v2.integration.test.ts` (5, dont un serveur HTTP réel avec les clés lues par `readBetsProcessConfig` : `200` pour la clé de la passerelle, `401` pour celle d'exploitation). **Essai réel** : `services/bets/dist/main.js` en mode salle (PostgreSQL 5442, Redis 6382, `seed:demo`, `seed:demo-operators`, clés de `play:full`) appelé par le vrai `HttpBetsClient` de la passerelle (`services/gateway/dist`) : Jane (`demo-eur`) `ok`, limites 10 / 15 000 / 750 000 centimes ; Jon (`demo-xof`) `ok`, 100 / 100 000 / 5 000 000 F ; `play-state` écrit `PAUSE_REQUESTED` → `gameState.room` `PAUSE_REQUESTED` ; clé d'exploitation refusée (`ROUTE_NOT_ALLOWED`, seul refus du journal) ; aucun `bets_call_failed` possible de ce côté.
2. **Ordre de création d'un opérateur convenu par Yao : confirmé** (DRAFT et plages dans une transaction de l'API → `initialize` des mises → décision `APPROVED` ; un échec à l'étape 2 laisse la demande proposée et l'opérateur `DRAFT` sans configuration, une nouvelle validation reprend à l'étape 2 et `initializeOperatorConfig` rend `APPLIED` au rejeu par `changeRequestId`). C'est bien ce que fait `initializeOperatorConfig` : opérateur exigé en base (`SCOPE_UNKNOWN` sinon), devise comparée (`CURRENCY_MISMATCH`), verrou par opérateur, `ALREADY_INITIALIZED` si l'opérateur a déjà des lignes d'une autre demande. Pas besoin qu'il crée l'opérateur ; pas de changement de contrat. Trois précisions : (a) au rejeu, la configuration renvoyée **n'est pas comparée** à celle écrite la première fois : l'API doit renvoyer celle rangée avec la demande, jamais une configuration retouchée entre deux validations ; (b) entre l'étape 2 réussie et l'étape 3 (si elle échoue), l'opérateur `DRAFT` **a** sa configuration : le service de mises ne lit pas `operators.status`, c'est la passerelle (opérateurs de sa configuration seulement) qui empêche d'y jouer. « Aucun joueur ne peut y jouer » ne vaut donc côté mises qu'avant l'étape 2 (mise refusée faute de limites, `playerStateV2` en `503`) ; (c) refuser une mise d'un opérateur ni `TEST` ni `LIVE` côté mises serait une défense de plus : demande à Awa ci-dessous.
3. **Reste de J6-A3.** (a) **`RECONCILIATION_DISCREPANCY` (D-128)** levée par le rapprochement pour chaque écart qui n'est ni un débit tardif (`LATE_DEBIT_REPORTED`) ni `SAFETY_ROLLBACK_REFUNDED` (listé sans alerte), une par ligne : opérateur, nature, mise, joueur, `txId`, montant, devise. Code réservé jusqu'à J6-A2 : le rapport le porte à côté des alertes vivantes (`ReconciliationAlert`), la commande l'écrit comme elles. (b) **`displayName` facultatif dans `session/validate` 1.1 (D-124)** : seul champ facultatif du contrat ; mal formé, il est retiré de la réponse lue et nommé comme un champ inconnu, la session reste valable. Les opérateurs simulés donnent le pseudo de leurs comptes (« Jane Doe »). (c) **`WALLET-API.md`** : §12.1 et §12.4 (`displayName`, exemple), historique, et **§12.8 « Relevé des mouvements — forme provisoire (P-9) »** (`walletStatementSchema`, exemple `WALLET_STATEMENT_EXAMPLE` validé par `wallet-api-doc.test.ts`). (d) **Miroir des constantes de portée** : `DB_BACKOFFICE_SCOPE_SETTING`, `DB_PLATFORM_SCOPE`, `backofficeScopeSettingValue` contre le contrat (même valeur ou même refus pour chaque portée), dans `services/bets/src/schema-mirror-multi-operator.test.ts` et non dans `db/` : `@shivala/db` ne dépend pas de `@shivala/protocol` (ARCHITECTURE §5.8), les autres miroirs sont là.

**Vérifié (depuis la racine, dernier code).** `typecheck` 0 ; `npm test` 0 — 192 fichiers, **3 736 réussis**, 3 échecs attendus, 16 à faire (départ 3 728) ; `build` 0 ; `lint` 0 (complet, une fois). Essais d'intégration de `services/bets` (PostgreSQL 5442, Redis 6382) : passe parallèle 20 fichiers, 170 réussis ; passe exclusive 1 fichier, 5 réussis. `test:integration` complet non lancé (machine partagée). Infrastructure arrêtée.

**Non vérifié.** La passerelle réelle en `BETS_INTERNAL_API_VERSION=v2` ouvrant une session (le client de la passerelle seul a été appelé) ; la passerelle ne lit pas encore `displayName` de `session/validate` 1.1 (chemin `shop1` à brancher par Yao).

**Demandes aux autres.**
- **Yao** : `playerStateV2` répond ; `503` = opérateur sans configuration (repli `playerState` pour l'appel, comme prévu). `displayName` arrive dans `validateSession` 1.1 (`createOperatorWallets`) : à porter dans la session et `state.sync.displayName`.
- **Awa** : faut-il que le service de mises refuse une mise (et `playerStateV2`) d'un opérateur `DRAFT` ou `CLOSED`, et avec quel code (`GAME_SUSPENDED` ?) ; `RECONCILIATION_DISCREPANCY` est levée : à passer dans `OPERATIONAL_ALERTS` à J6-A2 avec les autres.
- **Coordinateur** : `npm run play:full` ne devrait plus journaliser `bets_call_failed` pour `playerStateV2`.

## 2026-12-05 — Coordination : `npm run play:full` complet ; D-130 et `playerStateV2` en service

- Fusions : `j6/coord-playfull` (lanceur complet, `docs/DEMO.md`), `j6/awa-notice` (D-130), `j6/mariam-statev2` (`playerStateV2`, `RECONCILIATION_DISCREPANCY`, `displayName`), `j6/yao-simtoken` (jetons opaques d'un opérateur vérifiés par son propre portefeuille en contrat 1.1, D-130 dans l'API).
- Vérifié de bout en bout sur `npm run play:full` (Yao) : Jane Doe lancée par ticket, mise 12,34 €, encaisse 12,83 € à 1,04x, visible dans le direct du back-office ; `maxBet` validé « au plus tôt » accepté ; `playerStateV2` utilisé sans repli.
- typecheck, lint, build verts ; `npm test` 3 753 réussis, 3 échecs attendus.
- `docs/DEMO.md` mis à jour (Jane Doe et « au plus tôt » fonctionnent ; capture du refus retirée). Restes : nom de Jane Doe non affiché dans le jeu (Inès) ; question de Mariam à Awa sur l'opérateur en DRAFT ; README et CHANGELOG du protocole pour les exports de D-130 ; EC-55.
