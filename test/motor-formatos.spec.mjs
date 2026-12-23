import assert from "node:assert/strict";
import test from "node:test";

import { ErroDoMotor, FORMATOS, VERSAO_DOS_FORMATOS, lerAnimacao } from "../dist/index.js";

const animacaoValida = () => ({
  format: "dzbot.animation",
  version: 1,
  id: "teste",
  canais: { leftArm: { rotacao: [{ t: 0 }, { t: 1, x: 1 }] } },
});

test("os formatos próprios são nomeados e versionados", () => {
  assert.deepEqual(Object.keys(FORMATOS).sort(), [
    "animacao",
    "bloco",
    "cena",
    "cosmetico",
    "item",
    "manifesto",
  ]);
  assert.equal(VERSAO_DOS_FORMATOS, 1);
});

test("um formato errado é recusado antes de qualquer campo ser lido", () => {
  const json = { ...animacaoValida(), format: "dzbot.scene" };
  assert.throws(
    () => lerAnimacao(json),
    (erro) => {
      assert.ok(erro instanceof ErroDoMotor);
      assert.equal(erro.codigo, "FORMATO_INVALIDO");
      assert.equal(erro.campo, "format");
      assert.match(erro.message, /dzbot\.animation/);
      return true;
    },
  );
});

test("uma versão desconhecida é recusada com o número dito", () => {
  const json = { ...animacaoValida(), version: 99 };
  assert.throws(
    () => lerAnimacao(json),
    (erro) => erro.codigo === "VERSAO_NAO_SUPORTADA" && /99/.test(erro.message),
  );
});

test("campo obrigatório ausente nomeia o campo e o asset", () => {
  const json = animacaoValida();
  delete json.id;
  assert.throws(
    () => lerAnimacao(json, "aceno"),
    (erro) =>
      erro.codigo === "CAMPO_AUSENTE" && erro.campo === "id" && erro.assetId === "aceno",
  );
});

test("um JSON que não é objeto é recusado como tipo inválido", () => {
  for (const valor of [null, 7, "texto", [1, 2]]) {
    assert.throws(() => lerAnimacao(valor), (erro) => erro.codigo === "TIPO_INVALIDO");
  }
});

test("um osso desconhecido é recusado dizendo quais existem", () => {
  const json = animacaoValida();
  json.canais = { rabo: { rotacao: [{ t: 0 }] } };
  assert.throws(
    () => lerAnimacao(json),
    (erro) => erro.codigo === "OSSO_DESCONHECIDO" && /leftArm/.test(erro.message),
  );
});

test("um easing desconhecido é recusado", () => {
  const json = animacaoValida();
  json.canais.leftArm.rotacao[1].easing = "elastico";
  assert.throws(() => lerAnimacao(json), (erro) => erro.codigo === "VALOR_INVALIDO");
});
