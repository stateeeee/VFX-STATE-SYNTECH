import React, { useRef, useEffect, useState } from 'react';
import { ModuleConfig, ModuleId, SignalSource } from '../types';
import {
  coreBeat, drawGraphSphere, drawOrbitPulse, drawOrbitRoute, drawPlanetOrbit, GRAPH_MATERIAL,
  graphLoopPhase, graphPose, graphTransform, orbitArrival, orbitRoute, planetAngle, planetOrbit, planetPoint, planetPointerOffset,
} from './brainGraphAppearance';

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

interface GraphNode {
  id: string;
  moduleId?: ModuleId; // If it's a primary hub node
  label?: string;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  targetX: number;
  targetY: number;
  size: number;
  baseSize: number;
  color: string;
  glow: string;
  pulseSpeed: number;
  pulsePhase: number;
  isPurple?: boolean;
  hubIndex?: number;
  orbitalNudge?: number;
  planet?: GraphNode;
}

interface GraphEdge {
  source: number; // Index of source node
  target: number; // Index of target node
}

/** the core's horizontal position, as a fraction of the canvas: right of centre — the hero opening is wide and the wordmark occupies its left third */
const CORE_X = 0.62;

export default function VfxCanvas({
  activeModule,
  setActiveModule,
  onModuleOpen,
  modules,
  signalSource,
  isStreaming,
  isDayMode = false,
  chain,
  onChainLink,
}: VfxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationRef = useRef<number | null>(null);

  // Latest callbacks/state, readable from inside the long-lived render loop closure
  const onModuleOpenRef = useRef(onModuleOpen);
  onModuleOpenRef.current = onModuleOpen;
  const onChainLinkRef = useRef(onChainLink);
  onChainLinkRef.current = onChainLink;
  const chainRef = useRef(chain);
  chainRef.current = chain;

  // Mouse coordinates tracking + hub link-drag state (index of drag source hub)
  const mouseRef = useRef({ x: -1000, y: -1000, pressed: false, downX: 0, downY: 0 });
  const hitHub = useRef<(x: number, y: number) => GraphNode | undefined>(() => undefined);
  const dragFromRef = useRef<ModuleId | null>(null);

  // Audio state
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [micPermissionDenied, setMicPermissionDenied] = useState(false);

  // Initialize Microphone Audio Context
  useEffect(() => {
    if (signalSource === 'MIC_AUDIO_03' && isStreaming) {
      const initMic = async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = stream;

          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          const audioCtx = new AudioContextClass();
          audioContextRef.current = audioCtx;

          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          analyserRef.current = analyser;

          const source = audioCtx.createMediaStreamSource(stream);
          source.connect(analyser);
          sourceRef.current = source;

          setMicActive(true);
          setMicPermissionDenied(false);
        } catch (err) {
          console.warn('Microphone access was dismissed or is not available. Safely falling back to procedural audio generator:', err);
          setMicActive(false);
          setMicPermissionDenied(true);
        }
      };
      initMic();
    } else {
      cleanupMic();
    }

    return () => {
      cleanupMic();
    };
  }, [signalSource, isStreaming]);

  const cleanupMic = () => {
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setMicActive(false);
  };

  // Mouse event handlers for interactive node dots
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    mouseRef.current.x = e.clientX - rect.left;
    mouseRef.current.y = e.clientY - rect.top;
  };

  const handleMouseLeave = () => {
    mouseRef.current.x = -1000;
    mouseRef.current.y = -1000;
    mouseRef.current.pressed = false;
    dragFromRef.current = null;
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    handleMouseMove(event);
    const mouse = mouseRef.current;
    mouse.pressed = true;
    mouse.downX = mouse.x;
    mouse.downY = mouse.y;
    dragFromRef.current = hitHub.current(mouse.x, mouse.y)?.moduleId ?? null;
  };

  const handleMouseUp = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    handleMouseMove(event);
    const mouse = mouseRef.current;
    const from = dragFromRef.current;
    const to = hitHub.current(mouse.x, mouse.y)?.moduleId;
    mouse.pressed = false;
    dragFromRef.current = null;
    if (!from || !to) return;
    if (from !== to) {
      onChainLinkRef.current?.(from, to);
    } else if (Math.hypot(mouse.x - mouse.downX, mouse.y - mouse.downY) < 6) {
      setActiveModule(from);
      onModuleOpenRef.current?.(from);
    }
  };

  // Canvas drawing loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // design tokens (phase 6 / decision #3): the canvas-drawn graph follows
    // --syn-* just like the DOM, so a re-skin recolors it with no code change
    const hexToRgbStr = (hex: string): string => {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
      if (!m) return '139, 92, 246';
      const n = parseInt(m[1], 16);
      return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
    };
    let ACCENT = '#8b5cf6';
    let ACCENT_RGB = '139, 92, 246';
    let ACCENT_DIM = '#7c3aed';
    let ACCENT_DIM_RGB = '124, 58, 237';
    let ACCENT_DEEP = '#5b21b6';
    let ACCENT_NIGHT = '#2e1065';
    let BG = '#050505';
    // when the background artwork is active this canvas must CLEAR rather than
    // fill, so the hero panel's 10% transparency lets the artwork through (a
    // translucent fill would build up to solid black frame after frame)
    let HERO_CLEAR = false;
    const readTokens = (): boolean => {
      const cs = getComputedStyle(document.documentElement);
      const g = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
      const prev = ACCENT;
      ACCENT = g('--syn-accent', ACCENT);
      ACCENT_RGB = hexToRgbStr(ACCENT);
      ACCENT_DIM = g('--syn-accent-700', ACCENT_DIM);
      ACCENT_DIM_RGB = hexToRgbStr(ACCENT_DIM);
      ACCENT_DEEP = g('--syn-accent-900', ACCENT_DEEP);
      ACCENT_NIGHT = g('--syn-accent-950', ACCENT_NIGHT);
      BG = g('--syn-ink-900', BG);
      HERO_CLEAR = g('--syn-hero-canvas', 'opaque') === 'transparent';
      return ACCENT !== prev;
    };
    readTokens();
    const ga = (a: number) => `rgba(${ACCENT_RGB}, ${a})`;
    const gd = (a: number) => `rgba(${ACCENT_DIM_RGB}, ${a})`;

    let needsInit = false;

    // Handle resizing using ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (let entry of entries) {
        const { width: w, height: h } = entry.contentRect;
        canvas.width = w * window.devicePixelRatio;
        canvas.height = h * window.devicePixelRatio;
        ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
        needsInit = true;
      }
    });

    if (canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    }

    // -------------------------------------------------------------
    // INITIALIZE OBSIDIAN GRAPH VIEW NODE CONSTALLATIONS
    // -------------------------------------------------------------
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const audioBuffer = new Uint8Array(128);
    let ringRadius = 0;
    let elapsed = 0;
    let previousTime = performance.now();

    const initializeGraph = (w: number, h: number) => {
      nodes.length = 0;
      edges.length = 0;

      // the graph sits RIGHT of centre: the hero opening is wide, and the
      // wordmark occupies its left third
      const cx = w * CORE_X;
      const cy = h / 2;

      /* Cluster palettes. Unselected: violet only, eight shades, each node
         carrying its own opacity so the cluster has depth without a second hue.
         Selected: gold and violet mixed, stored on `glow` so the draw path can
         swap families without a second lookup table. */
      const VIOLET_SHADES = ['#4c1d95', '#5b21b6', '#6d28d9', '#7c3aed', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe'];
      const GOLD_SHADES = ['#7a5c12', '#a8801d', '#d4a72c', '#e8c34a', '#f5da7a', '#ffe9a8'];
      const shadeOf = (list: string[], k: number) => {
        const h = list[Math.abs(k) % list.length];
        const a = 0.45 + ((Math.abs(k) * 37) % 55) / 100;
        return `rgba(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)}, ${a.toFixed(2)})`;
      };
      const vio = (k: number) => shadeOf(VIOLET_SHADES, k);
      const au = (k: number) => shadeOf(GOLD_SHADES, k);
      /* The whole app as a brain: VFX SYNTECH in the middle, EVERY effect in `modules` on a ring around it
         (A → Z, like the effects column — a new effect added to `modules` appears here by itself). The ring is
         a circle around the core; the more hubs, the smaller the nodes and the
         satellite clusters, so the whole constellation always fits inside the canvas. */
      const hubModules = [...modules].sort((a, b) => a.name.localeCompare(b.name));
      const nHubs = Math.max(1, hubModules.length);
      const fit = Math.min(1, Math.sqrt(6 / nHubs));      // 1 up to 6 hubs, ~0.77 for 10
      const baseScale = Math.min(w, h) / 600 * 1.5;       // the core and the backdrop stars keep their size
      const scale = baseScale * fit;
      // Fit the three orbital lanes inside the space beside the wordmark.
      const ringR = Math.max(36, Math.min(h * 0.30, w * 0.24));
      ringRadius = ringR;
      // Add central master core node representing the root index.md / Obsidian Vault main core
      const coreIdx = 0;
      nodes.push({
        id: 'system_core',
        label: 'VFX SYNTECH',
        x: cx,
        y: cy,
        offsetX: 0,
        offsetY: 0,
        targetX: cx,
        targetY: cy,
        size: 8.1 * scale,
        baseSize: 8.1 * scale,
        color: '#ffffff',
        glow: ACCENT,
        pulseSpeed: 0.02,
        pulsePhase: 0,
      });

      // Create primary hubs
      hubModules.forEach((hub, i) => {
        const orbit = planetOrbit(ringR, 0, i);
        const angle = planetAngle(0, i, nHubs);
        const { x: hx, y: hy } = planetPoint({ x: cx, y: cy }, orbit, angle);
        const hubIdx = nodes.length;
        // satellites fan out AWAY from the core (the real outward direction from the core)
        const outAngle = Math.atan2(hy - cy, hx - cx);

        nodes.push({
          id: hub.id,
          moduleId: hub.id,
          label: hub.name,
          hubIndex: i,
          x: hx,
          y: hy,
          offsetX: 0,
          offsetY: 0,
          targetX: hx,
          targetY: hy,
          size: 6.5 * scale,
          baseSize: 6.5 * scale,
          color: ACCENT,
          glow: ACCENT,
          pulseSpeed: 0.03 + i * 0.005,
          pulsePhase: Math.random() * Math.PI,
        });

        // Link Hub to Central Core
        edges.push({
          source: coreIdx,
          target: hubIdx,
        });

        // Generate satellite clusters branching out from this hub
        const numSatellites = Math.round((14 + Math.floor(Math.random() * 6)) * Math.min(1, 7 / nHubs)); // 14–19 with 5 hubs, ~10–13 with 10
        for (let s = 0; s < numSatellites; s++) {
          const satAngle = outAngle + (Math.random() - 0.5) * (Math.PI / 1.5);
          const satDist = (36 + Math.random() * 60) * scale;
          const sx = hx + Math.cos(satAngle) * satDist;
          const sy = hy + Math.sin(satAngle) * satDist;
          const satIdx = nodes.length;

          // Color palette containing Obsidian neon gold, warm amber, soft grey, white sparkles, and purple nodes
          const rand = Math.random();
          let nodeColor = ACCENT_DIM;
          let nodeGlow = ga(0.2);
          let isPurple = false;

          const k = i * 13 + s * 7;
          if (rand < 0.92) {
            nodeColor = vio(k);                          // idle cluster
            nodeGlow = s % 2 === 0 ? au(k) : vio(k + 3); // when SELECTED
            isPurple = true;
          } else if (rand < 0.96) {
            // Gold spark
            nodeColor = ACCENT;
            nodeGlow = ACCENT;
          }

          const sizeVal = (1.8 + Math.random() * 2.2) * scale;

          nodes.push({
            id: `${hub.id}_sat_${s}`,
            planet: nodes[hubIdx],
            x: sx,
            y: sy,
            offsetX: 0,
            offsetY: 0,
            targetX: sx,
            targetY: sy,
            size: sizeVal,
            baseSize: sizeVal,
            color: nodeColor,
            glow: nodeGlow,
            pulseSpeed: 0.01 + Math.random() * 0.02,
            pulsePhase: Math.random() * Math.PI * 2,
            isPurple,
          });

          // Link satellite to its master hub
          edges.push({
            source: hubIdx,
            target: satIdx,
          });

          // Occasional cross-connections between sibling satellites to form organic cluster mesh
          if (s > 0 && Math.random() > 0.75) {
            edges.push({
              source: satIdx,
              target: satIdx - 1,
            });
          }
        }
      });

      // Generate a few rogue/unconnected isolated floating stars for that dynamic galaxy backdrop
      const numRogue = 15;
      for (let r = 0; r < numRogue; r++) {
        const rx = Math.random() * w;
        const ry = Math.random() * h;
        nodes.push({
          id: `rogue_${r}`,
          x: rx,
          y: ry,
          offsetX: 0,
          offsetY: 0,
          targetX: rx,
          targetY: ry,
          size: (1.2 + Math.random() * 1.5) * baseScale,
          baseSize: (1.2 + Math.random() * 1.5) * baseScale,
          color: ACCENT_DEEP,
          glow: ga(0.08),
          pulseSpeed: 0.01,
          pulsePhase: Math.random() * Math.PI,
        });
      }
    };

    // Trigger initial setup with reasonable defaults
    initializeGraph(600, 400);

    let frameCount = 0;
    const nearestHubIndex = (x: number, y: number) => {
      let closest = -1;
      let distance = 32;
      for (const [index, node] of nodes.entries()) {
        if (!node.moduleId) continue;
        const delta = Math.hypot(node.x - x, node.y - y);
        if (delta >= distance) continue;
        closest = index;
        distance = delta;
      }
      return closest;
    };
    hitHub.current = (x, y) => nodes[nearestHubIndex(x, y)];

    const render = (now: number) => {
      frameCount++;
      const dt = Math.min(0.08, Math.max(0, (now - previousTime) / 1000));
      previousTime = now;
      const w = canvas.width / window.devicePixelRatio;
      const h = canvas.height / window.devicePixelRatio;

      if (w <= 0 || h <= 0) {
        animationRef.current = requestAnimationFrame(render);
        return;
      }

      if (needsInit) {
        initializeGraph(w, h);
        needsInit = false;
      }

      // live re-skin: when the accent token changes, rebuild stored node colors
      if (frameCount % 60 === 0 && readTokens()) {
        initializeGraph(w, h);
      }

      // Clear with absolute deep pitch obsidian background or clean light warm cream background
      // (night + background artwork: clear to transparent so the artwork shows through)
      if (!isDayMode && HERO_CLEAR) {
        ctx.clearRect(0, 0, w, h);
      } else {
        ctx.fillStyle = isDayMode ? '#fbfaf7' : BG;
        ctx.fillRect(0, 0, w, h);
      }

      // Render fine tech grid background to reinforce system blueprints
      ctx.strokeStyle = isDayMode ? '#f0ede6' : '#0d0d0d'; // extremely faint
      ctx.lineWidth = 0.5;
      const gridSize = 40;
      for (let x = 0; x < w; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Check if engine is online
      if (!isStreaming) {
        ctx.fillStyle = isDayMode ? ga(0.05) : ga(0.02);
        for (let i = 0; i < 5; i++) {
          const rh = Math.random() * 3 + 1;
          const ry = Math.random() * h;
          ctx.fillRect(0, ry, w, rh);
        }

        ctx.font = '9px var(--font-mono)';
        ctx.fillStyle = isDayMode ? '#7c3aed' : ACCENT_DEEP;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ENGINE STANDBY // CONSTALLATION GRAPH SLEEPING', w / 2, h / 2 - 15);
        ctx.fillText('CLICK "INITIALIZE STREAM" TO ACTIVATE OBSIDIAN CHANNELS', w / 2, h / 2 + 5);

        // Standby scoping baseline
        ctx.strokeStyle = isDayMode ? '#c4b5fd' : ACCENT_NIGHT;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(30, h / 2);
        for (let x = 30; x < w - 30; x += 1.5) {
          const noise = Math.sin(x * 0.04 + frameCount * 0.015) * 1.2;
          ctx.lineTo(x, h / 2 + noise);
        }
        ctx.stroke();

        animationRef.current = requestAnimationFrame(render);
        return;
      }

      // Read real microphone data or process dynamic simulation levels
      if (micActive && analyserRef.current) {
        analyserRef.current.getByteFrequencyData(audioBuffer);
      } else {
        const speedFactor = signalSource === 'GOLD_NOISE_04' ? 0.35 : 0.07;
        for (let i = 0; i < 128; i++) {
          let val = 0;
          if (signalSource === 'GOLD_NOISE_04') {
            val = Math.sin(i * 0.12 + frameCount * speedFactor) * 25 + (Math.random() * 20);
          } else if (signalSource === 'R_INPUT_CHANNEL_02') {
            val = Math.sin(i * 0.06 + frameCount * speedFactor) * 45 + Math.cos(i * 0.15 - frameCount * 0.05) * 15;
          } else {
            val = Math.sin(i * 0.04 + frameCount * speedFactor) * 60 + Math.sin(i * 0.1) * 10;
          }
          audioBuffer[i] = Math.max(0, Math.min(255, val + 50));
        }
      }

      // Music amplitude impact factor
      const amplitudeFactor = (audioBuffer[10] || 0) / 255.0; // 0.0 to 1.0

      const motion = !reducedMotion.matches;
      if (motion) elapsed += dt;
      const motionTime = motion ? elapsed : 0;
      const phase = graphLoopPhase(motionTime);
      const beat = coreBeat(motionTime);
      const pose = graphPose(motionTime, ringRadius);
      const cx = w * CORE_X;
      const cy = h / 2;
      // Use an elapsed-time envelope for the pointer, so relaxation feels the
      // same on a slow display and on a high refresh rate display.
      const blend = motion ? 1 - Math.exp(-dt * 8) : 1;
      const center = nodes[0];
      const lanes = Array.from({ length: 3 }, (_, i) => planetOrbit(ringRadius, motionTime, i));
      const hubCount = Math.max(1, modules.length);
      const routes = new Map<GraphNode, ReturnType<typeof orbitRoute>>();
      const graphColor = (alpha: number) => ga(isDayMode ? alpha * 1.25 : alpha);
      for (const node of nodes) {
        if (node.hubIndex !== undefined) {
          const orbit = lanes[node.hubIndex % lanes.length];
          const angle = planetAngle(motionTime, node.hubIndex, hubCount);
          const target = motion ? planetPointerOffset(center, orbit, angle, mouseRef.current) : 0;
          node.orbitalNudge = (node.orbitalNudge ?? 0) * (1 - blend) + target * blend;
          const phase = angle + node.orbitalNudge;
          const point = planetPoint(center, orbit, phase);
          node.x = point.x;
          node.y = point.y;
          routes.set(node, orbitRoute(center, orbit, phase, node.hubIndex));
          continue;
        }
        let x = node.targetX;
        let y = node.targetY;
        if (node === center) {
          x = cx + pose.x;
          y = cy + pose.y;
        } else if (node.planet) {
          const planet = node.planet;
          const startAngle = Math.atan2(planet.targetY - cy, planet.targetX - cx);
          const currentAngle = Math.atan2(planet.y - center.y, planet.x - center.x);
          const wandering = Math.sin(phase * 2 + node.pulsePhase)
            - Math.sin(node.pulsePhase);
          const position = graphTransform({ x: x - planet.targetX, y: y - planet.targetY },
            { roll: currentAngle - startAngle + wandering * 0.08 });
          x = planet.x + position.x;
          y = planet.y + position.y;
        }
        const dx = x - mouseRef.current.x;
        const dy = y - mouseRef.current.y;
        const distance = Math.hypot(dx, dy);
        const reach = 78;
        const field = Math.max(0, 1 - distance / reach);
        const strength = node === center ? 9 : 26;
        const repel = motion ? strength * field * field / Math.max(18, distance) : 0;
        node.offsetX += (dx * repel - node.offsetX) * blend;
        node.offsetY += (dy * repel - node.offsetY) * blend;
        node.x = x + node.offsetX;
        node.y = y + node.offsetY;
        const drift = Math.sin(phase * Math.max(1, Math.round(node.pulseSpeed * 145)) + node.pulsePhase);
        node.size = motion && !node.moduleId && node !== nodes[0]
          ? node.baseSize * (1.10 + 0.10 * drift) : node.baseSize;
      }

      // -------------------------------------------------------------
      // HOVER INTERACTIVE NODE DETECTION
      // -------------------------------------------------------------
      const hoveredNodeIdx = nearestHubIndex(mouseRef.current.x, mouseRef.current.y);
      const dragFrom = dragFromRef.current;
      const isLinkDragging = dragFrom !== null && mouseRef.current.pressed;
      canvas.style.cursor = isLinkDragging ? 'crosshair' : hoveredNodeIdx !== -1 ? 'pointer' : 'default';

      for (const orbit of lanes) drawPlanetOrbit(ctx, center, orbit, graphColor);

      // -------------------------------------------------------------
      // DRAW EDGES (THE CONSTALLATION WEB FILAMENTS)
      // -------------------------------------------------------------
      ctx.lineWidth = 0.5;
      const moduleIds = modules.map((m) => m.id);
      edges.forEach((edge) => {
        const srcNode = nodes[edge.source];
        const tgtNode = nodes[edge.target];

        const getHubId = (n: GraphNode): string | undefined => {
          if (n.moduleId) return n.moduleId;
          return moduleIds.find((id) => n.id.startsWith(id));
        };

        const srcHubId = getHubId(srcNode);
        const tgtHubId = getHubId(tgtNode);
        const filamentHubId = srcHubId || tgtHubId;

        const isActiveFilament = filamentHubId === activeModule;

        const route = edge.source === 0 ? routes.get(tgtNode) : undefined;
        if (route) {
          drawOrbitRoute(ctx, route);
        } else {
          ctx.beginPath();
          ctx.moveTo(srcNode.x, srcNode.y);
          ctx.lineTo(tgtNode.x, tgtNode.y);
        }

        if (isActiveFilament) {
          // Glow filaments bright gold on active module selection
          ctx.strokeStyle = isDayMode ? 'rgba(139, 92, 246, 0.75)' : ga(0.55);
          ctx.lineWidth = 1.0 + (amplitudeFactor * 0.6);
        } else if (filamentHubId) {
          // Other 4 modules have their connections beautifully visible with standard gold filaments
          ctx.strokeStyle = isDayMode ? 'rgba(139, 92, 246, 0.28)' : ga(0.18);
          ctx.lineWidth = 0.65;
        } else {
          // Extremely faint obsidian web structure otherwise
          ctx.strokeStyle = isDayMode ? gd(0.12) : gd(0.06);
          ctx.lineWidth = 0.45;
        }
        ctx.stroke();

        // Pulsing electric signal impulses traversing along the filaments (fade-in and fade-out smoothly, continuous flow)
        if (route) return;
        if (!motion) return;
        if (isActiveFilament) {
          const travelProg = (motionTime / 1.25) % 1;
          const px = srcNode.x + (tgtNode.x - srcNode.x) * travelProg;
          const py = srcNode.y + (tgtNode.y - srcNode.y) * travelProg;
          const alpha = Math.sin(travelProg * Math.PI); // Smooth organic sine envelope (0 -> 1 -> 0)
          ctx.beginPath();
          ctx.arc(px, py, 1.2, 0, Math.PI * 2);
          ctx.fillStyle = isDayMode ? `rgba(139, 92, 246, ${alpha * 0.95})` : `rgba(255, 255, 255, ${alpha * 0.95})`;
          ctx.fill();
        } else if (filamentHubId) {
          // Desynchronize the ambient signals using a unique offset for each edge index
          const edgeOffset = (edge.source * 17 + edge.target * 31) % 110;
          const travelProg = ((motionTime * 60 + edgeOffset) % 110) / 110;
          const px = srcNode.x + (tgtNode.x - srcNode.x) * travelProg;
          const py = srcNode.y + (tgtNode.y - srcNode.y) * travelProg;
          const alpha = Math.sin(travelProg * Math.PI) * 0.5; // Smooth subtle glow
          ctx.beginPath();
          ctx.arc(px, py, 0.85, 0, Math.PI * 2);
          ctx.fillStyle = isDayMode ? `rgba(139, 92, 246, ${alpha})` : ga(alpha);
          ctx.fill();
        }
      });

      // -------------------------------------------------------------
      // DRAW TRAVELING HEARTBEAT PULSES (White center with outer halo, smooth fade transitions)
      // -------------------------------------------------------------
      for (const [planet, route] of routes) {
        drawOrbitPulse(ctx, route, motionTime, planet.hubIndex!, graphColor, isDayMode);
      }

      // -------------------------------------------------------------
      // DRAW THE SIGNAL CHAIN (bright persistent links between chained
      // hubs, flowing signal dots + arrowheads) AND THE LIVE LINK DRAG
      // -------------------------------------------------------------
      const chainIds = chainRef.current ?? [];
      for (let ci = 0; ci < chainIds.length - 1; ci++) {
        const a = nodes.find((n) => n.moduleId === chainIds[ci]);
        const b = nodes.find((n) => n.moduleId === chainIds[ci + 1]);
        if (!a || !b) continue;
        ctx.save();
        ctx.strokeStyle = isDayMode ? 'rgba(139, 92, 246, 0.9)' : ga(0.9);
        ctx.lineWidth = 1.8;
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.shadowBlur = 0;
        // direction arrowhead at 62% of the link
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const axp = a.x + (b.x - a.x) * 0.62;
        const ayp = a.y + (b.y - a.y) * 0.62;
        ctx.fillStyle = isDayMode ? '#8b5cf6' : ACCENT;
        ctx.beginPath();
        ctx.moveTo(axp + Math.cos(ang) * 6, ayp + Math.sin(ang) * 6);
        ctx.lineTo(axp + Math.cos(ang + 2.5) * 5, ayp + Math.sin(ang + 2.5) * 5);
        ctx.lineTo(axp + Math.cos(ang - 2.5) * 5, ayp + Math.sin(ang - 2.5) * 5);
        ctx.closePath();
        ctx.fill();
        // flowing signal dot
        const flow = motion ? (motionTime + ci * 0.5) % 1 : 0.5;
        const fx = a.x + (b.x - a.x) * flow;
        const fy = a.y + (b.y - a.y) * flow;
        ctx.fillStyle = isDayMode ? `rgba(120, 80, 10, ${Math.sin(flow * Math.PI)})` : `rgba(255, 255, 255, ${Math.sin(flow * Math.PI)})`;
        ctx.beginPath();
        ctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (isLinkDragging) {
        const fromNode = nodes.find((node) => node.moduleId === dragFrom);
        if (fromNode) {
          ctx.save();
          ctx.strokeStyle = isDayMode ? 'rgba(139, 92, 246, 0.85)' : ga(0.85);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(fromNode.x, fromNode.y);
          ctx.lineTo(mouseRef.current.x, mouseRef.current.y);
          ctx.stroke();
          ctx.setLineDash([]);
          // snap ring on the hovered target hub
          if (hoveredNodeIdx !== -1 && nodes[hoveredNodeIdx].moduleId !== dragFrom) {
            const tgt = nodes[hoveredNodeIdx];
            ctx.strokeStyle = isDayMode ? '#7c3aed' : '#ffffff';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(tgt.x, tgt.y, tgt.size + 9, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // -------------------------------------------------------------
      // DRAW GRAPH NODES (SPARKLES & HUBS)
      // -------------------------------------------------------------
      nodes.forEach((node, i) => {
        const isHub = !!node.moduleId;
        const isSystemCore = node.id === 'system_core';
        const isSelectedActive = node.moduleId === activeModule;
        
        // Highlight active cluster satellites
        const isSatelliteOfActive = (!!activeModule && node.id.startsWith(activeModule));
        const flash = isHub ? orbitArrival(motionTime, node.hubIndex ?? 0) : 0;

        const drawSize = node.size * (isSystemCore ? beat.scale : 1 + flash * 0.13);
        ctx.save();

        if (isSystemCore || isHub) {
          const hovered = hoveredNodeIdx === i;
          const response = Math.min(1, flash + (hovered ? 0.55 : 0) + (isSelectedActive ? 0.22 : 0));
          drawGraphSphere(ctx, node, drawSize, node.hubIndex ?? -1, GRAPH_MATERIAL, isDayMode,
            isSystemCore ? beat.light : response);
          if (hovered || isSelectedActive) {
            ctx.strokeStyle = ga(hovered ? 0.8 : 0.46);
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.arc(node.x, node.y, drawSize + 3, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          // Satellite subnodes - Continuous smooth alpha-blended transition for energy flash (no branch popping!)
          let baseColor = node.color || (isDayMode ? 'rgba(160, 150, 135, 0.55)' : 'rgba(120, 110, 95, 0.45)');
          
          if (isSatelliteOfActive) {
            baseColor = node.glow || 'rgba(235, 214, 125, 0.9)';
          } else if (node.isPurple) {
            baseColor = node.color || '#8b5cf6';
          }
          
          ctx.beginPath();
          ctx.arc(node.x, node.y, drawSize, 0, Math.PI * 2);
          ctx.fillStyle = baseColor;
          ctx.fill();
        }

        // -------------------------------------------------------------
        // NODE TEXT LABELS / LABELS (Draw beautifully in HUD cards)
        // -------------------------------------------------------------
        if (node.label) {
          const isCore = node.id === 'system_core';
          const drawLabel = isCore || isHub || (hoveredNodeIdx === i);

          if (drawLabel) {
            ctx.restore();
            ctx.save();
            
            // Layout placement parameters
            // ten hub labels share a short opening: in a small window they shrink with it (core label unchanged)
            const lk = isCore ? 1 : Math.max(0.7, Math.min(1, h / 520));
            const labelYOffset = isCore ? -26 : 22 * lk;
            ctx.font = isCore ? 'bold 15px var(--font-mono)' : `bold ${(12 * lk).toFixed(1)}px var(--font-mono)`;
            ctx.fillStyle = isSelectedActive || isCore ? (isDayMode ? '#000000' : '#ffffff') : ACCENT;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            const textWidth = ctx.measureText(node.label).width;
            const padX = 10 * lk;
            const padY = 6 * lk;

            // Draw clean background pill container
            ctx.fillStyle = isDayMode ? 'rgba(255, 255, 255, 0.92)' : 'rgba(5, 5, 5, 0.85)';
            ctx.strokeStyle = isSelectedActive || isCore ? ACCENT : ga(0.4);
            ctx.lineWidth = 0.8;
            
            const rx = node.x - textWidth / 2 - padX;
            const ry = node.y + labelYOffset - (isCore ? 7 : 6 * lk) - padY;
            const rw = textWidth + padX * 2;
            const rh = (isCore ? 15 : 12 * lk) + padY * 2;

            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, rh, 4);
            ctx.fill();
            ctx.stroke();

            // Text print
            ctx.fillStyle = isSelectedActive || isCore ? (isDayMode ? '#222222' : '#ffffff') : (isDayMode ? '#7c3aed' : ACCENT);
            ctx.fillText(node.label, node.x, node.y + labelYOffset);
          }
        }

        ctx.restore();
      });

      animationRef.current = requestAnimationFrame(render);
    };

    animationRef.current = requestAnimationFrame(render);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      resizeObserver.disconnect();
      hitHub.current = () => undefined;
    };
  }, [activeModule, modules, signalSource, isStreaming, micActive, isDayMode]);

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
    >
      <canvas ref={canvasRef} data-testid="brain-graph" className="absolute inset-0 w-full h-full block" />

      {micPermissionDenied && signalSource === 'MIC_AUDIO_03' && (
        <div className="absolute inset-x-4 bottom-14 flex items-center gap-2 px-3 py-2 bg-red-950/80 border border-red-900/40 text-red-200 rounded font-mono text-xs">
          <span>⚠️ Access to microphone was denied. Using procedural generator.</span>
        </div>
      )}
    </div>
  );
}
