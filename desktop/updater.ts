/*
 * VFX SYNTECH — the desktop app updates itself (2026-12-19).
 *
 * The operator asked for "like Creative Cloud: I press update, it does it by
 * itself". The way it works without any certificate (the app is not signed with
 * an Apple / Microsoft certificate, so the usual Squirrel / electron-updater
 * routes are closed on the Mac):
 *
 *   The app is two parts.
 *     • the SHELL — Electron itself + desktop/main.ts (window, menus, this
 *       file). It is what you download once and double-click. It changes rarely.
 *     • the APP CODE — dist/ (the whole web app, the ten effects, every asset)
 *       + dist-desktop/server.cjs (the local server and the AI endpoints).
 *       Every feature, fix and new effect lives here.
 *
 *   Each build on `main` publishes, next to the .exe and the .zip, an update
 *   pack of the app code (`VFX-SYNTECH-update-<build>.pack`) and `latest.json`
 *   describing it (build number, version, sha256, the shell it needs). The
 *   installed app looks at latest.json on GitHub Releases at launch and every
 *   few hours, downloads a newer pack in the background, checks its sha256,
 *   unpacks it into its own data folder and asks: "Restart now / Later".
 *   On the next launch the shell runs the newest app code it holds.
 *
 *   Nothing inside the installed .app / .exe is ever modified, so the Mac
 *   signature stays valid and Gatekeeper never asks again; no admin rights.
 *   Only when the SHELL itself changes (SHELL_API below goes up — a new
 *   Electron, a new native permission) does the app say so and open the
 *   download page instead: that is the one case where the file is replaced
 *   by hand.
 *
 *   Safety: an update whose server does not start is marked bad and never
 *   used again; the app then runs the code it was shipped with.
 *   Off with SYNTECH_NO_UPDATE=1 (the desktop test sets it). SYNTECH_UPDATE_URL
 *   points the check at another latest.json (the update test uses a local one).
 */
import { app, BrowserWindow, dialog, net, shell } from "electron";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { promisify } from "util";

/* Raise this ONLY when desktop/main.ts, this file, Electron or
   electron-builder.yml change in a way the app code depends on. Apps with an
   older shell then point their users to the download page instead of loading
   code they cannot run. */
export const SHELL_API = 1;

const REPO = "stateeeee/VFX-STATE-SYNTECH";
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
const MANIFEST_URL = process.env.SYNTECH_UPDATE_URL || `https://github.com/${REPO}/releases/latest/download/latest.json`;
const FIRST_CHECK_MS = Number(process.env.SYNTECH_UPDATE_DELAY_MS) || 8000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export type BuildInfo = { version: string; build: number; shell: number };
export type CodeRoot = { dir: string; distPath: string; serverPath: string; info: BuildInfo; updated: boolean };
type Manifest = BuildInfo & { file: string; url?: string; size: number; sha256: string; notes?: string };

const gunzip = promisify(zlib.gunzip);
const updatesDir = () => path.join(app.getPath("userData"), "updates");
const currentFile = () => path.join(updatesDir(), "current.json");
const badFile = () => path.join(updatesDir(), "bad.json");

export const updatesEnabled = () =>
  process.env.SYNTECH_NO_UPDATE !== "1" && (app.isPackaged || !!process.env.SYNTECH_UPDATE_URL);

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file: string, value: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

const badBuilds = (): number[] => readJson<number[]>(badFile()) ?? [];

function rootAt(dir: string, updated: boolean): CodeRoot | null {
  const info = readJson<BuildInfo>(path.join(dir, "build.json"));
  const distPath = path.join(dir, "dist");
  const serverPath = path.join(dir, "server.cjs");
  if (!info || !fs.existsSync(path.join(distPath, "index.html")) || !fs.existsSync(serverPath)) return null;
  return { dir, distPath, serverPath, info, updated };
}

/* The code shipped inside the app: <app>/dist + <app>/dist-desktop/{server.cjs,build.json}. */
export function builtInRoot(): CodeRoot {
  const base = app.getAppPath();
  const info = readJson<BuildInfo>(path.join(base, "dist-desktop", "build.json")) ?? {
    version: app.getVersion(),
    build: 0,
    shell: SHELL_API,
  };
  return {
    dir: base,
    distPath: path.join(base, "dist"),
    serverPath: path.join(base, "dist-desktop", "server.cjs"),
    info,
    updated: false,
  };
}

/* Which code to run: a downloaded update if it is newer than the shipped code,
   made for this shell, complete and not marked bad; otherwise the shipped code. */
export function pickCodeRoot(): CodeRoot {
  const shipped = builtInRoot();
  if (!updatesEnabled()) return shipped;
  const cur = readJson<{ dir: string }>(currentFile());
  if (!cur || typeof cur.dir !== "string") return shipped;
  const upd = rootAt(path.join(updatesDir(), path.basename(cur.dir)), true);
  if (!upd) return shipped;
  if (upd.info.shell !== SHELL_API || upd.info.build <= shipped.info.build) return shipped;
  if (badBuilds().includes(upd.info.build)) return shipped;
  return upd;
}

/* The update's server did not start: never use that build again. */
export function markBad(root: CodeRoot) {
  if (!root.updated) return;
  try {
    fs.mkdirSync(updatesDir(), { recursive: true });
    writeJsonAtomic(badFile(), [...new Set([...badBuilds(), root.info.build])]);
    fs.rmSync(currentFile(), { force: true });
  } catch {
    /* nothing more to do: the shipped code runs */
  }
}

/* ── the pack: gzip( "SYNPACK1\n" + u32 header length + JSON header + bytes ) ──
   Written by tools/desktop/pack-update.cjs. */
type PackEntry = { p: string; n: number };

async function unpack(buf: Buffer, dest: string) {
  const raw = await gunzip(buf);
  const magic = "SYNPACK1\n";
  if (raw.subarray(0, magic.length).toString("latin1") !== magic) throw new Error("not an update pack");
  let off = magic.length;
  const hlen = raw.readUInt32BE(off);
  off += 4;
  const entries = JSON.parse(raw.subarray(off, off + hlen).toString("utf8")) as PackEntry[];
  off += hlen;
  const root = path.resolve(dest);
  for (const e of entries) {
    const out = path.resolve(root, e.p);
    // Never write outside the update folder, whatever the pack says.
    if (!out.startsWith(root + path.sep) || !(e.n >= 0) || off + e.n > raw.length) throw new Error(`bad entry ${e.p}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, raw.subarray(off, off + e.n));
    off += e.n;
  }
  if (off !== raw.length) throw new Error("pack has trailing bytes");
}

async function fetchOk(url: string) {
  const res = await net.fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

/* ── the check ─────────────────────────────────────────────────────────── */
export type UpdateUi = { win: () => BrowserWindow | null; running: CodeRoot };
let busy = false;
let readyBuild = 0; // a downloaded build waiting for a restart
let toldShell = 0; // shell-too-old notice already shown for this build

async function ask(ui: UpdateUi, box: Electron.MessageBoxOptions) {
  const w = ui.win();
  return w && !w.isDestroyed() ? dialog.showMessageBox(w, box) : dialog.showMessageBox(box);
}

export async function checkForUpdate(ui: UpdateUi, manual = false): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const m = (await (await fetchOk(MANIFEST_URL)).json()) as Manifest;
    if (!Number.isInteger(m.build) || !Number.isInteger(m.shell) || typeof m.sha256 !== "string" || typeof m.file !== "string")
      throw new Error("bad latest.json");
    const have = Math.max(ui.running.info.build, readyBuild);
    if (m.build <= have || badBuilds().includes(m.build)) {
      if (manual)
        await ask(ui, {
          type: "info",
          message: readyBuild ? "L'aggiornamento è già scaricato" : "VFX SYNTECH è aggiornata",
          detail: readyBuild
            ? "Riavvia l'app per usarlo."
            : `Versione ${ui.running.info.version} (build ${ui.running.info.build}).`,
        });
      return;
    }
    if (m.shell > SHELL_API) {
      if (!manual && toldShell === m.build) return;
      toldShell = m.build;
      const r = await ask(ui, {
        type: "info",
        message: `VFX SYNTECH ${m.version} va scaricata di nuovo`,
        detail:
          "Questa versione cambia la base dell'app, quindi non può aggiornarsi da sola. Scarica il nuovo file e sostituisci l'app: preset e impostazioni restano.",
        buttons: ["Apri la pagina di download", "Più tardi"],
        defaultId: 0,
        cancelId: 1,
      });
      if (r.response === 0) shell.openExternal(RELEASES_PAGE);
      return;
    }
    if (m.shell < SHELL_API) return; // made for an older shell: wait for a newer build

    // Download, check, unpack into updates/b<build>, then point current.json at it.
    const url = m.url || new URL(m.file, MANIFEST_URL).toString();
    const buf = Buffer.from(await (await fetchOk(url)).arrayBuffer());
    if (buf.length !== m.size) throw new Error(`size ${buf.length} ≠ ${m.size}`);
    const sum = crypto.createHash("sha256").update(buf).digest("hex");
    if (sum !== m.sha256.toLowerCase()) throw new Error("sha256 mismatch");
    fs.mkdirSync(updatesDir(), { recursive: true });
    const name = `b${m.build}`;
    const final = path.join(updatesDir(), name);
    const tmp = `${final}.part`;
    fs.rmSync(tmp, { recursive: true, force: true });
    await unpack(buf, tmp);
    const got = rootAt(tmp, true);
    if (!got || got.info.build !== m.build || got.info.shell !== SHELL_API)
      throw new Error("pack content does not match latest.json");
    fs.rmSync(final, { recursive: true, force: true });
    // Windows: an antivirus scanning the new files can hold them for a moment.
    for (let i = 0; ; i++) {
      try {
        fs.renameSync(tmp, final);
        break;
      } catch (e) {
        if (i >= 4) throw e;
        await new Promise((r) => setTimeout(r, 500 * (i + 1)));
      }
    }
    writeJsonAtomic(currentFile(), { dir: name, build: m.build, version: m.version });
    readyBuild = m.build;
    cleanup(ui.running, name);

    const r = await ask(ui, {
      type: "info",
      message: `VFX SYNTECH ${m.version} è pronta`,
      detail:
        (m.notes ? `${m.notes}\n\n` : "") +
        "L'aggiornamento è stato scaricato. Riavvia ora per usarlo, oppure continua a lavorare: verrà usato al prossimo avvio.",
      buttons: ["Riavvia ora", "Al prossimo avvio"],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) {
      /* Windows portable: the running files live in a temp folder that the
         portable launcher deletes once this process exits — relaunch the .exe
         itself (electron-builder sets PORTABLE_EXECUTABLE_FILE). quit(), not
         exit(): the window closes normally, so localStorage is flushed. */
      const portable = process.env.PORTABLE_EXECUTABLE_FILE;
      app.relaunch(portable ? { execPath: portable, args: [] } : undefined);
      app.quit();
    }
  } catch (err) {
    console.error("[update]", err);
    if (manual)
      await ask(ui, {
        type: "warning",
        message: "Impossibile controllare gli aggiornamenti",
        detail: `Controlla la connessione e riprova.\n\n${String(err)}`,
      });
  } finally {
    busy = false;
  }
}

/* Keep only the update that runs now and the one just installed. */
function cleanup(running: CodeRoot, keep: string) {
  try {
    const runningName = running.updated ? path.basename(running.dir) : "";
    for (const d of fs.readdirSync(updatesDir())) {
      if (!/^b\d+(\.part)?$/.test(d) || d === keep || d === runningName) continue;
      fs.rmSync(path.join(updatesDir(), d), { recursive: true, force: true });
    }
  } catch {
    /* best effort */
  }
}

export function startUpdateChecks(ui: UpdateUi) {
  if (!updatesEnabled()) return;
  setTimeout(() => void checkForUpdate(ui), FIRST_CHECK_MS);
  setInterval(() => void checkForUpdate(ui), CHECK_EVERY_MS);
}
