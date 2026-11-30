#!/usr/bin/env bash
# Throw-away PostgreSQL and Redis for development and integration tests, WITHOUT Docker.
#
# Normal usage is Docker Compose (`npm run dev:infra`). This script is for machines where
# Docker is not available but PostgreSQL (>= 16) and Redis are installed. It starts both on
# 127.0.0.1 only, with the same role, password and database names as docker-compose.yml, so
# the DATABASE_URL and REDIS_URL of .env.example work unchanged.
#
#   scripts/dev-infra-local.sh up       start both (idempotent), print the two URLs
#   scripts/dev-infra-local.sh down     stop both and DELETE their data
#   scripts/dev-infra-local.sh status   say what is running
#   scripts/dev-infra-local.sh env      print the export lines for DATABASE_URL and REDIS_URL
#
# Settings (environment variables, all optional):
#   POSTGRES_PORT (5432)  REDIS_PORT (6379)
#   POSTGRES_DB (shivala_dev)  POSTGRES_USER (shivala)  POSTGRES_PASSWORD (dev-only-not-a-secret)
#   SHIVALA_LOCAL_INFRA_DIR  data directory (default: $TMPDIR/shivala-dev-infra-<pg port>-<redis port>)
#   PG_BIN_DIR               directory of initdb, pg_ctl, psql (found automatically)
#
# Development only: the password is a public placeholder, the data is disposable, nothing
# listens outside the loopback interface. Never use this for anything real.
set -euo pipefail

POSTGRES_PORT="${POSTGRES_PORT:-5432}"
REDIS_PORT="${REDIS_PORT:-6379}"
POSTGRES_DB="${POSTGRES_DB:-shivala_dev}"
POSTGRES_USER="${POSTGRES_USER:-shivala}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-dev-only-not-a-secret}"
INFRA_DIR="${SHIVALA_LOCAL_INFRA_DIR:-${TMPDIR:-/tmp}/shivala-dev-infra-${POSTGRES_PORT}-${REDIS_PORT}}"
PG_DATA="${INFRA_DIR}/postgres"
PG_SOCKETS="${INFRA_DIR}/pg-sockets"
PG_LOG="${INFRA_DIR}/postgres.log"
REDIS_DIR="${INFRA_DIR}/redis"
REDIS_PID="${REDIS_DIR}/redis.pid"
REDIS_LOG="${REDIS_DIR}/redis.log"

die() { echo "dev-infra-local: $*" >&2; exit 1; }

for value in "${POSTGRES_PORT}" "${REDIS_PORT}"; do
  [[ "${value}" =~ ^[0-9]{2,5}$ ]] || die "ports must be numbers (got '${value}')"
done
for value in "${POSTGRES_DB}" "${POSTGRES_USER}"; do
  [[ "${value}" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "POSTGRES_DB and POSTGRES_USER must be plain lowercase identifiers (got '${value}')"
done
[[ "${POSTGRES_PASSWORD}" != *"'"* ]] || die "POSTGRES_PASSWORD must not contain a single quote"

find_pg_bin() {
  if [[ -n "${PG_BIN_DIR:-}" ]]; then echo "${PG_BIN_DIR}"; return; fi
  if command -v pg_ctl >/dev/null 2>&1; then dirname "$(command -v pg_ctl)"; return; fi
  if command -v pg_config >/dev/null 2>&1; then pg_config --bindir; return; fi
  local candidate
  for candidate in /usr/lib/postgresql/*/bin /usr/pgsql-*/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin; do
    if [[ -x "${candidate}/pg_ctl" ]]; then echo "${candidate}"; fi
  done | sort -V | tail -n 1
}

PG_BIN="$(find_pg_bin)"
[[ -n "${PG_BIN}" && -x "${PG_BIN}/pg_ctl" && -x "${PG_BIN}/initdb" ]] \
  || die "PostgreSQL binaries (initdb, pg_ctl) not found. Install PostgreSQL 16 or later, or set PG_BIN_DIR."
command -v redis-server >/dev/null 2>&1 || die "redis-server not found. Install Redis 7 or later."
command -v redis-cli >/dev/null 2>&1 || die "redis-cli not found. Install Redis 7 or later."

# PostgreSQL refuses to run as root: run its commands as the system user "postgres".
PG_RUN_AS=""
if [[ "$(id -u)" -eq 0 ]]; then
  id postgres >/dev/null 2>&1 || die "running as root, and there is no system user 'postgres' to run PostgreSQL."
  command -v runuser >/dev/null 2>&1 || die "running as root, and 'runuser' is not available."
  PG_RUN_AS="postgres"
fi

as_pg() {
  if [[ -n "${PG_RUN_AS}" ]]; then runuser -u "${PG_RUN_AS}" -- "$@"; else "$@"; fi
}

pg_running() { as_pg "${PG_BIN}/pg_ctl" -D "${PG_DATA}" status >/dev/null 2>&1; }
redis_running() { redis-cli -h 127.0.0.1 -p "${REDIS_PORT}" ping 2>/dev/null | grep -q '^PONG$'; }

print_env() {
  echo "export DATABASE_URL='postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${POSTGRES_PORT}/${POSTGRES_DB}'"
  echo "export REDIS_URL='redis://127.0.0.1:${REDIS_PORT}'"
}

up() {
  mkdir -p "${INFRA_DIR}" "${REDIS_DIR}"
  chmod 755 "${INFRA_DIR}"

  if pg_running; then
    echo "PostgreSQL already running (port ${POSTGRES_PORT})."
  else
    if [[ ! -f "${PG_DATA}/PG_VERSION" ]]; then
      mkdir -p "${PG_DATA}" "${PG_SOCKETS}"
      if [[ -n "${PG_RUN_AS}" ]]; then chown -R "${PG_RUN_AS}" "${PG_DATA}" "${PG_SOCKETS}"; fi
      chmod 700 "${PG_DATA}"
      touch "${PG_LOG}"
      if [[ -n "${PG_RUN_AS}" ]]; then chown "${PG_RUN_AS}" "${PG_LOG}"; fi
      # Local socket: trusted (it lives in a private directory). TCP: password, loopback only.
      as_pg "${PG_BIN}/initdb" -D "${PG_DATA}" -U postgres -E UTF8 --locale=C \
        --auth-local=trust --auth-host=scram-sha-256 >/dev/null
    fi
    # track_commit_timestamp: required by the re-check of the notice period (D-072), as in production.
    as_pg "${PG_BIN}/pg_ctl" -D "${PG_DATA}" -l "${PG_LOG}" -w -t 30 \
      -o "-p ${POSTGRES_PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${PG_SOCKETS} -c fsync=off -c track_commit_timestamp=on" \
      start >/dev/null || die "PostgreSQL did not start; see ${PG_LOG}"
    echo "PostgreSQL started (port ${POSTGRES_PORT}, data in ${PG_DATA})."
  fi

  local psql=("${PG_BIN}/psql" -h "${PG_SOCKETS}" -p "${POSTGRES_PORT}" -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt)
  # Same role as the docker-compose image: owner of the development database, may create the
  # databases the integration tests isolate themselves in.
  if [[ "$(as_pg "${psql[@]}" -c "SELECT 1 FROM pg_roles WHERE rolname = '${POSTGRES_USER}'")" != "1" ]]; then
    as_pg "${psql[@]}" -c "CREATE ROLE \"${POSTGRES_USER}\" LOGIN SUPERUSER PASSWORD '${POSTGRES_PASSWORD}'"
  fi
  if [[ "$(as_pg "${psql[@]}" -c "SELECT 1 FROM pg_database WHERE datname = '${POSTGRES_DB}'")" != "1" ]]; then
    as_pg "${psql[@]}" -c "CREATE DATABASE \"${POSTGRES_DB}\" OWNER \"${POSTGRES_USER}\" ENCODING 'UTF8' TEMPLATE template0"
  fi

  if redis_running; then
    echo "Redis already running (port ${REDIS_PORT})."
  else
    # BullMQ requires that keys are never evicted (same options as docker-compose.yml).
    redis-server --port "${REDIS_PORT}" --bind 127.0.0.1 --protected-mode yes \
      --dir "${REDIS_DIR}" --daemonize yes --pidfile "${REDIS_PID}" --logfile "${REDIS_LOG}" \
      --appendonly yes --maxmemory-policy noeviction >/dev/null
    local attempt
    for attempt in $(seq 1 50); do
      if redis_running; then break; fi
      sleep 0.1
    done
    redis_running || die "Redis did not start; see ${REDIS_LOG}"
    echo "Redis started (port ${REDIS_PORT}, data in ${REDIS_DIR})."
  fi

  echo
  echo "Point the tools to this infrastructure (or put the two values in .env):"
  print_env
}

down() {
  if [[ -f "${PG_DATA}/PG_VERSION" ]] && pg_running; then
    as_pg "${PG_BIN}/pg_ctl" -D "${PG_DATA}" -m fast -w -t 30 stop >/dev/null
    echo "PostgreSQL stopped."
  fi
  if redis_running; then
    # Only stop the Redis this script started: its pid file is in our directory.
    if [[ -f "${REDIS_PID}" ]]; then
      redis-cli -h 127.0.0.1 -p "${REDIS_PORT}" shutdown nosave >/dev/null 2>&1 || true
      echo "Redis stopped."
    else
      echo "A Redis answers on port ${REDIS_PORT} but was not started by this script: left running."
    fi
  fi
  case "${INFRA_DIR}" in
    ""|"/"|"${HOME:-/nonexistent}") die "refusing to delete '${INFRA_DIR}'" ;;
  esac
  if [[ -d "${INFRA_DIR}" ]]; then
    rm -rf -- "${INFRA_DIR}"
    echo "Data deleted (${INFRA_DIR})."
  fi
}

status() {
  if [[ -f "${PG_DATA}/PG_VERSION" ]] && pg_running; then echo "PostgreSQL: running (port ${POSTGRES_PORT})"; else echo "PostgreSQL: stopped"; fi
  if redis_running; then echo "Redis: running (port ${REDIS_PORT})"; else echo "Redis: stopped"; fi
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  env) print_env ;;
  *) die "usage: $0 up|down|status|env" ;;
esac
