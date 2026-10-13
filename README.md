# Snapfire

Snap your fingers and flames light up on your fingertips. The flames light your room for real: walls warm up and your body casts shadows behind you. Everything runs live in the browser, on your webcam feed.

A recreation of the "snap, crackle, pop" demo, built from:

- **Depth-aware light injection**: the [Monocular Light Injection](https://github.com/software-mansion/TypeGPU/tree/main/apps/typegpu-docs/src/examples/image-processing/monocular-light-injection) example by [Konrad Reczko](https://github.com/reczkok), built on [TypeGPU](https://docs.swmansion.com/TypeGPU/)
- **Flame shader**: adapted from [XorDev](https://x.com/XorDev/status/1950699117367189854)'s "LAUNCH" shader
- **Hand tracking**: MediaPipe Hand Landmarker
- **Snap detection**: Web Audio

## Status

- [x] Step 1: light injection running locally on the webcam
- [x] Step 2: multiple lights
- [x] Step 3: hand tracking
- [x] Step 4: one light per fingertip
- [x] Step 5: flame shader
- [x] Step 6: snap detection, ignition flash, flicker

## Run it

Requires a recent Chrome or Edge on desktop (WebGPU) and a GPU.

```sh
npm install
npm run dev
```

Open http://localhost:5173, pick **live camera**, then **start**, and allow the camera and microphone. The depth model (13 MB) downloads on first run.

Raise a hand and snap your fingers: every extended fingertip catches fire. Snap again to put the fire out. **Space** does the same as a snap. The panel on the right tunes the light, the snap sensitivity and performance (`depth slices`, `hand interval`); `show hands` draws the tracked skeletons.

## Checking renders without a webcam

`scripts/shoot.mjs` drives a GPU-backed Chrome against the dev server and saves screenshots to `shots/`. Any MJPEG or Y4M file can stand in for the webcam:

```sh
node scripts/shoot.mjs --source=demo --out=demo --at=8000
node scripts/shoot.mjs --source=camera --camera=path/to/clip.mjpeg --audio=path/to/sound.wav --at=4000,8000
```

`scripts/bench-hands.mjs` times hand tracking alone; `scripts/probe-audio.mjs` checks what the fake microphone delivers.

## Performance

On an integrated AMD Radeon the depth model costs ~100 ms per inference. Each inference is spread over 6 frames while lighting uses the last finished depth, and hands are tracked every other frame with fingertips extrapolated in between: about 26-30 fps. A discrete GPU can lower both settings.

## Credits and licenses

Snapfire is released under the MIT License, see `LICENSE`.

- `src/light-injection/` is copied from TypeGPU (MIT, © Software Mansion), see `src/light-injection/LICENSE`.
- The DepthART depth model (Apache 2.0) is downloaded at runtime from [reczkok/depthart-typegpu](https://huggingface.co/reczkok/depthart-typegpu); its notices are in `public/assets/depthart/`.
- The flame shader is based on XorDev's work.
