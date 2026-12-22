/**
 * Browser entry: the core API plus the DOM-facing conveniences.
 *
 * Importing this module in Node is safe (nothing touches `document` at module
 * scope); the element is only defined when `defineCharacterElement` runs.
 */
export * from "./index.js";

export {
  mountCharacter,
  type CharacterMount,
  type MountCharacterOptions,
} from "./three/mount.js";

export {
  defineCharacterElement,
  type CharacterElement,
  type CharacterElementSetup,
} from "./three/element.js";
