# @dzbot/character-renderer

Reusable Minecraft character scene runtime. The package owns the model catalog,
pose math, animation selection, and lifecycle; each host app injects its own
Three.js namespace, GLTF loader, canvas, and texture sources.

## Install and build

The package is a workspace package in DzBot-Workspace. Build it before running
an app that imports it:

```sh
npm run build --workspace=@dzbot/character-renderer
npm test --workspace=@dzbot/character-renderer
```

It has no Three.js runtime dependency. `three` is a peer contract (`>=0.128.0`
and `<0.187.0`) and is passed to `createThreeCharacterAdapter` by the consumer.
The stable API subset used by the adapter is covered by the package tests; the
consumer remains responsible for validating its own Three.js build.

## Basic usage

```ts
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  createCharacterScene,
  createThreeCharacterAdapter,
  fetchSafeCharacterModel,
  resolveCharacterModelUrl,
} from "@dzbot/character-renderer";

const adapter = createThreeCharacterAdapter(THREE, {
  canvas,
  loadModel: (asset, signal) =>
    fetchSafeCharacterModel(
      resolveCharacterModelUrl("/models/characters", asset.variant),
      (bytes) =>
        new Promise((resolve, reject) => {
          new GLTFLoader().parse(bytes, "/models/characters/", resolve, reject);
        }),
      signal,
    ),
});
const character = createCharacterScene(adapter, { model: "classic" });
character.setSkin(texture); // may be called before `character.ready`
await character.ready;
await character.playAnimation("idle");
character.update(deltaSeconds);
character.resize(width, height, devicePixelRatio);
character.dispose();
```

The host serves `classic-player.glb` and `slim-player.glb` at the URL it chooses.
`fetchSafeCharacterModel` rejects cross-origin URLs and GLBs with embedded or
external image/texture resources or external buffers before calling the loader.
Skin and cape textures are supplied by the host and are not bundled.

## Models and attribution

The classic/slim GLBs and their included animation clips are adapted from the
MIT-licensed Zalith Launcher 2 PetLib assets. See [`NOTICE.md`](./NOTICE.md)
and [`LICENSE`](./LICENSE) for attribution and license text. No Minecraft skin
or player data is bundled.
