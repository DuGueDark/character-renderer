import { CHARACTER_CLIPS, getCharacterModelAsset, type CharacterModelInput } from "../assets/character-models.js";
import { computarPoseDoPersonagem } from "../animation/vanilla.js";
import type {
  CharacterClip,
} from "../assets/character-models.js";
import type {
  CharacterClipOptions,
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./types.js";

export interface CreateCharacterSceneOptions {
  model?: CharacterModelInput;
  light?: CharacterSceneConfig["light"];
  transparent?: boolean;
  fieldOfView?: number;
  cameraPosition?: readonly [number, number, number];
  cameraTarget?: readonly [number, number, number];
}

const DEFAULT_CONFIG = {
  fieldOfView: 32,
  cameraPosition: [0, 1.12, 4.9] as const,
  cameraTarget: [0, 1.02, 0] as const,
  light: "neutral" as const,
  transparent: true,
};

export class CharacterScene<TScene, TModel, TTexture> {
  readonly ready: Promise<void>;
  readonly adapter: CharacterSceneAdapter<TScene, TModel, TTexture>;
  readonly scene: TScene;

  private readonly abortController = new AbortController();
  private model: TModel | null = null;
  private skin: TTexture | null = null;
  private cape: TTexture | null = null;
  private hasSkin = false;
  private hasCape = false;
  private selectedClip: CharacterClip | null = null;
  private clipOptions: Required<CharacterClipOptions> = {
    repeat: true,
    fadeSeconds: 0.2,
  };
  private motion: CharacterMotion | null = null;
  private elapsedSeconds = 0;
  private disposed = false;

  constructor(
    adapter: CharacterSceneAdapter<TScene, TModel, TTexture>,
    options: CreateCharacterSceneOptions,
  ) {
    this.adapter = adapter;
    const config: CharacterSceneConfig = {
      ...DEFAULT_CONFIG,
      ...options,
      model: getCharacterModelAsset(options.model ?? "default"),
    };
    this.scene = adapter.createScene(config);
    this.ready = this.load(config.model);
  }

  private async load(asset: CharacterSceneConfig["model"]): Promise<void> {
    const model = await this.adapter.loadModel(asset, this.abortController.signal);
    if (this.disposed || this.abortController.signal.aborted) {
      this.adapter.disposeModel(model);
      return;
    }

    this.model = model;
    try {
      this.adapter.attachModel(this.scene, model);
      if (this.hasSkin && this.skin !== null) this.adapter.setSkin(model, this.skin);
      if (this.hasCape) this.adapter.setCape(model, this.cape);
      if (this.selectedClip) {
        this.adapter.playClip(this.scene, model, this.selectedClip, this.clipOptions);
      } else {
        this.adapter.applyPose(
          model,
          computarPoseDoPersonagem({
            ...(this.motion ?? {
              velocidade: 0,
              pitch: 0,
              headYaw: 0,
              bodyYaw: 0,
              yawReferencia: 0,
            }),
            t: this.motion?.t ?? 0,
          }),
        );
      }
    } catch (error) {
      this.model = null;
      this.adapter.disposeModel(model);
      throw error;
    }
  }

  get disposedState(): boolean {
    return this.disposed;
  }

  get sceneObjects(): ReturnType<NonNullable<CharacterSceneAdapter<TScene, TModel, TTexture>["getSceneObjects"]>> | null {
    if (!this.adapter.getSceneObjects) return null;
    return this.adapter.getSceneObjects(this.scene);
  }

  setSkin(texture: TTexture): void {
    if (this.disposed) return;
    this.skin = texture;
    this.hasSkin = true;
    if (this.model) this.adapter.setSkin(this.model, texture);
  }

  setCape(texture: TTexture | null): void {
    if (this.disposed) return;
    this.cape = texture;
    this.hasCape = true;
    if (this.model) this.adapter.setCape(this.model, texture);
  }

  async playAnimation(
    clip: CharacterClip,
    options: CharacterClipOptions = {},
  ): Promise<boolean> {
    if (this.disposed) return false;
    if (!(CHARACTER_CLIPS as readonly string[]).includes(clip)) return false;
    this.motion = null;
    this.selectedClip = clip;
    this.clipOptions = {
      repeat: options.repeat ?? true,
      fadeSeconds: Number.isFinite(options.fadeSeconds)
        ? Math.max(0, options.fadeSeconds ?? 0.2)
        : 0.2,
    };
    await this.ready;
    if (this.disposed || !this.model) return false;
    return this.adapter.playClip(
      this.scene,
      this.model,
      clip,
      this.clipOptions,
    );
  }

  setProceduralMotion(motion: CharacterMotion | null): void {
    if (this.disposed) return;
    this.motion = motion;
    this.selectedClip = null;
    if (!this.model) return;
    this.adapter.stopClips(this.scene, this.model, 0.2);
    this.adapter.applyPose(
      this.model,
      computarPoseDoPersonagem({
        ...(motion ?? {
          velocidade: 0,
          pitch: 0,
          headYaw: 0,
          bodyYaw: 0,
          yawReferencia: 0,
        }),
        t: motion?.t ?? this.elapsedSeconds,
      }),
    );
  }

  update(deltaSeconds: number, beforeRender?: () => void): void {
    if (this.disposed || !this.model) return;
    const dt = Number.isFinite(deltaSeconds)
      ? Math.min(0.1, Math.max(0, deltaSeconds))
      : 0;
    this.elapsedSeconds += dt;

    this.adapter.update(this.scene, this.model, dt);
    if (this.motion) {
      this.adapter.applyPose(
        this.model,
        computarPoseDoPersonagem({
          ...this.motion,
          t: this.motion.t ?? this.elapsedSeconds,
        }),
      );
    }
    beforeRender?.();
    this.adapter.render(this.scene, this.model);
  }

  resize(width: number, height: number, pixelRatio = 1): void {
    if (this.disposed) return;
    const safeWidth = Number.isFinite(width) ? Math.max(1, width) : 1;
    const safeHeight = Number.isFinite(height) ? Math.max(1, height) : 1;
    const safePixelRatio = Number.isFinite(pixelRatio)
      ? Math.min(2, Math.max(0.5, pixelRatio))
      : 1;
    this.adapter.resize(this.scene, {
      width: safeWidth,
      height: safeHeight,
      pixelRatio: safePixelRatio,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abortController.abort();
    if (this.model) {
      this.adapter.disposeModel(this.model);
      this.model = null;
    }
    this.adapter.disposeScene(this.scene);
    this.skin = null;
    this.cape = null;
    this.motion = null;
  }
}

export function createCharacterScene<TScene, TModel, TTexture>(
  adapter: CharacterSceneAdapter<TScene, TModel, TTexture>,
  options: CreateCharacterSceneOptions,
): CharacterScene<TScene, TModel, TTexture> {
  return new CharacterScene(adapter, options);
}

export type {
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./types.js";
