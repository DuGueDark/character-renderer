import assert from "node:assert/strict";
import test from "node:test";

import {
  TocadorDeAnimacoes,
  amostrarAnimacao,
  aplicarQuadroNaPose,
  computarPoseDoPersonagem,
  eventosEntre,
  lerAnimacao,
} from "../dist/index.js";

const animacao = (extra = {}) =>
  lerAnimacao({
    format: "dzbot.animation",
    version: 1,
    id: "teste",
    loop: true,
    canais: {
      leftArm: {
        rotacao: [
          { t: 0, x: 0 },
          { t: 1, x: 2 },
          { t: 2, x: 0, easing: "step" },
          { t: 3, x: 4 },
        ],
      },
    },
    eventos: [
      { t: 0, nome: "inicio" },
      { t: 1.5, nome: "meio" },
    ],
    ...extra,
  });

test("a animação é lida com as chaves ordenadas e a duração derivada", () => {
  const lida = animacao();
  assert.equal(lida.id, "teste");
  assert.equal(lida.loop, true);
  assert.equal(lida.duracao, 3);
  assert.deepEqual(
    lida.canais.leftArm.rotacao.map((chave) => chave.t),
    [0, 1, 2, 3],
  );
});

test("amostrar interpola linearmente entre chaves", () => {
  const lida = animacao();
  assert.equal(amostrarAnimacao(lida, 0).ossos.leftArm.x, 0);
  assert.equal(amostrarAnimacao(lida, 0.5).ossos.leftArm.x, 1);
  assert.equal(amostrarAnimacao(lida, 1).ossos.leftArm.x, 2);
});

test("o easing 'step' segura o valor da chave anterior", () => {
  const lida = animacao({ loop: false });
  // De t=2 a t=3 a chave de partida é a t=2 (easing step): fica em 0 até o fim.
  assert.equal(amostrarAnimacao(lida, 2.5).ossos.leftArm.x, 0);
  assert.equal(amostrarAnimacao(lida, 3).ossos.leftArm.x, 4);
});

test("com loop o tempo dá a volta (e o negativo também)", () => {
  const lida = animacao();
  assert.equal(amostrarAnimacao(lida, 3.5).ossos.leftArm.x, 1);
  // −1 volta para o tempo 2, que é a chave x = 0.
  assert.equal(amostrarAnimacao(lida, -1).ossos.leftArm.x, 0);
});

test("sem loop o tempo é preso nas pontas", () => {
  const lida = animacao({ loop: false });
  assert.equal(amostrarAnimacao(lida, -5).ossos.leftArm.x, 0);
  assert.equal(amostrarAnimacao(lida, 99).ossos.leftArm.x, 4);
});

test("os eventos disparam na passagem certa, inclusive na emenda do loop", () => {
  const lida = animacao();
  assert.deepEqual(eventosEntre(lida, 0, 1), ["inicio"]);
  assert.deepEqual(eventosEntre(lida, 1, 2), ["meio"]);
  // De 2.5 a 4 dá a volta em 3: o "inicio" do ciclo seguinte entra.
  assert.deepEqual(eventosEntre(lida, 2.5, 4), ["inicio"]);
  // Sem passagem de tempo, nada dispara.
  assert.deepEqual(eventosEntre(lida, 1.5, 1.5), []);
});

test("o tocador compõe camadas com modos diferentes", () => {
  const tocador = new TocadorDeAnimacoes();
  const base = lerAnimacao({
    format: "dzbot.animation",
    version: 1,
    id: "base",
    canais: { leftArm: { rotacao: [{ t: 0, x: 1 }, { t: 1, x: 1 }] } },
  });
  const extra = lerAnimacao({
    format: "dzbot.animation",
    version: 1,
    id: "extra",
    canais: { leftArm: { rotacao: [{ t: 0, x: 2 }, { t: 1, x: 2 }] } },
  });

  tocador.tocar(base, { modo: "substituir" });
  assert.equal(tocador.avancar(0.5).ossos.leftArm.x, 1);

  const id = tocador.tocar(extra, { modo: "somar" });
  assert.equal(tocador.avancar(0.1).ossos.leftArm.x, 3);

  tocador.parar(id);
  assert.equal(tocador.quantidade, 1);
  assert.equal(tocador.avancar(0.1).ossos.leftArm.x, 1);
});

test("o tocador mistura por peso", () => {
  const tocador = new TocadorDeAnimacoes();
  const a = lerAnimacao({
    format: "dzbot.animation", version: 1, id: "a",
    canais: { rightArm: { rotacao: [{ t: 0, x: 0 }, { t: 1, x: 0 }] } },
  });
  const b = lerAnimacao({
    format: "dzbot.animation", version: 1, id: "b",
    canais: { rightArm: { rotacao: [{ t: 0, x: 10 }, { t: 1, x: 10 }] } },
  });
  tocador.tocar(a, { modo: "substituir" });
  tocador.tocar(b, { modo: "misturar", peso: 0.25 });
  assert.equal(tocador.avancar(0.5).ossos.rightArm.x, 2.5);
});

test("o tocador entrega os eventos de cada camada", () => {
  const tocador = new TocadorDeAnimacoes();
  const lida = animacao();
  const id = tocador.tocar(lida);
  const quadro = tocador.avancar(1.6);
  assert.deepEqual(
    quadro.eventos.map((evento) => evento.nome),
    ["inicio", "meio"],
  );
  assert.equal(quadro.eventos[0].camada, id);
});

test("aplicar na pose soma (ou substitui) só os ossos da animação", () => {
  const pose = computarPoseDoPersonagem({
    t: 1, velocidade: 0, pitch: 0, headYaw: 0, bodyYaw: 0, yawReferencia: 0,
  });
  const quadro = { ossos: { leftArm: { x: 0.5, y: 0, z: 0 } }, posicoes: { head: { x: 0, y: 2, z: 0 } } };
  const somada = aplicarQuadroNaPose(pose, quadro, "somar");
  assert.ok(Math.abs(somada.ossos.leftArm.x - (pose.ossos.leftArm.x + 0.5)) < 1e-9);
  assert.equal(somada.ossos.rightArm.x, pose.ossos.rightArm.x);
  assert.equal(somada.deslocamentos.head.y, 2);
  const trocada = aplicarQuadroNaPose(pose, quadro, "substituir");
  assert.equal(trocada.ossos.leftArm.x, 0.5);
});

test("a amostragem é contínua no ciclo inteiro", () => {
  const lida = animacao();
  let anterior = amostrarAnimacao(lida, 0).ossos.leftArm.x;
  let maiorSalto = 0;
  for (let t = 0.02; t <= 3; t += 0.02) {
    const atual = amostrarAnimacao(lida, t).ossos.leftArm.x;
    maiorSalto = Math.max(maiorSalto, Math.abs(atual - anterior));
    anterior = atual;
  }
  assert.ok(maiorSalto < 0.2, `salto ${maiorSalto}`);
});
