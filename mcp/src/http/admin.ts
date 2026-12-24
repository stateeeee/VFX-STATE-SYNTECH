/* VFX SYNTECH MCP — admin CLI for the HTTP server's personal access codes (the code a paying customer gets with the app).
 *
 *   vfx-syntech-mcp invite create [--days N] [--label TEXT] [--uses N] [--videos N] [--max-seconds S] [--watermark]
 *   vfx-syntech-mcp invite list
 *   vfx-syntech-mcp invite revoke <id>
 *
 * An access code is printed ONCE at creation; only its SHA-256 is stored (<dataDir>/oauth.json). The customer types the
 * code on the consent page instead of the owner passphrase and becomes the subject "guest:<id>" (own presets, jobs,
 * uploads and renders, isolated from the owner and from other customers).
 * Policy: a code is UNLIMITED by default (no video quota, no watermark, the server's own length limit applies) and
 * MULTI-USE until it expires (default 365 days, max 3650), with a cap (--uses, default 20, max 100) on how many apps can be
 * signed in with it AT THE SAME TIME: one more signs out the one unused for longest, so a customer never runs out of
 * sign-ins. Revocable at any time. --videos / --max-seconds / --watermark are optional extras that restrict one code.
 * Revoking (or expiry) kills every token of that guest, also in a running server (it re-reads the store within a second).
 */
import type { Config } from '../config.js';
import { newInviteCode } from './oauth.js';
import { MAX_INVITES, OAuthStore, type StoreData } from './store.js';
import { UNSAFE_CHARS, randomId, sha256hex } from './util.js';

const USAGE = 'usage: vfx-syntech-mcp invite create [--days N] [--label TEXT] [--uses N] [--videos N] [--max-seconds S] [--watermark] | invite list | invite revoke <id>';

function fmtLimits(i: { videos?: number; maxSeconds?: number; watermark?: boolean }, used?: number): string {
  const v = i.videos === undefined ? 'videos unlimited' : `videos ${used !== undefined ? `${used}/` : ''}${i.videos}`;
  const m = i.maxSeconds === undefined ? 'max length: server limit' : `max ${i.maxSeconds} s`;
  return `${v} · ${m} · watermark ${i.watermark === true ? 'on' : 'off'}`;
}

function out(s: string): void { process.stdout.write(s + '\n'); }
function err(s: string): void { process.stderr.write(s + '\n'); }

function parseFlags(args: string[]): Record<string, string> {
  const f: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--no-watermark') continue; // legacy flag: watermark is off by default now
    if (args[i] === '--watermark') { f.watermark = '1'; continue; }
    const m = /^--(days|label|uses|videos|max-seconds)(?:=(.*))?$/.exec(args[i] ?? '');
    if (!m) throw new Error(`unknown argument "${String(args[i]).slice(0, 40)}"`);
    const v = m[2] ?? args[++i];
    if (v === undefined) throw new Error(`--${m[1]} needs a value`);
    f[m[1]!] = v;
  }
  return f;
}

function intIn(v: string | undefined, def: number | undefined, min: number, max: number, name: string): number | undefined {
  if (v === undefined) return def;
  if (!/^\d{1,4}$/.test(v)) throw new Error(`--${name} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw new Error(`--${name} must be between ${min} and ${max}`);
  return n;
}

/** Makes a change and looks again a moment later: a running server of an older version does not know the lock and could
 *  have written its own copy over it. Repeats the change then, and says so when it does not hold. */
async function apply(store: OAuthStore, settleMs: number, change: (d: StoreData) => void, holds: () => boolean): Promise<void> {
  for (let n = 0; n < 5; n++) {
    await store.mutate(change);
    await new Promise((r) => setTimeout(r, settleMs));
    await store.refresh(true);
    if (holds()) return;
  }
  throw new Error('the running server keeps undoing this change: NOTHING was changed. Stop the server, run the command again, start the server.');
}

/** `settleMs`: how long `invite create / revoke` waits before looking again (the tests do not wait) */
export async function runAdmin(cfg: Config, argv: string[], settleMs = 1500): Promise<number> {
  const args = argv[0] === 'invite' ? argv.slice(1) : argv;
  const [cmd, ...rest] = args;
  const store = new OAuthStore(cfg.dataDir);
  try {
    await store.load();
    if (cmd === 'create') {
      const f = parseFlags(rest);
      const days = intIn(f.days, 365, 1, 3650, 'days')!;
      const uses = intIn(f.uses, 20, 1, 100, 'uses')!;
      const videos = intIn(f.videos, undefined, 0, 1000, 'videos');
      const maxSeconds = intIn(f['max-seconds'], undefined, 1, 3600, 'max-seconds');
      const watermark = f.watermark !== undefined;
      const label = f.label?.trim();
      if (label !== undefined && (label.length > 60 || UNSAFE_CHARS.test(label))) throw new Error('--label must be plain text, at most 60 characters');
      const live = store.invites().filter((i) => !i.revoked && i.expires > Date.now()).length;
      if (live >= MAX_INVITES) throw new Error(`too many live access codes (${live}); revoke some first`);
      const code = newInviteCode();
      const id = randomId(9);
      const now = Date.now();
      const expires = now + days * 86_400_000;
      await apply(store, settleMs, (d) => {
        d.invites[id] = { id, hash: sha256hex(code), label: label || undefined, created: now, expires, maxUses: uses, uses: 0, videosUsed: 0, watermark, ...(videos !== undefined ? { videos } : {}), ...(maxSeconds !== undefined ? { maxSeconds } : {}) };
      }, () => !!store.invite(id));
      out(`Access code ${id} created${label ? ` (${label})` : ''}: valid until ${new Date(expires).toISOString()}, up to ${uses} apps signed in at the same time.`);
      out(`Limits: ${fmtLimits({ videos, maxSeconds, watermark })}.`);
      out('');
      out(`  ${code}`);
      out('');
      out('This code is shown only once (only its hash is stored). The customer types it on the sign-in page instead of the owner passphrase.');
      out(`Revoke with: vfx-syntech-mcp invite revoke ${id}`);
      return 0;
    }
    if (cmd === 'list') {
      if (rest.length) throw new Error(USAGE);
      const all = store.invites().sort((a, b) => b.created - a.created);
      if (!all.length) { out('No access codes.'); return 0; }
      const t = Date.now();
      for (const i of all) {
        const state = i.revoked ? 'revoked' : i.expires <= t ? 'expired' : 'active';
        const sessions = store.families().filter((fam) => fam.sub === `guest:${i.id}` && fam.expires > t).length;
        out(`${i.id}  ${state.padEnd(8)}  sessions ${sessions}/${i.maxUses}  sign-ins ${i.uses}  ${fmtLimits(i, i.videosUsed)}  expires ${new Date(i.expires).toISOString()}${i.label ? `  ${i.label}` : ''}`);
      }
      return 0;
    }
    if (cmd === 'revoke') {
      const id = rest[0];
      if (!id || rest.length !== 1 || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error(USAGE);
      if (!store.invite(id)) { err(`no access code with id ${id}`); return 1; }
      await apply(store, settleMs, (d) => {
        const inv = d.invites[id];
        if (inv) inv.revoked = true;
        for (const [k, fam] of Object.entries(d.families)) if (fam.sub === `guest:${id}`) delete d.families[k];
      }, () => (store.invite(id)?.revoked ?? !store.invite(id)) === true);
      out(`Access code ${id} revoked; its sessions end within a second on a running server.`);
      return 0;
    }
    err(USAGE);
    return 2;
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
