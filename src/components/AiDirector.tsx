import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Lock,
  Bot,
  Lightbulb,
  Settings,
  RefreshCw,
  Eye,
  EyeOff,
  Undo2,
  ChevronRight,
  Check,
  Send,
  ChevronDown,
  X,
} from 'lucide-react';
import type { ModuleId } from '../types';
import GeminiMark from './GeminiMark';
import './geminiPanel.css';
import { EFFECT_META } from './NodalComposition';
import { buildSegments, fmtCueTime } from '../lab/cues';
import {
  EFFORT_LABEL,
  GEMINI_MODEL_DEFAULT,
  KNOWN_MODELS,
  byStrength,
  INTENT_MAX,
  MAX_UPLOAD_BYTES,
  MODULE_IDS,
  PARAM_KEY_PATTERN,
  type AgentPlan,
  type AgentRequest,
  type AgentResult,
  type AiErrorKind,
  type ArtDirection,
  type ArtDirectorRequest,
  type ArtDirectorResult,
  type BeatGrid,
  type ChainState,
  type Cue,
  type CheckResult,
  type EffortT,
  type GeminiChoice,
  type LabHandle,
  type MediaPart,
  type ModelInfo,
  type ModelsResponse,
  type OptimizerRequest,
  type OptimizerResult,
  type ParamDesc,
  type LabPanels,
  type PlanUndo,
  type RunMeta,
  type SignalSummary,
  type SourceRef,
  type UploadResponse,
  UNKNOWN_MODEL_EFFORTS,
} from '../ai/contract';
import {
  AiError,
  aiPost,
  cachedUpload,
  forgetUpload,
  getStoredChoice,
  getStoredKey,
  isKeyText,
  listModels,
  storeChoice,
  isUnusableUpload,
  uploadSource,
  uploadVideoMime,
  type UploadMeta,
} from '../ai/client';
import { elementToJpeg, sampleVideoFrames } from '../ai/capture';
import { GEMINI_FLOOR_BELOW_SCROLL, HOLES } from '../cage/cage';

/* ═══════════════════════════════════════════════════════════════
   GEMINI — the panel (src/ai/contract.ts is the wire format).

   Locked until a key is active: the body is then the key form. Once
   active, a role is picked in the left rail (or on the ACTIVE card):

     ART DIRECTOR  watches the source (the whole clip with its music when
                   it can be uploaded, else frames; a photo; the Lab's
                   webcam) and proposes effect chains. "Use this chain"
                   wires it, opens the Lab, keeps the proposal as the ART
                   DIRECTION the Agent and the Optimizer work to (the card
                   reads 'In use') and hands over to the Agent tab — the
                   director's pipeline: creative mind, then operator.
     AGENT         Lab only. Hears and sees the source (the uploaded clip,
                   with its song), a SOURCE/OUTPUT frame pair, 4s of OUTPUT
                   with the music when audio is on, and 3s of live signals;
                   then sets the chain's effect controls — the real panel
                   controls of each effect iframe, its audio-reaction
                   controls included (there are no signal routes). Applied
                   at once; Undo puts back only the keys the plan touched.
     OPTIMIZER     Lab only. Records 4s of OUTPUT with the music, runs the
                   deterministic checks, and asks Gemini to judge the
                   result (with the director's optional request,
                   ai-opt-intent) — each issue may carry a fix (an
                   AgentPlan).

   Audio is OFF by default in the Lab, even for a music video: the Agent
   and the Optimizer switch the clip's own soundtrack on at Run (inside the
   click, so the browser lets the AudioContext start) and say so.

   A run is bound to the Lab handle it started on: if the Lab is closed or
   reopened meanwhile, the run stops ("The Lab changed — run again"). A
   result made on a Lab that has closed (or, for the Art Director, on
   another source) stays readable but dimmed, says so at its top, and its
   actions are off.

   ONE undo stack per Lab, shared by the Agent and the Optimizer: every
   applied Agent run and every applied fix is pushed on it, and Undo works
   last-in-first-out — a tab's Undo is on only while its newest entry is on
   top ("Undo the Optimizer's fixes first"), so reverting can never bring
   back a value another undo already took away. The Optimizer judges the
   newest Agent run still on that stack, and only while the chain order is
   the one the run was made for.

   An export owns the Lab (LabHandle.exporting): "Use this chain", Run,
   Apply and Undo are refused with one message until it is over, and a run
   that meets one stops before any upload or request.

   A run also belongs to the source it was started on (LabHandle.sourceKey):
   with another one in INPUT it stops ("The source changed — run again").

   Capture happens only on a button press, once, downscaled (D10). The
   three tabs stay mounted and are only hidden, so a result survives a
   trip to another mode (D11). Gemini's prose arrives in Italian; the
   chrome around it stays English, like the rest of the app (D9).
   ═══════════════════════════════════════════════════════════════ */

export type GeminiMode = 'art_director' | 'agent' | 'optimizer';
export type GeminiStatus = 'checking' | 'standby' | 'active' | 'invalid';
type Surface = 'home' | 'lab' | 'effect';

/** The shell's INPUT source, as the picked File described it. */
export interface CompSource {
  url: string;
  name: string;
  kind: 'video' | 'image';
  mime: string;
  size: number;
  lastModified: number;
  /** the picked File itself — disk-backed, so it is uploaded as is (streamed),
   *  never read back from the object URL into a second in-memory copy */
  file: File;
}

/** What the Optimizer is told about the Agent's last move — the Lab it was
 *  applied to (a reopened Lab starts from its own values) and the chain
 *  order it was made for (a new 'Use this chain' makes it another chain). */
interface LastAgentRun { intent: string; plan: AgentPlan; at: string; lab: LabHandle; order: ModuleId[] }

/** One applied plan on the shared undo stack (see the header). */
interface UndoEntry {
  id: number;
  role: 'agent' | 'optimizer';
  lab: LabHandle;
  undo: PlanUndo;
  /** which result card it came from (AgentOut.id / OptimizerOut.id) */
  outId: number;
  /** "the Agent's run of 09:47" / "fix 2" */
  label: string;
  /** Agent: the run, as the Optimizer is told about it */
  run?: LastAgentRun;
  /** Optimizer: the issue index whose fix it is */
  fix?: number;
  /** Agent: the chain before the run and its panels, when the run changed it (Undo puts them back) */
  chainFrom?: ModuleId[];
  panelsFrom?: LabPanels;
}
type NewUndoEntry = Omit<UndoEntry, 'id'>;

/** The stack and the panel-wide Lab facts every Lab tab reads. */
interface LabShared {
  stack: UndoEntry[];
  /** the stack as it is now (for a run, after its awaits) */
  latest: () => UndoEntry[];
  /** the Lab the newest Agent entry was pushed on (an Agent run there, all
   *  undone, reads 'undone', not 'no run yet') */
  agentLab: LabHandle | null;
  push: (entries: NewUndoEntry[]) => void;
  drop: (ids: number[]) => void;
  /** the Lab a Master export was seen running on (null: none seen) */
  exportLab: LabHandle | null;
  onExport: (lab: LabHandle) => void;
  /** source video URLs whose Clip audio could not start: no soundtrack */
  silentClips: ReadonlySet<string>;
  onSilentClip: (url: string) => void;
}

/** this Lab's entries, oldest first */
const labEntries = (stack: UndoEntry[], lab: LabHandle | null) => (lab ? stack.filter((e) => e.lab === lab) : []);
/** the newest Agent run still applied on this Lab */
const newestAgent = (stack: UndoEntry[], lab: LabHandle | null): UndoEntry | null =>
  [...labEntries(stack, lab)].reverse().find((e) => e.role === 'agent' && e.run) ?? null;
const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const clockOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

interface AiDirectorProps {
  isDayMode?: boolean;
  activeGeminiMode: GeminiMode | null;
  /** key validation state (App owns it): only 'active' unlocks the roles */
  status: GeminiStatus;
  /** why the last validation failed, as an AiErrorKind */
  error: string | null;
  /** the server's own words for it, when they say more than the kind (the
   *  Host guard's 403: which name to add to ALLOWED_HOSTS) */
  errorMessage?: string | null;
  /** where the active key lives */
  source: 'browser' | 'server' | null;
  /** validate (and, if Google accepts it, store) a pasted key */
  onSubmitKey: (key: string) => Promise<boolean>;
  onForgetKey: () => void;
  /** a role call failed in a way the shell must hear (invalid_key, no_key) */
  onAiError: (kind: AiErrorKind) => void;
  surface: Surface;
  openEffectId: ModuleId | null;
  labRef: React.RefObject<LabHandle | null>;
  compSource: CompSource | null;
  /** the wired chain, in order */
  graphChain: ModuleId[];
  /** Art Director proposal → wire it + open the Lab */
  onUseChain: (chain: ModuleId[]) => void;
  /** "Open in Lab" (carries an open standalone effect over as the chain) */
  onOpenLab: () => void;
  /** the ACTIVE card's role buttons — the same switch as the left rail */
  onPickMode: (mode: GeminiMode) => void;
  /** the model the server runs (/api/gemini/status; GEMINI_MODEL may override) */
  model?: string;
  /** the picker saved a new { model, effort } (already in localStorage) */
  onChoice?: (choice: GeminiChoice) => void;
  /** the key works but the chosen model does not: the card says so and opens the picker */
  modelWarning?: string | null;
}

/* ── copy ────────────────────────────────────────────────────── */

const KIND_TEXT: Record<AiErrorKind, string> = {
  no_key: 'No key yet: paste one to connect',
  invalid_key: 'Key rejected by Google',
  model_unavailable: `${GEMINI_MODEL_DEFAULT} is not available for this key`,
  quota: 'Free quota reached — try again later',
  too_large: 'Too large to send to Gemini',
  no_media: 'Nothing to show Gemini yet',
  bad_request: 'Gemini refused the request',
  upstream: 'Gemini is not answering — try again',
  network: 'Server not reachable',
  server_error: 'Server error — see the server log',
};
/** the copy for an error kind, naming the model the server really runs */
const kindText = (kind: AiErrorKind, model: string): string =>
  kind === 'model_unavailable' ? `${model} is not available for this key` : KIND_TEXT[kind];
const keyErrorText = (kind: string | null, model: string): string | null =>
  kind ? (kind in KIND_TEXT ? kindText(kind as AiErrorKind, model) : 'Key check failed') : null;

const MODE_TITLE: Record<GeminiMode, string> = { art_director: 'Art Director', agent: 'Agent', optimizer: 'Optimizer' };

const LAB_CHANGED = 'The Lab changed — run again';
const SOURCE_CHANGED = 'The source changed — run again';
/** true = the INPUT is no longer what a run was started on. A webcam that went off (a hidden Lab releases it) is not
 *  another source: the plan waits for it. */
const sourceMoved = (lab: LabHandle, from: string) => {
  const now = lab.sourceKey();
  return now !== from && !(from === 'webcam' && !now);
};
const CLIP_ON_NOTE = 'Clip audio switched on so Gemini can hear the music';
const SILENT_CLIP_NOTE = 'This clip has no soundtrack: Gemini gets the picture only. Start Track or Mic for music.';
const NO_TAP_NOTE = "This browser cannot play the clip's audio into the Lab (Chrome can): the effects' music reactions wait for Track or Mic.";
/** Clip audio taps the <video> through captureStream — Chromium only (Safari
 *  has none, Firefox only mozCaptureStream). Where it is missing, a failed
 *  Clip start says nothing about the clip, so it is never marked silent. */
const canTapClipAudio = () => typeof (HTMLMediaElement.prototype as { captureStream?: unknown }).captureStream === 'function';
const EXPORT_TEXT = 'Export running: stop it first';
const FORGOT_TEXT = 'Key removed. Clips already sent to Google expire there by themselves within 48 hours.';
const STALE_LAB_TEXT = 'Earlier run — on a Lab that has closed';
const UNDO_EXPORT_TEXT = 'Nothing was undone — a Master export is running; undo again after it';
const UNDO_LOADING_TEXT = 'Nothing was undone — an effect is still loading; undo again in a moment';
/** an Undo whose controls are (partly) gone: `some` = the rest of it was put back */
const undoLostText = (gone: ModuleId[], some: boolean) => {
  const why = gone.length ? `${gone.map(effectName).join(', ')} left the chain` : 'its controls are not there any more';
  return some ? `Undone, except what is gone: ${why}` : `Nothing left to undo: ${why}`;
};
/** ChainLab's applyPlan refusal while a Master export runs */
const isExportRefusal = (skipped: string[]) => skipped.some((s) => /master export/i.test(s));
const KEY_CHARS_TEXT = 'The key contains invalid characters — copy it again';
const RETENTION_TEXT = 'Google keeps uploaded clips ~48h; on a free key it may use what you send to improve its products.';

const effectName = (id: string) => (EFFECT_META as Record<string, { name: string } | undefined>)[id]?.name ?? id;
const chainLabel = (chain: string[]) => (chain.length ? chain.map(effectName).join(' → ') : 'empty chain');
const MB = 1024 * 1024;
// under 0.1 MB in KB: a 39 KB clip is not '0.0 MB'
const fmtMB = (bytes: number) =>
  bytes < MB / 10 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
const fmtNum = (v: number) => {
  const a = Math.abs(v);
  return String(Number(v.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2)));
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** One parameter key ('<ModuleId>.<effect key>', contract PARAM_KEY_PATTERN),
 *  as it opens a "key: reason" line from the server or the Lab. */
const KEY_LINE = new RegExp(`^(${PARAM_KEY_PATTERN}):\\s+(.+)$`);
/** Effects that move with the music: those whose panel has a reactive
 *  section (Reactive, Audio Reactive) — read from the chain table, so it
 *  holds for any of the ten. */
const reactiveEffects = (chain: ChainState) =>
  chain.order.filter((id) => chain.params.some((p) => p.key.startsWith(`${id}.`) && /reactive/i.test(p.hint)));
/** Effects that show nothing on a still picture: they draw time itself. */
const MOTION_EFFECTS: readonly ModuleId[] = ['time_machine'];
/** what a recording made now carries, in the words the Lab labels it with */
const audioWords = (mode: ChainState['audioMode']) => (mode === 'mic' ? 'with mic audio' : 'with music');

/** How a video source reaches Gemini whole: the upload's meta, or null when
 *  it can only be read as frames (too large, or a container Gemini refuses). */
function uploadMetaOf(src: CompSource | null): UploadMeta | null {
  if (!src || src.kind !== 'video' || src.size > MAX_UPLOAD_BYTES) return null;
  const mime = uploadVideoMime(src.name, src.mime);
  return mime ? { name: src.name, size: src.size, lastModified: src.lastModified, mime } : null;
}
/** why a video goes as frames only (call only when uploadMetaOf is null) */
const framesOnlyWhy = (src: CompSource) =>
  src.size > MAX_UPLOAD_BYTES ? 'clip too large to upload' : 'this video format cannot be uploaded whole';

/** The upload Gemini reads the source from: the cached one, or a new one.
 *  The picked File is the body (streamed from disk, no copy). */
async function uploadOnce(src: CompSource, meta: UploadMeta, step: (l: string) => void): Promise<UploadResponse> {
  const hit = await cachedUpload(meta);
  if (hit) return hit;
  step(`Uploading clip ${fmtMB(src.size)} (once, reused for ~48h)…`);
  return uploadSource(src.file, meta);
}

/* ── shared look (the panel's existing class strings, D12) ───── */

const ink = (day?: boolean) => ({
  card: `p-3 rounded-xl border ${day ? 'bg-white border-[#8b5cf6]/20' : 'bg-[#8b5cf6]/10 border-[#8b5cf6]/40'} flex flex-col gap-2`,
  // the same card, chosen: the Art Director proposal that is the direction
  cardOn: `p-3 rounded-xl border ${day ? 'bg-white border-[#8b5cf6]' : 'bg-[#8b5cf6]/10 border-[#8b5cf6]'} flex flex-col gap-2`,
  label: `font-mono text-[9px] uppercase tracking-widest ${day ? 'text-neutral-500' : 'text-neutral-400'}`,
  head: 'font-mono text-[10px] font-bold tracking-widest uppercase text-[#8b5cf6]',
  text: `font-mono text-[10px] leading-relaxed ${day ? 'text-neutral-700' : 'text-neutral-300'}`,
  sub: `font-mono text-[9px] leading-snug ${day ? 'text-neutral-500' : 'text-neutral-400'}`,
  // the systems search box (App.tsx) — the app's one input style
  box: `syn-glass-field w-full min-w-0 border rounded-lg p-2.5 flex items-center gap-2 ${day ? 'bg-[#fcfbf9] border-neutral-200' : 'bg-[#0e0e0e] border-ink-700/70'}`,
  input: `w-full min-w-0 bg-transparent outline-none text-[10px] font-mono ${day ? 'text-neutral-900 placeholder:text-neutral-500' : 'text-white placeholder:text-neutral-600'}`,
  // the panel's violet submit button
  primary: `px-3 py-2 shrink-0 bg-[#8b5cf6] text-white font-extrabold text-[10px] tracking-wider uppercase rounded-md flex items-center justify-center gap-1.5 transition-colors ${day ? 'hover:bg-[#8b5cf6]/90' : 'hover:bg-[#8b5cf6]/80'} cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed`,
  // the panel's outline button ("Apply All Suggestions")
  secondary: `px-2 py-1 bg-[#8b5cf6]/10 text-[#8b5cf6] border ${day ? 'border-[#8b5cf6]/40' : 'border-[#8b5cf6]/30'} hover:bg-[#8b5cf6]/20 font-extrabold text-[9px] tracking-wider uppercase rounded-md transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`,
  link: `font-mono text-[9px] uppercase tracking-widest ${day ? 'text-neutral-500' : 'text-neutral-400'} hover:text-[#8b5cf6] cursor-pointer`,
  // amber: bright amber-400 by night; by day the deep stop index.css uses for
  // the hero gradient on cream (#a16207) — amber-400 is ~1.6:1 there
  amberInk: day ? 'text-[#a16207]' : 'text-amber-400',
  amber: `font-mono text-[9px] leading-snug ${day ? 'text-[#a16207]' : 'text-amber-400'}`,
  // red like the amber: red-400 by night; by day the deep stop (#b91c1c,
  // red-700) — red-400 is ~2.6:1 on the cream panel
  redInk: day ? 'text-red-700' : 'text-red-400',
  error: `font-mono text-[9px] leading-snug ${day ? 'text-red-700' : 'text-red-400'}`,
  // pills: the node panel's ACTIVE / STANDBY, plus the amber/red the Lab uses
  pillBase: 'inline-flex items-center gap-1 text-[8px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded',
  green: day ? 'bg-green-500/10 text-green-700 border border-green-500/30' : 'bg-green-500/10 text-green-400 border border-green-500/40',
  grey: day ? 'bg-neutral-500/10 text-neutral-600 border border-neutral-500/30' : 'bg-neutral-500/10 text-neutral-400 border border-neutral-500/40',
  amberPill: day ? 'bg-amber-400/15 text-[#a16207] border border-[#a16207]/40' : 'bg-amber-400/15 text-amber-400 border border-amber-400/40',
  redPill: day ? 'bg-red-400/10 text-red-700 border border-red-700/40' : 'bg-red-400/10 text-red-400 border border-red-400/40',
});
type Ink = ReturnType<typeof ink>;

/* ── one-shot helpers (button press only — D10) ──────────────── */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The photo could not be read'));
    img.src = src;
  });
}

/** A video URL's duration from its metadata alone — a detached element, so
 *  the hero (which AudioMeter taps) is never touched. */
function probeDuration(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    let done = false;
    const finish = (d?: number) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onerror = null;
      v.removeAttribute('src');
      v.load();
      resolve(d && Number.isFinite(d) ? Math.round(d * 10) / 10 : undefined);
    };
    const timer = window.setTimeout(() => finish(), 5000);
    v.onloadedmetadata = () => finish(v.duration);
    v.onerror = () => finish();
    v.src = url;
  });
}

/** Mean luma (0..1) of a JPEG MediaPart, read from a 16×16 downscale. */
async function meanLuma(part: MediaPart | null): Promise<number | null> {
  if (!part) return null;
  try {
    const img = await loadImage(`data:${part.mimeType};base64,${part.data}`);
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 16, 16);
    const d = ctx.getImageData(0, 0, 16, 16).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (255 * (d.length / 4));
  } catch {
    return null;
  }
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * The Lab plays a video with no audio on (its default, even for a music
 * video): switch the clip's own soundtrack on, so Gemini hears the song.
 * MUST run inside the click, before the run's first await — only then does
 * the browser let the AudioContext start. Null when there is nothing to do;
 * the promise says whether audio is on now (false: the clip has none).
 */
function autoClipAudio(lab: LabHandle): Promise<boolean> | null {
  try {
    if (lab.sourceKind() !== 'video' || lab.chainState().audioActive) return null;
    return lab.startClipAudio().catch(() => false);
  } catch {
    return null;
  }
}

/** The Optimizer's deterministic checks, computed before Gemini is asked:
 *  facts the Lab knows for certain, so the model judges the look and not
 *  whether a frame rate is low. `chain` is read BEFORE the recording (which
 *  itself slows the engine). One rule for audio, everywhere: an effect's
 *  music reaction while audio is off is WAITING for music, not broken — only
 *  a motion-based effect on a provably still source (a photo) is flagged. */
function computeChecks(chain: ChainState, signals: SignalSummary, luma: number | null, sourceLuma: number | null): CheckResult[] {
  const audioOn = chain.audioActive || signals.audio.active;
  const reactive = reactiveEffects(chain).map(effectName);
  const still = chain.sourceKind === 'image';
  const motionFx = chain.order.filter((id) => MOTION_EFFECTS.includes(id)).map(effectName);
  const fps = Math.round(chain.fps);
  const res = Math.round(chain.resScale * 100);
  // the Lab renders capped at fpsCap (frame budget, 30): a healthy chain reads ~29-31, so 3 fps of slack
  const cap = chain.fpsCap && chain.fpsCap > 0 ? chain.fpsCap : 30;
  const perfOk = chain.fps >= cap - 3 && chain.resScale >= 1;
  const reactWords = reactive.length ? `${plural(reactive.length, 'reactive effect')} (${reactive.join(', ')})` : 'no reactive effect in the chain';
  return [
    {
      id: 'performance',
      ok: perfOk,
      detail: `${fps} fps${chain.resScale < 1 ? ` at ${res}% render resolution` : ''}${perfOk ? '' : chain.resScale < 1 ? ' — adaptive resolution is cutting detail' : ` — below the Lab's ${cap} fps`}`,
    },
    {
      id: 'music',
      ok: true, // informational: audio off is the Lab's default, not an error
      detail: audioOn
        ? `music on (${signals.audio.mode}), ${reactWords}`
        : reactive.length
          ? `${reactWords} waiting for music — audio is off; they move once ${chain.sourceKind === 'video' ? 'Clip, Track' : 'Track'} or Mic is on`
          : `no music on, ${reactWords}`,
    },
    {
      id: 'still_source',
      ok: !(still && motionFx.length),
      detail: still
        ? motionFx.length
          ? `${motionFx.join(', ')} on a still photo — it draws motion through time and shows almost nothing`
          : 'still photo, no motion-based effect'
        : `${chain.sourceKind === 'none' ? 'no' : 'a moving'} source${motionFx.length ? ` for ${motionFx.join(', ')}` : ''}`,
    },
    {
      id: 'person_mask',
      ok: chain.maskState === null || chain.maskState === 'ready',
      detail: chain.maskState === null ? 'no person-mask state reported by the Lab' : `person mask is ${chain.maskState}`,
    },
    exposureCheck(luma, sourceLuma),
  ];
}

/** Whether the CHAIN crushed or blew the picture: the output's mean luma
 *  against the source's at the same instant. A night or club video whose
 *  source is already ~0.03 is the footage, not a fault — it is flagged only
 *  when the output is well below (or above) what came in. Without a source
 *  frame, the fixed thresholds alone. */
function exposureCheck(out: number | null, src: number | null): CheckResult {
  if (out === null) return { id: 'output_exposure', ok: false, detail: 'the output frame could not be read' };
  const dark = out <= 0.04 && (src === null || out < 0.5 * src);
  const blown = out >= 0.92 && (src === null || 1 - out < 0.5 * (1 - src));
  const extreme = out <= 0.04 || out >= 0.92;
  const vs = src === null ? '' : ` vs source ${src.toFixed(2)}`;
  return {
    id: 'output_exposure',
    ok: !dark && !blown,
    detail: `output mean luma ${out.toFixed(2)}${vs}${dark ? ' — almost black' : blown ? ' — blown out' : extreme ? ' — like the source' : ''}`,
  };
}

interface ChangeRow { key: string; label: string; from: string; to: string }

/** "BOKEH · Radius" for 'bokeh.knob:radius', from the chain table it was made
 *  for; with the panel section too ("PAINTING · Oil · DEPTH") when the same
 *  label appears twice in that effect. */
const paramName = (key: string, desc: Map<string, ParamDesc>) => {
  const node = key.split('.')[0];
  const p = desc.get(key);
  if (!p && !(node in EFFECT_META)) return key;
  const label = p?.label ?? key.slice(node.length + 1);
  const twin = !!p && [...desc.values()].some((q) => q !== p && q.key.startsWith(`${node}.`) && q.label === p.label);
  return `${effectName(node)} · ${twin && p.hint ? `${p.hint} · ` : ''}${label}`;
};
const descOf = (chain: ChainState | null) => new Map((chain?.params ?? []).map((p) => [p.key, p]));

/** A value as its control reads it: on/off, an enum's option, a number with
 *  the digits its step needs (a 0..0.02 threshold is not '0'). */
function fmtValue(d: ParamDesc | undefined, v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '?';
  if (d?.type === 'boolean') return v >= 0.5 ? 'on' : 'off';
  if (d?.type === 'enum' && d.options?.[Math.round(v)] !== undefined) return d.options[Math.round(v)];
  if (d && d.step > 0 && d.step < 0.01) {
    const dec = Math.min(6, (String(d.step).split('.')[1] ?? '').length || 4);
    return String(Number(v.toFixed(dec)));
  }
  return fmtNum(v);
}

/** What a plan changes, against the chain it was made for. (Routes are
 *  legacy: the server always sends none; a plan from an older server still
 *  shows its routes.) */
function describePlan(before: ChainState | null, plan: AgentPlan): ChangeRow[] {
  const desc = descOf(before);
  const rows: ChangeRow[] = [];
  for (const p of plan.params ?? []) {
    const d = desc.get(p.key);
    rows.push({ key: p.key, label: paramName(p.key, desc), from: fmtValue(d, d?.value), to: fmtValue(d, p.value) });
  }
  for (const r of plan.routes ?? []) {
    const cur = desc.get(r.key)?.route ?? null;
    rows.push({
      key: `~${r.key}`,
      label: `${paramName(r.key, desc)} ~`,
      from: cur ? `${cur.source} ${fmtNum(cur.amount)}` : 'no route',
      to: r.source === 'off' ? 'off' : `${r.source} ${fmtNum(r.amount)}`,
    });
  }
  return rows;
}

/** The server's `adjusted` lines ("key: note"), put on the rows they belong
 *  to — the ChangeRow keys (`~key` for a legacy route note, which starts
 *  with "route depth"). `prefix` picks one fix's lines ("fix 2 · "). A line
 *  no row claims comes back in `rest`. */
function notesByRow(lines: string[] | undefined, prefix = ''): { byRow: Map<string, string>; rest: string[] } {
  const byRow = new Map<string, string>();
  const rest: string[] = [];
  for (const line of lines ?? []) {
    if (typeof line !== 'string' || (prefix && !line.startsWith(prefix))) continue;
    const text = line.slice(prefix.length);
    const m = KEY_LINE.exec(text);
    if (!m) { rest.push(text); continue; }
    const [, key, note] = m;
    const route = /^route depth\b/i.test(note);
    byRow.set(route ? `~${key}` : key, route ? note.replace(/^route depth:?\s*/i, '') : note);
  }
  return { byRow, rest };
}

/** A plan's rows, "label: from → to", each with the validator's note when it
 *  changed what Gemini asked (a floor, a depth cap) — on the row itself, so
 *  the same change is never listed as both done and not done. */
function ChangeList({ k, rows, notes, extra = [], struck, testid }: { k: Ink; rows: ChangeRow[]; notes: Map<string, string>; extra?: string[]; struck?: boolean; testid?: string }) {
  if (!rows.length && !extra.length) return null;
  const claimed = new Set(rows.map((r) => r.key));
  const orphans = [...notes].filter(([key]) => !claimed.has(key));
  return (
    <ul data-testid={testid} className="flex flex-col gap-0.5">
      {rows.map((r) => {
        const note = notes.get(r.key);
        return (
          <li key={r.key} title={r.key.replace(/^~/, '')} className={`${k.sub} ${struck ? 'line-through opacity-60' : ''}`}>
            {r.label}: {r.from} <span className="text-[#8b5cf6]">→</span> <b>{r.to}</b>
            {note && <span data-adjusted className={k.amberInk}> · {note}</span>}
          </li>
        );
      })}
      {orphans.map(([key, note]) => (
        <li key={`adj-${key}`} title={key.replace(/^~/, '')} className={`${k.sub} ${struck ? 'line-through opacity-60' : ''}`}>
          {key.replace(/^~/, '')} <span className={k.amberInk}>· {note}</span>
        </li>
      ))}
      {extra.map((line, i) => (
        <li key={`extra-${i}`} className={`${k.sub} ${k.amberInk} ${struck ? 'line-through opacity-60' : ''}`}>{line}</li>
      ))}
    </ul>
  );
}

/* The validator's / the Lab's refusal reasons, in the director's words:
   'carrier' and 'enum' are code words. The key stays in a tooltip. */
const REFUSAL_WORDS: [RegExp, string][] = [
  [/^protected\b.*$/i, 'locked — Gemini never touches it'],
  [/^carrier — .*$/i, "the effect's own music response: only how deep it moves can change"],
  [/^carrier route cannot be switched off$/i, "the effect's own music response cannot be switched off"],
  [/^carrier route stays on (\w+)$/i, "the effect's own music response stays on $1"],
  [/^enum parameters are never routed$/i, 'a mode switch cannot follow a signal'],
  [/^not routable$/i, 'cannot follow a signal'],
  [/^not a control of this chain$/i, 'not a control of this chain'],
  [/^signal routes no longer exist.*$/i, "no signal routes in the Lab — Gemini should set the effect's own reactive controls"],
];
function plainRefusal(text: string, desc: Map<string, ParamDesc>): { text: string; key: string | null } {
  const m = /^((?:fix \d+ · )?)(.*)$/.exec(text);
  const k = m ? KEY_LINE.exec(m[2]) ?? new RegExp(`^(${PARAM_KEY_PATTERN})$`).exec(m[2]) : null;
  if (!m || !k) return { text, key: null };
  const [, pre] = m;
  const [, key, raw = ''] = k;
  let reason = raw.trim();
  for (const [re, plain] of REFUSAL_WORDS) {
    if (re.test(reason)) { reason = reason.replace(re, plain); break; }
  }
  return { text: `${pre}${paramName(key, desc)}${reason ? `: ${reason}` : ''}`, key };
}

function NotApplied({ k, items, chain, testid }: { k: Ink; items: string[]; chain: ChainState | null; testid?: string }) {
  if (!items.length) return null;
  const desc = descOf(chain);
  return (
    <div data-testid={testid} className="flex flex-col gap-0.5 opacity-70">
      <span className={k.label}>Not applied:</span>
      <ul className="flex flex-col gap-0.5">
        {items.map((d, i) => {
          const r = plainRefusal(d, desc);
          return <li key={i} title={r.key ?? undefined} className={k.sub}>{r.text}</li>;
        })}
      </ul>
    </div>
  );
}

/* ── busy state: one request per tab, with an elapsed counter ── */

function useBusy() {
  const [label, setLabel] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const t0 = useRef(0);
  const running = useRef(false);
  const busy = label !== null;
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => setElapsed(Math.floor((performance.now() - t0.current) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [busy]);
  return {
    busy,
    label,
    elapsed,
    /** false when a request is already running in this tab */
    start(l: string): boolean {
      if (running.current) return false;
      running.current = true;
      t0.current = performance.now();
      setElapsed(0);
      setLabel(l);
      return true;
    },
    step: (l: string) => setLabel(l),
    stop() {
      running.current = false;
      setLabel(null);
    },
  };
}

function BusyLine({ label, elapsed }: { label: string | null; elapsed: number }) {
  if (label === null) return null;
  return (
    <span className="flex items-center gap-2 font-mono text-[10px] text-[#8b5cf6]/80">
      <RefreshCw className="w-3 h-3 animate-spin shrink-0" /> {label} <span className="opacity-70">{elapsed}s</span>
    </span>
  );
}

/** Brings `el` into view inside its own tab's scroll box, block 'nearest'.
 *  Not Element.scrollIntoView: that also scrolls every overflow-hidden
 *  ancestor, and the cage's openings are exactly that — the layout would
 *  shift. Only the panel's own scroller ([data-ai-scroll]) moves. */
function reveal(el: HTMLElement | null): void {
  const box = el?.closest<HTMLElement>('[data-ai-scroll]');
  if (!el || !box) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop -= b.top - r.top;
  else if (r.bottom > b.bottom) box.scrollTop += Math.min(r.bottom - b.bottom, r.top - b.top);
}
/** a ref revealed each time `dep` changes to something truthy */
function useReveal(dep: unknown, on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (on && dep) reveal(ref.current);
  }, [dep]); // eslint-disable-line
  return ref;
}

/** The tab's scroll box, put back on its action row whenever `key` (the Lab
 *  handle, the source) changes to another real value while the tab is on
 *  screen: a result from before must not open scrolled to its middle, with
 *  the Run row and the context out of view. */
function useScrollReset(key: unknown, visible: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef<unknown>(null);
  useEffect(() => {
    if (!visible || key === null || key === undefined) return;
    if (seen.current !== null && seen.current !== key && box.current) box.current.scrollTop = 0;
    seen.current = key;
  }, [key, visible]);
  return box;
}

/* ═══════════════════════════════════════════════════════════════ */

export default function AiDirector(props: AiDirectorProps) {
  const { isDayMode, activeGeminiMode, status, error, source, onSubmitKey, onForgetKey, onAiError, onPickMode } = props;
  const model = props.model || GEMINI_MODEL_DEFAULT;
  const k = ink(isDayMode);
  const active = status === 'active';
  const mode = active ? activeGeminiMode : null;
  const panelInk = isDayMode ? 'bg-[#fbfaf7]' : 'bg-ink-900';
  // the Art Director proposal chosen with "Use this chain": the brief the
  // Agent executes and the Optimizer judges against (the typed intent still
  // wins where they disagree)
  const [direction, setDirection] = useState<ArtDirection | null>(null);
  // the source that proposal was a read of: its music read (energy, tempo,
  // '0:42 drop') belongs to that clip only. On another picked file the look
  // still goes out, the music read does not, and the line says where it is from.
  const [directionFrom, setDirectionFrom] = useState<SourceId | null>(null);
  const pickedId = props.compSource ? `${props.compSource.name}|${props.compSource.size}|${props.compSource.lastModified}` : null;
  const directionStale = !!direction && !!directionFrom && directionFrom.id.includes('|') && directionFrom.id !== pickedId;
  const sentDirection = direction && directionStale ? { ...direction, music: null } : direction;

  // ONE undo stack for the Agent and the Optimizer (see the header). Kept
  // here, above the tabs, so each tab knows what the other applied — and the
  // Optimizer knows which Agent run is still in effect (D11).
  const [undoState, setUndoState] = useState<{ stack: UndoEntry[]; agentLab: LabHandle | null }>({ stack: [], agentLab: null });
  const undoSeq = useRef(0);
  const push = (entries: NewUndoEntry[]) => {
    if (!entries.length) return;
    const lab = entries[entries.length - 1].lab;
    const added = entries.map((e) => ({ ...e, id: ++undoSeq.current }));
    const agent = added.some((e) => e.role === 'agent');
    // entries of a Lab that has closed are dead: its engine is gone
    setUndoState((prev) => ({
      stack: [...prev.stack.filter((e) => e.lab === lab), ...added],
      agentLab: agent ? lab : prev.agentLab,
    }));
  };
  const drop = (ids: number[]) => {
    if (!ids.length) return;
    setUndoState((prev) => ({ ...prev, stack: prev.stack.filter((e) => !ids.includes(e.id)) }));
  };

  // the Lab an export was seen running on, until that export is over (or the Lab closes)
  const [exportLab, setExportLab] = useState<LabHandle | null>(null);
  const { labRef } = props;
  useEffect(() => {
    if (!exportLab) return;
    const timer = window.setInterval(() => { if (labRef.current !== exportLab || !exportLab.exporting()) setExportLab(null); }, 500);
    return () => window.clearInterval(timer);
  }, [exportLab, labRef]);

  // source videos whose Clip audio would not start: they have no soundtrack
  const [silentClips, setSilentClips] = useState<ReadonlySet<string>>(() => new Set());
  const onSilentClip = (url: string) => setSilentClips((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));

  // the newest stack, for a run that reads it after its awaits
  const stackRef = useRef<UndoEntry[]>(undoState.stack);
  stackRef.current = undoState.stack;
  const labShared: LabShared = {
    stack: undoState.stack,
    latest: () => stackRef.current,
    agentLab: undoState.agentLab,
    push,
    drop,
    exportLab,
    onExport: setExportLab,
    silentClips,
    onSilentClip,
  };

  /** an error for the tab's inline line; tells the shell when the key died */
  const reportError = (e: unknown): string => {
    if (e instanceof AiError) {
      if (e.kind === 'invalid_key' || e.kind === 'no_key') onAiError(e.kind);
      if (e.kind === 'quota' && /has no free quota for this key/i.test(e.message)) window.dispatchEvent(new Event(MODELS_REFRESH_EVENT));
      return e.message && e.message !== e.kind ? e.message : kindText(e.kind, model);
    }
    return e instanceof Error && e.message ? e.message : 'Something went wrong';
  };

  // "Forget key": said once, wherever the panel lands (the key form, or the card again with a server key)
  const [forgot, setForgot] = useState(false);
  const forget = () => { setForgot(true); onForgetKey(); };
  const submitKey = (key: string) => { setForgot(false); return onSubmitKey(key); };

  const shared = {
    ...props, k, reportError, desk: labShared,
    direction: sentDirection,
    directionFrom: directionStale ? directionFrom!.name : null,
    onClearDirection: () => { setDirection(null); setDirectionFrom(null); },
  };

  return (
    <div className={`syn-gemini-panel flex-1 flex flex-col h-full w-full overflow-hidden ${panelInk}`} data-theme={isDayMode ? 'day' : 'night'}>
      {/* Header */}
      <div
        className="flex items-center justify-between shrink-0"
        style={{
          paddingBottom: 'calc(0.5rem + 1px)', // keeps the 1px the removed divider took
          // the panel has no border now (its 1px is folded into the +2px) and bleeds under the frame: the bleed vars give the space back
          paddingTop: `calc(0.875rem + ${((HOLES.nodes.y - HOLES.gemini.y) * 100).toFixed(4)}vh + 2px)`,
          paddingLeft: 'calc(1rem + var(--gem-bleed-l, 0px))',
          paddingRight: 'calc(1rem + var(--gem-bleed-r, 0px))',
        }}
      >
        <div className="syn-gemini-brand flex items-center gap-1 px-2 py-1">
          <div className="flex items-center justify-center shrink-0">
            {mode === 'art_director' ? <Lightbulb className="w-3 h-3 text-[#8b5cf6]" /> :
             mode === 'agent' ? <Bot className="w-3 h-3 text-[#8b5cf6]" /> :
             mode === 'optimizer' ? <Settings className="w-3 h-3 text-[#8b5cf6]" /> :
             <GeminiMark className="w-3 h-3" />}
          </div>
          <h2 className="syn-gemini-title">
            {mode ? MODE_TITLE[mode] : 'Gemini'}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {/* The node panel's pills, day and night: green only when the key is
              really live; grey STANDBY for no key, checking, or rejected. */}
          {active ? (
            <span data-testid="ai-status" className={`flex items-center gap-1 text-[8px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded ${k.green}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 shadow-[0_0_8px_#22c55e]" /> Active
            </span>
          ) : (
            <span data-testid="ai-status" className={`flex items-center gap-1 text-[8px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded ${k.grey}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${isDayMode ? 'bg-neutral-500/70' : 'bg-neutral-400/80'}`} /> Standby
            </span>
          )}
        </div>
      </div>

      {!active && <KeyForm k={k} status={status} error={error} errorMessage={props.errorMessage ?? null} model={model} onSubmitKey={submitKey} note={forgot ? FORGOT_TEXT : null} />}

      {active && !mode && <ActiveCard k={k} isDay={!!isDayMode} model={model} warning={props.modelWarning ?? null} source={source} note={forgot ? FORGOT_TEXT : null} onForgetKey={forget} onChoice={props.onChoice} />}

      {/* the three roles: always mounted, only hidden (D11) */}
      <ArtDirectorTab {...shared} visible={mode === 'art_director'} onChooseDirection={(d, from) => { setDirection(d); setDirectionFrom(from); }} />
      <AgentTab {...shared} visible={mode === 'agent'} />
      <OptimizerTab {...shared} visible={mode === 'optimizer'} />
    </div>
  );
}

type TabProps = AiDirectorProps & {
  k: Ink;
  reportError: (e: unknown) => string;
  visible: boolean;
  direction: ArtDirection | null;
  /** the old source's name when the direction was read from another file */
  directionFrom: string | null;
  onClearDirection: () => void;
  /** the shared undo stack, the export flag, the silent clips */
  desk: LabShared;
};

const ROLE_INTRO: Record<GeminiMode, string> = {
  art_director: 'I analyze your footage frame by frame and suggest the best effects to apply.',
  agent: 'I apply the effects requested by the user or by Gemini Art Director.',
  optimizer: 'I optimize all parameters, correcting any errors or bugs before export.',
};

interface RoleTurn { prompt: string; reply: string | null; failed?: boolean; /** an extra bubble of the role before the reply (Art Director: what it sees) */ lead?: string }
interface RoleContext { source: string | null; lab: LabHandle | null; prompt: string; reply: string }

function useRoleChat(role: GeminiMode, error: string | null) {
  const storageKey = `syntech.gemini.chat.${role}`;
  const [turns, setTurns] = useState<RoleTurn[]>(() => {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(value)
        ? value.filter((turn): turn is RoleTurn => typeof turn?.prompt === 'string' && typeof turn?.reply === 'string' && (turn.lead === undefined || typeof turn.lead === 'string')).slice(-30)
        : [];
    } catch { return []; }
  });
  const pending = useRef<Omit<RoleContext, 'reply'> | null>(null);
  const last = useRef<RoleContext | null>(null);

  function finish(reply: string, failed = false, lead?: string) {
    if (!pending.current) return;
    if (!failed) last.current = { ...pending.current, reply };
    pending.current = null;
    setTurns((previous) => previous.map((turn, index) =>
      index === previous.length - 1 ? { ...turn, reply, failed, ...(lead ? { lead } : {}) } : turn));
  }

  useEffect(() => {
    if (error) finish(error, true);
  }, [error]); // error belongs to the currently pending request

  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(turns.filter((turn) => turn.reply !== null))); } catch { /* storage unavailable */ }
  }, [storageKey, turns]);

  function begin(intent: string, fallback: string, source: string | null, lab: LabHandle | null): string | undefined {
    const request = intent.trim();
    const prompt = request || fallback;
    const previous = last.current;
    pending.current = { source, lab, prompt };
    setTurns((history) => [...history.slice(-29), { prompt, reply: null }]);

    if (!request || !source || previous?.source !== source || previous.lab !== lab) return request || undefined;
    const history = `

Earlier request: ${previous.prompt.slice(0, 400)}
Earlier response: ${previous.reply.slice(0, 700)}`;
    return request + history.slice(0, INTENT_MAX - request.length);
  }

  return { turns, begin, finish };
}

function ChatSend({ testid, disabled }: { testid: string; disabled: boolean }) {
  return (
    <button type="submit" data-testid={testid} disabled={disabled}
      className="syn-gemini-role-action" aria-label="Send message" title="Send message">
      <Send size={15} aria-hidden="true" />
    </button>
  );
}

function RoleChat({ role, visible, turns, boxRef, composer, detail, children }: {
  role: GeminiMode;
  visible: boolean;
  turns: RoleTurn[];
  boxRef: React.Ref<HTMLDivElement>;
  composer: React.ReactNode;
  detail: React.ReactNode;
  children: React.ReactNode;
}) {
  const detailedTurn = turns.reduce((last, turn, index) => turn.reply && !turn.failed ? index : last, -1);
  const latestPrompt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prompt = latestPrompt.current;
    const transcript = prompt?.closest<HTMLElement>('[data-ai-scroll]');
    if (!visible || !prompt || !transcript) return;
    // Start the conversation at the newest exchange, before any result cards.
    transcript.scrollTop += prompt.getBoundingClientRect().top - transcript.getBoundingClientRect().top - 8;
  }, [turns, visible]);

  return (
    <div className={visible ? 'syn-gemini-chat' : 'hidden'} data-role={role}>
      <div ref={boxRef} data-ai-scroll className="syn-gemini-transcript custom-scrollbar">
        <div className="syn-gemini-message">
          <span className="syn-gemini-speaker">{MODE_TITLE[role]}</span>
          <p>{ROLE_INTRO[role]}</p>
        </div>
        <div className="syn-gemini-turns" aria-live={visible ? 'polite' : 'off'} aria-relevant="additions text">
          {turns.map((turn, index) => (
            <React.Fragment key={index}>
              <div className="syn-gemini-message syn-gemini-message-user" ref={index === turns.length - 1 ? latestPrompt : undefined}>
                <span className="sr-only">You</span>
                <p>{turn.prompt}</p>
              </div>
              {turn.lead && (
                <div className="syn-gemini-message" data-testid="ai-ad-lead">
                  <span className="syn-gemini-speaker">{MODE_TITLE[role]}</span>
                  <p>{turn.lead}</p>
                </div>
              )}
              {turn.reply && (
                <div className="syn-gemini-message" data-failed={turn.failed || undefined}>
                  <span className="syn-gemini-speaker">{MODE_TITLE[role]}</span>
                  <p>{turn.reply}</p>
                </div>
              )}
              {index === detailedTurn && detail}
            </React.Fragment>
          ))}
        </div>
        {children}
      </div>
      {composer}
    </div>
  );
}

/* ── the key form (any status but 'active') ──────────────────── */

function KeyForm({ k, status, error, errorMessage, model, onSubmitKey, note }: { k: Ink; status: GeminiStatus; error: string | null; errorMessage: string | null; model: string; onSubmitKey: (key: string) => Promise<boolean>; note: string | null }) {
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  // a key that cannot even travel in a header (a curly quote, a non-ASCII
  // space): caught here, before fetch throws and reads as 'Server not reachable'
  const [charsErr, setCharsErr] = useState(false);
  const checking = status === 'checking';
  // the server's own words when it gave any (the Host guard: which name to
  // add to ALLOWED_HOSTS) — 'Gemini refused the request' would be untrue there
  const errText = charsErr ? KEY_CHARS_TEXT : errorMessage || keyErrorText(error, model);
  // a long explanation gets its own full-width line, still above the field
  const errLong = !!errText && errText.length > 48;
  return (
    // The card is centred between the header's violet line and the cage's floor
    // (GEMINI_FLOOR_Y), not the panel's own box: the extra padding goes on the
    // side that is short of the floor. my-auto (not justify-center) so a window
    // too small for the card scrolls instead of clipping its top.
    <div
      className="flex-1 overflow-y-auto flex flex-col custom-scrollbar"
      style={{
        // the bleed (cage.ts geminiBleedBox) as margin: the scrollbar stays inside the cage opening
        marginLeft: 'var(--gem-bleed-l, 0px)',
        marginRight: 'var(--gem-bleed-r, 0px)',
        marginBottom: 'var(--gem-bleed-b, 0px)',
        paddingLeft: '1rem',
        paddingRight: '1rem',
        paddingTop: `calc(1rem + max(0px, ${GEMINI_FLOOR_BELOW_SCROLL}))`,
        paddingBottom: `calc(1rem + max(0px, -1 * ${GEMINI_FLOOR_BELOW_SCROLL}))`,
      }}
    >
      <form
        className={`${k.card} syn-glass-card my-auto shrink-0 -translate-y-1`}
        onSubmit={(e) => {
          e.preventDefault();
          if (checking) return;
          const typed = value.trim();
          if (typed && !isKeyText(typed)) {
            setCharsErr(true);
            return;
          }
          setCharsErr(false);
          // the typed key stays in the field either way: a rejected one is
          // there to be corrected (it is never stored)
          void onSubmitKey(value).catch(() => {});
        }}
      >
        {/* the error sits beside the label, above the field: in the smallest
            opening (295x169) a line under the link would be scrolled away */}
        <div className="flex items-baseline justify-between gap-x-2 flex-wrap">
          <label htmlFor="ai-key-input" className={k.label}>API Key</label>
          {errText && !errLong && (!checking || charsErr) && <span data-testid="ai-key-error" className={`${k.error} text-right`}>{errText}</span>}
        </div>
        {errText && errLong && (!checking || charsErr) && <p data-testid="ai-key-error" className={`${k.error} break-words`}>{errText}</p>}
        <div className="flex gap-2">
          <div className={k.box}>
            <input
              id="ai-key-input"
              data-testid="ai-key-input"
              type={show ? 'text' : 'password'}
              value={value}
              onChange={(e) => { setValue(e.target.value); setCharsErr(false); }}
              placeholder="Paste your Gemini key"
              autoComplete="off"
              spellCheck={false}
              className={k.input}
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? 'Hide key' : 'Show key'}
              className="text-neutral-500 hover:text-[#8b5cf6] shrink-0 cursor-pointer"
            >
              {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button type="submit" data-testid="ai-key-submit" disabled={checking} className={k.primary}>
            {checking ? 'Checking…' : 'Connect'}
          </button>
        </div>
        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className={`${k.sub} hover:text-[#8b5cf6]`}
        >
          Free key: aistudio.google.com/apikey
        </a>
        {note && <p data-testid="ai-key-forgot" role="status" className={k.sub}>{note}</p>}
      </form>
    </div>
  );
}

/* ── what answered (RunMeta), under every role result ────────── */

function MetaLine({ k, meta, testid }: { k: Ink; meta?: RunMeta; testid: string }) {
  if (!meta) return null;
  const parts = [meta.model, (EFFORT_LABEL[meta.effort as EffortT] ?? String(meta.effort)).toLowerCase()];
  if (meta.thoughtsTokens !== null && meta.thoughtsTokens !== undefined) {
    parts.push(`${meta.thoughtsTokens.toLocaleString('en-US')} thinking tokens`);
  }
  return (
    <span data-testid={testid} className={k.sub}>
      {parts.join(' · ')}{meta.requested && meta.model !== meta.requested ? ` (asked ${meta.requested})` : ''}
    </span>
  );
}

/* ── the intent field: a textarea that grows 1 → 6 lines ─────── */

function IntentField({ testid, value, onChange, disabled, visible }: { testid: string; value: string; onChange: (v: string) => void; disabled: boolean; visible: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // a hidden tab measures 0: leave the natural (one-line) height, re-fit when shown
    if (el.scrollHeight === 0) { el.style.height = ''; return; }
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };
  useLayoutEffect(fit, [value, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="syn-gemini-field">
      <textarea
        ref={ref}
        data-testid={testid}
        aria-label="Write a prompt"
        rows={1}
        maxLength={INTENT_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={fit}
        onKeyDown={(e) => {
          // Enter runs (the form's submit), Shift+Enter is a new line
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Write a prompt"
        disabled={disabled}
        className="custom-scrollbar"
      />
    </div>
  );
}

/* ── the active card: key, model, effort ─────────────────────── */

/** "Gemini 4 Hydrogen" → "Hydrogen"; "Gemini 3.8 Flash" → "3.8 Flash". */
function shortModelName(name: string | undefined, id: string): string {
  const base = (name ?? '').trim();
  if (!base) return id.replace(/^gemini-/, '');
  const rest = base.replace(/^Gemini\s+/i, '');
  const m = /^\S+\s+([A-Z][a-z]+)$/.exec(rest);
  if (m && !/^(Flash|Pro|Lite|Ultra|Nano)$/.test(m[1])) return m[1];
  return rest;
}

const EFFORT_STOP: Record<EffortT, string> = { default: 'Auto', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'X-high' };

const fromKnown = (): ModelInfo[] =>
  byStrength(KNOWN_MODELS).map((m) => ({
    id: m.id, name: m.name, description: '', inputTokenLimit: null, efforts: [...m.efforts],
    defaultEffort: m.defaultEffort, free: m.free, note: m.note, known: true, listed: false,
    locked: false, // a lock is a fact about the key: unknown until the server answers
  }));

/** Fired when a run says the key has no quota for a model: the picker reloads its rows. */
const MODELS_REFRESH_EVENT = 'syntech:models-refresh';
const LOCK_TIP = 'This key cannot use this model';

const SLIDER_CSS = `
.syn-effort{-webkit-appearance:none;appearance:none;background:transparent;width:100%;height:16px;margin:0;position:relative;cursor:pointer}
.syn-effort:focus{outline:none}
.syn-effort::-webkit-slider-runnable-track{background:transparent;height:16px}
.syn-effort::-moz-range-track{background:transparent;height:16px}
.syn-effort::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;border-radius:9999px;background:var(--syn-accent);border:2px solid var(--syn-accent-100);box-shadow:0 0 8px rgba(var(--syn-accent-rgb),.7);box-sizing:border-box}
.syn-effort::-moz-range-thumb{width:16px;height:16px;border-radius:9999px;background:var(--syn-accent);border:2px solid var(--syn-accent-100);box-shadow:0 0 8px rgba(var(--syn-accent-rgb),.7);box-sizing:border-box}
.syn-effort:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 3px rgba(var(--syn-accent-rgb),.45),0 0 8px rgba(var(--syn-accent-rgb),.7)}
.syn-effort:focus-visible::-moz-range-thumb{box-shadow:0 0 0 3px rgba(var(--syn-accent-rgb),.45),0 0 8px rgba(var(--syn-accent-rgb),.7)}
`;

function EffortSlider({ k, isDay, efforts, value, onChange }: { k: Ink; isDay: boolean; efforts: readonly EffortT[]; value: EffortT; onChange: (e: EffortT) => void }) {
  const n = efforts.length;
  const idx = Math.max(0, efforts.indexOf(value));
  const at = (i: number) => (n > 1 ? i / (n - 1) : 0);
  // the thumb is 16px: its centre runs from 8px to (width - 8px)
  const pos = (i: number) => `calc(8px + (100% - 16px) * ${at(i)})`;
  return (
    <div className="flex flex-col gap-1">
      <style>{SLIDER_CSS}</style>
      <div className="relative h-4">
        <div className={`absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 rounded-full ${isDay ? 'bg-neutral-200' : 'bg-neutral-800'}`} />
        <div className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-[#8b5cf6]" style={{ width: pos(idx) }} />
        {efforts.map((e, i) => (
          <span
            key={e}
            className={`absolute top-1/2 w-1 h-1 rounded-full -translate-x-1/2 -translate-y-1/2 ${i <= idx ? 'bg-white' : isDay ? 'bg-neutral-400' : 'bg-neutral-500'}`}
            style={{ left: pos(i) }}
          />
        ))}
        <input
          type="range"
          data-testid="ai-effort-slider"
          aria-label="Effort"
          aria-valuetext={EFFORT_LABEL[efforts[idx]]}
          min={0}
          max={n - 1}
          step={1}
          value={idx}
          onChange={(e) => onChange(efforts[Number(e.target.value)])}
          className="syn-effort absolute inset-0"
        />
      </div>
      <div className="relative h-3">
        {efforts.map((e, i) => (
          <span
            key={e}
            className={`absolute top-0 font-mono text-[8px] uppercase tracking-widest whitespace-nowrap ${i === idx ? 'text-[#8b5cf6] font-bold' : isDay ? 'text-neutral-500' : 'text-neutral-400'}`}
            style={i === 0 ? { left: 0 } : i === n - 1 ? { right: 0 } : { left: pos(i), transform: 'translateX(-50%)' }}
          >
            {EFFORT_STOP[e]}
          </span>
        ))}
      </div>
    </div>
  );
}

function ActiveCard({ k, isDay, model, warning, source, note, onForgetKey, onChoice }: { k: Ink; isDay: boolean; model: string; warning: string | null; source: 'browser' | 'server' | null; note: string | null; onForgetKey: () => void; onChoice?: (c: GeminiChoice) => void }) {
  const [show, setShow] = useState(false);
  const [picking, setPicking] = useState(!!warning);
  useEffect(() => { if (warning) setPicking(true); }, [warning]);
  const listRef = useRef<HTMLDivElement>(null);
  const modelBtn = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef(picking);
  const [resp, setResp] = useState<ModelsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [choice, setChoice] = useState<GeminiChoice | null>(() => getStoredChoice());
  const [refreshTick, setRefreshTick] = useState(0);

  const rows: ModelInfo[] = resp?.models.length ? resp.models : fromKnown();
  const modelId = choice?.model ?? model;
  const info = rows.find((r) => r.id === modelId) ?? fromKnown().find((r) => r.id === modelId) ?? null;
  const efforts: readonly EffortT[] = info?.efforts.length ? info.efforts : UNKNOWN_MODEL_EFFORTS;
  const effort: EffortT = choice && efforts.includes(choice.effort) ? choice.effort : info?.defaultEffort ?? efforts[0];
  const fullName = info?.name || modelId;
  const lockedLine = info?.locked ? (
    <span data-testid="ai-model-locked" className={k.sub}>This key cannot use {info.name || modelId} — pick another model.</span>
  ) : null;

  // a run that failed with "no free quota for this key" means a lock is missing: reload the list
  useEffect(() => {
    const again = () => setRefreshTick((n) => n + 1);
    window.addEventListener(MODELS_REFRESH_EVENT, again);
    return () => window.removeEventListener(MODELS_REFRESH_EVENT, again);
  }, []);

  // the list loads with the card (locks and the recommended model), and again on every open of the picker
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadErr(null);
    listModels()
      .then((r) => {
        if (!alive) return;
        setResp(r);
        // a fresh panel (nothing saved) picks the strongest model this key can use (the server's `recommended`,
        // also when the server's .env sets GEMINI_MODEL: the automatic pick follows `recommended`). That pick is
        // stored with auto:true and is replaced by the then-current `recommended` on every load (free key →
        // Hydrogen, later a billing key → Neon); an operator's own pick (no auto flag) is never touched.
        const stored = getStoredChoice();
        if ((!stored || (stored.auto && stored.model !== r.recommended)) && r.recommended) {
          const rec = r.models.find((m) => m.id === r.recommended);
          if (rec && !rec.locked) {
            const c: GeminiChoice = { model: rec.id, effort: rec.defaultEffort, auto: true };
            setChoice(c); storeChoice(c); onChoice?.(c);
          }
        }
      })
      .catch((e) => { if (alive) setLoadErr(e instanceof Error && e.message ? e.message : 'Could not load the models'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [picking, refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // focus: into the selected row when the picker opens, back to the model button when it closes
  useEffect(() => {
    if (picking) {
      const t = window.setTimeout(() => {
        const sel = listRef.current?.querySelector<HTMLButtonElement>('button[aria-checked=true]') ?? listRef.current?.querySelector<HTMLButtonElement>('button[role=radio]');
        sel?.focus();
      }, 0);
      wasPicking.current = true;
      return () => window.clearTimeout(t);
    }
    if (wasPicking.current) modelBtn.current?.focus();
    wasPicking.current = false;
  }, [picking]);
  // what the card shows must be what is sent: a stored effort this model does not offer is re-stored
  useEffect(() => {
    if (choice && info && choice.model === info.id && choice.effort !== effort) {
      const fixed: GeminiChoice = choice.auto ? { model: choice.model, effort, auto: true } : { model: choice.model, effort };
      setChoice(fixed);
      storeChoice(fixed);
      onChoice?.(fixed);
    }
  }, [choice, info, effort]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (c: GeminiChoice) => {
    setChoice(c);
    storeChoice(c);
    onChoice?.(c);
  };

  const key = getStoredKey();
  const masked = key ? `••••••••  ${key.slice(-4)}` : '••••••••';

  return (
    // the key form's centring: between the header's line and the cage's floor
    <div
      className="flex-1 overflow-y-auto flex flex-col custom-scrollbar"
      style={{
        marginLeft: 'var(--gem-bleed-l, 0px)',
        marginRight: 'var(--gem-bleed-r, 0px)',
        marginBottom: 'var(--gem-bleed-b, 0px)',
        paddingLeft: '1rem',
        paddingRight: '1rem',
        ...(picking ? { paddingTop: 8, paddingBottom: 8 } : {
          paddingTop: `calc(1rem + max(0px, ${GEMINI_FLOOR_BELOW_SCROLL}))`,
          paddingBottom: `calc(1rem + max(0px, -1 * ${GEMINI_FLOOR_BELOW_SCROLL}))`,
        }),
      }}
    >
      {!picking ? (
        <div key="card" className={`${k.card} syn-glass-card my-auto shrink-0`} data-testid="ai-active-card">
          <div className="flex items-baseline justify-between gap-2">
            <span className={k.label}>API Key</span>
            {source === 'server' ? (
              <span className={k.sub}>server key</span>
            ) : (
              <button type="button" data-testid="ai-key-forget" onClick={onForgetKey} className={k.link}>
                Forget key
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <div className={k.box}>
              {source === 'server' ? (
                <span className={`${k.input} truncate`}>key from server .env</span>
              ) : (
                <>
                  <span data-testid="ai-key-masked" className={`${k.input} truncate`}>{show && key ? key : masked}</span>
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? 'Hide key' : 'Show key'}
                    className="text-neutral-500 hover:text-[#8b5cf6] shrink-0 cursor-pointer"
                  >
                    {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              data-testid="ai-model-button"
              ref={modelBtn}
              title={`${fullName} · ${EFFORT_LABEL[effort]}`}
              onClick={() => setPicking(true)}
              className={`syn-led-btn ${isDay ? '' : 'syn-led-night'} px-3 py-2 shrink-0 font-extrabold text-[10px] tracking-wider uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
            >
              {shortModelName(info?.name, modelId)} <ChevronDown className="w-3 h-3" />
            </button>
          </div>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className={`${k.sub} hover:text-[#8b5cf6]`}
          >
            Free key: aistudio.google.com/apikey
          </a>
          {note && <p data-testid="ai-key-forgot" role="status" className={k.sub}>{note}</p>}
          {lockedLine}
        </div>
      ) : (
        <div
          key="picker"
          className={`${k.card} !p-2.5 !gap-1.5 shrink-0`}
          data-testid="ai-model-picker"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false); } }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className={k.label}>Model</span>
            <button type="button" data-testid="ai-model-done" onClick={() => setPicking(false)} className={`${k.link} !text-[#8b5cf6] font-bold`}>
              Done
            </button>
          </div>
          {warning && <span data-testid="ai-model-warning" className={k.amber}>{warning}</span>}
          {loading && !resp && <span className={k.sub}>Loading models…</span>}
          {loadErr && <span className={k.error}>{loadErr}</span>}
          <div
            ref={listRef}
            role="radiogroup"
            aria-label="Model"
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              const btns = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button[role=radio]:not(:disabled)') ?? []);
              const i = btns.indexOf(document.activeElement as HTMLButtonElement);
              if (i < 0) return;
              e.preventDefault();
              btns[(i + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length]?.focus();
            }}
            className="flex flex-col gap-px max-h-[4.9rem] [@media(max-height:850px)]:max-h-[3.3rem] overflow-y-auto custom-scrollbar">
            {rows.map((r) => {
              const sel = r.id === modelId;
              const locked = r.locked === true;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={sel}
                  aria-disabled={locked || undefined}
                  disabled={locked}
                  data-testid={`ai-model-row-${r.id}`}
                  data-locked={locked ? 'true' : undefined}
                  title={locked ? LOCK_TIP : r.note || r.description || undefined}
                  onClick={() => { if (!locked) save({ model: r.id, effort: r.defaultEffort }); }}
                  className={`syn-gemini-model-choice shrink-0 flex items-center gap-2 px-2 py-0.5 rounded-md text-left transition-colors ${locked ? 'opacity-45 cursor-not-allowed' : `cursor-pointer ${sel ? 'bg-[#8b5cf6]/15' : isDay ? 'hover:bg-neutral-100' : 'hover:bg-white/5'}`}`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 border ${sel ? 'bg-[#8b5cf6] border-[#8b5cf6]' : 'border-[#8b5cf6]'}`} />
                  <span className={`flex-1 min-w-0 truncate font-mono text-[10px] ${sel ? 'text-[#8b5cf6] font-bold' : isDay ? 'text-neutral-800' : 'text-neutral-200'}`}>{r.name}</span>
                  {locked && <Lock data-testid={`ai-model-lock-${r.id}`} aria-label="Locked" className={`w-3 h-3 shrink-0 ${isDay ? 'text-neutral-500' : 'text-neutral-400'}`} />}
                </button>
              );
            })}
          </div>
          {resp?.warning && <span className={k.sub}>{resp.warning}</span>}
          <span className={k.label}>Effort</span>
          <EffortSlider k={k} isDay={isDay} efforts={efforts} value={effort} onChange={(e) => save({ model: modelId, effort: e })} />
          {lockedLine}
        </div>
      )}
    </div>
  );
}

/** "Direction: <title>" + a small × — the Art Director's chosen proposal.
 *  `onNext` adds a small 'Agent →' (the Art Director tab: the next step). */
function DirectionLine({ k, direction, from, onClear, testid, onNext }: { k: Ink; direction: ArtDirection | null; from: string | null; onClear: () => void; testid: string; onNext?: () => void }) {
  if (!direction) return null;
  const title = direction.title || chainLabel(direction.chain);
  const tip = [direction.why, direction.audioIdea].filter(Boolean).join(' · ♪ ');
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        data-testid={testid}
        data-from={from ?? undefined}
        className={`${k.sub} truncate`}
        title={from ? `Read of ${from}: the look still applies, its music read is not sent. ${tip}` : tip}
      >
        Direction{from && <span className={k.amberInk}> (from {from})</span>}: <b className="text-[#8b5cf6]">{title}</b>
      </span>
      {onNext && (
        <button type="button" data-testid={`${testid}-next`} onClick={onNext} className={`${k.link} shrink-0`}>
          Agent →
        </button>
      )}
      <button
        type="button"
        data-testid={`${testid}-clear`}
        onClick={onClear}
        aria-label="Clear the direction"
        title="Clear the direction"
        className="shrink-0 text-neutral-500 hover:text-[#8b5cf6] cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
}

/** whether this source's upload is already cached (re-read on `tick`) */
function useCachedUpload(meta: UploadMeta | null, tick: unknown): boolean {
  const [hit, setHit] = useState(false);
  const id = meta ? `${meta.name}|${meta.size}|${meta.lastModified}` : '';
  useEffect(() => {
    let alive = true;
    if (!meta) {
      setHit(false);
      return;
    }
    cachedUpload(meta).then((r) => { if (alive) setHit(!!r); }, () => { if (alive) setHit(false); });
    return () => { alive = false; };
  }, [id, tick]); // eslint-disable-line
  return hit;
}

/* ── ART DIRECTOR ────────────────────────────────────────────── */

/** Which source a read is of: the picked file (name|size|lastModified), the
 *  Lab's webcam, or what the Lab plays when the shell has no file. */
interface SourceId { id: string; name: string }
function sourceIdOf(src: CompSource | null, webcam: boolean, labKind: string): SourceId | null {
  if (webcam) return { id: 'webcam', name: 'the webcam' };
  if (src) return { id: `${src.name}|${src.size}|${src.lastModified}`, name: src.name };
  return labKind !== 'none' ? { id: `lab:${labKind}`, name: `the Lab's ${labKind}` } : null;
}

/** What the Art Director sees, as one chat message of plain sentences: only what
 *  Gemini returned, no field labels and no glue words — Gemini writes these fields in
 *  Italian (ai-roles.ts ITALIAN), so the message adds no language of its own. */
function readAsMessage(read: ArtDirectorResult['read']): string {
  const bare = (t: string | undefined | null) => (t ?? '').trim().replace(/[.\s]+$/u, '');
  const sentence = (t: string | undefined | null) => {
    const v = bare(t);
    if (!v) return '';
    return `${v.charAt(0).toUpperCase()}${v.slice(1)}${/[.!?…]$/u.test(v) ? '' : '.'}`;
  };
  const parts = [read.subject, read.setting, read.mood, read.motion].map(sentence);
  const palette = (read.palette ?? []).map(bare).filter(Boolean);
  const lines = [parts.filter(Boolean).join(' ')];
  if (palette.length) lines.push(palette.join(' · '));
  const m = read.music;
  if (m) {
    const music = [m.energy, m.tempoFeel].map(bare).filter(Boolean).join(', ');
    if (music) lines.push(`♪ ${music}`);
    const moments = (m.moments ?? []).map((x) => [bare(x.at), bare(x.label)].filter(Boolean).join(' ')).filter(Boolean);
    if (moments.length) lines.push(moments.join(' · '));
  }
  return lines.filter(Boolean).join('\n');
}

/** An Art Director result, with the source it is a read of. */
interface AdOut { result: ArtDirectorResult; source: SourceId | null }

function ArtDirectorTab({ k, visible, surface, labRef, compSource, graphChain, onUseChain, onPickMode, reportError, onChooseDirection, direction, directionFrom, onClearDirection, desk }: TabProps & { onChooseDirection: (d: ArtDirection, from: SourceId | null) => void }) {
  const [intent, setIntent] = useState('');
  const [out, setOut] = useState<AdOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const chat = useRoleChat('art_director', err);
  const [note, setNote] = useState<string | null>(null);
  // the proposal made the direction ("In use"): which result, which card,
  // and the direction object it became (cleared or replaced: no longer in use)
  const [chosen, setChosen] = useState<{ out: AdOut; idx: number; direction: ArtDirection } | null>(null);
  const b = useBusy();
  const busyRef = useReveal(b.busy, visible);

  const lab = surface === 'lab' ? labRef.current : null;
  const labKind = lab ? lab.sourceKind() : 'none';
  const webcam = labKind === 'webcam';
  const meta = compSource?.kind === 'video' ? uploadMetaOf(compSource) : null;
  const cached = useCachedUpload(meta, `${b.busy}|${visible}`);
  const hasSource = webcam || !!compSource || labKind !== 'none';
  const exporting = !!desk.exportLab && desk.exportLab === labRef.current;
  useEffect(() => {
    if (!exporting) setErr((e) => (isExportText(e) ? null : e));
  }, [exporting]);
  const silent = compSource?.kind === 'video' && desk.silentClips.has(compSource.url);
  const current = sourceIdOf(compSource, webcam, labKind);
  // a read of another source than the one loaded now: readable, never usable
  const stale = !!out && out.source?.id !== current?.id;
  const boxRef = useScrollReset(current?.id ?? null, visible);

  /** the one line that says what leaves the machine (D10) */
  const clipKind = silent ? 'video only — it has no soundtrack' : 'video + audio';
  const what = webcam
    ? '4 webcam frames'
    : compSource?.kind === 'video'
      ? meta
        ? cached ? `the uploaded clip (${clipKind}, already on Google)` : `clip ${fmtMB(compSource.size)} (${clipKind})`
        : `12 frames (${framesOnlyWhy(compSource)}: frames only, no audio)`
      : compSource?.kind === 'image'
        ? '1 photo (≤1024px)'
        : labKind !== 'none' ? '4 source frames' : null;
  const sends = what && `Sends: ${what}${lab ? ' + 2s of live signals' : ''}`;

  const run = async () => {
    if (!hasSource || !b.start('Preparing…')) return;
    setErr(null);
    setNote(null);
    const requestIntent = chat.begin(intent, 'Analyze this source.', current?.id ?? null, lab);
    setIntent('');
    const req: ArtDirectorRequest = { intent: requestIntent, source: { kind: 'none' }, media: [] };
    const l = surface === 'lab' ? labRef.current : null;
    // a run that reads the Lab stops if that Lab is closed or replaced meanwhile
    const guard = () => { if (l && labRef.current !== l) throw new Error(LAB_CHANGED); };
    let readOf: SourceId | null = null;
    try {
      const kind = l ? l.sourceKind() : 'none';
      readOf = sourceIdOf(compSource, kind === 'webcam', kind);
      if (l && kind === 'webcam') {
        b.step('Watching the webcam…');
        await l.whenReady();
        guard();
        req.source = { kind: 'webcam', name: 'webcam' };
        req.media = await l.grabSourceFrames(4, 768);
      } else if (compSource?.kind === 'video') {
        const src: SourceRef = { kind: 'video', name: compSource.name, durationSec: await probeDuration(compSource.url) };
        const m = uploadMetaOf(compSource);
        if (m) {
          // the whole clip: Gemini sees the motion AND hears the music
          const up = await uploadOnce(compSource, m, b.step);
          src.fileUri = up.fileUri;
          src.fileMimeType = up.mimeType;
        } else {
          b.step('Sampling frames…');
          setNote(`${framesOnlyWhy(compSource).replace(/^./, (c) => c.toUpperCase())}: frames only, no audio.`);
          req.media = await sampleVideoFrames(compSource.url, 12, 768, 'SOURCE frame');
        }
        req.source = src;
      } else if (compSource?.kind === 'image') {
        req.source = { kind: 'image', name: compSource.name };
        const part = await elementToJpeg(await loadImage(compSource.url), 1024, 'SOURCE photo');
        if (part) req.media = [part];
      } else if (l && kind !== 'none') {
        await l.whenReady();
        guard();
        req.source = { kind };
        req.media = await l.grabSourceFrames(4, 768);
      }
      guard();
      if (!req.media.length && !req.source.fileUri) throw new AiError('no_media', 'No picture could be read from the source.');
      if (l) {
        // in the Lab Gemini also hears what the analysers hear right now
        b.step('Listening to the Lab…');
        req.signals = await l.signalSummary(2);
        guard();
        req.currentChain = graphChain;
      }
      b.step('Gemini is watching…');
      const res = await aiPost<ArtDirectorResult>('/api/gemini/art-director', req);
      chat.finish(
        res.proposals.map((proposal) => `${proposal.title} (${chainLabel(proposal.chain)})`).join(' · ') || 'No effect chain fits this source — try another request.',
        false,
        readAsMessage(res.read) || undefined,
      );
      setOut({ result: res, source: readOf });
    } catch (e) {
      // Google deleted the cached upload, or refuses its type: forget it, so
      // the next Analyze uploads again instead of re-sending a dead URI
      if (req.source.fileUri && isUnusableUpload(e)) forgetUpload(req.source.fileUri);
      setErr(reportError(e));
    } finally {
      b.stop();
    }
  };

  /** "Use this chain": the proposal becomes the ART DIRECTION the Agent and
   *  the Optimizer receive (not just its module ids), the chain is wired and
   *  the Lab opens — and the panel moves on to the Agent, the operator. */
  const use = (o: AdOut, idx: number, chain: ModuleId[]) => {
    const l = labRef.current;
    if (l?.exporting() === 'offline') { // the Lab would refuse the chain
      desk.onExport(l);
      setErr(EXPORT_TEXT);
      return;
    }
    const p = o.result.proposals[idx];
    const d: ArtDirection = { title: p.title, chain, why: p.why, audioIdea: p.audioIdea, music: o.result.read.music ?? null };
    setChosen({ out: o, idx, direction: d });
    onChooseDirection(d, o.source);
    onUseChain(chain);
    onPickMode('agent');
  };

  const read = out?.result.read;
  return (
    <RoleChat
      role="art_director"
      visible={visible}
      turns={chat.turns}
      boxRef={boxRef}
      detail={out && read && (
          <div data-testid="ai-ad-result" data-stale={stale || undefined} className="flex flex-col gap-2">
            {stale && (
              <span data-testid="ai-ad-stale" className={k.amber}>
                Read of {out.source?.name ?? 'an earlier source'}, not the current source — run Analyze again for this one.
              </span>
            )}
            <div className={stale ? 'flex flex-col gap-2 opacity-50' : 'contents'}>
              {out.result.proposals.map((p, i) => {
                const chain = p.chain.filter((id): id is ModuleId => (MODULE_IDS as readonly string[]).includes(id));
                const inUse = !!chosen && chosen.out === out && chosen.idx === i && direction === chosen.direction;
                return (
                  <div key={i} data-testid={`ai-ad-proposal-${i}`} data-in-use={inUse || undefined} className={inUse ? k.cardOn : k.card}>
                    <span className={k.head}>{p.title}</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {chain.map((id, j) => (
                        <React.Fragment key={id}>
                          {j > 0 && <ChevronRight className="w-3 h-3 text-neutral-500" />}
                          <span className={`${k.pillBase} ${k.grey}`}>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: EFFECT_META[id].color }} />
                            {EFFECT_META[id].name}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                    <p className={k.text}>{p.why}</p>
                    {p.audioIdea && <p className={k.sub}><span className={k.amberInk}>♪ </span>{p.audioIdea}</p>}
                    <button
                      type="button"
                      data-testid={`ai-ad-apply-${i}`}
                      disabled={!chain.length || stale}
                      onClick={() => use(out, i, chain)}
                      title={inUse ? 'This is the direction: click to wire it again and open the Lab' : undefined}
                      className={`${k.secondary} self-start`}
                    >
                      {inUse ? <><Check className="w-3 h-3" /> In use</> : <><ChevronRight className="w-3 h-3" /> Use this chain</>}
                    </button>
                  </div>
                );
              })}
            </div>
            <MetaLine k={k} meta={out.result.meta} testid="ai-meta-art_director" />
          </div>
        )}
      composer={
        <form className="syn-gemini-composer" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <IntentField testid="ai-ad-intent" value={intent} onChange={setIntent} disabled={b.busy} visible={visible} />
          <ChatSend testid="ai-ad-run" disabled={b.busy || !hasSource} />
        </form>
      }
    >
      <div className="flex flex-col gap-2.5">
        {b.busy && <div ref={busyRef}><BusyLine label={b.label} elapsed={b.elapsed} /></div>}
        {note && <span className={k.amber}>{note}</span>}
        {err && <span data-testid="ai-ad-error" className={k.error}>{err}</span>}
        <DirectionLine k={k} direction={direction} from={directionFrom} onClear={onClearDirection} testid="ai-ad-direction" onNext={() => onPickMode('agent')} />
        {sends ? (
          <div className="flex flex-col gap-0.5">
            <span className={k.sub}>{sends}</span>
            {meta && <span className={`${k.sub} opacity-70`}>{RETENTION_TEXT}</span>}
          </div>
        ) : null}


      </div>
    </RoleChat>
  );
}

/* ── live Lab context, polled while a Lab tab is on screen ───── */

interface LabView { ctx: ChainState | null; handle: LabHandle | null }
const NO_LAB: LabView = { ctx: null, handle: null };

/** The Lab's chain state AND which Lab it is (the handle): a run's Undo and
 *  fixes are bound to the handle they were made on. */
function useLab(labRef: React.RefObject<LabHandle | null>, on: boolean): LabView {
  const [view, setView] = useState<LabView>(NO_LAB);
  useEffect(() => {
    if (!on) return;
    const read = () => {
      const handle = labRef.current;
      let ctx: ChainState | null = null;
      try { ctx = handle ? handle.chainState() : null; } catch { ctx = null; }
      setView({ ctx, handle });
    };
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [on, labRef]);
  return on ? view : NO_LAB;
}

/** `silent`: the Lab's video is known to have no soundtrack (its Clip audio
 *  would not start) — Run cannot switch music on for it. */
function ContextLine({ k, ctx, verb, silent }: { k: Ink; ctx: ChainState | null; verb: string; silent: boolean }) {
  if (!ctx) return <span className={k.sub}>Waiting for the Lab…</span>;
  const music = !ctx.audioActive ? 'music off' : ctx.audioMode === 'mic' ? 'mic on' : 'music on';
  return (
    <>
      <span className={k.sub}>
        {chainLabel(ctx.order)} · {ctx.sourceKind === 'none' ? 'no source' : ctx.sourceKind} · {music}
      </span>
      {!ctx.audioActive && (
        <span className={k.amber}>
          {ctx.sourceKind === 'video' && silent
            ? "No music on: this clip has no soundtrack — the effects' music reactions wait for Track or Mic in the Lab."
            : ctx.sourceKind === 'video'
              ? `No music on: ${verb} switches on the clip's own audio (or start Track or Mic in the Lab).`
              : "No music on: the effects' music reactions wait for it — start Track or Mic in the Lab."}
        </span>
      )}
    </>
  );
}

/** the output clip a Lab run records: with what audio (null: none recorded).
 *  The Agent records only with music on; a clip
 *  known to be silent gets no music from Run. */
function clipWords(ctx: ChainState | null, silent: boolean): string | null {
  if (!ctx) return null;
  if (ctx.audioActive) return `4s output clip ${audioWords(ctx.audioMode)}`;
  // audio off on a video: Run switches the clip's own soundtrack on first
  if (ctx.sourceKind === 'video' && !silent) return "4s output clip with the clip's music, if it has any";
  return null;
}

/** "Undo" for a tab, governed by the shared stack: on only while `target` is
 *  on top; otherwise it names what has to be undone first. */
function blockedBy(top: UndoEntry | null, target: UndoEntry | null): string | null {
  if (!target || !top || top === target) return null;
  if (top.role === 'agent') return target.role === 'agent' ? 'Undo the later Agent run first' : "Undo the Agent's run first";
  return target.role === 'agent' ? "Undo the Optimizer's fixes first" : `Undo ${top.label} first`;
}

/** The dimmed body of a result made on a Lab that has closed. */
const staleBody = (stale: boolean) => (stale ? 'flex flex-col gap-2 opacity-50' : 'contents');


/** A result card's id (AgentOut / OptimizerOut): what the stack's entries
 *  point back to. */
let resultSeq = 0;

/** The source video the Lab plays, when it is the shell's picked file. */
function labVideo(lab: LabHandle, src: CompSource | null): CompSource | null {
  try {
    return lab.sourceKind() === 'video' && src?.kind === 'video' ? src : null;
  } catch {
    return null;
  }
}

/** An error line that only says a Master export blocked something: it goes
 *  once the export is over. */
const isExportText = (e: string | null) => !!e && /Master export|Export running/.test(e);

/* ── AGENT ───────────────────────────────────────────────────── */

interface AgentOut {
  id: number;
  result: AgentResult;
  chain: ChainState;
  rows: ChangeRow[];
  applied: number;
  skipped: string[];
  /** the Lab the plan landed on */
  lab: LabHandle;
  /** it changed something, so it went on the undo stack */
  pushed: boolean;
  /** the cue timeline the Lab installed (its own validated copy), and the beat grid it was snapped to */
  cues: Cue[];
  grid: BeatGrid | null;
  /** the Agent rebuilt the chain on the first call (two requests): from → to */
  chainChange: { from: ModuleId[]; to: ModuleId[] } | null;
}

/** How long the panel waits for the Lab to rebuild a chain the Agent asked for. */
const REWIRE_WAIT_MS = 20000;
/** How long a run waits for the local beat analysis before it goes on without a grid. */
const GRID_WAIT_MS = 20000;

/** The card's TIMELINE rows: time · label · the changes in the panel's words; hot (amber) as the Lab's lane decides. */
function CueList({ k, cues, grid, chain, struck }: { k: Ink; cues: Cue[]; grid: BeatGrid | null; chain: ChainState; struck?: boolean }) {
  if (!cues.length) return null;
  const desc = descOf(chain);
  const end = grid?.duration || cues[cues.length - 1].at + 1;
  const segs = buildSegments(cues, end, grid);
  const hot = (i: number) => segs.find((g) => i >= g.first && i <= g.last)?.hot ?? false;
  return (
    <div data-testid="ai-agent-cues" className="flex flex-col gap-1">
      <span className={k.label}>
        Timeline · {cues.length} cue{cues.length === 1 ? '' : 's'}{grid ? ` · ${Math.round(grid.bpm * 10) / 10} BPM` : ''}
      </span>
      {cues.map((c, i) => (
        <div key={`${i}-${c.at}`} data-testid={`ai-agent-cue-${i}`} className={`flex gap-1.5 items-baseline font-mono text-[9px] leading-snug ${struck ? 'line-through opacity-60' : ''}`}>
          <span className={`w-7 shrink-0 font-extrabold ${hot(i) ? k.amberInk : 'text-[#8b5cf6]'}`}>{fmtCueTime(c.at)}</span>
          <span className={`w-14 shrink-0 truncate uppercase tracking-wider text-[8px] ${hot(i) ? k.amberInk : 'text-[#8b5cf6]/80'}`} title={c.label}>{c.label}</span>
          <span className={k.text.replace('text-[10px]', 'text-[9px]')}>
            {c.params.map((p) => `${paramName(p.key, desc)} ${fmtValue(desc.get(p.key), p.value)}`).join(', ')}
          </span>
        </div>
      ))}
    </div>
  );
}

function AgentTab({ k, visible, surface, labRef, compSource, onUseChain, reportError, direction, directionFrom, onClearDirection, desk }: TabProps) {
  const [intent, setIntent] = useState('');
  const [out, setOut] = useState<AgentOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const chat = useRoleChat('agent', err);
  const [note, setNote] = useState<string | null>(null);
  const b = useBusy();
  const inLab = surface === 'lab';
  const { ctx, handle } = useLab(labRef, visible && inLab);
  const busyRef = useReveal(b.busy, visible);
  const boxRef = useScrollReset(handle, visible);
  // the source video goes whole (motion + song) when the Lab plays it
  const videoSrc = ctx?.sourceKind === 'video' && compSource?.kind === 'video' ? compSource : null;
  const meta = uploadMetaOf(videoSrc);
  const cached = useCachedUpload(meta, `${b.busy}|${visible}`);
  const silent = !!videoSrc && desk.silentClips.has(videoSrc.url);
  const exporting = !!handle && desk.exportLab === handle;
  useEffect(() => {
    if (!exporting) setErr((e) => (isExportText(e) ? null : e));
  }, [exporting]);

  // a run in flight: aborted (its requests too) when the tab goes away
  const runCtrlRef = useRef<AbortController | null>(null);
  useEffect(() => () => runCtrlRef.current?.abort(), []);

  /** Rewires the Lab to `chain` (the Art Director's path, without its tab switch or direction) and
   *  waits for it: the order matches and the OUTPUT has a picture. False after REWIRE_WAIT_MS. */
  const rewire = async (lab: LabHandle, chain: ModuleId[], guard: () => void): Promise<boolean> => {
    if (lab.exporting()) throw new Error('a Master export started');
    onUseChain(chain);
    const deadline = performance.now() + REWIRE_WAIT_MS;
    while (performance.now() < deadline) {
      await wait(250);
      guard();
      let order: string[] = [];
      try { order = lab.chainState().order; } catch { order = []; }
      if (sameOrder(order, chain) && (await lab.whenReady(Math.max(500, Math.min(4000, deadline - performance.now()))))) return true;
    }
    return false;
  };

  const run = async () => {
    const lab = labRef.current;
    if (!inLab || !lab || desk.exportLab === lab) return;
    if (lab.exporting()) { desk.onExport(lab); return; }
    if (!b.start('Waiting for the Lab…')) return;
    const from = lab.sourceKey();
    setErr(null);
    setNote(null);
    const requestIntent = chat.begin(intent, 'Tune the Lab chain.', compSource?.url ?? lab.sourceKind(), lab);
    setIntent('');
    // the whole run speaks to ONE model / effort (a pick made meanwhile applies to the next run),
    // and its requests are aborted when the Lab it started on goes away
    const choice = getStoredChoice();
    const ctrl = new AbortController();
    runCtrlRef.current = ctrl;
    const watch = window.setInterval(() => { if (labRef.current !== lab || sourceMoved(lab, from)) ctrl.abort(); }, 500);
    const post = <T,>(path: string, body: unknown) => aiPost<T>(path, body, { choice, signal: ctrl.signal });
    // a clip already found silent is not tapped again
    const video0 = labVideo(lab, compSource);
    const knownSilent = !!video0 && desk.silentClips.has(video0.url);
    // before ANY await: the click's gesture is what lets the audio start
    const clipOn = knownSilent ? null : autoClipAudio(lab);
    const guard = () => {
      if (labRef.current === lab && !sourceMoved(lab, from)) return;
      ctrl.abort();
      throw new Error(labRef.current !== lab ? LAB_CHANGED : SOURCE_CHANGED);
    };
    let fileUri: string | undefined;
    /** set once the Lab was rebuilt for the Agent: a failure after it puts the chain, its panels and the timeline back */
    let rewired: { from: ModuleId[]; to: ModuleId[]; pre: PlanUndo | null; panels: LabPanels } | null = null;
    try {
      let clipFailed = knownSilent;
      if (clipOn) {
        const on = await clipOn;
        guard();
        if (on) {
          setNote(CLIP_ON_NOTE);
          await wait(800); // let the analysers fill before the signal window
          guard();
        } else clipFailed = true;
      }
      const ready = await lab.whenReady();
      guard(); // a Lab closed meanwhile is 'changed', not 'no picture'
      if (!ready) throw new AiError('no_media', 'The Lab has no picture yet: load a source or start the webcam.');
      // the beat grid of a video INPUT is read here, locally and free, while the captures run
      const wantCues = lab.sourceKind() === 'video';
      const gridP: Promise<BeatGrid | null> = wantCues ? lab.beatGrid().catch(() => null) : Promise.resolve(null);
      // read BEFORE anything records: a recording slows the engine (fps,
      // adaptive resolution) — and right before capture, so the bases are fresh.
      // An EMPTY chain is fine: the OUTPUT is the source itself, and the Agent picks the effects.
      const chain = lab.chainState();
      // the real OUTPUT rate, held live (the on-screen meter reads 0 while an earlier tab pauses the OUTPUT)
      chain.fps = await lab.measureFps();
      guard();
      b.step('Grabbing frames…');
      const pair = await lab.grabPair(768);
      guard();
      // a ready Lab that gives no picture is running a Master export: stop
      // here, before any upload or request — its plan could not land anyway
      if (!pair.source && !pair.output) {
        if (lab.sourceKind() !== 'none') {
          desk.onExport(lab);
          chat.finish(EXPORT_TEXT, true);
          return;
        }
        throw new AiError('no_media', 'The Lab has no picture yet: load a source or start the webcam.');
      }
      const kind = lab.sourceKind();
      const video = kind === 'video' && compSource?.kind === 'video' ? compSource : null;
      if (video && clipFailed && !chain.audioActive) {
        // its Clip audio would not start: no soundtrack (remembered per clip)
        // — unless this browser cannot tap any clip at all
        if (canTapClipAudio()) {
          desk.onSilentClip(video.url);
          setNote(SILENT_CLIP_NOTE);
        } else setNote(NO_TAP_NOTE);
      }
      b.step(chain.audioActive ? `Recording 4s ${audioWords(chain.audioMode)}…` : 'Listening to the Lab…');
      // the signal window overlaps the recording: same music, same seconds
      const [signals, clip] = await Promise.all([
        lab.signalSummary(3),
        chain.audioActive ? lab.recordOutputClip(4) : Promise.resolve(null),
      ]);
      guard();

      // the whole source clip, with its song: the cached upload, or a new one
      // (after the capture: the frames, the clip and the chain are one moment)
      const source: SourceRef = { kind, name: kind === 'webcam' ? 'webcam' : compSource?.name };
      const m = uploadMetaOf(video);
      if (video && m) {
        source.durationSec = await probeDuration(video.url);
        guard();
        try {
          const up = await uploadOnce(video, m, b.step);
          source.fileUri = fileUri = up.fileUri;
          source.fileMimeType = up.mimeType;
        } catch (e) {
          // Google will not take this file: the Agent still gets the frames,
          // the output clip and the meters — anything else is a real failure
          if (!(e instanceof AiError) || (e.kind !== 'too_large' && e.kind !== 'bad_request')) throw e;
          setNote(`The clip could not be uploaded (${reportError(e)}): Gemini gets the frames and the output clip, not the whole song.`);
        }
        guard();
      }

      b.step('Reading the beat…');
      // the analysis is local; a very long one does not hold the run (the Agent then places cues by ear)
      const grid = await Promise.race([gridP, wait(GRID_WAIT_MS).then(() => null)]);
      guard();

      const media = [pair.source, pair.output, clip].filter((x): x is MediaPart => !!x);
      const req: AgentRequest = {
        intent: requestIntent,
        ...(direction ? { direction } : {}),
        source,
        media,
        signals,
        chain,
        allowChain: true,
        ...(wantCues ? { wantCues: true, beatGrid: grid } : {}),
      };
      b.step(!chain.order.length ? 'Gemini is choosing the effects…' : wantCues ? 'Gemini is choosing the effects and the timeline…' : 'Gemini is setting the chain…');
      let result = await post<AgentResult>('/api/gemini/agent', req);
      guard();
      let finalChain = chain;
      let chainChange: AgentOut['chainChange'] = null;
      if (result.chain?.length && !sameOrder(result.chain, chain.order)) {
        // the Agent wants other effects: the timeline playing now comes off first, on the record (the
        // rebuild would drop it unrecorded), then the Lab is rewired, looked at again, and asked once more
        const to = [...result.chain];
        if (lab.exporting()) {
          desk.onExport(lab);
          throw new Error('Gemini answered, but a Master export started meanwhile: nothing was applied — run again after it');
        }
        const panels = lab.panels();
        const pre = wantCues ? lab.setCues({ cues: [], grid: null }).undo : null;
        rewired = { from: [...chain.order], to, pre, panels };
        b.step(`Chain: ${chainLabel(to)} (the Agent's choice) — rebuilding the Lab…`);
        if (!(await rewire(lab, to, guard))) throw new Error(`the Lab did not finish rebuilding it within ${REWIRE_WAIT_MS / 1000} s`);
        finalChain = lab.chainState();
        finalChain.fps = await lab.measureFps();
        guard();
        b.step('Grabbing frames of the new chain…');
        // fresh frames of the new chain, and a short fresh look at the signals (1 s, no new clip or upload)
        const [pair2, signals2] = await Promise.all([lab.grabPair(768), lab.signalSummary(1)]);
        guard();
        if (!pair2.source && !pair2.output) {
          if (lab.sourceKind() !== 'none') desk.onExport(lab);
          throw new Error('a Master export started');
        }
        chainChange = { from: [...chain.order], to: [...finalChain.order] };
        const req2: AgentRequest = {
          ...req,
          media: [pair2.source, pair2.output].filter((x): x is MediaPart => !!x),
          signals: signals2,
          chain: finalChain,
          allowChain: undefined,
          chainChanged: true,
        };
        b.step(wantCues ? 'Second request: Gemini is writing the timeline…' : 'Second request: Gemini is setting the new chain…');
        result = await post<AgentResult>('/api/gemini/agent', req2);
        guard();
      } else if (!chain.order.length) {
        // an empty Lab and no effects chosen: nothing to set
        setErr(`The Agent did not pick any effect for this empty Lab${result.plan?.summary ? ` ("${result.plan.summary}")` : ''} — run again, or add effects in the node graph`);
        return;
      }
      // applied at once (D1): the plan first (the base look, folded into a timeline that drives the same
      // keys), then this run's timeline — on a video it ALWAYS replaces the one before (no cues: removed).
      // Each step writes down what it changed; together they are ONE stack entry
      const r = lab.applyPlan(result.plan);
      const planCues = result.plan?.cues ?? [];
      const c = wantCues ? lab.setCues({ cues: planCues, grid }) : null;
      if (c && !c.installed && isExportRefusal(c.skipped)) desk.onExport(lab);
      const planned = (result.plan?.params?.length ?? 0) + (result.plan?.routes?.length ?? 0) + planCues.length;
      const parts = [rewired?.pre ?? null, r.undo, c?.undo ?? null].filter((u): u is PlanUndo => !!u);
      // revertPlan walks the entries newest first: the cue baselines (read after the plan) come back before
      // the plan's own previous values; the timeline in place before the run (the earliest record) returns last
      const entries = parts.flatMap((u) => u.entries);
      const prevCues = parts.map((u) => u.prevCues).find((x) => x !== undefined);
      let undo: PlanUndo | null = entries.length || parts.some((u) => u.cues)
        ? { ...(parts.some((u) => u.cues) ? { cues: true } : {}), ...(prevCues !== undefined ? { prevCues } : {}), entries }
        : null;
      if (!undo && chainChange) undo = { entries: [] }; // the chain change alone is still this run's to undo
      const skipped = [...r.skipped, ...(c?.skipped ?? [])];
      if (!undo && r.applied === 0 && planned > 0) {
        // nothing landed: the previous result (and its Undo) stays on screen
        if (isExportRefusal(skipped)) {
          desk.onExport(lab);
          setErr('Gemini answered, but a Master export started meanwhile: nothing was applied — run again after it');
        } else {
          const first = skipped[0] ? plainRefusal(skipped[0], descOf(finalChain)).text : '';
          setErr(`Gemini's plan changed nothing on this Lab${first ? ` — ${first}` : ''}${skipped.length > 1 ? ` (+${skipped.length - 1} more)` : ''}`);
        }
        return;
      }
      const panelsFrom = rewired?.panels;
      rewired = null; // the run landed: its Undo now owns the chain change
      const id = ++resultSeq;
      const at = new Date().toISOString();
      const installed = c?.installed ? lab.cues() : null;
      if (c && !c.installed && planCues.length && isExportRefusal(c.skipped)) setNote('A Master export started meanwhile: the timeline was not installed — run again after it');
      else if (installed?.cues.length && !grid) setNote('The beat of this clip could not be read: the timeline is not synced to the music');
      chat.finish(result.plan.summary || "I checked the Lab chain.");
      setOut({
        id, result, chain: finalChain, rows: describePlan(finalChain, result.plan), applied: r.applied, skipped, lab, pushed: !!undo,
        cues: installed?.cues ?? [], grid: installed?.grid ?? grid, chainChange,
      });
      if (undo) {
        desk.push([{
          role: 'agent', lab, undo, outId: id, label: `the Agent's run of ${clockOf(at)}`,
          ...(chainChange ? { chainFrom: chainChange.from, panelsFrom } : {}),
          // the Optimizer is told the plan with the cues that really play (OptimizerTab reads lab.cues())
          run: { intent: intent.trim(), plan: result.plan, at, lab, order: [...finalChain.order] },
        }]);
      }
    } catch (e) {
      if (fileUri && isUnusableUpload(e)) forgetUpload(fileUri);
      const changed = labRef.current !== lab;
      const why = changed ? LAB_CHANGED : sourceMoved(lab, from) ? SOURCE_CHANGED : reportError(e);
      if (rewired && !changed) {
        // the chain was already changed for the Agent: put it back (and the timeline it took off)
        const back = rewired;
        const sameLab = () => { if (labRef.current !== lab) throw new Error(LAB_CHANGED); };
        let restored = false;
        try {
          if (lab.exporting()) b.step(`Export running: the chain goes back to ${chainLabel(back.from)} after it`);
          while (lab.exporting()) { await wait(500); sameLab(); }
          b.step(`Putting the chain back to ${chainLabel(back.from)}…`);
          lab.keepPanels(back.panels);
          restored = await rewire(lab, back.from, sameLab);
        } catch { restored = false; }
        if (restored && back.pre) lab.revertPlan(back.pre);
        setErr(`The Agent changed the chain to ${chainLabel(back.to)}, but ${why}: ${restored
          ? `the chain is back to ${chainLabel(back.from)} — nothing else was applied`
          : `the Lab did not rebuild ${chainLabel(back.from)} in time — it may still show the new chain`}`);
      } else setErr(why);
    } finally {
      window.clearInterval(watch);
      if (runCtrlRef.current === ctrl) runCtrlRef.current = null;
      b.stop();
    }
  };

  // a result from a Lab that has closed: readable, dimmed, no actions
  const stale = !!out && out.lab !== handle;
  const entries = labEntries(desk.stack, handle);
  const top = entries[entries.length - 1] ?? null;
  const mine = out && !stale ? entries.find((e) => e.role === 'agent' && e.outId === out.id) ?? null : null;
  // what Undo reverts: this run — or, once it is undone, an earlier run still in effect
  const target = stale ? null : mine ?? newestAgent(desk.stack, handle);
  const block = blockedBy(top, target);
  const undone = !!out && out.pushed && !stale && !mine;
  const undoLabel = block ?? (target && target !== mine && target.run ? `Undo the ${clockOf(target.run.at)} run` : 'Undo');

  /** One Undo = the Lab exactly as before the run: values, timeline — and the chain, when the run changed it. */
  const undo = async () => {
    if (!target || block || b.busy || exporting) return;
    const lab = target.lab;
    if (labRef.current !== lab) {
      setErr(LAB_CHANGED);
      return;
    }
    const u = target.undo;
    const expects = u.entries.length > 0 || !!u.cues || !!u.prevCues;
    let order: string[] = [];
    try { order = lab.chainState().order; } catch { order = []; }
    const chainBack = target.chainFrom && !sameOrder(order, target.chainFrom) ? target.chainFrom : null;
    // with a chain to put back, the earlier timeline returns only once its effects are there again
    const { prevCues, ...first } = u;
    const { reverted, refused, gone = [] } = lab.revertPlan(chainBack ? first : u);
    if (refused) {
      if (refused === 'export') desk.onExport(lab);
      setErr(refused === 'export' ? UNDO_EXPORT_TEXT : UNDO_LOADING_TEXT);
      return;
    }
    // an entry that cannot apply any more goes too: it must not block the ones below it
    const lost = gone.filter((id) => !chainBack?.includes(id));
    setErr(!chainBack && expects && (lost.length || !reverted) ? undoLostText(lost, reverted > 0) : null);
    // off the stack: the Optimizer now judges the run below it, if any
    desk.drop([target.id]);
    if (chainBack && target.panelsFrom) lab.keepPanels(target.panelsFrom);
    if (!chainBack || !b.start(`Putting the chain back to ${chainLabel(chainBack)}…`)) return;
    try {
      const ok = await rewire(lab, chainBack, () => { if (labRef.current !== lab) throw new Error(LAB_CHANGED); });
      if (ok && prevCues) lab.revertPlan({ entries: [], prevCues });
      if (!ok) setErr(`Undone, but the Lab did not rebuild ${chainLabel(chainBack)} within ${REWIRE_WAIT_MS / 1000} s`);
    } catch (e) {
      setErr(reportError(e));
    } finally {
      b.stop();
    }
  };

  /** the one line that says what leaves the machine (D10) */
  const sends = (() => {
    if (!ctx) return null;
    const parts: string[] = [];
    if (videoSrc && meta) {
      const what = silent ? 'video only — it has no soundtrack' : 'video + audio';
      parts.push(cached ? `the uploaded clip (${what}, already on Google)` : `clip ${fmtMB(videoSrc.size)} (${what})`);
    }
    parts.push('1 frame pair (source + output)');
    const clip = clipWords(ctx, silent);
    if (clip) parts.push(clip);
    parts.push('3s of live signals');
    parts.push('the chain');
    if (ctx.sourceKind === 'video') parts.push('the beat grid (read here, free)');
    if (direction) parts.push('the art direction');
    if (intent.trim()) parts.push('your request');
    const tail = videoSrc && !meta ? ` — ${framesOnlyWhy(videoSrc)}${silent ? '' : ', so not the whole song'}` : '';
    return `Sends: ${parts.join(' + ')}${tail}. If the Agent picks other effects: a 2nd request with a new frame pair (the clip is not uploaded again).`;
  })();

  const adjusted = out ? notesByRow(out.result.adjusted) : null;

  return (
    <RoleChat
      role="agent"
      visible={visible}
      turns={chat.turns}
      boxRef={boxRef}
      detail={inLab && out && (
            <div data-testid="ai-agent-result" data-stale={stale || undefined} className={k.card}>
              {stale && <span data-testid="ai-agent-stale" className={k.amber}>{STALE_LAB_TEXT}</span>}
              <div className={staleBody(stale)}>
                {out.chainChange && (
                  <span data-testid="ai-agent-chain-change" className={k.sub}>
                    Chain: {chainLabel(out.chainChange.to)} (the Agent's choice, was {chainLabel(out.chainChange.from)}) · 2 requests
                  </span>
                )}
                <span className={k.label}>
                  {stale
                    ? `${plural(out.applied, 'change')} on that Lab`
                    : undone ? 'Undone' : out.applied || out.cues.length
                      ? `Applied ${plural(out.applied, 'change')}${out.cues.length ? ` + a timeline of ${plural(out.cues.length, 'cue')}` : ''}`
                      : 'No changes'}
                </span>
                <ChangeList k={k} rows={out.rows} notes={adjusted!.byRow} extra={adjusted!.rest} struck={undone} testid="ai-agent-rows" />
                <CueList k={k} cues={out.cues} grid={out.grid} chain={out.chain} struck={undone} />
                <NotApplied k={k} items={[...out.result.dropped, ...out.skipped]} chain={out.chain} />
                <button
                  type="button"
                  data-testid="ai-agent-undo"
                  onClick={undo}
                  disabled={b.busy || exporting || !inLab || !target || !!block}
                  className={`${k.secondary} self-start`}
                >
                  <Undo2 className="w-3 h-3" /> {undoLabel}
                </button>
                <MetaLine k={k} meta={out.result.meta} testid="ai-meta-agent" />
              </div>
            </div>
          )}
      composer={
        <form className="syn-gemini-composer" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <IntentField testid="ai-agent-intent" value={intent} onChange={setIntent} disabled={b.busy || !inLab} visible={visible} />
          <ChatSend testid="ai-agent-run" disabled={b.busy || !inLab || exporting} />
        </form>
      }
    >
      {visible && !inLab ? null : (
        <div className="flex flex-col gap-2.5">
          {b.busy && <div ref={busyRef}><BusyLine label={b.label} elapsed={b.elapsed} /></div>}
          {exporting && <span data-testid="ai-agent-export" className={k.amber}>{EXPORT_TEXT}</span>}
          {note && <span data-testid="ai-agent-note" className={k.amber}>{note}</span>}
          {err && <span data-testid="ai-agent-error" className={k.error}>{err}</span>}
          <DirectionLine k={k} direction={direction} from={directionFrom} onClear={onClearDirection} testid="ai-agent-direction" />
          <ContextLine k={k} ctx={ctx} verb="Run" silent={silent} />
          {sends && (
            <div className="flex flex-col gap-0.5">
              <span className={k.sub}>{sends}</span>
              {videoSrc && meta && <span className={`${k.sub} opacity-70`}>{RETENTION_TEXT}</span>}
            </div>
          )}


        </div>
      )}
    </RoleChat>
  );
}

/* ── OPTIMIZER ───────────────────────────────────────────────── */

interface OptimizerOut {
  id: number;
  result: OptimizerResult;
  checks: CheckResult[];
  chain: ChainState;
  /** the Lab that was judged: its fixes apply there and nowhere else */
  lab: LabHandle;
}

function OptimizerTab({ k, visible, surface, labRef, compSource, reportError, direction, directionFrom, onClearDirection, desk }: TabProps) {
  // what the director wants checked or improved (optional, like the Agent's)
  const [intent, setIntent] = useState('');
  const [out, setOut] = useState<OptimizerOut | null>(null);
  // what the Lab refused of each applied fix (applyPlan's skipped), per issue
  const [fixNotes, setFixNotes] = useState<Record<number, string[]>>({});
  const [err, setErr] = useState<string | null>(null);
  const chat = useRoleChat('optimizer', err);
  const [note, setNote] = useState<string | null>(null);
  const b = useBusy();
  const inLab = surface === 'lab';
  const { handle } = useLab(labRef, visible && inLab);
  const busyRef = useReveal(b.busy, visible);
  const boxRef = useScrollReset(handle, visible);
  const exporting = !!handle && desk.exportLab === handle;
  useEffect(() => {
    if (!exporting) setErr((e) => (isExportText(e) ? null : e));
  }, [exporting]);

  const run = async () => {
    const lab = labRef.current;
    if (!inLab || !lab || desk.exportLab === lab) return;
    if (lab.exporting()) { desk.onExport(lab); return; }
    if (!b.start('Waiting for the Lab…')) return;
    const from = lab.sourceKey();
    setErr(null);
    setNote(null);
    const requestIntent = chat.begin(intent, 'Check the Lab output.', compSource?.url ?? lab.sourceKind(), lab);
    setIntent('');
    const video0 = labVideo(lab, compSource);
    const knownSilent = !!video0 && desk.silentClips.has(video0.url);
    // before ANY await: the click's gesture is what lets the audio start
    const clipOn = knownSilent ? null : autoClipAudio(lab);
    const guard = () => {
      if (labRef.current !== lab) throw new Error(LAB_CHANGED);
      if (sourceMoved(lab, from)) throw new Error(SOURCE_CHANGED);
    };
    try {
      let clipFailed = knownSilent;
      if (clipOn) {
        const on = await clipOn;
        guard();
        if (on) {
          setNote(CLIP_ON_NOTE);
          await wait(800); // let the analysers fill before the signal window
          guard();
        } else clipFailed = true;
      }
      const ready = await lab.whenReady();
      guard(); // a Lab closed meanwhile is 'changed', not 'no picture'
      if (!ready) throw new AiError('no_media', 'The Lab has no picture yet: load a source or start the webcam.');
      // read BEFORE recording: the recording itself slows the engine, and the
      // performance check would blame the look for the panel's own load
      const chain = lab.chainState();
      if (!chain.order.length) throw new AiError('bad_request', 'The Lab chain is empty: enable at least one effect.');
      // the real OUTPUT rate, held live (the on-screen meter reads 0 while an earlier tab pauses the OUTPUT)
      chain.fps = await lab.measureFps();
      guard();
      // the frames first: a ready Lab that gives no picture is running a
      // Master export — stop before recording, before the request
      b.step('Grabbing frames…');
      const pair = await lab.grabPair(768);
      guard();
      if (!pair.source && !pair.output) {
        if (lab.sourceKind() !== 'none') {
          desk.onExport(lab);
          chat.finish(EXPORT_TEXT, true);
          return;
        }
        throw new AiError('no_media', 'The Lab has no picture yet: load a source or start the webcam.');
      }
      const video = lab.sourceKind() === 'video' && compSource?.kind === 'video' ? compSource : null;
      if (video && clipFailed && !chain.audioActive) {
        if (canTapClipAudio()) {
          desk.onSilentClip(video.url);
          setNote(SILENT_CLIP_NOTE);
        } else setNote(NO_TAP_NOTE);
      }
      b.step(chain.audioActive ? `Recording 4s of output ${audioWords(chain.audioMode)}…` : 'Recording 4s of output…');
      // the signal window overlaps the recording: same music, same seconds
      const [clip, signals] = await Promise.all([lab.recordOutputClip(4), lab.signalSummary(2)]);
      guard();
      const [luma, sourceLuma] = await Promise.all([meanLuma(pair.output), meanLuma(pair.source)]);
      guard();
      const checks = computeChecks(chain, signals, luma, sourceLuma);
      const media = [clip, pair.source, pair.output].filter((x): x is MediaPart => !!x);
      // the Agent run in effect on this Lab, for this very chain — else none
      const e = newestAgent(desk.latest(), lab);
      const last = e?.run && sameOrder(e.run.order, chain.order) ? e.run : null;
      const req: OptimizerRequest = {
        intent: requestIntent,
        ...(direction ? { direction } : {}),
        // the cues it is told about are the ones really playing now (a fix may have folded some in)
        lastAgent: last ? { intent: last.intent, plan: { ...last.plan, cues: lab.cues()?.cues ?? [] }, at: last.at } : null,
        media,
        signals,
        chain,
        checks,
      };
      b.step('Gemini is judging the output…');
      const result = await aiPost<OptimizerResult>('/api/gemini/optimizer', req);
      guard();
      chat.finish(result.summary || "I checked the Lab output.");
      setOut({ id: ++resultSeq, result, checks, chain, lab });
      setFixNotes({});
    } catch (e) {
      setErr(reportError(e));
    } finally {
      b.stop();
    }
  };

  // a result from a Lab that has closed: readable, dimmed, no actions
  const stale = !!out && out.lab !== handle;
  const entries = labEntries(desk.stack, handle);
  const top = entries[entries.length - 1] ?? null;
  /** the stack entry of issue i's applied fix (this result, this Lab) */
  const fixEntry = (i: number): UndoEntry | null =>
    out && !stale ? entries.find((e) => e.role === 'optimizer' && e.outId === out.id && e.fix === i) ?? null : null;
  // the fixes on top of the stack, newest first: what the summary Undo reverts
  const topFixes: UndoEntry[] = [];
  for (let j = entries.length - 1; j >= 0 && entries[j].role === 'optimizer'; j--) topFixes.push(entries[j]);
  const anyFix = entries.some((e) => e.role === 'optimizer');
  const undoBlock = !topFixes.length && anyFix ? "Undo the Agent's run first" : null;
  const off = b.busy || exporting || !inLab || stale;

  /** applies the given issues' fixes on the judged Lab, each one an entry on the stack */
  const applyFixes = (idx: number[]) => {
    if (!out || off) return;
    if (labRef.current !== out.lab) {
      setErr(LAB_CHANGED);
      return;
    }
    const todo = idx.filter((i) => out.result.issues[i]?.fix && !fixEntry(i));
    if (!todo.length) return;
    const added: NewUndoEntry[] = [];
    const notes: Record<number, string[]> = {};
    let refused = false;
    for (const i of todo) {
      const r = out.lab.applyPlan(out.result.issues[i].fix as AgentPlan);
      if (!r.undo && r.applied === 0 && isExportRefusal(r.skipped)) {
        refused = true;
        break;
      }
      notes[i] = r.skipped;
      if (r.undo) added.push({ role: 'optimizer', lab: out.lab, undo: r.undo, outId: out.id, fix: i, label: `fix ${i + 1}` });
    }
    if (refused) {
      desk.onExport(out.lab);
      setErr('Nothing was applied — a Master export is running; apply again after it');
    } else setErr(null);
    desk.push(added);
    setFixNotes((prev) => ({ ...prev, ...notes }));
  };

  /** reverts `list` (newest first) and takes it off the stack */
  const undoEntries = (list: UndoEntry[]) => {
    if (!list.length || b.busy || exporting) return;
    if (labRef.current !== list[0].lab) {
      setErr(LAB_CHANGED);
      return;
    }
    const done: UndoEntry[] = [];
    const lost = new Set<ModuleId>();
    let failed = 0;
    let stop: string | null = null;
    for (const e of list) {
      const { reverted, refused, gone = [] } = e.lab.revertPlan(e.undo);
      if (refused) {
        if (refused === 'export') desk.onExport(e.lab);
        stop = refused === 'export' ? UNDO_EXPORT_TEXT : UNDO_LOADING_TEXT;
        break;
      }
      gone.forEach((id) => lost.add(id));
      if (!reverted) failed++;
      done.push(e); // one that cannot apply any more goes too: it must not block the ones below it
    }
    setErr(stop ?? (lost.size || failed ? undoLostText([...lost], failed < done.length) : null));
    desk.drop(done.map((e) => e.id));
    setFixNotes((prev) => {
      const next = { ...prev };
      for (const e of done) if (out && e.outId === out.id && e.fix !== undefined) delete next[e.fix];
      return next;
    });
  };

  const fixable = out ? out.result.issues.map((x, i) => (x.fix ? i : -1)).filter((i) => i >= 0) : [];
  const verdictPill = out
    ? out.result.verdict === 'ok' ? k.green : out.result.verdict === 'improve' ? k.amberPill : k.redPill
    : '';
  const failed = out ? out.checks.filter((c) => !c.ok) : [];
  const severityText = (s: string) => (s === 'error' ? k.redInk : s === 'warning' ? k.amberInk : 'text-[#8b5cf6]');
  /** the validator's refusals for issue i ("fix 2 · …"), prefix off */
  const droppedFor = (i: number) => {
    const pre = `fix ${i + 1} · `;
    return (out?.result.dropped ?? []).filter((d) => d.startsWith(pre)).map((d) => d.slice(pre.length));
  };
  const loose = (out?.result.dropped ?? []).filter((d) => !/^fix \d+ · /.test(d));

  return (
    <RoleChat
      role="optimizer"
      visible={visible}
      turns={chat.turns}
      boxRef={boxRef}
      detail={inLab && out && (
            <div data-testid="ai-opt-result" data-stale={stale || undefined} className="flex flex-col gap-2">
              {stale && <span data-testid="ai-opt-stale" className={k.amber}>{STALE_LAB_TEXT}</span>}
              <div className={staleBody(stale)}>
                <div className={k.card}>
                  <div className="flex items-center gap-2">
                    <span className={`${k.pillBase} ${verdictPill}`}>{out.result.verdict}</span>
                    <span className={k.label}>{out.checks.length - failed.length}/{out.checks.length} checks ok</span>
                  </div>
                  {failed.map((c) => (
                    <span key={c.id} className={k.amber}>{c.detail}</span>
                  ))}
                  {(fixable.length > 0 || anyFix) && (
                    <div className="flex flex-wrap gap-1.5">
                      {fixable.length > 0 && (
                        <button
                          type="button"
                          data-testid="ai-opt-fix-all"
                          onClick={() => applyFixes(fixable)}
                          disabled={off || fixable.every((i) => fixEntry(i))}
                          className={k.secondary}
                        >
                          Apply all
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="ai-opt-undo"
                        onClick={() => undoEntries(topFixes)}
                        disabled={off || !topFixes.length}
                        title={topFixes.length ? `Undo ${topFixes.map((e) => e.label).join(', ')}` : undefined}
                        className={k.secondary}
                      >
                        <Undo2 className="w-3 h-3" /> {undoBlock ?? (topFixes.length > 1 ? `Undo ${topFixes.length} fixes` : 'Undo')}
                      </button>
                    </div>
                  )}
                </div>

                {out.result.issues.map((x, i) => {
                  const entry = fixEntry(i);
                  const block = entry ? blockedBy(top, entry) : null;
                  const notes = notesByRow(out.result.adjusted, `fix ${i + 1} · `);
                  return (
                    <div key={i} data-testid={`ai-opt-issue-${i}`} className={k.card}>
                      {/* numbered: 'Not applied' and the server speak of 'fix N' */}
                      <span className={`font-mono text-[9px] font-bold uppercase tracking-widest ${severityText(x.severity)}`}>{i + 1} · {x.severity}</span>
                      <p className={k.text}>{x.finding}</p>
                      {x.evidence && <p className={k.sub}>{x.evidence}</p>}
                      {x.fix && (
                        <>
                          <p className={k.sub}><span className="text-[#8b5cf6]">fix: </span>{x.fix.summary}</p>
                          <span className={k.label}>{entry ? 'Changed:' : 'Would change:'}</span>
                          <ChangeList k={k} rows={describePlan(out.chain, x.fix)} notes={notes.byRow} extra={notes.rest} testid={`ai-opt-fix-rows-${i}`} />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`ai-opt-fix-${i}`}
                              onClick={() => applyFixes([i])}
                              disabled={off || !!entry}
                              className={k.secondary}
                            >
                              {entry ? <><Check className="w-3 h-3" /> Applied</> : 'Apply fix'}
                            </button>
                            {entry && (
                              <button
                                type="button"
                                data-testid={`ai-opt-fix-undo-${i}`}
                                onClick={() => undoEntries([entry])}
                                disabled={off || !!block}
                                className={k.secondary}
                              >
                                <Undo2 className="w-3 h-3" /> {block ?? 'Undo'}
                              </button>
                            )}
                          </div>
                        </>
                      )}
                      <NotApplied k={k} items={[...droppedFor(i), ...(fixNotes[i] ?? [])]} chain={out.chain} testid={`ai-opt-not-applied-${i}`} />
                    </div>
                  );
                })}

                <NotApplied k={k} items={loose} chain={out.chain} />
                <MetaLine k={k} meta={out.result.meta} testid="ai-meta-optimizer" />
              </div>
            </div>
          )}
      composer={
        <form className="syn-gemini-composer" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <IntentField testid="ai-opt-intent" value={intent} onChange={setIntent} disabled={b.busy || !inLab} visible={visible} />
          <ChatSend testid="ai-opt-run" disabled={b.busy || !inLab || exporting} />
        </form>
      }
    >
      {visible && !inLab ? null : (
        <div className="flex flex-col gap-2.5">
          {b.busy && <div ref={busyRef}><BusyLine label={b.label} elapsed={b.elapsed} /></div>}
          {exporting && <span data-testid="ai-opt-export" className={k.amber}>{EXPORT_TEXT}</span>}
          {note && <span data-testid="ai-opt-note" className={k.amber}>{note}</span>}
          {err && <span data-testid="ai-opt-error" className={k.error}>{err}</span>}
          <DirectionLine k={k} direction={direction} from={directionFrom} onClear={onClearDirection} testid="ai-opt-direction" />
        </div>
      )}
    </RoleChat>
  );
}
