/*
 * VFX SYNTECH — the desktop shell (Electron main process).
 *
 * The desktop app is the web app, unchanged. This file does three things:
 *
 *   1. Starts the same Express server that `npm start` runs (server.ts), inside
 *      the app, bound to 127.0.0.1 only — nothing is exposed to the network and
 *      no firewall prompt appears. It serves the built dist/ and the AI
 *      endpoints, exactly as in the browser.
 *   2. Opens one window on it. The person double-clicking the app never sees a
 *      terminal, a URL or a browser.
 *   3. Keeps the platform out of the way: camera/mic are granted to the app's own
 *      pages (macOS still asks once, with the texts in electron-builder.yml),
 *      REC SCREEN (getDisplayMedia) is answered by the app itself with the screen
 *      the window is on — no picker (macOS asks for Screen Recording once),
 *      external links open in the real browser, a second launch focuses the
 *      window that is already open.
 *
 * What it keeps out (docs/workflow/16-SECURITY.md, tools/verify/verify-sealed.cjs):
 *   • The local server answers only to this window: every launch makes a new
 *     secret, the window's requests carry it, everything else gets a 403 — a web
 *     page open in a browser, another program, or a browser pointed at the port.
 *   • The window shows only the app's own pages, and those get only the
 *     permissions the app uses. Everything else is refused.
 *   • The app people download is sealed: no developer tools, no debugger, none of
 *     Electron's own back doors (electronFuses in electron-builder.yml).
 *
 * Why a FIXED port: presets, sessions and effect settings live in localStorage,
 * and localStorage belongs to an origin — http://127.0.0.1:<port>. A random port
 * would be a new, empty origin on every launch. Only if the fixed port is taken
 * by another program does the app fall back to a free one (it still works; the
 * saved presets just are not visible in that run, and the app says so).
 *
 * Updates: the app code (dist/ + the server) is loaded from the newest signed
 * update the app has downloaded, or from inside the app — see desktop/updater.ts.
 * This file is the "shell" that does not update itself: change it only with
 * SHELL_API in updater.ts in mind.
 *
 * AI keys: nothing but the Gemini panel needs one. Paste it in the panel,
 * or put GEMINI_API_KEY=... in a file named ".env" in the app's data folder —
 * see docs/workflow/DESKTOP.md for the path per OS.
 */
import { app, BrowserWindow, desktopCapturer, dialog, Menu, screen, session, shell, systemPreferences } from "electron";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import net from "net";
import dotenv from "dotenv";
import {
  builtInRoot,
  cancelRestart,
  checkForUpdate,
  isGoingBack,
  pickCodeRoot,
  startFailed,
  startUpdateChecks,
  T,
  watchStart,
  type CodeRoot,
} from "./updater";

const PORT = 47291;
const HOST = "127.0.0.1";
const SERVER_START_MS = Number(process.env.SYNTECH_SERVER_START_MS) || 60_000;
const TOKEN_HEADER = "x-syntech-app"; // the same name in server.ts
const APP_TOKEN = crypto.randomBytes(32).toString("hex");

/* The app people download is sealed. The copy the automatic tests drive is not: they work through a
   debugger, and its build.json carries a testKey (tools/desktop/stamp-build.cjs). */
const SEALED = app.isPackaged && !builtInRoot().info.testKey;
if (SEALED) {
  for (const s of ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-address"]) app.commandLine.removeSwitch(s);
}

/* Laptops with two GPUs: ask for the discrete one. The effects are WebGL2
   shaders; the integrated GPU is where the frame rate goes to die. */
app.commandLine.appendSwitch("force_high_performance_gpu");
/* No usable GPU at all (a blocklisted driver, a VM, remote desktop): newer
   Chromium no longer falls back to its software WebGL on its own, and every
   effect would show "no webgl". With this it renders on the CPU instead —
   slowly, but it renders. It only ever runs this app's own pages, so the
   "unsafe" (untrusted web content reaching a JIT) does not apply. A real GPU is
   always preferred. */
app.commandLine.appendSwitch("enable-unsafe-swiftshader");

let win: BrowserWindow | null = null;

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, HOST, () => probe.close(() => resolve(true)));
  });
}

/* The address of a page, compared as an address: "http://127.0.0.1:47291.example.com" starts
   with the app's origin but is not the app. */
function isFrom(origin: string, url: string | undefined): boolean {
  try {
    return !!url && new URL(url).origin === origin;
  } catch {
    return false;
  }
}

type ServerModule = {
  startServer: (o: { port: number; host: string; distPath: string; appToken: string }) => Promise<number>;
};

async function startFrom(root: CodeRoot): Promise<number> {
  // Loaded only now, so the server sees SYNTECH_DESKTOP and does not self-start on :3000.
  // A plain require of a path known only at run time: esbuild leaves it alone.
  const { startServer } = require(root.serverPath) as ServerModule;
  const port = (await portIsFree(PORT)) ? PORT : 0;
  // One that neither starts nor fails would leave the app running without a window.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the server did not start in ${SERVER_START_MS / 1000} s`)), SERVER_START_MS);
  });
  try {
    return await Promise.race([startServer({ port, host: HOST, distPath: root.distPath, appToken: APP_TOKEN }), tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

/* The .env of the app's data folder: the Gemini settings and nothing else, so that the file cannot
   change how the rest of the program behaves. */
function readEnvFile() {
  try {
    const env = dotenv.parse(fs.readFileSync(path.join(app.getPath("userData"), ".env")));
    for (const k of ["GEMINI_API_KEY", "GEMINI_MODEL"]) if (env[k] && !process.env[k]) process.env[k] = env[k];
  } catch {
    /* no file: the key is pasted in the panel */
  }
}

/* The newest app code this app holds (an update, or what it was shipped with).
   If an update's server does not start, the shipped code runs instead (and the
   update is dropped, startFailed) — an update can never leave the app unable to open. */
async function startBackend(): Promise<{ port: number; root: CodeRoot }> {
  readEnvFile();
  process.env.SYNTECH_DESKTOP = "1";
  process.env.NODE_ENV = "production";
  const root = pickCodeRoot();
  try {
    return { port: await startFrom(root), root };
  } catch (err) {
    if (!root.updated) throw err;
    console.error("[update] the downloaded code did not start, using the shipped one:", err);
    startFailed(root.info.build);
    const shipped = builtInRoot();
    return { port: await startFrom(shipped), root: shipped };
  }
}

/* What the app's own pages may ask for. Nothing else is ever granted, and nothing at all to a page
   that is not the app's (there should be none: see createWindow). */
const ALLOWED = new Set([
  "media", // webcam and microphone as a source
  "display-capture", // REC SCREEN
  "fullscreen",
  "fileSystem", // the save dialog of the exports
  "clipboard-sanitized-write", // COPY in the MCP guide
  "screen-wake-lock", // the computer must not fall asleep during a long export
]);

function installGuards(origin: string) {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, [TOKEN_HEADER]: APP_TOKEN } });
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    return ALLOWED.has(permission) && isFrom(origin, requestingOrigin || details.requestingUrl);
  });
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(ALLOWED.has(permission) && isFrom(origin, details.requestingUrl));
  });
  ses.setDevicePermissionHandler(() => false); // USB, serial, HID: never used
  // No spell checker: with a language set, Electron downloads its dictionary from Google at the first launch (Windows, Linux).
  ses.setSpellCheckerLanguages([]);
  ses.setSpellCheckerEnabled(false);
}

/* The menu: the platform's usual one, plus "Cerca aggiornamenti…" and the legal
   notices (Mac: under the app's name; Windows: File, shown with the Alt key). The
   developer tools are only in the copies that are not sealed. */
function installMenu(running: CodeRoot) {
  const check = {
    label: T("Cerca aggiornamenti…", "Check for updates…"),
    click: () => void checkForUpdate({ win: () => win, running }, true),
  };
  const about = {
    label: `${T("Versione", "Version")} ${running.info.version} (build ${running.info.build})`,
    enabled: false,
  };
  // The notices of the code that runs now: a downloaded update brings its own.
  const notices = app.isPackaged && !running.updated ? process.resourcesPath : running.distPath;
  const open = (dir: string, file: string) => () => void shell.openPath(path.join(dir, file));
  const legal: Electron.MenuItemConstructorOptions = {
    label: T("Note legali", "Legal notices"),
    submenu: [
      { label: T("Licenza d'uso", "Licence"), click: open(notices, "LICENSE.txt") },
      { label: T("Software di altri", "Software by others"), click: open(notices, "THIRD_PARTY_NOTICES.txt") },
      {
        label: "Electron, Chromium",
        click: open(process.platform === "darwin" ? process.resourcesPath : path.dirname(app.getPath("exe")), "LICENSES.chromium.html"),
      },
    ],
  };
  const view: Electron.MenuItemConstructorOptions = SEALED
    ? {
        label: T("Vista", "View"),
        submenu: [
          { role: "reload" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      }
    : { role: "viewMenu" };
  const template: Electron.MenuItemConstructorOptions[] =
    process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              about,
              check,
              legal,
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
          { role: "editMenu" },
          view,
          { role: "windowMenu" },
        ]
      : [
          { label: "File", submenu: [about, check, legal, { type: "separator" }, { role: "quit" }] },
          { role: "editMenu" },
          view,
          { role: "windowMenu" },
        ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* REC SCREEN records the whole screen (docs/workflow/13-EXPORT-PANEL.md §9). The page calls
   navigator.mediaDevices.getDisplayMedia(); a browser would show its own picker, the desktop app
   answers by itself: the screen the app window is on (the primary one if that cannot be told),
   video only — the sound of a recording is the app's own audio, never the system loopback.
   macOS: the first capture needs the Screen Recording permission; without it the capture would be
   a blank picture, so the person is told where to switch it on (and the request is refused). */
function installScreenCapture(origin: string) {
  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      // Electron rejects the page's request when it gets no stream, and throws here to say so.
      const refuse = () => {
        try {
          callback({});
        } catch {
          /* refused */
        }
      };
      try {
        if (!isFrom(origin, request.securityOrigin)) return refuse();
        if (process.platform === "darwin") {
          let status = systemPreferences.getMediaAccessStatus("screen");
          if (status !== "granted") {
            // macOS reports "denied" before the first request: asking for the sources once registers the app
            // and shows the system prompt. Only if the access is still not there do we refuse.
            try {
              await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } });
            } catch {
              /* the re-check below decides */
            }
            status = systemPreferences.getMediaAccessStatus("screen");
          }
          if (status !== "granted") {
            refuse();
            const box = {
              type: "info" as const,
              message: T(
                "REC SCREEN ha bisogno del permesso di registrare lo schermo",
                "REC SCREEN needs the Screen Recording permission",
              ),
              detail: T(
                "Apri Impostazioni di Sistema → Privacy e sicurezza → Registrazione schermo e audio di sistema, attiva VFX SYNTECH, poi riavvia l'app.",
                "Open System Settings → Privacy & Security → Screen & System Audio Recording, switch VFX SYNTECH on, then restart the app.",
              ),
              buttons: [T("Apri Impostazioni di Sistema", "Open System Settings"), T("Annulla", "Cancel")],
              defaultId: 0,
              cancelId: 1,
            };
            const r = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box);
            if (r.response === 0)
              void shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
            return;
          }
        }
        const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
        const here = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
        const source = sources.find((s) => s.display_id === String(here.id)) ?? sources[0];
        if (source) callback({ video: source });
        else refuse();
      } catch {
        refuse();
      }
    },
    { useSystemPicker: false },
  );
}

/* The fixed port is taken: the app opens on another one, which for the browser is another site with its
   own empty storage. Without a word, everything the person had saved would look lost. */
async function tellSavedWorkIsElsewhere() {
  if (!win) return;
  const r = await dialog.showMessageBox(win, {
    type: "warning",
    message: T("Preset e progetti salvati non si vedono adesso", "Your saved presets and projects are not visible right now"),
    detail: T(
      "Non sono persi. Un altro programma, o VFX SYNTECH aperta da un altro utente di questo computer, occupa il posto dove l'app li tiene. Chiudilo, o riavvia il computer, e riapri l'app. Quello che salvi adesso non si vedrà la prossima volta.",
      "They are not lost. Another program, or VFX SYNTECH opened by another user of this computer, is using the place where the app keeps them. Close it, or restart the computer, and open the app again. What you save now will not be there next time.",
    ),
    buttons: [T("Continua lo stesso", "Keep going"), T("Chiudi", "Quit")],
    defaultId: 0,
    cancelId: 0,
  });
  if (r.response === 1) app.quit();
}

function createWindow(origin: string, root: CodeRoot) {
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    title: "VFX SYNTECH",
    backgroundColor: "#000000",
    show: false,
    autoHideMenuBar: true,
    icon: path.join(app.getAppPath(), "desktop/icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !SEALED,
      spellcheck: false,
      // Keep rendering when the window is behind another one — a recording or
      // an export must not slow down because the operator switched app.
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  watchStart(win, root); // first of all the listeners: a broken update is dropped before anyone is asked anything

  win.once("ready-to-show", () => {
    win?.maximize();
    win?.show();
  });

  // Links meant for a new tab go to the real browser; the app never opens a second window.
  const openOutside = (url: string) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
  };
  wc.setWindowOpenHandler(({ url }) => {
    if (!isFrom(origin, url)) openOutside(url);
    return { action: "deny" };
  });

  // The window never leaves the app. (A file dropped outside a drop zone would
  // otherwise replace the whole UI with that file.) Nor does any frame inside it.
  wc.on("will-frame-navigate", (e) => {
    if (isFrom(origin, e.url) || (!e.isMainFrame && /^about:(blank|srcdoc)$/.test(e.url))) return;
    e.preventDefault();
    if (e.isMainFrame) openOutside(e.url);
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());

  // A page that is exporting or recording asks to stay (shared/syn-export.js, "beforeunload"): closing,
  // reloading and quitting all pass here. A browser shows its own question; Electron shows none.
  wc.on("will-prevent-unload", (e) => {
    if (!win) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      message: T("Un export o una registrazione è in corso", "An export or a recording is running"),
      detail: T("Se chiudi adesso il file va perso.", "If you close now the file is lost."),
      buttons: [T("Continua", "Keep going"), T("Chiudi lo stesso", "Close anyway")],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) e.preventDefault(); // prevents the page from preventing: it closes
    else cancelRestart();
  });

  // The page's process died (memory, graphics driver). Without this the window just stays black.
  wc.on("render-process-gone", (_e, d) => {
    if (d.reason === "clean-exit" || isGoingBack() || !win || win.isDestroyed()) return;
    console.error(`[window] the page's process is gone: ${d.reason} (${d.exitCode})`);
    const choice = dialog.showMessageBoxSync(win, {
      type: "error",
      message: T("VFX SYNTECH si è fermata", "VFX SYNTECH stopped"),
      detail:
        d.reason === "oom"
          ? T(
              "La memoria è finita. Riapri e prova con un video più corto o più piccolo, o con meno effetti in catena.",
              "The memory ran out. Reopen and try a shorter or smaller video, or fewer effects in the chain.",
            )
          : T("Preset e progetti salvati sono al sicuro.", "Your saved presets and projects are safe."),
      buttons: [T("Riapri", "Reopen"), T("Chiudi", "Quit")],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice === 0) win.reload();
    else app.quit();
  });

  win.on("closed", () => {
    win = null;
  });

  win.loadURL(origin + "/").catch((err) => console.error("[window]", err)); // watchStart has seen it too
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.on("window-all-closed", () => app.quit());

  app.whenReady().then(async () => {
    try {
      const { port, root } = await startBackend();
      const origin = `http://${HOST}:${port}`;
      installGuards(origin);
      installScreenCapture(origin);
      installMenu(root);
      createWindow(origin, root);
      if (port !== PORT) win?.once("show", () => void tellSavedWorkIsElsewhere());
      startUpdateChecks({ win: () => win, running: root });
    } catch (err) {
      dialog.showErrorBox("VFX SYNTECH", `${T("L'app non si è avviata.", "The app could not start.")}\n\n${String(err)}`);
      app.quit();
    }
  });
}
