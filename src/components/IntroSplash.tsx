import { useCallback, useEffect, useRef, useState } from 'react';

/*
 * The opening of the desktop app: the operator's own animation — the logo
 * turning into the pet, then the camera diving into its eye and cutting to
 * black — played on a black screen as the loading screen (2026-09-29).
 *
 * The video is the operator's file, untouched: public/assets/intro/ holds it
 * with only its silent audio track removed (same video packets, same frames).
 *
 * The app mounts UNDERNEATH while it plays, so by the time the video has cut to
 * black the shell is built, and fading this overlay out reveals it ready — the
 * dive into the eye lands inside the app. The counter runs 0 → 100% with the
 * video itself, so "loading" ends exactly when the animation does.
 *
 * Where it plays: always in the desktop app; in a browser only with ?intro in
 * the URL (to preview it). `npm run dev` reloads and the browser verify suites
 * are not held up 9 seconds each.
 */
const SRC = '/assets/intro/logo-to-pet.mp4';
/* The video is 9.13 s. If it cannot play, or stalls, the intro still ends —
   nobody is ever left in front of a black screen. A watchdog, not a stopwatch:
   a slow machine that needs seconds to START the video (the macOS CI runner:
   ~7 s, which cut the intro at 6 s with the old 14 s-from-mount timer) still
   sees the whole animation; only a video that does not start, or stops moving,
   is given up (the runner once needed > 10 s just to start it). HARD_MS caps everything. */
const START_MS = 20000;
const STALL_MS = 4000;
const HARD_MS = 40000;
const FADE_MS = 700;

export function shouldPlayIntro(): boolean {
  if (typeof window === 'undefined') return false;
  return /\bElectron\//.test(navigator.userAgent) || new URLSearchParams(window.location.search).has('intro');
}

/* Heavy GPU work of the shell (the 3D pet) waits for the intro to be off the
   screen: on a slow Mac's first launch it froze the page before the video
   could start. Without an intro, or once it is over, runs at once. */
let introOver = !shouldPlayIntro();
const waiting = new Set<() => void>();
export function afterIntro(run: () => void): () => void {
  if (introOver) { run(); return () => {}; }
  waiting.add(run);
  return () => { waiting.delete(run); };
}
function markIntroOver() {
  introOver = true;
  const runs = [...waiting];
  waiting.clear();
  runs.forEach((run) => run());
}

export default function IntroSplash({ onDone }: { onDone: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pct, setPct] = useState(0);
  const [leaving, setLeaving] = useState(false);

  /* Why the intro ended is left on <html data-intro-end> — the desktop test
     prints it, so an early end on a CI machine says what caused it. */
  const finish = useCallback((why: string | Event = 'skip') => {
    const root = document.documentElement;
    if (!root.dataset.introEnd) {
      const v = videoRef.current;
      const reason = typeof why === 'string' ? why : why.type;
      root.dataset.introEnd = `${reason}@${v ? v.currentTime.toFixed(2) : '?'}${v?.error ? ` err${v.error.code} ${v.error.message}` : ''}`;
    }
    setLeaving(true);
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const update = () => {
      if (v.duration > 0) setPct(Math.min(100, Math.round((100 * v.currentTime) / v.duration)));
    };
    const tick = () => {
      update();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    /* rAF may not fire at all (macOS CI runner: no vsync / occluded window,
       counter stuck at 0% while the video ran); timeupdate does not depend on frames. */
    v.addEventListener('timeupdate', update);
    const onEnded = () => { setPct(100); finish('ended'); };
    v.addEventListener('ended', onEnded);
    v.addEventListener('error', finish);
    v.play().catch((e) => finish(`play-rejected ${e && e.name}`));
    const mounted = performance.now();
    let lastT = -1;
    let lastMove = 0;
    const watchdog = window.setInterval(() => {
      const now = performance.now();
      if (v.currentTime !== lastT) {
        if (lastT >= 0 || v.currentTime > 0) lastMove = now;
        lastT = v.currentTime;
      }
      if (now - mounted > HARD_MS) finish('give-up-hard');
      else if (!lastMove && now - mounted > START_MS) finish('give-up-no-start');
      else if (lastMove && !v.ended && now - lastMove > STALL_MS) finish('give-up-stalled');
    }, 250);
    // A click or any key skips it.
    window.addEventListener('keydown', finish);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(watchdog);
      v.removeEventListener('timeupdate', update);
      v.removeEventListener('ended', onEnded);
      v.removeEventListener('error', finish);
      window.removeEventListener('keydown', finish);
    };
  }, [finish]);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => { onDone(); markIntroOver(); }, FADE_MS);
    return () => window.clearTimeout(t);
  }, [leaving, onDone]);

  return (
    <div
      data-testid="intro"
      onClick={() => finish('click')}
      className="fixed inset-0 z-[1000] flex items-center justify-center cursor-default select-none"
      style={{
        background: 'var(--syn-ink-950)',
        opacity: leaving ? 0 : 1,
        transition: `opacity ${FADE_MS}ms ease`,
        pointerEvents: leaving ? 'none' : 'auto',
      }}
    >
      <video
        ref={videoRef}
        data-testid="intro-video"
        src={SRC}
        muted
        playsInline
        preload="auto"
        className="w-full h-full object-contain"
      />
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        <div data-testid="intro-pct" className="font-mono text-[10px] tracking-[0.35em] text-neutral-500 tabular-nums">
          LOADING {String(pct).padStart(3, ' ')}%
        </div>
        <div className="w-40 h-px bg-neutral-800 overflow-hidden">
          <div className="h-full" style={{ width: `${pct}%`, background: 'var(--syn-accent)' }} />
        </div>
      </div>
    </div>
  );
}
