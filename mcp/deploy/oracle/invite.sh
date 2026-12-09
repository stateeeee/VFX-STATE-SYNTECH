#!/usr/bin/env bash
# Codici di accesso per i clienti (dentro il container).
#   bash invite.sh create "Nome Cliente" [--days 365] [--videos N] [--max-seconds S] [--watermark]
#   bash invite.sh list
#   bash invite.sh revoke ID
# Il codice completo appare UNA sola volta alla creazione: copialo subito.
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi
CONTAINER="${CONTAINER:-vfx-syntech}"
usage() { sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

cmd="${1:-}"; [ -n "$cmd" ] || usage
shift || true
case "$cmd" in
  create)
    [ $# -ge 1 ] || usage
    label="$1"; shift
    $SUDO docker exec "$CONTAINER" node dist/index.js invite create --label "$label" "$@" ;;
  list)
    $SUDO docker exec "$CONTAINER" node dist/index.js invite list ;;
  revoke)
    [ $# -eq 1 ] || usage
    $SUDO docker exec "$CONTAINER" node dist/index.js invite revoke "$1" ;;
  *) usage ;;
esac
