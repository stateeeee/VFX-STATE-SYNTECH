/* VFX SYNTECH MCP — per-owner render policy (the contract between the tools and the transport).
 *
 * stdio ('local') has no policy: unlimited, never a watermark. The HTTP server plugs in a policy built from its OAuth
 * store: the owner (passphrase) is unlimited, a customer ("guest:<inviteId>", one per personal access code) is unlimited unless the code
 * carries optional limits (a video quota, a maximum length, a centred VFX SYNTECH watermark on videos).
 * Previews, stills and inspections never consume a quota.
 */

export interface OwnerLimits {
  /** longest video this owner may render, in seconds; undefined = only the server limit applies */
  maxVideoSeconds?: number;
  /** video renders left; undefined = unlimited */
  videosLeft?: number;
  /** video renders granted in total; undefined = unlimited */
  videosTotal?: number;
  /** draw the small "VFX SYNTECH" watermark on this owner's VIDEO renders */
  watermark: boolean;
  /** ISO time when this owner's access ends (guests) */
  expiresAt?: string;
}

export interface Reservation {
  /** gives the reserved render back: call it when the render FAILED for a server-side reason (never on a user cancel) */
  refund(): Promise<void>;
}

export interface RenderPolicy {
  limits(owner: string): Promise<OwnerLimits>;
  /** Reserves one video render, atomically. Throws an Error whose message can be shown to the user when none is left. */
  reserveVideo(owner: string): Promise<Reservation>;
}

export const UNLIMITED: OwnerLimits = Object.freeze({ watermark: false });

/** the limits that apply to `owner`: the policy's, or none (stdio) */
export async function limitsFor(policy: RenderPolicy | undefined, owner: string): Promise<OwnerLimits> {
  return policy ? policy.limits(owner) : UNLIMITED;
}

/** the longest video `owner` may render: the smaller of the server limit and the owner's own */
export function effectiveMaxSeconds(serverMax: number, limits: OwnerLimits): number {
  return limits.maxVideoSeconds !== undefined ? Math.min(serverMax, limits.maxVideoSeconds) : serverMax;
}
