import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { OneEuroFilter } from './one-euro.ts';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** MediaPipe landmark indices */
const WRIST = 0;
const MIDDLE_MCP = 9;
const PINKY_MCP = 17;

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];

/** Tip, the joint below it, and the knuckle, per finger */
const FINGER_JOINTS: Record<Finger, { tip: number; joint: number; knuckle: number }> = {
  thumb: { tip: 4, joint: 3, knuckle: 2 },
  index: { tip: 8, joint: 6, knuckle: 5 },
  middle: { tip: 12, joint: 10, knuckle: 9 },
  ring: { tip: 16, joint: 14, knuckle: 13 },
  pinky: { tip: 20, joint: 18, knuckle: 17 },
};

/** A finger counts as extended when its tip is this much further from the wrist than its middle joint */
const EXTENDED_RATIO = 1.12;
/** The thumb is extended when its tip clears the pinky knuckle by this much more than its own knuckle does */
const THUMB_RATIO = 1.25;
/** Once extended, a finger must fold this much below the threshold to count as folded, so flames don't flicker */
const HYSTERESIS = 0.08;

export interface Fingertip {
  readonly finger: Finger;
  /** Position on the displayed square, 0..1 */
  readonly position: readonly [number, number];
  readonly extended: boolean;
}

export interface TrackedHand {
  /** Stable while the hand stays in view: 'Left' or 'Right' as MediaPipe sees it */
  readonly id: string;
  /** Wrist to middle knuckle, in square units: how big the hand looks */
  readonly size: number;
  /** All 21 landmarks on the displayed square, smoothed */
  readonly landmarks: readonly (readonly [number, number])[];
  readonly fingertips: readonly Fingertip[];
}

/** How the camera frame lands on the displayed square: centred crop, optionally mirrored */
export interface FrameMapping {
  readonly width: number;
  readonly height: number;
  readonly mirror: boolean;
}

export class HandTracker {
  #landmarker: HandLandmarker | undefined;
  #lastTimestamp = -1;
  readonly #filters = new Map<string, OneEuroFilter[]>();
  /** Keyed by hand id and finger */
  readonly #extended = new Set<string>();

  async init(): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    this.#landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  get ready(): boolean {
    return this.#landmarker !== undefined;
  }

  detect(source: TexImageSource, mapping: FrameMapping, timestampMs: number): TrackedHand[] {
    const landmarker = this.#landmarker;
    if (!landmarker || timestampMs <= this.#lastTimestamp) {
      return [];
    }
    this.#lastTimestamp = timestampMs;
    const result = landmarker.detectForVideo(source, timestampMs);

    const seen = new Set<string>();
    const hands: TrackedHand[] = [];
    result.landmarks.forEach((raw, index) => {
      let id = result.handedness[index]?.[0]?.categoryName ?? `hand-${index}`;
      // Two hands can be labelled the same way; keep their filters apart
      if (seen.has(id)) {
        id = `${id}-${index}`;
      }
      seen.add(id);
      hands.push(this.#buildHand(id, raw, mapping, timestampMs / 1000));
    });
    for (const id of this.#filters.keys()) {
      if (!seen.has(id)) {
        this.#filters.delete(id);
      }
    }
    for (const key of this.#extended) {
      if (!seen.has(key.slice(0, key.lastIndexOf(':')))) {
        this.#extended.delete(key);
      }
    }
    return hands;
  }

  destroy(): void {
    this.#landmarker?.close();
    this.#landmarker = undefined;
  }

  #buildHand(
    id: string,
    raw: NormalizedLandmark[],
    mapping: FrameMapping,
    time: number,
  ): TrackedHand {
    let filters = this.#filters.get(id);
    if (!filters) {
      filters = Array.from({ length: raw.length * 2 }, () => new OneEuroFilter(1.5, 8));
      this.#filters.set(id, filters);
    }
    const smoothed = filters;
    const landmarks = raw.map((point, index) => {
      const [x, y] = toSquare(point, mapping);
      return [smoothed[index * 2]!.filter(x, time), smoothed[index * 2 + 1]!.filter(y, time)] as const;
    });

    const at = (index: number) => landmarks[index]!;
    const wrist = at(WRIST);
    const fingertips = FINGERS.map((finger): Fingertip => {
      const { tip, joint, knuckle } = FINGER_JOINTS[finger];
      const key = `${id}:${finger}`;
      const margin = this.#extended.has(key) ? -HYSTERESIS : 0;
      const extended =
        finger === 'thumb'
          ? distance(at(tip), at(PINKY_MCP)) > distance(at(knuckle), at(PINKY_MCP)) * (THUMB_RATIO + margin)
          : distance(at(tip), wrist) > distance(at(joint), wrist) * (EXTENDED_RATIO + margin);
      if (extended) {
        this.#extended.add(key);
      } else {
        this.#extended.delete(key);
      }
      return { finger, position: at(tip), extended };
    });

    return { id, size: distance(wrist, at(MIDDLE_MCP)), landmarks, fingertips };
  }
}

function toSquare(point: NormalizedLandmark, { width, height, mirror }: FrameMapping): [number, number] {
  const side = Math.min(width, height);
  const x = (point.x * width - (width - side) / 2) / side;
  const y = (point.y * height - (height - side) / 2) / side;
  return [mirror ? 1 - x : x, y];
}

function distance(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
