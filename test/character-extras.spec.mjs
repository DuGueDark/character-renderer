import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  CAMERA_PRESETS,
  createCharacterScene,
  createGltfModelLoader,
  createThreeCharacterAdapter,
  loadCharacterTexture,
  mountCharacter,
} from "../dist/browser.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function arrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

function createRecordingAdapter(options = {}) {
  const calls = [];
  let loadIndex = 0;
  const adapter = {
    createScene(config) {
      calls.push(["createScene", config]);
      return { id: "fixture-scene" };
    },
    async loadModel(asset, signal) {
      calls.push(["loadModel", asset, signal]);
      const index = loadIndex++;
      if (options.loadModel) return options.loadModel(index, asset, signal);
      return { id: `model-${index}` };
    },
    attachModel(scene, model) {
      calls.push(["attachModel", scene, model]);
    },
    setSkin(model, texture) {
      calls.push(["setSkin", model, texture]);
    },
    setCape(model, texture) {
      calls.push(["setCape", model, texture]);
    },
    playClip(scene, model, clip, clipOptions) {
      calls.push(["playClip", scene, model, clip, clipOptions]);
      return true;
    },
    stopClips(scene, model, fadeSeconds) {
      calls.push(["stopClips", scene, model, fadeSeconds]);
    },
    applyPose(model, pose) {
      calls.push(["applyPose", model, pose]);
    },
    update() {},
    render() {},
    resize() {},
    disposeModel(model) {
      calls.push(["disposeModel", model]);
    },
    disposeScene(scene) {
      calls.push(["disposeScene", scene]);
    },
  };
  return { adapter, calls };
}

test("setModel swaps the model keeping skin, cape and clip, and disposes the old one", async () => {
  const { adapter, calls } = createRecordingAdapter();
  const character = createCharacterScene(adapter, {});
  character.setSkin("skin");
  character.setCape("cape");
  assert.equal(await character.playAnimation("idle"), true);

  assert.equal(await character.setModel("slim"), true);
  assert.equal(character.modelAsset.variant, "slim");

  const attached = calls.filter((call) => call[0] === "attachModel").map((call) => call[2]);
  assert.deepEqual(attached.map((model) => model.id), ["model-0", "model-1"]);
  assert.ok(
    calls.some((call) => call[0] === "setSkin" && call[1].id === "model-1" && call[2] === "skin"),
  );
  assert.ok(
    calls.some((call) => call[0] === "setCape" && call[1].id === "model-1" && call[2] === "cape"),
  );
  assert.ok(
    calls.some(
      (call) => call[0] === "playClip" && call[2].id === "model-1" && call[3] === "idle",
    ),
  );
  assert.equal(
    calls.filter((call) => call[0] === "disposeModel" && call[1].id === "model-0").length,
    1,
  );
  character.dispose();
});

test("a newer setModel cancels the older load and disposes its late model", async () => {
  const resolvers = [];
  const { adapter, calls } = createRecordingAdapter({
    loadModel: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const character = createCharacterScene(adapter, {});
  // Initial load is resolvers[0]; resolve it so the scene is ready.
  resolvers[0]({ id: "inicial" });
  await character.ready;

  const first = character.setModel("slim");
  const second = character.setModel("classic");
  resolvers[2]({ id: "mais-novo" });
  assert.equal(await second, true);
  resolvers[1]({ id: "atrasado" });
  assert.equal(await first, false);

  const attached = calls.filter((call) => call[0] === "attachModel").map((call) => call[2].id);
  assert.deepEqual(attached, ["inicial", "mais-novo"]);
  assert.equal(
    calls.filter((call) => call[0] === "disposeModel" && call[1].id === "atrasado").length,
    1,
  );
  character.dispose();
});

test("dispose during setModel aborts quietly and disposes the late model", async () => {
  const resolvers = [];
  const { adapter, calls } = createRecordingAdapter({
    loadModel: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const character = createCharacterScene(adapter, {});
  const swap = character.setModel("slim");
  character.dispose();
  resolvers[1]({ id: "tardio" });
  assert.equal(await swap, false);
  assert.equal(
    calls.filter((call) => call[0] === "disposeModel" && call[1].id === "tardio").length,
    1,
  );
});

function fakeTextureRuntime() {
  const calls = [];
  return {
    calls,
    three: {
      NearestFilter: 1006,
      SRGBColorSpace: "srgb",
      TextureLoader: class {
        setCrossOrigin(value) {
          calls.push(["crossOrigin", value]);
        }
        load(url, onLoad, _onProgress, onError) {
          calls.push(["load", url]);
          if (url === "erro") onError(new Error("404"));
          else onLoad({ id: url });
        }
      },
    },
  };
}

test("loadCharacterTexture applies the Minecraft texture conventions", async () => {
  const { three, calls } = fakeTextureRuntime();
  const texture = await loadCharacterTexture(three, "skin.png");
  assert.equal(texture.flipY, false);
  assert.equal(texture.magFilter, 1006);
  assert.equal(texture.minFilter, 1006);
  assert.equal(texture.colorSpace, "srgb");
  assert.equal(texture.generateMipmaps, false);
  assert.equal(texture.needsUpdate, true);
  assert.deepEqual(calls, [
    ["crossOrigin", "anonymous"],
    ["load", "skin.png"],
  ]);

  const custom = await loadCharacterTexture(three, "capa.png", {
    crossOrigin: null,
    flipY: true,
    nearest: false,
    colorSpace: "none",
    generateMipmaps: true,
  });
  assert.equal(custom.flipY, true);
  assert.equal(custom.magFilter, undefined);
  assert.equal(custom.colorSpace, undefined);
  assert.equal(custom.generateMipmaps, true);

  await assert.rejects(
    loadCharacterTexture(three, "erro"),
    /Falha ao carregar a textura/,
  );

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    loadCharacterTexture(three, "skin.png", { signal: aborted.signal }),
    { name: "AbortError" },
  );

  assert.throws(() => loadCharacterTexture({}, "skin.png"), /TextureLoader/);
});

test("createGltfModelLoader fetches the variant URL and maps GLTF to the adapter shape", async () => {
  const bytes = arrayBuffer(await readFile(path.join(packageRoot, "assets/classic-player.glb")));
  const originalFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(url);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => bytes,
    };
  };
  try {
    const parsed = [];
    class FakeGltfLoader {
      parse(data, basePath, onLoad) {
        parsed.push([data.byteLength, basePath]);
        onLoad({ scene: { id: "cena" }, animations: [{ name: "idle" }] });
      }
    }
    const loader = createGltfModelLoader(FakeGltfLoader, "/models/characters");
    const model = await loader(
      { variant: "slim", fileName: "slim-player.glb", packagePath: "assets/slim-player.glb" },
      new AbortController().signal,
    );
    assert.deepEqual(fetched, ["/models/characters/slim-player.glb"]);
    assert.deepEqual(parsed, [[bytes.byteLength, "/models/characters"]]);
    assert.deepEqual(model, {
      scene: { id: "cena" },
      animations: [{ name: "idle" }],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.throws(() => createGltfModelLoader(null, "/models"), /GltfLoader inválido/);
});

/* ── mount ─────────────────────────────────────────────────────────────── */

class FakeVector {
  constructor(x = 0, y = 0, z = 0) {
    this.set(x, y, z);
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  copy(other) {
    return this.set(other.x, other.y, other.z);
  }
}

class FakeEuler extends FakeVector {
  set(x, y, z, order) {
    super.set(x, y, z);
    this.order = order;
    return this;
  }
}

class FakeQuaternion {
  copy(other) {
    this.source = other;
    return this;
  }
  multiply(other) {
    this.multipliedBy = other;
    return this;
  }
  setFromEuler(euler) {
    this.euler = euler;
    return this;
  }
}

class FakeObject3D {
  constructor(name = "") {
    this.name = name;
    this.parent = null;
    this.children = [];
    this.position = new FakeVector();
    this.rotation = new FakeEuler();
    this.quaternion = new FakeQuaternion();
    this.scale = new FakeVector(1, 1, 1);
    this.visible = true;
  }
  add(...objects) {
    for (const object of objects) {
      object.parent?.remove(object);
      object.parent = this;
      this.children.push(object);
    }
  }
  remove(...objects) {
    for (const object of objects) {
      this.children = this.children.filter((child) => child !== object);
      if (object.parent === this) object.parent = null;
    }
  }
  traverse(visitor) {
    visitor(this);
    for (const child of this.children) child.traverse(visitor);
  }
  getObjectByName(name) {
    if (this.name === name) return this;
    for (const child of this.children) {
      const match = child.getObjectByName(name);
      if (match) return match;
    }
    return undefined;
  }
}

class FakeMesh extends FakeObject3D {
  constructor(name, material) {
    super(name);
    this.isMesh = true;
    this.material = material;
    this.geometry = { dispose() {} };
  }
}

class FakeMaterial {
  constructor(options = {}) {
    Object.assign(this, options);
    this.disposed = false;
  }
  dispose() {
    this.disposed = true;
  }
}

class FakeAction {
  reset() { return this; }
  setLoop() { return this; }
  setEffectiveTimeScale() { return this; }
  setEffectiveWeight() { return this; }
  fadeIn() { return this; }
  fadeOut() { return this; }
  play() { return this; }
}

class FakeMixer {
  clipAction() { return new FakeAction(); }
  update() {}
  stopAllAction() {}
  uncacheRoot() {}
}

class FakeRenderer {
  constructor(options) {
    this.options = options;
    this.rendered = 0;
  }
  setPixelRatio(value) { this.pixelRatio = value; }
  setSize(width, height, updateStyle) { this.size = [width, height, updateStyle]; }
  render() { this.rendered += 1; }
  dispose() { this.disposed = true; }
}

class FakePlaneGeometry {
  constructor(width, height) { this.size = [width, height]; }
  dispose() { this.disposed = true; }
}

class FakeDataTexture {
  constructor(data, width, height, format) {
    this.data = data;
    this.size = [width, height];
    this.format = format;
  }
  dispose() { this.disposed = true; }
}

class FakeMeshObject extends FakeObject3D {
  constructor(geometry, material) {
    super("");
    this.isMesh = true;
    this.geometry = geometry;
    this.material = material;
  }
}

function fakeThreeNamespace() {
  return {
    Scene: FakeObject3D,
    PerspectiveCamera: class extends FakeObject3D {
      constructor(fov = 32) {
        super("camera");
        this.aspect = 1;
        this.fov = fov;
      }
      lookAt(x, y, z) { this.lookAtPoint = [x, y, z]; }
      updateProjectionMatrix() { this.projectionUpdated = true; }
    },
    WebGLRenderer: FakeRenderer,
    AmbientLight: class extends FakeObject3D {},
    DirectionalLight: class extends FakeObject3D {},
    MeshLambertMaterial: FakeMaterial,
    MeshBasicMaterial: FakeMaterial,
    Mesh: FakeMeshObject,
    PlaneGeometry: FakePlaneGeometry,
    DataTexture: FakeDataTexture,
    Euler: FakeEuler,
    Quaternion: FakeQuaternion,
    AnimationMixer: FakeMixer,
    TextureLoader: class {
      setCrossOrigin() {}
      load(_url, onLoad) { onLoad({}); }
    },
    NearestFilter: 1006,
    SRGBColorSpace: "srgb",
    FrontSide: 0,
    DoubleSide: 2,
    RGBAFormat: 1023,
    LoopRepeat: 2201,
    LoopOnce: 2200,
  };
}

function fakeModel(name = "modelo") {
  const root = new FakeObject3D(name);
  for (const bone of ["Body", "Head", "Left_Arm", "Right_Arm", "Left_Leg", "Right_Leg"]) {
    root.add(new FakeObject3D(bone));
  }
  root.add(new FakeMesh("Player_Skin", new FakeMaterial({ name: "base" })));
  return { scene: root, animations: [{ name: "idle", duration: 1, tracks: [{}] }] };
}

function fakeWindow() {
  const frames = [];
  return {
    frames,
    devicePixelRatio: 2,
    requestAnimationFrame(callback) {
      frames.push(callback);
      return frames.length;
    },
    cancelAnimationFrame() {},
  };
}

function fakeCanvas(win) {
  return {
    clientWidth: 320,
    clientHeight: 240,
    width: 300,
    height: 150,
    ownerDocument: { defaultView: win },
    getContext: () => ({}),
    toDataURL: () => "data:image/png;base64,fixture",
  };
}

test("mountCharacter owns the loop, resize, capture and dispose", async () => {
  const win = fakeWindow();
  const canvas = fakeCanvas(win);
  const frames = [];
  let ready = 0;
  const handle = mountCharacter({
    canvas,
    three: fakeThreeNamespace(),
    loadModel: async () => fakeModel(),
    skinUrl: "skin.png",
    animate: false,
    onFrame: (delta) => frames.push(delta),
    onReady: () => {
      ready += 1;
    },
  });

  await handle.ready;
  assert.equal(ready, 1);
  const renderer = handle.character.sceneObjects.renderer;
  assert.equal(renderer.rendered, 1, "the ready callback renders one frame");

  handle.render(0.016);
  assert.equal(renderer.rendered, 2);

  handle.start();
  assert.equal(win.frames.length, 1);
  win.frames.shift()(1000);
  win.frames.shift()(1016);
  handle.stop();
  assert.deepEqual(frames, [0, 0.016]);

  handle.resize(100, 50, 2);
  assert.deepEqual(renderer.size, [100, 50, false]);
  assert.equal(handle.character.sceneObjects.camera.aspect, 2);

  assert.equal(handle.capture(), "data:image/png;base64,fixture");
  assert.equal(handle.disposed, false);
  handle.dispose();
  assert.equal(handle.disposed, true);
  assert.equal(renderer.disposed, true);
});

test("mountCharacter refuses an incomplete setup instead of failing later", () => {
  const win = fakeWindow();
  const canvas = fakeCanvas(win);
  assert.throws(
    () => mountCharacter({ canvas, three: fakeThreeNamespace() }),
    /loadModel ou de gltfLoader \+ modelBaseUrl/,
  );
  assert.throws(
    () => mountCharacter({ canvas: {}, three: fakeThreeNamespace(), loadModel: async () => ({}) }),
    /canvas HTML/,
  );
});

test("the camera preset catalog is exported", () => {
  assert.deepEqual(Object.keys(CAMERA_PRESETS).sort(), [
    "busto",
    "corpo-inteiro",
    "costas",
    "voo",
  ]);
  assert.equal(CAMERA_PRESETS["corpo-inteiro"].fieldOfView, 32);
});

function cenaFalsa(configuracao = {}) {
  const root = fakeModel().scene;
  const adapter = createThreeCharacterAdapter(fakeThreeNamespace(), {
    canvas: {},
    width: 100,
    height: 100,
    loadModel: async () => ({ scene: root, animations: [] }),
  });
  const character = createCharacterScene(adapter, configuracao);
  return { character, root };
}

test("held item lives on the right arm, survives skin changes and is removed", async () => {
  const { character, root } = cenaFalsa();
  await character.ready;

  character.setHeldItem({ id: "item" });
  const braco = root.getObjectByName("Right_Arm");
  const item = braco.children.find((child) => child.name === "HeldItem");
  assert.ok(item, "o item é filho do braço");
  assert.equal(item.material.map.id, "item");

  character.setSkin({ id: "skin" });
  assert.equal(item.material.map.id, "item", "a skin não pinta o item");

  const material = item.material;
  character.setHeldItem(null);
  assert.equal(braco.children.includes(item), false);
  assert.equal(material.disposed, true);
  character.dispose();
});

test("held item requested before the model loads is applied on attach", async () => {
  const root = fakeModel().scene;
  const adapter = createThreeCharacterAdapter(fakeThreeNamespace(), {
    canvas: {},
    loadModel: async () => ({ scene: root, animations: [] }),
  });
  const character = createCharacterScene(adapter, {});
  character.setHeldItem({ id: "cedo" });
  await character.ready;
  const braco = root.getObjectByName("Right_Arm");
  assert.ok(braco.children.some((child) => child.name === "HeldItem"));
  character.dispose();
});

test("camera presets and partial camera moves reach the renderer", async () => {
  const { character } = cenaFalsa();
  await character.ready;
  const camera = character.sceneObjects.camera;

  character.setCamera("busto");
  assert.deepEqual(
    [camera.position.x, camera.position.y, camera.position.z],
    [0, 1.34, 2.55],
  );
  assert.deepEqual(camera.lookAtPoint, [0, 1.33, 0]);
  assert.equal(camera.fov, 32);

  character.setCamera({ fieldOfView: 50 });
  assert.equal(camera.fov, 50);
  assert.equal(camera.projectionUpdated, true);
  character.dispose();
});

test("ground shadow is one generated mesh, disposed with the scene", async () => {
  const { character } = cenaFalsa({ groundShadow: true });
  await character.ready;
  const cena = character.sceneObjects.scene;
  const sombra = cena.children.find((child) => child.name === "GroundShadow");
  assert.ok(sombra, "a sombra entra na cena");
  assert.equal(sombra.rotation.x, -Math.PI / 2);
  assert.equal(sombra.material.transparent, true);
  assert.equal(sombra.material.depthWrite, false);
  const geometria = sombra.geometry;
  const material = sombra.material;

  character.dispose();
  assert.equal(cena.children.includes(sombra), false);
  assert.equal(geometria.disposed, true);
  assert.equal(material.disposed, true);
});
