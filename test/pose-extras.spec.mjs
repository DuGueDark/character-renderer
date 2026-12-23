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
  const invalida = pose({ postura: "pulando", acao: "dancar" });
  assert.equal(invalida.postura, "em-pe");
  assert.equal(invalida.acao, "nenhuma");
});

test("swimming alternates the crawl strokes and kicks the legs", () => {
  // A braçada agora é a do skinview3d: ela avança com o TEMPO (`t`), não com a
  // fase do passo — o ciclo deles é um relógio próprio (período 1.3 s).
  const a = pose({ postura: "nadando", t: 0.1 });
  const b = pose({ postura: "nadando", t: 0.45 });
  assert.equal(a.postura, "nadando");
  assert.ok(a.raiz.rotacao.x < 0, "o corpo vai para a horizontal");
  assert.ok(a.raiz.deslocamento.z > 0, "o corpo é centrado na câmera");
  assert.notEqual(a.ossos.leftArm.z, b.ossos.leftArm.z, "a braçada avança com o tempo");
  const c = pose({ postura: "nadando", t: 0.1 });
  const d = pose({ postura: "nadando", t: 0.2 });
  assert.ok(c.ossos.leftLeg.x !== d.ossos.leftLeg.x, "as pernas batem");
  assert.ok(Math.sign(c.ossos.leftLeg.x) !== Math.sign(c.ossos.rightLeg.x), "em oposição");
});

test("climbing swings the limbs like the vanilla walk (ladder has no pose)", () => {
  // O HumanoidModel não tem pose de escada: o vanilla deixa o modelo na
  // animação de PASSO. Braço para CIMA (x ≈ π) era leitura humana.
  const a = pose({ postura: "escalando", fase: 0 });
  const b = pose({ postura: "escalando", fase: Math.PI / 0.6662 });
  const dBraco = Math.abs(a.ossos.leftArm.x - b.ossos.leftArm.x);
  assert.ok(dBraco > 1.8, `braço deve alternar, medido ${dBraco.toFixed(2)}`);
  const dPerna = Math.abs(a.ossos.leftLeg.x - b.ossos.leftLeg.x);
  assert.ok(dPerna > 1.8, `perna deve alternar, medido ${dPerna.toFixed(2)}`);
  // Nunca acima da cabeça (x ≈ π levaria o braço ao topo).
  for (const ossos of [a.ossos, b.ossos]) {
    assert.ok(ossos.leftArm.x < 1.6, "braço esquerdo não vai para cima");
    assert.ok(ossos.rightArm.x < 1.6, "braço direito não vai para cima");
  }
  // Contralateral: quando o esquerdo avança, o direito recua.
  assert.ok(Math.sign(a.ossos.leftLeg.x) !== Math.sign(a.ossos.rightLeg.x));
});

test("sitting bends the legs forward and lowers the hip", () => {
  const { ossos, quadril } = pose({ postura: "sentado" });
  assert.ok(ossos.leftLeg.x > 1);
  assert.ok(ossos.rightLeg.x > 1);
  // ADAPTAÇÃO (o vanilla não tem sentado): coxas para a FRENTE, mas RETAS
  // lado a lado — a abertura em V larga lia como "pernas de aeróbico".
  assert.ok(Math.abs(ossos.leftLeg.y) < 0.2 && Math.abs(ossos.rightLeg.y) < 0.2, "alinhadas");
  assert.ok(Math.abs(ossos.leftLeg.z) < 0.15 && Math.abs(ossos.rightLeg.z) < 0.15, "sem V");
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
  const { raiz, ossos } = pose({ postura: "deitado" });
  assert.equal(raiz.rotacao.z, -Math.PI / 2);
  assert.ok(raiz.deslocamento.x < 0, "o corpo sai do pivô dos pés");
  assert.ok(raiz.deslocamento.y > 0, "o corpo fica acima do chão");
  // Membros RETOS: o deitado é só o giro da raiz (os miúdos liam como
  // "cadáver se contorcendo" no print). Braços aceitam só o bob do vanilla
  // (AnimationUtils.bobModelPart: ±0.05, vale para TODAS as poses).
  for (const nome of ["head", "body", "leftLeg", "rightLeg"]) {
    const { x, y, z } = ossos[nome];
    assert.equal(x, 0, `${nome}.x`);
    assert.equal(y, 0, `${nome}.y`);
    assert.equal(z, 0, `${nome}.z`);
  }
  for (const nome of ["leftArm", "rightArm"]) {
    const { x, y, z } = ossos[nome];
    assert.equal(y, 0, `${nome}.y`);
    assert.ok(Math.abs(x) <= 0.06, `${nome}.x só o bob do vanilla, medido ${x}`);
    assert.ok(Math.abs(z) <= 0.06, `${nome}.z só o bob do vanilla, medido ${z}`);
  }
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

test("hurt keeps the vanilla walk and death lays the body sideways", () => {
  // O vanilla NÃO tem pose de "levar-dano" para o jogador (o flash vermelho
  // é do renderer do host): a ação cai na caminhada normal.
  const dano = pose({ acao: "levar-dano" });
  const emPe = pose({ acao: "nenhuma" });
  assert.deepEqual(dano.ossos, emPe.ossos, "dano não muda os ossos");
  assert.equal(dano.raiz.rotacao.z, 0);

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

test("flight hovers off the ground, sweeps the arms out and trails the legs", () => {
  const voando = pose({ postura: "voando", velocidade: 3, pitch: 0.15 });
  assert.ok(voando.quadril.y > 0, "o voo sobe do chão");
  assert.ok(voando.ossos.body.x > 0, "o tronco inclina para a frente");
  assert.ok(voando.ossos.leftArm.z < 0 && voando.ossos.rightArm.z > 0, "os braços abrem");
  assert.ok(voando.ossos.leftLeg.x < 0 && voando.ossos.rightLeg.x < 0, "as pernas vão atrás");

  // O flag medido (voo criativo) dá a MESMA pose quando a postura é o padrão.
  const peloFlag = pose({ voandoCriativo: true, velocidade: 3, pitch: 0.15 });
  assert.deepEqual(peloFlag.ossos, voando.ossos);
  assert.deepEqual(peloFlag.quadril, voando.quadril);

  // Uma postura explícita (sentado) vence o flag.
  const sentado = pose({ voandoCriativo: true, postura: "sentado" });
  assert.equal(sentado.postura, "sentado");
});

test("flight is continuous: no jump between neighbouring frames", () => {
  let maiorSalto = 0;
  for (let t = 0; t < 6; t += 0.05) {
    const a = pose({ postura: "voando", t, velocidade: 2.5 });
    const b = pose({ postura: "voando", t: t + 0.01, velocidade: 2.5 });
    for (const eixo of ["x", "y", "z"]) {
      for (const osso of ["body", "head", "leftArm", "rightArm", "leftLeg", "rightLeg"]) {
        maiorSalto = Math.max(maiorSalto, Math.abs(b.ossos[osso][eixo] - a.ossos[osso][eixo]));
      }
    }
  }
  assert.ok(maiorSalto < 0.01, `salto entre quadros vizinhos: ${maiorSalto}`);
});

test("the elytra glide wins over the flight posture", () => {
  const planando = pose({ postura: "voando", planando: true, pitch: 0 });
  assert.ok(Math.abs(planando.raiz.rotacao.x + Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(planando.quadril.y) < 1e-12, "a elitra não flutua sobre o chão");
});

test("suavizarPose blends towards the target, keeps telemetry and converges", async () => {
  const { suavizarPose, POSE_BLEND_DAMP } = await import("../dist/animation/vanilla.js");
  const emPe = pose({});
  const deitado = pose({ postura: "deitado" });
  const primeiro = suavizarPose(emPe, deitado, POSE_BLEND_DAMP, 1 / 60);
  assert.equal(primeiro.postura, "deitado", "a telemetria vem do alvo");
  assert.ok(primeiro.raiz.rotacao.z < 0 && primeiro.raiz.rotacao.z > -Math.PI / 2);
  let atual = primeiro;
  for (let i = 0; i < 120; i += 1) atual = suavizarPose(atual, deitado, POSE_BLEND_DAMP, 1 / 60);
  assert.ok(Math.abs(atual.raiz.rotacao.z + Math.PI / 2) < 0.01, "converge");
  assert.ok(Math.abs(atual.ossos.leftLeg.x - deitado.ossos.leftLeg.x) < 0.01);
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
  /*
   * A troca de postura é SUAVIZADA: o primeiro passo não pode pular direto
   * para a pose deitada (era um corte seco no meio do quadro). Ele anda uma
   * fração e converge em ~0,3s de quadros.
   */
  assert.ok(root.rotation.z > -Math.PI / 2 && root.rotation.z < 0, "o 1º passo não salta");
  for (let i = 0; i < 90; i += 1) character.update(1 / 60);
  assert.ok(Math.abs(root.rotation.x) < 0.01, "a raiz deitada não usa X");
  assert.ok(Math.abs(root.rotation.z + Math.PI / 2) < 0.01, "converge para -90°");
  assert.equal(root.rotation.y, 1.2, "o yaw do host sobrevive");
  assert.ok(Math.abs(root.position.x + 1) < 0.01);

  character.setProceduralMotion(null);
  assert.equal(root.rotation.z, 0, "voltar ao repouso desfaz a raiz");
  character.dispose();
});
