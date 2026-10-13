// Checks what Chrome's fake microphone delivers for a given audio file.
//   node scripts/probe-audio.mjs research/fake-camera/reference.wav
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${resolve(process.argv[2])}`,
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const page = await browser.newPage();
await page.goto('http://localhost:5173/');
console.log(
  await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 2000;
    context.createMediaStreamSource(stream).connect(highPass).connect(analyser);
    await context.resume();
    const data = new Float32Array(512);
    const peaks = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 4000) {
      await new Promise((r) => setTimeout(r, 20));
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      peaks.push([((performance.now() - t0) / 1000).toFixed(2), peak.toFixed(3)]);
    }
    return JSON.stringify({ state: context.state, rate: context.sampleRate, track: stream.getAudioTracks()[0].label, loud: peaks.filter((p) => p[1] > 0.02).slice(0, 10) });
  }),
);
await browser.close();
