/* VFX SYNTECH MCP — the per-code limits policy of the HTTP server (RenderPolicy, see ../policy.ts).
 * owner → unlimited; "guest:<inviteId>" → the optional limits written on its access code (none = unlimited). Reservations are atomic (store.mutate
 * re-reads inside the mutation), refunds are idempotent and never go below zero. */
import { UNLIMITED, type OwnerLimits, type RenderPolicy, type Reservation } from '../policy.js';
import type { InviteRec, OAuthStore } from './store.js';

const ENDED = 'Your access has ended (the code was revoked or expired).';

export class GuestPolicy implements RenderPolicy {
  constructor(private readonly store: OAuthStore) {}

  private inviteId(owner: string): string | null {
    if (owner === 'owner') return null;
    const m = /^guest:([A-Za-z0-9_-]{1,40})$/.exec(owner);
    if (!m) throw new Error(ENDED);
    return m[1]!;
  }

  private live(inv: InviteRec | undefined): InviteRec {
    if (!inv || inv.revoked || inv.expires <= Date.now()) throw new Error(ENDED);
    return inv;
  }

  async limits(owner: string): Promise<OwnerLimits> {
    const id = this.inviteId(owner);
    if (id === null) return UNLIMITED;
    await this.store.refresh();
    const inv = this.live(this.store.invite(id));
    return {
      ...(inv.maxSeconds !== undefined ? { maxVideoSeconds: inv.maxSeconds } : {}),
      ...(inv.videos !== undefined ? { videosLeft: Math.max(0, inv.videos - inv.videosUsed), videosTotal: inv.videos } : {}),
      watermark: inv.watermark === true,
      expiresAt: new Date(inv.expires).toISOString(),
    };
  }

  async reserveVideo(owner: string): Promise<Reservation> {
    const id = this.inviteId(owner);
    if (id === null) return { refund: async () => {} };
    let counted = false;
    await this.store.mutate((d) => {
      const inv = this.live(Object.prototype.hasOwnProperty.call(d.invites, id) ? d.invites[id] : undefined);
      if (inv.videos === undefined) return; // no quota: nothing to reserve
      if (inv.videosUsed >= inv.videos) {
        throw new Error(`Your access code has no video renders left (${inv.videosUsed} of ${inv.videos} used). Previews and stills are still available.`);
      }
      inv.videosUsed += 1;
      counted = true;
    });
    if (!counted) return { refund: async () => {} };
    let done = false;
    return {
      refund: async () => {
        if (done) return;
        done = true;
        await this.store.mutate((d) => {
          const inv = Object.prototype.hasOwnProperty.call(d.invites, id) ? d.invites[id] : undefined;
          if (inv && inv.videosUsed > 0) inv.videosUsed -= 1;
        });
      },
    };
  }
}
