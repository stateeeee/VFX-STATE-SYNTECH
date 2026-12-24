import React, { useEffect, useRef, useState } from 'react';
import { MCP_SERVER_URL } from '../mcp-config';
import './mcpGuide.css';

const PLACEHOLDER = 'YOUR-VFX-SYNTECH-LINK';
const SOON = 'Coming soon — the online VFX SYNTECH server is not live yet. The steps below are ready: your link will appear here.';
const DISABLED_TIP = 'Available when the online server is live';

/** Only an https URL counts as live. */
function isLive(u: string): boolean {
  try { return new URL(u).protocol === 'https:'; } catch { return false; }
}

/** The address goes inside copy-paste shell commands: normalised, and refused (→ '') if it
 *  holds a quote, a space or a control character, typed or after normalisation. */
function cleanUrl(u: string): string {
  const bad = /[\s"'`\u0000-\u001f\u007f-\u009f]/;
  if (bad.test(u)) return '';
  try {
    const href = new URL(u).href;
    return bad.test(href) ? '' : href;
  } catch { return ''; }
}

/** Test hook: development builds only — while the constant is empty, on localhost,
 *  ?mcpUrl= previews the LIVE state. */
function defaultUrl(): string {
  if (MCP_SERVER_URL) return MCP_SERVER_URL;
  if (!(import.meta as unknown as { env: { DEV?: boolean } }).env.DEV) return '';
  try {
    const h = window.location.hostname;
    if (h === 'localhost' || h === '127.0.0.1') return new URLSearchParams(window.location.search).get('mcpUrl') ?? '';
  } catch { /* ignore */ }
  return '';
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } finally { document.body.removeChild(ta); }
}

function CopyBtn({ text, disabled, big }: { text: string; disabled?: boolean; big?: boolean }) {
  const [done, setDone] = useState(false);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return (
    <button
      type="button"
      className={`mcpg-copy${big ? ' big' : ''}${done ? ' done' : ''}`}
      disabled={disabled}
      title={disabled ? DISABLED_TIP : 'Copy'}
      data-testid="mcp-copy"
      onClick={async () => {
        await copyText(text);
        setDone(true);
        window.clearTimeout(t.current);
        t.current = window.setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function Code({ text, needsUrl, live }: { text: string; needsUrl?: boolean; live: boolean }) {
  return (
    <div className="mcpg-box">
      <pre className="mcpg-code">{text}</pre>
      <CopyBtn text={text} disabled={!!needsUrl && !live} />
    </div>
  );
}

const C = ({ children }: { children: React.ReactNode }) => <span className="mcpg-chip">{children}</span>;
const Arr = () => <span className="mcpg-arrow">→</span>;

function AiBlock({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <section className="mcpg-ai" data-testid="mcp-ai">
      <h4>{name}</h4>
      {children}
    </section>
  );
}

export default function McpGuide({ url: urlProp, onClose }: { url?: string; onClose: () => void }) {
  const raw = cleanUrl(urlProp ?? defaultUrl());
  const live = isLive(raw);
  const url = live ? raw : PLACEHOLDER;
  const dlg = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key === 'Tab' && dlg.current) {
      const f: HTMLElement[] = Array.from(dlg.current.querySelectorAll('button:not(:disabled), [tabindex="0"]'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      // focus on the dialog itself (a click on plain text): Tab re-enters at one end
      if (document.activeElement === dlg.current) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  const prompt = 'Use VFX SYNTECH: put Blob Tracker on my video in 21:9, with an analog look from 0:05 to 0:20.';

  return (
    <div className="mcpg-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid="mcp-backdrop">
      <div
        ref={dlg}
        className="mcpg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcpg-title"
        data-testid="mcp-guide"
        data-live={live ? '1' : '0'}
        onKeyDown={onKey}
        /* focusable, so a click on plain text keeps focus (and the keys) inside the dialog */
        tabIndex={-1}
        style={{ outline: 'none' }}
      >
        <button ref={closeRef} type="button" className="mcpg-x" aria-label="Close" onClick={onClose} data-testid="mcp-close">✕</button>
        <h2 id="mcpg-title">Connect VFX SYNTECH to your AI</h2>
        <p className="mcpg-sub">Use the VFX SYNTECH effects from Claude, ChatGPT, Gemini, Cursor or VS Code — on your computer or your phone.</p>

        <h3><span className="mcpg-num">1</span> Your link</h3>
        <div className="mcpg-box">
          <pre className={`mcpg-code${live ? '' : ' soon'}`} data-testid="mcp-link">{live ? raw : SOON}</pre>
          <CopyBtn big text={raw} disabled={!live} />
        </div>

        <h3><span className="mcpg-num">2</span> Add it to your AI</h3>
        <AiBlock name="Claude — website, phone and desktop app">
          <ol>
            <li>Open <b>claude.ai</b> in the browser <Arr /> <C>Settings</C> <Arr /> <C>Connectors</C> <Arr /> <C>Add custom connector</C></li>
            <li>Name <C>VFX SYNTECH</C> · URL: paste your link <Arr /> <C>Add</C> <Arr /> <C>Connect</C> <Arr /> type your access code <Arr /> <C>Allow</C></li>
            <li>In a chat: <C>+</C> <Arr /> <C>Connectors</C> <Arr /> turn on <C>VFX SYNTECH</C></li>
          </ol>
          <p className="mcpg-note">Do it once: it then works in the Claude app on your phone and on Mac/Windows with the same account.</p>
        </AiBlock>

        <AiBlock name="ChatGPT">
          <ol>
            <li><C>Settings</C> <Arr /> <C>Apps</C> <Arr /> <C>Advanced settings</C> <Arr /> turn on <C>Developer mode</C></li>
            <li><C>Create app</C> <Arr /> name <C>VFX SYNTECH</C> · paste your link · Authentication <C>OAuth</C> <Arr /> <C>Create</C> <Arr /> type your access code</li>
          </ol>
          <p className="mcpg-note">Developer mode depends on your ChatGPT plan.</p>
        </AiBlock>

        <AiBlock name="Gemini (Gemini CLI)">
          <Code text={`gemini mcp add --transport http vfx-syntech ${url}`} needsUrl live={live} />
          <p>Then inside Gemini CLI: <C>/mcp auth vfx-syntech</C></p>
        </AiBlock>

        <AiBlock name="Claude Code (terminal)">
          <Code text={`claude mcp add --transport http vfx-syntech ${url}`} needsUrl live={live} />
          <p>In Claude Code type <C>/mcp</C> <Arr /> <C>vfx-syntech</C> <Arr /> <C>Authenticate</C> <Arr /> type your access code</p>
        </AiBlock>

        <AiBlock name="Cursor">
          <p><C>Settings</C> <Arr /> <C>MCP</C> <Arr /> <C>Add new MCP server</C> — or paste this into <b>~/.cursor/mcp.json</b>:</p>
          <Code text={`{"mcpServers":{"vfx-syntech":{"url":"${url}"}}}`} needsUrl live={live} />
        </AiBlock>

        <AiBlock name="VS Code">
          <Code text={`code --add-mcp '{"name":"vfx-syntech","type":"http","url":"${url}"}'`} needsUrl live={live} />
          <p>Then use it in Copilot Chat, Agent mode.</p>
        </AiBlock>

        <hr className="mcpg-hr" />
        <h3><span className="mcpg-num">3</span> Your access code</h3>
        <p>When you connect, a VFX SYNTECH page opens: type the personal access code you received with VFX SYNTECH.</p>
        <p className="mcpg-note">If this is your own server, type your owner passphrase instead.</p>

        <h3><span className="mcpg-num">4</span> Use it</h3>
        <ol>
          <li>Ask, for example:
            <Code text={prompt} live={live} />
          </li>
          <li>The AI sends you an upload link <Arr /> upload your video (from your phone's gallery too).</li>
          <li>You get 3 preview photos (A, B, C) <Arr /> pick one or say what to change.</li>
          <li>The AI checks every setting and renders the MP4 — same length as your video <Arr /> download link.</li>
        </ol>
        <p className="mcpg-note">Videos attached directly in the chat are not passed to the server: always use the upload link.</p>
      </div>
    </div>
  );
}
