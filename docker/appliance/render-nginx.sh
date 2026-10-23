#!/bin/bash

# =============================================================================
# RENDER NGINX - the appliance's plain-http site, from the droplets' template
# =============================================================================
# The appliance (#1409) serves on one plain-http port inside its container,
# while config/nginx/systema-relica.conf is written for a droplet: an
# HTTP->HTTPS redirect server, then a TLS server. Rendering from that
# template (rather than keeping a second copy) means a Portal route added to
# the template reaches the appliance too, and the template stays guarded by
# Portal's nginx-proxy-coverage.spec.ts.
#
# What changes: the redirect server is dropped; the TLS server listens on 80
# and loses its ssl_* lines and HSTS header; server_name becomes "_".
# Everything else (every location, the viewfinder root) is kept as written.
#
# Usage:
#   render-nginx.sh <template> <output>

set -euo pipefail

TEMPLATE="${1:?usage: render-nginx.sh <template> <output>}"
OUTPUT="${2:?usage: render-nginx.sh <template> <output>}"

awk '
  # Skip the first server block (the HTTP->HTTPS redirect), whole.
  !skipped && /^server[[:space:]]*\{/ { skipping = 1; depth = 0 }
  skipping {
    depth += gsub(/\{/, "{") - gsub(/\}/, "}")
    if (depth == 0) { skipping = 0; skipped = 1 }
    next
  }
  /listen[[:space:]]+443/        { sub(/443 ssl http2/, "80"); print; next }
  /listen[[:space:]]+\[::\]:443/ { sub(/\[::\]:443 ssl http2/, "[::]:80"); print; next }
  /^[[:space:]]*ssl_/            { next }
  /Strict-Transport-Security/    { next }
  /server_name/                  { sub(/\{\{DOMAIN\}\}/, "_") }
  { print }
' "$TEMPLATE" > "$OUTPUT"

# Guards: no route lost, nothing droplet-only left behind.
count() { grep -c "$1" "$2" || true; }

want=$(count 'proxy_pass http://127.0.0.1:2204' "$TEMPLATE")
got=$(count 'proxy_pass http://127.0.0.1:2204' "$OUTPUT")
if [ "$want" -eq 0 ] || [ "$want" -ne "$got" ]; then
  echo "render-nginx: expected $want Portal proxy routes, rendered $got" >&2
  exit 1
fi

for leftover in '{{DOMAIN}}' 'ssl' '443' 'letsencrypt' 'return 301'; do
  if grep -q "$leftover" "$OUTPUT"; then
    echo "render-nginx: \"$leftover\" survived in $OUTPUT" >&2
    exit 1
  fi
done

echo "render-nginx: $got Portal routes, plain http on port 80 -> $OUTPUT"
