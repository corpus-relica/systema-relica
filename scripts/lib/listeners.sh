RELICA_PORTS="2204 3000 3001 3003 3004 3005 3006 5432 6379"
OPEN_PORTS="22 80 443"

relica_port_name() {
  case "$1" in
    2204) echo "Portal" ;;
    3000) echo "Archivist" ;;
    3001) echo "Clarity2" ;;
    3003) echo "Aperture" ;;
    3004) echo "Shutter" ;;
    3005) echo "Prism" ;;
    3006) echo "NOUS" ;;
    5432) echo "PostgreSQL" ;;
    6379) echo "Redis" ;;
    *) return 1 ;;
  esac
}

listens_on_loopback() {
  local local_address="$1" address
  case "$local_address" in
    *%lo:*) return 0 ;;
  esac
  address="${local_address%:*}"
  address="${address%%\%*}"
  case "$address" in
    127.* | "[::1]" | "::1" | "[::ffff:127."*) return 0 ;;
  esac
  return 1
}

check_listeners() {
  local state recv send local_address rest port name failed=0
  while read -r state recv send local_address rest; do
    [ -n "$local_address" ] || continue
    port="${local_address##*:}"
    listens_on_loopback "$local_address" && continue
    if name=$(relica_port_name "$port"); then
      echo "FAIL  $name ($port) listens on $local_address: other machines can reach it unless a firewall stops them"
      failed=1
    else
      case " $OPEN_PORTS " in
        *" $port "*) ;;
        *) echo "WARN  port $port listens on $local_address: not Relica's, check it is meant to be reachable" ;;
      esac
    fi
  done
  return "$failed"
}

port_answers() {
  local host="$1" port="$2"
  if command -v timeout >/dev/null 2>&1; then
    timeout 3 bash -c "exec 3<>/dev/tcp/$host/$port" >/dev/null 2>&1
  elif command -v nc >/dev/null 2>&1; then
    nc -z -w 3 "$host" "$port" >/dev/null 2>&1
  else
    return 2
  fi
}
