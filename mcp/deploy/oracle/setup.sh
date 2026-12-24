#!/usr/bin/env bash
# VFX SYNTECH MCP: installazione completa su una VM Ubuntu (Oracle Cloud Always Free, anche ARM).
# Si lancia UNA volta dal checkout del progetto (/opt/vfx-syntech/repo), come utente "ubuntu":
#   bash mcp/deploy/oracle/setup.sh        (si puo' rilanciare: non rompe nulla)
# Repository privato: prima   read -r -s -p "Token: " GITHUB_TOKEN; export GITHUB_TOKEN
# Prova senza modificare nulla:   DRY_RUN=1 bash setup.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$HERE/../../.." && pwd)"
DEPLOY_DIR="$REPO_DIR/mcp/deploy/oracle"
ETC_DIR="/etc/vfx-syntech"
DRY_RUN="${DRY_RUN:-0}"
export SECCOMP_PROFILE="$DEPLOY_DIR/seccomp_profile.json"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
run() { if [ "$DRY_RUN" = 1 ]; then printf '[dry-run] %s\n' "$*"; else "$@"; fi; }

if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi

# git con GITHUB_TOKEN: l'intestazione passa per variabili d'ambiente (non negli argomenti, non nel repository)
git_auth() {
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.extraHeader" \
      GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)" git "$@"
  else
    git "$@"
  fi
}

say "1/7 Firewall della VM (porte 80 e 443), PRIMA di Docker"
# Le immagini Oracle hanno regole iptables che rifiutano tutto tranne SSH: inserisco le due porte PRIMA del REJECT.
# Si modifica /etc/iptables/rules.v4 (persistente) e si applica la stessa regola a caldo; niente "netfilter-persistent save",
# che salverebbe anche le catene di Docker. Le porte pubblicate da Docker passano da FORWARD/DOCKER, non da INPUT:
# queste regole servono comunque come cintura e bretelle.
RULES=/etc/iptables/rules.v4
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] iptables: ACCEPT tcp 80 e 443 prima del REJECT (a caldo e in $RULES)"
else
  if ! command -v netfilter-persistent >/dev/null 2>&1; then
    echo iptables-persistent iptables-persistent/autosave_v4 boolean false | $SUDO debconf-set-selections
    echo iptables-persistent iptables-persistent/autosave_v6 boolean false | $SUDO debconf-set-selections
    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent netfilter-persistent
  fi
  for p in 80 443; do
    if ! $SUDO iptables -C INPUT -p tcp -m state --state NEW --dport "$p" -j ACCEPT 2>/dev/null; then
      n="$($SUDO iptables -L INPUT --line-numbers -n | awk '/REJECT/ {print $1; exit}')"
      $SUDO iptables -I INPUT "${n:-1}" -p tcp -m state --state NEW --dport "$p" -j ACCEPT
    fi
    if $SUDO test -f "$RULES" && ! $SUDO grep -Eq -- "--dport $p -j ACCEPT" "$RULES"; then
      $SUDO sed -i "0,/^-A INPUT -j REJECT/s//-A INPUT -p tcp -m state --state NEW -m tcp --dport $p -j ACCEPT\n&/" "$RULES"
    fi
  done
fi

say "2/7 Docker"
if ! command -v docker >/dev/null 2>&1; then
  if [ "$DRY_RUN" = 1 ]; then echo "[dry-run] curl -fsSL https://get.docker.com | sh"
  else curl -fsSL https://get.docker.com | $SUDO sh; fi
fi
run $SUDO systemctl enable --now docker
if [ "$DRY_RUN" != 1 ]; then $SUDO docker compose version >/dev/null 2>&1 || $SUDO apt-get install -y docker-compose-plugin; fi

say "3/7 Codice del progetto (checkout: $REPO_DIR)"
run git_auth -C "$REPO_DIR" pull --ff-only

say "4/7 Controllo architettura dell'immagine"
if grep -Eiq 'amd64|x86' "$REPO_DIR/mcp/Dockerfile"; then
  echo "ATTENZIONE: il Dockerfile cita amd64/x86: potrebbe non funzionare su ARM." >&2
fi
echo "architettura della VM: $(uname -m)"

say "5/7 Password del proprietario"
run $SUDO install -d -m 700 "$ETC_DIR"
PASS_LINE="gia' presente (per rivederla: sudo cat $ETC_DIR/owner-passphrase)"
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] genero $ETC_DIR/owner-passphrase se manca"
elif ! $SUDO test -s "$ETC_DIR/owner-passphrase"; then
  # 0644 dentro una cartella 0700 di root: il container (utente non-root) la legge, gli altri utenti della VM no
  openssl rand -base64 24 | $SUDO tee "$ETC_DIR/owner-passphrase" >/dev/null
  $SUDO chmod 644 "$ETC_DIR/owner-passphrase"
  PASS_LINE="$($SUDO cat "$ETC_DIR/owner-passphrase")"   # mostrata solo adesso, non a ogni rilancio
  echo "Creata una nuova password."
fi

say "6/7 Costruzione dell'immagine (5-15 minuti la prima volta)"
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] cd $REPO_DIR && docker build -f mcp/Dockerfile -t vfx-syntech-mcp ."
else
  (cd "$REPO_DIR" && $SUDO docker build -f mcp/Dockerfile -t vfx-syntech-mcp .)
fi

say "7/7 Avvio (server + HTTPS automatico)"
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] docker compose up -d in $DEPLOY_DIR (SECCOMP_PROFILE=$SECCOMP_PROFILE)"
else
  (cd "$DEPLOY_DIR" && $SUDO env SECCOMP_PROFILE="$SECCOMP_PROFILE" docker compose up -d --remove-orphans)
  echo "Controllo che Chromium parta davvero (doctor)..."
  sleep 5
  $SUDO docker exec vfx-syntech node dist/index.js doctor || echo "ATTENZIONE: doctor non riuscito, guarda: sudo docker logs vfx-syntech --tail 100" >&2
  cat <<MSG

FATTO.
  Indirizzo del server:   https://mcp.vfx-syntech.duckdns.org/mcp
  Password proprietario:  $PASS_LINE
  (salvata in $ETC_DIR/owner-passphrase, leggibile solo da root; per rivederla: sudo cat $ETC_DIR/owner-passphrase)

Prossimo passo: DuckDNS (vedi la guida) e poi il test.
MSG
fi
