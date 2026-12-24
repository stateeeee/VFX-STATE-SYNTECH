/* VFX SYNTECH MCP — in-memory rate limiting.
 *
 * TokenBucket: classic bucket per key (client IP, OAuth subject). Buckets that refilled completely are dropped by
 *   a periodic sweep, and the map is hard-capped so a flood of distinct keys cannot grow memory without bound.
 * FailureGate: brute-force guard for the consent form —
 *   per key (IP): at most `perKey` failed attempts in `windowMs`, then locked until the oldest failure ages out;
 *   global: after `globalFree` failures inside the window (from anywhere), every further failure doubles a global
 *   cool-down (1 s, 2 s, 4 s … capped at `globalMaxMs`) during which no PASSPHRASE is evaluated. A distributed guess
 *   campaign therefore slows to a crawl, while the owner is never locked out for longer than the cap.
 *   Access codes (`code` = true) neither feed the global cool-down nor obey it: they are 192 random bits, nobody finds one
 *   by trying, and a few addresses that keep failing must not close the door for every customer.
 */

export interface Verdict { ok: boolean; retryAfter: number }

interface Bucket { tokens: number; at: number }

export class TokenBucket {
  private buckets = new Map<string, Bucket>();
  private timer: NodeJS.Timeout;

  constructor(private capacity: number, private refillPerSec: number, private maxKeys = 50_000, private now: () => number = Date.now) {
    this.timer = setInterval(() => this.sweep(), 60_000);
    this.timer.unref();
  }

  take(key: string, cost = 1): Verdict {
    const t = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= this.maxKeys) this.sweep(true);
      b = { tokens: this.capacity, at: t };
      this.buckets.set(key, b);
    } else {
      b.tokens = Math.min(this.capacity, b.tokens + ((t - b.at) / 1000) * this.refillPerSec);
      b.at = t;
    }
    if (b.tokens >= cost) { b.tokens -= cost; return { ok: true, retryAfter: 0 }; }
    return { ok: false, retryAfter: Math.max(1, Math.ceil((cost - b.tokens) / this.refillPerSec)) };
  }

  /** Would `take` succeed? (does not consume) */
  peek(key: string, cost = 1): boolean {
    const b = this.buckets.get(key);
    if (!b) return true;
    return Math.min(this.capacity, b.tokens + ((this.now() - b.at) / 1000) * this.refillPerSec) >= cost;
  }

  private sweep(force = false): void {
    const t = this.now();
    for (const [k, b] of this.buckets) {
      if (b.tokens + ((t - b.at) / 1000) * this.refillPerSec >= this.capacity) this.buckets.delete(k);
    }
    /* still over the cap under a flood: forget the oldest half (they are refilled-ish anyway) */
    if (force && this.buckets.size >= this.maxKeys) {
      let n = Math.floor(this.buckets.size / 2);
      for (const k of this.buckets.keys()) { if (n-- <= 0) break; this.buckets.delete(k); }
    }
  }

  stop(): void { clearInterval(this.timer); }
}

export class FailureGate {
  private perKeyFails = new Map<string, number[]>();
  private globalFails: { t: number; key: string }[] = [];
  private globalUntil = 0;
  private globalStreak = 0;

  constructor(
    private perKey = 5,
    private windowMs = 15 * 60_000,
    private globalFree = 20,
    private globalMaxMs = 5 * 60_000,
    private now: () => number = Date.now,
  ) {}

  /** May this key try now? `code`: an access code (or not known yet) — only the key's own failures count. */
  check(key: string, code = false): Verdict {
    const t = this.now();
    if (!code && t < this.globalUntil) return { ok: false, retryAfter: Math.ceil((this.globalUntil - t) / 1000) };
    const list = (this.perKeyFails.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length) this.perKeyFails.set(key, list); else this.perKeyFails.delete(key);
    if (list.length >= this.perKey) return { ok: false, retryAfter: Math.ceil((list[0]! + this.windowMs - t) / 1000) };
    return { ok: true, retryAfter: 0 };
  }

  fail(key: string, code = false): void {
    const t = this.now();
    const list = (this.perKeyFails.get(key) ?? []).filter((x) => t - x < this.windowMs);
    list.push(t);
    this.perKeyFails.set(key, list.slice(-this.perKey));
    if (this.perKeyFails.size > 100_000) this.perKeyFails.clear(); /* memory guard under a huge distributed flood */
    if (code) return;
    this.globalFails = this.globalFails.filter((x) => t - x.t < this.windowMs);
    this.globalFails.push({ t, key });
    if (this.globalFails.length > 10_000) this.globalFails = this.globalFails.slice(-10_000);
    /* the global back-off needs failures from >= 3 distinct sources: one address can never lock everyone out */
    if (this.globalFails.length > this.globalFree && new Set(this.globalFails.map((x) => x.key)).size >= 3) {
      this.globalStreak = Math.min(this.globalStreak + 1, 30);
      this.globalUntil = t + Math.min(this.globalMaxMs, 1000 * 2 ** (this.globalStreak - 1));
    } else {
      this.globalStreak = 0;
    }
  }

  /** takes back the most recent failure of `key` (the attempt turned out to be a success) */
  unfail(key: string, code = false): void {
    const list = this.perKeyFails.get(key);
    if (list?.length) { list.pop(); if (!list.length) this.perKeyFails.delete(key); }
    if (code) return;
    for (let i = this.globalFails.length - 1; i >= 0; i--) {
      if (this.globalFails[i]!.key === key) { this.globalFails.splice(i, 1); break; }
    }
  }

  success(key: string): void {
    this.perKeyFails.delete(key);
  }
}
