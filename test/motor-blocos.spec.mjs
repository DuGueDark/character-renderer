import assert from "node:assert/strict";
import test from "node:test";

import {
  condicaoCasa,
  malharVolume,
  quadsDoElemento,
  resolverBlockstate,
  rotacionarQuads,
  volumeDasRegioes,
} from "../dist/index.js";

const cubo = (textura = "minecraft:block/stone") =>
  quadsDoElemento({
    de: [0, 0, 0],
    ate: [16, 16, 16],
    faces: {
      down: { textura, cullface: "down" },
      up: { textura, cullface: "up" },
      north: { textura, cullface: "north" },
      south: { textura, cullface: "south" },
      west: { textura, cullface: "west" },
      east: { textura, cullface: "east" },
    },
  });

test("condição em texto: vírgula é E, barra é OU", () => {
  const props = { north: "true", south: "false" };
  assert.equal(condicaoCasa("north=true", props), true);
  assert.equal(condicaoCasa("north=true,south=false", props), true);
  assert.equal(condicaoCasa("north=true,south=true", props), false);
  assert.equal(condicaoCasa("east=true|north=true", props), true);
  assert.equal(condicaoCasa(undefined, props), true);
});

test("condição em objeto com AND/OR", () => {
  const props = { a: "1", b: "2" };
  assert.equal(condicaoCasa({ a: "1" }, props), true);
  assert.equal(condicaoCasa({ a: "9" }, props), false);
  assert.equal(condicaoCasa({ OR: [{ a: "9" }, { b: "2" }] }, props), true);
  assert.equal(condicaoCasa({ AND: [{ a: "1" }, { b: "9" }] }, props), false);
});

test("variants: a chave mais específica vence e a vazia é coringa", () => {
  const blockstate = {
    variants: {
      "": { model: "coringa" },
      "facing=north": { model: "norte" },
      "facing=south,half=top": { model: "sul-topo", y: 180 },
    },
  };
  assert.deepEqual(
    resolverBlockstate(blockstate, { facing: "south", half: "top" }).map((v) => v.modelo),
    ["sul-topo"],
  );
  assert.deepEqual(
    resolverBlockstate(blockstate, { facing: "south", half: "bottom" }).map((v) => v.modelo),
    ["coringa"],
  );
  assert.equal(resolverBlockstate(blockstate, { facing: "south", half: "top" })[0].rotacao[1], 180);
});

test("variants sem nenhuma chave que case é um erro claro", () => {
  assert.throws(
    () => resolverBlockstate({ variants: { "facing=north": { model: "x" } } }, { facing: "south" }),
    (erro) => erro.codigo === "VARIANTE_NAO_ENCONTRADA" && /south/.test(erro.message),
  );
});

test("multipart junta TODAS as partes que casam", () => {
  const blockstate = {
    multipart: [
      { apply: { model: "poste" } },
      { when: { north: "true" }, apply: { model: "lado-norte" } },
      { when: "south=true", apply: { model: "lado-sul" } },
    ],
  };
  const modelos = resolverBlockstate(blockstate, { north: "true", south: "true" }).map((v) => v.modelo);
  assert.deepEqual(modelos, ["poste", "lado-norte", "lado-sul"]);
});

test("variante com peso é sorteada pelo aleatório do host", () => {
  const blockstate = {
    variants: {
      "": [
        { model: "a", weight: 1 },
        { model: "b", weight: 9 },
      ],
    },
  };
  assert.equal(resolverBlockstate(blockstate, {}, () => 0.05)[0].modelo, "a");
  assert.equal(resolverBlockstate(blockstate, {}, () => 0.95)[0].modelo, "b");
});

test("girar uma variante gira os cantos em volta do centro do bloco", () => {
  const quads = rotacionarQuads(cubo(), [0, 90, 0], false);
  const norte = quads.find((quad) => quad.face === "north");
  // (16,8,0) relativo ao centro (8,8,-8) gira para (-8,8,8)? Medido pela conta:
  // x' = x·cos + z·sin = 8·0 + (−8)·1 = −8 · z' = −x·sin + z·cos = −8·1 + −8·0 = −8.
  const canto = norte.cantos[0];
  assert.ok(Math.abs(canto[0]) < 1e-9 && Math.abs(canto[1] - 16) < 1e-9 && Math.abs(canto[2]) < 1e-9, JSON.stringify(canto));
  assert.deepEqual(norte.normal, [-1, 0, 0], "a normal norte vira oeste a 90°");
});

test("uvlock gira as UVs junto com o giro em Y", () => {
  const base = quadsDoElemento({
    de: [0, 0, 0], ate: [16, 16, 16],
    faces: { north: { textura: "a", uv: [0, 0, 4, 8] } },
  });
  const [semLock] = rotacionarQuads(base, [0, 90, 0], false);
  const [comLock] = rotacionarQuads(base, [0, 90, 0], true);
  assert.deepEqual(semLock.uv, base[0].uv);
  assert.deepEqual(comLock.uv, [base[0].uv[1], base[0].uv[2], base[0].uv[3], base[0].uv[0]]);
});

test("as regiões viram um volume com tamanho derivado", () => {
  const volume = volumeDasRegioes(
    [
      { tipo: "camada", y: 0, ate: 0, bloco: 1, de: [0, 0], ate2: [1, 1] },
      { tipo: "caixas", blocos: [[1, 2, 1, 2]] },
    ],
    ["minecraft:air", "minecraft:stone", "minecraft:grass_block"],
  );
  assert.deepEqual(volume.tamanho, [2, 3, 2]);
  assert.equal(volume.dados[0], 1);
  assert.equal(volume.dados[1 + 1 * 2 + 2 * 2 * 2], 2);
});

test("o mesher corta as faces internas e agrupa por textura", () => {
  const volume = volumeDasRegioes(
    [{ tipo: "camada", y: 0, ate: 0, bloco: 1, de: [0, 0], ate2: [1, 0] }],
    ["minecraft:air", "minecraft:stone"],
  );
  const malha = malharVolume(volume, () => cubo());
  assert.equal(malha.totalDeQuads, 10, "6 + 6 menos as 2 faces coladas");
  assert.equal(malha.facesCortadas, 2);
  assert.equal(malha.porTextura["minecraft:block/stone"].indices.length, 10 * 6);
  // A posição do primeiro canto é bloco + canto/16.
  const posicoes = malha.porTextura["minecraft:block/stone"].posicoes;
  assert.equal(posicoes[0] % 1, 0, "o primeiro canto do bloco 0 começa inteiro");
});

test("um bloco sozinho mantém as 6 faces, mesmo na borda", () => {
  const volume = volumeDasRegioes(
    [{ tipo: "caixas", blocos: [[0, 0, 0, 1]] }],
    ["minecraft:air", "minecraft:stone"],
  );
  const malha = malharVolume(volume, () => cubo());
  assert.equal(malha.totalDeQuads, 6);
  assert.equal(malha.facesCortadas, 0);
});
