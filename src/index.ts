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
  CharacterScene,
  createCharacterScene,
  type CreateCharacterSceneOptions,
} from "./runtime/CharacterScene.js";

export {
  createThreeCharacterAdapter,
  type ThreeCharacterAdapterOptions,
  type ThreeCharacterModel,
  type ThreeCharacterModelLoader,
} from "./three/three-adapter.js";

export type {
  CharacterClipOptions,
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./runtime/types.js";

export * from "./animation/vanilla.js";
