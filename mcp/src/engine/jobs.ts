/* VFX SYNTECH MCP — background render jobs.
 *
 * A video render can take minutes (frame by frame, at the source's native resolution). MCP clients time tool calls
 * out, so render_video starts a JOB, waits a little, and returns either the finished result or the job id; the AI then
 * polls get_job. Jobs are owned: a user only ever sees, waits on or cancels their own jobs. Kept in memory only.
 * A job ends 'done', 'cancelled' (the user's cancel_job) or 'failed' (any error, a timeout, or the server stopping);
 * opts.onEnd(status) runs before the job counts as finished (render_video gives a quota-limited render back).
 */
import crypto from 'node:crypto';
import type { Progress } from './engine.js';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobView {
  id: string;
  kind: string;
  status: JobStatus;
  progress: Progress;
  created: string;
  finished?: string;
  error?: string;
  result?: unknown;
}

interface Job extends JobView {
  owner: string;
  ctl: AbortController;
  done: Promise<void>;
  poll?: () => Promise<Progress>;
}

export class JobManager {
  private jobs = new Map<string, Job>();
  private stopping = false;

  /** `maxActive`: renders one owner may have running and waiting together */
  constructor(private maxKept: number, private maxActive: (owner: string) => number = () => 3) {}

  /** Starts `work` in the background. `work` gets the abort signal and a hook to expose live progress.
   *  opts.onEnd(status) is awaited once the job's status is final, before it counts as finished (never throws out). */
  start(owner: string, kind: string, work: (signal: AbortSignal, setPoll: (p: () => Promise<Progress>) => void) => Promise<unknown>,
    opts: { onEnd?: (status: JobStatus) => void | Promise<void> } = {}): JobView {
    if (this.stopping) throw new Error('the server is shutting down');
    const active = [...this.jobs.values()].filter((j) => j.owner === owner && (j.status === 'queued' || j.status === 'running')).length;
    if (active >= this.maxActive(owner)) throw new Error(`you already have ${active} render${active === 1 ? '' : 's'} running or waiting; wait for one to finish or cancel it`);
    const id = 'job_' + crypto.randomBytes(9).toString('base64url');
    const ctl = new AbortController();
    const job: Job = {
      id, kind, owner, ctl, status: 'queued', progress: { phase: 'queued', done: 0, total: 0 },
      created: new Date().toISOString(), done: Promise.resolve(),
    };
    job.done = (async () => {
      job.status = 'running';
      try {
        job.result = await work(ctl.signal, (p) => { job.poll = p; });
        job.status = 'done';
      } catch (e) {
        /* aborted by the user = cancelled; aborted because the server stops = failed (not the user's doing) */
        job.status = ctl.signal.aborted && !this.stopping ? 'cancelled' : 'failed';
        job.error = ctl.signal.aborted && this.stopping ? 'the server stopped during the render'
          : e instanceof Error ? e.message.split('\n')[0]!.slice(0, 300) : 'render failed';
      } finally {
        if (opts.onEnd) {
          try { await opts.onEnd(job.status); } catch { /* the hook's own problem: the job's outcome stands */ }
        }
        job.poll = undefined;
        job.finished = new Date().toISOString();
        this.prune();
      }
    })();
    this.jobs.set(id, job);
    return this.view(job);
  }

  /** keeps at most maxKept finished jobs PER OWNER (one user's history never evicts another's) */
  private prune() {
    const byOwner = new Map<string, Job[]>();
    for (const j of this.jobs.values()) if (j.finished) (byOwner.get(j.owner) ?? byOwner.set(j.owner, []).get(j.owner)!).push(j);
    for (const list of byOwner.values()) {
      list.sort((a, b) => a.finished!.localeCompare(b.finished!));
      while (list.length > this.maxKept) this.jobs.delete(list.shift()!.id);
    }
  }

  private own(owner: string, id: string): Job {
    const j = typeof id === 'string' ? this.jobs.get(id) : undefined;
    if (!j || j.owner !== owner) throw new Error('no such job'); /* same answer for "not yours" and "missing" */
    return j;
  }

  private view(j: Job): JobView {
    const { id, kind, status, progress, created, finished, error, result } = j;
    return { id, kind, status, progress, created, finished, error, result };
  }

  async get(owner: string, id: string): Promise<JobView> {
    const j = this.own(owner, id);
    if (j.poll && j.status === 'running') {
      try { j.progress = await j.poll(); } catch { /* keep the last one */ }
    }
    return this.view(j);
  }

  /** Waits up to `ms` for the job to finish; returns its view either way. */
  async wait(owner: string, id: string, ms: number, onTick?: (v: JobView) => void): Promise<JobView> {
    const j = this.own(owner, id);
    const until = Date.now() + ms;
    while (!j.finished && Date.now() < until) {
      await Promise.race([j.done, new Promise((r) => setTimeout(r, Math.min(2000, Math.max(0, until - Date.now()))))]);
      if (onTick && !j.finished) onTick(await this.get(owner, id));
    }
    return this.get(owner, id);
  }

  cancel(owner: string, id: string): JobView {
    const j = this.own(owner, id);
    if (!j.finished) j.ctl.abort();
    return this.view(j);
  }

  list(owner: string): JobView[] {
    return [...this.jobs.values()].filter((j) => j.owner === owner).map((j) => this.view(j)).reverse();
  }

  /** Aborts everything (shutdown). */
  async shutdown(): Promise<void> {
    this.stopping = true;
    for (const j of this.jobs.values()) if (!j.finished) j.ctl.abort();
    await Promise.allSettled([...this.jobs.values()].map((j) => j.done));
  }
}
