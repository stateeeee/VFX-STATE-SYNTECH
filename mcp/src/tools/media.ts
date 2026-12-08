/* VFX SYNTECH MCP — list_media: the footage the server can use for this user. */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { ToolCtx } from '../server.js';
import { READ_ONLY, json, safe } from './common.js';

export function registerMediaTools(server: McpServer, ctx: ToolCtx): void {
  const remote = ctx.deps.media.remote;
  server.registerTool('list_media', {
    title: 'List usable footage',
    description: remote
      ? 'FOOTAGE (first step): your uploaded files (ref "upload:<id>") and earlier renders (ref "render:<id>"), newest first. Pass a ref as `input` — next: inspect_media. To add footage, call create_upload_link (files attached in the chat are not visible here).'
      : 'FOOTAGE (first step): image, video and audio files the server may read, newest first (non-recursive). Without `folder`: the top level of every allowed folder. Pass a returned `ref` (a path) as `input` — next: inspect_media.',
    inputSchema: z.object({
      folder: z.string().max(4096).optional().describe(remote ? 'ignored on this server' : 'absolute folder path inside the allowed folders'),
    }),
    annotations: READ_ONLY,
  }, safe('list_media', async ({ folder }: { folder?: string }) => {
    const items = await ctx.deps.media.listMedia(ctx.owner, remote ? undefined : folder);
    const summary = items.length ? `${items.length} media files.` : remote ? 'No uploads yet: call create_upload_link.' : 'No media files found in the allowed folders.';
    return json(summary, { input: ctx.deps.media.inputHint, items });
  }));
}
