#!/usr/bin/env bash
# Tiene il nome DuckDNS puntato all'IP pubblico della VM. Il token sta SOLO in /etc/vfx-syntech/duckdns.token (mai nel repo).
#   Una volta:   sudo bash duckdns.sh install   (salva il token chiesto a video, copia questo script in
#                                                /usr/local/sbin/vfx-syntech-duckdns e attiva il cron ogni 5 minuti)
#   Dal cron:    vfx-syntech-duckdns            (aggiorna l'IP)
set -euo pipefail

DOMAIN="${DUCKDNS_DOMAIN:-vfx-syntech}"      # solo la parte prima di .duckdns.org
TOKEN_FILE="/etc/vfx-syntech/duckdns.token"
INSTALLED="/usr/local/sbin/vfx-syntech-duckdns"
CRON_FILE="/etc/cron.d/vfx-syntech-duckdns"

if [ "$(id -u)" -ne 0 ]; then echo "Lancia con sudo." >&2; exit 1; fi

if [ "${1:-}" = install ]; then
  install -d -m 700 /etc/vfx-syntech
  if [ ! -s "$TOKEN_FILE" ]; then
    read -r -s -p "Incolla il token DuckDNS e premi Invio: " tok; echo
    [ -n "$tok" ] || { echo "Token vuoto." >&2; exit 1; }
    (umask 077; printf '%s\n' "$tok" > "$TOKEN_FILE")
  fi
  chmod 600 "$TOKEN_FILE"
  # copia di proprieta' di root: il cron (root) non esegue mai uno script in una cartella scrivibile da altri
  install -o root -g root -m 755 "${BASH_SOURCE[0]}" "$INSTALLED"
  printf '*/5 * * * * root %s >> /var/log/vfx-duckdns.log 2>&1\n' "$INSTALLED" > "$CRON_FILE"
  chmod 644 "$CRON_FILE"
  echo "Cron attivato ($CRON_FILE)."
fi

[ -s "$TOKEN_FILE" ] || { echo "Manca $TOKEN_FILE (lancia: sudo bash duckdns.sh install)." >&2; exit 1; }
TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
# La richiesta va a curl come config su stdin (-K -): il token non compare negli argomenti dei processi.
# ip vuoto = DuckDNS usa l'IP da cui arriva la richiesta (quello pubblico della VM)
RESP="$(printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip="\n' "$DOMAIN" "$TOKEN" \
  | curl -fsS --max-time 20 -K -)"
echo "$(date -Is) duckdns: $RESP"
[ "$RESP" = OK ] || { echo "DuckDNS ha risposto '$RESP' (controlla nome e token)." >&2; exit 1; }
