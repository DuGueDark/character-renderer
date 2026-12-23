import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";

import { lerCena, lerNbt, lerSchematic, lerVarints, pareceGzip } from "../dist/index.js";

/* ── escritor de NBT mínimo para os testes ─────────────────────────────── */

const TAG = { byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, byteArray: 7, string: 8, list: 9, compound: 10, intArray: 11 };

function textoNbt(texto) {
  const bytes = Buffer.from(texto, "utf8");
  const tamanho = Buffer.alloc(2);
  tamanho.writeUInt16BE(bytes.length);
  return Buffer.concat([tamanho, bytes]);
}

function payload(tag) {
  if (tag.tipo === TAG.int) {
    const bytes = Buffer.alloc(4);
    bytes.writeInt32BE(tag.valor);
    return bytes;
  }
  if (tag.tipo === TAG.short) {
    const bytes = Buffer.alloc(2);
    bytes.writeInt16BE(tag.valor);
    return bytes;
  }
  if (tag.tipo === TAG.string) return textoNbt(tag.valor);
  if (tag.tipo === TAG.byteArray) {
    const tamanho = Buffer.alloc(4);
    tamanho.writeInt32BE(tag.valor.length);
    return Buffer.concat([tamanho, Buffer.from(tag.valor)]);
  }
  if (tag.tipo === TAG.compound) {
    const partes = [];
    for (const [campo, filho] of Object.entries(tag.valor)) {
      partes.push(Buffer.from([filho.tipo]), textoNbt(campo), payload(filho));
    }
    partes.push(Buffer.from([0]));
    return Buffer.concat(partes);
  }
  if (tag.tipo === TAG.list) {
    const tipo = tag.valor.length ? tag.valor[0].tipo : 0;
    const tamanho = Buffer.alloc(4);
    tamanho.writeInt32BE(tag.valor.length);
    return Buffer.concat([Buffer.from([tipo]), tamanho, ...tag.valor.map(payload)]);
  }
  throw new Error(`tipo não suportado no teste: ${tag.tipo}`);
}

function nbt(raiz) {
  const partes = [Buffer.from([TAG.compound]), textoNbt("")];
  for (const [campo, filho] of Object.entries(raiz)) {
    partes.push(Buffer.from([filho.tipo]), textoNbt(campo), payload(filho));
  }
  partes.push(Buffer.from([0]));
  return new Uint8Array(Buffer.concat(partes));
}

/* ── NBT ──────────────────────────────────────────────────────────────── */

test("o NBT lê primitivos, arrays, listas e compostos", () => {
  const bytes = nbt({
    nome: { tipo: TAG.string, valor: "DzBot" },
    numero: { tipo: TAG.int, valor: 42 },
    curto: { tipo: TAG.short, valor: -7 },
    dados: { tipo: TAG.byteArray, valor: [1, 2, 3, 255] },
    lista: { tipo: TAG.list, valor: [{ tipo: TAG.int, valor: 5 }, { tipo: TAG.int, valor: 6 }] },
    aninhado: { tipo: TAG.compound, valor: { dentro: { tipo: TAG.int, valor: 9 } } },
  });
  const { nome, raiz } = lerNbt(bytes);
  assert.equal(nome, "");
  assert.equal(raiz.nome, "DzBot");
  assert.equal(raiz.numero, 42);
  assert.equal(raiz.curto, -7);
  assert.deepEqual([...raiz.dados], [1, 2, 3, 255]);
  assert.deepEqual(raiz.lista, [5, 6]);
  assert.equal(raiz.aninhado.dentro, 9);
});

test("um NBT que não é compound na raiz é recusado", () => {
  assert.throws(() => lerNbt(new Uint8Array([TAG.int, 0, 0, 0, 0, 0, 0])), (erro) => erro.codigo === "NBT_INVALIDO");
});

/* ── varints ──────────────────────────────────────────────────────────── */

test("varints sem sinal são decodificados", () => {
  assert.deepEqual([...lerVarints(new Uint8Array([0, 1, 127, 128, 1]), 4)], [0, 1, 127, 128]);
  assert.throws(() => lerVarints(new Uint8Array([128]), 1), (erro) => erro.codigo === "SCHEMATIC_TRUNCADO");
});

/* ── cena ─────────────────────────────────────────────────────────────── */

const cena = () => ({
  format: "dzbot.scene",
  version: 1,
  id: "exemplo",
  camera: { posicao: [0, 2, 6], alvo: [0, 1, 0] },
  paleta: ["minecraft:air", "minecraft:stone", "minecraft:grass_block"],
  regioes: [
    { tipo: "camada", y: 0, ate: 0, bloco: 1, de: [0, 0], ate2: [1, 1] },
    { tipo: "caixas", blocos: [[1, 2, 1, 2]] },
  ],
});

test("a cena em arquivo vira volume + câmera", () => {
  const lida = lerCena(cena(), "exemplo");
  assert.equal(lida.id, "exemplo");
  assert.deepEqual(lida.camera, { posicao: [0, 2, 6], alvo: [0, 1, 0] });
  assert.deepEqual(lida.volume.tamanho, [2, 3, 2]);
  assert.equal(lida.volume.paleta[1], "minecraft:stone");
});

test("índice de bloco fora da paleta é recusado nomeando o índice", () => {
  const json = cena();
  json.regioes[0].bloco = 9;
  assert.throws(
    () => lerCena(json),
    (erro) => erro.codigo === "INDICE_FORA_DA_PALETA" && /9/.test(erro.message),
  );
});

test("a cena exige o formato próprio", () => {
  const json = cena();
  json.format = "dzbot.animation";
  assert.throws(() => lerCena(json), (erro) => erro.codigo === "FORMATO_INVALIDO");
});

/* ── schematic ────────────────────────────────────────────────────────── */

test("o .schem v2 (gzip) vira volume com a paleta do arquivo", async () => {
  const cru = nbt({
    Version: { tipo: TAG.int, valor: 2 },
    Width: { tipo: TAG.short, valor: 2 },
    Height: { tipo: TAG.short, valor: 1 },
    Length: { tipo: TAG.short, valor: 2 },
    Palette: {
      tipo: TAG.compound,
      valor: {
        "minecraft:air": { tipo: TAG.int, valor: 0 },
        "minecraft:stone": { tipo: TAG.int, valor: 1 },
        "minecraft:grass_block": { tipo: TAG.int, valor: 2 },
      },
    },
    BlockData: { tipo: TAG.byteArray, valor: [0, 1, 2, 1] },
  });
  const gzip = new Uint8Array(gzipSync(Buffer.from(cru)));
  assert.equal(pareceGzip(gzip), true);
  const lido = await lerSchematic(gzip, "teste.schem");
  assert.deepEqual(lido.volume.tamanho, [2, 1, 2]);
  assert.equal(lido.volume.paleta[2], "minecraft:grass_block");
  assert.deepEqual([...lido.volume.dados], [0, 1, 2, 1]);
});

test("o .schem v3 (Litematica/Sponge novo) é lido pelo nó Schematic", async () => {
  const cru = nbt({
    Schematic: {
      tipo: TAG.compound,
      valor: {
        Version: { tipo: TAG.int, valor: 3 },
        Width: { tipo: TAG.short, valor: 1 },
        Height: { tipo: TAG.short, valor: 1 },
        Length: { tipo: TAG.short, valor: 1 },
        Blocks: {
          tipo: TAG.compound,
          valor: {
            Palette: { tipo: TAG.compound, valor: { "minecraft:stone": { tipo: TAG.int, valor: 0 } } },
            Data: { tipo: TAG.byteArray, valor: [0] },
          },
        },
      },
    },
  });
  const lido = await lerSchematic(cru, "v3.schem");
  assert.deepEqual(lido.volume.tamanho, [1, 1, 1]);
  assert.equal(lido.volume.paleta[0], "minecraft:stone");
});

test("um schematic sem BlockData é um erro claro", async () => {
  const cru = nbt({
    Width: { tipo: TAG.short, valor: 1 },
    Height: { tipo: TAG.short, valor: 1 },
    Length: { tipo: TAG.short, valor: 1 },
    Palette: { tipo: TAG.compound, valor: { "minecraft:air": { tipo: TAG.int, valor: 0 } } },
  });
  await assert.rejects(
    () => lerSchematic(cru, "ruim.schem"),
    (erro) => erro.codigo === "CAMPO_AUSENTE" && /BlockData/.test(erro.message),
  );
});
