/*
 * LAB PRESETS — a saved chain (localStorage, CLAUDE.md rule 7).
 *
 * v2 (LAB v2, 2026-10-28): the chain order + every node's own panel snapshot,
 * in the exact format the effect's SYNTECH-BRIDGE saves (SynLab.getSettings),
 * so a preset restores each effect as if the operator had set it by hand.
 *
 * v1 (the SynEngine Lab, before 2026-10-28) stored ParamBus bases / routes
 * that mean nothing to the real effects: such a preset still loads its chain
 * ORDER, and the Lab says its effect settings were not restored.
 */

import type { ModuleId } from '../types';
import { MODULE_IDS } from '../ai/contract';

export const PRESETS_KEY = 'syntech.chainPresets';
/** a list that could not be read (whole or in part), put aside as it was before the first write over it */
export const PRESETS_DAMAGED_KEY = 'syntech.chainPresets.damaged';

export interface ChainPresetV2 {
  v: 2;
  name: string;
  chain: ModuleId[];
  settings: Partial<Record<ModuleId, unknown>>;
  savedAt: number;
}

/** what an old (v1) entry may carry — only its order is still meaningful */
interface LegacyPreset {
  name: string;
  savedAt?: number;
  order?: string[];
  enabled?: string[];
}

export type StoredPreset = ChainPresetV2 | LegacyPreset;

const isModule = (id: unknown): id is ModuleId => typeof id === 'string' && (MODULE_IDS as readonly string[]).includes(id);

export const isV2 = (p: StoredPreset): p is ChainPresetV2 => (p as ChainPresetV2).v === 2;

/** the wired order a preset asks for (v1: its enabled effects in rack order) */
export function presetChain(p: StoredPreset): ModuleId[] {
  if (isV2(p)) return (Array.isArray(p.chain) ? p.chain : []).filter(isModule);
  const enabled = Array.isArray(p.enabled) ? p.enabled : [];
  const order = Array.isArray(p.order) ? p.order : enabled;
  return order.filter((id) => enabled.includes(id)).filter(isModule);
}

const parsePresets = (raw: string): { list: StoredPreset[]; whole: boolean } => {
  try {
    const all: unknown = JSON.parse(raw);
    if (!Array.isArray(all)) return { list: [], whole: false };
    const list = all.filter((p) => p && typeof p.name === 'string');
    return { list, whole: list.length === all.length };
  } catch {
    return { list: [], whole: false };
  }
};

export function readPresets(): StoredPreset[] {
  try { return parsePresets(localStorage.getItem(PRESETS_KEY) ?? '[]').list; } catch { return []; }
}

/** false = nothing was written (the storage is full or blocked): what was saved before is still there */
export function writePresets(list: StoredPreset[]): boolean {
  try {
    const old = localStorage.getItem(PRESETS_KEY);
    if (old !== null && !parsePresets(old).whole) {
      localStorage.setItem(PRESETS_DAMAGED_KEY, old);
      if (localStorage.getItem(PRESETS_DAMAGED_KEY) !== old) return false;
    }
    const next = JSON.stringify(list);
    localStorage.setItem(PRESETS_KEY, next);
    return localStorage.getItem(PRESETS_KEY) === next;
  } catch {
    return false;
  }
}
