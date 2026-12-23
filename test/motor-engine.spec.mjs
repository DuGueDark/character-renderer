import assert from "node:assert/strict";
import test from "node:test";

import { ErroDoMotor, criarMinecraftEngine } from "../dist/index.js";

const manifesto = (assets) => ({ format: "dzbot.manifest", version: 1, assets });

const animacaoJson = (id) => ({
  format: "dzbot.animation",
  version: 1,
  id,
  canais: { leftArm: { rotacao: [{ t: 0 }, { t: 1, x: 1 }] } },
});

function motorComArquivos(arquivos) {
  const lidos = [];
  const motor = criarMinecraftEngine({
    lerArquivo: async (caminho) => {
      lidos.push(caminho);
      if (!(caminho in arquivos)) throw new Error(`404 ${caminho}`);
      return arquivos[caminho];
    },
  });
  return { motor, lidos };
}

test("o motor nasce com os loaders dos formatos próprios", () => {
  const motor = criarMinecraftEngine({ lerArquivo: async () => ({}) });
  assert.equal(motor.temLoader("animacao"), true);
  assert.equal(motor.temLoader("cena"), true);
  assert.equal(motor.temLoader("cosmetico"), true);
  assert.equal(motor.temLoader("item"), false, "item vem do resource pack do host");
});

test("carregar o manifesto e obter um asset lê o arquivo uma vez (cache)", async () => {
  const { motor, lidos } = motorComArquivos({ "animacoes/aceno.json": animacaoJson("aceno") });
  await motor.carregarManifesto(
    manifesto([{ tipo: "animacao", id: "aceno", arquivo: "animacoes/aceno.json" }]),
  );
  assert.deepEqual(motor.assets, [{ tipo: "animacao", id: "aceno", arquivo: "animacoes/aceno.json" }]);
  assert.equal(motor.tem("animacao", "aceno"), true);

  const primeira = await motor.obter("animacao", "aceno");
  const segunda = await motor.obter("animacao", "aceno");
  assert.equal(primeira.id, "aceno");
  assert.equal(primeira, segunda, "o mesmo valor do cache");
  assert.deepEqual(lidos, ["animacoes/aceno.json"]);
});

test("uma falha não fica no cache: a próxima tentativa tenta de novo", async () => {
  let tentativas = 0;
  const motor = criarMinecraftEngine({
    lerArquivo: async () => {
      tentativas += 1;
      if (tentativas === 1) throw new Error("rede caiu");
      return animacaoJson("bom");
    },
  });
  await motor.carregarManifesto(manifesto([{ tipo: "animacao", id: "bom", arquivo: "bom.json" }]));
  await assert.rejects(() => motor.obter("animacao", "bom"), /rede caiu/);
  const valor = await motor.obter("animacao", "bom");
  assert.equal(valor.id, "bom");
  assert.equal(tentativas, 2);
});

test("um asset fora do manifesto é recusado", async () => {
  const motor = criarMinecraftEngine({ lerArquivo: async () => ({}) });
  await assert.rejects(
    () => motor.obter("animacao", "fantasma"),
    (erro) => erro instanceof ErroDoMotor && erro.codigo === "ASSET_NAO_ENCONTRADO",
  );
});

test("id repetido no manifesto é recusado (o 2º sumiria no cache)", async () => {
  const motor = criarMinecraftEngine({ lerArquivo: async () => animacaoJson("x") });
  await assert.rejects(
    () =>
      motor.carregarManifesto(
        manifesto([
          { tipo: "animacao", id: "x", arquivo: "a.json" },
          { tipo: "animacao", id: "x", arquivo: "b.json" },
        ]),
      ),
    (erro) => erro.codigo === "ASSET_DUPLICADO",
  );
});

test("um manifesto com tipo desconhecido ou sem assets é recusado", async () => {
  const motor = criarMinecraftEngine({ lerArquivo: async () => ({}) });
  await assert.rejects(
    () => motor.carregarManifesto(manifesto([{ tipo: "magia", id: "x", arquivo: "x.json" }])),
    (erro) => erro.codigo === "TIPO_DESCONHECIDO",
  );
  await assert.rejects(
    () => motor.carregarManifesto({ format: "dzbot.manifest", version: 1 }),
    (erro) => erro.codigo === "CAMPO_AUSENTE",
  );
});

test("os plugins rodam no setup com o motor na mão e não repetem id", () => {
  let recebido = null;
  const motor = criarMinecraftEngine({
    lerArquivo: async () => ({}),
    plugins: [
      {
        id: "meu-plugin",
        setup: (m) => {
          recebido = m;
          m.registrarLoader("item", () => "item-falso");
        },
      },
    ],
  });
  assert.equal(recebido, motor);
  assert.deepEqual(motor.pluginsCarregados, ["meu-plugin"]);
  assert.equal(motor.temLoader("item"), true);
  assert.throws(
    () => motor.usarPlugin({ id: "meu-plugin", setup() {} }),
    (erro) => erro.codigo === "PLUGIN_DUPLICADO",
  );
});

test("a base do motor prefixa os caminhos do manifesto", async () => {
  const { motor, lidos } = motorComArquivos({});
  const comBase = criarMinecraftEngine({
    base: "/content/",
    lerArquivo: async (caminho) => {
      lidos.push(caminho);
      return animacaoJson("x");
    },
  });
  await comBase.carregarManifesto(manifesto([{ tipo: "animacao", id: "x", arquivo: "a.json" }]));
  await comBase.obter("animacao", "x");
  assert.deepEqual(lidos, ["/content/a.json"]);
  void motor;
});

test("carregar o mesmo asset de tipos diferentes não colide", async () => {
  const motor = criarMinecraftEngine({
    lerArquivo: async (caminho) => {
      if (caminho.endsWith("a.json")) return animacaoJson("compartilhado");
      return {
        format: "dzbot.scene", version: 1, id: "compartilhado",
        paleta: ["minecraft:air"], regioes: [{ tipo: "caixas", blocos: [[0, 0, 0, 0]] }],
      };
    },
  });
  await motor.carregarManifesto(
    manifesto([
      { tipo: "animacao", id: "compartilhado", arquivo: "a.json" },
      { tipo: "cena", id: "compartilhado", arquivo: "b.json" },
    ]),
  );
  assert.equal((await motor.obter("animacao", "compartilhado")).id, "compartilhado");
  assert.equal((await motor.obter("cena", "compartilhado")).id, "compartilhado");
});

test("o pacote content/ carrega inteiro pelo manifesto (conteúdo próprio)", async () => {
  const { readFileSync } = await import("node:fs");
  const motor = criarMinecraftEngine({
    base: "/content/",
    lerArquivo: async (caminho) => {
      const real = caminho.replace(/^\/content\//, "");
      const texto = readFileSync(new URL(`../content/${real}`, import.meta.url), "utf8");
      try {
        return JSON.parse(texto);
      } catch {
        return texto;
      }
    },
  });
  await motor.carregarManifesto("manifesto.json");
  // 3 animações + 2 cosméticos + 1 cena originais, mais o conteúdo novo.
  assert.equal(motor.assets.length, 24);

  const aceno = await motor.obter("animacao", "aceno");
  assert.equal(aceno.id, "aceno");
  assert.equal(aceno.eventos.length, 2);
  assert.equal((await motor.obter("animacao", "danca")).id, "danca");
  assert.equal((await motor.obter("animacao", "idle")).id, "idle");

  const chapeu = await motor.obter("cosmetico", "chapeu");
  assert.equal(chapeu.osso, "head");
  assert.equal(chapeu.elementos.length, 2);
  assert.equal(chapeu.texturas.length, 1);
  const asas = await motor.obter("cosmetico", "asas");
  assert.equal(asas.osso, "back");
  assert.equal(asas.elementos.length, 3, "duas asas + o centro");

  const cena = await motor.obter("cena", "exemplo");
  assert.equal(cena.id, "exemplo");
  assert.equal(cena.volume.paleta.length, 5);
  assert.ok(cena.volume.dados.some((valor) => valor === 4), "os troncos da cena existem");
});
