/* THE CAGE — the operator's artwork as the app's chrome.
 *
 * The artwork divides the sections; there is no gel slab and no coloured LEDs
 * between them any more. It stretches to fill any window (no black bands), and
 * because every section is positioned in FRACTIONS of the viewport, they track
 * that stretch with no JavaScript and no resize listener.
 *
 * The geometry is generated — see holes.generated.ts. Nothing here is typed by
 * hand, and no rectangle may be nudged "by eye": rebuild it from the artwork.
 *
 * Layering, bottom to top:
 *   0  the bed              black in BOTH themes
 *   1  the day backdrops    one warm-ivory plane per opening that hosts a panel
 *   2  the raw-video corner the A/B reference, bottom right
 *   5  the panels           positioned into their openings
 *   9  the cage             ONE image, on top, masking everything into the
 *                           organic holes. No blend mode, no filter, no
 *                           animation — that is the frame-cost contract.
 */
import type { CSSProperties } from 'react';
import { HOLES, type Hole } from './holes.generated';

export { HOLES };
export type { Hole };

/** Warm ivory. In day mode every panel opening gets this behind the cage, so the
 *  panel's surface fills its whole organic hole instead of leaving a black rim
 *  (which the operator rejected). Empty openings keep the black bed. */
export const CAGE_SURFACE = '#fbfaf7';

/** The bed is black in BOTH themes. A light bed against cream panels drew a halo
 *  in every part of an opening the panel did not cover. */
export const CAGE_BED = '#000000';

const pct = (v: number) => `${(v * 100).toFixed(4)}%`;

/**
 * Pin an element into one of the cage's openings.
 *
 * `inset` pulls the box in by a few px on every side: the panels carry their own
 * 16px radius, and the openings are organic, so a hair of clearance keeps a
 * corner from poking out from under the material.
 */
export function cageBox(r: Hole, inset = 5, zIndex = 5): CSSProperties {
  return {
    position: 'fixed',
    margin: 0,
    zIndex,
    left: `calc(${pct(r.x)} + ${inset}px)`,
    top: `calc(${pct(r.y)} + ${inset}px)`,
    width: `calc(${pct(r.w)} - ${inset * 2}px)`,
    height: `calc(${pct(r.h)} - ${inset * 2}px)`,
  };
}

/**
 * The Gemini panel box, bled out under the frame on the left, right and bottom.
 *
 * The cage artwork's organic opening is bigger than HOLES.gemini: its bounding
 * box (HOLES.boxes.gemini) rests on the opening's outermost pixel, and the frame
 * image (z 9) hides anything beyond it. The panel box therefore runs to that
 * bounding box on three sides (so its header line, composer line and composer
 * face reach the frame) while keeping its TOP exactly where cageBox puts it.
 * No border: the 1px that used to sit inside is folded into the bleed amounts
 * (and into the header's top padding), so no content moves.
 */
const GB = HOLES.boxes.gemini;
const GEMINI_INSET = 5;
const GEMINI_BORDER = 1;
const gemTop = `calc(${pct(HOLES.gemini.y)} + ${GEMINI_INSET}px)`;
export function geminiBleedBox(zIndex = 5): CSSProperties {
  return {
    position: 'fixed',
    margin: 0,
    zIndex,
    left: pct(GB.x),
    top: gemTop,
    width: pct(GB.w),
    height: `calc(${pct(GB.y + GB.h)} - ${gemTop})`,
    '--gem-bleed-l': GEMINI_BLEED_L,
    '--gem-bleed-r': GEMINI_BLEED_R,
    '--gem-bleed-b': GEMINI_BLEED_B,
  } as CSSProperties;
}

/**
 * A plane sitting BEHIND the cage, ending on material where the frame hides it.
 * Used for the day backdrops and the raw-video corner. No inset: these are the
 * openings' own bounding boxes, and each of their edges rests on the region's
 * outermost pixel — pull them in and the edge lands inside the hole, where it
 * reads as a straight cut through the artwork.
 */
export function cagePlane(r: Hole, zIndex: number): CSSProperties {
  return {
    position: 'fixed',
    zIndex,
    left: pct(r.x),
    top: pct(r.y),
    width: pct(r.w),
    height: pct(r.h),
    pointerEvents: 'none',
  };
}

/** The openings that host a panel: by day each one gets its own ivory backdrop. */
const { meter, ...dayPanels } = HOLES.boxes;
export const DAY_BACKDROPS: Hole[] = Object.values(dayPanels);
export const METER_BACKDROP: Hole = meter;

/** The bottom-right corner opening — the raw-video reference. Lit whole by day. */
export const VIDEO_BOX: Hole = HOLES.videoBoxes[0];

/**
 * GEMINI_FLOOR_Y — where the black of the Gemini opening ENDS at the bottom
 * (the cage material starts), as a fraction of the viewport height, measured at
 * the centre column of the API-key card. Across the card's width it ranges
 * 0.9174..0.9205 (the far right edge curls up into the corner: 0.9091), so the
 * centre column is the card's own floor. Measured from public/assets/cage.webp,
 * not nudged by eye. Regenerate with:
 *   NODE_PATH=/opt/node22/lib/node_modules node tools/frame/measure-gemini-floor.cjs
 */
export const GEMINI_FLOOR_Y = 0.9194;

/**
 * How far the floor lies BELOW the bottom of the Gemini panel's scroll area
 * (positive) or above it (negative), as a CSS length. The panel box ends at
 * (y + h) * 100vh - 5px (cageBox inset), and its 1px border sits inside that.
 * Since the bleed (geminiBleedBox) the box itself reaches further down under the
 * frame, but the scroll areas take --gem-bleed-b back as a bottom margin, so their
 * bottom is still exactly that old edge and this value is unchanged.
 * AiDirector's key form uses it to centre the card between the header's violet
 * line and the floor rather than between the line and the panel's own bottom.
 */
export const GEMINI_FLOOR_BELOW_SCROLL = `calc(${((GEMINI_FLOOR_Y - (HOLES.gemini.y + HOLES.gemini.h)) * 100).toFixed(4)}vh + 6px)`;

/** Distance from the bbox edge to the OLD panel content edge (inset + border). */
const gemEdge = GEMINI_INSET + GEMINI_BORDER;
export const GEMINI_BLEED_L = `calc(${((HOLES.gemini.x - GB.x) * 100).toFixed(4)}vw + ${gemEdge}px)`;
export const GEMINI_BLEED_R = `calc(${((GB.x + GB.w - (HOLES.gemini.x + HOLES.gemini.w)) * 100).toFixed(4)}vw + ${gemEdge}px)`;
export const GEMINI_BLEED_B = `calc(${((GB.y + GB.h - (HOLES.gemini.y + HOLES.gemini.h)) * 100).toFixed(4)}vh + ${gemEdge}px)`;
