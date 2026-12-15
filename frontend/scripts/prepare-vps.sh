#!/usr/bin/env bash
# Prepares the shared temestudo VPS for filmes once, before the first deploy
# (ADR 0006), modeled on pesquisa-relacionamentos' `prepare-vps.sh`. Runs as
# root over ssh, from the repository root:
#
#   ssh root@<ip> 'bash -s -- <Let's Encrypt e-mail>' < frontend/scripts/prepare-vps.sh
#
# The VPS already serves temestudo.cloud and saude.temestudo.cloud, so this
# script only adds: a swap file, the `/opt/filmes` folders (the volume with `db/` for the
# database versions, `backups/` for the nightly copies of users.sqlite, and
# room for `auth.sqlite` and `users.sqlite`), a temporary vhost on port 80
# that only serves certbot's challenge for finder.temestudo.cloud while no
# live vhost does, and the certificate, by webroot, for finder.temestudo.cloud
# and cinema.temestudo.cloud (the old name, which redirects to it, #1807),
# and the VAPID key for web push and the debrid encryption key in `app.env`. It
# installs Docker, Nginx and certbot only when one is missing, never upgrades them, and touches no other site's file, port or
# container. The real vhost comes with the first deploy (`vps.ts`). It can run
# again: what is already done stays as it is.
set -euo pipefail

EMAIL=${1:?"Usage: bash -s -- <e-mail for the certificate notices>"}
HOST=finder.temestudo.cloud
# The name before the Finder (#1807): the same certificate covers it, so its
# 301 keeps working on https.
OLD_HOST=cinema.temestudo.cloud
ROOT=/opt/filmes
ACME=$ROOT/acme
CERT=/etc/letsencrypt/live/$HOST/fullchain.pem

MISSING=()
command -v docker >/dev/null || MISSING+=(docker.io)
command -v nginx >/dev/null || MISSING+=(nginx)
command -v certbot >/dev/null || MISSING+=(certbot)
command -v flock >/dev/null || MISSING+=(util-linux)
# db:publish sends the database with rsync, which resumes.
command -v rsync >/dev/null || MISSING+=(rsync)
# The deploy clones filmes-dados into the volume once (ADR 0005).
command -v git >/dev/null || MISSING+=(git)
if [ ${#MISSING[@]} -gt 0 ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq "${MISSING[@]}" >/dev/null
  systemctl enable --now docker nginx >/dev/null
fi

# 4 GB of swap on the 3.9 GB VPS (#892), the host's only one: a peak (a
# deploy's two containers, a database rebuild) pages out instead of meeting
# the OOM killer. Swappiness 10 keeps the apps in RAM until it is short.
SWAP=/swapfile
if ! swapon --show=NAME --noheadings | grep -qxF "$SWAP"; then
  if [ ! -f "$SWAP" ]; then
    fallocate -l 4G "$SWAP"
    chmod 600 "$SWAP"
    mkswap "$SWAP" >/dev/null
  fi
  swapon "$SWAP"
fi
grep -qE "^$SWAP\s" /etc/fstab || echo "$SWAP none swap sw 0 0" >> /etc/fstab
echo 'vm.swappiness = 10' > /etc/sysctl.d/90-filmes-swap.conf
sysctl -q -p /etc/sysctl.d/90-filmes-swap.conf
echo "Swap: $(swapon --show=NAME,SIZE --noheadings | tr -s ' ' | paste -sd ',' -), swappiness $(sysctl -n vm.swappiness)."

install -d -m 755 "$ROOT" "$ACME" "$ROOT/public" /var/log/nginx/filmes /etc/nginx/filmes /var/cache/nginx/filmes
# The volume the container mounts at /data, owned by the image's `node`
# user (UID 1000). The deploy also ensures it, and pins users.sqlite at
# /data/users.sqlite in app.env (ADR 0010, #483).
install -d -m 750 "$ROOT/data" "$ROOT/data/db" "$ROOT/data/backups"
chown 1000:1000 "$ROOT/data" "$ROOT/data/db" "$ROOT/data/backups"

# The VAPID key for web push (ADR 0011, #577), made once into the app's
# environment, which only root reads and each swap passes to the container.
# Never printed: a new key would orphan every browser's subscription.
APP_ENV=$ROOT/app.env
if grep -q '^FILMES_VAPID_CHAVE=' "$APP_ENV" 2>/dev/null; then
  echo "The VAPID key already exists in $APP_ENV."
else
  command -v openssl >/dev/null || { echo "The VPS has no openssl for the VAPID key." >&2; exit 1; }
  ( umask 077
    VAPID=$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 \
      | openssl pkcs8 -topk8 -nocrypt -outform DER | base64 -w0)
    printf 'FILMES_VAPID_CHAVE=%s\n' "$VAPID" >> "$APP_ENV" )
  echo "VAPID key generated into $APP_ENV."
fi

# The key that encrypts each Casa's debrid key (#1812, ADR 0014). It is
# hashed once with SHA-256, with no KDF, so it must be random and high
# entropy, never a passphrase: 32 random bytes. Never printed: a new key
# leaves every stored debrid key unreadable until each Casa saves it again.
if grep -q '^FILMES_DEBRID_CHAVE=' "$APP_ENV" 2>/dev/null; then
  echo "The debrid key already exists in $APP_ENV."
else
  command -v openssl >/dev/null || { echo "The VPS has no openssl for the debrid key." >&2; exit 1; }
  ( umask 077
    printf 'FILMES_DEBRID_CHAVE=%s\n' "$(openssl rand -base64 32)" >> "$APP_ENV" )
  echo "Debrid key generated into $APP_ENV."
fi

if [ -f "$CERT" ]; then
  echo "The certificate for $HOST already exists."
else
  # Before the first deploy, or before the first deploy of the Finder's
  # vhost, which the live filmes.conf of cinema.temestudo.cloud does not
  # serve yet. That one still serves $OLD_HOST's challenge from the same
  # webroot. No default_server: temestudo's vhost has it.
  if ! grep -qs "server_name $HOST" /etc/nginx/sites-enabled/filmes.conf; then
    NAMES=$HOST
    [ -e /etc/nginx/sites-enabled/filmes.conf ] || NAMES="$HOST $OLD_HOST"
    cat > /etc/nginx/sites-available/filmes-acme.conf <<EOF
# Temporary, until the deploy installs the Finder's filmes.conf.
server {
  listen 80;
  listen [::]:80;
  server_name $NAMES;
  access_log off;
  location ^~ /.well-known/acme-challenge/ { root $ACME; }
  location / { return 503; }
}
EOF
    ln -sfn /etc/nginx/sites-available/filmes-acme.conf /etc/nginx/sites-enabled/filmes-acme.conf
    if ! nginx -t 2>/tmp/filmes-nginx-t.txt; then
      cat /tmp/filmes-nginx-t.txt >&2
      rm -f /etc/nginx/sites-enabled/filmes-acme.conf /etc/nginx/sites-available/filmes-acme.conf
      echo "nginx -t refused the temporary vhost; it was removed and nothing else changed." >&2
      exit 1
    fi
    systemctl reload nginx
  fi
  DOMAINS=(-d "$HOST")
  if getent hosts "$OLD_HOST" >/dev/null; then DOMAINS+=(-d "$OLD_HOST"); fi
  certbot certonly --webroot -w "$ACME" --cert-name "$HOST" "${DOMAINS[@]}" \
    --email "$EMAIL" --agree-tos --no-eff-email -n \
    --deploy-hook 'systemctl reload nginx'
fi

# Renewal uses the same webroot, which the real vhost also serves.
certbot renew --cert-name "$HOST" --dry-run -q && echo "Certificate renewal works."
echo "VPS ready for filmes. The next push to master (or the Deploy's 'Run workflow') publishes the site."
