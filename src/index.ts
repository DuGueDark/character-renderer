export {
  CHARACTER_CLIPS,
  getCharacterModelAsset,
  normalizeModelVariant,
  readSafeGlbDocument,
  resolveCharacterModelUrl,
  fetchSafeCharacterModel,
  type CharacterClip,
  type CharacterModelAsset,
  type CharacterModelInput,
  type CharacterModelVariant,
  type SafeGlbDocument,
} from "./assets/character-models.js";

export {
  CAMERA_PRESETS,
  CharacterScene,
  createCharacterScene,
  type CameraPreset,
  type CreateCharacterSceneOptions,
} from "./runtime/CharacterScene.js";

export type { CharacterCameraConfig } from "./runtime/types.js";

export {
  createThreeCharacterAdapter,
  type ThreeCharacterAdapterOptions,
  type ThreeCharacterModel,
  type ThreeCharacterModelLoader,
  type ThreeSceneContext,
} from "./three/three-adapter.js";

export {
  createGltfModelLoader,
  loadCharacterTexture,
  type CharacterTextureOptions,
  type GltfLoaderConstructor,
  type GltfLoaderPort,
  type GltfResult,
} from "./three/loaders.js";

export type {
  ArmorTextureSet,
  CharacterClipOptions,
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./runtime/types.js";

export * from "./animation/vanilla.js";
export * from "./item/armadura.js";
export * from "./item/index.js";
export * from "./engine/index.js";
