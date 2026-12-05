#!/usr/bin/env bash
# `npm run play` — the whole game on one machine, for DEVELOPMENT ONLY, as the demo player
# "Jon Do" (simulated Bet360 integration, D-096 to D-098; docs/INTEGRATION-SIMULEE.md).
#
# It starts, in this order: the simulated Bet360 (wallet + session tokens, port 8082), the
# bets service (8081), the engine, the gateway (8080) and the game client (5273), then waits.
# Ctrl+C stops everything. Logs: .play/logs/<service>.log
#
# PostgreSQL and Redis: if DATABASE_URL is not set, the script starts throw-away local ones
# (scripts/dev-infra-local.sh: PostgreSQL >= 16 and Redis must be installed; on a Mac:
# `brew install postgresql@16 redis`). They keep running after Ctrl+C; `npm run
# dev:infra:local:down` stops them and deletes their data. With Docker instead: `npm run
# dev:infra`, then `DATABASE_URL=postgres://shivala:dev-only-not-a-secret@127.0.0.1:5432/shivala_dev npm run play`.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

LOGS="$ROOT/.play/logs"
PIDS=()
START_LOCAL_INFRA=0
[ -z "${DATABASE_URL:-}" ] && START_LOCAL_INFRA=1

export NODE_ENV=development
export BET360_INTEGRATION_MODE=simulated
export DATABASE_URL="${DATABASE_URL:-postgres://shivala:dev-only-not-a-secret@127.0.0.1:5432/shivala_dev}"
export REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
export PUBLIC_SALT="${PUBLIC_SALT:-dev-public-salt-not-for-production}"
export SEED_CHAIN_SOURCE=file
export SEED_CHAIN_FILE="${SEED_CHAIN_FILE:-$ROOT/.play/seed-chain.demo.json}"
export WALLET_CONNECTOR_PORT="${WALLET_CONNECTOR_PORT:-8082}"
export BETS_PORT="${BETS_PORT:-8081}"
export GATEWAY_PORT="${GATEWAY_PORT:-8080}"
export WALLET_BASE_URL="http://127.0.0.1:${WALLET_CONNECTOR_PORT}"
export BETS_BASE_URL="http://127.0.0.1:${BETS_PORT}"
CLIENT_PORT="${CLIENT_PORT:-5273}"
CLIENT_HOST="${CLIENT_HOST:-127.0.0.1}"


STOPPING=0
EXIT_CODE=0
stop_all() {
  trap - INT TERM EXIT HUP
  STOPPING=1
  echo
  echo "Arrêt…"
  for pid in "${PIDS[@]:-}"; do [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null; done
  wait 2>/dev/null
  echo "Tout est arrêté."
  if [ "$START_LOCAL_INFRA" -eq 1 ]; then
    echo "PostgreSQL et Redis locaux tournent encore (données conservées)."
    echo "Pour les arrêter et effacer leurs données : npm run dev:infra:local:down"
  fi
  exit "$EXIT_CODE"
}
trap stop_all INT TERM EXIT
trap stop_all HUP

fail() { echo "ERREUR : $1" >&2; echo "Journaux : $LOGS" >&2; EXIT_CODE=1; exit 1; }

# Play money and a demonstration configuration must never reach a real environment: this
# launcher turns both keys of D-097 itself, so it only accepts services on this machine.
# The guard judges the host the drivers will connect to, not the text (EC-69): the part between
# the last `@` of the authority and the port; a `host`/`hostaddr` parameter (node-postgres lets it
# win over the authority) is refused outright.
url_host() {
  local rest="${1#*://}"
  rest="${rest%%[/?#]*}"
  rest="${rest##*@}"
  echo "${rest%:*}"
}
is_local_url() {
  local url="$1" scheme="$2" host
  case "$url" in "$scheme"://*) ;; *) return 1 ;; esac
  case "$url" in *'?'*host=*|*'&'*host=*|*'?'*hostaddr=*|*'&'*hostaddr=*) return 1 ;; esac
  host="$(url_host "$url")"
  [ "$host" = "127.0.0.1" ] || [ "$host" = "localhost" ]
}
is_local_url "$DATABASE_URL" postgres || is_local_url "$DATABASE_URL" postgresql \
  || fail "DATABASE_URL ne désigne pas cette machine (127.0.0.1 ou localhost) : refus de lancer la démonstration ailleurs."
is_local_url "$REDIS_URL" redis \
  || fail "REDIS_URL ne désigne pas cette machine (127.0.0.1 ou localhost) : refus de lancer la démonstration ailleurs."

# A second launcher beside a running one would answer "ready" on behalf of the first.
for port in "$WALLET_CONNECTOR_PORT" "$BETS_PORT" "$GATEWAY_PORT" "$CLIENT_PORT"; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    fail "le port $port est déjà pris : le jeu tourne-t-il déjà dans un autre terminal ?"
  fi
done

wait_http() { # name url seconds
  local i=0
  until curl -s -o /dev/null "$2"; do
    i=$((i + 1)); [ "$i" -ge "$3" ] && fail "$1 ne répond pas ($2). Voir $LOGS/$1.log"
    sleep 1
  done
}

start() { # name command...
  local name="$1"; shift
  "$@" >"$LOGS/$name.log" 2>&1 &
  PIDS+=("$!")
}

mkdir -p "$LOGS"
if [ "$START_LOCAL_INFRA" -eq 1 ]; then
  echo "0/7  PostgreSQL et Redis locaux…"
  bash scripts/dev-infra-local.sh up >"$LOGS/infra.log" 2>&1 || fail "PostgreSQL ou Redis n'a pas démarré. Sont-ils installés ? Voir $LOGS/infra.log"
fi

echo "1/7  Construction…"
npm run build >"$LOGS/build.log" 2>&1 || fail "la construction a échoué. Voir $LOGS/build.log"

echo "2/7  Base de données (migrations, réglages de démonstration)…"
npm run migrate -w @shivala/db >"$LOGS/migrate.log" 2>&1 || fail "PostgreSQL injoignable ou migration refusée. Est-il démarré ? Voir $LOGS/migrate.log"
npm run seed:demo -w @shivala/db >"$LOGS/seed-demo.log" 2>&1 || fail "réglages de démonstration refusés. Voir $LOGS/seed-demo.log"

if [ ! -f "$SEED_CHAIN_FILE" ]; then
  echo "     Chaîne de graines de démonstration…"
  node services/engine/dist/process/seed-chain-main.js --out "$SEED_CHAIN_FILE" >"$LOGS/seed-chain.log" 2>&1 || fail "chaîne de graines non créée. Voir $LOGS/seed-chain.log"
fi

echo "3/7  Bet360 simulé (portefeuille, jetons, compte Jon Do)…"
start simulator node services/wallet-connector/dist/simulated/cli.js
wait_http simulator "http://127.0.0.1:${WALLET_CONNECTOR_PORT}/" 30

echo "4/7  Service de mises…"
start bets node services/bets/dist/main.js
wait_http bets "http://127.0.0.1:${BETS_PORT}/healthz" 60

echo "5/7  Moteur…"
start engine node services/engine/dist/process/main.js

echo "6/7  Passerelle…"
start gateway node services/gateway/dist/main.js
wait_http gateway "http://127.0.0.1:${GATEWAY_PORT}/" 30

echo "7/7  Écran de jeu…"
(
  cd apps/game-client || exit 1
  VITE_DEV_PORT="$CLIENT_PORT" VITE_DEV_HOST="$CLIENT_HOST" \
  VITE_PUBLIC_SALT="${PUBLIC_SALT}" \
  VITE_PLATFORM_PROXY_TARGET="http://127.0.0.1:${WALLET_CONNECTOR_PORT}" \
  VITE_GATEWAY_PROXY_TARGET="ws://127.0.0.1:${GATEWAY_PORT}/ws" \
  exec node "$ROOT/node_modules/vite/bin/vite.js"
) >"$LOGS/client.log" 2>&1 &
PIDS+=("$!")
wait_http client "http://${CLIENT_HOST}:${CLIENT_PORT}/" 60

echo
echo "  Le jeu est prêt :  http://${CLIENT_HOST}:${CLIENT_PORT}/"
echo "  Joueur : Jon Do (compte de démonstration, argent fictif)."
echo "  Solde :  NODE_ENV=development BET360_INTEGRATION_MODE=simulated npm run balance -w @shivala/wallet-connector"
echo "  À chaque lancement, le solde de Jon Do repart de 5 000 000 F (portefeuille simulé en mémoire)."
echo "  Ctrl+C pour tout arrêter. Journaux : .play/logs/"
echo

# Stop everything as soon as one service dies.
while true; do
  for pid in "${PIDS[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      [ "$STOPPING" -eq 1 ] && exit 0
      echo "Un service s'est arrêté. Regardez .play/logs/." >&2
      EXIT_CODE=1
      exit 1
    fi
  done
  sleep 2
done
