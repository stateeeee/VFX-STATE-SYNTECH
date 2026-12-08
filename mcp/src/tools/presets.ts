/* VFX SYNTECH MCP — save_preset, list_presets, get_preset, delete_preset (per user). */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { ChainNode } from '../engine/engine.js';
import type { ToolCtx } from '../server.js';
import { loadParams } from '../catalog/effects.js';
import { READ_ONLY, chainSchema, json, presetName, quoteName, safe } from './common.js';

export function registerPresetTools(server: McpServer, ctx: ToolCtx): void {
  const { presets, cfg } = ctx.deps;

  server.registerTool('save_preset', {
    title: 'Save a look as a preset',
    description: 'Saves a chain (effects + params, time windows and cues) under a name — e.g. the variant the user picked — so it can be reused with `preset` in preview_variants / preview_frame / check_render / render_image / render_video. Saving under an existing name replaces it.',
    inputSchema: z.object({
      name: presetName,
      chain: chainSchema,
      note: z.string().max(500).optional().describe('what the look is for, e.g. "dark trap hook, red flares"'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, safe('save_preset', async ({ name, chain, note }: { name: string; chain: ChainNode[]; note?: string }) => {
    if (chain.length > cfg.limits.maxChainLength) throw new Error(`at most ${cfg.limits.maxChainLength} effects in a chain`);
    // a preset stores only real, settable parameters of each effect (checked against the catalog)
    const catalog = loadParams(cfg.catalogDir);
    for (const node of chain) {
      const known = new Map((catalog[node.effect] ?? []).map((p) => [p.key, p] as const));
      const keys = [...Object.keys(node.params ?? {}), ...(node.cues ?? []).flatMap((c) => Object.keys(c.params))];
      const bad = [...new Set(keys.filter((k) => !known.has(k) || known.get(k)!.locked))];
      if (bad.length) throw new Error(`${node.effect}: unknown or locked parameter(s) ${bad.slice(0, 5).join(', ')} — use get_effect for the real keys`);
    }
    const r = await presets.save(ctx.owner, name, chain, note);
    return json(r.replaced ? `Preset ${quoteName(name)} updated.` : `Preset ${quoteName(name)} saved.`, { name, effects: chain.map((n) => n.effect) });
  }));

  server.registerTool('list_presets', {
    title: 'List saved presets',
    description: 'Your saved looks, newest first.',
    inputSchema: z.object({}),
    annotations: READ_ONLY,
  }, safe('list_presets', async () => {
    const list = await presets.list(ctx.owner);
    return json(list.length ? `${list.length} presets.` : 'No presets yet.', { presets: list });
  }));

  server.registerTool('get_preset', {
    title: 'Show a preset',
    description: 'The full chain (effects + parameters) of a saved preset.',
    inputSchema: z.object({ name: presetName }),
    annotations: READ_ONLY,
  }, safe('get_preset', async ({ name }: { name: string }) => {
    const p = await presets.get(ctx.owner, name);
    if (!p) throw new Error(`no preset named ${quoteName(name)}`);
    return json(`Preset ${quoteName(name)}.`, { name, ...p });
  }));

  server.registerTool('delete_preset', {
    title: 'Delete a preset',
    description: 'Deletes a saved preset. This cannot be undone.',
    inputSchema: z.object({ name: presetName }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, safe('delete_preset', async ({ name }: { name: string }) => {
    const ok = await presets.delete(ctx.owner, name);
    return json(ok ? `Preset ${quoteName(name)} deleted.` : `No preset named ${quoteName(name)}.`, { name, deleted: ok });
  }));
}
