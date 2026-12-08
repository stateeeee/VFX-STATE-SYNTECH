# VFX SYNTECH MCP — remote server (Streamable HTTP + OAuth 2.1), for claude.ai / ChatGPT / any remote MCP client.
#
#   docker build -f mcp/Dockerfile -t vfx-syntech-mcp .        (build context = the REPO ROOT: it needs public/effects)
#   docker run -d --name vfx-syntech -p 127.0.0.1:8787:8787 -v vfx-data:/data \
#     -e VFX_SYNTECH_PUBLIC_URL=https://mcp.example.com \
#     -e VFX_SYNTECH_OWNER_PASSPHRASE='a long passphrase (16+ chars)' \
#     -e VFX_SYNTECH_TRUST_PROXY=1 \
#     vfx-syntech-mcp
#
# Put a TLS reverse proxy (Caddy, see mcp/docs/clients.md) in front. No secret is baked into the image.
# The base image ships Chromium + all its system libraries, pinned to the playwright-core version in mcp/package.json.

# ---------- build: compile TypeScript with the dev dependencies ----------
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS build
WORKDIR /build
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm_config_audit=false npm_config_fund=false
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --ignore-scripts
COPY mcp/tsconfig.json mcp/tsconfig.build.json ./
COPY mcp/src ./src
RUN npm run build

# ---------- runtime: production dependencies only ----------
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm_config_audit=false npm_config_fund=false

COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /build/dist ./dist
COPY mcp/runner ./runner
COPY mcp/catalog ./catalog
COPY mcp/skills ./skills
# the ten real effects (+ shared engines, vendor models): found at /app/effects
COPY public/effects ./effects

# private state (presets, OAuth store, uploads, renders) lives in the volume, owned by the image's non-root user
RUN mkdir -p /data && chown -R pwuser:pwuser /data /app
USER pwuser

ENV VFX_SYNTECH_MODE=http \
    VFX_SYNTECH_HOST=0.0.0.0 \
    VFX_SYNTECH_PORT=8787 \
    VFX_SYNTECH_DATA_DIR=/data \
    VFX_SYNTECH_EFFECTS_DIR=/app/effects \
    VFX_SYNTECH_CHROMIUM_SANDBOX=on
# Required at run time (never in the image): VFX_SYNTECH_PUBLIC_URL (https://...), VFX_SYNTECH_OWNER_PASSPHRASE (>= 16 chars).
# Optional: VFX_SYNTECH_SECRET, VFX_SYNTECH_TRUST_PROXY=1, VFX_SYNTECH_ALLOWED_HOSTS, VFX_SYNTECH_MAX_* (see the README).

VOLUME /data
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.VFX_SYNTECH_PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Chromium's sandbox needs unprivileged user namespaces. If your host blocks them the browser fails to start; either run with
# `--security-opt seccomp=<playwright seccomp profile>` / `--cap-add=SYS_ADMIN`, or (last resort, weaker isolation) set
# VFX_SYNTECH_CHROMIUM_SANDBOX=off.
CMD ["node", "dist/index.js", "http"]
