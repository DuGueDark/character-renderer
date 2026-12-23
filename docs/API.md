# API reference

All names below are importable from the package root
(`@duguedark/character-renderer`) unless a section says otherwise. Types are
erased at runtime.

```ts
import {
  CHARACTER_CLIPS,
  MAX_CHARACTER_MODEL_BYTES,
  CharacterScene,
  createCharacterScene,
  createGltfModelLoader,
  createThreeCharacterAdapter,
  fetchSafeCharacterModel,
  getCharacterModelAsset,
  loadCharacterTexture,
  normalizeModelVariant,
  readSafeGlbDocument,
  resolveCharacterModelUrl,
  computarPoseDoPersonagem,
} from "@duguedark/character-renderer";
```

---

## 1. Model catalog

### `CHARACTER_CLIPS`

```ts
const CHARACTER_CLIPS: readonly ["idle", "idle_sub_1", "idle_sub_2", "idle_sub_3", "interact"];
```

The clip names the shipped GLBs contain and the names
`CharacterScene.playAnimation` accepts.

### `CharacterModelVariant` / `CharacterModelInput`

```ts
type CharacterModelVariant = "classic" | "slim";
type CharacterModelInput = CharacterModelVariant | "default";
```

`classic` is the 4px-arm player, `slim` the 3px-arm one, `default` aliases
`classic`.

### `getCharacterModelAsset(model): CharacterModelAsset`

Returns the descriptor for a model:

```ts
interface CharacterModelAsset {
  variant: CharacterModelVariant;
  fileName: "classic-player.glb" | "slim-player.glb";
  packagePath: `assets/${CharacterModelAsset["fileName"]}`;
}
```

### `normalizeModelVariant(model): CharacterModelVariant`

Maps any `CharacterModelInput` to `classic` or `slim` (`default` → `classic`).

### `resolveCharacterModelUrl(baseUrl, model): string`

Joins a directory with the model file name, trimming trailing slashes:

```ts
resolveCharacterModelUrl("/models/characters/", "slim");
// "/models/characters/slim-player.glb"
```

Throws when `baseUrl` is empty. It makes no assumption about Next.js, a
`public/` folder or a bundler.

### `readSafeGlbDocument(bytes: ArrayBuffer): SafeGlbDocument`

Parses the JSON chunk of a GLB and rejects documents that could trigger
secondary network loads:

- not a GLB (magic/version/length),
- glTF version ≠ 2,
- embedded `images` or `textures`,
- buffers with a `uri`.

```ts
interface SafeGlbDocument {
  images?: unknown[];
  textures?: unknown[];
  buffers?: Array<{ uri?: string }>;
  nodes?: Array<{ name?: string }>;
  animations?: Array<{ name?: string; channels?: unknown[] }>;
}
```

### `fetchSafeCharacterModel<TModel>(url, parse, signal?, fetcher?, maxBytes?)`

```ts
fetchSafeCharacterModel(
  url: string,
  parse: (bytes: ArrayBuffer, signal: AbortSignal) => Promise<TModel>,
  signal?: AbortSignal,
  fetcher?: typeof fetch,
  maxBytes?: number, // default MAX_CHARACTER_MODEL_BYTES (8 MiB)
): Promise<TModel>
```

- Rejects non-same-origin URLs (`https://other.host`, `//host`, `data:`,
  `blob:`) **before** fetching. Relative paths are allowed.
- Fetches with `credentials: "same-origin"`.
- Rejects non-2xx responses, oversized bodies (declared or actual) and unsafe
  GLBs (see `readSafeGlbDocument`).
- Throws `AbortError` when the signal aborts between download and parse.
- `fetcher` exists for tests and non-standard runtimes.

---

## 2. Scene runtime

### `CAMERA_PRESETS`

```ts
const CAMERA_PRESETS = {
  "corpo-inteiro": { position: [0, 1.12, 4.9], target: [0, 1.02, 0], fieldOfView: 32 },
  busto: { position: [0, 1.34, 2.55], target: [0, 1.33, 0], fieldOfView: 32 },
  voo: { position: [0, 1.12, 5.4], target: [0, 1.02, 0], fieldOfView: 36 },
  costas: { position: [0, 1.3, -4.4], target: [0, 1.1, 0], fieldOfView: 34 },
} as const;
```

`costas` is the preset that shows the elytra wings: the gliding pose points the body away
from the front camera.

### `CharacterSceneAdapter<TScene, TModel, TTexture>`

The contract between the core and a rendering engine. A host implements it
once per engine.

```ts
interface CharacterSceneAdapter<TScene, TModel, TTexture> {
  createScene(config: CharacterSceneConfig): TScene;
  loadModel(asset: CharacterModelAsset, signal: AbortSignal): Promise<TModel>;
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
  setHeldItem?(model: TModel, texture: TTexture | null): void;
  setArmor?(model: TModel, armor: ArmorTextureSet<TTexture> | null): void;
  setCamera?(scene: TScene, config: CharacterCameraConfig): void;
  disposeModel(model: TModel): void;
  disposeScene(scene: TScene): void;
  getSceneObjects?(scene: TScene): { scene: unknown; camera: unknown; renderer: unknown };
}
```

### `CharacterSceneConfig`

```ts
interface CharacterSceneConfig {
  model: CharacterModelAsset;
  fieldOfView: number;
  cameraPosition: readonly [number, number, number];
  cameraTarget: readonly [number, number, number];
  light: "neutral" | "brand";
  transparent: boolean;
  groundShadow: boolean;
}
```

### `CharacterSceneSize`

```ts
interface CharacterSceneSize {
  width: number;
  height: number;
  pixelRatio: number;
}
```

### `CharacterClipOptions`

```ts
interface CharacterClipOptions {
  repeat?: boolean;     // default true
  fadeSeconds?: number; // default 0.2, clamped to >= 0
  speed?: number;       // playback rate, default 1, clamped to 0.1..4
}
```

### `CharacterMotion`

The pose input without the clock:

```ts
type CharacterMotion = Omit<EntradaDaPose, "t"> & { t?: number };
// { velocidade, pitch, headYaw, bodyYaw, yawReferencia,
//   fase?, noAr?, planando?, voandoCriativo?, agachado?, t? }
```

Air inputs are read with priority (elytra > creative flight > fall). Elytra
(`planando`) uses the vanilla glide pose; creative flight (`voandoCriativo`,
or the `voando` posture) uses the flight pose added by this package; falling
keeps the plain walk/stand. Postures (`postura`) and actions (`acao`) are
applied on top and documented in section 6.

Note: vanilla Minecraft has no distinct player pose for falling, creative
flight or taking damage. `voando` is an addition of this package (continuous
in time and speed, so it never flickers); falling and damage keep the plain
walk/stand (the red damage flash belongs to the host renderer, not to the
pose).

### `createCharacterScene(adapter, options)` / `new CharacterScene(adapter, options)`

```ts
interface CreateCharacterSceneOptions {
  model?: CharacterModelInput;
  light?: "neutral" | "brand";
  transparent?: boolean;    // default true
  fieldOfView?: number;     // default 32
  cameraPosition?: readonly [number, number, number]; // default [0, 1.12, 4.9]
  cameraTarget?: readonly [number, number, number];   // default [0, 1.02, 0]
}
```

Defaults survive explicit `undefined` values.

Instance members:

| member | description |
| --- | --- |
| `ready: Promise<void>` | first model load (resolves quietly when disposed mid-load; rejects on a real load error) |
| `adapter`, `scene` | the injected adapter and the scene object it created |
| `modelAsset` | the model that is loaded or being loaded (most recent request) |
| `isReady` | the model is attached |
| `disposedState` | the scene was disposed |
| `setModel(model): Promise<boolean>` | hot swap; resolves `false` when superseded/disposed |
| `sceneObjects` | `{ scene, camera, renderer }` when the adapter exposes it |
| `setSkin(texture)` | stores before `ready`, applies after |
| `setCape(texture \| null)` | idem |
| `setHeldItem(texture \| null)` | right-hand item; a plane on the arm bone |
| `setCamera(config \| preset)` | `CAMERA_PRESETS` (`corpo-inteiro`, `busto`, `voo`, `costas`) or partial fields |
| `playAnimation(clip, options?): Promise<boolean>` | `false` for an unknown clip or one missing from the model |
| `setProceduralMotion(motion \| null)` | switches to procedural pose (stops clips) |
| `update(deltaSeconds, beforeRender?)` | advances, poses, then renders (delta clamped to 0–0.1 s) |
| `resize(width, height, pixelRatio?)` | clamps to ≥1 px and pixel ratio 0.5–2 |
| `dispose()` | idempotent teardown |

---

## 3. Three.js adapter

### `createThreeCharacterAdapter(three, options)`

```ts
interface ThreeCharacterAdapterOptions {
  canvas: unknown;
  loadModel: ThreeCharacterModelLoader;
  width?: number;
  height?: number;
  pixelRatio?: number;
}

type ThreeCharacterModelLoader = (
  asset: CharacterModelAsset,
  signal: AbortSignal,
) => Promise<ThreeCharacterModel>;

interface ThreeCharacterModel {
  scene: Object3D;
  animations: readonly AnimationClip[];
}

const adapter = createThreeCharacterAdapter(THREE, { canvas, loadModel });
// adapter: CharacterSceneAdapter<ThreeSceneContext, ThreeCharacterModel, unknown>
```

The `three` argument is the whole namespace; the adapter uses only the stable
subset shared by Three.js 0.128–0.186. It throws
`A instância Three.js fornecida não tem a API necessária` when the namespace
lacks `Scene`, `WebGLRenderer` or `AnimationMixer`.

Rig bones used by the procedural pose: `Body`, `Head`, `Left_Arm`, `Right_Arm`,
`Left_Leg`, `Right_Leg`. They are validated **before** anything is attached: a
missing bone rejects atomically (the scene is untouched).

Cape meshes are detected by name (`Cape_2`, any name containing `cape`) or
material name. Without a cape texture the cape mesh is hidden, but the `Cape`
node stays in the graph (it is the elytra anchor).

`applyPose` writes the model root position (hip offset plus `pose.raiz`
displacement) and its `rotation.x`/`rotation.z` (from `pose.raiz`), but **never
`rotation.y`**: the yaw of the model belongs to the host.

---

## 4. Loader helpers

### `loadCharacterTexture(three, url, options?): Promise<Texture>`

```ts
interface CharacterTextureOptions {
  crossOrigin?: string | null; // default "anonymous"; null disables
  flipY?: boolean;             // default false (Minecraft convention)
  nearest?: boolean;           // default true
  colorSpace?: "srgb" | "none"; // default "srgb"
  generateMipmaps?: boolean;    // default false
  signal?: AbortSignal;
}
```

Rejects with `AbortError` when aborted (before or during the load) and with
`Falha ao carregar a textura: <url>` on a loader error. Throws when the
namespace has no `TextureLoader`.

### `createGltfModelLoader(GLTFLoader, modelBaseUrl): ThreeCharacterModelLoader`

```ts
const loadModel = createGltfModelLoader(GLTFLoader, "/models/characters");
```

Combines `fetchSafeCharacterModel` + `resolveCharacterModelUrl` +
`GLTFLoader.parse`. Throws `GltfLoader inválido` for a non-constructor.

---

## 5. Browser layer (`@duguedark/character-renderer/browser`)

### `mountCharacter(options): CharacterMount`

```ts
const handle = mountCharacter({
  canvas,
  three,
  gltfLoader,
  modelBaseUrl: "/models/characters",
  model: "classic",
  skinUrl: "/skin.png",
  capeUrl: "/cape.png",
  animate: true,
  autoResize: true,
});
```

Full options: `canvas` (required), `three` (required), `gltfLoader` +
`modelBaseUrl` **or** `loadModel`, `model`, `skinUrl`, `capeUrl`,
`heldItemUrl`, `armorUrl` (per-slot textures), `camera`, `groundShadow`, `light`,
`lightIntensity`, `background` (colour), `panoramaUrl` (360° image),
`nameTag` (text), `autoRotateSpeed` (rad/s), `layers` (`both`/`inner`/`outer`/`none`),
`transparent`, `fieldOfView`, `cameraPosition`, `cameraTarget`, `width`, `height`,
`pixelRatio`, `autoResize` (default `true`), `animate` (default `true`),
`onReady`, `onError`, `onFrame`.

Handle:

| member | description |
| --- | --- |
| `character` | the underlying `CharacterScene` |
| `canvas` | the canvas |
| `ready` | initial load |
| `disposed` | teardown happened |
| `setSkin(source)` | URL or texture; owns what it loads |
| `setCape(source \| null)` | URL, texture or `null` to remove |
| `setHeldItem(source \| null)` | URL, texture or `null` to remove |
| `setArmor(source \| null)` | `{ head?, chest?, legs?, feet? }` of URLs/textures, or `null` |
| `setBackground(source)` | colour, texture or `null` (transparent) |
| `setPanorama(url \| null)` | 360° equirectangular background image |
| `setNameTag(text \| null)` | floating name above the head (painted into a canvas texture) |
| `setLayerVisible(layer, visible)` | `inner` (base) / `outer` (second skin layer) |
| `setAutoRotate(speed)` | orbit the camera around the target, rad/s (0 stops) |
| `setCamera(config \| preset)` | camera move |
| `setModel(model)` | classic/slim swap |
| `play(clip, options?)` | clip playback |
| `setMotion(motion)` | procedural pose |
| `resize(w?, h?, pixelRatio?)` | measure or explicit size |
| `render(delta?)` | one frame |
| `start()` / `stop()` | the rAF loop |
| `capture(type?, quality?)` | PNG (or other) data URL of the current frame |
| `dispose()` | stops the loop/observer, disposes owned textures and the scene |

Errors inside the frame loop are reported to `onError` and stop the loop
instead of throwing forever.

### `defineCharacterElement(setup, tagName = "dzbot-character")`

Registers the web component and returns its constructor (`null` outside a
browser). `setup`: `{ three, gltfLoader?, loadModel?, modelBaseUrl?, light? }`.

`<dzbot-character>`:

- Attributes: `model`, `skin`, `cape`, `item`, `clip`, `motion` (JSON
  `CharacterMotion`), `paused`, `light` (read on connect), `background`
  (colour), `panorama` (360° URL), `nametag` (text), `autorotate` (rad/s),
  `layers` (`both`/`inner`/`outer`/`none`).
- Properties: `mount`, `character`.
- Methods: `play`, `setSkin`, `setCape`, `setModel`, `setMotion`.
- Events: `character-ready`, `character-error` (`detail` = the error),
  both bubbling and composed.
- Default size 240×320 CSS px; override with CSS.

---

## 6. Animation math

Everything here is pure (no DOM, no Three.js, no bot) and lives in
`@duguedark/character-renderer/animation` too.

```ts
computarPoseDoPersonagem(entrada: EntradaDaPose): PoseDoPersonagem
menorDelta(de: number, para: number): number
suavizar(atual: number, alvo: number, taxa: number, dt: number): number
suavizarAngulo(atual: number, alvo: number, taxa: number, dt: number): number
corpoSegueAHead(atual: number | null, cabeca: number, dt: number): number
taxaDaFase(velocidade: number): number
amplitudeDoPasso(velocidade: number): number
curvaDoGolpe(acaoT: number): number
suavizarPose(atual, alvo, taxa?, dt?): PoseDoPersonagem
camadaDoPasso(t, corrida, amplitude): CamadaDeAnimacao
camadaDeAgachar(): CamadaDeAnimacao
camadaDeVoar(abertura?): CamadaDeAnimacao
camadaDeNadar(t): CamadaDeAnimacao
camadaDeAcenar(t, braco?): CamadaDeAnimacao
eulerZyxDeQuat(q): Angulo
quatDeEulerZyx(angulo): Quaternio
```

The walk/run, crouch, elytra-flight, swim and wave layers are ported from
[skinview3d](https://github.com/bs-community/skinview3d) (MIT, see NOTICE.md):
they are the stylized poses that library is known for, rewritten as pure
functions in this package's world-space convention. Everything else (the
postures, the actions, the look direction and the cadence from the real
velocity) stays the vanilla math described above.

```ts
const POSTURAS = ["em-pe", "nadando", "escalando", "sentado", "montado", "deitado", "voando"] as const;
const ACOES = ["nenhuma", "atacar", "usar-item", "defender", "mirar", "acenar", "levar-dano", "morrer"] as const;

interface EntradaDaPose {
  t: number;
  velocidade: number;
  fase?: number;
  pitch: number;
  headYaw: number;
  bodyYaw: number;
  yawReferencia: number;
  noAr?: boolean;
  planando?: boolean;
  voandoCriativo?: boolean;
  agachado?: boolean;
  postura?: PosturaDoPersonagem; // default "em-pe"
  acao?: AcaoDoPersonagem;      // default "nenhuma"
  acaoT?: number;               // 0..1 progress; without it the swing is periodic
}

interface PoseDoPersonagem {
  ossos: OssosDoPersonagem; // body, head, leftArm, rightArm, leftLeg, rightLeg
  quadril: { x: number; y: number; z: number };
  raiz: { rotacao: Angulo; deslocamento: { x: number; y: number; z: number } };
  deslocamentos: Partial<Record<keyof OssosDoPersonagem, Angulo>>;
  fase: number;
  velocidade: number;
  amplitude: number;
  noAr: number;
  agachado: number;
  planando: number;
  voandoCriativo: number;
  postura: PosturaDoPersonagem;
  acao: AcaoDoPersonagem;
  yawDoCorpo: number;
  yawDaCabeca: number;
}
```

`quadril`, `raiz.deslocamento` and `deslocamentos` are in 1/16 block units
(pixels), the same unit as the model. `curvaDoGolpe` is the vanilla attack
curve (`sin(Ease.outQuart(t) * π)`).

`amplitudeDoPasso(v)` and `taxaDaFase(v)` follow the vanilla walk state:
`min(v * 4, 1)` and that times 20 rad/s, so the gait cadence is driven by
distance, not by a fixed timer.

Constants: `SPRINT_SPEED` (4.3176 blocks/s), `BREATH_AMPLITUDE`,
`ROTATION_DAMP`, `BLEND_DAMP`, `POSE_BLEND_DAMP` (the pose cross-fade the
scene applies every frame).

`voando` is an addition of this package (vanilla has no creative-flight
pose): a continuous hover with the torso leaning with speed, arms swept out
and legs trailing. The elytra glide (`planando`) is the vanilla pose and
wins over it. `suavizarPose` interpolates the drawn pose (bones, hip, root
and offsets) by the shortest path, keeping the target's telemetry.

## 7. Itens e armaduras

### `criarRenderizadorDeItens(options)`

Items from the real game assets. The heavy geometry (item JSON models,
block models, per-face UVs, display transforms, tints) comes from
[`block-model-renderer`](https://github.com/ewanhowell5195/block-model-renderer)
(MPL-2.0), an **optional** dependency the host imports and passes in; this
package never imports it by name (so the build has no ESM/wasm dependency of
the browser library).

```ts
import * as THREE from "three";
import * as biblioteca from "block-model-renderer";
import { criarRenderizadorDeItens } from "@duguedark/character-renderer/item";

const renderizador = await criarRenderizadorDeItens({
  three: THREE,
  biblioteca,
  assets: await fetch("assets.zip").then((r) => r.arrayBuffer()),
  versao: "26.3",
});
const ids = await renderizador.listarItens();        // all item ids
await renderizador.desenharSprite("diamond_sword", canvas);
const grupo = await renderizador.carregarModelo3D("grass_block");
```

The assets are the game's own (textures/models), supplied by the host as a
zip or folder: none of the Mojang assets are shipped in this package.

### Armor data (`./item` and the main entry)

Worn armor is the humanoid model, not an item model. The descriptors come
from the 26.3 client bytecode:

```ts
type EspacoDeArmadura = "head" | "chest" | "legs" | "feet";
const CAIXAS_DA_ARMADURA: readonly CaixaDaArmadura[];
const PARTES_POR_ESPACO: Record<EspacoDeArmadura, readonly ParteDaArmadura[]>;
const PIVOS_DAS_PARTES: Record<ParteDaArmadura, readonly [number, number, number]>;
const AJUSTE_DO_RIG: Record<ParteDaArmadura, readonly [number, number, number]>;
const MATERIAIS_DE_ARMADURA = ["leather", "chainmail", "copper", "iron", "gold", "diamond", "netherite", "turtle_scute"];
caixasDaPeca(espaco): readonly CaixaDaPeca[];
malhaDaCaixa(peca): MalhaDaCaixa; // { posicoes, normais, uvs, indices }
uvDaCaixa(u, v, largura, altura, profundidade): FacesDaCaixa;
inflacaoDoEspaco(espaco): number; // 0.5 (legs) or 1.0
camadaDaTextura(espaco): "humanoid" | "humanoid_leggings";
caminhoDaTextura(material, espaco): string;
```

Conventions: texels (1/16 block), +Y up, `u` growing as seen from outside each
face, texture `v` counted from the top of the image (load armor textures with
`flipY = false`, as `loadCharacterTexture` does). `AJUSTE_DO_RIG` compensates
the difference between our GLB bone pivots and the vanilla model pivots (the
`Body` bone pivots at the hip, 12 texels below the vanilla origin).
