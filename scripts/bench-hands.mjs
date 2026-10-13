// Times MediaPipe hand tracking alone (no depth model, no renderer) on a fake camera file.
//   node scripts/bench-hands.mjs research/fake-camera/clean-hand.mjpeg GPU
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const [camera, delegate = 'GPU'] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: process.env.HEADED !== '1',
  args: [
    '--enable-unsafe-webgpu',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${resolve(camera)}`,
  ],
});
const page = await browser.newPage();
await page.goto('http://localhost:5173/');
const result = await page.evaluate(async (delegate) => {
  const { FilesetResolver, HandLandmarker } = await import('/node_modules/.vite/deps/@mediapipe_tasks-vision.js');
  const fileset = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0/wasm');
  const landmarker = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      delegate,
    },
    runningMode: 'VIDEO',
    numHands: 2,
  });
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
  await video.play();
  const times = [];
  let found = 0;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => video.requestVideoFrameCallback(r));
    const t0 = performance.now();
    const res = landmarker.detectForVideo(video, performance.now());
    times.push(performance.now() - t0);
    found += res.landmarks.length;
  }
  times.sort((a, b) => a - b);
  return { delegate, size: [video.videoWidth, video.videoHeight], median: times[20].toFixed(1), p90: times[36].toFixed(1), handsSeen: found };
}, delegate);
console.log(JSON.stringify(result));
await browser.close();
