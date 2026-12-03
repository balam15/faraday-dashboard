#!/bin/sh
set -e
umask 077

# Ensure data directory exists
mkdir -p /data
if [ "$(id -u)" -eq 0 ]; then
  echo "Refusing root runtime; run as faraday (UID 1001)." >&2
  exit 1
fi
if [ ! -w /data ]; then
  echo "Persistent /data must be writable by the runtime UID." >&2
  exit 1
fi

# ── Stable SECRET_KEY ────────────────────────────────────────────────
# A random key per restart would invalidate every session on every deploy.
# Use the provided key, else persist a generated one under /data.
if [ -z "$SECRET_KEY" ]; then
  if [ -f /data/secret_key ]; then
    SECRET_KEY="$(cat /data/secret_key)"
  else
    SECRET_KEY="$(python -c 'import secrets; print(secrets.token_hex(32))')"
    printf '%s' "$SECRET_KEY" > /data/secret_key
    chmod 600 /data/secret_key
  fi
fi
export SECRET_KEY
export TOKEN_EXPIRE_MINUTES="${TOKEN_EXPIRE_MINUTES:-480}"
# Defaults so supervisord's %(ENV_..)s expansions always resolve.
# An empty DATABASE_URL makes the app fall back to the SQLite DB_PATH.
export DATABASE_URL="${DATABASE_URL:-}"
export COOKIE_SECURE="${COOKIE_SECURE:-false}"

echo "Starting Vulnera Dashboard..."
echo "Data directory: /data"

# ── Database migrations ──────────────────────────────────────────────
cd /app/backend
echo "Running database migrations..."
# Retry so the app can start alongside a Postgres container that's still
# coming up (e.g. in a Podman pod) without a compose healthcheck.
n=0
until alembic upgrade head; do
  n=$((n + 1))
  if [ "$n" -ge 30 ]; then
    echo "Database not reachable after 30 attempts — giving up." >&2
    exit 1
  fi
  echo "Database not ready, retrying in 2s ($n/30)..."
  sleep 2
done
cd /app

# Volume ownership must be prepared before deployment.

exec /usr/bin/supervisord -c /app/supervisord.conf
