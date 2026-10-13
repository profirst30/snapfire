/**
 * One Euro filter (Casiez et al., 2012): smooths jitter when a point is still
 * and lets it follow quickly when it moves, so fingertips neither shake nor lag.
 */
export class OneEuroFilter {
  readonly #minCutoff: number;
  readonly #beta: number;
  readonly #derivativeCutoff: number;
  #value: number | undefined;
  #derivative = 0;
  #lastTime: number | undefined;

  constructor(minCutoff = 1.2, beta = 0.02, derivativeCutoff = 1) {
    this.#minCutoff = minCutoff;
    this.#beta = beta;
    this.#derivativeCutoff = derivativeCutoff;
  }

  /** @param time seconds */
  filter(value: number, time: number): number {
    if (this.#value === undefined || this.#lastTime === undefined || time <= this.#lastTime) {
      this.#value = value;
      this.#lastTime = time;
      return value;
    }
    const elapsed = time - this.#lastTime;
    this.#lastTime = time;

    const rawDerivative = (value - this.#value) / elapsed;
    this.#derivative += smoothing(elapsed, this.#derivativeCutoff) * (rawDerivative - this.#derivative);

    const cutoff = this.#minCutoff + this.#beta * Math.abs(this.#derivative);
    this.#value += smoothing(elapsed, cutoff) * (value - this.#value);
    return this.#value;
  }
}

function smoothing(elapsed: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / elapsed);
}
