import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

interface EffectHostProps {
  module: any;
  iframeSrc: string;
  cageDivider: boolean;
  isDayMode: boolean;
  onBack: () => void;
  onTelemetry?: (telemetry: any) => void;
  onParams?: (params: any) => void;
  onSendReady?: (send: any) => void;
  onOpenAi?: () => void;
}

export interface EffectHostHandle {
  /** Ask the effect for its settings via the bridge and persist them.
   *  Resolves true when the effect replied and the snapshot was stored. */
  requestSave: () => Promise<boolean>;
  /** The video file the effect is playing (SynExtras.media), for the level meter. */
  mediaElement: () => HTMLMediaElement | null;
}

const settingsKey = (id: string) => `syntech.effectSettings.${id}`;

const EffectHost = forwardRef<EffectHostHandle, EffectHostProps>(function EffectHost(
  // `onBack` stays in the props contract (App still passes it) but is no longer
  // rendered as a button — closing happens through the sidebar HOME nav
  { module, iframeSrc, isDayMode, cageDivider },
  ref
) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const moduleIdRef = useRef<string>(module?.id);
  moduleIdRef.current = module?.id;
  const pendingSaveRef = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || ev.source !== win) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'syn:ready') {
        // Effect booted: replay its saved settings, if any (03-SPEC-SHELL §5).
        const id = msg.payload?.id || moduleIdRef.current;
        try {
          const raw = localStorage.getItem(settingsKey(id));
          if (raw) win.postMessage({ type: 'syn:apply-settings', payload: JSON.parse(raw) }, '*');
        } catch { /* corrupt snapshot or private mode — effect keeps its defaults */ }
      } else if (msg.type === 'syn:settings') {
        let ok = false;
        try {
          localStorage.setItem(settingsKey(moduleIdRef.current), JSON.stringify(msg.payload ?? {}));
          ok = true;
        } catch { /* private mode */ }
        pendingSaveRef.current?.(ok);
        pendingSaveRef.current = null;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useImperativeHandle(ref, () => ({
    mediaElement: () => {
      try {
        const win = iframeRef.current?.contentWindow as (Window & { SynExtras?: { media?: () => HTMLMediaElement | null } }) | null;
        return win?.SynExtras?.media?.() ?? null;
      } catch {
        return null; // not loaded yet, or navigated away
      }
    },
    requestSave: () =>
      new Promise<boolean>((resolve) => {
        const win = iframeRef.current?.contentWindow;
        if (!win) return resolve(false);
        pendingSaveRef.current = resolve;
        win.postMessage({ type: 'syn:get-settings' }, '*');
        setTimeout(() => {
          if (pendingSaveRef.current === resolve) {
            pendingSaveRef.current = null;
            resolve(false);
          }
        }, 1500);
      }),
  }));

  /* Day mode (operator request B1): the effect's own chrome turns white. The
     iframe carries data-syn-theme (the effect reads it from window.frameElement
     at boot and watches it) and also gets a `syn:theme` message on load and on
     every change — live, without reloading the iframe. */
  const themeMode = isDayMode ? 'day' : 'night';
  const postTheme = () => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'syn:theme', payload: { mode: themeMode } }, '*');
  };
  useEffect(() => { postTheme(); }, [themeMode]);
  const syncDivider = () => {
    iframeRef.current?.contentDocument?.documentElement.toggleAttribute('data-syn-cage-divider', cageDivider);
  };
  useEffect(() => { syncDivider(); }, [cageDivider]);

  /* Nothing is added above or below the effect: each standalone HTML already
     carries its own header, status bar and controls, so the shell would only be
     stacking a second set of chrome on top of a self-sufficient UI. The iframe
     fills the whole hero panel; the sidebar HOME button closes it (03-SPEC §2). */
  return (
    <div className={`w-full h-full ${isDayMode ? 'bg-white' : 'bg-black'}`}>
      <iframe
        ref={iframeRef}
        src={iframeSrc + '/index.html'}
        className="w-full h-full border-none block"
        title={module?.name || 'Effect'}
        data-syn-theme={themeMode}
        onLoad={() => { postTheme(); syncDivider(); }}
        allow="camera; microphone; autoplay"
        allowFullScreen
      />
    </div>
  );
});

export default EffectHost;
