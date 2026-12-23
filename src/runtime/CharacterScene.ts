import {
  CHARACTER_CLIPS,
  getCharacterModelAsset,
  type CharacterClip,
  type CharacterModelAsset,
  type CharacterModelInput,
} from "../assets/character-models.js";
import {
  computarPoseDoPersonagem,
  POSE_BLEND_DAMP,
  suavizarPose,
  type PoseDoPersonagem,
} from "../animation/vanilla.js";
import type {
  ArmorTextureSet,
  CharacterCameraConfig,
  CharacterClipOptions,
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./types.js";

export interface CreateCharacterSceneOptions {
  model?: CharacterModelInput;
  light?: CharacterSceneConfig["light"];
  /** Escala das luzes da cena (1 = padrão). */
  lightIntensity?: number;
  transparent?: boolean;
  fieldOfView?: number;
  cameraPosition?: readonly [number, number, number];
  cameraTarget?: readonly [number, number, number];
  /** Desenha a sombra de contato no chão. Padrão: false. */
  groundShadow?: boolean;
  /**
   * Giro automático da câmera em volta do personagem, em rad/s.
   *
   * É o `autoRotate` do skinview3d, mas orbitando a CÂMERA: o yaw do modelo
   * continua sendo do host (a mesma regra do `setCamera`).
   */
  autoRotateSpeed?: number;
}

/**
 * Enquadramentos prontos.
 *
 * São os mesmos números já usados nas prévias do site (corpo inteiro, busto,
 * voo), mais uma vista de costas — a única que mostra as asas de elytra, já
 * que a pose de planagem aponta o corpo para longe da câmera frontal.
 */
export const CAMERA_PRESETS = {
  "corpo-inteiro": {
    position: [0, 1.12, 4.9],
    target: [0, 1.02, 0],
    fieldOfView: 32,
  },
  busto: { position: [0, 1.34, 2.55], target: [0, 1.33, 0], fieldOfView: 32 },
  voo: { position: [0, 1.12, 5.4], target: [0, 1.02, 0], fieldOfView: 36 },
  costas: { position: [0, 1.3, -4.4], target: [0, 1.1, 0], fieldOfView: 34 },
} as const satisfies Record<string, Required<CharacterCameraConfig>>;

export type CameraPreset = keyof typeof CAMERA_PRESETS;

const DEFAULT_CONFIG = {
  fieldOfView: 32,
  cameraPosition: [0, 1.12, 4.9] as const,
  cameraTarget: [0, 1.02, 0] as const,
  light: "neutral" as const,
  lightIntensity: 1,
  transparent: true,
  groundShadow: false,
};

/**
 * Drop explicit `undefined` entries before merging over the defaults.
 *
 * `{ ...defaults, ...{ fieldOfView: undefined } }` loses the default: a host
 * that forwards an optional option verbatim (`{ fieldOfView: input.fov }`)
 * would get `undefined` instead of 32. Absence and `undefined` must mean the
 * same thing at this boundary.
 */
function definedEntries<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

/** Pose de repouso: o que o modelo mostra sem movimento nem clipe. */
const REPOUSO = {
  velocidade: 0,
  pitch: 0,
  headYaw: 0,
  bodyYaw: 0,
  yawReferencia: 0,
} as const;

export class CharacterScene<TScene, TModel, TTexture> {
  /**
   * A primeira carga do modelo.
   *
   * Ela resolve quando o modelo inicial terminou de entrar (e resolve em
   * silêncio se a cena for descartada no meio). Trocar o modelo depois usa
   * `setModel`, que devolve a própria promessa da troca.
   */
  readonly ready: Promise<void>;
  readonly adapter: CharacterSceneAdapter<TScene, TModel, TTexture>;
  readonly scene: TScene;

  private abortController = new AbortController();
  private loadGeneration = 0;
  private currentAsset: CharacterModelAsset;
  private model: TModel | null = null;
  private skin: TTexture | null = null;
  private cape: TTexture | null = null;
  private heldItem: TTexture | null = null;
  private armor: ArmorTextureSet<TTexture> | null = null;
  private nameTag: TTexture | null = null;
  private layers: Partial<Record<"inner" | "outer", boolean>> = {};
  private camadasDePose = new Map<string, (pose: PoseDoPersonagem) => PoseDoPersonagem>();
  private autoRotateSpeed: number;
  private hasSkin = false;
  private hasCape = false;
  private hasHeldItem = false;
  private selectedClip: CharacterClip | null = null;
  private clipOptions: Required<CharacterClipOptions> = {
    repeat: true,
    fadeSeconds: 0.2,
    speed: 1,
  };
  private motion: CharacterMotion | null = null;
  /**
   * A última pose DESENHADA, para a próxima ser interpolada a partir dela.
   *
   * ⭐ Trocar de postura (em pé → deitado, andar → sentado) é um degrau nos
   * ângulos; sem este estado a troca aparece como um corte seco no meio do
   * quadro. Ele guarda o que está na tela, não o alvo, para a suavização ser
   * exponencial de verdade (e nunca passar do alvo).
   */
  private poseSuave: PoseDoPersonagem | null = null;
  private elapsedSeconds = 0;
  private disposed = false;

  constructor(
    adapter: CharacterSceneAdapter<TScene, TModel, TTexture>,
    options: CreateCharacterSceneOptions,
  ) {
    this.adapter = adapter;
    const config: CharacterSceneConfig = {
      ...DEFAULT_CONFIG,
      ...definedEntries(options),
      model: getCharacterModelAsset(options.model ?? "default"),
    };
    this.currentAsset = config.model;
    this.autoRotateSpeed = Number.isFinite(options.autoRotateSpeed)
      ? (options.autoRotateSpeed as number)
      : 0;
    this.scene = adapter.createScene(config);
    this.ready = this.load(config.model).then(() => undefined);
  }

  /**
   * O modelo que está carregado (ou sendo carregado) agora.
   *
   * Ele muda no começo da troca, não no fim: `setModel` é assíncrono e a
   * pergunta "qual modelo?" responde o pedido mais recente.
   */
  get modelAsset(): CharacterModelAsset {
    return this.currentAsset;
  }

  /** O modelo já está na cena (a carga terminou e não foi descartada). */
  get isReady(): boolean {
    return this.model !== null;
  }

  get disposedState(): boolean {
    return this.disposed;
  }

  /**
   * Troca o modelo (classic ↔ slim) sem recriar a cena.
   *
   * A carga anterior é cancelada; skin, capa, clipe e pose continuam valendo
   * no modelo novo. Resolve `false` quando a troca foi descartada (cena
   * descartada ou outra troca mais nova começou), e rejeita se o carregador
   * falhar de verdade.
   */
  async setModel(model: CharacterModelInput): Promise<boolean> {
    if (this.disposed) return false;
    return this.load(getCharacterModelAsset(model), true);
  }

  /**
   * Carrega um modelo.
   *
   * `reaplicarClipe` só é verdadeiro na TROCA: o clipe selecionado precisa
   * voltar no modelo novo. Na carga inicial, quem aplica o clipe é a chamada
   * de `playAnimation` que o pediu (ela continua depois de `ready`) — aplicar
   * aqui também tocaria o mesmo clipe duas vezes.
   */
  private async load(asset: CharacterModelAsset, reaplicarClipe = false): Promise<boolean> {
    const generation = ++this.loadGeneration;
    this.abortController.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.currentAsset = asset;

    let loaded: TModel;
    try {
      loaded = await this.adapter.loadModel(asset, controller.signal);
    } catch (error) {
      // Cancelamento (descarte ou troca mais nova) não é falha da aplicação.
      if (controller.signal.aborted || this.disposed || generation !== this.loadGeneration) {
        return false;
      }
      throw error;
    }
    if (this.disposed || generation !== this.loadGeneration || controller.signal.aborted) {
      this.adapter.disposeModel(loaded);
      return false;
    }

    try {
      this.adapter.attachModel(this.scene, loaded);
    } catch (error) {
      this.adapter.disposeModel(loaded);
      throw error;
    }

    const previous = this.model;
    this.model = loaded;
    try {
      if (this.hasSkin && this.skin !== null) this.adapter.setSkin(loaded, this.skin);
      if (this.hasCape) this.adapter.setCape(loaded, this.cape);
      if (this.hasHeldItem) this.adapter.setHeldItem?.(loaded, this.heldItem);
      if (this.armor) this.adapter.setArmor?.(loaded, this.armor);
      if (this.nameTag !== null) this.adapter.setNameTag?.(loaded, this.nameTag);
      for (const [camada, visivel] of Object.entries(this.layers)) {
        this.adapter.setLayerVisible?.(loaded, camada as "inner" | "outer", visivel);
      }
      if (this.selectedClip && reaplicarClipe) {
        const played = this.adapter.playClip(
          this.scene,
          loaded,
          this.selectedClip,
          this.clipOptions,
        );
        if (!played) {
          this.selectedClip = null;
          this.applyCurrentPose();
        }
      } else if (!this.selectedClip) {
        this.applyCurrentPose();
      }
    } catch (error) {
      this.model = previous;
      this.adapter.disposeModel(loaded);
      throw error;
    }

    // Só depois de o novo estar aplicado: se o dispose do antigo falhar, o
    // novo já está na cena e a cena continua utilizável.
    if (previous) this.adapter.disposeModel(previous);
    return true;
  }

  private applyCurrentPose(): void {
    if (!this.model) return;
    this.aplicarPoseSuave(1 / 60);
  }

  /** A pose-alvo agora (sem suavização). */
  private poseAlvo(): PoseDoPersonagem {
    return computarPoseDoPersonagem({
      ...(this.motion ?? REPOUSO),
      t: this.motion?.t ?? this.elapsedSeconds,
    });
  }

  /**
   * Interpola a pose na tela até a pose-alvo e a aplica.
   *
   * A suavização é exponencial (independe da taxa de quadros) e mora aqui, na
   * cena, porque é ela que vê o `dt`: o `computarPoseDoPersonagem` continua
   * PURO e exato (os specs medem os valores do vanilla direto nele).
   */
  private aplicarPoseSuave(dt: number): void {
    if (!this.model) return;
    const alvo = this.poseAlvo();
    this.poseSuave = this.poseSuave
      ? suavizarPose(this.poseSuave, alvo, POSE_BLEND_DAMP, dt)
      : alvo;
    this.adapter.applyPose(this.model, this.aplicarCamadas(this.poseSuave));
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

  /** Item na mão direita (null limpa). Vale antes ou depois da carga. */
  setHeldItem(texture: TTexture | null): void {
    if (this.disposed) return;
    this.heldItem = texture;
    this.hasHeldItem = true;
    if (this.model) this.adapter.setHeldItem?.(this.model, texture);
  }

  /**
   * Armadura vestida por espaço (null tira todas). Vale antes ou depois da
   * carga: o que foi pedido é reaplicado no modelo novo.
   */
  setArmor(armor: ArmorTextureSet<TTexture> | null): void {
    if (this.disposed) return;
    this.armor = armor;
    if (this.model) this.adapter.setArmor?.(this.model, armor);
  }

  /**
   * Fundo da cena: `null` limpa, número/string é cor, o resto é textura.
   *
   * Uma textura com `mapping` de panorama (ver `loadPanoramaTexture`) vira o
   * céu 360°; sem o mapping, é uma imagem de fundo comum.
   */
  setBackground(background: TTexture | string | number | null): void {
    if (this.disposed) return;
    this.adapter.setBackground?.(this.scene, background);
  }

  /** Nome flutuante acima da cabeça (textura pintada pelo host), ou null. */
  setNameTag(texture: TTexture | null): void {
    if (this.disposed) return;
    this.nameTag = texture;
    if (this.model) this.adapter.setNameTag?.(this.model, texture);
  }

  /** Liga/desliga uma camada da pele (interna = base, externa = 2ª camada). */
  setLayerVisible(layer: "inner" | "outer", visible: boolean): void {
    if (this.disposed) return;
    this.layers[layer] = visible;
    if (this.model) this.adapter.setLayerVisible?.(this.model, layer, visible);
  }

  /** Giro automático da câmera em volta do personagem (rad/s; 0 desliga). */
  setAutoRotate(speed: number): void {
    this.autoRotateSpeed = Number.isFinite(speed) ? speed : 0;
  }

  /**
   * Instala (ou remove) uma camada de pose por id.
   *
   * A camada roda DEPOIS da suavização e ANTES do adaptador: é o gancho de quem
   * quer somar movimentos por cima do que a cena calculou (uma animação vinda de
   * arquivo, um tremor, um ajuste do host) sem reimplementar a pose.
   */
  setPoseLayer(id: string, layer: ((pose: PoseDoPersonagem) => PoseDoPersonagem) | null): void {
    if (this.disposed) return;
    if (layer === null) this.camadasDePose.delete(id);
    else this.camadasDePose.set(id, layer);
    if (!this.model) return;
    if (this.poseSuave) this.adapter.applyPose(this.model, this.aplicarCamadas(this.poseSuave));
    // Tirar a última camada sem movimento devolve o boneco ao repouso em vez de
    // congelá-lo no meio da animação que saiu.
    if (this.camadasDePose.size === 0 && this.motion === null && this.poseSuave) {
      this.poseSuave = null;
      this.adapter.applyPose(this.model, this.poseAlvo());
    }
  }

  /** A pose com todas as camadas instaladas aplicadas, em ordem de entrada. */
  private aplicarCamadas(pose: PoseDoPersonagem): PoseDoPersonagem {
    let resultado = pose;
    for (const camada of this.camadasDePose.values()) resultado = camada(resultado);
    return resultado;
  }

  /**
   * Move a câmera: um enquadramento pronto (`CAMERA_PRESETS`) ou campos
   * parciais. Adaptadores sem `setCamera` ignoram em silêncio.
   */
  setCamera(config: CharacterCameraConfig | CameraPreset): void {
    if (this.disposed) return;
    const resolvido = typeof config === "string" ? CAMERA_PRESETS[config] : config;
    this.adapter.setCamera?.(this.scene, resolvido);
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
      speed: Number.isFinite(options.speed)
        ? Math.min(4, Math.max(0.1, options.speed ?? 1))
        : 1,
    };
    await this.ready;
    if (this.disposed || !this.model) return false;
    // Outra troca (movimento, outro clipe) aconteceu enquanto o modelo carregava.
    if (this.selectedClip !== clip) return false;
    const played = this.adapter.playClip(
      this.scene,
      this.model,
      clip,
      this.clipOptions,
    );
    if (!played) this.selectedClip = null;
    return played;
  }

  setProceduralMotion(motion: CharacterMotion | null): void {
    if (this.disposed) return;
    this.motion = motion;
    this.selectedClip = null;
    // Voltar ao repouso não é uma transição: ele é o estado neutro.
    if (motion === null) this.poseSuave = null;
    if (!this.model) return;
    this.adapter.stopClips(this.scene, this.model, 0.2);
    this.aplicarPoseSuave(1 / 60);
  }

  update(deltaSeconds: number, beforeRender?: () => void): void {
    if (this.disposed || !this.model) return;
    const dt = Number.isFinite(deltaSeconds)
      ? Math.min(0.1, Math.max(0, deltaSeconds))
      : 0;
    this.elapsedSeconds += dt;

    if (this.autoRotateSpeed !== 0) {
      this.adapter.rotateCamera?.(this.scene, this.autoRotateSpeed * dt);
    }

    this.adapter.update(this.scene, this.model, dt);
    // Sem movimento procedural a pose não rodaria… exceto quando há uma
    // camada instalada: ela precisa de uma pose-base para se apoiar.
    if (this.motion || this.camadasDePose.size > 0) {
      this.aplicarPoseSuave(dt);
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
    this.heldItem = null;
    this.armor = null;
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
  CharacterCameraConfig,
  CharacterMotion,
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "./types.js";
