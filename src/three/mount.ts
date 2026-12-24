import {
  createCharacterScene,
  type CharacterScene,
} from "../runtime/CharacterScene.js";
import {
  createThreeCharacterAdapter,
  type ThreeCharacterModel,
  type ThreeCharacterModelLoader,
  type ThreeSceneContext,
} from "./three-adapter.js";
import {
  createCanvasTexture,
  createGltfModelLoader,
  loadCharacterTexture,
  loadPanoramaTexture,
  type GltfLoaderConstructor,
} from "./loaders.js";
import type {
  CharacterClip,
  CharacterModelInput,
} from "../assets/character-models.js";
import type {
  ArmorTextureSet,
  CharacterCameraConfig,
  CharacterClipOptions,
  CharacterMotion,
} from "../runtime/types.js";
import type { EspacoDeArmadura } from "../item/armadura.js";
import type { CameraPreset } from "../runtime/CharacterScene.js";

/** The texture type of the Three.js adapter (opaque to the core). */
type ThreeTexture = unknown;

export interface MountCharacterOptions {
  canvas: HTMLCanvasElement;
  /** The host's Three.js namespace (any 0.128–0.186 build). */
  three: unknown;
  /**
   * GLTFLoader constructor. Together with `modelBaseUrl` it builds the default
   * model loader; ignored when `loadModel` is given.
   */
  gltfLoader?: GltfLoaderConstructor;
  /** Custom model loader (wins over `gltfLoader` + `modelBaseUrl`). */
  loadModel?: ThreeCharacterModelLoader;
  /** Directory that serves `classic-player.glb` and `slim-player.glb`. */
  modelBaseUrl?: string;
  model?: CharacterModelInput;
  skinUrl?: string | null;
  capeUrl?: string | null;
  /** Textura do item na mão direita. */
  heldItemUrl?: string | null;
  /**
   * Armadura vestida por espaço: URL/data URL da textura (ou a textura já
   * carregada). Capacete, peitoral e botas usam a textura `humanoid`; as
   * calças, a `humanoid_leggings`.
   */
  armorUrl?: Partial<Record<EspacoDeArmadura, string | ThreeTexture | null>> | null;
  /** Enquadramento inicial (preset ou campos parciais). */
  camera?: CameraPreset | CharacterCameraConfig;
  /** Sombra de contato no chão. Defaults to `false`. */
  groundShadow?: boolean;
  light?: "neutral" | "brand";
  /** Escala das luzes (1 = padrão). */
  lightIntensity?: number;
  /** Cor de fundo (CSS ou 0xRRGGBB). */
  background?: string | number;
  /** Imagem de fundo 360° (equiretangular, 2:1) em vez de cor. */
  panoramaUrl?: string;
  /** Nome flutuante acima da cabeça. */
  nameTag?: string;
  /** Giro automático da câmera, em rad/s (0 desliga). */
  autoRotateSpeed?: number;
  /** Camadas da pele visíveis: as duas (padrão), só a base ou só a 2ª. */
  layers?: "both" | "inner" | "outer" | "none";
  transparent?: boolean;
  fieldOfView?: number;
  cameraPosition?: readonly [number, number, number];
  cameraTarget?: readonly [number, number, number];
  /** Render size fallback when the canvas has no layout size yet. */
  width?: number;
  height?: number;
  /** Defaults to the window devicePixelRatio (the adapter caps it at 2). */
  pixelRatio?: number;
  /** MSAA do WebGL (padrão `true`); `false` em renderização por software. */
  antialias?: boolean;
  /** Follow the canvas layout size with a ResizeObserver. Defaults to `true`. */
  autoResize?: boolean;
  /** Run the requestAnimationFrame loop. Defaults to `true`. */
  animate?: boolean;
  /**
   * Limite de FPS do laço (ex.: 30). `0`/omisso = sem limite explícito além do
   * rAF. Útil para reduzir consumo em embeds e em WebGL por software.
   */
  maxFps?: number;
  /** Pausa o laço quando a aba fica oculta. Defaults to `true`. */
  pauseWhenHidden?: boolean;
  /** Pausa o laço quando o canvas sai da viewport. Defaults to `true`. */
  pauseWhenOffscreen?: boolean;
  /**
   * Teto do backing buffer (largura/altura em pixels de desenho). Em WebGL por
   * software isso evita custos enormes; omitido = sem teto.
   */
  maxCanvasSize?: number;
  onReady?: () => void;
  onError?: (error: unknown) => void;
  /** Called after every rendered frame (also useful for host-side overlays). */
  onFrame?: (deltaSeconds: number, elapsedSeconds: number) => void;
}

/**
 * Everything a page needs to drive one character. `character` stays available
 * for the low-level API; the handle adds the browser conveniences (loop,
 * resize, texture ownership) on top of it.
 */
export interface CharacterMount {
  readonly character: CharacterScene<ThreeSceneContext, ThreeCharacterModel, ThreeTexture>;
  readonly canvas: HTMLCanvasElement;
  /** Resolves when the initial model is in the scene (rejects on load error). */
  readonly ready: Promise<void>;
  readonly disposed: boolean;
  /** Load and apply a skin. A string is loaded with the Minecraft texture settings. */
  setSkin(source: string | ThreeTexture): Promise<void>;
  /** Load and apply a cape, or remove it with `null`. */
  setCape(source: string | ThreeTexture | null): Promise<void>;
  /** Load and apply the right-hand item, or remove it with `null`. */
  setHeldItem(source: string | ThreeTexture | null): Promise<void>;
  /** Load and apply worn armor per slot, or remove all with `null`. */
  setArmor(source: ArmorTextureSet<string | ThreeTexture> | null): Promise<void>;
  /** Fundo: cor, textura ou `null` (transparente). */
  setBackground(source: string | number | ThreeTexture | null): Promise<void>;
  /** Panorama 360° por URL (ou `null` volta para transparente). */
  setPanorama(url: string | null): Promise<void>;
  /** Nome flutuante acima da cabeça (ou `null`). */
  setNameTag(text: string | null): void;
  /** Liga/desliga uma camada da pele. */
  setLayerVisible(layer: "inner" | "outer", visible: boolean): void;
  /** Giro automático da câmera em rad/s (0 desliga). */
  setAutoRotate(speed: number): void;
  /** Move the camera (a preset name or partial fields). */
  setCamera(config: CameraPreset | CharacterCameraConfig): void;
  /** Swap classic ↔ slim keeping skin, cape, clip and motion. */
  setModel(model: CharacterModelInput): Promise<boolean>;
  play(clip: CharacterClip, options?: CharacterClipOptions): Promise<boolean>;
  /** Switch to procedural motion (`null` = rest pose). */
  setMotion(motion: CharacterMotion | null): void;
  resize(width?: number, height?: number, pixelRatio?: number): void;
  /** Render one frame. Defaults to a zero delta (no animation advance). */
  render(deltaSeconds?: number): void;
  /** Agenda um quadro no próximo rAF (útil com o laço pausado/limitado). */
  requestRender(): void;
  /** (Re)start the animation loop. */
  start(): void;
  /** Pause the animation loop (the scene keeps its last frame). */
  stop(): void;
  /** PNG data URL of the current frame (renders first so the buffer is fresh). */
  capture(type?: string, quality?: number): string | null;
  dispose(): void;
}

interface MountWindow {
  devicePixelRatio?: number;
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(handle: number): void;
  ResizeObserver?: typeof ResizeObserver;
}

function windowOf(canvas: HTMLCanvasElement): MountWindow {
  return (canvas.ownerDocument?.defaultView ?? globalThis) as MountWindow;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function disposeTexture(texture: unknown): void {
  (texture as { dispose?: () => void } | null)?.dispose?.();
}

/**
 * Mount a character on a canvas with zero host plumbing.
 *
 * This is the "one call" layer over `createCharacterScene` +
 * `createThreeCharacterAdapter`: it owns the render loop, the canvas resize,
 * the skin/cape textures it loads, and nothing else. The lower-level API keeps
 * existing for hosts that already have their own loop (as the DzBot site does).
 */
export function mountCharacter(options: MountCharacterOptions): CharacterMount {
  const { canvas } = options;
  if (
    !canvas ||
    typeof (canvas as { getContext?: unknown }).getContext !== "function"
  ) {
    throw new Error("mountCharacter precisa de um canvas HTML");
  }
  if (typeof options.three !== "object" || options.three === null) {
    throw new Error("mountCharacter precisa do namespace Three.js (three)");
  }

  const modelLoader =
    options.loadModel ??
    (options.gltfLoader && options.modelBaseUrl
      ? createGltfModelLoader(options.gltfLoader, options.modelBaseUrl)
      : null);
  if (!modelLoader) {
    throw new Error(
      "mountCharacter precisa de loadModel ou de gltfLoader + modelBaseUrl",
    );
  }

  const win = windowOf(canvas);
  const initialWidth = Math.max(
    1,
    options.width ?? canvas.clientWidth ?? canvas.width ?? 1,
  );
  const initialHeight = Math.max(
    1,
    options.height ?? canvas.clientHeight ?? canvas.height ?? 1,
  );
  const ehRendererPorSoftware = (): boolean => {
    try {
      const gl =
        (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ??
        (canvas.getContext("webgl") as WebGLRenderingContext | null);
      if (!gl) return false;
      const ext = gl.getExtension("WEBGL_debug_renderer_info") as {
        UNMASKED_RENDERER_WEBGL: number;
      } | null;
      const nome = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
      // Não perde o contexto: é o MESMO contexto que o renderer vai usar.
      return /swiftshader|llvmpipe|software/i.test(nome);
    } catch {
      return false;
    }
  };
  const software = ehRendererPorSoftware();
  const pixelRatioPadrao = typeof win.devicePixelRatio === "number" ? win.devicePixelRatio : 1;
  const initialPixelRatio =
    options.pixelRatio ?? (software ? 1 : Math.min(pixelRatioPadrao, 2));
  const maxFps = typeof options.maxFps === "number" && options.maxFps > 0
    ? options.maxFps
    : (software ? 15 : 0);
  const maxCanvasSize =
    typeof options.maxCanvasSize === "number" && options.maxCanvasSize > 0
      ? options.maxCanvasSize
      : (software ? 1280 : 0);
  const pauseWhenHidden = options.pauseWhenHidden ?? true;
  const pauseWhenOffscreen = options.pauseWhenOffscreen ?? true;

  const adapter = createThreeCharacterAdapter(options.three, {
    canvas,
    width: initialWidth,
    height: initialHeight,
    pixelRatio: initialPixelRatio,
    antialias: options.antialias ?? (software ? false : true),
    loadModel: modelLoader,
  });
  const character = createCharacterScene(adapter, {
    model: options.model,
    light: options.light,
    lightIntensity: options.lightIntensity,
    autoRotateSpeed: options.autoRotateSpeed,
    transparent: options.transparent,
    fieldOfView: options.fieldOfView,
    cameraPosition: options.cameraPosition,
    cameraTarget: options.cameraTarget,
    groundShadow: options.groundShadow,
  });
  if (options.camera) character.setCamera(options.camera);

  let disposed = false;
  let running = false;
  let frameHandle: number | null = null;
  let lastFrameTime: number | null = null;
  let elapsed = 0;
  const autoStart = options.animate ?? true;
  let resizeObserver: ResizeObserver | null = null;
  let intersectionObserver: IntersectionObserver | null = null;
  let visibilidadeListener: (() => void) | null = null;
  let ocultoPorDocumento = false;
  let ocultoPorViewport = false;
  let ownedSkin: ThreeTexture | null = null;
  let ownedCape: ThreeTexture | null = null;
  let ownedHeldItem: ThreeTexture | null = null;
  let ownedBackground: ThreeTexture | null = null;
  let ownedNameTag: ThreeTexture | null = null;
  /** Texturas de armadura que ESTE handle carregou (as do host não são nossas). */
  const ownedArmor = new Map<EspacoDeArmadura, ThreeTexture>();
  let skinGeneration = 0;
  let capeGeneration = 0;
  let heldItemGeneration = 0;
  let armorGeneration = 0;
  let backgroundGeneration = 0;

  const reportError = (error: unknown) => {
    try {
      options.onError?.(error);
    } catch {
      /* an error handler that throws must not kill the loop */
    }
  };

  const estaPausado = (): boolean => ocultoPorDocumento || ocultoPorViewport;

  const frame = (timestamp: number) => {
    frameHandle = null;
    if (!running || disposed) return;
    if (estaPausado()) {
      lastFrameTime = null;
      return;
    }
    const delta = lastFrameTime === null ? 0 : Math.max(0, (timestamp - lastFrameTime) / 1000);
    if (maxFps > 0 && lastFrameTime !== null && delta < 1 / maxFps) {
      frameHandle = win.requestAnimationFrame(frame);
      return;
    }
    lastFrameTime = timestamp;
    elapsed += delta;
    try {
      character.update(delta);
      options.onFrame?.(delta, elapsed);
    } catch (error) {
      reportError(error);
      stopLoop();
      return;
    }
    if (running && !disposed && !estaPausado()) {
      frameHandle = win.requestAnimationFrame(frame);
    }
  };

  const startLoop = () => {
    if (disposed || running) return;
    running = true;
    lastFrameTime = null;
    if (!estaPausado()) frameHandle = win.requestAnimationFrame(frame);
  };

  const stopLoop = () => {
    running = false;
    if (frameHandle !== null) {
      win.cancelAnimationFrame(frameHandle);
      frameHandle = null;
    }
  };

  const requestRender = () => {
    if (disposed) return;
    if (running) {
      if (frameHandle === null && !estaPausado()) frameHandle = win.requestAnimationFrame(frame);
      return;
    }
    try {
      character.update(0);
    } catch (error) {
      reportError(error);
    }
  };

  const resize = (width?: number, height?: number, pixelRatio?: number) => {
    if (disposed) return;
    let w = width ?? Math.max(1, canvas.clientWidth || canvas.width || initialWidth);
    let h = height ?? Math.max(1, canvas.clientHeight || canvas.height || initialHeight);
    const pr =
      pixelRatio ??
      options.pixelRatio ??
      (software ? 1 : (typeof win.devicePixelRatio === "number" ? win.devicePixelRatio : 1));
    if (maxCanvasSize > 0) {
      const escala = Math.min(1, maxCanvasSize / (w * pr), maxCanvasSize / (h * pr));
      if (escala < 1) {
        w = Math.max(1, Math.floor(w * escala));
        h = Math.max(1, Math.floor(h * escala));
      }
    }
    character.resize(w, h, pr);
  };

  const setSkin = async (source: string | ThreeTexture): Promise<void> => {
    const generation = ++skinGeneration;
    if (typeof source === "string") {
      const texture = await loadCharacterTexture(options.three, source);
      if (disposed || generation !== skinGeneration) {
        disposeTexture(texture);
        return;
      }
      character.setSkin(texture);
      const previous = ownedSkin;
      ownedSkin = texture;
      disposeTexture(previous);
      return;
    }
    character.setSkin(source);
    const previous = ownedSkin;
    ownedSkin = null;
    disposeTexture(previous);
  };

  const setCape = async (source: string | ThreeTexture | null): Promise<void> => {
    const generation = ++capeGeneration;
    if (source === null) {
      character.setCape(null);
      const previous = ownedCape;
      ownedCape = null;
      disposeTexture(previous);
      return;
    }
    if (typeof source === "string") {
      const texture = await loadCharacterTexture(options.three, source);
      if (disposed || generation !== capeGeneration) {
        disposeTexture(texture);
        return;
      }
      character.setCape(texture);
      const previous = ownedCape;
      ownedCape = texture;
      disposeTexture(previous);
      return;
    }
    character.setCape(source);
    const previous = ownedCape;
    ownedCape = null;
    disposeTexture(previous);
  };

  const setHeldItem = async (source: string | ThreeTexture | null): Promise<void> => {
    const generation = ++heldItemGeneration;
    if (source === null) {
      character.setHeldItem(null);
      const previous = ownedHeldItem;
      ownedHeldItem = null;
      disposeTexture(previous);
      return;
    }
    if (typeof source === "string") {
      // O item é um PLANO comum: flipY normal (ao contrário da skin/capa, cujas
      // UVs são as do modelo do Minecraft).
      const texture = await loadCharacterTexture(options.three, source, {
        flipY: true,
      });
      if (disposed || generation !== heldItemGeneration) {
        disposeTexture(texture);
        return;
      }
      character.setHeldItem(texture);
      const previous = ownedHeldItem;
      ownedHeldItem = texture;
      disposeTexture(previous);
      return;
    }
    character.setHeldItem(source);
    const previous = ownedHeldItem;
    ownedHeldItem = null;
    disposeTexture(previous);
  };

  const setArmor = async (
    source: ArmorTextureSet<string | ThreeTexture> | null,
  ): Promise<void> => {
    const generation = ++armorGeneration;
    if (source === null) {
      character.setArmor(null);
      for (const textura of ownedArmor.values()) disposeTexture(textura);
      ownedArmor.clear();
      return;
    }
    const resolvido: ArmorTextureSet<ThreeTexture> = {};
    const carregadas = new Map<EspacoDeArmadura, ThreeTexture>();
    try {
      for (const espaco of ["head", "chest", "legs", "feet"] as const) {
        const valor = source[espaco];
        if (valor === null || valor === undefined) continue;
        if (typeof valor === "string") {
          // UV de armadura é o layout do Minecraft: flipY padrão (como a pele).
          const textura = await loadCharacterTexture(options.three, valor);
          carregadas.set(espaco, textura);
          resolvido[espaco] = textura;
        } else {
          resolvido[espaco] = valor;
        }
      }
    } catch (error) {
      for (const textura of carregadas.values()) disposeTexture(textura);
      throw error;
    }
    if (disposed || generation !== armorGeneration) {
      for (const textura of carregadas.values()) disposeTexture(textura);
      return;
    }
    character.setArmor(resolvido);
    for (const textura of ownedArmor.values()) disposeTexture(textura);
    ownedArmor.clear();
    for (const [espaco, textura] of carregadas) ownedArmor.set(espaco, textura);
  };

  const setBackground = async (
    source: string | number | ThreeTexture | null,
  ): Promise<void> => {
    ++backgroundGeneration;
    character.setBackground(source);
    const previous = ownedBackground;
    ownedBackground = null;
    disposeTexture(previous);
  };

  const setPanorama = async (url: string | null): Promise<void> => {
    if (url === null) {
      await setBackground(null);
      return;
    }
    const generation = ++backgroundGeneration;
    const texture = await loadPanoramaTexture(options.three, url);
    if (disposed || generation !== backgroundGeneration) {
      disposeTexture(texture);
      return;
    }
    character.setBackground(texture);
    const previous = ownedBackground;
    ownedBackground = texture;
    disposeTexture(previous);
  };

  const setNameTag = (text: string | null): void => {
    if (disposed) return;
    if (text === null) {
      character.setNameTag(null);
      const previous = ownedNameTag;
      ownedNameTag = null;
      disposeTexture(previous);
      return;
    }
    const doc = canvas.ownerDocument;
    if (!doc) return;
    const texture = createCanvasTexture(options.three, paintNameTag(doc, text));
    character.setNameTag(texture);
    const previous = ownedNameTag;
    ownedNameTag = texture;
    disposeTexture(previous);
  };

  const setLayerVisible = (layer: "inner" | "outer", visible: boolean): void => {
    if (!disposed) character.setLayerVisible(layer, visible);
  };

  const setAutoRotate = (speed: number): void => {
    if (!disposed) character.setAutoRotate(speed);
  };

  const aplicarCamadas = (layers: "both" | "inner" | "outer" | "none"): void => {
    setLayerVisible("inner", layers === "both" || layers === "inner");
    setLayerVisible("outer", layers === "both" || layers === "outer");
  };

  resize();

  character.ready.then(
    () => {
      if (disposed) return;
      resize();
      character.update(0);
      options.onReady?.();
      if (autoStart) startLoop();
    },
    (error) => {
      if (disposed) return;
      reportError(error);
    },
  );

  if (options.skinUrl) void setSkin(options.skinUrl).catch(reportError);
  if (options.capeUrl) void setCape(options.capeUrl).catch(reportError);
  if (options.heldItemUrl) void setHeldItem(options.heldItemUrl).catch(reportError);
  if (options.armorUrl) void setArmor(options.armorUrl).catch(reportError);
  if (options.background !== undefined) void setBackground(options.background).catch(reportError);
  if (options.panoramaUrl) void setPanorama(options.panoramaUrl).catch(reportError);
  if (options.nameTag) setNameTag(options.nameTag);
  if (options.layers) aplicarCamadas(options.layers);
  if (options.autoRotateSpeed !== undefined) setAutoRotate(options.autoRotateSpeed);

  if ((options.autoResize ?? true) && typeof win.ResizeObserver === "function") {
    resizeObserver = new win.ResizeObserver(() => resize());
    resizeObserver.observe(canvas);
  }

  if (pauseWhenHidden && typeof (globalThis as any).document !== "undefined") {
    const doc = (globalThis as any).document as Document;
    ocultoPorDocumento = !!doc.hidden;
    visibilidadeListener = () => {
      ocultoPorDocumento = !!doc.hidden;
      if (!ocultoPorDocumento && running && !disposed && !estaPausado()) {
        lastFrameTime = null;
        if (frameHandle === null) frameHandle = win.requestAnimationFrame(frame);
      }
    };
    doc.addEventListener("visibilitychange", visibilidadeListener);
  }

  if (pauseWhenOffscreen && typeof (globalThis as any).IntersectionObserver === "function") {
    const observer = new (globalThis as any).IntersectionObserver((entries: any[]) => {
      const entry = entries[entries.length - 1];
      const visivel = !!entry?.isIntersecting;
      ocultoPorViewport = !visivel;
      if (visivel && running && !disposed && !estaPausado()) {
        lastFrameTime = null;
        if (frameHandle === null) frameHandle = win.requestAnimationFrame(frame);
      }
    });
    observer.observe(canvas);
    intersectionObserver = observer;
  }

  return {
    character,
    canvas,
    ready: character.ready,
    get disposed() {
      return disposed;
    },
    setSkin,
    setCape,
    setHeldItem,
    setArmor,
    setBackground,
    setPanorama,
    setNameTag,
    setLayerVisible,
    setAutoRotate,
    setCamera: (config) => character.setCamera(config),
    setModel: (model) => character.setModel(model),
    play: (clip, clipOptions) => character.playAnimation(clip, clipOptions),
    setMotion: (motion) => character.setProceduralMotion(motion),
    resize,
    render: (deltaSeconds = 0) => {
      if (disposed) return;
      character.update(deltaSeconds);
    },
    requestRender,
    start: startLoop,
    stop: stopLoop,
    capture: (type = "image/png", quality) => {
      if (disposed) return null;
      character.update(0);
      return canvas.toDataURL(type, quality);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      stopLoop();
      resizeObserver?.disconnect();
      resizeObserver = null;
      intersectionObserver?.disconnect();
      intersectionObserver = null;
      if (visibilidadeListener && typeof (globalThis as any).document !== "undefined") {
        (globalThis as any).document.removeEventListener("visibilitychange", visibilidadeListener);
      }
      visibilidadeListener = null;
      disposeTexture(ownedSkin);
      disposeTexture(ownedCape);
      disposeTexture(ownedHeldItem);
      disposeTexture(ownedBackground);
      disposeTexture(ownedNameTag);
      for (const textura of ownedArmor.values()) disposeTexture(textura);
      ownedArmor.clear();
      ownedSkin = null;
      ownedCape = null;
      ownedHeldItem = null;
      ownedBackground = null;
      ownedNameTag = null;
      character.dispose();
    },
  };
}

/**
 * Pinta o nome num canvas (o texto do `NameTagObject` do skinview3d).
 *
 * Fonte: a `Minecraft` do skinview3d se a página a tiver declarado, senão a
 * monoespaçada do sistema. O fundo é o mesmo `rgba(0,0,0,.25)` deles e as
 * margens são [topo, direita, baixo, esquerda].
 */
function paintNameTag(doc: Document, text: string): HTMLCanvasElement {
  const margem: [number, number, number, number] = [5, 10, 5, 10];
  const fonte = '48px "Minecraft", ui-monospace, monospace';
  const canvas = doc.createElement("canvas");
  let ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.font = fonte;
  const metrics = ctx.measureText(text);
  canvas.width = Math.max(
    1,
    Math.ceil(margem[3] + metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight + margem[1]),
  );
  canvas.height = Math.max(
    1,
    Math.ceil(margem[0] + metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent + margem[2]),
  );
  // Redimensionar o canvas zera o contexto: pegar de novo.
  ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.font = fonte;
  ctx.fillStyle = "rgba(0,0,0,.25)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "white";
  ctx.fillText(
    text,
    margem[3] + metrics.actualBoundingBoxLeft,
    margem[0] + metrics.actualBoundingBoxAscent,
  );
  return canvas;
}
