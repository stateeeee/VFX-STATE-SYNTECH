/*
 * VFX SYNTECH — the desktop app updates itself (2026-12-19; signed since 2026-12-23).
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
 *   describing it (build number, version, sha256, the shell it needs, the
 *   signature). The installed app looks at latest.json on GitHub Releases at
 *   launch and every few hours, downloads a newer pack in the background, checks
 *   it, unpacks it into its own data folder and asks: "Restart now / Later".
 *   On the next launch the shell runs the newest app code it holds.
 *
 *   Nothing inside the installed .app / .exe is ever modified, so the Mac
 *   signature stays valid and Gatekeeper never asks again; no admin rights.
 *   Only when the SHELL itself changes (SHELL_API below goes up — a new
 *   Electron, a new native permission) does the app say so and open the
 *   download page instead: that is the one case where the file is replaced
 *   by hand.
 *
 *   Safety (docs/workflow/16-SECURITY.md):
 *     • An update runs only if it is SIGNED with the operator's key (UPDATE_KEYS
 *       below; Ed25519). Without a valid signature the app only says that a new
 *       version exists and opens the download page. So neither whoever can
 *       write a Release, nor a tampered download, nor a file left in the app's
 *       folders can make the app run code that the operator did not publish.
 *       (A program already running as the same person can still touch what that
 *       person can touch, this app included: no app can prevent that by itself.)
 *     • The signature covers the list of the files with their sha256, and the
 *       files are checked again at EVERY launch: a file altered, or taken away
 *       by an antivirus, means the shipped code runs and the update is
 *       downloaded again.
 *     • An update has to prove itself: if its server does not start, if its page
 *       stays empty or crashes, or if three launches in a row never get to the
 *       page, it is marked bad and never used again; the app goes back by
 *       itself to the code it was shipped with. One that has already worked on
 *       this computer gets a second chance when its server does not start.
 *   Off with SYNTECH_NO_UPDATE=1 (the desktop test sets it). SYNTECH_UPDATE_URL
 *   points the check at another latest.json (the update test uses a local one):
 *   harmless, because the signature is still required.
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
   code they cannot run.
   2 (2026-12-23): Electron 43, signed updates, the server answers only to the
   app's own window (appToken). */
export const SHELL_API = 2;

/* Who may sign an update: Ed25519 public keys, base64. The private half is the
   repository secret SYNTECH_UPDATE_KEY and is never in the repo. To change it:
   node tools/desktop/update-key.cjs, put the new line here, raise SHELL_API. */
export const UPDATE_KEYS: string[] = ["uVMxbrDjzUzzJ1Qfi3RXjwxDLzRZE5RGl+H1yKBxtDk="];

/* Where the Releases are. The first is the downloads-only repository, for the
   day the source repository becomes private (docs/workflow/DESKTOP.md): while it
   does not exist it answers 404 and the second one is used. */
const REPOS = ["stateeeee/VFX-SYNTECH-DOWNLOAD", "stateeeee/VFX-STATE-SYNTECH"];
const SOURCES = process.env.SYNTECH_UPDATE_URL
  ? [{ manifest: process.env.SYNTECH_UPDATE_URL, page: `https://github.com/${REPOS[1]}/releases/latest` }]
  : REPOS.map((r) => ({
      manifest: `https://github.com/${r}/releases/latest/download/latest.json`,
      page: `https://github.com/${r}/releases/latest`,
    }));
const FIRST_CHECK_MS = Number(process.env.SYNTECH_UPDATE_DELAY_MS) || 8000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const MANIFEST_TIMEOUT_MS = 30_000;
const STALL_MS = 60_000; // a download that receives nothing for this long is given up
const MAX_MANIFEST = 64 * 1024;
const MAX_UNPACKED = 1024 * 1024 * 1024;
const MAX_TRIES = 3; // launches an update may use up without ever showing its page
const EMPTY_PAGE_MS = Number(process.env.SYNTECH_EMPTY_PAGE_MS) || 45_000;
const SHIPPED_ONLY = "--syntech-shipped-code"; // this launch runs the code the app was shipped with

export type BuildInfo = { version: string; build: number; shell: number; testKey?: string };
export type CodeRoot = { dir: string; distPath: string; serverPath: string; info: BuildInfo; updated: boolean };
type Manifest = {
  version: string;
  build: number;
  shell: number;
  file: string;
  size: number;
  sha256: string; // of the pack
  tree: string; // sha256 of the pack's file list, which holds every file's own sha256
  notes: string;
  signature: string;
};
type PackEntry = { p: string; n: number; h: string };
type State = {
  proven?: number; // the last build whose page came up on this computer
  tries?: { build: number; n: number };
  damaged?: { build: number; n: number };
};

const gunzip = promisify(zlib.gunzip);
const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
const updatesDir = () => path.join(app.getPath("userData"), "updates");
const currentFile = () => path.join(updatesDir(), "current.json");
const badFile = () => path.join(updatesDir(), "bad.json");
const stateFile = () => path.join(updatesDir(), "state.json");

/* The shell's own texts follow the computer's language: Italian, or English for everybody else. */
export const T = (it: string, en: string) => (app.getLocale().toLowerCase().startsWith("it") ? it : en);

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

const badBuilds = (): number[] => {
  const list = readJson<unknown>(badFile());
  return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : [];
};
const state = (): State => {
  const s = readJson<State>(stateFile());
  return s && typeof s === "object" ? s : {};
};
function saveState(change: State) {
  try {
    fs.mkdirSync(updatesDir(), { recursive: true });
    writeJsonAtomic(stateFile(), { ...state(), ...change });
  } catch {
    /* a full or read-only disk: the counters are a safety net, not a condition */
  }
}

/* The code shipped inside the app: <app>/dist + <app>/dist-desktop/{server.cjs,build.json}. */
let shippedRoot: CodeRoot | null = null;
export function builtInRoot(): CodeRoot {
  if (shippedRoot) return shippedRoot;
  const base = app.getAppPath();
  const info = readJson<BuildInfo>(path.join(base, "dist-desktop", "build.json")) ?? {
    version: app.getVersion(),
    build: 0,
    shell: SHELL_API,
  };
  shippedRoot = {
    dir: base,
    distPath: path.join(base, "dist-desktop", "dist"),
    serverPath: path.join(base, "dist-desktop", "server.cjs"),
    info,
    updated: false,
  };
  return shippedRoot;
}

/* ── the signature ─────────────────────────────────────────────────────────
   Same text, same order as tools/desktop/pack-update.cjs. A copy built for the
   automatic tests carries its own key in its build.json and trusts only that. */
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
export const signedText = (m: Omit<Manifest, "signature">) =>
  JSON.stringify(["vfx-syntech-update", 2, m.version, m.build, m.shell, m.file, m.size, m.sha256, m.tree, m.notes]);

function signatureOk(m: Manifest): boolean {
  const testKey = builtInRoot().info.testKey;
  const text = Buffer.from(signedText(m), "utf8");
  const sig = Buffer.from(m.signature, "base64");
  if (sig.length !== 64) return false;
  return (testKey ? [testKey] : UPDATE_KEYS).some((k) => {
    try {
      const raw = Buffer.from(k, "base64");
      if (raw.length !== 32) return false;
      const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: "der", type: "spki" });
      return crypto.verify(null, text, key, sig);
    } catch {
      return false;
    }
  });
}

/* latest.json comes from the network: only these fields, only in these shapes. */
function parseManifest(value: unknown): Manifest | null {
  const m = value as Partial<Manifest> | null;
  if (!m || typeof m !== "object") return null;
  if (!Number.isInteger(m.build) || !Number.isInteger(m.shell) || (m.build as number) < 1) return null;
  if (typeof m.version !== "string" || !/^[\w.+-]{1,40}$/.test(m.version)) return null;
  if (typeof m.file !== "string" || !/^VFX-SYNTECH-update-\d+\.pack$/.test(m.file)) return null;
  if (!Number.isInteger(m.size) || (m.size as number) < 1 || (m.size as number) > MAX_UNPACKED) return null;
  if (typeof m.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(m.sha256)) return null;
  return {
    version: m.version,
    build: m.build as number,
    shell: m.shell as number,
    file: m.file,
    size: m.size as number,
    sha256: m.sha256,
    tree: typeof m.tree === "string" ? m.tree : "",
    notes: typeof m.notes === "string" ? m.notes.slice(0, 2000) : "",
    signature: typeof m.signature === "string" ? m.signature : "",
  };
}

/* The file list of an installed update, against its signed manifest: "" when every file is exactly the published one. */
function whatIsDamaged(dir: string, m: Manifest): string {
  try {
    const list = fs.readFileSync(path.join(dir, "files.json"));
    if (sha256(list) !== m.tree) return "files.json";
    for (const e of JSON.parse(list.toString("utf8")) as PackEntry[]) {
      let body: Buffer;
      try {
        body = fs.readFileSync(path.join(dir, e.p));
      } catch {
        return `${e.p} (missing)`;
      }
      if (body.length !== e.n || sha256(body) !== e.h) return e.p;
    }
    return "";
  } catch (err) {
    return String(err);
  }
}

/* Which code to run: a downloaded update if it is signed, intact, newer than the
   shipped code, made for this shell and not marked bad; otherwise the shipped code. */
export function pickCodeRoot(): CodeRoot {
  const shipped = builtInRoot();
  if (!updatesEnabled() || process.argv.includes(SHIPPED_ONLY)) return shipped;
  const cur = readJson<{ dir: string }>(currentFile());
  if (!cur || typeof cur.dir !== "string") return shipped;
  const dir = path.join(updatesDir(), path.basename(cur.dir));
  const m = parseManifest(readJson(path.join(dir, "update.json")));
  if (!m || m.shell !== SHELL_API || m.build <= shipped.info.build || badBuilds().includes(m.build)) return shipped;
  const damage = signatureOk(m) ? whatIsDamaged(dir, m) : "signature";
  if (damage) {
    // Download it again; if it gets damaged twice (an antivirus that keeps taking a file away) stay on the shipped code.
    const n = state().damaged?.build === m.build ? state().damaged!.n + 1 : 1;
    console.error(`[update] build ${m.build} is damaged (${damage}): running the shipped code`);
    if (n > 1) markBad(m.build);
    else forgetCurrent();
    saveState({ damaged: { build: m.build, n } });
    return shipped;
  }
  const s = state();
  if (s.proven !== m.build) {
    const n = s.tries?.build === m.build ? s.tries.n + 1 : 1;
    if (n > MAX_TRIES) {
      console.error(`[update] build ${m.build} never got to its page in ${MAX_TRIES} launches: running the shipped code`);
      markBad(m.build);
      return shipped;
    }
    saveState({ tries: { build: m.build, n } });
  }
  return {
    dir,
    distPath: path.join(dir, "dist"),
    serverPath: path.join(dir, "server.cjs"),
    info: { version: m.version, build: m.build, shell: m.shell },
    updated: true,
  };
}

function forgetCurrent() {
  try {
    fs.rmSync(currentFile(), { force: true });
  } catch {
    /* nothing more to do: the shipped code runs */
  }
}

/* Never use that build again. */
export function markBad(build: number) {
  try {
    fs.mkdirSync(updatesDir(), { recursive: true });
    writeJsonAtomic(badFile(), [...new Set([...badBuilds(), build])].slice(-50));
  } catch {
    /* nothing more to do: the shipped code runs */
  }
  forgetCurrent();
}

/* The server of an update did not start. The first time it happens to one that has worked here, it only has to
   prove itself again (the port or the disk were busy for a moment); otherwise it is never used again. */
export function startFailed(build: number) {
  if (state().proven === build) saveState({ proven: undefined, tries: undefined });
  else markBad(build);
}

/* Windows portable: the running files live in a temp folder that the portable
   launcher deletes once this process exits — relaunch the .exe itself
   (electron-builder sets PORTABLE_EXECUTABLE_FILE).
   shippedOnly: going back from an update that does not work must not depend on having been able to write
   "bad" on the disk, or on a full disk the app would close and reopen for ever. */
export function relaunch(shippedOnly = false) {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const args = portable ? [] : process.argv.slice(1).filter((a) => a !== SHIPPED_ONLY);
  if (shippedOnly) args.push(SHIPPED_ONLY);
  app.relaunch(portable ? { execPath: portable, args } : { args });
}

/* Does the page really come up? An update that starts its server but shows
   nothing is as bad as one that does not start: it is marked bad and the app
   reopens by itself on the shipped code. Only a certain failure counts: a page
   that did not load, crashed, or has been answering for 45 s with nothing in it.
   A slow computer that has not answered yet is never judged.
   last-start.json tells which build ran and whether its page came up. */
let goingBack = false;
export const isGoingBack = () => goingBack;
export function watchStart(win: BrowserWindow, root: CodeRoot) {
  const wc = win.webContents;
  let loadedAt = 0;
  let over = false;
  let asking = false;
  const end = (why: string) => {
    if (over) return;
    over = true;
    clearInterval(timer);
    try {
      writeJsonAtomic(path.join(app.getPath("userData"), "last-start.json"), {
        ...root.info,
        updated: root.updated,
        page: why ? `failed: ${why}` : "ok",
        at: new Date().toISOString(),
      });
    } catch {
      /* only a trace for support and for the tests */
    }
    if (!root.updated) return;
    if (!why) {
      saveState({ proven: root.info.build, tries: undefined, damaged: undefined });
      return;
    }
    if (state().proven === root.info.build) return; // it has worked here before: not the update's fault
    console.error(`[update] build ${root.info.build} did not show its page (${why}): back to the shipped code`);
    goingBack = true;
    markBad(root.info.build);
    relaunch(true);
    app.exit(0);
  };
  wc.on("did-finish-load", () => {
    loadedAt ||= Date.now();
  });
  wc.on("did-fail-load", (_e, code, text, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) end(`${code} ${text}`); // -3: aborted, e.g. a reload
  });
  wc.on("render-process-gone", (_e, d) => {
    if (d.reason !== "clean-exit") end(d.reason);
  });
  const timer = setInterval(() => {
    if (win.isDestroyed()) return clearInterval(timer);
    if (!loadedAt || asking || over) return;
    asking = true;
    wc.executeJavaScript(
      `(() => { const r = document.getElementById("root"); return !!r && r.childElementCount > 0 && !r.querySelector('[data-testid="error-screen"]'); })()`,
    )
      .then((up: boolean) => {
        if (up) end("");
        else if (Date.now() - loadedAt > EMPTY_PAGE_MS) end("the page stayed empty");
      })
      .catch(() => {
        /* the page is going away: the events above say how */
      })
      .finally(() => {
        asking = false;
      });
  }, 1000);
}

/* ── the pack: gzip( "SYNPACK2\n" + u32 list length + JSON list + bytes ) ──
   Written by tools/desktop/pack-update.cjs. The list holds path, size and sha256
   of every file; its own sha256 (`tree`) is in the signed manifest. */
async function unpack(buf: Buffer, m: Manifest, dest: string) {
  const raw = await gunzip(buf, { maxOutputLength: MAX_UNPACKED });
  const magic = "SYNPACK2\n";
  if (raw.subarray(0, magic.length).toString("latin1") !== magic) throw new Error("not an update pack");
  let off = magic.length;
  const hlen = raw.readUInt32BE(off);
  off += 4;
  const list = raw.subarray(off, off + hlen);
  if (sha256(list) !== m.tree) throw new Error("the file list does not match latest.json");
  const entries = JSON.parse(list.toString("utf8")) as PackEntry[];
  off += hlen;
  const root = path.resolve(dest);
  for (const e of entries) {
    const out = path.resolve(root, e.p);
    // Never write outside the update folder, whatever the pack says.
    if (!out.startsWith(root + path.sep) || !(e.n >= 0) || off + e.n > raw.length) throw new Error(`bad entry ${e.p}`);
    const body = raw.subarray(off, off + e.n);
    if (sha256(body) !== e.h) throw new Error(`${e.p} does not match its sha256`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, body);
    off += e.n;
  }
  if (off !== raw.length) throw new Error("pack has trailing bytes");
  const has = (p: string) => entries.some((e) => e.p === p);
  if (!has("dist/app.bin") || !has("server.cjs")) throw new Error("the pack is not complete");
  fs.writeFileSync(path.join(root, "files.json"), list);
  fs.writeFileSync(path.join(root, "update.json"), JSON.stringify(m, null, 2));
}

/* A download with an upper limit that gives up when the network goes silent. */
async function download(url: string, maxBytes: number, stallMs: number): Promise<Buffer> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(new Error(`no answer from ${new URL(url).host}`)), stallMs);
  };
  alive();
  try {
    const res = await net.fetch(url, { cache: "no-store", signal: stop.signal });
    if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
    const parts: Buffer[] = [];
    let n = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      n += value.length;
      if (n > maxBytes) throw new Error(`more than ${maxBytes} bytes from ${url}`);
      parts.push(Buffer.from(value));
    }
    return Buffer.concat(parts);
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/* The newest build on offer. A signed one always wins over an unsigned one. */
async function findLatest(): Promise<{ m: Manifest; url: string; page: string; signed: boolean }> {
  const answers = await Promise.allSettled(
    SOURCES.map(async (s) => {
      const m = parseManifest(JSON.parse((await download(s.manifest, MAX_MANIFEST, MANIFEST_TIMEOUT_MS)).toString("utf8")));
      if (!m) throw new Error("bad latest.json");
      return { m, url: new URL(m.file, s.manifest).toString(), page: s.page, signed: signatureOk(m) };
    }),
  );
  const found = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  if (!found.length) throw (answers[answers.length - 1] as PromiseRejectedResult).reason;
  return found.sort((a, b) => Number(b.signed) - Number(a.signed) || b.m.build - a.m.build)[0];
}

/* ── the check ─────────────────────────────────────────────────────────── */
export type UpdateUi = { win: () => BrowserWindow | null; running: CodeRoot };
let busy = false;
let readyBuild = 0; // a downloaded build waiting for a restart
let toldBuild = 0; // "download it again" already shown for this build

async function ask(ui: UpdateUi, box: Electron.MessageBoxOptions) {
  const w = ui.win();
  return w && !w.isDestroyed() ? dialog.showMessageBox(w, box) : dialog.showMessageBox(box);
}

/* A version this shell cannot install by itself: say so once per launch and open the official page. */
async function offerDownload(ui: UpdateUi, m: Manifest, page: string, manual: boolean, why: string, message?: string) {
  if (!manual && toldBuild === m.build) return;
  toldBuild = m.build;
  const r = await ask(ui, {
    type: "info",
    message: message ?? T(`VFX SYNTECH ${m.version} va scaricata di nuovo`, `VFX SYNTECH ${m.version} has to be downloaded again`),
    detail: why,
    buttons: [T("Apri la pagina di download", "Open the download page"), T("Più tardi", "Later")],
    defaultId: 0,
    cancelId: 1,
  });
  if (r.response === 0) void shell.openExternal(page);
}

export async function checkForUpdate(ui: UpdateUi, manual = false): Promise<void> {
  if (busy) {
    if (manual)
      await ask(ui, {
        type: "info",
        message: T("Sto già cercando gli aggiornamenti", "Already looking for updates"),
        detail: T("Se ce n'è uno lo dico appena è pronto.", "If there is one, you will be told as soon as it is ready."),
      });
    return;
  }
  busy = true;
  let installing = false;
  try {
    const { m, url, page, signed } = await findLatest();
    const have = Math.max(ui.running.info.build, readyBuild);
    if (m.build > have && badBuilds().includes(m.build)) {
      // The app went back by itself and works: only somebody who asks needs to know.
      if (!manual) return;
      const why = T(
        `L'app l'ha provata, non si è aperta come doveva, ed è tornata da sola alla versione ${ui.running.info.version} (build ${ui.running.info.build}). Si aggiornerà con la prossima. Se vuoi riprovare adesso, scarica il file nuovo e sostituisci l'app.`,
        `The app tried it, it did not open as it should, and the app went back by itself to version ${ui.running.info.version} (build ${ui.running.info.build}). It will update with the next one. To try again now, download the new file and replace the app.`,
      );
      const message = T(`VFX SYNTECH ${m.version} non ha funzionato su questo computer`, `VFX SYNTECH ${m.version} did not work on this computer`);
      await offerDownload(ui, m, page, manual, why, message);
      return;
    }
    // (One made for an older shell is not for this app: a newer build will be.)
    if (m.build <= have || m.shell < SHELL_API) {
      if (manual)
        await ask(ui, {
          type: "info",
          message: readyBuild
            ? T("L'aggiornamento è già scaricato", "The update is already downloaded")
            : T("VFX SYNTECH è aggiornata", "VFX SYNTECH is up to date"),
          detail: readyBuild
            ? T("Riavvia l'app per usarlo.", "Restart the app to use it.")
            : T("Versione", "Version") + ` ${ui.running.info.version} (build ${ui.running.info.build}).`,
        });
      return;
    }
    const keep = T("Preset e impostazioni restano.", "Presets and settings are kept.");
    if (m.shell > SHELL_API) {
      const why = T(
        "Questa versione cambia la base dell'app, quindi non può aggiornarsi da sola. Scarica il nuovo file e sostituisci l'app.",
        "This version changes the base of the app, so it cannot update itself. Download the new file and replace the app.",
      );
      await offerDownload(ui, m, page, manual, `${why} ${keep}`);
      return;
    }
    if (!signed) {
      console.error(`[update] build ${m.build} has no valid signature: not installed`);
      const why = T(
        "L'aggiornamento automatico non porta la firma di VFX SYNTECH, quindi l'app non lo installa da sola. Scarica il nuovo file dalla pagina ufficiale e sostituisci l'app.",
        "The automatic update does not carry the VFX SYNTECH signature, so the app will not install it by itself. Download the new file from the official page and replace the app.",
      );
      await offerDownload(ui, m, page, manual, `${why} ${keep}`);
      return;
    }

    // Download, check, unpack into updates/b<build>, then point current.json at it.
    installing = true;
    const buf = await download(url, m.size, STALL_MS);
    if (buf.length !== m.size) throw new Error(`size ${buf.length} ≠ ${m.size}`);
    if (sha256(buf) !== m.sha256) throw new Error("sha256 mismatch");
    fs.mkdirSync(updatesDir(), { recursive: true });
    const name = `b${m.build}`;
    const final = path.join(updatesDir(), name);
    const tmp = `${final}.part`;
    fs.rmSync(tmp, { recursive: true, force: true });
    await unpack(buf, m, tmp);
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
    cleanup(ui.running);

    const r = await ask(ui, {
      type: "info",
      message: T(`VFX SYNTECH ${m.version} è pronta`, `VFX SYNTECH ${m.version} is ready`),
      detail:
        (m.notes ? `${m.notes}\n\n` : "") +
        T(
          "L'aggiornamento è stato scaricato. Riavvia ora per usarlo, oppure continua a lavorare: verrà usato al prossimo avvio.",
          "The update has been downloaded. Restart now to use it, or keep working: it will be used the next time you open the app.",
        ),
      buttons: [T("Riavvia ora", "Restart now"), T("Al prossimo avvio", "Next time")],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) restartWhenClosed();
  } catch (err) {
    console.error("[update]", err);
    if (manual)
      await ask(ui, {
        type: "warning",
        message: installing
          ? T("L'aggiornamento non è riuscito", "The update could not be installed")
          : T("Impossibile controllare gli aggiornamenti", "Could not check for updates"),
        detail: `${
          installing
            ? T(
                "L'app continua a funzionare con la versione di adesso. Controlla lo spazio libero sul disco e la connessione, poi riprova.",
                "The app keeps working with the version you have. Check the free space on the disk and the connection, then try again.",
              )
            : T("Controlla la connessione e riprova.", "Check the connection and try again.")
        }\n\n${String(err)}`,
      });
  } finally {
    busy = false;
  }
}

/* quit(), not exit(): the window closes normally, so localStorage is flushed and
   a page that is exporting can still say no (main.ts, will-prevent-unload). The
   relaunch is asked only once the app is really leaving, and forgotten if it stays. */
const restart = () => relaunch();
function restartWhenClosed() {
  app.once("will-quit", restart);
  app.quit();
}
export const cancelRestart = () => void app.removeListener("will-quit", restart);

/* Keep only the update that runs now and the one current.json points at. */
function cleanup(running: CodeRoot) {
  try {
    const keep = [running.updated ? path.basename(running.dir) : "", readJson<{ dir: string }>(currentFile())?.dir ?? ""];
    for (const d of fs.readdirSync(updatesDir())) {
      if (!/^b\d+(\.part)?$/.test(d) || keep.includes(d)) continue;
      fs.rmSync(path.join(updatesDir(), d), { recursive: true, force: true });
    }
  } catch {
    /* best effort */
  }
}

export function startUpdateChecks(ui: UpdateUi) {
  if (!updatesEnabled()) return;
  setTimeout(() => {
    cleanup(ui.running);
    void checkForUpdate(ui);
  }, FIRST_CHECK_MS);
  setInterval(() => void checkForUpdate(ui), CHECK_EVERY_MS);
}
