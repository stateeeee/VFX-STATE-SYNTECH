import React, { useEffect, useRef } from 'react';
import { ModuleConfig, ModuleId, SignalSource } from '../types';
import { GRAPH_MATERIAL } from './brainGraphAppearance';
import { mountBrain } from './brainGraph.js';

interface VfxCanvasProps {
  activeModule: ModuleId | null;
  setActiveModule: (id: ModuleId) => void;
  /** Invoked on hub-node click; the shell opens the real effect if one exists */
  onModuleOpen?: (id: ModuleId) => void;
  modules: ModuleConfig[];
  signalSource: SignalSource;
  isStreaming: boolean;
  isDayMode?: boolean;
  /** Current signal chain built by linking hub nodes (PLAN.md phase 5) */
  chain?: ModuleId[];
  /** Drag released from one hub onto another: link them into the chain */
  onChainLink?: (from: ModuleId, to: ModuleId) => void;
}

interface Wire { from: ModuleId; x: number; y: number; to: ModuleId | null }
interface DragState { id: ModuleId; x: number; y: number; wire: Wire }
interface BrainModel {
  draw: (time: number) => void;
  destroy: () => void;
  hitTest?: (x: number, y: number) => ModuleId | undefined;
}

/** The hero backdrop, exactly as the app paints it: day cream / night token (or transparent over artwork) + the faint 40px grid. */
function paintBackdrop(canvas: HTMLCanvasElement, day: boolean) {
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const clear = token('--syn-hero-canvas', 'opaque') === 'transparent';
  if (!day && clear) {
    ctx.clearRect(0, 0, width, height);
  } else {
    ctx.fillStyle = day ? '#fbfaf7' : token('--syn-ink-900', '#050505');
    ctx.fillRect(0, 0, width, height);
  }
  ctx.strokeStyle = day ? '#f0ede6' : '#0d0d0d';
  ctx.lineWidth = 0.5;
  for (let x = 0; x < width; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
  }
  for (let y = 0; y < height; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
  }
}

export default function VfxCanvas({
  activeModule,
  setActiveModule,
  onModuleOpen,
  isDayMode = false,
  chain,
  onChainLink,
}: VfxCanvasProps) {
  const backdropRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modelRef = useRef<BrainModel | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const wiringRef = useRef<{ chain?: ModuleId[]; activeModule: ModuleId | null }>({ chain, activeModule });
  wiringRef.current = { chain, activeModule };

  /* With prefers-reduced-motion the renderer has no loop: it paints once and on resize. Repaint the still
     frame whenever what it shows changes (chain, active module, the drag wire) — as Studio GraphStudy does. */
  const still = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) modelRef.current?.draw(0);
  };
  const chainKey = chain?.join('>') ?? '';
  useEffect(still, [chainKey, activeModule]);

  // Backdrop canvas (under the graph)
  useEffect(() => {
    const canvas = backdropRef.current;
    if (!canvas) return;
    const paint = () => paintBackdrop(canvas, isDayMode);
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    paint();
    return () => observer.disconnect();
  }, [isDayMode]);

  // Brain graph renderer; remounted when the theme flips
  useEffect(() => {
    const surface = canvasRef.current;
    if (!surface) return;
    // the wordmark is a sibling of this component's wrapper (App.tsx), not of the canvas itself
    const mark = surface.parentElement?.parentElement?.querySelector('[data-testid="hero-wordmark"]') ?? null;
    let obstacles: { x: number; y: number; w: number; h: number }[] = [];
    const measureText = () => {
      const bounds = surface.getBoundingClientRect();
      obstacles = Array.from(mark?.querySelectorAll('h1') ?? [], (heading) => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        const box = range.getBoundingClientRect();
        return { x: box.left - bounds.left - 2, y: box.top - bounds.top - 2, w: box.width + 4, h: box.height + 4 };
      });
    };
    const resize = new ResizeObserver(() => { measureText(); still(); });
    resize.observe(surface);
    if (mark) resize.observe(mark);
    measureText();
    const model = (mountBrain as (canvas: HTMLCanvasElement, variant: string, options: object) => BrainModel)(surface, 'orbite', {
      day: isDayMode,
      animate: true,
      material: GRAPH_MATERIAL,
      getObstacles: () => obstacles,
      getWiring: () => ({ ...wiringRef.current, drag: dragRef.current?.wire ?? null }),
    });
    modelRef.current = model;
    // the first still frame may be painted before JetBrains Mono has loaded: repaint once fonts are in
    let live = true;
    document.fonts?.ready.then(() => { if (live) still(); });
    return () => {
      live = false;
      resize.disconnect();
      model.destroy();
      modelRef.current = null;
    };
  }, [isDayMode]);

  const at = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return modelRef.current?.hitTest?.(event.clientX - left, event.clientY - top);
  };

  const press = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    const id = at(event);
    if (!id) return;
    const r = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      id, x: event.clientX, y: event.clientY,
      wire: { from: id, x: event.clientX - r.left, y: event.clientY - r.top, to: null },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    still();
  };

  const release = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary) return;
    const from = dragRef.current;
    dragRef.current = null;
    if (!from) return;
    still();
    const to = at(event);
    if (to && from.id !== to) onChainLink?.(from.id, to);
    else if (to && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) {
      setActiveModule(to);
      onModuleOpen?.(to);
    }
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const to = at(event);
    const drag = dragRef.current;
    if (drag) {
      const box = event.currentTarget.getBoundingClientRect();
      Object.assign(drag.wire, { x: event.clientX - box.left, y: event.clientY - box.top, to: to ?? null });
      still();
    }
    event.currentTarget.style.cursor = drag ? 'crosshair' : to ? 'pointer' : '';
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <canvas ref={backdropRef} className="absolute inset-0 w-full h-full block" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        data-testid="brain-graph"
        className="absolute inset-0 w-full h-full block"
        style={{ touchAction: 'none' }}
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={() => { dragRef.current = null; still(); }}
        onPointerMove={move}
      />
    </div>
  );
}
