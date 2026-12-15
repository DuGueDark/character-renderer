import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  CHARACTER_CLIPS,
  CharacterScene,
  createCharacterScene,
  createThreeCharacterAdapter,
  fetchSafeCharacterModel,
  getCharacterModelAsset,
  readSafeGlbDocument,
  resolveCharacterModelUrl,
} from "../dist/index.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

test("CommonJS consumers resolve the shared package entry point", () => {
  const renderer = require("../");
  assert.equal(typeof renderer.createCharacterScene, "function");
  assert.equal(typeof renderer.createThreeCharacterAdapter, "function");
  assert.equal(typeof renderer.computarPoseDoPersonagem, "function");
});

function arrayBuffer(buffer) {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  );
}

function glbWith(document) {
  const json = Buffer.from(JSON.stringify(document));
  const paddedLength = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + paddedLength, 0x20);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(paddedLength, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  json.copy(bytes, 20);
  return arrayBuffer(bytes);
}

test("resolve classic/slim model assets and application URLs", () => {
  assert.equal(getCharacterModelAsset("default").variant, "classic");
  assert.equal(getCharacterModelAsset("slim").fileName, "slim-player.glb");
  assert.equal(
    resolveCharacterModelUrl("/models/characters/", "classic"),
    "/models/characters/classic-player.glb",
  );
  assert.throws(() => resolveCharacterModelUrl("  ", "classic"), /obrigatória/);
});

test("shipped GLBs are self-contained and expose the expected player rig/clips", async () => {
  for (const variant of ["classic", "slim"]) {
    const asset = getCharacterModelAsset(variant);
    const bytes = await readFile(path.join(packageRoot, asset.packagePath));
    const document = readSafeGlbDocument(arrayBuffer(bytes));
    const names = new Set(document.nodes?.map((node) => node.name));
    const clips = new Set(document.animations?.map((animation) => animation.name));

    for (const bone of ["Body", "Head", "Left_Arm", "Right_Arm", "Left_Leg", "Right_Leg"]) {
      assert.ok(names.has(bone), `${variant}: missing bone ${bone}`);
    }
    for (const clip of CHARACTER_CLIPS) {
      assert.ok(clips.has(clip), `${variant}: missing animation ${clip}`);
    }
    assert.equal(document.images?.length ?? 0, 0);
    assert.equal(document.textures?.length ?? 0, 0);
    assert.ok(document.buffers?.every((buffer) => !buffer?.uri));
  }
});

test("GLB validation rejects malformed, external-image, and external-buffer documents", () => {
  assert.throws(() => readSafeGlbDocument(new ArrayBuffer(12)), /incompleto/);
  assert.throws(
    () => readSafeGlbDocument(glbWith({ images: [{ uri: "https://example.test/skin.png" }] })),
    /imagens nem texturas/,
  );
  assert.throws(
    () => readSafeGlbDocument(glbWith({ buffers: [{ uri: "../outside.bin" }] })),
    /buffers externos/,
  );
});

test("safe model fetch accepts local paths and refuses remote origins before fetching", async () => {
  const bytes = arrayBuffer(
    await readFile(path.join(packageRoot, "assets/classic-player.glb")),
  );
  let fetched = false;
  let parsed = false;
  const result = await fetchSafeCharacterModel(
    "/models/classic-player.glb",
    async (input, signal) => {
      parsed = true;
      assert.equal(input.byteLength, bytes.byteLength);
      assert.equal(signal.aborted, false);
      return "parsed";
    },
    new AbortController().signal,
    async (url, init) => {
      fetched = true;
      assert.equal(url, "/models/classic-player.glb");
      assert.equal(init.credentials, "same-origin");
      return { ok: true, status: 200, arrayBuffer: async () => bytes };
    },
  );
  assert.equal(result, "parsed");
  assert.equal(fetched, true);
  assert.equal(parsed, true);

  let remoteFetcherCalled = false;
  await assert.rejects(
    fetchSafeCharacterModel(
      "https://attacker.example/model.glb",
      async () => "unreachable",
      new AbortController().signal,
      async () => {
        remoteFetcherCalled = true;
        throw new Error("fetch must not run");
      },
    ),
    /URL absoluta do modelo não permitida fora do navegador/,
  );
  assert.equal(remoteFetcherCalled, false);
});

test("safe model fetch honors abort between download and parse", async () => {
  const controller = new AbortController();
  let parsed = false;
  const bytes = arrayBuffer(
    await readFile(path.join(packageRoot, "assets/classic-player.glb")),
  );

  await assert.rejects(
    fetchSafeCharacterModel(
      "/models/classic-player.glb",
      async () => {
        parsed = true;
        return "parsed";
      },
      controller.signal,
      async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => {
          controller.abort();
          return bytes;
        },
      }),
    ),
    { name: "AbortError" },
  );
  assert.equal(parsed, false);
});

function createRecordingAdapter(options = {}) {
  const calls = [];
  const model = { id: "fixture-model" };
  const adapter = {
    createScene(config) {
      calls.push(["createScene", config]);
      return { id: "fixture-scene" };
    },
    async loadModel(asset, signal) {
      calls.push(["loadModel", asset, signal]);
      return options.loadModel ? options.loadModel(asset, signal, model) : model;
    },
    attachModel(scene, loadedModel) {
      calls.push(["attachModel", scene, loadedModel]);
    },
    setSkin(loadedModel, texture) {
      calls.push(["setSkin", loadedModel, texture]);
    },
    setCape(loadedModel, texture) {
      calls.push(["setCape", loadedModel, texture]);
    },
    playClip(scene, loadedModel, clip, clipOptions) {
      calls.push(["playClip", scene, loadedModel, clip, clipOptions]);
      return true;
    },
    stopClips(scene, loadedModel, fadeSeconds) {
      calls.push(["stopClips", scene, loadedModel, fadeSeconds]);
    },
    applyPose(loadedModel, pose) {
      calls.push(["applyPose", loadedModel, pose]);
    },
    update(scene, loadedModel, dt) {
      calls.push(["update", scene, loadedModel, dt]);
    },
    render(scene, loadedModel) {
      calls.push(["render", scene, loadedModel]);
    },
    resize(scene, size) {
      calls.push(["resize", scene, size]);
    },
    disposeModel(loadedModel) {
      calls.push(["disposeModel", loadedModel]);
    },
    disposeScene(scene) {
      calls.push(["disposeScene", scene]);
    },
  };
  return { adapter, calls, model };
}

test("scene lifecycle stores early skin/cape, clamps frame deltas, and disposes once", async () => {
  const { adapter, calls, model } = createRecordingAdapter();
  const character = createCharacterScene(adapter, { model: "slim" });
  character.setSkin("skin-texture");
  character.setCape("cape-texture");
  await character.ready;

  assert.equal(calls.find((call) => call[0] === "createScene")[1].model.variant, "slim");
  assert.ok(calls.some((call) => call[0] === "attachModel" && call[2] === model));
  assert.ok(calls.some((call) => call[0] === "setSkin" && call[2] === "skin-texture"));
  assert.ok(calls.some((call) => call[0] === "setCape" && call[2] === "cape-texture"));

  character.update(1);
  assert.deepEqual(
    calls.find((call) => call[0] === "update").slice(1),
    [{ id: "fixture-scene" }, model, 0.1],
  );
  assert.ok(calls.some((call) => call[0] === "render"));
  character.resize(0, Number.NaN, 4);
  assert.deepEqual(calls.find((call) => call[0] === "resize")[2], {
    width: 1,
    height: 1,
    pixelRatio: 2,
  });
  assert.equal(await character.playAnimation("idle"), true);
  character.setProceduralMotion(null);
  character.dispose();
  character.dispose();
  assert.equal(calls.filter((call) => call[0] === "disposeModel").length, 1);
  assert.equal(calls.filter((call) => call[0] === "disposeScene").length, 1);
  assert.equal(character.disposedState, true);
});

test("frame customization runs after animation update and before rendering", async () => {
  const { adapter, calls } = createRecordingAdapter();
  const character = createCharacterScene(adapter, {});
  await character.ready;

  character.update(0.05, () => calls.push(["customize-frame"]));

  const updateIndex = calls.findIndex((call) => call[0] === "update");
  const customizeIndex = calls.findIndex((call) => call[0] === "customize-frame");
  const renderIndex = calls.findIndex((call) => call[0] === "render");
  assert.ok(updateIndex >= 0);
  assert.ok(customizeIndex > updateIndex);
  assert.ok(renderIndex > customizeIndex);
  character.dispose();
});

test("disposing while model loading completes safely without attaching it", async () => {
  let resolveModel;
  const { adapter, calls, model } = createRecordingAdapter({
    loadModel: () => new Promise((resolve) => (resolveModel = resolve)),
  });
  const character = new CharacterScene(adapter, {});
  character.dispose();
  resolveModel(model);
  await character.ready;

  assert.equal(calls.some((call) => call[0] === "attachModel"), false);
  assert.equal(calls.filter((call) => call[0] === "disposeModel").length, 1);
});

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
    this.geometry = { disposed: false, dispose() { this.disposed = true; } };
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
  play() { this.played = true; return this; }
}

class FakeMixer {
  constructor() {
    this.actions = [];
    this.deltas = [];
  }
  clipAction(clip) {
    const action = new FakeAction();
    action.clip = clip;
    this.actions.push(action);
    return action;
  }
  update(dt) { this.deltas.push(dt); }
  stopAllAction() { this.stopped = true; }
  uncacheRoot() { this.uncached = true; }
}

class FakeRenderer {
  constructor(options) {
    this.options = options;
  }
  setPixelRatio(value) { this.pixelRatio = value; }
  setSize(width, height, updateStyle) { this.size = [width, height, updateStyle]; }
  render() { this.rendered = (this.rendered ?? 0) + 1; }
  dispose() { this.disposed = true; }
}

function fakeThreeNamespace() {
  return {
    Scene: FakeObject3D,
    PerspectiveCamera: class extends FakeObject3D {
      constructor() {
        super("camera");
        this.aspect = 1;
      }
      lookAt() {}
      updateProjectionMatrix() { this.projectionUpdated = true; }
    },
    WebGLRenderer: FakeRenderer,
    AmbientLight: class extends FakeObject3D {},
    DirectionalLight: class extends FakeObject3D {},
    MeshLambertMaterial: FakeMaterial,
    Euler: FakeEuler,
    Quaternion: FakeQuaternion,
    AnimationMixer: FakeMixer,
    FrontSide: 0,
    LoopRepeat: 2201,
    LoopOnce: 2200,
  };
}

test("Three adapter keeps the cape anchor visible without a cape and supports cape, skin, clips, and cleanup", async () => {
  const three = fakeThreeNamespace();
  const bones = ["Body", "Head", "Left_Arm", "Right_Arm", "Left_Leg", "Right_Leg"]
    .map((name) => new FakeObject3D(name));
  const root = new FakeObject3D("root");
  root.rotation.y = Math.PI;
  const skinMesh = new FakeMesh("Player_Skin", new FakeMaterial({ name: "base" }));
  const capeAnchor = new FakeObject3D("Cape");
  const capeMesh = new FakeMesh("Cape_2", new FakeMaterial({ name: "cape" }));
  capeAnchor.add(capeMesh);
  root.add(...bones, skinMesh, capeAnchor);
  const model = {
    scene: root,
    animations: [{ name: "idle", duration: 1, tracks: [{}] }],
  };
  const adapter = createThreeCharacterAdapter(three, {
    canvas: { fixture: true },
    width: 64,
    height: 96,
    loadModel: async () => model,
  });
  const character = createCharacterScene(adapter, { light: "brand" });
  await character.ready;

  assert.equal(root.rotation.y, Math.PI);
  assert.equal(capeAnchor.visible, true);
  assert.equal(capeMesh.visible, false);
  character.setSkin({ id: "skin" });
  character.setCape(null);
  assert.equal(capeAnchor.visible, true, "a capa ausente não oculta o nó usado como âncora da elytra");
  assert.equal(capeMesh.visible, false, "sem textura Mojang, a malha da capa permanece oculta");
  character.setCape({ id: "cape" });
  assert.equal(skinMesh.material.map.id, "skin");
  assert.equal(capeMesh.material.map.id, "cape");
  assert.equal(capeMesh.visible, true);
  character.setCape(null);
  assert.equal(capeAnchor.visible, true);
  assert.equal(capeMesh.visible, false, "remover a capa preserva o osso e oculta só a malha");
  character.setCape({ id: "cape" });
  assert.equal(await character.playAnimation("idle"), true);

  character.update(0.05);
  const objects = character.sceneObjects;
  assert.ok(objects);
  assert.equal(objects.renderer.rendered, 1);
  character.resize(120, 80, 1.25);
  assert.equal(objects.camera.aspect, 1.5);
  character.dispose();
  assert.equal(objects.renderer.disposed, true);
  assert.equal(root.parent, null);
});

test("Three adapter rejects an incompatible injected runtime instead of importing a global copy", () => {
  assert.throws(
    () => createThreeCharacterAdapter({}, { canvas: {}, loadModel: async () => ({}) }),
    /instância Three\.js fornecida/,
  );
});
