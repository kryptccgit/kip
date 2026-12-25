import type { GlassOptics } from '@samasante/liquid-glass';

// Tuned optics for the hub's glass surfaces, one bag per role.
//
// `strength` is deliberately absent: the library expresses refraction as a
// fraction of the box diagonal, so one number reads as a 4px rim on a button
// and a 50px smear on a full-width hero. Each preset instead names the
// displacement it wants in PIXELS (`bendPx`) and GlassPanel converts that to a
// strength from the measured box, so every surface bends by the same physical
// amount whatever its size.
//
// `frost` here is the backdrop blur in px (material mode). It must be 0 on any
// lens that sits ON TOP of text (the nav pill, the segmented lens): a blurred
// backdrop there is the label under it going soft.

/**
 * Displacement-map raster size, for EVERY lens. Measured in Krypt's Electron
 * apps: Blink re-decodes a backdrop filter's <feImage> map every frame once it
 * is large enough (one 256px map costs ~4 ms/frame whatever the lens size).
 * 64 made the cost vanish; the map is smooth and bilinearly stretched, so it
 * reads the same on a wide bar.
 */
export const GLASS_MAP_SIZE = 64;

// Dispersion (the RGB split) is the expensive part of a lens: it runs the
// displacement three times plus two composites. It is reserved for the sliding
// selection pill; every other preset bends without it.

export type GlassPreset = 'chrome' | 'hero' | 'button' | 'card' | 'pill' | 'modal';

export interface PresetSpec {
  /** Max displacement at the rim, in px. */
  bendPx: number;
  optics: Partial<GlassOptics>;
}

export const GLASS_PRESETS: Record<GlassPreset, PresetSpec> = {
  // The sidebar. Tall panel: no body dome (curvature 0), which is what stops a
  // stretched lens map "blooming an oval"; only a thin rim meniscus bends.
  chrome: {
    bendPx: 9,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.22,
      curvature: 0,
      bend: 0.6,
      bendWidth: 0.1,
      dispersion: 0,
      frost: 22,
      saturate: 1.6,
      sheen: 0.32,
      sheenWidth: 2,
      sheenFalloff: 1.6,
      sheenAngle: 60,
      glow: 0.06,
      glowSpread: 0.6,
      specular: 0.9,
      brightness: 0,
    },
  },
  // The Home hero: a wide banner, so the same flat-centre rim as chrome with a
  // little more bend and sheen, and a lighter frost so more of the backdrop shows through.
  hero: {
    bendPx: 12,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.24,
      curvature: 0,
      bend: 0.55,
      bendWidth: 0.08,
      dispersion: 0,
      frost: 16,
      saturate: 1.7,
      sheen: 0.45,
      sheenWidth: 2,
      sheenFalloff: 1.5,
      sheenAngle: 55,
      glow: 0.08,
      glowSpread: 0.7,
      specular: 1,
      brightness: 0,
    },
  },
  // Hero buttons: a real little dome so the backdrop visibly magnifies.
  button: {
    bendPx: 6,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.55,
      curvature: 0.3,
      bend: 0.55,
      bendWidth: 0.2,
      dispersion: 0,
      frost: 4,
      saturate: 1.5,
      sheen: 0.55,
      sheenWidth: 1.5,
      sheenFalloff: 1.4,
      sheenAngle: 50,
      glow: 0.16,
      glowSpread: 0.7,
      specular: 1.1,
      brightness: 0,
    },
  },
  // Stat tiles and the Home status cards. Frosted enough that the numbers on
  // top stay crisp against a moving backdrop; the rim carries the "glass" read.
  card: {
    bendPx: 10,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.28,
      curvature: 0.08,
      bend: 0.5,
      bendWidth: 0.12,
      dispersion: 0,
      frost: 18,
      saturate: 1.5,
      sheen: 0.38,
      sheenWidth: 2,
      sheenFalloff: 1.5,
      sheenAngle: 55,
      glow: 0.08,
      glowSpread: 0.8,
      specular: 1,
      brightness: 0,
    },
  },
  // The sliding selection lens (nav pill, segmented controls). Sits over the
  // label: zero frost, flat centre (low depth, no dome) so the text in the
  // middle reads crisp while the rim bends and splits colour.
  pill: {
    bendPx: 7,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.3,
      curvature: 0,
      bend: 0.75,
      bendWidth: 0.2,
      dispersion: 0.7,
      frost: 0,
      saturate: 1.25,
      sheen: 0.7,
      sheenWidth: 1.5,
      sheenFalloff: 1.3,
      sheenAngle: 45,
      glow: 0.22,
      glowSpread: 0.6,
      glowFalloff: 0.8,
      specular: 1.15,
      brightness: 0,
    },
  },
  // Dialogs and toasts. Moderate frost: the blur runs BEFORE the displacement,
  // so a thick frost leaves the rim nothing to bend. Legibility comes from the
  // darker modal tint instead.
  modal: {
    bendPx: 18,
    optics: {
      mapSize: GLASS_MAP_SIZE,
      depth: 0.2,
      curvature: 0.04,
      bend: 0.55,
      bendWidth: 0.08,
      dispersion: 0,
      frost: 12,
      saturate: 1.7,
      sheen: 0.42,
      sheenWidth: 2,
      sheenFalloff: 1.5,
      sheenAngle: 50,
      glow: 0.07,
      glowSpread: 0.6,
      specular: 1,
      brightness: 0,
    },
  },
};

/** The dark glass body every tinted surface sits on, so text keeps its
 *  contrast whatever is behind it. The colours and how solid they are follow the
 *  person's look (src/lib/look.ts). */
const BODY = 'linear-gradient(160deg, rgb(var(--k-card-1) / var(--k-body-a1)), rgb(var(--k-card-2) / var(--k-body-a2)))';
/** Black under the glass, as a last layer of its own: only there over a bright backdrop of the person's (bgVars). */
const UNDER = ' var(--k-under,)';

/** Tints (the translucent colour IS the glass tint in material mode: an
 *  opaque one hides the refraction entirely). */
export const GLASS_TINTS = {
  chrome: `linear-gradient(180deg, rgb(var(--k-chrome-1) / var(--k-chrome-a1)), rgb(var(--k-chrome-2) / var(--k-chrome-a2)))${UNDER}`,
  card: `${BODY}${UNDER}`,
  button: 'linear-gradient(180deg, rgb(var(--k-ink) / 0.10), rgb(var(--k-ink) / 0.03))',
  pill: 'linear-gradient(180deg, rgb(var(--k-ink) / 0.16), rgb(var(--k-ink) / 0.08))',
  // Nearly solid: at 0.86 the page behind could be read through a dialog's text.
  modal: 'linear-gradient(170deg, rgb(var(--k-modal-1) / 0.96), rgb(var(--k-modal-2) / 0.98))',
  // The Home hero: a faint white sheen over a dark body.
  hero: `linear-gradient(160deg, rgb(var(--k-ink) / 0.06), rgb(var(--k-ink) / 0.01) 60%), linear-gradient(160deg, rgb(var(--k-hero-1) / var(--k-hero-a1)), rgb(var(--k-hero-2) / var(--k-hero-a2)))${UNDER}`,
  // Autopilot on: a brighter sheen, card-dark underneath.
  brand: `linear-gradient(160deg, rgb(var(--k-ink) / 0.07), rgb(var(--k-ink) / 0.01) 60%), ${BODY}${UNDER}`,
  warn: `linear-gradient(160deg, rgba(245,158,11,0.13), rgba(245,158,11,0.02) 60%), ${BODY}${UNDER}`,
  good: `linear-gradient(160deg, rgba(16,185,129,0.09), rgba(16,185,129,0.01) 60%), ${BODY}${UNDER}`,
} as const;
