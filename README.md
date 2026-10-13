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
- [x] Step 4: one light per fingertip (Space toggles the fire until snap detection lands)
- [x] Step 5: flame shader
- [ ] Step 6: snap detection and polish

## Run it

Requires a recent Chrome or Edge on desktop (WebGPU) and a GPU.

```sh
npm install
npm run dev
```

Open http://localhost:5173, pick **live camera**, then **start**. The depth model (13 MB) downloads on first run.

## Checking renders without a webcam

`scripts/shoot.mjs` drives a GPU-backed Chrome against the dev server and saves screenshots to `shots/`. Any MJPEG or Y4M file can stand in for the webcam:

```sh
node scripts/shoot.mjs --source=demo --out=demo --at=8000
node scripts/shoot.mjs --source=camera --camera=path/to/clip.mjpeg --at=4000,8000
```

## Credits and licenses

- `src/light-injection/` is copied from TypeGPU (MIT, © Software Mansion), see `src/light-injection/LICENSE`.
- The DepthART depth model (Apache 2.0) is downloaded at runtime from [reczkok/depthart-typegpu](https://huggingface.co/reczkok/depthart-typegpu); its notices are in `public/assets/depthart/`.
- The flame shader is based on XorDev's work.
