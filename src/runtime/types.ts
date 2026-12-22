import type {
  CharacterClip,
  CharacterModelAsset,
} from "../assets/character-models.js";
import type {
  EntradaDaPose,
  PoseDoPersonagem,
} from "../animation/vanilla.js";
import type { EspacoDeArmadura } from "../item/armadura.js";

export interface CharacterSceneConfig {
  model: CharacterModelAsset;
  fieldOfView: number;
  cameraPosition: readonly [number, number, number];
  cameraTarget: readonly [number, number, number];
  light: "neutral" | "brand";
  transparent: boolean;
  /** Desenha a sombra de contato no chão. */
  groundShadow: boolean;
}

/** Um pedido de câmera que pode mudar só parte do enquadramento. */
export interface CharacterCameraConfig {
  position?: readonly [number, number, number];
  target?: readonly [number, number, number];
  fieldOfView?: number;
}

export interface CharacterSceneSize {
  width: number;
  height: number;
  pixelRatio: number;
}

export interface CharacterClipOptions {
  repeat?: boolean;
  fadeSeconds?: number;
  /** Playback rate multiplier (0.1–4, default 1). */
  speed?: number;
}

/**
 * Application adapter contract.
 *
 * A consumer owns its renderer, GLTFLoader, texture source and canvas. The
 * package owns model/animation policy and forwards lifecycle operations.
 */
export interface CharacterSceneAdapter<TScene, TModel, TTexture> {
  createScene(config: CharacterSceneConfig): TScene;
  loadModel(
    asset: CharacterModelAsset,
    signal: AbortSignal,
  ): Promise<TModel>;
  attachModel(scene: TScene, model: TModel): void;
  setSkin(model: TModel, texture: TTexture): void;
  setCape(model: TModel, texture: TTexture | null): void;
  playClip(
    scene: TScene,
    model: TModel,
    clip: CharacterClip,
    options: Required<CharacterClipOptions>,
  ): boolean;
  stopClips(scene: TScene, model: TModel, fadeSeconds: number): void;
  applyPose(model: TModel, pose: PoseDoPersonagem): void;
  update(scene: TScene, model: TModel, deltaSeconds: number): void;
  render(scene: TScene, model: TModel): void;
  resize(scene: TScene, size: CharacterSceneSize): void;
  /** Opcional: item na mão direita (null limpa). */
  setHeldItem?(model: TModel, texture: TTexture | null): void;
  /**
   * Opcional: armadura vestida, por espaço (null tira todas).
   *
   * O host entrega a TEXTURA de cada espaço (o adaptador decide onde ela
   * encaixa): capacete/peitoral/botas leem a textura `humanoid` e as calças,
   * a `humanoid_leggings` do mesmo material.
   */
  setArmor?(model: TModel, armor: ArmorTextureSet<TTexture> | null): void;
  /** Opcional: move a câmera do enquadramento. */
  setCamera?(scene: TScene, config: CharacterCameraConfig): void;
  disposeModel(model: TModel): void;
  disposeScene(scene: TScene): void;
  getSceneObjects?(scene: TScene): {
    scene: unknown;
    camera: unknown;
    renderer: unknown;
  };
}

export type CharacterMotion = Omit<EntradaDaPose, "t"> & { t?: number };

/** As texturas de armadura por espaço (o valor é do adaptador). */
export type ArmorTextureSet<TTexture> = Partial<
  Record<EspacoDeArmadura, TTexture | null>
>;
