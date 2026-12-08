/* VFX SYNTECH MCP — admin CLI for the HTTP server's guest invites.
 *
 *   vfx-syntech-mcp invite create [--days N] [--label TEXT] [--uses N]
 *   vfx-syntech-mcp invite list
 *   vfx-syntech-mcp invite revoke <id>
 *
 * An invite code is printed ONCE at creation; only its SHA-256 is stored (<dataDir>/oauth.json). A guest types the
 * code on the consent page instead of the owner passphrase and becomes the subject "guest:<id>" (own presets, jobs,
 * uploads and renders, isolated from the owner and from other guests).
 * Policy: an invite is MULTI-USE until it expires (default 7 days, max 90) with a cap on authorizations (default 5,
 * max 100) — enough for one person to connect a few apps/devices — and revocable at any time. Revoking (or expiry)
 * kills every token of that guest, also in a running server (it re-reads the store within a second).
 */
import type { Config } from '../config.js';
import { newInviteCode } from './oauth.js';
import { OAuthStore, MAX_INVITES } from './store.js';
import { UNSAFE_CHARS, randomId, sha256hex } from './util.js';

const USAGE = 'usage: vfx-syntech-mcp invite create [--days N] [--label TEXT] [--uses N] | invite list | invite revoke <id>';

function out(s: string): void { process.stdout.write(s + '\n'); }
function err(s: string): void { process.stderr.write(s + '\n'); }

function parseFlags(args: string[]): Record<string, string> {
  const f: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const m = /^--(days|label|uses)(?:=(.*))?$/.exec(args[i] ?? '');
    if (!m) throw new Error(`unknown argument "${String(args[i]).slice(0, 40)}"`);
    const v = m[2] ?? args[++i];
    if (v === undefined) throw new Error(`--${m[1]} needs a value`);
    f[m[1]!] = v;
  }
  return f;
}

function intIn(v: string | undefined, def: number, min: number, max: number, name: string): number {
  if (v === undefined) return def;
  if (!/^\d{1,4}$/.test(v)) throw new Error(`--${name} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw new Error(`--${name} must be between ${min} and ${max}`);
  return n;
}

export async function runAdmin(cfg: Config, argv: string[]): Promise<number> {
  const args = argv[0] === 'invite' ? argv.slice(1) : argv;
  const [cmd, ...rest] = args;
  const store = new OAuthStore(cfg.dataDir);
  try {
    await store.load();
    if (cmd === 'create') {
      const f = parseFlags(rest);
      const days = intIn(f.days, 7, 1, 90, 'days');
      const uses = intIn(f.uses, 5, 1, 100, 'uses');
      const label = f.label?.trim();
      if (label !== undefined && (label.length > 60 || UNSAFE_CHARS.test(label))) throw new Error('--label must be plain text, at most 60 characters');
      const live = store.invites().filter((i) => !i.revoked && i.expires > Date.now()).length;
      if (live >= MAX_INVITES) throw new Error(`too many live invites (${live}); revoke some first`);
      const code = newInviteCode();
      const id = randomId(9);
      const now = Date.now();
      const expires = now + days * 86_400_000;
      await store.mutate((d) => {
        d.invites[id] = { id, hash: sha256hex(code), label: label || undefined, created: now, expires, maxUses: uses, uses: 0 };
      });
      out(`Invite ${id} created${label ? ` (${label})` : ''}: valid until ${new Date(expires).toISOString()}, up to ${uses} sign-ins.`);
      out('');
      out(`  ${code}`);
      out('');
      out('This code is shown only once (only its hash is stored). The guest types it on the sign-in page instead of the owner passphrase.');
      out(`Revoke with: vfx-syntech-mcp invite revoke ${id}`);
      return 0;
    }
    if (cmd === 'list') {
      if (rest.length) throw new Error(USAGE);
      const all = store.invites().sort((a, b) => b.created - a.created);
      if (!all.length) { out('No invites.'); return 0; }
      const t = Date.now();
      for (const i of all) {
        const state = i.revoked ? 'revoked' : i.expires <= t ? 'expired' : i.uses >= i.maxUses ? 'used up' : 'active';
        const sessions = store.families().filter((fam) => fam.sub === `guest:${i.id}` && fam.expires > t).length;
        out(`${i.id}  ${state.padEnd(8)}  uses ${i.uses}/${i.maxUses}  sessions ${sessions}  expires ${new Date(i.expires).toISOString()}${i.label ? `  ${i.label}` : ''}`);
      }
      return 0;
    }
    if (cmd === 'revoke') {
      const id = rest[0];
      if (!id || rest.length !== 1 || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error(USAGE);
      const found = await store.mutate((d) => {
        const inv = d.invites[id];
        if (!inv) return false;
        inv.revoked = true;
        for (const [k, fam] of Object.entries(d.families)) if (fam.sub === `guest:${id}`) delete d.families[k];
        return true;
      });
      if (!found) { err(`no invite with id ${id}`); return 1; }
      out(`Invite ${id} revoked; its sessions end within a second on a running server.`);
      return 0;
    }
    err(USAGE);
    return 2;
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
