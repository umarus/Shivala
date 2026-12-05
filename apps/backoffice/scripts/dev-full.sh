#!/usr/bin/env bash
# `npm run dev:full -w @shivala/backoffice` — the back-office on one machine, against the REAL
# back-office API (J6-Y2), for DEVELOPMENT ONLY.
#
# Starts, in this order: PostgreSQL and Redis (throw-away, scripts/dev-infra-local.sh) unless
# DATABASE_URL is set; the migrations and the demonstration data (game settings, operators
# demo-xof and demo-eur, back-office accounts); the back-office API (127.0.0.1:8090); the page
# (Vite, 127.0.0.1:5473, `/bo/v1` proxied to the API). Then waits; Ctrl+C stops what it started
# (PostgreSQL and Redis keep running: `npm run dev:infra:local:down` deletes them).
#
# Accounts: services/backoffice-api/README.md (password demo-backoffice-2026, current code:
# `NODE_ENV=development npm run totp -w @shivala/backoffice-api`). For a live round with bets,
# run `npm run play` in another terminal with the same DATABASE_URL and REDIS_URL.
#
# Settings: BO_API_PORT (8090), BO_PAGE_PORT (5473), POSTGRES_PORT, REDIS_PORT (local infra).
set -u

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
LOGS="$ROOT/.play/logs"
mkdir -p "$LOGS"
PIDS=()

export NODE_ENV=development
export BET360_INTEGRATION_MODE=simulated
BO_API_PORT="${BO_API_PORT:-8090}"
BO_PAGE_PORT="${BO_PAGE_PORT:-5473}"

stop_all() {
  trap - INT TERM EXIT HUP
  echo
  echo "Arrêt du back-office…"
  for pid in "${PIDS[@]:-}"; do [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null; done
  wait 2>/dev/null
  echo "Arrêté. PostgreSQL et Redis locaux tournent encore (npm run dev:infra:local:down pour les effacer)."
}
# On a signal, stop and LEAVE (the watch loop below would otherwise go on and report a stop).
trap 'stop_all; exit 0' INT TERM HUP
trap stop_all EXIT
fail() { echo "ERREUR : $1" >&2; echo "Journaux : $LOGS" >&2; exit 1; }

for port in "$BO_API_PORT" "$BO_PAGE_PORT"; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then fail "le port $port est déjà pris (BO_API_PORT, BO_PAGE_PORT pour en choisir d'autres)."; fi
done

if [ -z "${DATABASE_URL:-}" ]; then
  echo "0/5  PostgreSQL et Redis locaux…"
  bash scripts/dev-infra-local.sh up >"$LOGS/bo-infra.log" 2>&1 || fail "PostgreSQL ou Redis n'a pas démarré (installés ?). Voir $LOGS/bo-infra.log"
  eval "$(bash scripts/dev-infra-local.sh env)"
fi
export DATABASE_URL REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
case "$DATABASE_URL" in *@127.0.0.1:*|*@localhost:*|*@127.0.0.1/*|*@localhost/*) ;; *) fail "DATABASE_URL ne désigne pas cette machine : refus des données de démonstration ailleurs." ;; esac

echo "1/5  Construction de l'API du back-office…"
npm run build -w @shivala/protocol -w @shivala/fairness -w @shivala/db -w @shivala/backoffice-api >"$LOGS/bo-build.log" 2>&1 || fail "construction refusée. Voir $LOGS/bo-build.log"

echo "2/5  Base (migrations, réglages et opérateurs de démonstration)…"
npm run migrate -w @shivala/db >"$LOGS/bo-migrate.log" 2>&1 || fail "migration refusée. Voir $LOGS/bo-migrate.log"
npm run seed:demo -w @shivala/db >>"$LOGS/bo-migrate.log" 2>&1 || fail "réglages de démonstration refusés. Voir $LOGS/bo-migrate.log"
npm run seed:demo-operators -w @shivala/db >>"$LOGS/bo-migrate.log" 2>&1 || fail "opérateurs de démonstration refusés. Voir $LOGS/bo-migrate.log"

echo "3/5  Comptes de démonstration du back-office…"
node services/backoffice-api/dist/main.js demo >"$LOGS/bo-demo.log" 2>&1 || fail "comptes refusés. Voir $LOGS/bo-demo.log"

echo "4/5  API du back-office (127.0.0.1:$BO_API_PORT)…"
BACKOFFICE_PUBLIC_SALT="${PUBLIC_SALT:-dev-public-salt-not-for-production}" BACKOFFICE_HTTP_PORT="$BO_API_PORT" BACKOFFICE_ALLOWED_ORIGINS="http://127.0.0.1:$BO_PAGE_PORT,http://localhost:$BO_PAGE_PORT" \
  node services/backoffice-api/dist/main.js serve >"$LOGS/bo-api.log" 2>&1 &
PIDS+=("$!")
i=0; until curl -s -o /dev/null "http://127.0.0.1:$BO_API_PORT/bo/v1/me"; do i=$((i + 1)); [ "$i" -ge 30 ] && fail "l'API ne répond pas. Voir $LOGS/bo-api.log"; sleep 1; done

echo "5/5  Page du back-office (127.0.0.1:$BO_PAGE_PORT)…"
(
  cd apps/backoffice || exit 1
  VITE_DEV_PORT="$BO_PAGE_PORT" VITE_BO_API=http VITE_BO_API_TARGET="http://127.0.0.1:$BO_API_PORT" exec node "$ROOT/node_modules/vite/bin/vite.js"
) >"$LOGS/bo-page.log" 2>&1 &
PIDS+=("$!")
i=0; until curl -s -o /dev/null "http://127.0.0.1:$BO_PAGE_PORT/"; do i=$((i + 1)); [ "$i" -ge 60 ] && fail "la page ne répond pas. Voir $LOGS/bo-page.log"; sleep 1; done

echo
echo "  Back-office prêt :  http://127.0.0.1:$BO_PAGE_PORT/"
echo "  Comptes : superadmin@demo.shivala.invalid, superadmin2@…, admin.xof@…, risque.xof@…, admin.eur@demo.shivala.invalid"
echo "  Mot de passe : demo-backoffice-2026"
echo "  Code du moment : $(node services/backoffice-api/dist/main.js totp 2>/dev/null | grep -o '[0-9]\{6\}' | head -1)  (puis : NODE_ENV=development npm run totp -w @shivala/backoffice-api)"
echo "  Pour un direct avec des mises : npm run play dans un autre terminal (mêmes DATABASE_URL, REDIS_URL)."
echo "  Ctrl+C pour arrêter. Journaux : .play/logs/bo-*.log"
echo

while true; do
  for pid in "${PIDS[@]}"; do kill -0 "$pid" 2>/dev/null || fail "un service s'est arrêté. Regardez .play/logs/bo-*.log"; done
  sleep 2
done
