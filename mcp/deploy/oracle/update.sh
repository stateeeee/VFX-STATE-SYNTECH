#!/usr/bin/env bash
# Aggiorna il server all'ultima versione del progetto: scarica, ricostruisce, riavvia. Si puo' rilanciare quando vuoi.
# Repository privato: prima   read -r -s -p "Token: " GITHUB_TOKEN; export GITHUB_TOKEN
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$HERE/../../.." && pwd)"
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi
export SECCOMP_PROFILE="$HERE/seccomp_profile.json"

if [ -n "${GITHUB_TOKEN:-}" ]; then
  GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.extraHeader" \
    GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)" \
    git -C "$REPO_DIR" pull --ff-only
else
  git -C "$REPO_DIR" pull --ff-only
fi
(cd "$REPO_DIR" && $SUDO docker build -f mcp/Dockerfile -t vfx-syntech-mcp .)
(cd "$HERE" && $SUDO env SECCOMP_PROFILE="$SECCOMP_PROFILE" docker compose up -d --remove-orphans)
$SUDO docker image prune -f >/dev/null
echo "Aggiornato. Controllo: curl https://mcp.vfx-syntech.duckdns.org/healthz"
