/* VFX SYNTECH MCP — list_effects, get_effect (instant: from the catalog, no browser). */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { EFFECT_IDS, META, loadParams } from '../catalog/effects.js';
import type { ToolCtx } from '../server.js';
import { READ_ONLY, json, safe } from './common.js';

export function registerEffectTools(server: McpServer, ctx: ToolCtx): void {
  server.registerTool('list_effects', {
    title: 'List the VFX SYNTECH effects',
    description: 'ART DIRECTOR / AGENT: the ten real effects of VFX SYNTECH — what each does, when a music video wants it, what drives it (audio / beat / motion / person mask), where it sits in a chain, its render cost and its key parameters. Use it to pick the 3 directions for preview_variants.',
    inputSchema: z.object({}),
    annotations: READ_ONLY,
  }, safe('list_effects', async () => {
    const params = loadParams(ctx.deps.cfg.catalogDir);
    const effects = EFFECT_IDS.map((id) => ({ ...META[id], paramCount: params[id].length }));
    return json('Ten effects. Use get_effect for the full parameter list of the ones you pick.', { effects });
  }));

  server.registerTool('get_effect', {
    title: 'Describe one effect and its parameters',
    description: 'AGENT: every parameter of one effect (key, label, panel group, type, range, step, default, options), exactly as the effect\'s own panel exposes it. Only these keys work in a chain node\'s params and cues. Optionally filter by panel group.',
    inputSchema: z.object({
      effect: z.enum(EFFECT_IDS),
      group: z.string().max(64).optional().describe('only parameters of this panel group (case-insensitive substring)'),
    }),
    annotations: READ_ONLY,
  }, safe('get_effect', async ({ effect, group }: { effect: (typeof EFFECT_IDS)[number]; group?: string }) => {
    let list = loadParams(ctx.deps.cfg.catalogDir)[effect];
    if (group) list = list.filter((p) => p.group.toLowerCase().includes(group.toLowerCase()));
    const groups = [...new Set(list.map((p) => p.group))];
    return json(`${META[effect].name}: ${list.length} parameters in ${groups.length} groups.`, {
      ...META[effect],
      groups,
      params: list,
    });
  }));
}
