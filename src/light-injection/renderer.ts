import { common, d } from 'typegpu';
import type {
  SampledFlag,
  StorageFlag,
  TgpuBindGroup,
  TgpuBuffer,
  TgpuComputePipeline,
  TgpuRenderPipeline,
  TgpuRoot,
  TgpuSampler,
  TgpuTexture,
  UniformFlag,
} from 'typegpu';
import type { DepthCameraFrame } from './camera-session.ts';
import { DepthDisparityRangeEstimator } from './inference/disparity-range.ts';
import type { DepthInferencePlan } from './inference/depthart.ts';
import {
  DEPTH_WORKGROUP_SIZE,
  DepthParams,
  MAX_CASTERS,
  MAX_LIGHTS,
  RelightMode,
  RelightParams,
  SURFACE_WORKGROUP_SIZE,
  depthPrepareKernel,
  depthPrepareLayout,
  rangeStabilityLayout,
  relightFragment,
  relightFrameLayout,
  relightLayout,
  stabilizeRangeKernel,
  surfaceBlendKernel,
  surfaceBlendLayout,
  surfaceKernel,
  surfaceLayout,
} from './shaders.ts';

const MAX_CANVAS_SIDE = 1024;
const MAX_PIXEL_RATIO = 2;


export interface LightState {
  /** Position on the displayed square, 0..1 */
  readonly position: readonly [number, number];
  /** How far in front of the nearest surface the light floats */
  readonly lift: number;
  readonly intensity: number;
  /** Lights of one hand share a single shadow trace */
  readonly hand: number;
}

export interface FlameState {
  /** Base of the flame on the displayed square, 0..1 */
  readonly position: readonly [number, number];
  /** One flame unit in square units; the flame is about 2.6 units tall */
  readonly size: number;
  readonly strength: number;
}

const NO_LIGHT = { position: d.vec2f(0), lift: 0, intensity: 0 };
const NO_FLAME = { position: d.vec2f(0), size: 1, strength: 0 };
const START_TIME = performance.now();

/** One shadow source per hand: the intensity-weighted centre of its lights */
function castersOf(lights: readonly LightState[]) {
  const casters = [];
  for (let hand = 0; hand < MAX_CASTERS; hand++) {
    let weight = 0;
    let x = 0;
    let y = 0;
    let lift = 0;
    for (const light of lights) {
      if (light.hand === hand && light.intensity > 0) {
        weight += light.intensity;
        x += light.position[0] * light.intensity;
        y += light.position[1] * light.intensity;
        lift += light.lift * light.intensity;
      }
    }
    if (weight > 0) {
      casters.push({ position: d.vec2f(x / weight, y / weight), lift: lift / weight, intensity: weight });
    }
  }
  return casters;
}

type SurfaceTexture = TgpuTexture<{
  size: readonly [number, number];
  format: 'rgba16float';
}> &
  StorageFlag &
  SampledFlag;

interface RelightAttachment {
  readonly depthWorkgroups: number;
  readonly fieldWorkgroups: readonly [number, number];
  readonly disparity: TgpuBuffer<d.WgslArray<d.Vec4f>> & StorageFlag;
  readonly history: TgpuBuffer<d.WgslArray<d.F32>> & StorageFlag;
  /** The last two finished depths; the shown surface eases from one to the other */
  readonly keyframes: readonly [SurfaceTexture, SurfaceTexture];
  readonly surface: SurfaceTexture;
  readonly depthBindGroup: TgpuBindGroup<typeof depthPrepareLayout.entries>;
  /** Writes keyframe i */
  readonly surfaceBindGroups: readonly TgpuBindGroup<typeof surfaceLayout.entries>[];
  /** Eases into keyframe i from the other one */
  readonly blendBindGroups: readonly TgpuBindGroup<typeof surfaceBlendLayout.entries>[];
  readonly relightBindGroup: TgpuBindGroup<typeof relightLayout.entries>;
}

interface RelightingState {
  readonly lights: readonly LightState[];
  readonly flames: readonly FlameState[];
  readonly flameGain: number;
  /** Frames one depth inference is spread over */
  readonly depthSlices: number;
  readonly markers: number;
  readonly mirror: boolean;
  readonly lightColor: readonly [number, number, number];
  readonly exposure: number;
  readonly intensity: number;
  readonly relief: number;
  readonly specular: number;
  readonly shadow: number;
  readonly occlusion: number;
  readonly mode: number;
}

type RelightingSettings = Partial<RelightingState>;

export const defaultRelightingSettings: RelightingState = {
  lights: [],
  flames: [],
  flameGain: 1,
  depthSlices: 6,
  markers: 0,
  mirror: true,
  lightColor: [1, 0.58, 0.28],
  exposure: 0.38,
  intensity: 3,
  relief: 0.85,
  specular: 0.22,
  shadow: 0.7,
  occlusion: 0.55,
  mode: RelightMode.RELIT,
};

export class DepthRelightingRenderer {
  readonly #root: TgpuRoot;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: GPUCanvasContext;
  readonly #rangeEstimator: DepthDisparityRangeEstimator;
  readonly #frameRange: TgpuBuffer<d.Vec2f> & StorageFlag;
  readonly #stableRange: TgpuBuffer<d.Vec2f> & StorageFlag;
  readonly #depthParams: TgpuBuffer<typeof DepthParams> & UniformFlag;
  readonly #relightParams: TgpuBuffer<typeof RelightParams> & UniformFlag;
  readonly #sampler: TgpuSampler;
  readonly #rangeBindGroup: TgpuBindGroup<typeof rangeStabilityLayout.entries>;
  readonly #stabilizePipeline: TgpuComputePipeline;
  readonly #depthPipeline: TgpuComputePipeline;
  readonly #surfacePipeline: TgpuComputePipeline;
  readonly #blendPipeline: TgpuComputePipeline;
  readonly #relightPipeline: TgpuRenderPipeline<d.Vec4f>;
  #plan: DepthInferencePlan | undefined;
  #attachment: RelightAttachment | undefined;
  #uvTransform = d.mat2x2f.identity();
  #swapAxes = false;
  #firstFrame = true;
  #inferenceCursor = 0;
  #newestKeyframe = 0;
  #framesSinceDepth = 0;
  #settings: RelightingState = defaultRelightingSettings;

  constructor(root: TgpuRoot, canvas: HTMLCanvasElement) {
    this.#root = root;
    this.#canvas = canvas;
    this.#context = root.configureContext({ canvas, alphaMode: 'opaque' });
    this.#rangeEstimator = new DepthDisparityRangeEstimator(root);
    this.#frameRange = root.createBuffer(d.vec2f, d.vec2f(0, 1)).$usage('storage');
    this.#stableRange = root.createBuffer(d.vec2f, d.vec2f(0, 1)).$usage('storage');
    this.#depthParams = root
      .createBuffer(DepthParams, { outputSize: d.vec2u(1), reset: 1, blend: 1 })
      .$usage('uniform');
    this.#relightParams = root.createBuffer(RelightParams).$usage('uniform');
    this.#sampler = root.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.#rangeBindGroup = root.createBindGroup(rangeStabilityLayout, {
      params: this.#depthParams,
      frameRange: this.#frameRange,
      stableRange: this.#stableRange,
    });
    this.#stabilizePipeline = root.createComputePipeline({ compute: stabilizeRangeKernel });
    this.#depthPipeline = root.createComputePipeline({ compute: depthPrepareKernel });
    this.#surfacePipeline = root.createComputePipeline({ compute: surfaceKernel });
    this.#blendPipeline = root.createComputePipeline({ compute: surfaceBlendKernel });
    this.#relightPipeline = root.createRenderPipeline({
      vertex: common.fullScreenTriangle,
      fragment: relightFragment,
      targets: { format: navigator.gpu.getPreferredCanvasFormat() },
    });
    this.#writeRelightParams();
  }

  async initAsync(): Promise<void> {
    await Promise.all([
      this.#rangeEstimator.initAsync(),
      this.#stabilizePipeline.initAsync(),
      this.#depthPipeline.initAsync(),
      this.#surfacePipeline.initAsync(),
      this.#blendPipeline.initAsync(),
      this.#relightPipeline.initAsync(),
    ]);
  }

  attach(plan: DepthInferencePlan): void {
    this.detach();
    const [width, height] = plan.outputSize;
    const pixelCount = width * height;
    const disparity = this.#root
      .createBuffer(d.arrayOf(d.vec4f, pixelCount), plan.outputBuffer)
      .$usage('storage');
    const history = this.#root.createBuffer(d.arrayOf(d.f32, pixelCount)).$usage('storage');
    const createSurface = (): SurfaceTexture =>
      this.#root.createTexture({ size: [width, height], format: 'rgba16float' }).$usage('storage', 'sampled');
    const keyframes = [createSurface(), createSurface()] as const;
    const surface = createSurface();
    const writeView = (texture: SurfaceTexture) =>
      texture.createView(d.textureStorage2d('rgba16float', 'write-only'));

    this.#plan = plan;
    this.#attachment = {
      depthWorkgroups: Math.ceil(pixelCount / DEPTH_WORKGROUP_SIZE),
      fieldWorkgroups: [
        Math.ceil(width / SURFACE_WORKGROUP_SIZE),
        Math.ceil(height / SURFACE_WORKGROUP_SIZE),
      ],
      disparity,
      history,
      keyframes,
      surface,
      depthBindGroup: this.#root.createBindGroup(depthPrepareLayout, {
        params: this.#depthParams,
        disparity,
        stableRange: this.#stableRange,
        history,
      }),
      surfaceBindGroups: keyframes.map((keyframe) =>
        this.#root.createBindGroup(surfaceLayout, {
          params: this.#depthParams,
          depth: history,
          surface: writeView(keyframe),
        }),
      ),
      blendBindGroups: keyframes.map((newer, index) =>
        this.#root.createBindGroup(surfaceBlendLayout, {
          params: this.#depthParams,
          older: keyframes[1 - index]!.createView(),
          newer: newer.createView(),
          surface: writeView(surface),
        }),
      ),
      relightBindGroup: this.#root.createBindGroup(relightLayout, {
        params: this.#relightParams,
        surface: surface.createView(),
        sampler: this.#sampler,
      }),
    };
    this.#rangeEstimator.attach(disparity, this.#frameRange, pixelCount);
    this.#depthParams.write({ outputSize: d.vec2u(width, height), reset: 1, blend: 1 });
    this.#firstFrame = true;
    this.#inferenceCursor = 0;
  }

  detach(): void {
    this.#rangeEstimator.detach();
    const attachment = this.#attachment;
    if (attachment) {
      attachment.disparity.destroy();
      attachment.history.destroy();
      attachment.keyframes.forEach((keyframe) => keyframe.destroy());
      attachment.surface.destroy();
    }
    this.#attachment = undefined;
    this.#plan = undefined;
  }

  update(settings: RelightingSettings): void {
    this.#settings = {
      ...this.#settings,
      ...settings,
      lights: [...(settings.lights ?? this.#settings.lights)].slice(0, MAX_LIGHTS),
      flames: [...(settings.flames ?? this.#settings.flames)].slice(0, MAX_LIGHTS),
      lightColor: [...(settings.lightColor ?? this.#settings.lightColor)],
    };
  }

  /** Current settings, for debugging */
  get settings(): RelightingState {
    return this.#settings;
  }

  /** Reads the uniform block back from the GPU, for debugging */
  readParams() {
    return this.#relightParams.read();
  }

  resetHistory(): void {
    this.#firstFrame = true;
    this.#inferenceCursor = 0;
  }

  render(frame: DepthCameraFrame, options?: { skipDepth?: boolean }): void {
    const plan = this.#plan;
    const attachment = this.#attachment;
    if (!plan || !attachment) {
      throw new Error('No depth inference plan is attached to the relighting renderer.');
    }
    const updateDepth = !options?.skipDepth || this.#firstFrame;
    // The depth model is the heaviest GPU work; spreading one inference over several
    // frames keeps each frame short, at the price of depth lagging by that many frames
    const dispatchCount = plan.dispatchCount;
    const slices = this.#firstFrame ? 1 : Math.max(1, Math.round(this.#settings.depthSlices));
    const sliceStart = this.#firstFrame ? 0 : this.#inferenceCursor;
    const sliceEnd = Math.min(dispatchCount, sliceStart + Math.ceil(dispatchCount / slices));
    const finishesDepth = updateDepth && sliceEnd >= dispatchCount;

    this.#syncCanvasSize();
    this.#uvTransform = frame.uvTransform;
    this.#swapAxes = frame.swapAxes;
    this.#writeRelightParams();
    if (finishesDepth) {
      this.#newestKeyframe = 1 - this.#newestKeyframe;
      this.#framesSinceDepth = 0;
    }
    // Reach the new depth just as the next one is due; the first one shows at once
    const blend = this.#firstFrame ? 1 : Math.min(1, (this.#framesSinceDepth + 1) / slices);
    this.#framesSinceDepth += 1;
    this.#depthParams.patch(finishesDepth ? { reset: this.#firstFrame ? 1 : 0, blend } : { blend });

    const encoder = this.#root['~unstable'].createCommandEncoder();
    const externalFrame = this.#root.device.importExternalTexture({ source: frame.source });
    if (updateDepth) {
      const pass = encoder.beginComputePass();
      plan.encodeSlice(
        pass,
        externalFrame,
        { uvTransform: frame.uvTransform, mirrorX: this.#settings.mirror, swapAxes: frame.swapAxes },
        sliceStart,
        sliceEnd,
      );
      this.#inferenceCursor = finishesDepth ? 0 : sliceEnd;
      pass.end();
    }
    if (finishesDepth) {
      const pass = encoder.beginComputePass();
      this.#rangeEstimator.encode(pass);
      this.#stabilizePipeline.with(pass).with(this.#rangeBindGroup).dispatchWorkgroups(1);
      this.#depthPipeline
        .with(pass)
        .with(attachment.depthBindGroup)
        .dispatchWorkgroups(attachment.depthWorkgroups);
      const [fieldX, fieldY] = attachment.fieldWorkgroups;
      this.#surfacePipeline
        .with(pass)
        .with(attachment.surfaceBindGroups[this.#newestKeyframe]!)
        .dispatchWorkgroups(fieldX, fieldY);
      pass.end();
    }
    {
      const [fieldX, fieldY] = attachment.fieldWorkgroups;
      const pass = encoder.beginComputePass();
      this.#blendPipeline
        .with(pass)
        .with(attachment.blendBindGroups[this.#newestKeyframe]!)
        .dispatchWorkgroups(fieldX, fieldY);
      pass.end();
    }

    const pass = encoder.beginRenderPass({ colorAttachments: { view: this.#context } });
    this.#relightPipeline
      .with(pass)
      .with(attachment.relightBindGroup)
      .with(this.#root.createBindGroup(relightFrameLayout, { frame: externalFrame }))
      .draw(3);
    pass.end();
    encoder.submit();
    this.#firstFrame = false;
  }

  destroy(): void {
    this.detach();
    this.#rangeEstimator.destroy();
    this.#frameRange.destroy();
    this.#stableRange.destroy();
    this.#depthParams.destroy();
    this.#relightParams.destroy();
    this.#context.unconfigure();
  }

  #syncCanvasSize(): void {
    const displayWidth = this.#canvas.clientWidth;
    if (displayWidth <= 0) {
      return;
    }
    const ratio = Math.min(globalThis.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const side = Math.min(MAX_CANVAS_SIDE, Math.max(1, Math.round(displayWidth * ratio)));
    if (this.#canvas.width !== side || this.#canvas.height !== side) {
      this.#canvas.width = side;
      this.#canvas.height = side;
    }
  }

  #writeRelightParams(): void {
    const lights = this.#settings.lights;
    const casters = castersOf(lights);
    const flames = this.#settings.flames;
    this.#relightParams.write({
      uvTransform: this.#uvTransform,
      lightColor: d.vec4f(...this.#settings.lightColor, 1),
      lights: Array.from({ length: MAX_LIGHTS }, (_, index) => {
        const light = lights[index];
        return light
          ? { position: d.vec2f(...light.position), lift: light.lift, intensity: light.intensity }
          : NO_LIGHT;
      }),
      casters: Array.from({ length: MAX_CASTERS }, (_, index) => casters[index] ?? NO_LIGHT),
      flames: Array.from({ length: MAX_LIGHTS }, (_, index) => {
        const flame = flames[index];
        return flame
          ? { position: d.vec2f(...flame.position), size: flame.size, strength: flame.strength }
          : NO_FLAME;
      }),
      lightCount: lights.length,
      casterCount: casters.length,
      flameCount: flames.length,
      time: (performance.now() - START_TIME) / 1000,
      flameGain: this.#settings.flameGain,
      markers: this.#settings.markers,
      exposure: this.#settings.exposure,
      intensity: this.#settings.intensity,
      relief: this.#settings.relief,
      specular: this.#settings.specular,
      shadow: this.#settings.shadow,
      occlusion: this.#settings.occlusion,
      swapAxes: this.#swapAxes ? 1 : 0,
      mirror: this.#settings.mirror ? 1 : 0,
      mode: this.#settings.mode,
    });
  }
}
