import assert from "node:assert/strict";
import test from "node:test";

import * as THREE from "three";

import {
  camadaDeAcenar,
  camadaDeAgachar,
  camadaDeNadar,
  camadaDeVoar,
  camadaDoPasso,
  computarPoseDoPersonagem,
  eulerZyxDeQuat,
  quatDeEulerZyx,
} from "../dist/index.js";

const perto = (real, alvo, tolerancia, rotulo) =>
  assert.ok(Math.abs(real - alvo) <= tolerancia, `${rotulo}: ${real} != ${alvo}`);

test("a conversão de quatérnio bate com o Three.js (ordem ZYX do adaptador)", () => {
  // Uma amostra determinística, com ângulos fora do primeiro quadrante.
  const amostras = [
    { x: 0, y: 0, z: 0 },
    { x: Math.PI, y: Math.PI, z: Math.PI },
    { x: Math.PI / 2, y: Math.PI, z: 5.012389 },
    { x: -3.1, y: 0.4, z: -1.2 },
    { x: 0.7, y: -2.9, z: 4.4 },
  ];
  for (const angulo of amostras) {
    const meu = quatDeEulerZyx(angulo);
    const tres = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(angulo.x, angulo.y, angulo.z, "ZYX"),
    );
    perto(meu.x, tres.x, 1e-9, "q.x");
    perto(meu.y, tres.y, 1e-9, "q.y");
    perto(meu.z, tres.z, 1e-9, "q.z");
    perto(meu.w, tres.w, 1e-9, "q.w");

    const volta = eulerZyxDeQuat(meu);
    const tresEuler = new THREE.Euler().setFromQuaternion(tres, "ZYX");
    perto(volta.x, tresEuler.x, 1e-9, "e.x");
    perto(volta.y, tresEuler.y, 1e-9, "e.y");
    perto(volta.z, tresEuler.z, 1e-9, "e.z");
  }
});

test("o passo mescla caminhada e corrida pelas amplitudes do skinview3d", () => {
  const t = Math.PI / 2; // sin = 1, cos = 0
  const andando = camadaDoPasso(t, 0, 1);
  perto(andando.ossos.leftLeg.x, 0.5, 1e-9, "perna da caminhada");
  perto(andando.ossos.leftArm.x, -0.5, 1e-9, "braço contralateral");
  perto(andando.ossos.rightLeg.x, -0.5, 1e-9, "perna oposta");
  perto(andando.ossos.leftArm.z, Math.PI * 0.02, 1e-9, "splay da caminhada");

  const correndo = camadaDoPasso(t, 1, 1);
  perto(correndo.ossos.leftLeg.x, 1.3, 1e-9, "perna da corrida");
  perto(correndo.ossos.leftArm.x, -1.5, 1e-9, "braço da corrida");
  perto(correndo.ossos.leftArm.z, Math.PI * 0.1, 1e-9, "splay da corrida");
  assert.equal(correndo.ossos.head.x, 0, "correndo não balança a cabeça");
  assert.ok(Math.abs(andando.ossos.head.y) > 0, "andando balança");

  // Parado: pernas paradas, braços com o micro-balanço do Idle.
  const paradoA = camadaDoPasso(0, 0, 0);
  const paradoB = camadaDoPasso(1, 0, 0);
  assert.equal(paradoA.ossos.leftLeg.x, 0);
  assert.notEqual(paradoA.ossos.leftArm.z, paradoB.ossos.leftArm.z);

  // O pulo da corrida só sobe (nunca afunda abaixo do chão).
  for (let fase = 0; fase < 7; fase += 0.1) {
    assert.ok(camadaDoPasso(fase, 1, 1).quadril.y >= 0);
  }
});

test("o agachar do skinview3d assenta o corpo para baixo e para trás", () => {
  const camada = camadaDeAgachar();
  perto(camada.ossos.body.x, 0.4537860552, 1e-12, "inclinação do tronco");
  perto(camada.deslocamentos.body.y, -2.103677462, 1e-12, "o corpo desce");
  perto(camada.deslocamentos.body.z, -2.1244129377, 1e-12, "o corpo recua");
  // A cabeça é filha do corpo no GLB: o local é a diferença, e a soma é o
  // deslocamento absoluto deles (-3.618…).
  perto(
    camada.deslocamentos.body.y + camada.deslocamentos.head.y,
    -3.618325234674,
    1e-9,
    "a cabeça desce mais que o corpo",
  );
  perto(camada.ossos.leftArm.z, 0.1, 1e-12, "braço esquerdo");
  perto(camada.ossos.rightArm.z, -0.1, 1e-12, "braço direito");
});

test("o voo de elitra abre os braços com o sinal medido no rig", () => {
  const camada = camadaDeVoar(1);
  perto(camada.ossos.leftArm.z, -Math.PI / 4, 1e-9, "esquerdo abre com z negativo");
  perto(camada.ossos.rightArm.z, Math.PI / 4, 1e-9, "direito abre com z positivo");
  const meia = camadaDeVoar(0.5);
  perto(meia.ossos.leftArm.z, -Math.PI / 8, 1e-9, "a abertura escala");
  // E a pose de elitra inteira carrega a abertura.
  const planando = computarPoseDoPersonagem({
    t: 1,
    velocidade: 0,
    pitch: 0,
    headYaw: 0,
    bodyYaw: 0,
    yawReferencia: 0,
    planando: true,
  });
  assert.ok(planando.ossos.leftArm.z < -0.5, `medido ${planando.ossos.leftArm.z}`);
});

test("a natação do skinview3d começa no quadro deles e é contínua", () => {
  // Quadro 0 deles: braço esquerdo para CIMA. Em Euler, o membro (-Y) tem que
  // apontar para +Y no mundo.
  const inicio = camadaDeNadar(0).ossos.leftArm;
  const q = quatDeEulerZyx(inicio);
  // O vetor (0,-1,0) girado pelo quatérnio: a coluna 2 da matriz, negada.
  const v = {
    x: -2 * (q.x * q.y - q.w * q.z),
    y: -(1 - 2 * (q.x * q.x + q.z * q.z)),
    z: -2 * (q.y * q.z - q.w * q.x),
  };
  assert.ok(v.y > 0.9, `o braço aponta para cima: (${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`);

  // Contínua: nenhum salto de ORIENTAÇÃO entre quadros vizinhos num ciclo
  // inteiro (o Euler pode trocar de ramo em ±π; o quatérnio não mente).
  let maiorSalto = 0;
  let anterior = quatDeEulerZyx(camadaDeNadar(0).ossos.leftArm);
  for (let t = 0.01; t < 2.6; t += 0.01) {
    const atual = quatDeEulerZyx(camadaDeNadar(t).ossos.leftArm);
    const ponto = Math.abs(
      atual.x * anterior.x + atual.y * anterior.y + atual.z * anterior.z + atual.w * anterior.w,
    );
    maiorSalto = Math.max(maiorSalto, 1 - Math.min(1, ponto));
    anterior = atual;
  }
  assert.ok(maiorSalto < 0.01, `salto de orientação entre quadros: ${maiorSalto.toFixed(4)}`);

  // As pernas batem em oposição.
  const pernas = camadaDeNadar(0.3).ossos;
  assert.ok(Math.sign(pernas.leftLeg.x) !== Math.sign(pernas.rightLeg.x));
});

test("o acenar levanta o braço e oscila", () => {
  const a = camadaDeAcenar(0);
  perto(a.ossos.leftArm.x, -Math.PI, 1e-9, "braço no alto");
  const b = camadaDeAcenar(Math.PI / 8);
  assert.notEqual(a.ossos.leftArm.z, b.ossos.leftArm.z, "a mão oscila");
  const pelaAcao = computarPoseDoPersonagem({
    t: 1,
    velocidade: 0,
    pitch: 0,
    headYaw: 0,
    bodyYaw: 0,
    yawReferencia: 0,
    acao: "acenar",
  });
  assert.equal(pelaAcao.acao, "acenar");
  assert.ok(pelaAcao.ossos.leftArm.x < -2.5, "o braço entra na pose");
});
