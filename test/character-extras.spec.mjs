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

class FakeColor {
  constructor(value) {
    this.value = value;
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
  // Soma de translações (sem rotação): o suficiente para medir "acima da cabeça".
  getWorldPosition(target) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let node = this; node; node = node.parent) {
      x += node.position.x;
      y += node.position.y;
      z += node.position.z;
    }
    return target.set(x, y, z);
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
    AmbientLight: class extends FakeObject3D {
      constructor(cor, intensidade) {
        super("ambiente");
        this.intensity = intensidade;
      }
    },
    DirectionalLight: class extends FakeObject3D {
      constructor(cor, intensidade) {
        super("direcional");
        this.intensity = intensidade;
      }
    },
    MeshLambertMaterial: FakeMaterial,
    MeshBasicMaterial: FakeMaterial,
    SpriteMaterial: FakeMaterial,
    Mesh: FakeMeshObject,
    Sprite: class extends FakeObject3D {
      constructor(material) {
        super("sprite");
        this.material = material;
      }
    },
    PlaneGeometry: FakePlaneGeometry,
    DataTexture: FakeDataTexture,
    Color: FakeColor,
    Vector3: FakeVector,
    CanvasTexture: class {
      constructor(canvas) {
        this.image = canvas;
      }
      dispose() {}
    },
    Euler: FakeEuler,
    Quaternion: FakeQuaternion,
    AnimationMixer: FakeMixer,
    TextureLoader: class {
      setCrossOrigin() {}
      load(_url, onLoad) { onLoad({}); }
    },
    NearestFilter: 1006,
    EquirectangularReflectionMapping: 303,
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
  root.add(new FakeMesh("Player_Skin_Layer", new FakeMaterial({ name: "layer" })));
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
  const contexto2d = {
    font: "",
    fillStyle: "",
    measureText: (texto) => ({
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: texto.length * 8,
      actualBoundingBoxAscent: 20,
      actualBoundingBoxDescent: 5,
    }),
    fillRect() {},
    fillText() {},
  };
  return {
    clientWidth: 320,
    clientHeight: 240,
    width: 300,
    height: 150,
    ownerDocument: {
      defaultView: win,
      createElement: () => fakeCanvas(win),
    },
    getContext: (tipo) => (tipo === "2d" ? { ...contexto2d } : {}),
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

test("mountCharacter requestRender desenha um quadro mesmo com o laço parado", async () => {
  const win = fakeWindow();
  const canvas = fakeCanvas(win);
  const handle = mountCharacter({
    canvas,
    three: fakeThreeNamespace(),
    loadModel: async () => fakeModel(),
    animate: false,
  });
  await handle.ready;
  const renderer = handle.character.sceneObjects.renderer;
  const antes = renderer.rendered;
  handle.requestRender();
  assert.equal(renderer.rendered, antes + 1);
  handle.dispose();
});

test("mountCharacter aceita limites de desempenho (maxFps/pause/offscreen)", async () => {
  const win = fakeWindow();
  const canvas = fakeCanvas(win);
  const handle = mountCharacter({
    canvas,
    three: fakeThreeNamespace(),
    loadModel: async () => fakeModel(),
    animate: false,
    maxFps: 10,
    pauseWhenHidden: true,
    pauseWhenOffscreen: true,
    maxCanvasSize: 512,
  });
  await handle.ready;
  handle.render(0.016);
  handle.dispose();
  assert.equal(handle.disposed, true);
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
  const modelos = [];
  const adapter = createThreeCharacterAdapter(fakeThreeNamespace(), {
    canvas: {},
    width: 100,
    height: 100,
    loadModel: async () => {
      const modelo = fakeModel();
      modelos.push(modelo.scene);
      return { scene: modelo.scene, animations: [] };
    },
  });
  const character = createCharacterScene(adapter, configuracao);
  return {
    character,
    get root() {
      return modelos[0];
    },
    get ultimo() {
      return modelos[modelos.length - 1];
    },
  };
}

test("antialias pode ser desligado (renderização por software)", async () => {
  const adapter = createThreeCharacterAdapter(fakeThreeNamespace(), {
    canvas: {},
    width: 100,
    height: 100,
    antialias: false,
    loadModel: async () => ({ scene: fakeModel().scene, animations: [] }),
  });
  const character = createCharacterScene(adapter, {});
  await character.ready;
  assert.equal(character.sceneObjects.renderer.options.antialias, false);
  character.dispose();

  const padrao = createThreeCharacterAdapter(fakeThreeNamespace(), {
    canvas: {},
    width: 100,
    height: 100,
    loadModel: async () => ({ scene: fakeModel().scene, animations: [] }),
  });
  const outro = createCharacterScene(padrao, {});
  await outro.ready;
  assert.equal(outro.sceneObjects.renderer.options.antialias, true, "o padrão continua ligado");
  outro.dispose();
});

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

test("background is a color, a host texture, or cleared", async () => {
  const { character } = cenaFalsa();
  await character.ready;
  const cena = character.sceneObjects.scene;

  character.setBackground("#123456");
  assert.equal(cena.background.value, "#123456");

  const textura = { id: "ceu", dispose() { this.disposed = true; } };
  character.setBackground(textura);
  assert.equal(cena.background, textura);

  character.setBackground(null);
  assert.equal(cena.background, null);
  character.dispose();
});

test("name tag is a sprite above the head that follows it, and is removed", async () => {
  const { character, root } = cenaFalsa();
  await character.ready;
  root.getObjectByName("Head").position.set(0, 1.5, 0);
  const cena = character.sceneObjects.scene;

  character.setNameTag({ image: { width: 8, height: 2 } });
  const tag = cena.getObjectByName("NameTag");
  assert.ok(tag, "o sprite entra na cena");
  assert.equal(tag.material.transparent, true);
  assert.equal(tag.material.depthTest, false, "o nome nunca some atrás do corpo");
  assert.ok(Math.abs(tag.scale.x - 4 * 0.3) < 1e-9, `escala pela proporção: ${tag.scale.x}`);
  assert.ok(Math.abs(tag.scale.y - 0.3) < 1e-9);

  character.update(0);
  assert.ok(Math.abs(tag.position.y - (1.5 + 0.75)) < 1e-9, `acima da cabeça: ${tag.position.y}`);

  const materialAntigo = tag.material;
  character.setNameTag({ image: { width: 4, height: 1 } });
  assert.notEqual(cena.getObjectByName("NameTag"), tag, "é trocado, não reaproveitado");
  assert.equal(materialAntigo.disposed, true, "o material antigo é liberado");

  character.setNameTag(null);
  assert.equal(cena.getObjectByName("NameTag"), undefined);
  character.dispose();
});

test("auto-rotate orbits the camera around the target keeping the distance", async () => {
  const { character } = cenaFalsa({ autoRotateSpeed: 1 });
  await character.ready;
  const camera = character.sceneObjects.camera;
  const antes = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  const distanciaAntes = Math.hypot(antes.x, antes.z);

  character.update(0.1); // 0.1 rad
  const esperadoX = antes.x * Math.cos(0.1) - antes.z * Math.sin(0.1);
  const esperadoZ = antes.x * Math.sin(0.1) + antes.z * Math.cos(0.1);
  assert.ok(Math.abs(camera.position.x - esperadoX) < 1e-9, `${camera.position.x} != ${esperadoX}`);
  assert.ok(Math.abs(camera.position.z - esperadoZ) < 1e-9);
  assert.equal(camera.position.y, antes.y, "não muda a altura");
  assert.ok(Math.abs(Math.hypot(camera.position.x, camera.position.z) - distanciaAntes) < 1e-9);

  // Desligar para o giro.
  character.setAutoRotate(0);
  const parado = { x: camera.position.x, z: camera.position.z };
  character.update(0.1);
  assert.equal(camera.position.x, parado.x);
  assert.equal(camera.position.z, parado.z);
  character.dispose();
});

test("skin layers: the second layer is the _Layer suffix and the cape is untouched", async () => {
  const { character, root } = cenaFalsa();
  await character.ready;
  const externa = new FakeMesh("Player_Skin_Layer", new FakeMaterial({ name: "layer" }));
  const capa = new FakeMesh("Cape_2", new FakeMaterial({ name: "capa" }));
  root.add(externa, capa);
  capa.visible = true;

  character.setLayerVisible("outer", false);
  assert.equal(externa.visible, false, "a 2ª camada some");
  assert.equal(root.getObjectByName("Player_Skin").visible, true, "a base fica");
  assert.equal(capa.visible, true, "a capa não é camada da pele");

  character.setLayerVisible("inner", false);
  assert.equal(root.getObjectByName("Player_Skin").visible, false, "a base some");

  // Um modelo novo recebe as camadas que já estavam pedidas.
  const cena = cenaFalsa();
  await cena.character.ready;
  cena.character.setLayerVisible("outer", false);
  await cena.character.setModel("slim");
  assert.equal(cena.ultimo.getObjectByName("Player_Skin_Layer").visible, false);
  assert.equal(cena.ultimo.getObjectByName("Player_Skin").visible, true);
  cena.character.dispose();
  character.dispose();
});

test("light intensity scales the three scene lights", async () => {
  const { character } = cenaFalsa({ lightIntensity: 0.5 });
  await character.ready;
  const cena = character.sceneObjects.scene;
  const luzes = cena.children.filter((child) => typeof child.intensity === "number");
  assert.equal(luzes.length, 3);
  const ambiente = luzes.find((luz) => luz.name === "ambiente");
  assert.ok(Math.abs(ambiente.intensity - 1.15 * 0.5) < 1e-9);
  const direcionais = luzes.filter((luz) => luz.name === "direcional");
  assert.ok(Math.abs(direcionais[0].intensity - 0.85 * 0.5) < 1e-9);
  assert.ok(Math.abs(direcionais[1].intensity - 0.35 * 0.5) < 1e-9);
  character.dispose();
});

test("mount paints the name tag text into a canvas texture it owns", async () => {
  const win = fakeWindow();
  const handle = mountCharacter({
    canvas: fakeCanvas(win),
    three: fakeThreeNamespace(),
    loadModel: async () => fakeModel(),
    animate: false,
    nameTag: "DzBot",
  });
  await handle.ready;
  const cena = handle.character.sceneObjects.scene;
  const tag = cena.getObjectByName("NameTag");
  assert.ok(tag, "o nome entra no mount");
  assert.equal(tag.material.map.image.width > 0, true, "a textura vem do canvas pintado");

  handle.setNameTag(null);
  assert.equal(cena.getObjectByName("NameTag"), undefined);
  handle.dispose();
});

test("a camada de pose soma por cima da pose e sai devolvendo o repouso", async () => {
  // Adaptador gravador: o que importa é a POSE que chega nele, não o Three.
  const poses = [];
  const adapter = {
    createScene: () => ({}),
    loadModel: async () => ({}),
    attachModel: () => {},
    setSkin: () => {},
    setCape: () => {},
    playClip: () => false,
    stopClips: () => {},
    applyPose: (_modelo, pose) => poses.push(pose),
    update: () => {},
    render: () => {},
    resize: () => {},
    disposeModel: () => {},
    disposeScene: () => {},
  };
  const character = createCharacterScene(adapter, {});
  await character.ready;
  character.update(0.016);
  const base = poses.at(-1).ossos.leftArm.x;
  let extra = 1;
  character.setPoseLayer("teste", (pose) => ({
    ...pose,
    ossos: {
      ...pose.ossos,
      leftArm: { ...pose.ossos.leftArm, x: pose.ossos.leftArm.x + extra },
    },
  }));
  character.update(0.016);
  assert.ok(Math.abs(poses.at(-1).ossos.leftArm.x - (base + 1)) < 0.1, "somou 1");
  extra = 2;
  character.update(0.016);
  assert.ok(Math.abs(poses.at(-1).ossos.leftArm.x - (base + 2)) < 0.1, "somou 2");
  character.setPoseLayer("teste", null);
  assert.ok(Math.abs(poses.at(-1).ossos.leftArm.x) < 0.1, "o repouso volta");
  character.dispose();
});
