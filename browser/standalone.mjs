/**
 * Standalone browser entry.
 *
 * Bundled by `scripts/build-browser.mjs` into
 * `dist/browser/character-renderer.standalone.js`: Three.js, GLTFLoader and
 * both player models are inside the file, so a page only needs one script tag
 * and a canvas. The light bundle (`character-renderer.js`) exports the same
 * API but expects the host to inject Three.js.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import classicGlb from "../assets/classic-player.glb";
import slimGlb from "../assets/slim-player.glb";

import {
  defineCharacterElement,
  mountCharacter as mountBase,
  readSafeGlbDocument,
} from "../dist/browser.js";

const EMBEDDED_MODELS = {
  classic: classicGlb,
  slim: slimGlb,
};

function decodeDataUrl(dataUrl) {
  const comma = dataUrl.indexOf(",");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

/** The shipped models, parsed by the bundled GLTFLoader (no network). */
function loadEmbeddedModel(asset, signal) {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Carregamento cancelado", "AbortError"));
  }
  const bytes = decodeDataUrl(EMBEDDED_MODELS[asset.variant] ?? EMBEDDED_MODELS.classic);
  readSafeGlbDocument(bytes);
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(bytes, "", resolve, reject);
  });
}

const SETUP = {
  three: THREE,
  gltfLoader: GLTFLoader,
  loadModel: loadEmbeddedModel,
  modelBaseUrl: "",
};

/**
 * `mountCharacter` with everything pre-wired: only a canvas is required.
 *
 * Any option can still be overridden (a custom `loadModel`, another Three
 * namespace, textures by URL…), which keeps the standalone a superset of the
 * light bundle instead of a different API.
 */
export function mountCharacter(options = {}) {
  return mountBase({ ...SETUP, ...options });
}

export * from "../dist/browser.js";

// `<dzbot-character>` works as soon as this file loads.
if (typeof customElements !== "undefined" && !customElements.get("dzbot-character")) {
  defineCharacterElement(SETUP);
}
