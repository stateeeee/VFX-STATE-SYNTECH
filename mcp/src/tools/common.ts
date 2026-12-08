/* VFX SYNTECH MCP — shared tool plumbing: input schemas, result helpers, error wrapper, chain resolution. */
import * as z from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { EFFECT_IDS } from '../catalog/effects.js';
import type { ChainNode } from '../engine/engine.js';
import { log, publicMessage } from '../log.js';
import { PathDenied } from '../security/paths.js';
import type { ToolCtx } from '../server.js';

export const paramKey = z.string().regex(/^[A-Za-z0-9_:.-]{1,64}$/, 'parameter keys are the ones get_effect lists');
export const paramValue = z.union([z.number().finite(), z.boolean(), z.string().max(64)]);

export const chainNode = z.object({
  effect: z.enum(EFFECT_IDS).describe('effect id (see list_effects)'),
  params: z.record(paramKey, paramValue)
    .refine((r) => Object.keys(r).length <= 100, 'at most 100 parameters per effect')
    .optional()
    .describe('parameter key → value, keys from get_effect. Numbers are clamped to the range; booleans for toggles; enums by option name or index'),
}).strict();

export const chainSchema = z.array(chainNode).min(1).max(10)
  .describe('effects applied in order: input → chain[0] → chain[1] → … → output');

export const presetName = z.string().min(1).max(64).describe('name of a saved preset (see list_presets)');

export const inputSchema = z.string().min(1).max(4096);

export function text(t: string): CallToolResult {
  return { content: [{ type: 'text', text: t }] };
}

export function json(summary: string, data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: `${summary}\n\n${JSON.stringify(data, null, 2)}` }] };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Wraps a tool body: any throw becomes a clean isError result (message only, never a stack or a secret). */
export function safe<A>(name: string, fn: (args: A, extra: any) => Promise<CallToolResult>): (args: A, extra: any) => Promise<CallToolResult> {
  return async (args, extra) => {
    try {
      return await fn(args, extra);
    } catch (e) {
      if (!(e instanceof PathDenied)) log.warn('tool failed', { tool: name, error: publicMessage(e) });
      return fail(publicMessage(e));
    }
  };
}

/** The chain to run: an explicit chain, or a saved preset. Exactly one of the two. */
export async function resolveChain(ctx: ToolCtx, args: { chain?: ChainNode[]; preset?: string }): Promise<ChainNode[]> {
  if (args.chain && args.preset) throw new Error('give either chain or preset, not both');
  let chain: ChainNode[] | undefined = args.chain;
  if (args.preset) {
    const p = await ctx.deps.presets.get(ctx.owner, args.preset);
    if (!p) throw new Error(`no preset named "${args.preset}" (see list_presets)`);
    chain = p.chain;
  }
  if (!chain || !chain.length) throw new Error('give a chain of effects (or a preset)');
  const max = ctx.deps.cfg.limits.maxChainLength;
  if (chain.length > max) throw new Error(`at most ${max} effects in a chain on this server`);
  return chain;
}

/** Sends an MCP progress notification when the client asked for progress (best effort, never throws). */
export async function sendProgress(extra: any, progress: number, total: number | undefined, message: string): Promise<void> {
  const token = extra?.mcpReq?._meta?.progressToken;
  if (token === undefined || typeof extra?.mcpReq?.notify !== 'function') return;
  try {
    await extra.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress, ...(total ? { total } : {}), message } });
  } catch { /* the client went away */ }
}

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
