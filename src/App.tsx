import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Layers,
  Play,
  RefreshCw,
  Sun,
  Moon,
  MoreHorizontal,
  Search,
  Cpu,
  Save as SaveIcon,
  Folder as FolderIcon,
  ChevronRight,
  Bot,
  Lightbulb,
  Settings
} from 'lucide-react';
import { ModuleConfig, ModuleId, ActiveTab, SignalSource } from './types';
import { EffectTelemetry, ParamSchema, ShellMessage } from './bridge/types';
import { EFFECTS_REGISTRY, hasRealEffect } from './effects-registry';
import LabFlaskIcon from './components/LabFlaskIcon';
import VfxCanvas from './components/VfxCanvas';
import EffectHost, { EffectHostHandle } from './components/EffectHost';
import ChainLab from './components/ChainLab';
import { presetChain, readPresets } from './lab/presets';
import StatePet from './components/StatePet';
import McpGuide from './components/McpGuide';
import AiDirector, { CompSource, GeminiMode, GeminiStatus } from './components/AiDirector';
import NodalComposition, { CompEffect, EFFECT_META, WireMap } from './components/NodalComposition';
import AudioMeter, { capturedSource, engineSource, heroSource, type MeterSource } from './components/AudioMeter';
import type { AudioEngine } from './engine/AudioEngine';
import { gelMaterialTile } from './lib/gelTexture';
import { mountTitle } from './lib/raisedTitle';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { HOLES, DAY_BACKDROPS, METER_BACKDROP, VIDEO_BOX, CAGE_BED, CAGE_SURFACE, cageBox, cagePlane, geminiBleedBox } from './cage/cage';

/** px the hero box grows to the LEFT while an effect / the Lab is shown. Must match the
 *  40px in public/effects/shared/syn-violet.css and src/components/chainLab.css. */
const CAGE_FX_BLEED = 40;
import { GEMINI_MODEL_DEFAULT, MODULE_IDS, type AiErrorKind, type GeminiChoice, type KeyResponse, type LabHandle, type StatusResponse } from './ai/contract';
import { AiError, aiGet, forgetChoice, forgetKey, getStoredChoice, getStoredKey, isHostRefusal, storeKey, validateKey } from './ai/client';

// explicit session snapshot for the SAVE nav action (decision #9: localStorage)
const GEL_TILE = 640; // gel material tile edge (px) — also its background-size
const SESSION_KEY = 'syntech.session';
const COMP_KEY = 'syntech.composition.v3';
const COMP_KEY_V2 = 'syntech.composition.v2';
// SESSION work timer (operator request 2026-10-11): counts only while the app
// window is visible AND focused (focus inside an effect's iframe counts), so
// using other apps pauses it. sessionStorage → it survives a reload and resets
// only when the app (the browser tab) is closed. Each effect keeps its own,
// separate timer the same way (public/effects/shared/syn-extras.js).
const APP_TIMER_KEY = 'syntech.timer.app';
const readAppTimerMs = (): number => {
  try { return Math.max(0, Number(sessionStorage.getItem(APP_TIMER_KEY)) || 0); } catch { return 0; }
};

// ── serial wiring helpers (03-SPEC-SHELL §6: chain order = wiring order) ──
/** Every effect can sit in a chain / the Lab (LAB v2, 2026-10-28: each Lab node is the real effect in an
 *  iframe, chained through window.SynLab) — MODULE_IDS lists all ten. */
const isLabModule = (id: unknown): id is ModuleId => typeof id === 'string' && (MODULE_IDS as readonly string[]).includes(id);

const wiresFromChain = (list: ModuleId[]): WireMap => {
  const w: WireMap = {};
  let prev = 'IN';
  list.forEach((id) => { w[prev] = id; prev = id; });
  w[prev] = 'OUT';
  return w;
};
/** Nodes on the complete IN→OUT path, in wiring order. Anything else ghosts. */
const walkChain = (nodes: ModuleId[], wires: WireMap): ModuleId[] => {
  const path: ModuleId[] = [];
  const seen = new Set<string>();
  let cur = wires['IN'];
  while (cur && cur !== 'OUT' && !seen.has(cur) && nodes.includes(cur as ModuleId)) {
    seen.add(cur);
    path.push(cur as ModuleId);
    cur = wires[cur];
  }
  return cur === 'OUT' ? path : [];
};
interface SavedSession { activeModule?: ModuleId; isDayMode?: boolean; savedAt?: number }
// Safari-prefixed Fullscreen API surface (the operator is on a Mac)
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const readSession = (): SavedSession => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? '{}') ?? {}; } catch { return {}; }
};


/* Air bubbles rising through the gel (the moving ones, on top of the frozen
   field). Fixed list so the look is stable; spread wide because the sections cover
   most of the slab and only the gaps show it, so the visible strips need a few
   bubbles passing at any time. Negative delays start them mid-rise. */
const GEL_BUBBLES: Array<{ x: number; d: number; dur: number; delay: number }> = [
  { x: 0.2, d: 11, dur: 30, delay: 2 }, { x: 1.4, d: 7, dur: 22, delay: 15 },
  { x: 2.6, d: 15, dur: 38, delay: 27 }, { x: 4, d: 9, dur: 26, delay: 7 },
  { x: 8, d: 13, dur: 34, delay: 19 }, { x: 12, d: 6, dur: 20, delay: 9 },
  { x: 17, d: 17, dur: 42, delay: 31 }, { x: 22, d: 8, dur: 24, delay: 3 },
  { x: 27, d: 12, dur: 32, delay: 22 }, { x: 32, d: 14, dur: 36, delay: 11 },
  { x: 37, d: 7, dur: 21, delay: 17 }, { x: 42, d: 16, dur: 40, delay: 5 },
  { x: 47, d: 10, dur: 28, delay: 25 }, { x: 50.5, d: 13, dur: 33, delay: 13 },
  { x: 54, d: 8, dur: 23, delay: 29 }, { x: 59, d: 15, dur: 37, delay: 8 },
  { x: 64, d: 11, dur: 29, delay: 20 }, { x: 69, d: 9, dur: 25, delay: 34 },
  { x: 74, d: 14, dur: 35, delay: 6 }, { x: 79, d: 7, dur: 22, delay: 24 },
  { x: 84, d: 16, dur: 41, delay: 12 }, { x: 88, d: 10, dur: 27, delay: 30 },
  { x: 92, d: 13, dur: 31, delay: 4 }, { x: 95, d: 8, dur: 23, delay: 18 },
  { x: 97, d: 15, dur: 39, delay: 26 }, { x: 98.6, d: 6, dur: 20, delay: 10 },
  { x: 99.4, d: 12, dur: 33, delay: 21 }, { x: 0.8, d: 9, dur: 24, delay: 32 },
];

/* Phase-10 (assets): right-sidebar effect-card cover art. Drops in a cover the
   moment the operator delivers it at public/assets/covers/<ModuleId>.{webp,png,jpg}
   — tried in that order. Until a file exists every request 404s and the card
   falls back to its plain label look (unchanged); once a cover lands it fades in
   under a legibility scrim with a white label. No cover === current behaviour. */
const COVER_EXTS = ['webp', 'png', 'jpg'] as const;
function EffectCardArt({ id, name, isDayMode }: { id: string; name: string; isDayMode: boolean }) {
  const [extIdx, setExtIdx] = useState(0);
  const [state, setState] = useState<'idle' | 'ok' | 'err'>('idle');
  const hasCover = state === 'ok';
  /* By day the covers come from covers/day/, where the black plate they stand on
     has been keyed out (tools/frame/build-day-covers.cjs). The originals are art
     made FOR black: on the cage's ivory surface their plate reads as five black
     rectangles. Keyed at build time, so this costs nothing at runtime. */
  const src = isDayMode ? `/assets/covers/day/${id}.webp` : `/assets/covers/${id}.${COVER_EXTS[extIdx]}`;
  return (
    <>
      {/* Black bed under the art, so the card reads as one preview surface and the
          cover's own black plate has nothing to seam against. */}
      {hasCover && !isDayMode && <div className="absolute inset-0 bg-black" />}
      {/* The art sits on the RIGHT, full card height, vertically centred (operator
          direction 2026-07-29 — the label no longer sits over it). `object-contain`
          with `h-full w-auto` keeps the star WHOLE: the box takes the plate's
          aspect, which is the SAME for all five covers, so every art column is the
          same width and the labels beside them line up. The max-width only bites on
          a very narrow sidebar, where the art gives way rather than push the label. */}
      {state !== 'err' && (
        <img
          key={src}
          src={src}
          alt=""
          aria-hidden
          draggable={false}
          onLoad={() => setState('ok')}
          onError={() => (extIdx < COVER_EXTS.length - 1 ? setExtIdx(extIdx + 1) : setState('err'))}
          className={`absolute right-0 top-0 h-full w-auto max-w-[45%] object-contain transition-opacity duration-300 ${hasCover ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {hasCover ? (
        /* Label LEFT-aligned in a band that stops short of the art's column, so
           the two can never collide — on the narrowest sidebar the name truncates
           rather than running under the star. */
        /* the same grey as the rail's labels, so the two columns read as one
           family instead of the systems shouting in white */
        <span
          title={name}
          className="absolute left-3 right-[46%] top-1/2 -translate-y-1/2 truncate text-left font-mono text-[11px] font-bold tracking-[0.1em] text-neutral-500"
        >
          {name}
        </span>
      ) : (
        <span className="font-mono text-[11px] font-bold tracking-[0.1em] z-10 relative text-neutral-500">
          {name}
        </span>
      )}
    </>
  );
}

/** The brand mark, used as the Home button's icon in the left rail. It keeps its
 *  inflated glossy 3D shading but takes its colour from the same violet→gold ramp as
 *  the gel slab and the titles: a masked gradient layer underneath, the mark on top in
 *  `luminosity` blend (see .syn-logo in index.css). Never inverted. */
function HomeLogo({ isDayMode }: { isDayMode: boolean }) {
  return (
    <span className="syn-logo block w-[30px] h-[30px] shrink-0" title="VFX Syntech — created by State">
      <span className="syn-logo-color" aria-hidden />
      <img
        src="/assets/logo.png"
        alt="VFX Syntech"
        draggable={false}
        className={`syn-logo-shade select-none ${isDayMode ? '' : 'drop-shadow-[0_0_10px_rgba(139,92,246,0.35)]'}`}
      />
    </span>
  );
}

/** Keep the hero wordmark's resin relief aligned with the animated brand ramp. */
function HeroWordmark() {
  const wordmarkRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wordmark = wordmarkRef.current;
    if (!wordmark) return;
    let disposed = false;
    let material: { destroy(): void } | null = null;
    /* wait for the fonts HERE, so a disposed mount (React StrictMode mounts twice in dev) never
       reaches mountTitle — it would strip the gel class the live mount reads */
    void document.fonts.ready
      .then(() => (disposed ? null : mountTitle(wordmark, 'resina')))
      .then((mounted) => {
        if (!mounted) return;
        if (disposed) mounted.destroy();
        else material = mounted;
      })
      .catch((e) => console.error('hero wordmark relief', e));
    return () => {
      disposed = true;
      material?.destroy();
    };
  }, []);

  return (
    <div ref={wordmarkRef} className="absolute top-7 left-8 z-10 max-w-[70%] pointer-events-none" data-testid="hero-wordmark">
      <h1 className="font-display text-5xl md:text-6xl font-bold tracking-tight hero-gradient hero-gel-text leading-[0.92] drop-shadow-2xl">VFX</h1>
      <h1 className="font-display text-5xl md:text-6xl font-bold tracking-tight hero-gradient hero-gel-text leading-[0.98] drop-shadow-2xl">Syntech</h1>
    </div>
  );
}

/** YouTube-player-style fullscreen glyphs: four square corner brackets pointing OUT
 *  (enter) or IN (exit). 36-unit viewBox with the glyph padded inside it. */
function FullscreenIcon({ exit, className }: { exit: boolean; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 36" fill="currentColor" aria-hidden>
      {exit ? (
        <>
          <path d="m 14,14 -4,0 0,2 6,0 0,-6 -2,0 0,4 0,0 z" />
          <path d="m 22,14 0,-4 -2,0 0,6 6,0 0,-2 -4,0 0,0 z" />
          <path d="m 20,26 2,0 0,-4 4,0 0,-2 -6,0 0,6 0,0 z" />
          <path d="m 10,22 4,0 0,4 2,0 0,-6 -6,0 0,2 0,0 z" />
        </>
      ) : (
        <>
          <path d="m 10,16 2,0 0,-4 4,0 0,-2 L 10,10 l 0,6 0,0 z" />
          <path d="m 20,10 0,2 4,0 0,4 2,0 L 26,10 l -6,0 0,0 z" />
          <path d="m 24,24 -4,0 0,2 L 26,26 l 0,-6 -2,0 0,4 0,0 z" />
          <path d="M 12,20 10,20 10,26 l 6,0 0,-2 -4,0 0,-4 0,0 z" />
        </>
      )}
    </svg>
  );
}

export default function App() {
  // App initialization & Stream engine active state
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('PARAMETERS');
  const [activeModule, setActiveModule] = useState<ModuleId | null>(null); // no effect is selected at startup (the saved session's module is not restored)
  const [signalSource, setSignalSource] = useState<SignalSource>('L_INPUT_CHANNEL_01');
  const [bufferSize, setBufferSize] = useState<number>(8192);
  const [globalSyncLocked, setGlobalSyncLocked] = useState(true);
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [isDayMode, setIsDayMode] = useState(() => !!readSession().isDayMode);

  // SAVE / PROJECTS nav actions (phase 6: placeholders become minimal features)
  const [savedFlash, setSavedFlash] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  // a saved chain asked for from Projects; `seq` makes every pick a new request,
  // so a Lab that is already mounted (shown or hidden) loads it too
  const [chainPresetToOpen, setChainPresetToOpen] = useState<{ name: string; seq: number } | null>(null);
  const [systemSearch, setSystemSearch] = useState(''); // Phase 10: filter the effect cards by name
  const effectHostRef = useRef<EffectHostHandle | null>(null);

  // ── HERO FULLSCREEN (YouTube-style): only the big central opening — brain graph,
  // open effect or AI Lab — goes true fullscreen; the shell chrome is left behind.
  // Esc is the browser's own exit. State is read back from `fullscreenchange` so the
  // icon stays honest when the browser (not the button) leaves fullscreen.
  const heroRef = useRef<HTMLDivElement | null>(null);
  const [isHeroFullscreen, setIsHeroFullscreen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  useEffect(() => {
    const sync = () => {
      const d = document as FsDoc;
      const el = d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
      setIsHeroFullscreen(!!el && el === heroRef.current);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync); // Safari
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  const toggleHeroFullscreen = () => {
    const d = document as FsDoc;
    const hero = heroRef.current as FsEl | null;
    const active = d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
    try {
      // rejections (no user gesture, policy-blocked, ...) are swallowed: the button just does nothing
      if (active && active === hero) {
        Promise.resolve((d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d)).catch(() => {});
      } else if (hero) {
        Promise.resolve((hero.requestFullscreen ?? hero.webkitRequestFullscreen)?.call(hero)).catch(() => {});
      }
    } catch { /* synchronous throw on very old engines */ }
  };

  const flashSaved = () => {
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };
  const handleSaveSession = () => {
    // Single-effect mode: Save = persist that effect's settings via the
    // bridge (03-SPEC-SHELL §4) — no session snapshot, no video export.
    if (openEffectId) {
      effectHostRef.current?.requestSave().then((ok) => { if (ok) flashSaved(); });
      return;
    }
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ activeModule, isDayMode, savedAt: Date.now() }));
      flashSaved();
    } catch { /* private mode */ }
  };
  /** the Lab's saved chains (src/lab/presets.ts): v2 { chain, settings } and old v1 { order, enabled } alike */
  const savedChains = (): Array<{ name: string; savedAt: number; count: number }> =>
    readPresets().map((p) => ({ name: p.name, savedAt: Number(p.savedAt) || 0, count: presetChain(p).length }));

  // Real effect currently open full-terminal (null = dashboard/home view)
  const [openEffectId, setOpenEffectId] = useState<ModuleId | null>(null);
  // Lab (LAB v2): the real effects chained in iframes. `chainOpen` = the Lab
  // is the surface the operator chose (nav-ailab lit). Once opened, the Lab
  // stays MOUNTED for the rest of the session and is only hidden (Home, an
  // opened effect, the Lab toggle): its nodes (iframes, panels), source and
  // audio survive, and its INPUT is parked while hidden (ChainLab `visible`).
  const [chainOpen, setChainOpen] = useState(false);
  const [labMounted, setLabMounted] = useState(false);
  if (chainOpen && !labMounted) setLabMounted(true);
  // what is on screen: an opened effect always covers the Lab
  const labVisible = chainOpen && !openEffectId;

  // Synchronize isStreaming with whether the Lab is on screen
  useEffect(() => {
    setIsStreaming(labVisible);
  }, [labVisible]);

  // ── COMPOSITION STATE (shared by the Nodal Composition + the Lab) ──
  // The effects present in the composition, each with its enabled flag.
  // Detaching a node's connection port simply toggles enabled. The Lab
  // opens with exactly this source + enabled chain (the Nodal Composition is
  // the dashboard shortcut into it).
  const [comp, setComp] = useState<{ nodes: ModuleId[]; wires: WireMap }>(() => {
    try {
      const v3 = JSON.parse(localStorage.getItem(COMP_KEY) ?? 'null');
      if (v3 && Array.isArray(v3.nodes) && v3.wires && typeof v3.wires === 'object') {
        const nodes = v3.nodes.filter(isLabModule);
        const wires: WireMap = {};
        Object.entries(v3.wires as Record<string, unknown>).forEach(([f, t]) => {
          const okF = f === 'IN' || nodes.includes(f as ModuleId);
          const okT = t === 'OUT' || nodes.includes(t as ModuleId);
          if (okF && okT && typeof t === 'string') wires[f] = t;
        });
        return { nodes, wires };
      }
      // migrate v2 (flat {id, enabled} list): enabled order becomes the wiring
      const v2 = JSON.parse(localStorage.getItem(COMP_KEY_V2) ?? 'null');
      if (Array.isArray(v2)) {
        const valid = v2.filter((e) => e && isLabModule(e.id));
        const nodes = valid.map((e) => e.id as ModuleId);
        const chain = valid.filter((e) => e.enabled).map((e) => e.id as ModuleId);
        if (nodes.length) return { nodes, wires: wiresFromChain(chain) };
      }
    } catch { /* ignore */ }
    return { nodes: [], wires: wiresFromChain([]) };
  });
  useEffect(() => {
    try { localStorage.setItem(COMP_KEY, JSON.stringify(comp)); } catch { /* private mode */ }
  }, [comp]);

  // the wired chain (in order) — what the Lab / brain graph consume;
  // node presence + derived enabled flag feed every legacy consumer
  const graphChain: ModuleId[] = walkChain(comp.nodes, comp.wires);
  const compEffects: CompEffect[] = comp.nodes.map((id) => ({ id, enabled: graphChain.includes(id) }));

  /** rebuild the serial wiring from an ordered chain (rack sync, AI, hubs) */
  const setChainTo = (list: ModuleId[]) => {
    const dedup = list.filter((id, i) => isLabModule(id) && list.indexOf(id) === i);
    setComp((prev) => ({
      nodes: [...prev.nodes, ...dedup.filter((id) => !prev.nodes.includes(id))],
      wires: wiresFromChain(dedup),
    }));
  };
  const connectWire = (from: string, to: string) => {
    if (from === to) return;
    setComp((prev) => {
      const wires = { ...prev.wires };
      delete wires[from]; // an out-port hosts one wire
      Object.keys(wires).forEach((k) => { if (wires[k] === to) delete wires[k]; }); // so does an in-port
      wires[from] = to;
      return { ...prev, wires };
    });
  };
  const disconnectWire = (from: string) =>
    setComp((prev) => {
      const wires = { ...prev.wires };
      delete wires[from];
      return { ...prev, wires };
    });
  // + Add Node: insert between INPUT and OUTPUT — appended at chain end
  const addCompEffect = (id: ModuleId) =>
    setComp((prev) => {
      const nodes = prev.nodes.includes(id) ? prev.nodes : [...prev.nodes, id];
      const chain = walkChain(prev.nodes, prev.wires);
      if (chain.includes(id)) return { ...prev, nodes };
      return { nodes, wires: wiresFromChain([...chain, id]) };
    });
  // ✕ deletes the node; its neighbours are wired to each other (heal)
  const removeCompEffect = (id: ModuleId) =>
    setComp((prev) => {
      const nodes = prev.nodes.filter((n) => n !== id);
      const wires = { ...prev.wires };
      const inFrom = Object.keys(wires).find((k) => wires[k] === id) ?? null;
      const outTo = wires[id] ?? null;
      delete wires[id];
      if (inFrom) delete wires[inFrom];
      if (inFrom && outTo) wires[inFrom] = outTo;
      return { nodes, wires };
    });

  // Linking two hubs on the brain graph appends them to the wired chain
  const handleChainLink = (from: ModuleId, to: ModuleId) => {
    // every hub is an effect and every effect can be chained (MODULE_IDS = all ten, LAB v2)
    if (from === to || !isLabModule(from) || !isLabModule(to)) return;
    setChainTo([...graphChain.filter((x) => x !== from && x !== to), from, to]);
  };

  // ── SHARED SOURCE (a video with its audio, or a still photo): the INPUT node ──
  // kind/mime/size/lastModified come straight from the picked File: the Gemini
  // panel needs them to decide upload vs frames and to key its upload cache.
  // The File itself is kept too: it is disk-backed, so the panel can upload it
  // as is (streamed) instead of reading the object URL into a second copy.
  const [compSource, setCompSource] = useState<CompSource | null>(null);
  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  // the hero clip — the sidebar level meter taps this element
  const heroVideoRef = useRef<HTMLVideoElement | null>(null);
  // the Lab's audio engine (clip / file / mic) — the level meter reads it in the Lab
  const labAudioRef = useRef<AudioEngine | null>(null);

  /* the gel material: painted once on a canvas, then tiled. One image, one blend
     layer — see the note in gelTexture.ts about why this must not be split up. */
  const gelMaterial = useMemo(() => gelMaterialTile({ size: GEL_TILE, count: 300, seed: 0x5f3a7c1d }), []);
  const pickSource = () => sourceInputRef.current?.click();
  const onSourceFile = (file: File | null) => {
    if (!file) return;
    // some platforms hand over a photo with an empty type: fall back to the extension
    const isImage = file.type ? file.type.startsWith('image/') : /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
    setCompSource((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return {
        url: URL.createObjectURL(file),
        name: file.name,
        kind: isImage ? 'image' : 'video',
        mime: file.type,
        size: file.size,
        lastModified: file.lastModified,
        file,
      };
    });
  };
  useEffect(() => () => { if (compSource?.url) URL.revokeObjectURL(compSource.url); }, []); // eslint-disable-line

  const [effectTelemetry, setEffectTelemetry] = useState<EffectTelemetry | null>(null);

  /* The sidebar level meter follows what is ON SCREEN: the video file inside an
     open effect, the Lab's audio, or the Home clip. Effects load and swap their
     media on their own (and the hero <video> is re-mounted after an effect
     closes), so the choice is re-read a few times a second; a new key re-attaches. */
  const [meterSource, setMeterSource] = useState<MeterSource | null>(null);
  useEffect(() => {
    const pick = (): MeterSource | null => {
      if (openEffectId) {
        const el = effectHostRef.current?.mediaElement() ?? null;
        return el && el.readyState >= 1 ? capturedSource(el, `fx:${openEffectId}`) : null;
      }
      if (labVisible) {
        const engine = labAudioRef.current;
        return engine ? engineSource(() => engine.meterTap()) : null;
      }
      // a photo has no sound: the meter only taps a video
      const el = heroVideoRef.current;
      return el && compSource?.kind === 'video' ? heroSource(el) : null;
    };
    const sync = () => {
      const next = pick();
      setMeterSource((prev) => ((prev?.key ?? null) === (next?.key ?? null) ? prev : next));
    };
    sync();
    const t = window.setInterval(sync, 300);
    return () => window.clearInterval(t);
  }, [openEffectId, labVisible, compSource]);

  // Selects the module in the dashboard and, when a real effect build is
  // registered for it, opens it full-terminal (PLAN.md decision #1)
  const handleModuleOpen = (id: ModuleId) => {
    setActiveModule(id);
    if (hasRealEffect(id)) {
      setOpenEffectId(id);
      setChainOpen(false); // the effect takes the hero; the Lab stays mounted, hidden
    }
  };

  const handleEffectClose = () => {
    setOpenEffectId(null);
    setEffectTelemetry(null);
  };

  const openLab = () => {
    handleEffectClose();
    setChainOpen(true);
  };

  const toggleLab = () => {
    handleEffectClose();
    setChainOpen((prev) => !prev);
  };

  // The effect declared its real ParamSchema: swap the module's placeholder
  // parameters for the real ones so Gemini and the shell operate on truth.
  const handleEffectParams = (effectId: ModuleId, params: ParamSchema[]) => {
    if (params.length === 0) return;
    setModules((prev) =>
      prev.map((m) => {
        if (m.id !== effectId) return m;
        const parameters: ModuleConfig['parameters'] = {};
        for (const p of params) {
          if (p.type === 'number') {
            parameters[p.key] = {
              label: p.label,
              value: Number(p.value) || 0,
              min: p.min ?? 0,
              max: p.max ?? 100,
              step: p.step ?? 1,
              hint: p.aiHint,
            };
          } else if (p.type === 'boolean') {
            parameters[p.key] = {
              label: p.label,
              value: p.value ? 1 : 0,
              min: 0,
              max: 1,
              step: 1,
              hint: `(on/off switch) ${p.aiHint ?? ''}`.trim(),
            };
          }
        }
        return Object.keys(parameters).length > 0 ? { ...m, parameters } : m;
      })
    );
  };

  // ── GEMINI (src/ai/contract.ts) ──
  // The three modes stay locked until a key is validated: the browser's pasted
  // key (sent only to our server) or, failing that, the server's .env key.
  // 'checking' and 'standby' both read as STANDBY; only 'active' unlocks.
  const [activeGeminiMode, setActiveGeminiMode] = useState<GeminiMode | null>(null);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus>('checking');
  const [geminiError, setGeminiError] = useState<AiErrorKind | null>(null);
  // the server's own words, kept only when they say more than the kind: the
  // Host guard's 403 ("this API does not answer on <name> — add it to
  // ALLOWED_HOSTS…"), which would otherwise read as 'Gemini refused the request'
  const [geminiErrorMsg, setGeminiErrorMsg] = useState<string | null>(null);
  const [geminiSource, setGeminiSource] = useState<'browser' | 'server' | null>(null);
  // the model the server runs (GEMINI_MODEL may override the default): the
  // panel names it when Google says this key cannot use it
  const [geminiModel, setGeminiModel] = useState<string>(() => getStoredChoice()?.model ?? GEMINI_MODEL_DEFAULT);
  // set when the key is valid but Google says the chosen model is not
  // available to it: the panel is then active and opens its picker
  const [geminiModelWarn, setGeminiModelWarn] = useState<string | null>(null);
  // the model the server runs (from /api/gemini/status), for resetting a forgotten choice
  const serverModelRef = useRef<string>(GEMINI_MODEL_DEFAULT);
  const geminiActive = geminiStatus === 'active';
  // the Lab's handle — what the Agent and the Optimizer drive. Null until the
  // Lab is first opened; then the same object for the whole session (hiding
  // the Lab never unmounts it)
  const labRef = useRef<LabHandle>(null);

  /** a validation's verdict → the panel state. Only a key Google rejected is
   *  'invalid'; everything else that failed is plain standby with its reason
   *  (no key yet, a model this key cannot reach, quota, Google or our server
   *  unreachable — the key itself may be fine). */
  const applyKeyResponse = (r: KeyResponse) => {
    if (r.active === false) {
      setGeminiStatus(r.error === 'invalid_key' ? 'invalid' : 'standby');
      setGeminiSource(null);
      setGeminiError(r.error);
      setGeminiErrorMsg(null);
    } else {
      setGeminiStatus('active');
      setGeminiSource(r.source);
      setGeminiError(null);
      setGeminiErrorMsg(null);
      if (r.model) setGeminiModel(r.model);
    }
  };
  /** validateKey with the stored model choice; a model that has disappeared
   *  (model_unavailable) drops the choice and asks once more with none, so it
   *  can never lock the operator out of the picker. */
  const validateSeqRef = useRef(0);
  /** null = a later validation started meanwhile: this one's answer is stale and changes nothing */
  const validateWithChoice = async (key: string | null): Promise<KeyResponse | null> => {
    const seq = ++validateSeqRef.current;
    const stale = () => seq !== validateSeqRef.current;
    const choice = getStoredChoice();
    let r = await validateKey(key, choice);
    if (stale()) return null;
    let asked = choice?.model ?? serverModelRef.current;
    let gone: string | null = null;
    if (r.active === false && r.error === 'model_unavailable' && choice) {
      forgetChoice();
      gone = choice.model;
      asked = serverModelRef.current;
      setGeminiModel(asked);
      r = await validateKey(key, null);
      if (stale()) return null;
    }
    if (r.active === false && r.error === 'model_unavailable') {
      // the key itself is fine: only this model is out of reach. Active, with
      // a warning, so the operator can reach the picker and choose another.
      setGeminiModelWarn(`${asked} is not available for this key — pick another`);
      return { active: true, model: asked, source: key ? 'browser' : 'server' };
    }
    // a stored model that has disappeared was dropped: say so (the card / picker shows it)
    setGeminiModelWarn(gone && r.active ? `${gone} is no longer available — using ${r.model || asked}` : null);
    return r;
  };
  const keyFailure = (err: unknown) => {
    setGeminiStatus('standby');
    setGeminiSource(null);
    setGeminiError(err instanceof AiError ? err.kind : 'server_error');
    setGeminiErrorMsg(isHostRefusal(err) ? err.message : null);
  };

  /** the browser's key if one is stored, else the server's if it has one.
   *  Never throws: an unhandled rejection here is a pageerror, and the cage /
   *  phase-2 suites fail on any pageerror. */
  const refreshGeminiKey = async (isAlive: () => boolean = () => true) => {
    try {
      setGeminiStatus('checking');
      const stored = getStoredKey();
      // asked even with a stored key: it names the model the server runs. Only
      // without one does its failure end the check (nothing else to try).
      let st: StatusResponse | null = null;
      try {
        st = await aiGet<StatusResponse>('/api/gemini/status');
      } catch (err) {
        if (!stored) throw err;
      }
      if (!isAlive()) return;
      if (st?.model) serverModelRef.current = st.model;
      if (st?.model && !getStoredChoice()) setGeminiModel(st.model);
      if (!stored && st) {
        if (!st.serverKey) {
          setGeminiStatus('standby');
          setGeminiSource(null);
          setGeminiError(null);
          setGeminiErrorMsg(null);
          return;
        }
      }
      const r = await validateWithChoice(stored);
      if (r && isAlive()) applyKeyResponse(r);
    } catch (err) {
      if (isAlive()) keyFailure(err);
    }
  };
  useEffect(() => {
    let alive = true;
    void refreshGeminiKey(() => alive);
    return () => { alive = false; };
  }, []); // eslint-disable-line

  /** Connect: validate the typed key WITHOUT storing it, store it only once
   *  Google accepts it — a rejected key stays in the input for correction but
   *  never reaches localStorage. An empty field re-checks the stored/server key. */
  const submitGeminiKey = async (typed: string): Promise<boolean> => {
    const key = typed.trim();
    setGeminiStatus('checking');
    setGeminiError(null);
    setGeminiErrorMsg(null);
    try {
      const r = await validateWithChoice(key || getStoredKey());
      if (!r) return false; // a later check owns the panel state
      if (r.active && key) storeKey(key);
      applyKeyResponse(r);
      return r.active;
    } catch (err) {
      keyFailure(err);
      return false;
    }
  };
  const forgetGeminiKey = () => {
    forgetKey();
    void refreshGeminiKey();
  };
  /** a role call came back saying the key no longer works */
  const handleGeminiError = (kind: AiErrorKind) => {
    if (kind === 'invalid_key') {
      setGeminiStatus('invalid');
      setGeminiSource(null);
      setGeminiError(kind);
      setGeminiErrorMsg(null);
    } else if (kind === 'no_key') {
      setGeminiStatus('standby');
      setGeminiSource(null);
      setGeminiError(kind);
      setGeminiErrorMsg(null);
    }
  };
  // leaving 'active' closes whatever mode was open (the rail locks again)
  useEffect(() => {
    if (!geminiActive) setActiveGeminiMode(null);
  }, [geminiActive]);

  // Dynamic ticking metrics
  const [frameCount, setFrameCount] = useState(84491820);
  const [uptimeSeconds, setUptimeSeconds] = useState(15132);
  const [sessionSeconds, setSessionSeconds] = useState(() => Math.floor(readAppTimerMs() / 1000));
  const [currentTime, setCurrentTime] = useState(new Date());
  const [simulatedLatency, setSimulatedLatency] = useState(1.2);
  const [fpsDisplay, setFpsDisplay] = useState(120);
  const frameCountRef = useRef(frameCount);
  frameCountRef.current = frameCount;

  // Modules setup with their reactive parameter configurations
  const [modules, setModules] = useState<ModuleConfig[]>([
    {
      id: 'blob_tracker',
      name: 'BLOB TRACKER',
      description: 'Organic vertex displacement and fluid dynamics mapping for cellular visual structures.',
      status: 'ACTIVE',
      parameters: {
        displacement: { label: 'VERTEX DISPLACEMENT', value: 0, min: 0, max: 100, step: 1 },
        fluidDynamics: { label: 'FLUID DYNAMICS', value: 0, min: 0, max: 100, step: 1 },
        cellSize: { label: 'CELLULAR DENSITY', value: 100, min: 0, max: 100, step: 1 },
      },
    },
    {
      id: 'analog',
      name: 'ANALOG',
      description: 'CRT emulation, horizontal sync jitter, and chromatic aberration simulation.',
      status: 'STANDBY',
      parameters: {
        crtEmulation: { label: 'CRT EMULATION', value: 60, min: 0, max: 100, step: 1 },
        syncJitter: { label: 'HORIZONTAL JITTER', value: 35, min: 0, max: 100, step: 1 },
        chromaticAberration: { label: 'CHROMATIC OFFSET', value: 45, min: 0, max: 100, step: 1 },
      },
    },
    {
      id: 'blob_reveal',
      name: 'BLOB REVEAL',
      description: 'Dynamic canvas revealing through negative mask expansion and light refraction.',
      status: 'STANDBY',
      parameters: {
        revealThreshold: { label: 'REVEAL THRESHOLD', value: 40, min: 0, max: 100, step: 1 },
        maskInversion: { label: 'MASK INVERSION', value: 20, min: 0, max: 100, step: 1 },
        edgeFeather: { label: 'EDGE FEATHER', value: 50, min: 0, max: 100, step: 1 },
      },
    },
    {
      id: 'bokeh',
      name: 'BOKEH',
      description: 'Out-of-focus circle aberration engine with depth layer rendering.',
      status: 'STANDBY',
      parameters: {
        depthOfField: { label: 'DEPTH OF FIELD', value: 70, min: 0, max: 100, step: 1 },
        bokehScale: { label: 'BOKEH RADIUS', value: 60, min: 0, max: 100, step: 1 },
        apertureShutter: { label: 'APERTURE SHAPE', value: 45, min: 0, max: 100, step: 1 },
      },
    },
    {
      id: 'anamorphic_lab',
      name: 'ANAMORPHIC',
      description: 'Horizontal lens flare stretching and ultra-wide aspect distortion generator.',
      status: 'STANDBY',
      parameters: {
        streakIntensity: { label: 'STREAK INTENSITY', value: 50, min: 0, max: 100, step: 1 },
        flareStretching: { label: 'FLARE STRETCHING', value: 80, min: 0, max: 100, step: 1 },
        diffractionGrating: { label: 'DIFFRACTION GRATING', value: 30, min: 0, max: 100, step: 1 },
      },
    },
    // Standalone-only effects (no Lab / SynEngine port yet): listed so they open full-screen from the
    // effect cards. They keep their own controls inside the iframe, so no shell-side parameters.
    { id: 'invisible', name: 'INVISIBLE', description: 'Person cloak: segmentation-driven invisibility with pinch gesture and plate capture.', status: 'STANDBY', parameters: {} },
    { id: 'time_machine', name: 'TIME MACHINE', description: 'Temporal displacement through a buffer of past frames.', status: 'STANDBY', parameters: {} },
    { id: 'quadtree', name: 'QUADTREE', description: 'Recursive quadtree subdivision of the image.', status: 'STANDBY', parameters: {} },
    { id: 'pointcloud', name: 'POINTCLOUD', description: 'Video rebuilt as a bloomed 3D point cloud.', status: 'STANDBY', parameters: {} },
    { id: 'painting', name: 'PAINTING', description: 'Video repainted as oil, tempera, pointillism, impressionism or expressionism.', status: 'STANDBY', parameters: {} },
  ]);

  const currentModule = modules.find((m) => m.id === activeModule) || modules[0]; // fallback only: nothing reads it as a selection

  // Handle ticking counters
  useEffect(() => {
    let frameTimer: number;
    let clockTimer: number;
    if (isStreaming) {
      frameTimer = window.setInterval(() => {
        setFrameCount((prev) => prev + Math.floor(Math.random() * 2) + 1);
      }, 16);
      clockTimer = window.setInterval(() => {
        setUptimeSeconds((prev) => prev + 1);
        setFpsDisplay(116 + Math.floor(Math.random() * 8));
        setSimulatedLatency((prev) => {
          const jitter = (Math.random() - 0.5) * 0.12;
          const base = bufferSize === 4896 ? 1.2 : bufferSize === 2048 ? 0.6 : 2.4;
          return Math.max(0.3, Math.min(5.0, Number((base + jitter).toFixed(1))));
        });
      }, 1000);
    }
    return () => {
      clearInterval(frameTimer);
      clearInterval(clockTimer);
    };
  }, [isStreaming, bufferSize]);

  // SESSION work timer + wall clock: always on (not only while the Lab streams)
  useEffect(() => {
    let workMs = readAppTimerMs();
    let last = performance.now();
    let shownMinute = new Date().getMinutes();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(now - last, 1500); // never credit a sleep / throttled gap
      last = now;
      if (document.visibilityState === 'visible' && document.hasFocus()) workMs += dt;
      try { sessionStorage.setItem(APP_TIMER_KEY, String(Math.round(workMs))); } catch { /* storage blocked */ }
      setSessionSeconds(Math.floor(workMs / 1000)); // same value → React skips the render
      const d = new Date();
      if (d.getMinutes() !== shownMinute) { shownMinute = d.getMinutes(); setCurrentTime(d); } // clock shows HH:MM
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, []);

  const formatUptime = (totalSecs: number) => {
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return [hrs, mins, secs].map((n) => n.toString().padStart(2, '0')).join(':');
  };

  const formatSessionTime = (totalSecs: number) => {
    const days = Math.floor(totalSecs / 86400);
    const hrs = Math.floor((totalSecs % 86400) / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return [days, hrs, mins, secs].map((n) => n.toString().padStart(2, '0')).join(':');
  };
  const formatFrames = (frames: number) => frames.toLocaleString('en-US');

  const toggleModuleStatus = (id: ModuleId, e: React.MouseEvent) => {
    e.stopPropagation();
    setModules((prev) =>
      prev.map((m) => (m.id === id ? { ...m, status: m.status === 'ACTIVE' ? 'STANDBY' : 'ACTIVE' } : m))
    );
  };

  const handleParameterChange = (moduleId: ModuleId, paramKey: string, newValue: number) => {
    setModules((prev) =>
      prev.map((m) =>
        m.id === moduleId
          ? { ...m, parameters: { ...m.parameters, [paramKey]: { ...m.parameters[paramKey], value: newValue } } }
          : m
      )
    );
  };

  const handleBufferSizeChange = (size: number) => setBufferSize(size);

  const isHome = !labVisible && !openEffectId;

  // ── left-sidebar navigation (the real commands, re-skinned per reference) ──
  const navItems: Array<{ key: string; label: string; Icon: any; active: boolean; onClick: () => void; title?: string }> = [
    // Home leaves whatever covers the hero — an open effect AND the Lab —
    // and closes the Gemini mode. The Lab is only hidden: it keeps its params
    // and comes back as it was on the next Lab click (03-SPEC-SHELL §3)
    { key: 'home', label: 'Home', Icon: null /* the brand logo, rendered by the rail */, active: isHome, onClick: () => { handleEffectClose(); setChainOpen(false); setActiveGeminiMode(null); } },
    { key: 'save', label: savedFlash ? 'Saved' : 'Save', Icon: SaveIcon, active: savedFlash, onClick: handleSaveSession, title: 'Save the current session (module, theme) to this browser' },
    { key: 'projects', label: 'Projects', Icon: FolderIcon, active: projectsOpen, onClick: () => setProjectsOpen(true), title: 'Saved effect chains' },
    // the key stays 'ailab' (nav-ailab): the verify suites address it by testid
    { key: 'ailab', label: 'Lab', Icon: LabFlaskIcon, active: labVisible, onClick: toggleLab },
  ];

  // where the Gemini panel is working: the Agent and the Optimizer drive the
  // Lab only; the Art Director works anywhere (03-SPEC-SHELL, D2)
  const geminiSurface: 'home' | 'lab' | 'effect' = openEffectId ? 'effect' : labVisible ? 'lab' : 'home';
  /** "Use this chain": the Art Director's proposal becomes the wired chain, in the Lab */
  const applyGeminiChain = (list: ModuleId[]) => {
    setChainTo(list);
    openLab();
  };
  /** "Open in Lab": a standalone effect carries over as a one-node chain */
  const openGeminiLab = () => {
    if (openEffectId && isLabModule(openEffectId)) setChainTo([openEffectId]);
    openLab();
  };

  const heroBox = cageBox(HOLES.hero);
  const cageDivider = !isHeroFullscreen && (labVisible || !!openEffectId);
  /* An effect / the Lab: the box reaches CAGE_FX_BLEED px further LEFT, into the black strip
     between it and the cage material (63 px or more at every window size). The effect / the Lab
     gives those pixels back as padding (syn-violet.css, chainLab.css), so its picture and controls
     stay exactly where they were, and the canvas frame's violet LED glow spills into them and
     fades out into the opening, instead of being cut by a hard vertical line at the box edge.
     The right edge stays put. */
  const heroStyle: React.CSSProperties = cageDivider ? {
    ...heroBox,
    left: `calc(${heroBox.left} - ${CAGE_FX_BLEED}px)`,
    width: `calc(${heroBox.width} + ${CAGE_FX_BLEED}px)`,
  } : heroBox;

  return (
    <div
      className={`syn-cage h-screen w-screen ${isDayMode ? 'syn-day text-neutral-900' : 'text-white'} flex flex-col font-sans overflow-hidden`}
      /* the gel tile is generated at runtime, so it reaches CSS as a variable */
      style={{
        '--syn-gel-tex': gelMaterial ? `url(${gelMaterial})` : 'none',
        '--syn-gel-tile': `${GEL_TILE}px`,
        background: CAGE_BED,
      } as React.CSSProperties}
    >

      {/* ═══════════════ THE CAGE ═══════════════
          The operator's artwork IS the chrome now: it divides the sections, and
          the coloured gel slab that used to fill the gaps is gone. The bed is
          BLACK in both themes, so nothing outlines the individual sections — the
          only dark line anywhere is the artwork's own rim.

          Day mode: each opening that HOSTS a panel gets its own warm-ivory plane
          behind the frame, so the panel's surface fills its whole organic hole.
          The openings that host nothing stay black, exactly as at night. */}
      {isDayMode && DAY_BACKDROPS.map((b, i) => (
        <div key={i} aria-hidden data-testid="cage-backdrop" style={{ ...cagePlane(b, 1), background: CAGE_SURFACE }} />
      ))}

      <div aria-hidden className="audio-meter-backdrop" style={cagePlane(METER_BACKDROP, 1)} />

      {/* The bottom-right corner: the raw-video reference, the permanent A/B
          against the processed hero. One plane behind the cage — the cage itself
          masks it into the corner's organic shape. EMPTY = the theme's own
          surface, never a placeholder image. */}
      <div
        aria-hidden
        data-testid="cage-video"
        style={{ ...cagePlane(VIDEO_BOX, 2), background: isDayMode ? CAGE_SURFACE : CAGE_BED, overflow: 'hidden' }}
      />

      {/* The cage masks the divider at the edges of the hero opening. */}
      {cageDivider && (
        <div aria-hidden className="syn-cage-divider" style={{
          ...cagePlane(HOLES.boxes.hero, 6),
          top: `calc(${heroBox.top} + var(--syn-violet-topbar-height))`,
          height: 1,
        }} />
      )}

      {/* ONE image, on top of everything, masking the sections into the openings.
          No blend mode, no filter, no animation: that is the frame-cost contract,
          and it is why the frame costs nothing per frame. */}
      <img
        src="/assets/cage.webp"
        alt=""
        aria-hidden
        draggable={false}
        data-testid="cage-frame"
        className="syn-cage-frame"
      />

      {/* STATE PET: floats in the bottom-right opening, in front of the frame.
          Loads after first paint; stops rendering while the hero is fullscreen. */}
      <StatePet isDayMode={isDayMode} paused={isHeroFullscreen} />

      {/* hidden source picker (shared INPUT) */}
      <input
        ref={sourceInputRef}
        type="file"
        accept="video/*,image/*"
        data-testid="source-file"
        className="hidden"
        onChange={(e) => { onSourceFile(e.target.files?.[0] ?? null); e.currentTarget.value = ''; }}
      />

      {/* ═══════════════ TOP BAR ═══════════════ */}
      {/* The top opening is split in two by a bridge of material: the left group
          and the wordmark sit in the left slot, SESSION + clock in the right one. */}
      <header
        className={`syn-hole flex items-center justify-between px-4 rounded-2xl border ${isDayMode ? 'border-neutral-200 bg-[#f7f5f0]' : 'border-ink-700/60 bg-ink-950'}`}
        style={cageBox(HOLES.topbar, 4, 6)}
      >
        <div className="flex items-center gap-3 w-56">
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-neutral-500 uppercase tracking-widest">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            system online
          </div>

          {/* sun / moon and fullscreen: bare icons, no grey square behind them (hover lights the icon) */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Toggle day / night"
              onClick={() => setIsDayMode((v) => !v)}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${isDayMode ? 'text-neutral-500 hover:text-neutral-600' : 'text-neutral-400 hover:text-white'}`}
            >
              {isDayMode ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>

            {/* fullscreen the central opening only (see HERO FULLSCREEN above) */}
            <button
              type="button"
              title={isHeroFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (Esc to exit)'}
              data-testid="hero-fullscreen"
              onClick={toggleHeroFullscreen}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${isDayMode ? 'text-neutral-500 hover:text-neutral-600' : 'text-neutral-400 hover:text-white'}`}
            >
              <FullscreenIcon exit={isHeroFullscreen} className="w-[22px] h-[22px] -m-[4px]" />
            </button>

            {/* MCP: opens the setup guide to connect the app's effects to an AI */}
            <button
              type="button"
              title="Connect VFX SYNTECH to your AI (MCP)"
              aria-haspopup="dialog"
              data-testid="top-mcp"
              onClick={() => setMcpOpen(true)}
              className={`px-1.5 py-1.5 rounded-md transition-colors cursor-pointer font-sans text-[12px] leading-[14px] font-light uppercase tracking-wider ${isDayMode ? 'text-neutral-500 hover:text-black' : 'text-neutral-400 hover:text-white'}`}
            >
              MCP
            </button>
          </div>
        </div>

        {/* The wordmark sits at the RIGHT end of the left slot, hard against the
            bridge of material that splits the top opening — not centred on the
            whole bar, which would put it behind that bridge. The block keeps
            `items-center`, so "created by state" stays centred under the title. */}
        <div
          className="absolute flex flex-col items-center pointer-events-none"
          style={{
            left: 'auto',
            /* percentages here resolve against the HEADER, not the viewport, so
               the gap between the two slots is expressed in the header's width */
            right: `calc(${((((HOLES.topbar.x + HOLES.topbar.w) - (HOLES.slotL.x + HOLES.slotL.w)) / HOLES.topbar.w) * 100).toFixed(4)}% + 16px)`,
            transform: 'none',
          }}
        >
          {/* Brand unification: this wordmark's font (Space Grotesk semibold,
              tracking-tight, Title Case) is now the shared title style, and it
              carries the hero title's shimmer animation. Position/size unchanged. */}
          <span className="font-display text-[15px] font-bold tracking-tight -mt-0.5 hero-gradient">VFX Syntech</span>
          <span className="font-mono text-[7.5px] uppercase tracking-[0.15em] text-neutral-500/80 mt-0.5">Created by State</span>
        </div>

        <div className="flex items-center gap-2.5 justify-end w-56">
          <div className="flex items-center gap-2 mr-2 font-mono text-[10px] text-neutral-500">
            <span className="opacity-80 uppercase">SESSION: {formatSessionTime(sessionSeconds)}</span>
            <div className={`p-1 rounded-full ${isDayMode ? 'bg-black/5' : 'bg-white/10'}`}>
              <svg className={`w-3.5 h-3.5 ${isDayMode ? 'text-neutral-500' : 'text-neutral-400'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line 
                  x1="12" 
                  y1="12" 
                  x2={12 + Math.sin((currentTime.getHours() % 12) * 30 * Math.PI / 180) * 4.5} 
                  y2={12 - Math.cos((currentTime.getHours() % 12) * 30 * Math.PI / 180) * 4.5} 
                />
                <line 
                  x1="12" 
                  y1="12" 
                  x2={12 + Math.sin(currentTime.getMinutes() * 6 * Math.PI / 180) * 7} 
                  y2={12 - Math.cos(currentTime.getMinutes() * 6 * Math.PI / 180) * 7} 
                />
              </svg>
            </div>
            <span className="font-bold">{currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden gap-4">
        {/* ═══════════════ LEFT SIDEBAR ═══════════════ */}
        {/* The tall left opening. With the meter moved out of it (below), the slot
            is shorter than the nav wants, so the rhythm tightens — otherwise
            LAB and GEMINI collide. Tighten the spacing, never the type. */}
        <nav
          className={`syn-hole flex flex-col items-center pt-2 pb-2 rounded-2xl border ${isDayMode ? 'border-neutral-200 bg-[#f7f5f0]' : 'border-ink-700/60 bg-ink-950'}`}
          style={cageBox(HOLES.railTop, 4, 6)}
        >
          <ul className="flex flex-col gap-[11px] w-full items-center">
            {navItems.map(({ key, label, Icon, active, onClick, title }) => (
              <li key={key} className="w-full flex justify-center">
                <button
                  type="button"
                  data-testid={`nav-${key}`}
                  onClick={onClick}
                  title={title}
                  className={`group flex flex-col items-center gap-1.5 w-full cursor-pointer transition-colors ${active ? 'text-violet-500' : isDayMode ? 'text-neutral-500 hover:text-black' : 'text-neutral-500 hover:text-white'}`}
                >
                  {/* the logo stands on its own: no active / hover pill behind it */}
                  <span className={key === 'home' ? 'p-0.5' : `p-2 rounded-xl transition-colors ${active ? 'bg-violet-500/12 shadow-[0_0_12px_rgba(139,92,246,0.12)]' : 'group-hover:bg-white/5'}`}>
                    {key === 'home' ? <HomeLogo isDayMode={isDayMode} /> : <Icon className="w-[18px] h-[18px]" />}
                  </span>
                  <span className="text-[8.5px] uppercase tracking-[0.12em] font-medium">{label}</span>
                </button>
              </li>
            ))}
          </ul>

          {/* Divider */}
          <div className={`w-8 h-px my-3 shrink-0 ${isDayMode ? 'bg-neutral-300' : 'bg-ink-700'}`} />

          <span className={`text-[7px] uppercase tracking-[0.2em] font-bold mb-2 shrink-0 ${isDayMode ? 'text-neutral-400' : 'text-neutral-500'}`}>GEMINI</span>
          <ul className="flex flex-col gap-2.5 w-full items-center">
            {[
              { key: 'art_director', label: 'Art Dir', Icon: Lightbulb, onClick: () => setActiveGeminiMode(activeGeminiMode === 'art_director' ? null : 'art_director'), active: activeGeminiMode === 'art_director', title: 'Art Director' },
              { key: 'agent', label: 'Agent', Icon: Bot, onClick: () => setActiveGeminiMode(activeGeminiMode === 'agent' ? null : 'agent'), active: activeGeminiMode === 'agent', title: 'Agent' },
              { key: 'optimizer', label: 'Optimizer', Icon: Settings, onClick: () => setActiveGeminiMode(activeGeminiMode === 'optimizer' ? null : 'optimizer'), active: activeGeminiMode === 'optimizer', title: 'Optimizer' }
            ].map(({ key, label, Icon, active, onClick, title }) => (
              <li key={key} className="w-full flex justify-center">
                {/* Locked until a key is active: dimmed, no hover pill, a tooltip
                    that says how to unlock. Colour and cursor only — the rail
                    already overflows at 1280x800, so no box may grow. */}
                <button
                  type="button"
                  data-testid={`nav-gemini-${key}`}
                  onClick={onClick}
                  disabled={!geminiActive}
                  aria-disabled={!geminiActive}
                  title={geminiActive ? title : 'Paste your Gemini key in the Gemini panel to unlock'}
                  className={`group flex flex-col items-center gap-1 w-full transition-colors ${
                    !geminiActive ? 'opacity-35 cursor-not-allowed text-neutral-500'
                      : active ? 'cursor-pointer text-violet-500'
                        : isDayMode ? 'cursor-pointer text-neutral-500 hover:text-black' : 'cursor-pointer text-neutral-500 hover:text-white'
                  }`}
                >
                  <span className={`p-2 rounded-xl transition-colors ${!geminiActive ? '' : active ? 'bg-violet-500/12 shadow-[0_0_12px_rgba(139,92,246,0.12)]' : 'group-hover:bg-white/5'}`}>
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="text-[8.5px] uppercase tracking-[0.12em] font-medium">{label}</span>
                </button>
              </li>
            ))}
          </ul>

        </nav>

        {/* Playback level of the loaded clip. There is a SEPARATE small opening
            under the rail in the artwork, so the meter leaves the rail's flow and
            is centred in that hole — which is also why the hairline that used to
            divide the two is gone. (The one above GEMINI stays: without it,
            LAB and GEMINI end up touching.) */}
        <div className="flex flex-col" style={cageBox(HOLES.meter, 6, 6)}>
          <AudioMeter isDayMode={isDayMode} source={meterSource} />
        </div>

        {/* ═══════════════ MAIN CONTENT ═══════════════ */}
        <div className="flex-1 flex flex-col gap-4 overflow-hidden relative">

          {/* PROJECTS MODAL */}
          {projectsOpen && (
            <div
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
              data-testid="projects-modal"
              onClick={() => setProjectsOpen(false)}
            >
              <div
                className={`w-full max-w-md mx-4 rounded-xl border p-5 space-y-3 shadow-2xl ${isDayMode ? 'bg-[#fcfbf9] border-violet-500/40 text-neutral-900' : 'bg-ink-900 border-violet-500/30 text-white'}`}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-extrabold tracking-[0.25em] text-violet-500 uppercase">Projects — Saved chains</span>
                  <button onClick={() => setProjectsOpen(false)} className="font-mono text-[11px] text-neutral-500 hover:text-violet-500 cursor-pointer">[CLOSE]</button>
                </div>
                {savedChains().length === 0 ? (
                  <p className={`font-mono text-[10px] leading-relaxed ${isDayMode ? 'text-neutral-500' : 'text-neutral-400'}`}>
                    No saved chains yet. Build one in the Lab (or by linking nodes on the
                    brain graph) and save it as a preset — it will appear here.
                  </p>
                ) : (
                  <ul className="space-y-2 mt-4 max-h-[60vh] overflow-y-auto pr-2">
                    {savedChains().map((c) => (
                      <li
                        key={`${c.name}|${c.savedAt}`}
                        className={`flex items-center justify-between p-3 rounded border cursor-pointer group ${isDayMode ? 'border-neutral-200 hover:border-violet-500 hover:bg-violet-500/5' : 'border-ink-700 hover:border-violet-500/50 hover:bg-violet-500/10'}`}
                        onClick={() => { setChainPresetToOpen((prev) => ({ name: c.name, seq: (prev?.seq ?? 0) + 1 })); openLab(); setProjectsOpen(false); }}
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-sm tracking-wide">{c.name}</span>
                          <span className="font-mono text-[9px] text-neutral-500">{new Date(c.savedAt).toLocaleString()} • {c.count} modules</span>
                        </div>
                        <div className={`p-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity ${isDayMode ? 'bg-neutral-200 text-neutral-700' : 'bg-ink-800 text-white'}`}>
                          <Play className="w-3 h-3" />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* autoSaveId bumped to -v2 with the narrower systems column: this group's
              layout is persisted, so a browser that already ran the app would have
              restored the old 74/26 split and the new default would never show. */}
          <PanelGroup direction="horizontal" autoSaveId="syntech-main-horiz-v2" className="flex-1 flex overflow-hidden">

            {/* LEFT & CENTER COLUMN */}
            <Panel defaultSize={80} minSize={30} className="flex flex-col overflow-hidden">
              <PanelGroup direction="vertical" autoSaveId="syntech-main-vert" className="flex flex-col">

                {/* TOP: Hero (brain graph / video) OR Lab OR Effect */}
                <Panel defaultSize={62} minSize={20}>
                  {/* the big rounded opening */}
                  <div
                    ref={heroRef}
                    className={`syn-hole relative rounded-2xl border ${isDayMode ? 'border-neutral-200 bg-white' : 'border-ink-700/60 bg-ink-900'} overflow-hidden flex flex-col${isHeroFullscreen ? ' syn-hero-fs' : ''}`}
                    style={heroStyle}
                    data-syn-cage-divider={cageDivider || undefined}
                  >
                    {/* the Lab, once opened, stays mounted for the session and is only
                        hidden (Home, an open effect, the Lab toggle) so its composition
                        (nodes, wiring, every effect's panel) survives navigation; hidden, its
                        INPUT is parked so the chain idles. It fills the opening exactly
                        (h-full), in fullscreen too. */}
                    {labMounted && (
                      /* hidden = kept laid out at full size but invisible and inert (NOT display:none):
                         the Lab's effect iframes would otherwise be resized to 0×0, and with heavy effects
                         (MediaPipe, three.js) that re-layout froze the whole renderer for minutes */
                      <div
                        className={labVisible ? 'w-full h-full min-h-0' : 'absolute inset-0 invisible pointer-events-none'}
                        style={labVisible ? undefined : { zIndex: -1 }}
                        aria-hidden={labVisible ? undefined : true}
                      >
                        <ChainLab
                          ref={labRef}
                          isDayMode={isDayMode}
                          visible={labVisible}
                          chain={graphChain}
                          onChainChange={setChainTo}
                          presetRequest={chainPresetToOpen}
                          initialSource={compSource}
                          onSourcePicked={onSourceFile}
                          audioEngineRef={labAudioRef}
                        />
                      </div>
                    )}
                    {openEffectId ? (
                      <EffectHost
                        ref={effectHostRef}
                        module={modules.find((m) => m.id === openEffectId) || currentModule}
                        iframeSrc={EFFECTS_REGISTRY[openEffectId]?.iframeSrc || ''}
                        cageDivider={cageDivider}
                        isDayMode={isDayMode}
                        onBack={handleEffectClose}
                      />
                    ) : labVisible ? null : (
                      <>
                        {/* background: the source if chosen (a photo sits in the
                            same box as the clip), else the brain graph */}
                        {compSource?.kind === 'image' ? (
                          <img
                            key={compSource.url}
                            src={compSource.url}
                            alt=""
                            draggable={false}
                            data-testid="hero-image"
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                        ) : compSource ? (
                          <video
                            key={compSource.url}
                            ref={heroVideoRef}
                            src={compSource.url}
                            autoPlay
                            muted
                            loop
                            playsInline
                            data-testid="hero-video"
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                        ) : (
                          <VfxCanvas
                            modules={modules}
                            activeModule={activeModule}
                            setActiveModule={setActiveModule}
                            onModuleOpen={handleModuleOpen}
                            signalSource={signalSource}
                            isDayMode={isDayMode}
                            isStreaming={true}
                            onChainLink={(from, to) => handleChainLink(from, to)}
                            chain={graphChain}
                          />
                        )}

                        {/* legibility gradient (off by day — see .syn-cage.syn-day) */}
                        <div className="hero-scrim absolute inset-0 pointer-events-none bg-gradient-to-br from-black/70 via-black/25 to-transparent" />

                        {/* wordmark — only over the brain graph: with a video or a photo in
                            INPUT the hero shows that source, and the big "VFX Syntech" goes */}
                        {!compSource && (
                          <HeroWordmark />
                        )}
                      </>
                    )}

                    {/* YouTube-style exit control: the top bar stays outside the fullscreen
                        element, so while fullscreen the way out lives inside the hero.
                        Bottom-right, translucent at rest, opaque on hover. */}
                    {isHeroFullscreen && (
                      <button
                        type="button"
                        title="Exit fullscreen (Esc)"
                        aria-label="Exit fullscreen"
                        data-testid="hero-fullscreen-exit"
                        onClick={toggleHeroFullscreen}
                        /* with the Lab on screen it sits at the bottom-right of the Lab's
                           image, clear of its parameter panel (290px) */
                        className={`absolute bottom-10 ${labVisible ? 'right-[304px]' : 'right-3'} z-50 w-10 h-10 flex items-center justify-center rounded-lg bg-black/55 text-white opacity-60 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer`}
                      >
                        <FullscreenIcon exit className="w-9 h-9" />
                      </button>
                    )}
                  </div>
                </Panel>

                <PanelResizeHandle className="h-4 flex items-center justify-center cursor-row-resize group relative z-10 shrink-0">
                  <div className={`w-12 h-[3px] rounded-full transition-colors ${isDayMode ? 'bg-neutral-300 group-hover:bg-violet-500' : 'bg-ink-700 group-hover:bg-violet-500'}`} />
                </PanelResizeHandle>

                {/* BOTTOM: Nodal Composition + AI Director */}
                <Panel defaultSize={38} minSize={15}>
                  <PanelGroup direction="horizontal" autoSaveId="syntech-bottom-horiz" className="flex">
                    <Panel defaultSize={55} minSize={20}>
                      <div className="syn-hole-host" style={cageBox(HOLES.nodes)}>
                      <NodalComposition
                        isDayMode={isDayMode}
                        effects={compEffects}
                        wires={comp.wires}
                        source={compSource ? { name: compSource.name, kind: compSource.kind } : null}
                        onConnect={connectWire}
                        onDisconnect={disconnectWire}
                        onAddEffect={addCompEffect}
                        onRemoveEffect={removeCompEffect}
                        onOpenLab={openLab}
                        onPickSource={pickSource}
                        isStreaming={isStreaming}
                      />
                      </div>
                    </Panel>

                    <PanelResizeHandle className="w-4 flex items-center justify-center cursor-col-resize group shrink-0">
                      <div className={`w-[3px] h-12 rounded-full transition-colors ${isDayMode ? 'bg-neutral-300 group-hover:bg-violet-500' : 'bg-ink-700 group-hover:bg-violet-500'}`} />
                    </PanelResizeHandle>

                    <Panel defaultSize={45} minSize={20}>
                      <div
                        className={`syn-hole ${isDayMode ? 'bg-white' : 'bg-ink-900'} flex flex-col relative overflow-hidden`}
                        style={geminiBleedBox()}
                      >
                        <AiDirector
                          isDayMode={isDayMode}
                          activeGeminiMode={activeGeminiMode}
                          status={geminiStatus}
                          error={geminiError}
                          errorMessage={geminiErrorMsg}
                          source={geminiSource}
                          onSubmitKey={submitGeminiKey}
                          onForgetKey={forgetGeminiKey}
                          onAiError={handleGeminiError}
                          surface={geminiSurface}
                          openEffectId={openEffectId}
                          labRef={labRef}
                          compSource={compSource}
                          graphChain={graphChain}
                          onUseChain={applyGeminiChain}
                          onOpenLab={openGeminiLab}
                          onPickMode={setActiveGeminiMode}
                          model={geminiModel}
                          modelWarning={geminiModelWarn}
                          onChoice={(c: GeminiChoice) => { setGeminiModel(c.model); setGeminiModelWarn(null); }}
                        />
                      </div>
                    </Panel>
                  </PanelGroup>
                </Panel>

              </PanelGroup>
            </Panel>

            <PanelResizeHandle className="w-4 flex items-center justify-center cursor-col-resize group shrink-0">
              <div className={`w-[3px] h-12 rounded-full transition-colors ${isDayMode ? 'bg-neutral-300 group-hover:bg-violet-500' : 'bg-ink-700 group-hover:bg-violet-500'}`} />
            </PanelResizeHandle>

            {/* RIGHT SIDEBAR: Effects Library */}
            {/* the systems column: narrower by direction (2026-07-29) — 26% → 20% */}
            <Panel defaultSize={20} minSize={14} maxSize={34}>
              <div
                className={`syn-hole rounded-2xl border flex flex-col overflow-hidden ${isDayMode ? 'border-neutral-200 bg-[#fbfaf7]' : 'border-ink-700/60 bg-ink-900'}`}
                style={cageBox(HOLES.sidebar)}
              >
                {/* Search box (positioned at the top) */}
                <div className={`px-4 py-3 border-b shrink-0 ${isDayMode ? 'border-neutral-200' : 'border-ink-700/50'}`}>
                  <div className={`w-full border rounded-lg p-2.5 flex items-center gap-2 ${isDayMode ? 'bg-[#fcfbf9] border-neutral-200' : 'bg-[#0e0e0e] border-ink-700/70'}`}>
                    <Search className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                    <input
                      data-testid="effect-search"
                      type="text"
                      value={systemSearch}
                      onChange={(e) => setSystemSearch(e.target.value)}
                      placeholder="Search systems..."
                      className={`w-full bg-transparent outline-none text-[10px] font-mono ${isDayMode ? 'text-neutral-900 placeholder:text-neutral-500' : 'text-white placeholder:text-neutral-600'}`}
                    />
                    {systemSearch && (
                      <button
                        type="button"
                        data-testid="effect-search-clear"
                        onClick={() => setSystemSearch('')}
                        className="text-neutral-500 hover:text-violet-500 text-xs leading-none shrink-0"
                        aria-label="Clear search"
                      >×</button>
                    )}
                  </div>
                </div>

                <div className="syn-systems-list flex-1 overflow-y-auto p-3.5 space-y-2 custom-scrollbar">
                  {(() => {
                    const q = systemSearch.trim().toLowerCase();
                    /* The column lists the effects A → Z by their visible name. `modules` itself keeps its
                       order (hubs, node graph and the "first module" fallbacks index into it), so only the
                       cards are sorted. */
                    const sorted = [...modules].sort((a, b) => a.name.localeCompare(b.name));
                    const shown = q ? sorted.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) : sorted;
                    if (!shown.length) return (
                      <div data-testid="effect-search-empty" className="text-[10px] font-mono text-neutral-500 text-center py-6">no systems match "{systemSearch}"</div>
                    );
                    return shown.map((module, idx) => {
                    const active = activeModule === module.id;
                    const meta = EFFECT_META[module.id];
                    return (
                      <div
                        key={module.id}
                        data-testid={`effect-card-${module.id}`}
                        onClick={() => handleModuleOpen(module.id)}
                        className={`h-20 p-2.5 rounded-lg border transition-all flex items-center justify-center relative overflow-hidden cursor-pointer ${
                          active
                            ? isDayMode ? 'border-violet-500/50 bg-violet-500/5 shadow-sm' : 'border-violet-500/45 bg-violet-500/[0.07] shadow-[0_0_10px_rgba(139,92,246,0.06)]'
                            : isDayMode ? 'border-neutral-200 bg-[#fbfaf7]' : 'border-ink-700/60 bg-ink-850'
                        }`}
                      >
                        <EffectCardArt id={module.id} name={module.name} isDayMode={isDayMode} />
                      </div>
                    );
                    });
                  })()}
                </div>

              </div>
            </Panel>
          </PanelGroup>
        </div>
      </div>
      {mcpOpen && <McpGuide onClose={() => setMcpOpen(false)} />}
    </div>
  );
}
