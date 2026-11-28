# @shivala/db — base de données

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §7, §1.

## Rôle

Schéma et migrations PostgreSQL : `rounds`, `bets`, `wallet_tx`, `game_config`, `audit_log`.

## État

| Tâche | Contenu | État |
| --- | --- | --- |
| J1-M2 | Outil de migration, commandes, migration de contrôle | Fait |
| J2-M1 | Tables métier de SPEC §7, contraintes d'unicité, garde-fous d'ajout seul | À faire (attend J1-A1 et Q-4) |
| J2-M5 | Configuration du jeu et journal d'audit | À faire |

Aucune table métier n'existe encore : la seule migration du dépôt est une migration de contrôle.

## Outil de migration

[`postgres-migrations`](https://www.npmjs.com/package/postgres-migrations) 5.3.0 (version figée), piloté par une fine surcouche dans `src/`. Raisons du choix : voir « Décision » plus bas.

Ce que l'outil garantit :

- **Fichiers SQL bruts**, lus tels quels, exécutés par le pilote `pg`. Aucun ORM, aucun générateur de schéma.
- **Avance seule** : pas de migration « down ». Une correction est une nouvelle migration.
- **Une transaction par migration**, qui contient aussi l'inscription dans le registre : une migration qui échoue ne laisse rien derrière elle, et les suivantes ne sont pas lancées.
- **Verrou consultatif PostgreSQL** : deux lancements simultanés ne s'appliquent pas en double ; le second attend le premier (sans limite de durée), puis constate qu'il n'y a rien à faire.
- **Empreinte de chaque fichier appliqué** (SHA-1 du nom et du contenu) conservée dans le registre : un fichier modifié, renommé ou supprimé après application est détecté et bloque tout.

Le registre est la table `migrations` (`id`, `name`, `hash`, `executed_at`), créée par l'outil au premier lancement sous le numéro 0. Elle n'est jamais modifiée à la main.

## Commandes

Depuis la racine du dépôt :

| Commande | Effet |
| --- | --- |
| `npm run migrate -w @shivala/db` | Applique, dans l'ordre, les migrations en attente. Ne fait rien si la base est à jour. |
| `npm run migrate:status -w @shivala/db` | Liste chaque migration : `applied`, `pending`, `MODIFIED`, `MISSING FILE`. Lecture seule : ne crée rien. |
| `npm test -w @shivala/db` | Tests unitaires (sans base). |

Codes de sortie : `0` réussite ; `1` échec d'exécution ou conflit (migration appliquée modifiée ou supprimée) ; `2` configuration absente ou invalide.

Les deux commandes compilent d'abord l'espace de travail (`dist/`, ignoré par git), puis lancent `dist/cli.js`.

### Connexion

La connexion vient de la variable d'environnement **`DATABASE_URL`** (`postgres://utilisateur:motdepasse@hôte:port/base`), et de rien d'autre. Aucun identifiant de connexion n'est écrit dans ce dossier.

- En développement : `cp .env.example .env` à la racine, puis `npm run dev:infra`. Les commandes lisent `.env` à la racine s'il existe (`node --env-file-if-exists`) ; une variable déjà présente dans l'environnement l'emporte sur le fichier.
- Ailleurs : la variable est injectée par l'environnement d'exécution (coffre de secrets).
- La valeur n'est jamais affichée, y compris dans les messages d'erreur.

## Écrire une migration

1. Créer `migrations/NNNN_nom-en-kebab-case.sql`, où `NNNN` est le numéro suivant sur quatre chiffres (`0002_create-rounds.sql`). Les numéros se suivent sans trou à partir de `0001`.
2. Écrire du SQL PostgreSQL ordinaire, en anglais, tables et colonnes en `snake_case`. Ne pas écrire `BEGIN` ni `COMMIT` : l'outil ouvre la transaction.
3. Lancer `npm run migrate -w @shivala/db`, puis `npm run migrate:status -w @shivala/db`.
4. Un changement de schéma est un changement de contrat : commit séparé, relu par Awa (`CONVENTIONS.md` §9).

Tout autre fichier dans `migrations/` (JavaScript, nom mal formé, numéro en double ou manquant) fait échouer les commandes et les tests.

Cas particulier : une instruction qui ne peut pas s'exécuter dans une transaction (`CREATE INDEX CONCURRENTLY`) demande le commentaire `-- postgres-migrations disable-transaction` dans le fichier. La migration n'est alors plus atomique : à réserver à ce seul cas, seule dans son fichier, avec l'accord d'Awa.

## Règle : une migration appliquée n'est jamais modifiée

**Dès qu'une migration a été appliquée sur une base, quelle qu'elle soit (poste d'un agent, base de test, production), son fichier n'est plus jamais modifié, renommé ni supprimé.** Même pour une faute de frappe dans un commentaire : l'empreinte couvre tout le fichier.

- Pour corriger ou compléter : écrire une **nouvelle** migration, avec le numéro suivant.
- Une migration fusionnée dans `main` est considérée comme appliquée.
- La règle est vérifiée par la machine : `migrate` refuse de s'exécuter et `migrate:status` sort en erreur si l'empreinte d'un fichier ne correspond plus au registre, ou si un fichier appliqué a disparu.
- On ne « répare » pas le registre à la main (`UPDATE` ou `DELETE` sur `migrations`) pour faire taire l'erreur : on rétablit le fichier d'origine (`git checkout`), puis on écrit la correction dans une nouvelle migration.
- Seule exception : une migration encore jamais fusionnée, appliquée sur la seule base jetable de son auteur, peut être réécrite à condition de recréer cette base.

C'est la même règle que pour les lignes d'argent (SPEC §7) : on ajoute, on ne réécrit pas.

## API pour les autres espaces de travail

`src/index.ts` exporte notamment :

- `applyMigrations({ connectionString, directory? })` : applique les migrations en attente ; renvoie celles appliquées par cet appel. Prévu pour la commande de tests d'intégration (J2-A1), qui applique les migrations sur une base de test.
- `readMigrationStatus({ connectionString, directory? })` : état de chaque migration, en lecture seule.
- `readDatabaseUrl(env)` : lit et valide `DATABASE_URL` ; renvoie une valeur typée, sans jamais recopier la valeur dans un message.

## Décision (à inscrire par Awa dans `DECISIONS.md`, D-005)

- **Contexte.** D-005 laisse à J1-M2 le choix de l'outil de migration. Besoins : SQL lisible et relisible par un humain, pilote `pg`, aucun ORM, et une règle « une migration appliquée n'est jamais modifiée » garantie par la machine.
- **Choix.** `postgres-migrations` 5.3.0, version figée, derrière une surcouche de `db/src/` (commandes, lecture de `DATABASE_URL`, nommage strict `NNNN_nom.sql`, état des migrations, refus si un fichier appliqué a été modifié ou supprimé).
- **Raison.** C'est l'outil le plus petit qui réunit fichiers SQL bruts, transaction par migration incluant le registre, verrou consultatif et contrôle d'empreinte. `node-pg-migrate` (9.0.0) a verrou et transactions mais aucun contrôle d'empreinte, et il est conçu d'abord autour de migrations écrites en JavaScript ; Postgrator (8.0.1) contrôle les empreintes mais n'a ni verrou ni transaction englobant le registre (constats faits sur le code publié des deux paquets) ; un outil maison aurait dû réécrire et prouver verrou et transaction.
- **Risque assumé.** La bibliothèque n'a plus de publication depuis 2021. Elle est courte (quelques centaines de lignes), n'a que `pg` et `sql-template-strings` pour dépendances, et tout le dépôt passe par la surcouche : la remplacer ne toucherait que `db/src/migrator.ts`, le registre étant une simple table. Pas de migration « down » : voulu.

## Limites connues

- Le verrou attend sans limite : un `migrate` bloqué par un autre resté ouvert doit être interrompu à la main.
- Vérification réelle faite sur PostgreSQL 16.15 local (pas de Docker dans l'environnement de l'agent) ; l'image de développement est PostgreSQL 17. Voir `docs/JOURNAL.md`.
- Les tests contre une vraie base (application, rejeu, conflit, concurrence) ne sont pas encore automatisés : ils attendent `npm run test:integration` (J2-A1).
