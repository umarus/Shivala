#!/usr/bin/env bash
# `npm run play:full` — the game AND the back-office on one machine, in the real multi-operator
# mode (shared room `main`, two operators), for DEVELOPMENT ONLY, with play money. Guide for the
# product owner: docs/DEMO.md.
#
#   bash scripts/play-full.sh            start everything, then wait; Ctrl+C stops the services
#   bash scripts/play-full.sh code       print the current one-time code of the back-office accounts
#   bash scripts/play-full.sh effacer    stop its PostgreSQL and Redis and DELETE all its data
#
# It starts, in this order: its own PostgreSQL and Redis (scripts/dev-infra-local.sh, on ports and
# in a data directory of their own: the data of `npm run play` is never touched), the build, the
# migrations and the demonstration data (operators demo-xof and demo-eur, back-office accounts),
# the simulated Bet360 (Jon Do, francs CFA), the simulated operators (Jane Doe, euros, and the
# launcher of her operator's server), the bets service, the engine and the gateway in room mode,
# the game page, the back-office API and its page, and a small page that plays the operators' site.
# Logs: .play-full/logs/<service>.log
#
# Ports (all on 127.0.0.1; change them with these variables):
#   PLAY_FULL_LOBBY_PORT 7070      page of the operators' site (start here)
#   PLAY_FULL_GAME_PORT 7273       game page        PLAY_FULL_BO_PORT 7473       back-office page
#   PLAY_FULL_GATEWAY_PORT 7080    gateway          PLAY_FULL_BETS_PORT 7081     bets service
#   PLAY_FULL_SIMULATOR_PORT 7082  simulated Bet360 (Jon Do)
#   PLAY_FULL_EUR_PORT 7084        simulated operator demo-eur (Jane Doe)
#   PLAY_FULL_BO_API_PORT 7090     back-office API
#   PLAY_FULL_POSTGRES_PORT 5433   PLAY_FULL_REDIS_PORT 6380   (its own PostgreSQL and Redis)
# With PostgreSQL and Redis of your own instead (Docker…): PLAY_FULL_DATABASE_URL and
# PLAY_FULL_REDIS_URL (this machine only; an empty database: the room mode cannot share the data
# of the single-operator mode, D-118).
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

WORK="$ROOT/.play-full"
LOGS="$WORK/logs"
PIDS=()
STARTED_AT=$(date +%s)

export NODE_ENV=development
export BET360_INTEGRATION_MODE=simulated

LOBBY_PORT="${PLAY_FULL_LOBBY_PORT:-7070}"
GAME_PORT="${PLAY_FULL_GAME_PORT:-7273}"
BO_PORT="${PLAY_FULL_BO_PORT:-7473}"
GATEWAY_PORT_FULL="${PLAY_FULL_GATEWAY_PORT:-7080}"
BETS_PORT_FULL="${PLAY_FULL_BETS_PORT:-7081}"
SIMULATOR_PORT="${PLAY_FULL_SIMULATOR_PORT:-7082}"
EUR_PORT="${PLAY_FULL_EUR_PORT:-7084}"
BO_API_PORT="${PLAY_FULL_BO_API_PORT:-7090}"
PG_PORT="${PLAY_FULL_POSTGRES_PORT:-5433}"
REDIS_PORT_FULL="${PLAY_FULL_REDIS_PORT:-6380}"
PG_DB=shivala_full

# Its own PostgreSQL and Redis: own ports, own data directory (never those of `npm run play`).
INFRA_ENV=(POSTGRES_PORT="$PG_PORT" REDIS_PORT="$REDIS_PORT_FULL" POSTGRES_DB="$PG_DB"
  SHIVALA_LOCAL_INFRA_DIR="${TMPDIR:-/tmp}/shivala-play-full-${PG_PORT}-${REDIS_PORT_FULL}")
INFRA_DIR="${TMPDIR:-/tmp}/shivala-play-full-${PG_PORT}-${REDIS_PORT_FULL}"

case "${1:-}" in
  code)
    node services/backoffice-api/dist/main.js totp 2>/dev/null | grep -o '[0-9]\{6\}' | head -1 | grep . \
      || { echo "Code indisponible : lancez d'abord npm run play:full (construction)." >&2; exit 1; }
    exit 0 ;;
  effacer)
    if [ -n "${PLAY_FULL_DATABASE_URL:-}" ]; then
      echo "PLAY_FULL_DATABASE_URL est donné : ces données ne sont pas à ce lanceur, rien n'est effacé." >&2; exit 1
    fi
    if (exec 3<>"/dev/tcp/127.0.0.1/${PLAY_FULL_BETS_PORT:-7081}") 2>/dev/null; then
      echo "La démonstration tourne encore : arrêtez-la d'abord (Ctrl+C dans son terminal)." >&2; exit 1
    fi
    env "${INFRA_ENV[@]}" bash scripts/dev-infra-local.sh down || exit 1
    rm -f -- "$WORK/seed-chain.full.json"
    echo "Données de npm run play:full effacées (celles de npm run play ne sont pas touchées)."
    exit 0 ;;
  "") ;;
  *) echo "usage : bash scripts/play-full.sh [code|effacer]" >&2; exit 2 ;;
esac

START_LOCAL_INFRA=0
if [ -z "${PLAY_FULL_DATABASE_URL:-}" ]; then
  START_LOCAL_INFRA=1
  export DATABASE_URL="postgres://shivala:dev-only-not-a-secret@127.0.0.1:${PG_PORT}/${PG_DB}"
else
  export DATABASE_URL="$PLAY_FULL_DATABASE_URL"
fi
export REDIS_URL="${PLAY_FULL_REDIS_URL:-redis://127.0.0.1:${REDIS_PORT_FULL}}"
export PUBLIC_SALT="${PUBLIC_SALT:-dev-public-salt-not-for-production}"
export SEED_CHAIN_SOURCE=file
export SEED_CHAIN_FILE="$WORK/seed-chain.full.json"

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
    echo "PostgreSQL et Redis de la démonstration tournent encore (données conservées)."
    echo "Pour les arrêter et effacer leurs données : npm run play:full:effacer"
  fi
  exit "$EXIT_CODE"
}
trap stop_all INT TERM EXIT
trap stop_all HUP

fail() { echo "ERREUR : $1" >&2; echo "Journaux : $LOGS" >&2; EXIT_CODE=1; exit 1; }

# Play money and demonstration settings must never reach a real environment: the launcher turns
# both keys of D-097 itself, so it only accepts services on this machine. Same guard as
# scripts/play.sh (EC-69): it judges the host the drivers will connect to, not the text.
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
  || fail "PLAY_FULL_DATABASE_URL ne désigne pas cette machine (127.0.0.1 ou localhost) : refus de lancer la démonstration ailleurs."
is_local_url "$REDIS_URL" redis \
  || fail "PLAY_FULL_REDIS_URL ne désigne pas cette machine (127.0.0.1 ou localhost) : refus de lancer la démonstration ailleurs."

for value in "$LOBBY_PORT" "$GAME_PORT" "$BO_PORT" "$GATEWAY_PORT_FULL" "$BETS_PORT_FULL" "$SIMULATOR_PORT" "$EUR_PORT" "$BO_API_PORT" "$PG_PORT" "$REDIS_PORT_FULL"; do
  case "$value" in ''|*[!0-9]*) fail "un port doit être un nombre (reçu : « $value »)." ;; esac
done

port_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
# A second launcher beside a running one would answer "ready" on behalf of the first.
for port in "$LOBBY_PORT" "$GAME_PORT" "$BO_PORT" "$GATEWAY_PORT_FULL" "$BETS_PORT_FULL" "$SIMULATOR_PORT" "$EUR_PORT" "$BO_API_PORT"; do
  if port_taken "$port"; then
    fail "le port $port est déjà pris : la démonstration tourne-t-elle déjà dans un autre terminal ? (ports : voir docs/DEMO.md, variables PLAY_FULL_*_PORT)"
  fi
done
# Its PostgreSQL and Redis may already run (data kept from the last time); a server of someone
# else on those ports is refused: it would mix the data.
if [ "$START_LOCAL_INFRA" -eq 1 ]; then
  if port_taken "$PG_PORT" && [ ! -f "$INFRA_DIR/postgres/postmaster.pid" ]; then
    fail "le port $PG_PORT (PostgreSQL) est pris par un autre programme. Choisissez-en un autre : PLAY_FULL_POSTGRES_PORT=5434 npm run play:full"
  fi
  if port_taken "$REDIS_PORT_FULL" && [ ! -f "$INFRA_DIR/redis/redis.pid" ]; then
    fail "le port $REDIS_PORT_FULL (Redis) est pris par un autre programme. Choisissez-en un autre : PLAY_FULL_REDIS_PORT=6381 npm run play:full"
  fi
fi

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

GATEWAY_URL="http://127.0.0.1:${GATEWAY_PORT_FULL}"
BETS_URL="http://127.0.0.1:${BETS_PORT_FULL}"
EUR_ORIGIN="http://127.0.0.1:${EUR_PORT}"
GAME_URL="http://127.0.0.1:${GAME_PORT}/"
BO_URL="http://127.0.0.1:${BO_PORT}/"
LOBBY_URL="http://127.0.0.1:${LOBBY_PORT}/"

# Published DEVELOPMENT keys (D-097: refused outside development); none is a secret.
export INTERNAL_AUTH_KEY_ID=gateway-dev
export INTERNAL_AUTH_SECRET='dev-only-not-a-secret:shivala-internal-gateway:v1'
OPS_KEY_ID=backoffice-dev
OPS_SECRET='dev-only-not-a-secret:shivala-play-full-backoffice-ops:v1'
EUR_WALLET_KEY_ID=game-crash-dev-demo-eur
EUR_WALLET_SECRET='dev-only-not-a-secret:shivala-simulated-wallet:demo-eur:v1'
EUR_LAUNCH_KEY='dev-launch-demo-eur:demo-eur=dev-only-not-a-secret:shivala-simulated-launcher:demo-eur:v1'

if [ "$START_LOCAL_INFRA" -eq 1 ]; then
  echo "0/9  PostgreSQL et Redis de la démonstration (ports $PG_PORT et $REDIS_PORT_FULL)…"
  env "${INFRA_ENV[@]}" bash scripts/dev-infra-local.sh up >"$LOGS/infra.log" 2>&1 \
    || fail "PostgreSQL ou Redis n'a pas démarré. Sont-ils installés (brew install postgresql@16 redis) ? Voir $LOGS/infra.log"
fi

echo "1/9  Construction…"
npm run build >"$LOGS/build.log" 2>&1 || fail "la construction a échoué. Voir $LOGS/build.log"

echo "2/9  Base de données (migrations, réglages, opérateurs demo-xof et demo-eur)…"
npm run migrate -w @shivala/db >"$LOGS/migrate.log" 2>&1 || fail "PostgreSQL injoignable ou migration refusée. Voir $LOGS/migrate.log"
npm run seed:demo -w @shivala/db >"$LOGS/seed-demo.log" 2>&1 || fail "réglages de démonstration refusés. Voir $LOGS/seed-demo.log"
npm run seed:demo-operators -w @shivala/db >>"$LOGS/seed-demo.log" 2>&1 || fail "opérateurs de démonstration refusés. Voir $LOGS/seed-demo.log"
BETS_CONFIG_DATABASE_URL="$(node scripts/play-full-helpers.mjs config-login 2>"$LOGS/config-login.log")" \
  || fail "accès de configuration non créé. Voir $LOGS/config-login.log"
node services/backoffice-api/dist/main.js demo >"$LOGS/backoffice-accounts.log" 2>&1 \
  || fail "comptes du back-office refusés. Voir $LOGS/backoffice-accounts.log"

if [ ! -f "$SEED_CHAIN_FILE" ]; then
  echo "     Chaîne de graines de la démonstration…"
  node services/engine/dist/process/seed-chain-main.js --out "$SEED_CHAIN_FILE" >"$LOGS/seed-chain.log" 2>&1 || fail "chaîne de graines non créée. Voir $LOGS/seed-chain.log"
fi

echo "3/9  Bet360 simulé (Jon Do) et opérateur simulé demo-eur (Jane Doe)…"
start simulator env WALLET_CONNECTOR_PORT="$SIMULATOR_PORT" node services/wallet-connector/dist/simulated/cli.js
start operators env SIM_OPERATOR_DEMO_XOF_PORT=0 SIM_OPERATOR_DEMO_EUR_PORT="$EUR_PORT" \
  OPERATOR_LAUNCHER_URL="${GATEWAY_URL}/operator/v1/launch" \
  node services/wallet-connector/dist/simulated/operators-cli.js
wait_http simulator "http://127.0.0.1:${SIMULATOR_PORT}/" 30
wait_http operators "${EUR_ORIGIN}/" 30

echo "4/9  Service de mises (salle main, deux opérateurs)…"
start bets env BETS_PORT="$BETS_PORT_FULL" ENGINE_ROOM_ID=main \
  WALLET_BASE_URL="http://127.0.0.1:${SIMULATOR_PORT}" \
  WALLET_OPERATORS=demo-eur WALLET_DEMO_EUR_CURRENCY=EUR WALLET_DEMO_EUR_BASE_URL="${EUR_ORIGIN}/wallet/v1" \
  BETS_INTERNAL_AUTH_KEYS="${INTERNAL_AUTH_KEY_ID}=${INTERNAL_AUTH_SECRET}" \
  BETS_OPS_AUTH_KEYS="${OPS_KEY_ID}=${OPS_SECRET}" \
  BETS_CONFIG_DATABASE_URL="$BETS_CONFIG_DATABASE_URL" \
  BETS_FEED_DISPLAY_NAMES='{"sim-jon-do":"Jon Do","sim-jane-doe":"Jane Doe"}' \
  node services/bets/dist/main.js
wait_http bets "${BETS_URL}/healthz" 60

echo "5/9  Moteur (salle main)…"
start engine env ENGINE_ROOM_ID=main node services/engine/dist/process/main.js

echo "6/9  Passerelle (protocole 8, lanceur des opérateurs)…"
start gateway env GATEWAY_PORT="$GATEWAY_PORT_FULL" BETS_BASE_URL="$BETS_URL" \
  BETS_INTERNAL_API_VERSION=v2 GATEWAY_DEFAULT_OPERATOR_ID=demo-xof \
  WALLET_BASE_URL="http://127.0.0.1:${SIMULATOR_PORT}" \
  PLAY_FULL_EUR_WALLET_KEY="$EUR_WALLET_SECRET" \
  GATEWAY_OPERATORS="[{\"operatorId\":\"demo-eur\",\"currency\":\"EUR\",\"walletBaseUrl\":\"${EUR_ORIGIN}/wallet/v1\",\"walletKeyId\":\"${EUR_WALLET_KEY_ID}\",\"walletSecretEnv\":\"PLAY_FULL_EUR_WALLET_KEY\",\"live\":true}]" \
  GATEWAY_LAUNCH_KEYS="$EUR_LAUNCH_KEY" GATEWAY_GAME_URL="$GAME_URL" \
  node services/gateway/dist/main.js
wait_http gateway "${GATEWAY_URL}/" 30

echo "7/9  Écran de jeu…"
(
  cd apps/game-client || exit 1
  VITE_DEV_PORT="$GAME_PORT" VITE_DEV_HOST=127.0.0.1 \
  VITE_PUBLIC_SALT="${PUBLIC_SALT}" \
  VITE_PLATFORM_PROXY_TARGET="http://127.0.0.1:${SIMULATOR_PORT}" \
  VITE_GATEWAY_PROXY_TARGET="ws://127.0.0.1:${GATEWAY_PORT_FULL}/ws" \
  exec node "$ROOT/node_modules/vite/bin/vite.js"
) >"$LOGS/client.log" 2>&1 &
PIDS+=("$!")
wait_http client "$GAME_URL" 60

echo "8/9  Back-office (API et page)…"
start backoffice-api env BACKOFFICE_HTTP_PORT="$BO_API_PORT" BACKOFFICE_PUBLIC_SALT="$PUBLIC_SALT" \
  BACKOFFICE_ALLOWED_ORIGINS="http://127.0.0.1:${BO_PORT},http://localhost:${BO_PORT}" \
  BACKOFFICE_OPS_KEY_ID="$OPS_KEY_ID" BACKOFFICE_OPS_KEY_SECRET="$OPS_SECRET" BETS_OPS_URL="$BETS_URL" \
  node services/backoffice-api/dist/main.js serve
wait_http backoffice-api "http://127.0.0.1:${BO_API_PORT}/bo/v1/me" 30
(
  cd apps/backoffice || exit 1
  VITE_DEV_PORT="$BO_PORT" VITE_DEV_HOST=127.0.0.1 VITE_BO_API=http VITE_BO_API_TARGET="http://127.0.0.1:${BO_API_PORT}" \
  exec node "$ROOT/node_modules/vite/bin/vite.js"
) >"$LOGS/backoffice-page.log" 2>&1 &
PIDS+=("$!")
wait_http backoffice-page "$BO_URL" 60

echo "9/9  Page d'accueil (site des opérateurs, simulé)…"
start lobby env PLAY_FULL_LOBBY_PORT="$LOBBY_PORT" PLAY_FULL_GAME_URL="$GAME_URL" PLAY_FULL_BACKOFFICE_URL="$BO_URL" \
  PLAY_FULL_EUR_OPERATOR_ORIGIN="$EUR_ORIGIN" node scripts/play-full-helpers.mjs lobby
wait_http lobby "$LOBBY_URL" 30

CODE="$(node services/backoffice-api/dist/main.js totp 2>/dev/null | grep -o '[0-9]\{6\}' | head -1)"
echo
echo "  Démonstration prête en $(( $(date +%s) - STARTED_AT )) s (argent fictif, développement seulement)."
echo
echo "  Commencer ici :     $LOBBY_URL"
echo "  Jeu de Jon Do :     ${GAME_URL}?operator=demo-xof        (opérateur demo-xof, 5 000 000 F CFA)"
echo "  Jeu de Jane Doe :   ${LOBBY_URL}jouer/jane-doe          (opérateur demo-eur, 5 000,00 € ; un nouveau ticket à chaque clic)"
echo "  Back-office :       $BO_URL"
echo
echo "  Comptes du back-office (mot de passe de tous : demo-backoffice-2026) :"
echo "    superadmin@demo.shivala.invalid     super-administrateur (plateforme)"
echo "    superadmin2@demo.shivala.invalid    second super-administrateur (valide les demandes du premier)"
echo "    admin.xof@demo.shivala.invalid      administrateur de demo-xof ; risque.xof@demo.shivala.invalid"
echo "    admin.eur@demo.shivala.invalid      administrateur de demo-eur"
echo "  Code à usage unique : ${CODE:-?} maintenant ; ensuite, dans un autre terminal :  npm run play:full:code"
echo "    (un nouveau code toutes les 30 secondes ; un code ne sert qu'une fois par compte)"
echo
echo "  Ctrl+C pour tout arrêter. Pour tout effacer ensuite : npm run play:full:effacer"
echo "  Journaux : .play-full/logs/"
echo

# Stop everything as soon as one service dies.
while true; do
  for pid in "${PIDS[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      [ "$STOPPING" -eq 1 ] && exit 0
      echo "Un service s'est arrêté. Regardez .play-full/logs/." >&2
      EXIT_CODE=1
      exit 1
    fi
  done
  sleep 2
done
