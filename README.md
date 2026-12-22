# @duguedark/character-renderer

Reusable, adapter-driven **Minecraft character scenes** for any host:
vanilla pose math, clip playback, skin and cape, a Three.js adapter that runs
in Node or straight in the browser, and a `<dzbot-character>` web component.

The package owns the character policy (model catalog, safe model loading, pose
math, animation selection, lifecycle). Each host injects its own Three.js
namespace, GLTF loader, canvas and texture source, so the same code drives the
DzBot site, a plain HTML page, a desktop app or a test double.

- No runtime dependencies.
- `three` is an **optional peer** (never bundled by the package itself).
- Pure animation math has no browser, React, bot or Three.js dependency.
- Ships both player models (classic and slim), adapted from MIT-licensed
  PetLib assets (see [NOTICE.md](./NOTICE.md)); no Minecraft skin or player
  data is bundled.

## Install

The package is published to **GitHub Packages** under the `@duguedark` scope.
Add the registry to your project `.npmrc` (a token with `read:packages`):

```ini
@duguedark:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

```sh
npm install @duguedark/character-renderer three
```

Or skip npm entirely for the web: copy
`dist/browser/character-renderer.standalone.js` into your site (it carries
Three.js, the GLTF loader and both models).

## Quick start: Node / bundler (Three.js)

```ts
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  createCharacterScene,
  createThreeCharacterAdapter,
  createGltfModelLoader,
  loadCharacterTexture,
} from "@duguedark/character-renderer";

const adapter = createThreeCharacterAdapter(THREE, {
  canvas,
  loadModel: createGltfModelLoader(GLTFLoader, "/models/characters"),
});
const character = createCharacterScene(adapter, { model: "classic" });
character.setSkin(await loadCharacterTexture(THREE, "/skins/me.png"));
await character.ready;
await character.playAnimation("idle");

// In your render loop:
character.update(deltaSeconds);

// On teardown:
character.dispose();
```

The host serves `classic-player.glb` and `slim-player.glb` from
`modelBaseUrl` (the files live in `assets/` of this package).

## Quick start: one call in the browser

```ts
import {
  mountCharacter,
} from "@duguedark/character-renderer/browser";

const handle = mountCharacter({
  canvas: document.querySelector("canvas")!,
  three: THREE,
  gltfLoader: GLTFLoader,
  modelBaseUrl: "/models/characters",
  skinUrl: "/skins/me.png",
  capeUrl: "/capes/me.png",
});

handle.setMotion({ velocidade: 3.2, pitch: -0.2, headYaw: 0.4, bodyYaw: 0.4, yawReferencia: 0 });
```

`mountCharacter` owns the `requestAnimationFrame` loop, the canvas resize
(`ResizeObserver`), the textures it loads and the teardown. `handle.character`
is still the low-level scene for anything custom.

## Quick start: a single `<script>` tag

```html
<canvas id="palco" style="width: 320px; height: 420px"></canvas>
<script src="character-renderer.standalone.js"></script>
<script>
  const handle = DzBotCharacter.mountCharacter({
    canvas: document.getElementById("palco"),
    skinUrl: "/skins/me.png",
  });
</script>
```

Or with the web component (the standalone bundle registers it):

```html
<dzbot-character clip="idle" skin="/skins/me.png"></dzbot-character>
```

Attributes: `model` (`classic`/`slim`), `skin`, `cape`, `clip`
(`idle`, `idle_sub_1..3`, `interact`), `motion` (JSON), `paused`. Events:
`character-ready`, `character-error`.

## What it can do

![Demo page](./demo/preview.png)

The full inventory is in [CAPACIDADES.md](./CAPACIDADES.md); the complete API
reference is in [docs/API.md](./docs/API.md). Interactive demo:
[`demo/index.html`](./demo/index.html) — it also works opened directly from
disk (`file://`), because the standalone bundle embeds the models.

## Scripts

```sh
npm run build          # tsc (ESM + CJS) + the three browser bundles
npm test               # build + node --test
npm run build:browser  # only the browser bundles (needs dist/ from tsc)
```

## License

MIT. The player models are adapted from the MIT-licensed Zalith Launcher 2
PetLib assets; see [NOTICE.md](./NOTICE.md) for attribution.
