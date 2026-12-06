import type { TrackedHand } from './hands/tracker.ts';
import type { FlameState, LightState } from './light-injection/renderer.ts';

/** Time for one flame to appear or vanish */
const FINGER_FADE_MS = 150;
/** Time for every flame to come up after ignition, or die out after the off snap */
const IGNITION_FADE_MS = 200;
/** Light from one flame; several flames add up */
const FLAME_INTENSITY = 0.7;
/** How far in front of the fingertip the light floats */
const FLAME_LIFT = 0.08;
/** Flame unit relative to the hand (wrist to middle knuckle): the flame stands about 1.3 hands tall */
const FLAME_SCALE = 0.5;
/** Hands are tracked on some frames only; flames coast on their last velocity for at most this long */
const MAX_PREDICTION_MS = 80;
/** Ignition flares up before settling, like a match */
const FLASH_BOOST = 0.5;
const FLASH_MS = 150;
/** How much each flame's light wavers */
const FLICKER = 0.18;

export interface Flame {
  readonly key: string;
  readonly hand: number;
  readonly position: readonly [number, number];
  /** Wrist to middle knuckle of its hand, in square units */
  readonly handSize: number;
  /** 0..1: finger fade times the global ignition */
  readonly strength: number;
}

interface FlameTrack {
  hand: number;
  /** Where the fingertip was at the last detection, and how fast it moved, per ms */
  detected: readonly [number, number];
  velocity: readonly [number, number];
  detectedAt: number;
  /** Predicted position for the current frame */
  position: readonly [number, number];
  handSize: number;
  fade: number;
  target: number;
}

/** Tracks which fingertips burn, with fades, from one frame of hands to the next */
export class FireState {
  #lit = false;
  #ignition = 0;
  #flashStart = -Infinity;
  #now = 0;
  #lastTime: number | undefined;
  readonly #tracks = new Map<string, FlameTrack>();

  get lit(): boolean {
    return this.#lit;
  }

  /** @param time milliseconds */
  toggle(time: number): void {
    this.#lit = !this.#lit;
    if (this.#lit) {
      this.#flashStart = time;
    }
  }

  /** 1 normally, up to 1 + FLASH_BOOST right after ignition */
  #flash(): number {
    return 1 + FLASH_BOOST * Math.max(0, 1 - (this.#now - this.#flashStart) / FLASH_MS);
  }

  /** Takes a fresh detection. @param time milliseconds */
  update(hands: readonly TrackedHand[], time: number): void {
    for (const track of this.#tracks.values()) {
      track.target = 0;
    }
    hands.forEach((hand, handIndex) => {
      for (const tip of hand.fingertips) {
        const key = `${hand.id}:${tip.finger}`;
        const previous = this.#tracks.get(key);
        const since = previous ? time - previous.detectedAt : 0;
        const velocity: [number, number] =
          previous && since > 0
            ? [(tip.position[0] - previous.detected[0]) / since, (tip.position[1] - previous.detected[1]) / since]
            : [0, 0];
        this.#tracks.set(key, {
          hand: handIndex,
          detected: tip.position,
          velocity,
          detectedAt: time,
          position: tip.position,
          handSize: hand.size,
          fade: previous?.fade ?? 0,
          target: tip.extended ? 1 : 0,
        });
      }
    });
    this.tick(time);
  }

  /** Advances fades and predicted positions; call every rendered frame. @param time milliseconds */
  tick(time: number): void {
    const elapsed = this.#lastTime === undefined ? 0 : Math.max(0, time - this.#lastTime);
    this.#lastTime = time;
    this.#now = time;

    for (const [key, track] of this.#tracks) {
      const ahead = Math.min(time - track.detectedAt, MAX_PREDICTION_MS);
      track.position = [
        track.detected[0] + track.velocity[0] * ahead,
        track.detected[1] + track.velocity[1] * ahead,
      ];
      track.fade = approach(track.fade, track.target, elapsed / FINGER_FADE_MS);
      if (track.fade <= 0 && track.target === 0) {
        this.#tracks.delete(key);
      }
    }
    this.#ignition = approach(this.#ignition, this.#lit ? 1 : 0, elapsed / IGNITION_FADE_MS);
  }

  get flames(): Flame[] {
    const flames: Flame[] = [];
    for (const [key, track] of this.#tracks) {
      const strength = track.fade * this.#ignition;
      if (strength > 0.001) {
        flames.push({ key, hand: track.hand, position: track.position, handSize: track.handSize, strength });
      }
    }
    return flames;
  }

  flameStates(): FlameState[] {
    const flash = this.#flash();
    return this.flames.map((flame) => ({
      position: flame.position,
      size: flame.handSize * FLAME_SCALE * (0.85 + 0.15 * flash),
      strength: flame.strength * flash,
    }));
  }

  lights(): LightState[] {
    const flash = this.#flash();
    const seconds = this.#now / 1000;
    return this.flames.map((flame, index) => ({
      position: flame.position,
      lift: FLAME_LIFT,
      intensity: FLAME_INTENSITY * flame.strength * flash * (1 - FLICKER + FLICKER * flicker(seconds, index)),
      hand: flame.hand,
    }));
  }
}

/** Irregular 0..1 wobble: three sines at unrelated rates */
function flicker(seconds: number, seed: number): number {
  const wave =
    Math.sin(seconds * 13.1 + seed * 1.7) * 0.5 +
    Math.sin(seconds * 23.7 + seed * 4.1) * 0.3 +
    Math.sin(seconds * 7.3 + seed * 2.9) * 0.2;
  return 0.5 + 0.5 * wave;
}

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}
