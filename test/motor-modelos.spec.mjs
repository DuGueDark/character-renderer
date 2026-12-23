import assert from "node:assert/strict";
import test from "node:test";

import {
  ErroDoMotor,
  caixaDoModelo,
  extrudarTextura,
  lerBbmodel,
  pontoDeEmpunhadura,
  quadsDoElemento,
  quadsDoModelo,
  resolverModelo,
  resolverTextura,
  rotacionarPonto,
} from "../dist/index.js";

const todasAsFaces = (textura = "#all") => ({
  down: { textura },
  up: { textura },
  north: { textura },
  south: { textura },
  west: { textura },
  east: { textura },
});

test("uma caixa cheia vira 6 quads com a normal de cada lado", () => {
  const quads = quadsDoElemento({
    de: [0, 0, 0],
    ate: [16, 16, 16],
    faces: todasAsFaces(),
  });
  assert.equal(quads.length, 6);
  const norte = quads.find((quad) => quad.face === "north");
  assert.deepEqual(norte.normal, [0, 0, -1]);
  // Anti-horário visto de fora: topo-esquerda começa em (x1, y1).
  assert.deepEqual(norte.cantos[0], [16, 16, 0]);
  assert.deepEqual(norte.cantos[2], [0, 0, 0]);
  const cima = quads.find((quad) => quad.face === "up");
  assert.deepEqual(cima.normal, [0, 1, 0]);
});

test("a UV é esticada sobre a face e segue a ordem dos cantos", () => {
  const [quad] = quadsDoElemento({
    de: [0, 0, 0],
    ate: [8, 8, 8],
    faces: { north: { textura: "a", uv: [0, 2, 6, 10] } },
  });
  assert.deepEqual(quad.uv, [
    [0, 2],
    [0, 10],
    [6, 10],
    [6, 2],
  ]);
});

test("a rotação da chave gira as UVs em passos de 90", () => {
  const [semGiro] = quadsDoElemento({
    de: [0, 0, 0], ate: [8, 8, 8],
    faces: { north: { textura: "a", uv: [0, 0, 4, 8] } },
  });
  const [girado] = quadsDoElemento({
    de: [0, 0, 0], ate: [8, 8, 8],
    faces: { north: { textura: "a", uv: [0, 0, 4, 8], rotacao: 90 } },
  });
  assert.deepEqual(girado.uv, [semGiro.uv.at(-1), ...semGiro.uv.slice(0, 3)]);
});

test("a origem e a rotação do elemento giram os cantos", () => {
  const [quad] = quadsDoElemento({
    de: [0, 0, 0],
    ate: [16, 16, 16],
    origem: [8, 8, 8],
    rotacao: [0, 90, 0],
    faces: { north: { textura: "a" } },
  });
  // O canto (16,16,0) girado 90° em Y em volta de (8,8,8) vira (0,16,0).
  const canto = quad.cantos[0];
  assert.ok(Math.abs(canto[0]) < 1e-9, `x ${canto[0]}`);
  assert.ok(Math.abs(canto[1] - 16) < 1e-9);
  assert.ok(Math.abs(canto[2]) < 1e-9, `z ${canto[2]}`);
});

test("rotacionarPonto: 90° em Y leva +X para -Z", () => {
  const [x, y, z] = rotacionarPonto([1, 0, 0], [0, 0, 0], [0, 90, 0]);
  assert.ok(Math.abs(x) < 1e-9 && y === 0 && Math.abs(z + 1) < 1e-9);
});

const bbmodel = () => ({
  name: "chapeu",
  resolution: { width: 32, height: 32 },
  elements: [
    {
      uuid: "a",
      name: "cubo",
      from: [4, 8, 4],
      to: [12, 16, 12],
      origin: [8, 8, 8],
      rotation: [0, 0, 0],
      faces: { north: { uv: [0, 0, 8, 8], texture: 0 } },
    },
  ],
  outliner: ["a"],
  textures: [{ name: "pele", source: "data:image/png;base64,xx" }],
});

test("o .bbmodel vira caixas com texturas por índice", () => {
  const modelo = lerBbmodel(bbmodel(), "chapeu");
  assert.equal(modelo.nome, "chapeu");
  assert.deepEqual(modelo.resolucao, { largura: 32, altura: 32 });
  assert.equal(modelo.elementos.length, 1);
  assert.deepEqual(modelo.elementos[0].de, [4, 8, 4]);
  assert.equal(modelo.elementos[0].faces.north.textura, 0);
  assert.equal(modelo.texturas[0].origem, "data:image/png;base64,xx");
});

test("a rotação de um grupo do outliner gira os filhos", () => {
  const json = bbmodel();
  json.outliner = [{ name: "grupo", origin: [0, 0, 0], rotation: [0, 90, 0], children: ["a"] }];
  const modelo = lerBbmodel(json, "chapeu");
  const quase = (real, alvo) => assert.ok(Math.abs(real - alvo) < 1e-9, `${real} != ${alvo}`);
  const [de, ate] = [modelo.elementos[0].de, modelo.elementos[0].ate];
  [4, 8, -12].forEach((valor, eixo) => quase(de[eixo], valor));
  [12, 16, -4].forEach((valor, eixo) => quase(ate[eixo], valor));
});

test("um .bbmodel inválido diz o que falta", () => {
  const json = bbmodel();
  delete json.elements[0].from;
  assert.throws(
    () => lerBbmodel(json, "chapeu"),
    (erro) => erro.codigo === "TIPO_INVALIDO" && /from/.test(erro.message),
  );
});

test("a cadeia de parent mescla texturas e display (o filho vence)", () => {
  const modelos = {
    "minecraft:item/generated": {
      textures: { layer0: "item/base", particula: "item/base" },
      display: { gui: { rotation: [0, 0, 0], scale: [1, 1, 1] } },
    },
    "minecraft:item/sword": {
      parent: "item/generated",
      textures: { layer0: "item/sword" },
      display: { gui: { rotation: [0, 45, 0] } },
    },
  };
  const resolvido = resolverModelo("minecraft:item/sword", modelos);
  assert.equal(resolvido.texturas.layer0, "item/sword");
  assert.equal(resolvido.texturas.particula, "item/base");
  assert.deepEqual(resolvido.display.gui.rotacao, [0, 45, 0]);
  assert.deepEqual(resolvido.display.gui.escala, [1, 1, 1]);
  assert.equal(resolvido.plano, true);
});

test("um parent embutido do jogo que não está no catálogo não é erro", () => {
  const resolvido = resolverModelo("item/x", {
    "minecraft:item/x": { parent: "item/handheld", textures: { layer0: "item/x" } },
  });
  assert.equal(resolvido.id, "minecraft:item/x");
  assert.equal(resolvido.texturas.layer0, "item/x");
});

test("um ciclo de parent é recusado nomeando o ciclo", () => {
  assert.throws(
    () =>
      resolverModelo("a", {
        "minecraft:a": { parent: "b" },
        "minecraft:b": { parent: "a" },
      }),
    (erro) => erro.codigo === "CICLO_DE_PARENT" && /minecraft:a/.test(erro.message),
  );
});

test("um modelo inexistente é um erro claro", () => {
  assert.throws(
    () => resolverModelo("nada", {}),
    (erro) => erro.codigo === "MODELO_NAO_ENCONTRADO",
  );
});

test("a textura é resolvida pela indireção #chave", () => {
  const resolvido = resolverModelo("item/x", {
    "minecraft:item/x": { textures: { layer0: "#outra", outra: "item/final" } },
  });
  assert.equal(resolverTextura(resolvido, "#layer0"), "minecraft:item/final");
  assert.equal(resolverTextura(resolvido, "#nada"), null);
});

test("a textura em objeto do 26.x vira o caminho do sprite", () => {
  const resolvido = resolverModelo("block/glass", {
    "minecraft:block/glass": {
      textures: { all: { sprite: "minecraft:block/glass", force_translucent: true } },
      elements: [
        {
          from: [0, 0, 0],
          to: [16, 16, 16],
          faces: { up: { texture: "#all" } },
        },
      ],
    },
  });
  assert.equal(resolvido.texturas.all, "minecraft:block/glass");
  assert.equal(resolverTextura(resolvido, "#all"), "minecraft:block/glass");
  assert.equal(quadsDoModelo(resolvido).length, 1);
});

test("uma textura sem sprite é ausência, não exceção", () => {
  const resolvido = resolverModelo("x", { "minecraft:x": { textures: { a: { estranho: true } } } });
  assert.equal(resolverTextura(resolvido, "#a"), null);
});

test("os elementos do modelo viram quads", () => {
  const resolvido = resolverModelo("bloco/x", {
    "minecraft:bloco/x": {
      textures: { all: "block/x" },
      elements: [
        { from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: "#all", uv: [0, 0, 16, 16] } } },
      ],
    },
  });
  assert.equal(resolvido.plano, false);
  assert.equal(quadsDoModelo(resolvido).length, 1);
});

const sprite = () => resolverModelo("item/x", { "minecraft:item/x": { textures: { layer0: "item/x" } } });
// Máscara 4x4 com um desenho 2x2 em (1,1) (y do topo).
const mascara = {
  largura: 4,
  altura: 4,
  opaco: (x, y) => x >= 1 && x <= 2 && y >= 1 && y <= 2,
};

test("a caixa do modelo com elementos é a união dos cantos", () => {
  const modelo = resolverModelo("bloco/x", {
    "minecraft:bloco/x": {
      textures: { all: "block/x" },
      elements: [
        {
          from: [4, 2, 4],
          to: [12, 10, 12],
          faces: Object.fromEntries(
            ["down", "up", "north", "south", "west", "east"].map((face) => [face, { texture: "#all" }]),
          ),
        },
      ],
    },
  });
  assert.deepEqual(caixaDoModelo(modelo), { min: [4, 2, 4], max: [12, 10, 12] });
});

test("a caixa do sprite sai da máscara (a área desenhada, não a imagem)", () => {
  assert.deepEqual(caixaDoModelo(sprite(), mascara), { min: [1, 1, -0.5], max: [3, 3, 0.5] });
  assert.deepEqual(caixaDoModelo(sprite()), { min: [0, 0, -0.5], max: [16, 16, 0.5] });
});

test("a empunhadura de uma ferramenta é a base do desenho", () => {
  const { ponto } = pontoDeEmpunhadura("diamond_sword", sprite(), mascara);
  assert.deepEqual(ponto, [2, 1, 0]);
  const machado = pontoDeEmpunhadura("minecraft:item/iron_axe", sprite(), mascara);
  assert.deepEqual(machado.ponto, [2, 1, 0]);
});

test("o que se segura pelo meio ancora no centro", () => {
  const arco = pontoDeEmpunhadura("bow", sprite(), mascara);
  assert.deepEqual(arco.ponto, [2, 2, 0]);
  const tridente = pontoDeEmpunhadura("minecraft:item/trident", sprite(), mascara);
  assert.deepEqual(tridente.ponto, [2, 2, 0]);
});

test("a extrusão gera frente, costas e só as laterais expostas", () => {
  const umPixel = extrudarTextura(2, 2, (x, y) => x === 0 && y === 0);
  assert.equal(umPixel.length, 6, "frente + costas + 4 laterais");
  assert.deepEqual(umPixel.filter((quad) => quad.face === "south").length, 1);

  const doisPixels = extrudarTextura(2, 2, (x, y) => y === 0 && x < 2);
  // 2 frentes + 2 costas + 3 laterais de cada (a do meio é interna).
  assert.equal(doisPixels.length, 10);
  const internas = doisPixels.filter(
    (quad) => quad.face === "east" || quad.face === "west",
  );
  assert.equal(internas.length, 2, "só as bordas externas em X");
});
