#!/bin/bash

# =============================================================================
# SETUP NGINX - One-time per-droplet nginx + SSL setup
# =============================================================================
# Installs nginx and certbot, deploys the systema-relica nginx config with
# SSL certificates from Let's Encrypt.
#
# Usage:
#   ./scripts/setup-nginx.sh <domain>
#
# Examples:
#   ./scripts/setup-nginx.sh stage.relica.dev    # Stage droplet
#   ./scripts/setup-nginx.sh relica.dev           # Prod droplet
#
# Prerequisites:
#   - Run ON the droplet (SSH in first)
#   - DNS A record for <domain> must already point to this droplet's IP
#   - Port 80 must be reachable (for Let's Encrypt HTTP challenge)
#   - Systema Relica code deployed to /opt/systema-relica
#
# This script is idempotent - safe to re-run.

set -e

DOMAIN="$1"
DEPLOY_DIR="/opt/systema-relica"
NGINX_CONF_TEMPLATE="$DEPLOY_DIR/config/nginx/systema-relica.conf"
NGINX_SITE_CONF="/etc/nginx/sites-available/systema-relica"
CERTBOT_WEBROOT="/var/www/certbot"

# =============================================================================
# Validate arguments
# =============================================================================

if [ -z "$DOMAIN" ]; then
  echo "Usage: $0 <domain>"
  echo ""
  echo "Examples:"
  echo "  $0 stage.relica.dev"
  echo "  $0 relica.dev"
  exit 1
fi

echo "==========================================================================="
echo "Systema Relica - Nginx + SSL Setup"
echo "==========================================================================="
echo ""
echo "  Domain:  $DOMAIN"
echo "  Time:    $(date)"
echo ""

# =============================================================================
# Install nginx
# =============================================================================

echo "Installing nginx..."
if command -v nginx &> /dev/null; then
  echo "  nginx already installed: $(nginx -v 2>&1 | awk -F/ '{print $2}')"
else
  apt-get update -qq
  apt-get install -y -qq nginx
  echo "  Installed: $(nginx -v 2>&1 | awk -F/ '{print $2}')"
fi

# Ensure nginx is enabled and running
systemctl enable nginx
systemctl start nginx
echo ""

# =============================================================================
# Install certbot
# =============================================================================

echo "Installing certbot..."
if command -v certbot &> /dev/null; then
  echo "  certbot already installed: $(certbot --version 2>&1 | awk '{print $2}')"
else
  apt-get install -y -qq certbot python3-certbot-nginx
  echo "  Installed: $(certbot --version 2>&1 | awk '{print $2}')"
fi
echo ""

# =============================================================================
# Deploy nginx config
# =============================================================================

echo "Deploying nginx configuration..."

# Verify template exists
if [ ! -f "$NGINX_CONF_TEMPLATE" ]; then
  echo "ERROR: Config template not found: $NGINX_CONF_TEMPLATE"
  echo "  Ensure the repo is deployed to $DEPLOY_DIR first."
  exit 1
fi

# Create certbot webroot directory
mkdir -p "$CERTBOT_WEBROOT"

# Substitute domain placeholder and write config
sed "s/{{DOMAIN}}/$DOMAIN/g" "$NGINX_CONF_TEMPLATE" > "$NGINX_SITE_CONF"
echo "  Config written to $NGINX_SITE_CONF"

# Enable the site (symlink to sites-enabled)
ln -sf "$NGINX_SITE_CONF" /etc/nginx/sites-enabled/systema-relica
echo "  Site enabled"

# Remove default nginx site if present
if [ -f /etc/nginx/sites-enabled/default ]; then
  rm -f /etc/nginx/sites-enabled/default
  echo "  Default site removed"
fi

echo ""

# =============================================================================
# Obtain SSL certificate
# =============================================================================

echo "Setting up SSL certificate..."

# Check if certificate already exists
if [ -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  echo "  Certificate already exists for $DOMAIN"
  echo "  To renew: certbot renew"
else
  echo "  Requesting certificate from Let's Encrypt..."
  echo ""

  # Temporarily use a simple HTTP config for certbot to validate
  # (the full config references SSL certs that don't exist yet)
  cat > /tmp/nginx-certbot-bootstrap.conf <<TEMPEOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    location /.well-known/acme-challenge/ {
        root $CERTBOT_WEBROOT;
    }

    location / {
        return 200 'Certbot bootstrap - SSL setup in progress';
        add_header Content-Type text/plain;
    }
}
TEMPEOF

  # Use bootstrap config temporarily
  cp "$NGINX_SITE_CONF" /tmp/nginx-site-backup.conf
  cp /tmp/nginx-certbot-bootstrap.conf "$NGINX_SITE_CONF"
  nginx -t && systemctl reload nginx

  # Request certificate
  certbot certonly \
    --webroot \
    --webroot-path "$CERTBOT_WEBROOT" \
    -d "$DOMAIN" \
    --non-interactive \
    --agree-tos \
    --email admin@corpusrelica.com \
    --no-eff-email

  # Restore the full nginx config (now certs exist)
  cp /tmp/nginx-site-backup.conf "$NGINX_SITE_CONF"
  rm -f /tmp/nginx-certbot-bootstrap.conf /tmp/nginx-site-backup.conf

  echo ""
  echo "  Certificate obtained successfully"
fi

echo ""

# =============================================================================
# Verify and reload nginx
# =============================================================================

echo "Testing nginx configuration..."
if nginx -t 2>&1; then
  echo "  Configuration valid"
else
  echo "ERROR: nginx configuration test failed"
  echo "  Check: $NGINX_SITE_CONF"
  exit 1
fi

echo "Reloading nginx..."
systemctl reload nginx
echo "  Done"
echo ""

# =============================================================================
# Verify certbot auto-renewal
# =============================================================================

echo "Checking certbot auto-renewal..."
if systemctl is-active --quiet certbot.timer 2>/dev/null; then
  echo "  certbot.timer is active"
elif systemctl is-active --quiet snap.certbot.renew.timer 2>/dev/null; then
  echo "  snap.certbot.renew.timer is active"
else
  echo "  WARNING: No certbot renewal timer found"
  echo "  Certificates may not auto-renew. Check: systemctl list-timers"
fi

# Test renewal (dry run)
echo "  Testing renewal (dry run)..."
if certbot renew --dry-run --quiet 2>/dev/null; then
  echo "  Renewal test passed"
else
  echo "  WARNING: Renewal dry-run failed. Check certbot logs."
fi
echo ""

# =============================================================================
# Summary
# =============================================================================

echo "==========================================================================="
echo "Nginx + SSL setup complete!"
echo ""
echo "  Domain:     https://$DOMAIN"
echo "  Config:     $NGINX_SITE_CONF"
echo "  SSL Cert:   /etc/letsencrypt/live/$DOMAIN/"
echo "  Frontend:   $DEPLOY_DIR/packages/knowledge-integrator/dist/"
echo "  Portal API: http://127.0.0.1:2204 (proxied)"
echo ""
echo "  Nginx status:  systemctl status nginx"
echo "  Nginx logs:    journalctl -u nginx -f"
echo "  Access logs:   /var/log/nginx/access.log"
echo "  Error logs:    /var/log/nginx/error.log"
echo ""
echo "==========================================================================="
