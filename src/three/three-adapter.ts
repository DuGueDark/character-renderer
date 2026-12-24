import {
  CHARACTER_CLIPS,
  type CharacterClip,
  type CharacterModelAsset,
} from "../assets/character-models.js";
import type {
  CharacterSceneAdapter,
  CharacterSceneConfig,
  CharacterSceneSize,
} from "../runtime/types.js";
import type { PoseDoPersonagem } from "../animation/vanilla.js";
import {
  AJUSTE_DO_RIG,
  caixasDaPeca,
  malhaDaCaixa,
  type CaixaDaPeca,
} from "../item/armadura.js";

interface VectorPort {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): this;
}

interface EulerPort {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number, order?: string): this;
}

interface QuaternionPort {
  copy(value: QuaternionPort): this;
  multiply(value: QuaternionPort): this;
  setFromEuler(value: EulerPort): this;
}

interface MaterialPort {
  name?: string;
  map?: unknown;
  transparent?: boolean;
  alphaTest?: number;
  side?: number;
  needsUpdate?: boolean;
  dispose?(): void;
}

interface GeometryPort {
  dispose?(): void;
  setAttribute?(name: string, attribute: unknown): void;
  setIndex?(index: number[]): void;
}

interface Object3DPort {
  name: string;
  parent?: Object3DPort | null;
  position: VectorPort;
  rotation: EulerPort;
  quaternion: QuaternionPort;
  scale: VectorPort;
  visible: boolean;
  /** Só a cena usa: fundo (cor, textura ou null). */
  background?: unknown;
  isMesh?: boolean;
  material?: MaterialPort | MaterialPort[];
  geometry?: GeometryPort;
  renderOrder?: number;
  frustumCulled?: boolean;
  add(...objects: Object3DPort[]): void;
  remove(...objects: Object3DPort[]): void;
  traverse(visitor: (object: Object3DPort) => void): void;
  getObjectByName(name: string): Object3DPort | undefined;
  /**
   * Posição no mundo de um osso (o Three já atualiza as matrizes dos pais
   * dentro dela). Opcional: um runtime mínimo de testes pode não ter.
   */
  getWorldPosition?(target: VectorPort): VectorPort;
}

interface CameraPort extends Object3DPort {
  aspect: number;
  fov: number;
  updateProjectionMatrix(): void;
  lookAt(x: number, y: number, z: number): void;
}

interface RendererPort {
  setPixelRatio(pixelRatio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Object3DPort, camera: CameraPort): void;
  dispose(): void;
}

interface AnimationClipPort {
  name: string;
  duration: number;
  tracks: readonly unknown[];
}

interface AnimationActionPort {
  enabled: boolean;
  clampWhenFinished: boolean;
  reset(): this;
  setLoop(mode: number, repetitions: number): this;
  setEffectiveTimeScale(scale: number): this;
  setEffectiveWeight(weight: number): this;
  fadeIn(seconds: number): this;
  fadeOut(seconds: number): this;
  play(): this;
}

interface MixerPort {
  clipAction(clip: AnimationClipPort): AnimationActionPort;
  update(deltaSeconds: number): void;
  stopAllAction(): void;
  uncacheRoot(root: Object3DPort): void;
}

interface ThreeRuntime {
  Scene: new () => Object3DPort;
  PerspectiveCamera: new (
    fieldOfView: number,
    aspect: number,
    near: number,
    far: number,
  ) => CameraPort;
  WebGLRenderer: new (options: {
    canvas: unknown;
    antialias: boolean;
    alpha: boolean;
  }) => RendererPort;
  AmbientLight: new (color: number, intensity: number) => Object3DPort;
  DirectionalLight: new (color: number, intensity: number) => Object3DPort;
  MeshLambertMaterial: new (options: {
    map: unknown;
    transparent: boolean;
    alphaTest: number;
    side: number;
  }) => MaterialPort;
  MeshBasicMaterial: new (options: {
    map?: unknown;
    transparent?: boolean;
    alphaTest?: number;
    side?: number;
    depthWrite?: boolean;
  }) => MaterialPort;
  Mesh: new (geometry: unknown, material: unknown) => Object3DPort;
  PlaneGeometry: new (width?: number, height?: number) => { dispose?(): void };
  /**
   * Opcionais: só quem pede armadura precisa deles.
   *
   * A armadura é uma malha própria (6 quads por caixa, UV do atlas 64×32), e
   * montá-la com `PlaneGeometry` exigiria reescrever atributos de qualquer
   * jeito. Sem estes dois, `setArmor` falha com uma mensagem clara em vez de
   * desenhar nada (armadura que não aparece é o pior resultado).
   */
  BufferGeometry?: new () => GeometryPort;
  Float32BufferAttribute?: new (array: number[], itemSize: number) => unknown;
  DataTexture: new (
    data: Uint8Array,
    width: number,
    height: number,
    format: number,
  ) => { needsUpdate?: boolean; dispose?(): void };
  /**
   * Opcionais do "viewer": fundo, giro, nome e camadas.
   *
   * Cada recurso declara o que precisa e falha com mensagem clara se o
   * namespace injetado não tiver a peça (o mesmo contrato da armadura).
   */
  Color?: new (value: number | string) => unknown;
  Vector3?: new () => VectorPort;
  Sprite?: new (material: unknown) => Object3DPort;
  SpriteMaterial?: new (options: {
    map?: unknown;
    transparent?: boolean;
    alphaTest?: number;
    depthTest?: boolean;
    depthWrite?: boolean;
  }) => MaterialPort;
  Euler: new () => EulerPort;
  Quaternion: new () => QuaternionPort;
  AnimationMixer: new (root: Object3DPort) => MixerPort;
  FrontSide: number;
  DoubleSide: number;
  RGBAFormat: number;
  LoopRepeat: number;
  LoopOnce: number;
}

export interface ThreeCharacterModel {
  scene: Object3DPort;
  animations: readonly AnimationClipPort[];
}

export type ThreeCharacterModelLoader = (
  asset: CharacterModelAsset,
  signal: AbortSignal,
) => Promise<ThreeCharacterModel>;

export interface ThreeCharacterAdapterOptions {
  canvas: unknown;
  loadModel: ThreeCharacterModelLoader;
  width?: number;
  height?: number;
  pixelRatio?: number;
  /**
   * MSAA do WebGL (padrão `true`). Em renderização por software
   * (SwiftShader/llvmpipe) o MSAA custa várias vezes o quadro: quem detecta
   * esse ambiente passa `false`.
   */
  antialias?: boolean;
}

export interface ThreeSceneContext {
  scene: Object3DPort;
  camera: CameraPort;
  renderer: RendererPort;
  mixer: MixerPort | null;
  actions: Map<CharacterClip, AnimationActionPort>;
  activeClip: CharacterClip | null;
  bones: Map<string, Object3DPort>;
  bindQuaternions: Map<string, QuaternionPort>;
  bindPositions: Map<string, { x: number; y: number; z: number }>;
  heldItem: Object3DPort | null;
  /** Malhas de armadura criadas pelo adaptador (para limpar ao trocar). */
  armor: Object3DPort[];
  ground: Object3DPort | null;
  /** As luzes da cena (a intensidade é ajustável em tempo real). */
  ambient: Object3DPort | null;
  keyLight: Object3DPort | null;
  fillLight: Object3DPort | null;
  /** Nome flutuante acima da cabeça (Sprite), ou null. */
  nameTag: Object3DPort | null;
  /** Alvo atual da câmera: o centro do giro automático. */
  cameraTarget: { x: number; y: number; z: number };
  euler: EulerPort;
  deltaQuaternion: QuaternionPort;
}

const BONE_NAMES = {
  body: "Body",
  head: "Head",
  leftArm: "Left_Arm",
  rightArm: "Right_Arm",
  leftLeg: "Left_Leg",
  rightLeg: "Right_Leg",
} as const;

function objectMaterials(object: Object3DPort): MaterialPort[] {
  if (!object.material) return [];
  return Array.isArray(object.material) ? object.material : [object.material];
}

function isCapeMesh(object: Object3DPort): boolean {
  return (
    object.name === "Cape_2" ||
    object.name.toLowerCase().includes("cape") ||
    objectMaterials(object).some((material) =>
      String(material.name ?? "").toLowerCase().includes("cape"),
    )
  );
}

/** Malhas que o adaptador criou (não fazem parte do GLB nem da skin). */
function isAdapterMesh(object: Object3DPort): boolean {
  return object.name === "HeldItem" || object.name.startsWith("Armor_");
}

function meshObjects(root: Object3DPort): Object3DPort[] {
  const meshes: Object3DPort[] = [];
  root.traverse((object) => {
    if (object.isMesh) meshes.push(object);
  });
  return meshes;
}

/**
 * The one owner of "put this texture on this mesh".
 *
 * Skin and cape both go through here: two copies of the material swap would
 * diverge in silence (one keeping the old material name, the other not
 * disposing the old material), and the visible defect would be a texture
 * that never changes.
 */
function replaceTexture(
  runtime: ThreeRuntime,
  object: Object3DPort,
  texture: unknown,
): void {
  const source = objectMaterials(object);
  const replacements = source.map((material) => {
    const replacement = new runtime.MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.1,
      side: runtime.FrontSide,
    });
    replacement.name = material.name;
    return replacement;
  });
  for (const material of source) material.dispose?.();
  if (Array.isArray(object.material)) object.material = replacements;
  else object.material = replacements[0];
  object.renderOrder = object.name.endsWith("_Layer") ? 1 : 0;
}

/**
 * A sombra de contato: um disco escuro com alfa radial sob os pés.
 *
 * A textura é gerada em código (`DataTexture`) em vez de vir de um PNG: o
 * pacote não embute imagem nenhuma, e um gradiente radial de 128×128 é barato.
 */
function criarSombraDeContato(runtime: ThreeRuntime): Object3DPort {
  const tamanho = 128;
  const dados = new Uint8Array(tamanho * tamanho * 4);
  for (let y = 0; y < tamanho; y += 1) {
    for (let x = 0; x < tamanho; x += 1) {
      const dx = ((x + 0.5) / tamanho) * 2 - 1;
      const dy = ((y + 0.5) / tamanho) * 2 - 1;
      const distancia = Math.min(1, Math.sqrt(dx * dx + dy * dy));
      const indice = (y * tamanho + x) * 4;
      dados[indice] = 0;
      dados[indice + 1] = 0;
      dados[indice + 2] = 0;
      dados[indice + 3] = Math.round(Math.pow(1 - distancia, 1.8) * 150);
    }
  }
  const textura = new runtime.DataTexture(dados, tamanho, tamanho, runtime.RGBAFormat);
  textura.needsUpdate = true;

  const geometria = new runtime.PlaneGeometry(2.6, 2.6);
  const material = new runtime.MeshBasicMaterial({
    map: textura,
    transparent: true,
    depthWrite: false,
  });
  const sombra = new runtime.Mesh(geometria, material);
  sombra.name = "GroundShadow";
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.y = 0.01;
  sombra.renderOrder = -1;
  sombra.frustumCulled = false;
  return sombra;
}

/**
 * A malha da armadura vinda do descritor puro: o adaptador só troca arrays por
 * tipos do Three. A geometria em si (UV, ordem, normal) mora no
 * `malhaDaCaixa`, para o demo e o adaptador não divergirem.
 */
function construirGeometriaDaArmadura(
  runtime: ThreeRuntime,
  peca: CaixaDaPeca,
): GeometryPort {
  const BufferGeometry = runtime.BufferGeometry;
  const Attribute = runtime.Float32BufferAttribute;
  if (!BufferGeometry || !Attribute) {
    throw new Error(
      "Para desenhar armadura o namespace Three precisa de BufferGeometry e Float32BufferAttribute",
    );
  }
  const malha = malhaDaCaixa(peca);
  const geometria = new BufferGeometry();
  geometria.setAttribute?.("position", new Attribute(malha.posicoes, 3));
  geometria.setAttribute?.("normal", new Attribute(malha.normais, 3));
  geometria.setAttribute?.("uv", new Attribute(malha.uvs, 2));
  geometria.setIndex?.(malha.indices);
  return geometria;
}

/**
 * Three.js adapter built against the stable scene/animation subset shared by
 * Three 0.128 and 0.186. The Three namespace is injected, so the package never
 * installs or bundles its own copy.
 */
export function createThreeCharacterAdapter(
  three: unknown,
  options: ThreeCharacterAdapterOptions,
): CharacterSceneAdapter<ThreeSceneContext, ThreeCharacterModel, unknown> {
  const runtime = three as ThreeRuntime;
  const contexts = new WeakMap<ThreeCharacterModel, ThreeSceneContext>();
  if (
    typeof runtime?.Scene !== "function" ||
    typeof runtime?.WebGLRenderer !== "function" ||
    typeof runtime?.AnimationMixer !== "function"
  ) {
    throw new Error("A instância Three.js fornecida não tem a API necessária");
  }

  const sizes = {
    width: Math.max(1, options.width ?? 1),
    height: Math.max(1, options.height ?? 1),
    pixelRatio: Math.min(2, Math.max(0.5, options.pixelRatio ?? 1)),
  };

  return {
    createScene(config: CharacterSceneConfig): ThreeSceneContext {
      const scene = new runtime.Scene();
      const camera = new runtime.PerspectiveCamera(
        config.fieldOfView,
        sizes.width / sizes.height,
        0.1,
        100,
      );
      camera.position.set(...config.cameraPosition);
      camera.lookAt(...config.cameraTarget);

      const renderer = new runtime.WebGLRenderer({
        canvas: options.canvas,
        antialias: options.antialias ?? true,
        alpha: config.transparent,
      });
      renderer.setPixelRatio(sizes.pixelRatio);
      renderer.setSize(sizes.width, sizes.height, false);

      const intensidade = Number.isFinite(config.lightIntensity)
        ? Math.max(0, config.lightIntensity)
        : 1;
      const ambientIntensity = (config.light === "brand" ? 0.72 : 1.15) * intensidade;
      const ambient = new runtime.AmbientLight(0xffffff, ambientIntensity);
      const keyLight = new runtime.DirectionalLight(
        config.light === "brand" ? 0x5b8cff : 0xffffff,
        (config.light === "brand" ? 1.35 : 0.85) * intensidade,
      );
      const fillLight = new runtime.DirectionalLight(
        config.light === "brand" ? 0xa855f7 : 0xffffff,
        (config.light === "brand" ? 1.05 : 0.35) * intensidade,
      );
      keyLight.position.set(-3, 5, 4);
      fillLight.position.set(3, 2, -3);
      scene.add(ambient, keyLight, fillLight);

      const ground = config.groundShadow ? criarSombraDeContato(runtime) : null;
      if (ground) scene.add(ground);

      return {
        scene,
        camera,
        renderer,
        mixer: null,
        actions: new Map(),
        activeClip: null,
        bones: new Map(),
        bindQuaternions: new Map(),
        bindPositions: new Map(),
        heldItem: null,
        armor: [],
        ground,
        ambient,
        keyLight,
        fillLight,
        nameTag: null,
        cameraTarget: {
          x: config.cameraTarget[0],
          y: config.cameraTarget[1],
          z: config.cameraTarget[2],
        },
        euler: new runtime.Euler(),
        deltaQuaternion: new runtime.Quaternion(),
      };
    },

    loadModel(asset, signal) {
      return options.loadModel(asset, signal);
    },

    attachModel(context, model): void {
      /*
       * Validate the whole rig BEFORE touching the scene.
       *
       * The first version added the model to the scene and then threw on the
       * first missing bone: the scene kept a half-attached model and the
       * `catch` in CharacterScene disposed something already visible. Reading
       * first makes the failure atomic.
       */
      const bones = new Map<string, Object3DPort>();
      const bindQuaternions = new Map<string, QuaternionPort>();
      const bindPositions = new Map<string, { x: number; y: number; z: number }>();
      for (const [key, name] of Object.entries(BONE_NAMES)) {
        const bone = model.scene.getObjectByName(name);
        if (!bone) throw new Error(`Osso obrigatório ausente no GLB: ${name}`);
        bones.set(key, bone);
        bindQuaternions.set(key, new runtime.Quaternion().copy(bone.quaternion));
        bindPositions.set(key, {
          x: bone.position.x,
          y: bone.position.y,
          z: bone.position.z,
        });
      }

      contexts.set(model, context);
      model.scene.name = "DzBotCharacter";
      // Keep the orientation authored in the GLB; hosts control camera-facing yaw.
      context.scene.add(model.scene);
      context.mixer = new runtime.AnimationMixer(model.scene);

      /*
       * One model per scene: the bone maps describe the attached model. A
       * second attach replaces them instead of merging two rigs into one map
       * (a merged map would pose the wrong bone and never say so).
       */
      context.bones.clear();
      context.bindQuaternions.clear();
      context.bindPositions.clear();
      for (const [key, bone] of bones) context.bones.set(key, bone);
      for (const [key, quaternion] of bindQuaternions) {
        context.bindQuaternions.set(key, quaternion);
      }
      for (const [key, position] of bindPositions) {
        context.bindPositions.set(key, position);
      }

      for (const clip of model.animations) {
        if (
          (CHARACTER_CLIPS as readonly string[]).includes(clip.name) &&
          clip.tracks.length > 0
        ) {
          context.actions.set(
            clip.name as CharacterClip,
            context.mixer.clipAction(clip),
          );
        }
      }

      for (const mesh of meshObjects(model.scene).filter(isCapeMesh)) {
        mesh.visible = false;
      }
    },

    setSkin(model, texture): void {
      for (const mesh of meshObjects(model.scene)) {
        if (isCapeMesh(mesh) || isAdapterMesh(mesh)) continue;
        replaceTexture(runtime, mesh, texture);
      }
    },

    setCape(model, texture): void {
      for (const mesh of meshObjects(model.scene)) {
        if (!isCapeMesh(mesh)) continue;
        if (texture === null) {
          mesh.visible = false;
          continue;
        }
        replaceTexture(runtime, mesh, texture);
        mesh.visible = true;
        mesh.frustumCulled = false;
      }
    },

    setHeldItem(model, texture): void {
      const context = findContextForModel(model);
      if (!context) return;
      const bone = context.bones.get("rightArm");
      if (!bone) return;

      if (context.heldItem) {
        bone.remove(context.heldItem);
        context.heldItem.geometry?.dispose?.();
        for (const material of objectMaterials(context.heldItem)) material.dispose?.();
        context.heldItem = null;
      }
      if (texture === null) return;

      /*
       * O item é FILHO do osso do braço: a pose do braço o leva junto, sem
       * nenhuma conta de acompanhamento. O pivô do osso é o ombro, então o
       * deslocamento até a mão é ~1,35 bloco para baixo (a altura medida do
       * membro no GLB).
       */
      const geometry = new runtime.PlaneGeometry(0.5, 0.5);
      const material = new runtime.MeshBasicMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.1,
        side: runtime.DoubleSide,
        depthWrite: true,
      });
      const item = new runtime.Mesh(geometry, material);
      item.name = "HeldItem";
      // O frame do osso do braço é ESPELHADO (medido: z local positivo cai
      // atrás do corpo), então a frente da mão é z negativo.
      item.position.set(0.06, -0.575, -0.3);
      item.rotation.set(-0.15, 0, 0.4);
      item.renderOrder = 2;
      item.frustumCulled = false;
      bone.add(item);
      context.heldItem = item;
    },

    setArmor(model, armor): void {
      const context = findContextForModel(model);
      if (!context) return;

      /*
       * A armadura é filha dos OSSOS: cada caixa vira uma malha com o pivô do
       * osso, então a pose (andar, atacar, deitar) a leva junto sem nenhuma
       * conta de acompanhamento. Trocar a armadura limpa a anterior por
       * inteiro (geometria e material inclusos) para não vazar na GPU.
       */
      const limpar = (malha: Object3DPort): void => {
        malha.parent?.remove(malha);
        malha.geometry?.dispose?.();
        for (const material of objectMaterials(malha)) material.dispose?.();
      };
      for (const malha of context.armor) limpar(malha);
      context.armor.length = 0;
      // Sem armadura nenhuma: garante que a camada do chapéu volte.
      if (!armor) {
        for (const mesh of meshObjects(model.scene)) {
          if (mesh.name === "Head_Layer") mesh.visible = true;
        }
        return;
      }

      for (const espaco of ["head", "chest", "legs", "feet"] as const) {
        const textura = armor[espaco];
        if (!textura) continue;
        for (const peca of caixasDaPeca(espaco)) {
          const osso = context.bones.get(peca.caixa.parte);
          if (!osso) continue;
          const geometria = construirGeometriaDaArmadura(runtime, peca);
          const material = new runtime.MeshLambertMaterial({
            map: textura,
            transparent: true,
            alphaTest: 0.1,
            side: runtime.FrontSide,
          });
          const malha = new runtime.Mesh(geometria, material);
          malha.name = `Armor_${espaco}_${peca.caixa.parte}`;
          // O pivô do osso do GLB não é o do vanilla (ver AJUSTE_DO_RIG).
          const ajuste = AJUSTE_DO_RIG[peca.caixa.parte];
          malha.position.set(ajuste[0] / 16, ajuste[1] / 16, ajuste[2] / 16);
          malha.renderOrder = 2;
          malha.frustumCulled = false;
          osso.add(malha);
          context.armor.push(malha);
        }
      }

      // Capacete cobre a cabeça: esconde a 2ª camada (chapéu) para não atravessar.
      const temCapacete = !!armor.head;
      for (const mesh of meshObjects(model.scene)) {
        if (mesh.name === "Head_Layer") mesh.visible = !temCapacete;
      }
    },

    setCamera(context, config): void {
      const camera = context.camera;
      if (config.position) camera.position.set(...config.position);
      if (config.target) {
        camera.lookAt(...config.target);
        context.cameraTarget = {
          x: config.target[0],
          y: config.target[1],
          z: config.target[2],
        };
      }
      if (config.fieldOfView !== undefined && Number.isFinite(config.fieldOfView)) {
        camera.fov = config.fieldOfView;
        camera.updateProjectionMatrix();
      }
    },

    /**
     * O `autoRotate` do skinview3d: orbita a CÂMERA em torno do alvo atual.
     *
     * Girar o modelo seria a alternativa, mas o yaw do modelo é do host e o
     * adaptador não pode tomá-lo (a mesma regra do applyPose).
     */
    rotateCamera(context, angle): void {
      if (!Number.isFinite(angle) || angle === 0) return;
      const camera = context.camera;
      const alvo = context.cameraTarget;
      const dx = camera.position.x - alvo.x;
      const dz = camera.position.z - alvo.z;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      camera.position.set(
        alvo.x + dx * cos - dz * sin,
        camera.position.y,
        alvo.z + dx * sin + dz * cos,
      );
      camera.lookAt(alvo.x, alvo.y, alvo.z);
    },

    /**
     * Fundo da cena: cor (número/string), textura do host ou null.
     *
     * A textura chega pronta: quem a carrega é o host, e no caso do panorama
     * ele já veio com o `mapping` equiretangular (ver `loadPanoramaTexture`).
     */
    setBackground(context, background): void {
      if (background === null) {
        context.scene.background = null;
        return;
      }
      if (typeof background === "number" || typeof background === "string") {
        if (!runtime.Color) {
          throw new Error("Para pintar o fundo o namespace Three precisa de Color");
        }
        context.scene.background = new runtime.Color(background);
        return;
      }
      context.scene.background = background;
    },

    /**
     * Nome flutuante sobre a cabeça (o `NameTagObject` do skinview3d).
     *
     * É um Sprite (sempre de frente para a câmera) e o texto vem PINTADO numa
     * textura pelo host: o adaptador não tem DOM para desenhar letra.
     */
    setNameTag(model, texture): void {
      const context = findContextForModel(model);
      if (!context) return;
      if (context.nameTag) {
        context.scene.remove(context.nameTag);
        for (const material of objectMaterials(context.nameTag)) material.dispose?.();
        context.nameTag = null;
      }
      if (texture === null) return;
      const Sprite = runtime.Sprite;
      const SpriteMaterial = runtime.SpriteMaterial;
      if (!Sprite || !SpriteMaterial) {
        throw new Error(
          "Para desenhar o nome o namespace Three precisa de Sprite e SpriteMaterial",
        );
      }
      const material = new SpriteMaterial({
        map: texture,
        transparent: true,
        alphaTest: 1e-5,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new Sprite(material);
      sprite.name = "NameTag";
      // A proporção vem da imagem da textura (o canvas pintado pelo host).
      const imagem = (texture as { image?: { width?: number; height?: number } } | null)?.image;
      const largura = imagem?.width ?? 4;
      const altura = imagem?.height ?? 1;
      const alturaNoMundo = 0.3;
      sprite.scale.set((largura / altura) * alturaNoMundo, alturaNoMundo, 1);
      sprite.renderOrder = 3;
      sprite.frustumCulled = false;
      context.scene.add(sprite);
      context.nameTag = sprite;
    },

    /**
     * Camadas da pele: `inner` é a base, `outer` a 2ª camada.
     *
     * O GLB marca a 2ª camada com o sufixo `_Layer` (a mesma convenção que o
     * `replaceTexture` já usa para o `renderOrder`).
     */
    setLayerVisible(model, layer, visible): void {
      for (const mesh of meshObjects(model.scene)) {
        if (isCapeMesh(mesh) || isAdapterMesh(mesh)) continue;
        const externa = mesh.name.endsWith("_Layer");
        if ((layer === "outer") === externa) mesh.visible = visible;
      }
    },

    playClip(context, _model, clip, clipOptions): boolean {
      const next = context.actions.get(clip);
      if (!next) return false;
      const previous = context.activeClip
        ? context.actions.get(context.activeClip)
        : null;
      if (previous && previous !== next) previous.fadeOut(clipOptions.fadeSeconds);

      next.reset();
      next.enabled = true;
      next.clampWhenFinished = !clipOptions.repeat;
      next.setLoop(
        clipOptions.repeat ? runtime.LoopRepeat : runtime.LoopOnce,
        clipOptions.repeat ? Number.POSITIVE_INFINITY : 1,
      );
      next.setEffectiveTimeScale(clipOptions.speed);
      next.setEffectiveWeight(1);
      next.fadeIn(clipOptions.fadeSeconds);
      next.play();
      context.activeClip = clip;
      return true;
    },

    stopClips(context, _model, fadeSeconds): void {
      for (const action of context.actions.values()) action.fadeOut(fadeSeconds);
      context.activeClip = null;
    },

    applyPose(contextModel, pose: PoseDoPersonagem): void {
      const context = findContextForModel(contextModel);
      if (!context) return;
      const rotations = {
        body: pose.ossos.body,
        head: pose.ossos.head,
        leftArm: pose.ossos.leftArm,
        rightArm: pose.ossos.rightArm,
        leftLeg: pose.ossos.leftLeg,
        rightLeg: pose.ossos.rightLeg,
      } as const;

      for (const [name, angle] of Object.entries(rotations)) {
        const bone = context.bones.get(name);
        const bind = context.bindQuaternions.get(name);
        const bindPosition = context.bindPositions.get(name);
        if (!bone || !bind) continue;
        context.euler.set(angle.x, angle.y, angle.z, "ZYX");
        context.deltaQuaternion.setFromEuler(context.euler);
        bone.quaternion.copy(bind).multiply(context.deltaQuaternion);

        /*
         * Deslocamentos de osso do vanilla (agachar, golpe…), em 1/16 de
         * bloco: a posição é a de repouso mais o delta. Sem delta, o osso
         * volta exatamente ao repouso (senão a pose anterior ficaria).
         */
        if (bindPosition) {
          const offset = pose.deslocamentos?.[name as keyof typeof pose.deslocamentos];
          bone.position.set(
            bindPosition.x + (offset?.x ?? 0) / 16,
            bindPosition.y + (offset?.y ?? 0) / 16,
            bindPosition.z + (offset?.z ?? 0) / 16,
          );
        }
      }

      const raiz = pose.raiz;
      contextModel.scene.position.set(
        (pose.quadril.x + (raiz?.deslocamento.x ?? 0)) / 16,
        (pose.quadril.y + (raiz?.deslocamento.y ?? 0)) / 16,
        (pose.quadril.z + (raiz?.deslocamento.z ?? 0)) / 16,
      );
      /*
       * Só X e Z: o yaw do modelo (rotation.y) é do HOST, que o escreve no
       * gancho de quadro. Escrever y aqui devolveria o boneco para a frente
       * a cada quadro.
       */
      contextModel.scene.rotation.x = raiz?.rotacao.x ?? 0;
      contextModel.scene.rotation.z = raiz?.rotacao.z ?? 0;
    },

    update(context, _model, deltaSeconds): void {
      context.mixer?.update(deltaSeconds);
      /*
       * O nome segue a cabeça no ESPAÇO DO MUNDO (como o skinview3d faz no
       * laço dele): `getWorldPosition` do Three já atualiza as matrizes dos
       * pais, então não depende da ordem do render. Sem essa API, o nome
       * fica na origem do último lugar em que foi posto.
       */
      const tag = context.nameTag;
      const cabeca = context.bones.get("head");
      if (tag && cabeca?.getWorldPosition && runtime.Vector3) {
        const alvo = new runtime.Vector3();
        cabeca.getWorldPosition(alvo);
        tag.position.set(alvo.x, alvo.y + 0.75, alvo.z);
      }
    },

    render(context): void {
      context.renderer.render(context.scene, context.camera);
    },

    resize(context, size: CharacterSceneSize): void {
      context.camera.aspect = size.width / size.height;
      context.camera.updateProjectionMatrix();
      context.renderer.setPixelRatio(size.pixelRatio);
      context.renderer.setSize(size.width, size.height, false);
    },

    disposeModel(model): void {
      const context = findContextForModel(model);
      context?.mixer?.stopAllAction();
      context?.mixer?.uncacheRoot(model.scene);
      model.scene.parent?.remove(model.scene);
      if (context) {
        context.heldItem = null;
        context.armor.length = 0;
      }
      for (const mesh of meshObjects(model.scene)) {
        mesh.geometry?.dispose?.();
        for (const material of objectMaterials(mesh)) material.dispose?.();
      }
    },

    disposeScene(context): void {
      context.mixer?.stopAllAction();
      if (context.ground) {
        context.scene.remove(context.ground);
        context.ground.geometry?.dispose?.();
        for (const material of objectMaterials(context.ground)) material.dispose?.();
        context.ground = null;
      }
      context.renderer.dispose();
      context.actions.clear();
      context.bones.clear();
      context.bindQuaternions.clear();
      context.bindPositions.clear();
      context.heldItem = null;
      context.armor.length = 0;
    },

    getSceneObjects(context) {
      return {
        scene: context.scene,
        camera: context.camera,
        renderer: context.renderer,
      };
    },
  };

  function findContextForModel(_model: ThreeCharacterModel): ThreeSceneContext | null {
    return contexts.get(_model) ?? null;
  }
}
