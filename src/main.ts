import { tgpu } from 'typegpu';
import { controls, debugRenderer } from './light-injection/index.ts';
import * as shaders from './light-injection/shaders.ts';
import { mountControls } from './ui/controls.ts';

mountControls(controls, document.querySelector('.controls') as HTMLElement);

if (import.meta.env.DEV) {
  // Lets scripts/shoot.mjs inspect the generated WGSL
  Object.assign(globalThis, { snapfireDebug: { tgpu, shaders, renderer: debugRenderer } });
}
