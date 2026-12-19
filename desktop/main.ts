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
 *   3. Keeps the platform out of the way: camera/mic are granted (Electron's
 *      default; macOS still asks once, with the texts in electron-builder.yml),
 *      REC SCREEN (getDisplayMedia) is answered by the app itself with the screen
 *      the window is on — no picker (macOS asks for Screen Recording once),
 *      external links open in the real browser, a second launch focuses the
 *      window that is already open.
 *
 * Why a FIXED port: presets, sessions and effect settings live in localStorage,
 * and localStorage belongs to an origin — http://127.0.0.1:<port>. A random port
 * would be a new, empty origin on every launch. Only if the fixed port is taken
 * by another program does the app fall back to a free one (it still works; the
 * saved presets just are not visible in that run).
 *
 * Updates: the app code (dist/ + the server) is loaded from the newest
 * update the app has downloaded, or from inside the app — see desktop/updater.ts.
 * This file is the "shell" that does not update itself: change it only with
 * SHELL_API in updater.ts in mind.
 *
 * AI keys: nothing but the Gemini panel needs one. Paste it in the panel,
 * or put GEMINI_API_KEY=... in a file named ".env" in the app's data folder —
 * see docs/workflow/DESKTOP.md for the path per OS.
 */
import { app, BrowserWindow, desktopCapturer, dialog, Menu, screen, session, shell, systemPreferences } from "electron";
import path from "path";
import net from "net";
import dotenv from "dotenv";
import { builtInRoot, checkForUpdate, markBad, pickCodeRoot, startUpdateChecks, type CodeRoot } from "./updater";

const PORT = 47291;
const HOST = "127.0.0.1";

/* Laptops with two GPUs: ask for the discrete one. The effects are WebGL2
   shaders; the integrated GPU is where the frame rate goes to die. */
app.commandLine.appendSwitch("force_high_performance_gpu");
/* No usable GPU at all (a blocklisted driver, a VM, remote desktop): newer
   Chromium no longer falls back to its software WebGL on its own, and every
   effect would show "no webgl" (seen with Electron 44). With this it renders on
   the CPU instead — slowly, but it renders. Kept on the pinned Electron 32 too,
   so a future upgrade cannot silently bring the blank effects back. It only ever runs this app's own pages, so the "unsafe" (untrusted
   web content reaching a JIT) does not apply. A real GPU is always preferred. */
app.commandLine.appendSwitch("enable-unsafe-swiftshader");

let win: BrowserWindow | null = null;

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, HOST, () => probe.close(() => resolve(true)));
  });
}

type ServerModule = { startServer: (o: { port: number; host: string; distPath: string }) => Promise<number> };

async function startFrom(root: CodeRoot): Promise<number> {
  // Loaded only now, so the server sees SYNTECH_DESKTOP and does not self-start on :3000.
  // A plain require of a path known only at run time: esbuild leaves it alone.
  const { startServer } = require(root.serverPath) as ServerModule;
  const port = (await portIsFree(PORT)) ? PORT : 0;
  return startServer({ port, host: HOST, distPath: root.distPath });
}

/* The newest app code this app holds (an update, or what it was shipped with).
   If an update's server does not start, that update is marked bad and the
   shipped code runs instead — an update can never leave the app unable to open. */
async function startBackend(): Promise<{ port: number; root: CodeRoot }> {
  dotenv.config({ path: path.join(app.getPath("userData"), ".env"), quiet: true });
  process.env.SYNTECH_DESKTOP = "1";
  process.env.NODE_ENV = "production";
  const root = pickCodeRoot();
  try {
    return { port: await startFrom(root), root };
  } catch (err) {
    if (!root.updated) throw err;
    console.error("[update] the downloaded code did not start, using the shipped one:", err);
    markBad(root);
    const shipped = builtInRoot();
    return { port: await startFrom(shipped), root: shipped };
  }
}

/* The menu: the platform's usual one, plus "Cerca aggiornamenti…" (Mac: under
   the app's name; Windows: File, shown with the Alt key). */
function installMenu(running: CodeRoot) {
  const check = { label: "Cerca aggiornamenti…", click: () => void checkForUpdate({ win: () => win, running }, true) };
  const about = {
    label: `Versione ${running.info.version} (build ${running.info.build})`,
    enabled: false,
  };
  const template: Electron.MenuItemConstructorOptions[] =
    process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              about,
              check,
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
          { role: "editMenu" },
          { role: "viewMenu" },
          { role: "windowMenu" },
        ]
      : [
          { label: "File", submenu: [about, check, { type: "separator" }, { role: "quit" }] },
          { role: "editMenu" },
          { role: "viewMenu" },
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
function installScreenCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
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
            callback({});
            const box = {
              type: "info" as const,
              message: "REC SCREEN needs the Screen Recording permission",
              detail:
                "Open System Settings → Privacy & Security → Screen & System Audio Recording, switch VFX SYNTECH on, then restart the app.",
              buttons: ["Open System Settings", "Cancel"],
              defaultId: 0,
              cancelId: 1,
            };
            const r = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box);
            if (r.response === 0)
              shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
            return;
          }
        }
        const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
        const here = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
        const source = sources.find((s) => s.display_id === String(here.id)) ?? sources[0];
        callback(source ? { video: source } : {});
      } catch {
        callback({});
      }
    },
    { useSystemPicker: false },
  );
}

function createWindow(origin: string) {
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
      spellcheck: false,
      // Keep rendering when the window is behind another one — a recording or
      // an export must not slow down because the operator switched app.
      backgroundThrottling: false,
    },
  });

  win.once("ready-to-show", () => {
    win?.maximize();
    win?.show();
  });

  // Links meant for a new tab go to the real browser; the app never opens a second window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(origin)) shell.openExternal(url);
    return { action: "deny" };
  });

  // The window never leaves the app. (A file dropped outside a drop zone would
  // otherwise replace the whole UI with that file.)
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith(origin)) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });

  win.on("closed", () => {
    win = null;
  });

  win.loadURL(origin + "/");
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
      installScreenCapture();
      installMenu(root);
      createWindow(`http://${HOST}:${port}`);
      startUpdateChecks({ win: () => win, running: root });
    } catch (err) {
      dialog.showErrorBox("VFX SYNTECH", `The app could not start.\n\n${String(err)}`);
      app.quit();
    }
  });
}
