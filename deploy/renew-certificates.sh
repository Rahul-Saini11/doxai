#!/bin/sh
# Install the documented cron entry only after the approved first deployment.
set -eu
cd /opt/doxai
dc() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
dc run --rm --no-deps certbot renew --quiet --cert-name doxai-api --preferred-profile shortlived \
  --deploy-hook 'chgrp -R 101 /etc/letsencrypt && chmod -R g+rX /etc/letsencrypt'
dc exec -T nginx nginx -t
dc exec -T nginx nginx -s reload
