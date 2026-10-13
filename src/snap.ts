/**
 * Hears finger snaps on the microphone. A snap is a sharp, short burst of high
 * frequencies: the level above 2 kHz jumps far over the room's noise floor within
 * one window, then falls back to a third of its peak within ~100 ms. Speech and
 * music rise slower and last longer, so they fail one of those tests.
 */
const HIGH_PASS_HZ = 2000;
const WINDOW = 512;
const POLL_MS = 8;
/** How much louder than the noise floor a snap must be; lowered by the sensitivity setting */
const BASE_RATIO = 12;
/** Absolute floor for the snap level, so silence plus a tiny click is not a snap */
const MIN_LEVEL = 0.004;
/** The level must jump this much from the previous window: a snap has no build-up */
const ATTACK_RATIO = 3;
const DECAY_LIMIT_MS = 120;
const DECAY_TARGET = 0.35;
const REFRACTORY_MS = 400;
const FLOOR_ADAPT = 0.02;

export class SnapDetector {
  readonly #onSnap: () => void;
  #context: AudioContext | undefined;
  #stream: MediaStream | undefined;
  #timer: number | undefined;
  #floor = 0.001;
  #previous = 0;
  #candidate: { peak: number; at: number } | undefined;
  #lastSnap = -Infinity;
  /** 0..1, higher hears quieter snaps */
  sensitivity = 0.5;
  /** Last measured high-band level, for a debug meter */
  level = 0;

  constructor(onSnap: () => void) {
    this.#onSnap = onSnap;
  }

  get listening(): boolean {
    return this.#timer !== undefined;
  }

  /** Needs a user gesture first, for the AudioContext */
  async start(): Promise<void> {
    if (this.listening) {
      return;
    }
    this.#stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const context = new AudioContext();
    this.#context = context;
    const source = context.createMediaStreamSource(this.#stream);
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = HIGH_PASS_HZ;
    const analyser = context.createAnalyser();
    analyser.fftSize = WINDOW;
    source.connect(highPass).connect(analyser);
    await context.resume();

    const samples = new Float32Array(WINDOW);
    this.#timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      this.#listen(rms(samples), performance.now());
    }, POLL_MS);
  }

  stop(): void {
    window.clearInterval(this.#timer);
    this.#timer = undefined;
    for (const track of this.#stream?.getTracks() ?? []) {
      track.stop();
    }
    void this.#context?.close();
    this.#context = undefined;
  }

  #listen(level: number, now: number): void {
    this.level = level;
    const candidate = this.#candidate;
    if (candidate) {
      if (level > candidate.peak) {
        candidate.peak = level;
      } else if (level < candidate.peak * DECAY_TARGET) {
        this.#candidate = undefined;
        this.#lastSnap = now;
        this.#onSnap();
      } else if (now - candidate.at > DECAY_LIMIT_MS) {
        // Too long to be a snap: a voice, a knock that rings, music
        this.#candidate = undefined;
      }
    } else if (now - this.#lastSnap > REFRACTORY_MS) {
      const ratio = BASE_RATIO * (1.5 - this.sensitivity);
      const loudEnough = level > Math.max(this.#floor * ratio, MIN_LEVEL * (1.5 - this.sensitivity));
      const sudden = level > this.#previous * ATTACK_RATIO;
      if (loudEnough && sudden) {
        this.#candidate = { peak: level, at: now };
      }
    }
    // The floor follows the room, slowly, and barely moves for loud moments
    if (!this.#candidate) {
      const rate = level < this.#floor * 4 ? FLOOR_ADAPT : FLOOR_ADAPT * 0.1;
      this.#floor += (level - this.#floor) * rate;
    }
    this.#previous = level;
  }
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples.length);
}
