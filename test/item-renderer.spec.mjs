import assert from "node:assert/strict";
import test from "node:test";

import { criarRenderizadorDeItens } from "../dist/index.js";

/** Uma biblioteca de item falsa: registra as chamadas e devolve o que o wrapper espera. */
function bibliotecaFalsa() {
  const chamadas = [];
  const lib = {
    chamadas,
    configure(options) {
      chamadas.push(["configure", options.THREE]);
    },
    async prepareAssets(assets, options) {
      chamadas.push(["prepareAssets", assets, options]);
      return { preparado: true, de: assets };
    },
    async renderItem(options) {
      chamadas.push(["renderItem", options]);
    },
    async parseItemDefinition(assets, id) {
      chamadas.push(["parseItemDefinition", assets, id]);
      return [{ id }];
    },
    async resolveModelData(assets, referencia) {
      chamadas.push(["resolveModelData", assets, referencia]);
      return { parent: "item/generated", ...referencia };
    },
    async loadModel(assets, modelo, options) {
      chamadas.push(["loadModel", assets, modelo, options]);
      return { grupo: modelo };
    },
    async listDirectory(assets, diretorio) {
      chamadas.push(["listDirectory", assets, diretorio]);
      // O primeiro caminho (o do jar) responde; o alternativo fica vazio.
      return diretorio === "assets/minecraft/items"
        ? ["apple.json", "zombie_spawn_egg.json", "leia-me.txt", "diamond_sword.json"]
        : [];
    },
  };
  return lib;
}

/** O mínimo de canvas que o wrapper usa (o Node não tem canvas). */
function canvasFalso() {
  const contexto = { imageSmoothingEnabled: true };
  return {
    width: 0,
    height: 0,
    getContext: () => contexto,
    contexto,
  };
}

test("the item renderer prepares the assets once and lists only item definitions", async () => {
  const lib = bibliotecaFalsa();
  const three = { marcador: "three" };
  const renderizador = await criarRenderizadorDeItens({
    three,
    biblioteca: lib,
    assets: "zip",
    versao: "26.3",
  });

  assert.deepEqual(lib.chamadas[0], ["configure", three]);
  assert.deepEqual(lib.chamadas[1], ["prepareAssets", "zip", { cache: true, version: "26.3" }]);
  assert.deepEqual(renderizador.assets, { preparado: true, de: "zip" });

  const itens = await renderizador.listarItens();
  assert.deepEqual(itens, ["apple", "diamond_sword", "zombie_spawn_egg"]);
  assert.equal(lib.chamadas.filter((c) => c[0] === "listDirectory").length, 1);
});

test("drawing a sprite sizes the canvas, disables smoothing and forwards the display", async () => {
  const lib = bibliotecaFalsa();
  const renderizador = await criarRenderizadorDeItens({ three: {}, biblioteca: lib, assets: {} });
  const canvas = canvasFalso();
  await renderizador.desenharSprite("apple", canvas, { largura: 32, altura: 16, display: "fixed" });
  assert.equal(canvas.width, 32);
  assert.equal(canvas.height, 16);
  assert.equal(canvas.contexto.imageSmoothingEnabled, false);
  const chamada = lib.chamadas.find((c) => c[0] === "renderItem")[1];
  assert.equal(chamada.id, "apple");
  assert.equal(chamada.width, 32);
  assert.equal(chamada.height, 16);
  assert.equal(chamada.display, "fixed");
});

test("the 3D path resolves the first reference and defaults to the flat display", async () => {
  const lib = bibliotecaFalsa();
  const renderizador = await criarRenderizadorDeItens({ three: {}, biblioteca: lib, assets: {} });
  const grupo = await renderizador.carregarModelo3D("diamond_sword");
  assert.deepEqual(grupo, { grupo: { parent: "item/generated", id: "diamond_sword" } });
  const nomes = lib.chamadas.map((c) => c[0]);
  assert.deepEqual(nomes.slice(-3), ["parseItemDefinition", "resolveModelData", "loadModel"]);
  const load = lib.chamadas[nomes.length - 1];
  assert.equal(load[3].display, "flat");
});
