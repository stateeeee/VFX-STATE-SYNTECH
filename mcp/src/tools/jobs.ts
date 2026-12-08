/* VFX SYNTECH MCP — get_job, cancel_job, list_jobs (only the caller's own jobs). */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { ToolCtx } from '../server.js';
import { READ_ONLY, json, safe, sendProgress } from './common.js';
import { jobResult } from './render.js';

const jobId = z.string().regex(/^job_[A-Za-z0-9_-]{12}$/, 'a job_id returned by render_video');

export function registerJobTools(server: McpServer, ctx: ToolCtx): void {
  const { jobs } = ctx.deps;

  server.registerTool('get_job', {
    title: 'Wait for / check a render job',
    description: 'OPTIMIZER, after render_video: waits up to wait_seconds (default 30) for the render job, reporting progress; call it again until status is "done". The finished result is the output file + duration_source / duration_output / same_length / watermark — give the user the file and confirm the length matches.',
    inputSchema: z.object({
      job_id: jobId,
      wait_seconds: z.number().int().min(0).max(50).optional(),
    }),
    annotations: READ_ONLY,
  }, safe('get_job', async ({ job_id, wait_seconds }: { job_id: string; wait_seconds?: number }, extra) => {
    const v = await jobs.wait(ctx.owner, job_id, (wait_seconds ?? 30) * 1000, (p) => {
      void sendProgress(extra, p.progress.done, p.progress.total || undefined, `${p.progress.phase} ${p.progress.done}/${p.progress.total}`);
    });
    return jobResult(v);
  }));

  server.registerTool('cancel_job', {
    title: 'Cancel a render job',
    description: 'Stops a running render_video job. Nothing is saved for a cancelled render (a cancelled quota-limited render is not given back).',
    inputSchema: z.object({ job_id: jobId }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, safe('cancel_job', async ({ job_id }: { job_id: string }) => {
    const v = jobs.cancel(ctx.owner, job_id);
    return json(v.status === 'running' || v.status === 'queued' ? 'Cancelling.' : `The job is already ${v.status}.`, { job_id: v.id, status: v.status });
  }));

  server.registerTool('list_jobs', {
    title: 'List render jobs',
    description: 'Your recent render jobs, newest first, with status and progress.',
    inputSchema: z.object({}),
    annotations: READ_ONLY,
  }, safe('list_jobs', async () => {
    const list = jobs.list(ctx.owner).map(({ id, kind, status, progress, created, finished, error }) => ({ id, kind, status, progress, created, finished, error }));
    return json(list.length ? `${list.length} jobs.` : 'No jobs yet.', { jobs: list });
  }));
}
