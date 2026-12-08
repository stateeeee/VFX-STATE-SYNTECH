/* VFX SYNTECH MCP — media type from the file's own bytes (never from its name).
 *
 * Only formats the engine can decode are accepted; anything else is refused before it reaches the browser.
 */
import fsp from 'node:fs/promises';

export type MediaKind = 'image' | 'video' | 'audio';
export interface Sniffed { kind: MediaKind; mime: string; ext: string }

function ascii(b: Buffer, start: number, len: number): string {
  return b.subarray(start, start + len).toString('latin1');
}

/** Classifies the first bytes of a file; null = not a supported media file. */
export function sniffBytes(b: Buffer): Sniffed | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return { kind: 'image', mime: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  if (ascii(b, 0, 4) === 'GIF8') return { kind: 'image', mime: 'image/gif', ext: 'gif' };
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    /* compatible brands (ftyp size permitting, within the bytes we have) */
    const ftypSize = Math.min(b.readUInt32BE(0) || 0, b.length);
    const compat: string[] = [];
    for (let o = 16; o + 4 <= ftypSize; o += 4) compat.push(ascii(b, o, 4));
    const all = [brand, ...compat];
    /* HEIC (iPhone photos) is an image the engine cannot decode: classified as such so it is refused as a photo,
       not mistaken for a video. An AVIF that carries mif1 as major brand lists avif among the compatible brands. */
    if (!all.some((x) => x === 'avif' || x === 'avis') && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) {
      return { kind: 'image', mime: 'image/heic', ext: 'heic' };
    }
    if (/^(avif|avis)$/.test(brand) || (/^(mif1|msf1)$/.test(brand) && all.some((x) => x === 'avif' || x === 'avis'))) return { kind: 'image', mime: 'image/avif', ext: 'avif' };
    if (/^(M4A |M4B )$/.test(brand)) return { kind: 'audio', mime: 'audio/mp4', ext: 'm4a' };
    if (brand === 'qt  ') return { kind: 'video', mime: 'video/quicktime', ext: 'mov' };
    return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    const head = b.toString('latin1');
    return head.includes('webm') ? { kind: 'video', mime: 'video/webm', ext: 'webm' } : { kind: 'video', mime: 'video/x-matroska', ext: 'mkv' };
  }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return { kind: 'audio', mime: 'audio/wav', ext: 'wav' };
  if (ascii(b, 0, 4) === 'fLaC') return { kind: 'audio', mime: 'audio/flac', ext: 'flac' };
  if (ascii(b, 0, 4) === 'OggS') return { kind: 'audio', mime: 'audio/ogg', ext: 'ogg' };
  if (ascii(b, 0, 3) === 'ID3') return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
  /* MPEG audio frame sync (11 bits) with a real layer (bits 1-2 ≠ 00; 00 = AAC ADTS, not supported here) */
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0 && ((b[1] ?? 0) & 0x06) !== 0) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
  return null;
}

export async function sniffFile(file: string): Promise<Sniffed | null> {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(256);
    const { bytesRead } = await fh.read(buf, 0, 256, 0);
    return sniffBytes(buf.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}
