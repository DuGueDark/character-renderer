import assert from "node:assert/strict";
import test from "node:test";

import {
  ACOES,
  POSTURAS,
  computarPoseDoPersonagem,
  createCharacterScene,
  createThreeCharacterAdapter,
  curvaDoGolpe,
} from "../dist/index.js";

const REPOUSO = {
  t: 1,
  velocidade: 0,
  pitch: 0,
  headYaw: 0,
  bodyYaw: 0,
  yawReferencia: 0,
};

const pose = (extra) => computarPoseDoPersonagem({ ...REPOUSO, ...extra });

test("the posture and action catalogs are exported and default to the standing pose", () => {
  assert.ok(POSTURAS.includes("nadando"));
  assert.ok(POSTURAS.includes("deitado"));
  assert.ok(ACOES.includes("atacar"));
  assert.ok(ACOES.includes("morrer"));

  const neutra = pose({});
  assert.equal(neutra.postura, "em-pe");
  assert.equal(neutra.acao, "nenhuma");
  assert.deepEqual(neutra.raiz, {
    rotacao: { x: 0, y: 0, z: 0 },
    deslocamento: { x: 0, y: 0, z: 0 },
  });

  // Valor desconhecido (host com enum velho) cai no padrão em vez de quebrar.
  const invalida = pose({ postura: "voando", acao: "dancar" });
  assert.equal(invalida.postura, "em-pe");
  assert.equal(invalida.acao, "nenhuma");
});

test("swimming alternates the crawl strokes and kicks the legs", () => {
  const a = pose({ postura: "nadando", fase: 0 });
  const b = pose({ postura: "nadando", fase: 8 });
  assert.equal(a.postura, "nadando");
  assert.ok(a.raiz.rotacao.x < 0, "o corpo vai para a horizontal");
  assert.ok(a.raiz.deslocamento.z > 0, "o corpo é centrado na câmera");
  assert.notEqual(a.ossos.leftArm.z, b.ossos.leftArm.z, "a braçada avança com a fase");
  assert.ok(a.ossos.leftLeg.x > b.ossos.leftLeg.x, "as pernas batem em oposição");
  assert.ok(a.ossos.rightLeg.x < b.ossos.rightLeg.x);
});

test("climbing puts the arms overhead", () => {
  const { ossos } = pose({ postura: "escalando" });
  assert.ok(ossos.leftArm.x > 1.8);
  assert.ok(ossos.rightArm.x > 1.8);
});

test("sitting bends the legs forward and lowers the hip", () => {
  const { ossos, quadril } = pose({ postura: "sentado" });
  assert.ok(ossos.leftLeg.x > 1);
  assert.ok(ossos.rightLeg.x > 1);
  assert.ok(ossos.leftLeg.z > 0.2 && ossos.rightLeg.z < -0.2, "abertas para ler de frente");
  assert.ok(quadril.y < 0);
});

test("riding uses the exact vanilla passenger rotations", () => {
  const { ossos } = pose({ postura: "montado" });
  const perto = (real, alvo) => assert.ok(Math.abs(real - alvo) < 1e-6, `${real} != ${alvo}`);
  perto(ossos.rightLeg.x, (-9 * Math.PI) / 20);
  perto(ossos.rightLeg.y, Math.PI / 10);
  perto(ossos.leftLeg.y, -Math.PI / 10);
  perto(ossos.rightLeg.z, Math.PI / 40);
  perto(ossos.leftLeg.z, -Math.PI / 40);
  assert.ok(Math.abs(ossos.rightArm.x - -Math.PI / 5) < 0.01, "braços nas rédeas (com o balanço)");
});

test("lying down rotates the whole model through the root", () => {
  const { raiz } = pose({ postura: "deitado" });
  assert.equal(raiz.rotacao.z, -Math.PI / 2);
  assert.ok(raiz.deslocamento.x < 0, "o corpo sai do pivô dos pés");
  assert.ok(raiz.deslocamento.y > 0, "o corpo fica acima do chão");
});

test("the attack swing peaks early and returns to rest", () => {
  assert.equal(curvaDoGolpe(0), 0);
  assert.equal(curvaDoGolpe(1), 0);
  // outQuart concentra o movimento no começo: o pico fica em t≈0,16.
  assert.ok(curvaDoGolpe(0.16) > 0.99);
  assert.ok(curvaDoGolpe(0.3) > curvaDoGolpe(0.5), "o pico é cedo");

  const antes = pose({ acao: "atacar", acaoT: 0 });
  const noPico = pose({ acao: "atacar", acaoT: 0.16 });
  assert.ok(noPico.ossos.rightArm.x < antes.ossos.rightArm.x - 1);

  // Sem acaoT o golpe é periódico no tempo, não congelado.
  const t0 = pose({ acao: "atacar", t: 0 });
  const t1 = pose({ acao: "atacar", t: 0.25 });
  assert.notEqual(t0.ossos.rightArm.x, t1.ossos.rightArm.x);
});

test("item use, blocking and aiming move both arms", () => {
  const usar = pose({ acao: "usar-item" });
  assert.ok(usar.ossos.rightArm.x < -0.2, "a mão sobe até a boca");

  const defender = pose({ acao: "defender" });
  assert.ok(defender.ossos.leftArm.x < -0.9 && defender.ossos.rightArm.x < -0.9);
  assert.ok(defender.ossos.leftArm.y > 0 && defender.ossos.rightArm.y < 0, "escudo cruzado");

  const mirar = pose({ acao: "mirar" });
  assert.ok(mirar.ossos.rightArm.x < -1.5 && mirar.ossos.leftArm.x < -1.5);
});

test("hurt tilts the head back and death lays the body sideways", () => {
  const dano = pose({ acao: "levar-dano" });
  assert.ok(dano.ossos.head.x < 0, "cabeça para trás");

  const morte = pose({ acao: "morrer" });
  assert.equal(morte.raiz.rotacao.z, -Math.PI / 2);
  assert.ok(morte.raiz.deslocamento.x < 0);
});

test("the posture survives finite-checking of hostile input", () => {
  const { ossos, quadril, raiz, fase } = pose({
    postura: "nadando",
    velocidade: Number.NaN,
    pitch: Number.POSITIVE_INFINITY,
    fase: Number.NaN,
  });
  assert.equal(fase, 0);
  assert.ok(Number.isFinite(ossos.body.x));
  assert.ok(Number.isFinite(quadril.y));
  assert.ok(Number.isFinite(raiz.rotacao.x));
});

test("clip playback speed is clamped and reaches the adapter", async () => {
  const chamadas = [];
  const adapter = {
    createScene: () => ({}),
    loadModel: async () => ({}),
    attachModel: () => {},
    setSkin: () => {},
    setCape: () => {},
    playClip: (_scene, _model, _clip, options) => {
      chamadas.push(options.speed);
      return true;
    },
    stopClips: () => {},
    applyPose: () => {},
    update: () => {},
    render: () => {},
    resize: () => {},
    disposeModel: () => {},
    disposeScene: () => {},
  };
  const character = createCharacterScene(adapter, {});
  await character.playAnimation("idle", { speed: 10 });
  await character.playAnimation("idle", { speed: 0 });
  await character.playAnimation("idle");
  assert.deepEqual(chamadas, [4, 0.1, 1]);
  character.dispose();
});

test("the Three adapter applies the pose root without stealing the host yaw", async () => {
  class Vec {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(o) { return this.set(o.x, o.y, o.z); }
  }
  class Euler extends Vec {
    set(x, y, z, order) { super.set(x, y, z); this.order = order; return this; }
  }
  class Quat {
    copy(o) { this.source = o; return this; }
    multiply(o) { this.multipliedBy = o; return this; }
    setFromEuler(e) { this.euler = e; return this; }
  }
  class Obj {
    constructor(name = "") {
      this.name = name;
      this.parent = null;
      this.children = [];
      this.position = new Vec();
      this.rotation = new Euler();
      this.quaternion = new Quat();
      this.scale = new Vec(1, 1, 1);
      this.visible = true;
    }
    add(...objs) { for (const o of objs) { o.parent?.remove(o); o.parent = this; this.children.push(o); } }
    remove(...objs) { for (const o of objs) { this.children = this.children.filter((c) => c !== o); if (o.parent === this) o.parent = null; } }
    traverse(v) { v(this); for (const c of this.children) c.traverse(v); }
    getObjectByName(n) {
      if (this.name === n) return this;
      for (const c of this.children) { const m = c.getObjectByName(n); if (m) return m; }
      return undefined;
    }
  }
  class Material { constructor(o = {}) { Object.assign(this, o); } dispose() {} }
  class Mixer {
    clipAction() { return { reset() { return this; }, setLoop() { return this; }, setEffectiveTimeScale() { return this; }, setEffectiveWeight() { return this; }, fadeIn() { return this; }, fadeOut() { return this; }, play() { return this; } }; }
    update() {}
    stopAllAction() {}
    uncacheRoot() {}
  }
  const three = {
    Scene: Obj,
    PerspectiveCamera: class extends Obj {
      constructor() { super("camera"); this.aspect = 1; }
      lookAt() {}
      updateProjectionMatrix() {}
    },
    WebGLRenderer: class {
      setPixelRatio() {}
      setSize() {}
      render() {}
      dispose() {}
    },
    AmbientLight: class extends Obj {},
    DirectionalLight: class extends Obj {},
    MeshLambertMaterial: Material,
    Euler,
    Quaternion: Quat,
    AnimationMixer: Mixer,
    FrontSide: 0,
    LoopRepeat: 2201,
    LoopOnce: 2200,
  };

  const root = new Obj("modelo");
  for (const bone of ["Body", "Head", "Left_Arm", "Right_Arm", "Left_Leg", "Right_Leg"]) {
    root.add(new Obj(bone));
  }
  const adapter = createThreeCharacterAdapter(three, {
    canvas: {},
    loadModel: async () => ({ scene: root, animations: [] }),
  });
  const character = createCharacterScene(adapter, {});
  await character.ready;

  root.rotation.y = 1.2; // yaw é do host
  character.setProceduralMotion({ ...REPOUSO, postura: "deitado" });
  assert.equal(root.rotation.x, 0);
  assert.equal(root.rotation.z, -Math.PI / 2);
  assert.equal(root.rotation.y, 1.2, "o yaw do host sobrevive");
  assert.equal(root.position.x, -1);

  character.setProceduralMotion(null);
  assert.equal(root.rotation.z, 0, "voltar ao repouso desfaz a raiz");
  character.dispose();
});
