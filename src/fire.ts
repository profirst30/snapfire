import type { TrackedHand } from './hands/tracker.ts';
import type { LightState } from './light-injection/renderer.ts';

/** Time for one flame to appear or vanish */
const FINGER_FADE_MS = 150;
/** Time for every flame to come up after ignition, or die out after the off snap */
const IGNITION_FADE_MS = 200;
/** Light from one flame; several flames add up */
const FLAME_INTENSITY = 0.7;
/** How far in front of the fingertip the light floats */
const FLAME_LIFT = 0.08;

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
  position: readonly [number, number];
  handSize: number;
  fade: number;
  target: number;
}

/** Tracks which fingertips burn, with fades, from one frame of hands to the next */
export class FireState {
  #lit = false;
  #ignition = 0;
  #lastTime: number | undefined;
  readonly #tracks = new Map<string, FlameTrack>();

  get lit(): boolean {
    return this.#lit;
  }

  toggle(): void {
    this.#lit = !this.#lit;
  }

  /** @param time milliseconds */
  update(hands: readonly TrackedHand[], time: number): void {
    const elapsed = this.#lastTime === undefined ? 0 : time - this.#lastTime;
    this.#lastTime = time;

    for (const track of this.#tracks.values()) {
      track.target = 0;
    }
    hands.forEach((hand, handIndex) => {
      for (const tip of hand.fingertips) {
        const key = `${hand.id}:${tip.finger}`;
        const track = this.#tracks.get(key) ?? { hand: handIndex, position: tip.position, handSize: hand.size, fade: 0, target: 0 };
        track.hand = handIndex;
        track.position = tip.position;
        track.handSize = hand.size;
        track.target = tip.extended ? 1 : 0;
        this.#tracks.set(key, track);
      }
    });

    for (const [key, track] of this.#tracks) {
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

  lights(): LightState[] {
    return this.flames.map((flame) => ({
      position: flame.position,
      lift: FLAME_LIFT,
      intensity: FLAME_INTENSITY * flame.strength,
      hand: flame.hand,
    }));
  }
}

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}
