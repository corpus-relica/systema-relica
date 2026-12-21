DEPLOY_SECRET_KEYS="POSTGRES_PASSWORD REDIS_PASSWORD JWT_SECRET"
MIN_JWT_SECRET_LENGTH=32
PUBLISHED_SECRETS=(
  password
  redis
  development-secret-change-in-production
  your_secure_postgres_password
  your_secure_redis_password
  your_secure_jwt_secret_key_change_in_production
  your-secret-key
  your-secret-key-here
)

env_file_value() {
  local file="$1" key="$2" line value
  line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}[[:space:]]*=" "$file" | tail -n 1 || true)
  value="${line#*=}"
  value="${value//$'\r'/}"
  value="${value#"${value%%[![:space:]]*}"}"
  case "$value" in
    \"*\"*)
      value="${value#\"}"
      value="${value%%\"*}"
      ;;
    \'*\'*)
      value="${value#\'}"
      value="${value%%\'*}"
      ;;
    *)
      value="${value%%[[:space:]]#*}"
      value="${value%"${value##*[![:space:]]}"}"
      ;;
  esac
  printf '%s' "$value"
}

is_published_secret() {
  local value="$1" published
  for published in "${PUBLISHED_SECRETS[@]}"; do
    [ "$value" = "$published" ] && return 0
  done
  return 1
}

check_deploy_secrets() {
  local file="$1" key value failed=0
  if [ ! -f "$file" ]; then
    echo "FAIL  $file not found: copy .env.stage.example there and fill in $DEPLOY_SECRET_KEYS"
    return 1
  fi
  for key in $DEPLOY_SECRET_KEYS; do
    value=$(env_file_value "$file" "$key")
    if [ -z "$value" ]; then
      echo "FAIL  $key: empty in $file"
      failed=1
    elif is_published_secret "$value"; then
      echo "FAIL  $key: a default value published in Relica's code or examples"
      failed=1
    elif [ "$key" = JWT_SECRET ] && [ "${#value}" -lt "$MIN_JWT_SECRET_LENGTH" ]; then
      echo "FAIL  $key: shorter than $MIN_JWT_SECRET_LENGTH characters"
      failed=1
    fi
  done
  if [ "$failed" -ne 0 ]; then
    echo "Nothing was started. Generate each value with: openssl rand -hex 32"
    echo "A new database or Redis password must also be set in Postgres (ALTER USER) or Redis itself."
    return 1
  fi
  echo "ok    $DEPLOY_SECRET_KEYS are set in $file"
}
