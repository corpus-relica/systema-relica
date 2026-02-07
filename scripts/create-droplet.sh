#!/bin/bash

# =============================================================================
# CREATE DROPLET - Automated Digital Ocean droplet creation via doctl
# =============================================================================
# Creates a new DO droplet configured for Systema Relica deployment.
#
# Prerequisites:
#   - doctl installed and authenticated (doctl auth init)
#   - SSH key registered in DO account
#
# Usage:
#   ./scripts/create-droplet.sh <environment>
#   ./scripts/create-droplet.sh stage
#   ./scripts/create-droplet.sh prod
#
# Options:
#   --region <slug>    DO region (default: nyc1)
#   --size <slug>      Droplet size (default: s-4vcpu-8gb)
#   --ssh-key <id>     SSH key ID or fingerprint (auto-detected if only one)
#   --dry-run          Show what would be created without creating it

set -e

# =============================================================================
# Configuration
# =============================================================================

DEFAULT_REGION="nyc1"
DEFAULT_SIZE="s-4vcpu-8gb"
IMAGE="ubuntu-24-04-x64"
NAME_PREFIX="relica"

# =============================================================================
# Parse arguments
# =============================================================================

ENV=""
REGION="$DEFAULT_REGION"
SIZE="$DEFAULT_SIZE"
SSH_KEY=""
DRY_RUN=false

while [[ $# -gt 0 ]]; do
  case $1 in
    stage|prod)
      ENV="$1"
      shift
      ;;
    --region)
      REGION="$2"
      shift 2
      ;;
    --size)
      SIZE="$2"
      shift 2
      ;;
    --ssh-key)
      SSH_KEY="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      echo "Usage: $0 <stage|prod> [options]"
      echo ""
      echo "Options:"
      echo "  --region <slug>    DO region (default: $DEFAULT_REGION)"
      echo "  --size <slug>      Droplet size (default: $DEFAULT_SIZE)"
      echo "  --ssh-key <id>     SSH key ID or fingerprint"
      echo "  --dry-run          Show what would be created"
      echo ""
      echo "Examples:"
      echo "  $0 stage"
      echo "  $0 prod --region sfo3"
      echo "  $0 stage --size s-2vcpu-4gb --dry-run"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1"
      echo "Usage: $0 <stage|prod> [options]"
      exit 1
      ;;
  esac
done

# =============================================================================
# Validate inputs
# =============================================================================

if [ -z "$ENV" ]; then
  echo "Error: Environment required (stage or prod)"
  echo "Usage: $0 <stage|prod> [options]"
  exit 1
fi

DROPLET_NAME="${NAME_PREFIX}-${ENV}"

# Check doctl is installed
if ! command -v doctl &> /dev/null; then
  echo "Error: doctl is not installed."
  echo ""
  echo "Install with:"
  echo "  snap install doctl"
  echo "  # or"
  echo "  brew install doctl"
  echo ""
  echo "Then authenticate:"
  echo "  doctl auth init"
  exit 1
fi

# Check doctl is authenticated
if ! doctl account get &> /dev/null 2>&1; then
  echo "Error: doctl is not authenticated."
  echo "Run: doctl auth init"
  exit 1
fi

# =============================================================================
# Detect SSH key if not provided
# =============================================================================

if [ -z "$SSH_KEY" ]; then
  echo "Detecting SSH keys from DO account..."
  SSH_KEYS=$(doctl compute ssh-key list --format ID,Name,FingerPrint --no-header)
  KEY_COUNT=$(echo "$SSH_KEYS" | wc -l)

  if [ "$KEY_COUNT" -eq 0 ]; then
    echo "Error: No SSH keys found in your DO account."
    echo "Add one at: https://cloud.digitalocean.com/account/security"
    exit 1
  elif [ "$KEY_COUNT" -eq 1 ]; then
    SSH_KEY=$(echo "$SSH_KEYS" | awk '{print $1}')
    KEY_NAME=$(echo "$SSH_KEYS" | awk '{print $2}')
    echo "  Using SSH key: $KEY_NAME ($SSH_KEY)"
  else
    echo ""
    echo "Multiple SSH keys found:"
    echo "$SSH_KEYS" | nl -ba
    echo ""
    read -p "Enter SSH key ID or fingerprint: " SSH_KEY
    if [ -z "$SSH_KEY" ]; then
      echo "Error: SSH key required."
      exit 1
    fi
  fi
fi

# =============================================================================
# Check for existing droplet
# =============================================================================

EXISTING=$(doctl compute droplet list --format Name --no-header | grep "^${DROPLET_NAME}$" || true)
if [ -n "$EXISTING" ]; then
  echo ""
  echo "Warning: Droplet '$DROPLET_NAME' already exists!"
  echo ""
  doctl compute droplet list --format ID,Name,PublicIPv4,Region,Status --no-header | grep "$DROPLET_NAME"
  echo ""
  read -p "Delete and recreate? (y/N): " CONFIRM
  if [ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ]; then
    EXISTING_ID=$(doctl compute droplet list --format ID,Name --no-header | grep "$DROPLET_NAME" | awk '{print $1}')
    echo "Deleting existing droplet $EXISTING_ID..."
    doctl compute droplet delete "$EXISTING_ID" --force
    echo "Waiting for deletion..."
    sleep 10
  else
    echo "Aborted."
    exit 0
  fi
fi

# =============================================================================
# Create droplet
# =============================================================================

echo ""
echo "Creating droplet:"
echo "  Name:    $DROPLET_NAME"
echo "  Image:   $IMAGE"
echo "  Size:    $SIZE"
echo "  Region:  $REGION"
echo "  SSH Key: $SSH_KEY"
echo ""

if [ "$DRY_RUN" = true ]; then
  echo "[DRY RUN] Would create droplet with:"
  echo "  doctl compute droplet create $DROPLET_NAME \\"
  echo "    --image $IMAGE \\"
  echo "    --size $SIZE \\"
  echo "    --region $REGION \\"
  echo "    --ssh-keys $SSH_KEY \\"
  echo "    --wait \\"
  echo "    --format ID,Name,PublicIPv4,Region,Status"
  exit 0
fi

echo "Creating droplet (this may take 1-2 minutes)..."
doctl compute droplet create "$DROPLET_NAME" \
  --image "$IMAGE" \
  --size "$SIZE" \
  --region "$REGION" \
  --ssh-keys "$SSH_KEY" \
  --wait \
  --format ID,Name,PublicIPv4,Region,Status

# =============================================================================
# Get droplet IP
# =============================================================================

echo ""
echo "Waiting for network assignment..."
sleep 5

DROPLET_IP=$(doctl compute droplet list --format Name,PublicIPv4 --no-header | grep "^${DROPLET_NAME}" | awk '{print $2}')

if [ -z "$DROPLET_IP" ]; then
  echo "Warning: Could not detect IP. Check manually:"
  echo "  doctl compute droplet list"
  exit 1
fi

echo ""
echo "==========================================================================="
echo "Droplet created successfully!"
echo ""
echo "  Name:   $DROPLET_NAME"
echo "  IP:     $DROPLET_IP"
echo "  Region: $REGION"
echo "  Size:   $SIZE"
echo ""
echo "Next steps:"
echo "  1. Wait ~30 seconds for SSH to become available"
echo "  2. Test SSH: ssh root@$DROPLET_IP"
echo "  3. Provision: ./scripts/provision-droplet.sh $DROPLET_IP"
echo "==========================================================================="
