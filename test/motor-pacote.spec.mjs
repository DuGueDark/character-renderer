import assert from "node:assert/strict";
import test from "node:test";

import { criarPacoteDeAssets, resolverTextura } from "../dist/index.js";

const ARQUIVOS = {
  "assets/minecraft/models/item/diamond_sword.json": {
    parent: "item/handheld",
    textures: { layer0: "item/diamond_sword" },
    display: { thirdperson_righthand: { rotation: [0, -90, 55] } },
  },
  "assets/minecraft/models/item/handheld.json": {
    parent: "item/generated",
    display: { gui: { scale: [0.9, 0.9, 0.9] } },
  },
  "assets/minecraft/blockstates/stone.json": {
    variants: { "": { model: "block/stone" } },
  },
  "assets/minecraft/blockstates/oak_log.json": {
    variants: {
      "axis=y": { model: "block/oak_log" },
      "axis=z": { model: "block/oak_log", x: 90 },
    },
  },
  "assets/minecraft/models/block/stone.json": {
    parent: "block/block",
    textures: { all: "block/stone" },
    elements: [
      { from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: "#all", uv: [0, 0, 16, 16] } } },
    ],
  },
  "assets/minecraft/models/block/block.json": { gui_light: "side" },
  "assets/minecraft/models/block/oak_log.json": {
    textures: { all: "block/oak_log" },
    elements: [
      { from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: "#all" } } },
    ],
  },
};

function pacoteFalso() {
  const lidos = [];
  const pacote = criarPacoteDeAssets({
    lerArquivo: async (caminho) => {
      lidos.push(caminho);
      if (!(caminho in ARQUIVOS)) throw new Error(`404 ${caminho}`);
      return ARQUIVOS[caminho];
    },
  });
  return { pacote, lidos };
}

test("o modelo de item resolve a cadeia de parent pelo pack", async () => {
  const { pacote } = pacoteFalso();
  const modelo = await pacote.modelo("item", "diamond_sword");
  assert.equal(modelo.id, "minecraft:item/diamond_sword");
  assert.equal(resolverTextura(modelo, "#layer0"), "minecraft:item/diamond_sword");
  assert.deepEqual(modelo.display.thirdperson_righthand.rotacao, [0, -90, 55]);
  assert.deepEqual(modelo.display.gui.escala, [0.9, 0.9, 0.9], "o display do parent é mesclado");
});

test("um parent embutido do jogo (sem arquivo) não é erro", async () => {
  const { pacote } = pacoteFalso();
  const modelo = await pacote.modelo("item", "diamond_sword");
  assert.equal(modelo.plano, true, "sem elementos é sprite");
});

test("um modelo que não existe no pack é um erro claro", async () => {
  const { pacote } = pacoteFalso();
  await assert.rejects(
    () => pacote.modelo("item", "nao-existe"),
    (erro) => erro.codigo === "MODELO_NAO_ENCONTRADO" && /nao-existe/.test(erro.message),
  );
});

test("o modelo de bloco traz os elementos", async () => {
  const { pacote } = pacoteFalso();
  const modelo = await pacote.modelo("block", "stone");
  assert.equal(modelo.plano, false);
  assert.equal(modelo.elementos.length, 1);
  assert.equal(modelo.guiLight, "side", "herda do block/block");
});

test("o estado de bloco usa o primeiro variant quando ninguém diz nada", async () => {
  const { pacote } = pacoteFalso();
  const { variantes, modelos } = await pacote.estadoDeBloco("oak_log");
  assert.equal(variantes[0].modelo, "block/oak_log");
  assert.equal(modelos[0].elementos.length, 1);

  const virado = await pacote.estadoDeBloco("oak_log", { axis: "z" });
  assert.deepEqual(virado.variantes[0].rotacao, [90, 0, 0]);
});

test("a leitura fica em cache e o caminho da textura segue a raiz", async () => {
  const { pacote, lidos } = pacoteFalso();
  await pacote.modelo("item", "diamond_sword");
  const total = lidos.length;
  await pacote.modelo("item", "diamond_sword");
  assert.equal(lidos.length, total, "nada foi lido de novo");

  assert.equal(
    pacote.caminhoDaTextura("minecraft:item/diamond_sword"),
    "assets/minecraft/textures/item/diamond_sword.png",
  );
  pacote.limparCache();
  await pacote.modelo("item", "diamond_sword");
  assert.ok(lidos.length > total, "depois de limpar, lê de novo");
});

test("o pack com outra raiz prefixa os caminhos", async () => {
  const lidos = [];
  const pacote = criarPacoteDeAssets({
    raiz: "/dev-assets/motor/assets/minecraft",
    lerArquivo: async (caminho) => {
      lidos.push(caminho);
      throw new Error("404");
    },
  });
  await assert.rejects(() => pacote.modelo("block", "stone"));
  assert.deepEqual(lidos, ["/dev-assets/motor/assets/minecraft/models/block/stone.json"]);
});
