#!/usr/bin/env node
/* VFX SYNTECH MCP — entry point.
 *
 *   vfx-syntech-mcp            stdio (default): for Claude Desktop / Claude Code / Gemini CLI / Cursor / Codex
 *   vfx-syntech-mcp http       Streamable HTTP + OAuth 2.1: for claude.ai, ChatGPT, any remote client
 *   vfx-syntech-mcp invite …   manage personal access codes of the HTTP server (see src/http/admin.ts)
 *   vfx-syntech-mcp doctor     checks the setup (effects found, browser starts, WebCodecs) and exits
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig, rendersFor, type Config } from './config.js';
import { RenderEngine, cleanTmp } from './engine/engine.js';
import { JobManager } from './engine/jobs.js';
import { log, publicMessage } from './log.js';
import { LocalMediaStore } from './media/store.js';
import { PresetStore } from './presets.js';
import { buildServer } from './server.js';

async function doctor(cfg: Config): Promise<number> {
  const engine = new RenderEngine(cfg);
  try {
    const out = await engine.run(async (job) => {
      await job.load([{ effect: 'analog' }]);
      return job.progress();
    }, { timeoutMs: 120_000 });
    process.stderr.write(`OK — effects: ${cfg.effectsDir}\n     renders: ${cfg.outputDir}\n     readable folders: ${cfg.inputRoots.join(', ')}\n     engine: ${out.phase}\n`);
    return 0;
  } catch (e) {
    process.stderr.write(`FAILED — ${publicMessage(e)}\n`);
    return 1;
  } finally {
    await engine.close();
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv[0] === 'invite') {
    const cfg = loadConfig(['http'], { ...process.env, VFX_SYNTECH_MODE: 'http' });
    const { runAdmin } = await import('./http/admin.js');
    process.exitCode = await runAdmin(cfg, argv);
    return;
  }
  const isDoctor = argv[0] === 'doctor';
  const cfg = loadConfig(isDoctor ? argv.slice(1) : argv);
  if (isDoctor) { process.exitCode = await doctor(cfg); return; }

  await cleanTmp(cfg);
  const engine = new RenderEngine(cfg);
  const jobs = new JobManager(cfg.limits.maxJobsKept, rendersFor(cfg));
  const presets = new PresetStore(cfg.dataDir);

  let closeHttp: (() => Promise<void>) | null = null;
  if (cfg.mode === 'http') {
    const { startHttpServer } = await import('./http/server.js');
    const srv = await startHttpServer(cfg, { engine, jobs, presets });
    closeHttp = srv.close;
    log.info('VFX SYNTECH MCP (http) listening', { url: srv.url, mcp: `${cfg.http.publicUrl}/mcp` });
  } else {
    const media = new LocalMediaStore(cfg);
    const deps = { cfg, engine, media, presets, jobs };
    serveStdio(() => buildServer(deps, 'local'), { onerror: (e) => log.warn('stdio error', { error: publicMessage(e) }) });
    log.info('VFX SYNTECH MCP (stdio) ready', { version: cfg.version, outputDir: cfg.outputDir });
    process.stdin.on('end', () => void shutdown(0));
  }

  let stopping = false;
  const shutdown = async (code: number) => {
    if (stopping) return;
    stopping = true;
    // a wedged Chromium can make browser.close() hang: never wait more than 5 s to exit
    const cap = new Promise<void>((resolve) => setTimeout(resolve, 5000).unref());
    try {
      await Promise.race([(async () => {
        await jobs.shutdown();
        if (closeHttp) await closeHttp();
        await engine.close();
      })(), cap]);
    } finally {
      process.exit(code);
    }
  };
  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
}

main().catch((e) => {
  log.error('fatal', { error: publicMessage(e) });
  process.stderr.write(`vfx-syntech-mcp: ${publicMessage(e)}\n`);
  process.exit(1);
});
