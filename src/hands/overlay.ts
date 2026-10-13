import { HandLandmarker } from '@mediapipe/tasks-vision';
import type { TrackedHand } from './tracker.ts';

/** Debug drawing of the tracked hands on a 2D canvas laid over the stage */
export function drawHands(canvas: HTMLCanvasElement, hands: readonly TrackedHand[]): void {
  const side = canvas.clientWidth;
  if (canvas.width !== side || canvas.height !== side) {
    canvas.width = side;
    canvas.height = side;
  }
  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }
  context.clearRect(0, 0, side, side);

  for (const hand of hands) {
    context.strokeStyle = 'rgb(255 255 255 / 0.5)';
    context.lineWidth = 1.5;
    context.beginPath();
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      const a = hand.landmarks[start];
      const b = hand.landmarks[end];
      if (a && b) {
        context.moveTo(a[0] * side, a[1] * side);
        context.lineTo(b[0] * side, b[1] * side);
      }
    }
    context.stroke();

    for (const tip of hand.fingertips) {
      context.fillStyle = tip.extended ? '#ff9a3c' : 'rgb(160 160 170 / 0.8)';
      context.beginPath();
      context.arc(tip.position[0] * side, tip.position[1] * side, tip.extended ? 7 : 4, 0, Math.PI * 2);
      context.fill();
    }
  }
}

export function clearOverlay(canvas: HTMLCanvasElement): void {
  canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
}
