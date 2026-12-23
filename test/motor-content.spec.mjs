/**
 * O conteúdo próprio (`content/`) e os exemplos (`examples/`) continuam
 * válidos: cada arquivo é lido pelo loader do seu formato.
 *
 * É a guarda que o `npm test` dá de graça contra um JSON editado à mão que
 * quebra o demo (o motor só reclama quando a tela pede o asset).
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { lerAnimacao, lerBbmodel, lerCena, lerCosmetico, lerSchematic } from "../dist/index.js";

const raiz = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifesto = JSON.parse(readFileSync(path.join(raiz, "content", "manifesto.json"), "utf8"));

const lerJson = (relativo) => JSON.parse(readFileSync(path.join(raiz, relativo), "utf8"));

test("o manifesto do conteúdo declara os assets esperados", () => {
  assert.equal(manifesto.format, "dzbot.manifest");
  assert.equal(manifesto.version, 1);
  const porTipo = (tipo) => manifesto.assets.filter((asset) => asset.tipo === tipo).length;
  assert.equal(porTipo("animacao"), 20, "3 originais + 17 novas");
  assert.equal(porTipo("cosmetico"), 7, "2 originais + 5 novos");
  assert.equal(porTipo("cena"), 3, "1 original + 2 novas");
  for (const asset of manifesto.assets) {
    assert.ok(existsSync(path.join(raiz, "content", asset.arquivo)), `falta ${asset.arquivo}`);
  }
});

test("toda animação do conteúdo passa pelo lerAnimacao", () => {
  for (const asset of manifesto.assets.filter((entrada) => entrada.tipo === "animacao")) {
    const json = lerJson(path.join("content", asset.arquivo));
    const animacao = lerAnimacao(json, asset.id);
    assert.equal(animacao.id, asset.id);
    assert.ok(animacao.duracao > 0, `${asset.id} sem duração`);
  }
});

test("toda cena do conteúdo passa pelo lerCena", () => {
  for (const asset of manifesto.assets.filter((entrada) => entrada.tipo === "cena")) {
    const json = lerJson(path.join("content", asset.arquivo));
    const cena = lerCena(json, asset.id);
    assert.equal(cena.id, asset.id);
    assert.ok(cena.volume.tamanho.every((lado) => lado > 0));
    assert.ok(cena.volume.paleta.length > 1, `${asset.id} sem paleta`);
  }
});

test("todo cosmético do conteúdo passa pelo lerCosmetico com o seu .bbmodel", () => {
  for (const asset of manifesto.assets.filter((entrada) => entrada.tipo === "cosmetico")) {
    const json = lerJson(path.join("content", asset.arquivo));
    const pasta = path.dirname(path.join(raiz, "content", asset.arquivo));
    const modeloJson = JSON.parse(readFileSync(path.join(pasta, json.modelo), "utf8"));
    const modelo = lerBbmodel(modeloJson, `${asset.id}:modelo`);
    const cosmetico = lerCosmetico(json, modelo, asset.id);
    assert.equal(cosmetico.id, asset.id);
    assert.ok(cosmetico.elementos.length > 0, `${asset.id} sem elementos`);
  }
});

test("os exemplos continuam com um arquivo de cada formato", () => {
  const arquivos = new Set(readdirSync(path.join(raiz, "examples")));
  for (const esperado of [
    "animacao.json",
    "blockstate.json",
    "cena.json",
    "chapeu.bbmodel",
    "cosmetico.json",
    "item.json",
    "manifesto.json",
  ]) {
    assert.ok(arquivos.has(esperado), `falta examples/${esperado}`);
  }
  // E o manifesto dos exemplos continua apontando para eles.
  const exemplos = JSON.parse(readFileSync(path.join(raiz, "examples", "manifesto.json"), "utf8"));
  assert.equal(exemplos.format, "dzbot.manifest");
  assert.ok(exemplos.assets.length >= 3);
});

test("os exemplos de animação e cena também são válidos", () => {
  lerAnimacao(lerJson("examples/animacao.json"), "examples/animacao.json");
  lerCena(lerJson("examples/cena.json"), "examples/cena.json");
  lerBbmodel(lerJson("examples/chapeu.bbmodel"), "examples/chapeu.bbmodel");
  assert.equal(typeof lerSchematic, "function");
});
