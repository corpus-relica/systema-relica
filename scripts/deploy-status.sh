#!/bin/bash

# =============================================================================
# DEPLOY STATUS - Show PM2 deployment status and recent logs
# =============================================================================
#
# Usage:
#   ./scripts/deploy-status.sh
#   yarn deploy:status

echo "📊 PM2 Service Status"
echo "═══════════════════════════════════════════════════════════════════════════"
echo ""

pm2 status

echo ""
echo "📋 Recent Logs (last 15 lines per service)"
echo "═══════════════════════════════════════════════════════════════════════════"
echo ""

pm2 logs --lines 15 --nostream

echo ""
echo "═══════════════════════════════════════════════════════════════════════════"
echo "💡 Tips:"
echo "   pm2 logs            - Stream all logs in real-time"
echo "   pm2 logs <service>  - Stream specific service logs"
echo "   pm2 monit           - Interactive monitoring dashboard"
echo "═══════════════════════════════════════════════════════════════════════════"
