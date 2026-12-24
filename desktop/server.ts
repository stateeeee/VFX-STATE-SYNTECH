/*
 * The server inside the desktop app: server.ts, plus the pages of the app read from app.bin instead of from files
 * (tools/build/seal.mjs — read it for the why). The key is put in by tools/build/bundle.mjs, a new one per build.
 * This file is part of the app code, which updates itself: server.cjs and app.bin always travel together.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { startServer as start, type ServeOptions } from "../server";

declare const __SEAL_A__: string;
declare const __SEAL_B__: string;

function openSealed(file: string): Map<string, Buffer> {
  const raw = fs.readFileSync(file);
  if (raw.toString("latin1", 0, 8) !== "SYNSEAL1") throw new Error("app.bin is not readable");
  const b = Buffer.from(__SEAL_B__, "base64");
  const key = Buffer.from(__SEAL_A__, "base64").map((x, i) => x ^ b[i]);
  const d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(8, 20));
  d.setAuthTag(raw.subarray(20, 36));
  const all = zlib.inflateRawSync(Buffer.concat([d.update(raw.subarray(36)), d.final()]));
  let at = 4 + all.readUInt32BE(0);
  const files = new Map<string, Buffer>();
  for (const [p, n] of JSON.parse(all.toString("utf8", 4, at)) as [string, number][]) files.set(p, all.subarray(at, (at += n)));
  return files;
}

export const startServer = (o: ServeOptions & { distPath: string }): Promise<number> =>
  start({ ...o, memory: openSealed(path.join(o.distPath, "app.bin")) });
