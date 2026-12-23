import {
  fetchSafeCharacterModel,
  resolveCharacterModelUrl,
} from "../assets/character-models.js";
import type { ThreeCharacterModel, ThreeCharacterModelLoader } from "./three-adapter.js";

/**
 * Small structural ports for the parts of Three.js the loaders touch.
 *
 * The package never imports Three.js: the host injects its namespace, and
 * these interfaces are the stable subset shared by r128 and r186. That is why
 * they are structural instead of `import type { ... } from "three"`.
 */
interface TexturePort {
  flipY?: boolean;
  magFilter?: number;
  minFilter?: number;
  colorSpace?: string;
  generateMipmaps?: boolean;
  mapping?: number;
  needsUpdate?: boolean;
  dispose?(): void;
}

interface TextureLoaderPort {
  setCrossOrigin?(value: string): unknown;
  load(
    url: string,
    onLoad: (texture: TexturePort) => void,
    onProgress?: unknown,
    onError?: (error: unknown) => void,
  ): unknown;
}

interface TextureRuntime {
  TextureLoader: new () => TextureLoaderPort;
  NearestFilter?: number;
  SRGBColorSpace?: string;
}

export interface CharacterTextureOptions {
  /** `null` disables `setCrossOrigin`; defaults to `"anonymous"`. */
  crossOrigin?: string | null;
  /**
   * Defaults to `false` — the Minecraft convention: skin images are authored
   * top-left first, while Three.js measures UVs bottom-up. With `flipY`
   * enabled (the Three default) the top face lands on the bottom.
   */
  flipY?: boolean;
  /** Nearest-neighbour sampling keeps pixel art crisp. Defaults to `true`. */
  nearest?: boolean;
  /** `"srgb"` (default) marks the texture as sRGB when the runtime supports it. */
  colorSpace?: "srgb" | "none";
  /** Defaults to `false`: mipmaps blur a 64×64 skin. */
  generateMipmaps?: boolean;
  signal?: AbortSignal;
}

/**
 * Load a skin/cape texture with the Minecraft-friendly settings.
 *
 * This is the same configuration every DzBot surface uses by hand today
 * (`flipY = false`, nearest filtering, sRGB, no mipmaps). Having it here means
 * a new host cannot get the "skin looks broken" combination by forgetting one
 * line.
 */
export function loadCharacterTexture(
  three: unknown,
  url: string,
  options: CharacterTextureOptions = {},
): Promise<TexturePort> {
  const runtime = three as TextureRuntime;
  if (typeof runtime?.TextureLoader !== "function") {
    throw new Error("A instância Three.js fornecida não tem TextureLoader");
  }
  const loader = new runtime.TextureLoader();
  if (options.crossOrigin !== null && typeof loader.setCrossOrigin === "function") {
    loader.setCrossOrigin(options.crossOrigin ?? "anonymous");
  }

  const signal = options.signal;
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Carregamento cancelado", "AbortError"));
  }

  return new Promise<TexturePort>((resolve, reject) => {
    const onAbort = () =>
      reject(new DOMException("Carregamento cancelado", "AbortError"));
    signal?.addEventListener("abort", onAbort, { once: true });

    loader.load(
      url,
      (texture) => {
        signal?.removeEventListener("abort", onAbort);
        if (signal?.aborted) {
          texture.dispose?.();
          return;
        }
        texture.flipY = options.flipY ?? false;
        if ((options.nearest ?? true) && runtime.NearestFilter !== undefined) {
          texture.magFilter = runtime.NearestFilter;
          texture.minFilter = runtime.NearestFilter;
        }
        if (options.colorSpace !== "none" && runtime.SRGBColorSpace !== undefined) {
          texture.colorSpace = runtime.SRGBColorSpace;
        }
        texture.generateMipmaps = options.generateMipmaps ?? false;
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      () => {
        signal?.removeEventListener("abort", onAbort);
        reject(new Error(`Falha ao carregar a textura: ${url}`));
      },
    );
  });
}

/**
 * A textura de um canvas já pintado (o nome do jogador).
 *
 * Quem desenha a letra é o host (DOM); aqui só nasce a textura, com o filtro
 * de vizinho mais próximo para a fonte pixelada ficar nítida.
 */
export function createCanvasTexture(three: unknown, canvas: unknown): TexturePort {
  const runtime = three as {
    CanvasTexture?: new (canvas: unknown) => TexturePort;
    NearestFilter?: number;
  };
  if (typeof runtime?.CanvasTexture !== "function") {
    throw new Error("A instância Three.js fornecida não tem CanvasTexture");
  }
  const texture = new runtime.CanvasTexture(canvas);
  if (runtime.NearestFilter !== undefined) {
    texture.magFilter = runtime.NearestFilter;
    texture.minFilter = runtime.NearestFilter;
  }
  texture.needsUpdate = true;
  return texture;
}

/**
 * Uma imagem de fundo em modo PANORAMA (360°, equiretangular).
 *
 * É o `loadPanorama` do skinview3d: a mesma textura de imagem, mas com o
 * `mapping` equiretangular, que é o que faz o Three envolvê-la no céu em vez
 * de esticá-la atrás da cena. Mipmaps ligados (é uma foto, não pixel art).
 */
export function loadPanoramaTexture(
  three: unknown,
  url: string,
  options: CharacterTextureOptions = {},
): Promise<TexturePort> {
  return loadCharacterTexture(three, url, {
    ...options,
    nearest: options.nearest ?? false,
    generateMipmaps: options.generateMipmaps ?? true,
  }).then((texture) => {
    const mapping = (three as { EquirectangularReflectionMapping?: number })
      .EquirectangularReflectionMapping;
    if (mapping !== undefined) texture.mapping = mapping;
    texture.needsUpdate = true;
    return texture;
  });
}

/** The subset of a GLTF result this package needs. */
export interface GltfResult {
  scene: unknown;
  animations?: readonly unknown[];
}/** The `parse` subset of Three's GLTFLoader. */
export interface GltfLoaderPort {
  parse(
    data: ArrayBuffer,
    path: string,
    onLoad: (gltf: GltfResult) => void,
    onError: (error: unknown) => void,
  ): unknown;
}

export interface GltfLoaderConstructor {
  new (): GltfLoaderPort;
}

/**
 * Build the model loader `createThreeCharacterAdapter` expects, from a
 * GLTFLoader constructor and the URL directory that serves the shipped GLBs.
 *
 * The download goes through `fetchSafeCharacterModel`: same-origin only, GLB
 * validated (no embedded images/textures, no external buffers), size-capped
 * and abortable. `GLTFLoader` itself is injected because it belongs to the
 * host's Three.js copy (a peer dependency), not to this package.
 */
export function createGltfModelLoader(
  GltfLoader: GltfLoaderConstructor,
  modelBaseUrl: string,
): ThreeCharacterModelLoader {
  if (typeof GltfLoader !== "function") {
    throw new Error("GltfLoader inválido: informe o construtor do GLTFLoader");
  }
  return (asset, signal) =>
    fetchSafeCharacterModel(
      resolveCharacterModelUrl(modelBaseUrl, asset.variant),
      (bytes) =>
        new Promise<GltfResult>((resolve, reject) => {
          new GltfLoader().parse(bytes, modelBaseUrl, resolve, reject);
        }),
      signal,
    ).then((gltf) => ({
      scene: gltf.scene as ThreeCharacterModel["scene"],
      animations: (gltf.animations ?? []) as unknown as ThreeCharacterModel["animations"],
    }));
}
