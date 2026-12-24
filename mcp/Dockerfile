# VFX SYNTECH MCP — remote server (Streamable HTTP + OAuth 2.1), for claude.ai / ChatGPT / any remote MCP client.
#
#   docker build -f mcp/Dockerfile -t vfx-syntech-mcp .        (build context = the REPO ROOT: it needs public/effects)
#   docker run -d --name vfx-syntech -p 127.0.0.1:8787:8787 -v vfx-data:/data \
#     -e VFX_SYNTECH_PUBLIC_URL=https://mcp.example.com \
#     -v /etc/vfx-syntech/owner-passphrase:/run/secrets/owner-passphrase:ro \
#     -e VFX_SYNTECH_OWNER_PASSPHRASE_FILE=/run/secrets/owner-passphrase \
#     -e VFX_SYNTECH_TRUST_PROXY=1 -e VFX_SYNTECH_TRUSTED_PROXIES=<the proxy's address as the container sees it> \
#     vfx-syntech-mcp
#
# For the owner's own server: the image holds the effects (protected, not secret). Do not publish it; customers get the address.
# Put a TLS reverse proxy (Caddy, see mcp/docs/clients.md) in front. No secret is baked into the image.
# The base image ships Chromium + all its system libraries, pinned to the playwright-core version in mcp/package.json
# and to its exact content (multi-architecture digest: x86 and ARM). To raise it: change version and digest together, in both lines.

# ---------- build: compile TypeScript with the dev dependencies ----------
FROM mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27 AS build
WORKDIR /build/mcp
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm_config_audit=false npm_config_fund=false
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --ignore-scripts
COPY mcp/tsconfig.json mcp/tsconfig.build.json ./
COPY mcp/src ./src
RUN npm run build
# the copies that go into the image: comments out, minified, copyright line (the build fails if the tool is missing)
COPY tools/build/protect.mjs /build/tools/build/protect.mjs
COPY mcp/scripts/protect.mjs ./scripts/protect.mjs
COPY mcp/runner /build/out/runner
# the ten real effects (+ shared engines, vendor models)
COPY public/effects /build/out/effects
RUN cp -r dist /build/out/dist && node scripts/protect.mjs /build/out/dist /build/out/runner /build/out/effects

# ---------- runtime: production dependencies only ----------
FROM mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27 AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm_config_audit=false npm_config_fund=false

COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# dist, runner, effects: found at /app/effects
COPY --from=build /build/out ./
COPY LICENSE THIRD_PARTY_NOTICES.txt ./
COPY mcp/catalog ./catalog
COPY mcp/skills ./skills

# private state (presets, OAuth store, uploads, renders) lives in the volume, owned by the image's non-root user
RUN mkdir -p /data && chown -R pwuser:pwuser /data /app
USER pwuser

ENV VFX_SYNTECH_MODE=http \
    VFX_SYNTECH_HOST=0.0.0.0 \
    VFX_SYNTECH_PORT=8787 \
    VFX_SYNTECH_DATA_DIR=/data \
    VFX_SYNTECH_EFFECTS_DIR=/app/effects \
    VFX_SYNTECH_CHROMIUM_SANDBOX=on
# Required at run time (never in the image): VFX_SYNTECH_PUBLIC_URL (https://...), VFX_SYNTECH_OWNER_PASSPHRASE_FILE (>= 16 chars).
# Optional: VFX_SYNTECH_SECRET, VFX_SYNTECH_TRUST_PROXY=1 with VFX_SYNTECH_TRUSTED_PROXIES, VFX_SYNTECH_ALLOWED_HOSTS, VFX_SYNTECH_MAX_* (see the README).

VOLUME /data
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.VFX_SYNTECH_PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Chromium's sandbox needs unprivileged user namespaces. If your host blocks them the browser fails to start; either run with
# `--security-opt seccomp=<playwright seccomp profile>` / `--cap-add=SYS_ADMIN`, or (last resort, weaker isolation) set
# VFX_SYNTECH_CHROMIUM_SANDBOX=off.
CMD ["node", "dist/index.js", "http"]
