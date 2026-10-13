import { d, std } from 'typegpu';

/**
 * A 2D flame standing on a fingertip, adapted from XorDev's "LAUNCH" shader
 * (https://x.com/XorDev/status/1950699117367189854). Kept from it: the turbulence,
 * sines stacked at rising frequencies that bend the shape like a fluid, stronger
 * higher up; light that falls off as 1 / distance to a surface, which draws thin
 * glowing filaments; and HDR colour that the tonemapper bleaches to yellow-white.
 * Dropped: the 3D raymarch and the rocket.
 */
export const Flame = d.struct({
  /** Base of the flame on the displayed square, 0..1 */
  position: d.vec2f,
  /** One flame unit, in square units: the flame is about 2.6 units tall */
  size: d.f32,
  /** 0..1, finger fade times ignition */
  strength: d.f32,
});

const FLAME_HEIGHT = 2.6;
const TURBULENCE_OCTAVES = 6;
const FILAMENT_LAYERS = 3;
const RISE_SPEED = 3.2;
/** Thickness of a filament, in flame units */
const FILAMENT_WIDTH = 0.06;
const BODY_COLOR = d.vec3f(3, 1.05, 0.25);
const CORE_COLOR = d.vec3f(0.8, 0.4, 1.8);
const GLOW_COLOR = d.vec3f(1, 0.42, 0.12);

/** XorDev's turbulence: each octave nudges the point by a sine of the other axis, scrolling upward */
function turbulence(p: d.v2f, height: number, seed: number, time: number): d.v2f {
  'use gpu';
  let q = d.vec2f(p);
  for (let octave = 1; octave <= TURBULENCE_OCTAVES; octave++) {
    const frequency = d.f32(octave) + 0.6;
    const sway = (0.34 * (0.2 + height * 1.8)) / frequency;
    q.x += sway * std.sin(q.y * frequency * 1.9 - time * RISE_SPEED * 1.3 + seed * frequency);
    q.y += (0.12 / frequency) * std.sin(q.x * frequency * 1.7 + time * RISE_SPEED + seed);
  }
  return q;
}

/** Light emitted by one flame at uv, in linear HDR, before tonemapping */
export function flameEmission(uv: d.v2f, size: number, base: d.v2f, seed: number, time: number): d.v3f {
  'use gpu';
  // Flame space: origin on the fingertip, y up, one unit = size
  const p = d.vec2f(uv.x - base.x, base.y - uv.y) / size;
  const reach = std.length(p - d.vec2f(0, 1));
  // Far outside the flame only the soft glow is left
  const glow = GLOW_COLOR * (0.06 * std.exp(0 - reach * 1.2));
  // Violet-blue core where the flame touches the finger
  const core = CORE_COLOR * std.exp(0 - std.length(p * d.vec2f(1.2, 1.6) - d.vec2f(0, 0.1)) * 4);
  if (p.y < -1.2 || p.y > 4.2 || std.abs(p.x) > 2.4) {
    return glow + core;
  }

  const height = std.saturate(p.y / FLAME_HEIGHT);
  let filaments = d.f32(0);
  let fill = d.f32(0);
  for (let layer = 0; layer < FILAMENT_LAYERS; layer++) {
    const layerSeed = seed + d.f32(layer) * 2.37;
    // Each layer is a slightly different flame: narrower, taller, phase-shifted
    const stretch = d.vec2f(1 + d.f32(layer) * 0.35, 1 - d.f32(layer) * 0.12);
    let q = turbulence(p * stretch, height, layerSeed, time + d.f32(layer) * 0.37);
    // Layers lean apart as they rise, so the flame fans out into several tongues
    q.x += (d.f32(layer) - 1) * 0.45 * height;

    // Teardrop: wide at the base, a point at the top
    const tipFade = std.saturate(1 - q.y / FLAME_HEIGHT);
    const width = 0.8 * std.pow(tipFade, 0.75) * std.smoothstep(-0.35, 0.4, q.y);
    const edge = std.abs(q.x) - width;
    // Tongues: the upper half breaks into licks that rise and detach
    const licks = 0.5 + 0.5 * std.sin(q.x * 6 + q.y * 4 - time * RISE_SPEED * 2 + layerSeed * 3);
    const breakup = std.mix(d.f32(1), std.smoothstep(0.1, 0.8, licks), std.smoothstep(0.3, 0.85, height));
    const alive = std.smoothstep(-0.25, 0.15, q.y) * breakup * tipFade;

    const filament = FILAMENT_WIDTH / (std.abs(edge) + FILAMENT_WIDTH);
    filaments += filament * filament * alive;
    fill += (1 - std.smoothstep(0 - width, 0.02, edge)) * alive;
  }

  // Hotter low and inside, cooler at the tongues
  const heat = (filaments * 0.8 + fill * 0.4) * (1.25 - height * 0.8);
  return BODY_COLOR * heat + core + glow;
}
