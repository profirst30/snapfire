// Renders the running dev server in a real GPU-backed Chrome and saves screenshots to shots/.
// A video file can stand in for the webcam, so the demo can be checked against the reference clip.
//
//   node scripts/shoot.mjs --source=demo --out=step1 --at=6000
//   node scripts/shoot.mjs --source=camera --camera=research/fake-camera/reference.mjpeg --at=4000,8000
//   --setup="<js>" runs in the page after start, --probe="<js>" after the last shot
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const body = arg.replace(/^--/, '');
    const split = body.indexOf('=');
    return split < 0 ? [body, 'true'] : [body.slice(0, split), body.slice(split + 1)];
  }),
);

const url = args.url ?? 'http://localhost:5173/';
const source = args.source ?? 'demo';
const out = args.out ?? 'shot';
const times = (args.at ?? '6000').split(',').map(Number);
const chromePath = args.chrome ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const launchArgs = [
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
];
if (args.camera) {
  launchArgs.push('--use-fake-device-for-media-stream');
  launchArgs.push(`--use-file-for-fake-video-capture=${resolve(args.camera)}`);
}
if (args.audio) {
  launchArgs.push(`--use-file-for-fake-audio-capture=${resolve(args.audio)}`);
}

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: args.headed !== 'true',
  args: launchArgs,
});
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning' || args.verbose) {
    console.log(`[page ${message.type()}] ${message.text()}`);
  }
});
page.on('pageerror', (error) => console.log(`[page error] ${error.message}`));

await page.goto(url);
await page.addStyleTag({ content: '.controls { display: none !important; }' });
const sourceLabel = { demo: 'demo photo', camera: 'live camera' }[source] ?? source;
await page.getByRole('button', { name: sourceLabel }).click();
await page.getByRole('button', { name: 'start' }).click();
if (args.setup) {
  await page.evaluate(args.setup);
}

mkdirSync('shots', { recursive: true });
const start = Date.now();
for (const time of times) {
  await page.waitForTimeout(Math.max(0, start + time - Date.now()));
  const name = times.length > 1 ? `${out}-${time}` : out;
  await page.locator('.stage').screenshot({ path: `shots/${name}.png` });
  const status = await page.locator('.status').evaluate((element) => ({
    hidden: element.hidden,
    text: element.textContent?.trim(),
  }));
  console.log(`shots/${name}.png`, status.hidden ? '' : `(status: ${status.text})`);
}

if (args.probe) {
  console.log(await page.evaluate(args.probe));
}
await browser.close();
