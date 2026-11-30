import React, { useEffect, useRef, useState } from 'react';
import OriginalGraph from '../../src/components/VfxCanvas';
import { mountBrain } from './brain.js';
import { GRAPH_MATERIAL } from '../../src/components/brainGraphAppearance';

function stillTime() {
  return document.documentElement.dataset.brainMotion ? 1.14 : 2.6;
}

function GraphStudy({ variant, isDayMode, backdrop, chain, activeModule, setActiveModule, onModuleOpen, onChainLink }) {
  const canvas = useRef(null);
  const model = useRef(null);
  const drag = useRef(null);
  const wiring = useRef(null);
  wiring.current = { chain, activeModule };
  function refreshStill() {
    if (document.location.search.includes('fermo')) model.current?.draw(stillTime());
    else if (matchMedia('(prefers-reduced-motion: reduce)').matches) model.current?.draw(0);
  }
  useEffect(refreshStill, [chain, activeModule]);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const freeze = query.has('fermo');
    const material = document.documentElement.dataset.brainMotion ? GRAPH_MATERIAL : null;
    const surface = canvas.current;
    const mark = surface.parentElement.querySelector('[data-testid="hero-wordmark"]');
    let obstacles = [];
    function measureText() {
      const bounds = surface.getBoundingClientRect();
      obstacles = Array.from(mark?.querySelectorAll('h1') ?? [], heading => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        const box = range.getBoundingClientRect();
        return { x: box.left - bounds.left - 2, y: box.top - bounds.top - 2, w: box.width + 4, h: box.height + 4 };
      });
    }
    const resize = new ResizeObserver(measureText);
    resize.observe(canvas.current);
    if (mark) resize.observe(mark);
    measureText();
    model.current = mountBrain(canvas.current, variant, { day: isDayMode, animate: !freeze, material,
      getObstacles: () => obstacles,
      getWiring: () => ({ ...wiring.current, drag: drag.current?.wire ?? null }), });
    if (freeze) model.current.draw(stillTime());
    return () => {
      resize.disconnect();
      model.current.destroy();
    };
  }, [variant, isDayMode]);

  function at(event) {
    const { left, top } = canvas.current.getBoundingClientRect();
    return model.current?.hitTest?.(event.clientX - left, event.clientY - top);
  }
  function press(event) {
    if (!event.isPrimary || event.button !== 0) return;
    const id = at(event);
    if (id) {
      const r = canvas.current.getBoundingClientRect();
      drag.current = { id, x: event.clientX, y: event.clientY,
        wire: { from: id, x: event.clientX - r.left, y: event.clientY - r.top, to: null } };
      refreshStill();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }
  function release(event) {
    if (!event.isPrimary) return;
    const from = drag.current;
    drag.current = null;
    refreshStill();
    if (!from) return;
    const to = at(event);
    if (to && from.id !== to) onChainLink?.(from.id, to);
    else if (to && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) {
      setActiveModule(to);
      onModuleOpen?.(to);
    }
  }
  return <>
    <Backdrop source={backdrop} day={isDayMode} />
    <canvas ref={canvas} data-testid="riccardo-brain" data-variant={variant}
    className="absolute inset-0 w-full h-full block"
    style={{touchAction:'none'}}
    onPointerDown={press} onPointerUp={release}
    onPointerCancel={() => { drag.current = null; refreshStill(); }}
    onPointerMove={e => {
      const to = at(e);
      if (drag.current) {
        const box = e.currentTarget.getBoundingClientRect();
        Object.assign(drag.current.wire, { x: e.clientX - box.left, y: e.clientY - box.top, to });
        refreshStill();
      }
      e.currentTarget.style.cursor = drag.current ? 'crosshair' : to ? 'pointer' : '';
    }}
  /></>;
}

// Keep the native canvas grid, including its subpixel sampling at fractional DPR.
function Backdrop({ source, day }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    function paint() {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      ctx.fillStyle = day ? '#fbfaf7' : '#000';
      ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      ctx.lineWidth = .5;
      ctx.strokeStyle = day ? '#f0ede6' : '#0d0d0d';
      for (let x = 0; x < canvas.width / dpr; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height / dpr); ctx.stroke();
      }
      for (let y = 0; y < canvas.height / dpr; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width / dpr, y); ctx.stroke();
      }
      // Preserve the native field outside the radial network when comparing in place.
      if (source && source.day === day && source.image.width === canvas.width && source.image.height === canvas.height) {
        const extent = height * .55;
        const left = Math.max(0, Math.floor((width * .62 - extent) * dpr));
        const right = Math.min(canvas.width, Math.ceil((width * .62 + extent) * dpr));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (const [start, size] of [[0, left], [right, canvas.width - right]]) {
          if (size > 0) ctx.drawImage(source.image, start, 0, size, canvas.height, start, 0, size, canvas.height);
        }
      }
    }
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    paint();
    return () => observer.disconnect();
  }, [source, day]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full block" aria-hidden="true" />;
}

export default function ReviewGraph(props) {
  const html = document.documentElement;
  const backdrop = useRef(null);
  const [variant, setVariant] = useState(html.dataset.grafo);
  useEffect(() => {
    const observe = new MutationObserver(() => {
      const native = document.querySelector('[data-testid="hero-wordmark"]')?.parentElement.querySelector('canvas');
      if (!variant && native && html.dataset.grafo) {
        const image = native.cloneNode(false);
        image.getContext('2d').drawImage(native, 0, 0);
        backdrop.current = { image, day: props.isDayMode };
      }
      setVariant(html.dataset.grafo);
    });
    observe.observe(html, { attributes: true, attributeFilter: ['data-grafo'] });
    return () => observe.disconnect();
  }, [html, variant, props.isDayMode]);
  return variant ? <GraphStudy key={variant} backdrop={backdrop.current} variant={variant} {...props} /> : <OriginalGraph {...props} />;
}
