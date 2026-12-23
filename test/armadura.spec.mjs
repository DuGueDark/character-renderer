import assert from "node:assert/strict";
import test from "node:test";

import {
  CAIXAS_DA_ARMADURA,
  ENCOLHIMENTO_DAS_PERNA,
  MATERIAIS_DE_ARMADURA,
  PARTES_POR_ESPACO,
  PIVOS_DAS_PARTES,
  TAMANHO_DA_TEXTURA_DE_ARMADURA,
  caixasDaPeca,
  camadaDaTextura,
  caminhoDaTextura,
  inflacaoDoEspaco,
  malhaDaCaixa,
  nomeDaPeca,
  uvDaCaixa,
} from "../dist/index.js";

test("the box UV layout matches the known head table of a player skin", () => {
  const faces = uvDaCaixa(0, 0, 8, 8, 8);
  // A tabela clássica da cabeça: frente (8,8), direita (0,8), costas (24,8),
  // esquerda (16,8), topo (8,0), base (16,0) — todos 8×8.
  assert.deepEqual(faces.north, { u: 8, v: 8, largura: 8, altura: 8 });
  assert.deepEqual(faces.east, { u: 0, v: 8, largura: 8, altura: 8 });
  assert.deepEqual(faces.south, { u: 24, v: 8, largura: 8, altura: 8 });
  assert.deepEqual(faces.west, { u: 16, v: 8, largura: 8, altura: 8 });
  assert.deepEqual(faces.up, { u: 8, v: 0, largura: 8, altura: 8 });
  assert.deepEqual(faces.down, { u: 16, v: 0, largura: 8, altura: 8 });
});

test("a armadura é girada para o frame do rig (180° em Y)", () => {
  const peca = caixasDaPeca("head").find((entrada) => entrada.caixa.parte === "head");
  const malha = malhaDaCaixa(peca);
  // A janela do rosto é a face north do atlas. No frame do osso (girado 180°
  // em Y em relação ao mundo) ela tem de ficar no lado -Z local.
  const u0 = peca.faces.north.u / 64;
  const v0 = (peca.faces.north.v + peca.faces.north.altura) / 32;
  // A mesma UV de canto aparece em mais de uma face (a beira da caixa); o
  // filtro pela normal em Z isola as faces frente/costas.
  const achados = [];
  for (let i = 0; i < malha.uvs.length; i += 2) {
    if (Math.abs(malha.uvs[i] - u0) > 1e-9 || Math.abs(malha.uvs[i + 1] - v0) > 1e-9) continue;
    const vertice = i / 2;
    const nz = malha.normais[vertice * 3 + 2];
    if (Math.abs(nz) === 1) achados.push({ z: malha.posicoes[vertice * 3 + 2], nz });
  }
  assert.ok(achados.length > 0, "a UV da frente existe na malha");
  for (const achado of achados) {
    assert.ok(achado.z < 0, "a face da frente fica em -Z do osso");
    assert.equal(achado.nz, -1, "a normal aponta para fora (-Z)");
  }
});

test("every armor face stays inside the 64x32 equipment texture", () => {
  const { largura, altura } = TAMANHO_DA_TEXTURA_DE_ARMADURA;
  assert.equal(largura, 64);
  assert.equal(altura, 32);
  for (const espaco of ["head", "chest", "legs", "feet"]) {
    for (const peca of caixasDaPeca(espaco)) {
      for (const [nome, retangulo] of Object.entries(peca.faces)) {
        assert.ok(retangulo.u >= 0, `${espaco}/${nome}: u`);
        assert.ok(retangulo.v >= 0, `${espaco}/${nome}: v`);
        assert.ok(retangulo.u + retangulo.largura <= largura, `${espaco}/${nome}: largura`);
        assert.ok(retangulo.v + retangulo.altura <= altura, `${espaco}/${nome}: altura`);
      }
    }
  }
});

test("the slots keep the vanilla parts: legs include the waist, feet do not", () => {
  assert.deepEqual(PARTES_POR_ESPACO.head, ["head"]);
  assert.deepEqual([...PARTES_POR_ESPACO.chest].sort(), ["body", "leftArm", "rightArm"]);
  assert.deepEqual([...PARTES_POR_ESPACO.legs].sort(), ["body", "leftLeg", "rightLeg"]);
  assert.deepEqual([...PARTES_POR_ESPACO.feet].sort(), ["leftLeg", "rightLeg"]);

  const partes = caixasDaPeca("chest").map((p) => p.caixa.parte).sort();
  assert.deepEqual(partes, ["body", "leftArm", "rightArm"]);
});

test("leggings are inner (0.5) and shrink the legs by 0.1; the rest is outer (1.0)", () => {
  assert.equal(inflacaoDoEspaco("legs"), 0.5);
  assert.equal(inflacaoDoEspaco("head"), 1);
  assert.equal(inflacaoDoEspaco("chest"), 1);
  assert.equal(inflacaoDoEspaco("feet"), 1);

  const calcas = caixasDaPeca("legs");
  for (const peca of calcas) {
    const esperado =
      peca.caixa.parte.endsWith("Leg") ? 0.5 + ENCOLHIMENTO_DAS_PERNA : 0.5;
    assert.equal(peca.inflacao, esperado, peca.caixa.parte);
  }
  const botas = caixasDaPeca("feet");
  for (const peca of botas) assert.equal(peca.inflacao, 1 + ENCOLHIMENTO_DAS_PERNA);
});

test("the armor mesh is a closed cube: 24 vertices, 36 indices, outward winding", () => {
  for (const espaco of ["head", "chest", "legs", "feet"]) {
    for (const peca of caixasDaPeca(espaco)) {
      const malha = malhaDaCaixa(peca);
      assert.equal(malha.posicoes.length, 24 * 3, `${espaco}: vértices`);
      assert.equal(malha.normais.length, 24 * 3);
      assert.equal(malha.uvs.length, 24 * 2);
      assert.equal(malha.indices.length, 36, `${espaco}: índices`);
      for (const uv of malha.uvs) assert.ok(uv >= 0 && uv <= 1, `${espaco}: uv ${uv}`);
      // Cada triângulo: (p1−p0)×(p2−p0) aponta para a normal do vértice.
      for (let i = 0; i < malha.indices.length; i += 3) {
        const [a, b, c] = malha.indices.slice(i, i + 3);
        const p = (k) => malha.posicoes.slice(k * 3, k * 3 + 3);
        const n = malha.normais.slice(a * 3, a * 3 + 3);
        const e1 = p(b).map((v, eixo) => v - p(a)[eixo]);
        const e2 = p(c).map((v, eixo) => v - p(a)[eixo]);
        const cruz = [
          e1[1] * e2[2] - e1[2] * e2[1],
          e1[2] * e2[0] - e1[0] * e2[2],
          e1[0] * e2[1] - e1[1] * e2[0],
        ];
        const produto = cruz[0] * n[0] + cruz[1] * n[1] + cruz[2] * n[2];
        assert.ok(produto > 0, `${espaco}: triângulo ${i / 3} aponta para dentro`);
      }
    }
  }
  // A caixa da cabeça inflada (1 texel) vai de -5 a +5 texels em X/Z.
  const cabeca = malhaDaCaixa(caixasDaPeca("head")[0]);
  const xs = cabeca.posicoes.filter((_, i) => i % 3 === 0);
  assert.ok(Math.abs(Math.min(...xs) + 5 / 16) < 1e-12);
  assert.ok(Math.abs(Math.max(...xs) - 5 / 16) < 1e-12);
});

test("the humanoid pivots are the vanilla ones", () => {
  assert.deepEqual(PIVOS_DAS_PARTES.head, [0, 0, 0]);
  assert.deepEqual(PIVOS_DAS_PARTES.body, [0, 0, 0]);
  assert.deepEqual(PIVOS_DAS_PARTES.leftArm, [5, -2, 0]);
  assert.deepEqual(PIVOS_DAS_PARTES.rightArm, [-5, -2, 0]);
  assert.deepEqual(PIVOS_DAS_PARTES.leftLeg, [1.9, -12, 0]);
  assert.deepEqual(PIVOS_DAS_PARTES.rightLeg, [-1.9, -12, 0]);
});

test("each slot reads the vanilla equipment texture and every part has a box", () => {
  assert.equal(camadaDaTextura("head"), "humanoid");
  assert.equal(camadaDaTextura("chest"), "humanoid");
  assert.equal(camadaDaTextura("feet"), "humanoid");
  assert.equal(camadaDaTextura("legs"), "humanoid_leggings");
  assert.equal(
    caminhoDaTextura("diamond", "head"),
    "assets/minecraft/textures/entity/equipment/humanoid/diamond.png",
  );
  assert.equal(
    caminhoDaTextura("minecraft:iron_ingot", "legs"),
    "assets/minecraft/textures/entity/equipment/humanoid_leggings/iron_ingot.png",
  );
  assert.equal(
    caminhoDaTextura("leather_overlay", "chest"),
    "assets/minecraft/textures/entity/equipment/humanoid/leather.png",
  );

  const cobertas = new Set(CAIXAS_DA_ARMADURA.map((caixa) => caixa.parte));
  assert.deepEqual(
    [...cobertas].sort(),
    ["body", "head", "leftArm", "leftLeg", "rightArm", "rightLeg"],
  );
  assert.ok(MATERIAIS_DE_ARMADURA.includes("diamond"));
  assert.equal(nomeDaPeca("head"), "capacete");
  assert.equal(nomeDaPeca("legs"), "calças");
});
