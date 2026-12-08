/* VFX SYNTECH MCP — logging.
 *
 * stdout is the MCP wire in stdio mode, so EVERYTHING goes to stderr, one JSON object per line.
 * Secrets never reach a log line: values under keys that look secret are replaced, bearer tokens and long
 * base64-ish runs are masked, and every line is capped.
 */

type Level = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN: number = ORDER[(process.env.VFX_SYNTECH_LOG_LEVEL as Level) ?? 'info'] ?? ORDER.info;
const SECRET_KEY = /pass|secret|token|authorization|cookie|key|code_verifier|signature|sig$/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[…]';
  if (typeof value === 'string') {
    return value
      .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]')
      .replace(/[A-Za-z0-9_-]{40,}/g, '[redacted]')
      .slice(0, 500);
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

function write(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < MIN) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg: redact(msg), ...(fields ? (redact(fields) as object) : {}) });
  process.stderr.write(line.slice(0, 4000) + '\n');
}

export const log = {
  debug: (m: string, f?: Record<string, unknown>) => write('debug', m, f),
  info: (m: string, f?: Record<string, unknown>) => write('info', m, f),
  warn: (m: string, f?: Record<string, unknown>) => write('warn', m, f),
  error: (m: string, f?: Record<string, unknown>) => write('error', m, f),
};

/** A message safe to show a client: the error's own message, never a stack, capped. */
export function publicMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : 'unexpected error';
  return String(redact(m)).split('\n')[0]!.slice(0, 300);
}
