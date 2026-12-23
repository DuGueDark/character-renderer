import assert from "node:assert/strict";
import test from "node:test";

import { criarPonteDoMotor } from "../dist/index.js";

const vetor = (x = 0, y = 0, z = 0) => ({
  x,
  y,
  z,
  set(a, b, c) {
    this.x = a;
    this.y = b;
    this.z = c;
    return this;
  },
});

class FakeObjeto {
  constructor(nome = "") {
    this.name = nome;
    this.children = [];
    this.position = vetor();
    this.rotation = vetor();
    this.scale = vetor(1, 1, 1);
    this.visible = true;
  }
  add(...objetos) {
    this.children.push(...objetos);
  }
  remove(...objetos) {
    this.children = this.children.filter((filho) => !objetos.includes(filho));
  }
}

class FakeMalha extends FakeObjeto {
  constructor(geometria, material) {
    super("malha");
    this.geometry = geometria;
    this.material = material;
  }
}

class FakeGeometria {
  setAttribute(nome, atributo) {
    this[nome] = atributo;
  }
  setIndex(indices) {
    this.indices = indices;
  }
}

function fakeThree() {
  return {
    Group: FakeObjeto,
    Mesh: FakeMalha,
    MeshLambertMaterial: class {
      constructor(opcoes) {
        Object.assign(this, opcoes);
      }
    },
    MeshBasicMaterial: class {
      constructor(opcoes) {
        Object.assign(this, opcoes);
      }
    },
    BufferGeometry: FakeGeometria,
    Float32BufferAttribute: class {
      constructor(array, itemSize) {
        this.array = array;
        this.itemSize = itemSize;
      }
    },
  };
}

const quad = (textura) => ({
  face: "north",
  normal: [0, 0, -1],
  cantos: [
    [16, 16, 0],
    [16, 0, 0],
    [0, 0, 0],
    [0, 16, 0],
  ],
  uv: [
    [0, 0],
    [0, 16],
    [16, 16],
    [16, 0],
  ],
  textura,
});

test("a ponte sem Mesh/Group é recusada com mensagem clara", () => {
  assert.throws(() => criarPonteDoMotor({}), (erro) => erro.codigo === "THREE_INCOMPLETO");
});

test("os quads viram uma malha por textura, em unidades de bloco", () => {
  const ponte = criarPonteDoMotor(fakeThree());
  const textura = { id: "pedra" };
  const grupo = ponte.malhaDeQuads([quad("pedra"), quad("pedra"), quad("terra")], {
    pedra: textura,
    terra: { id: "terra" },
  });
  assert.equal(grupo.children.length, 2, "uma malha por textura");
  const daPedra = grupo.children.find((filho) => filho.name === "Malha_pedra");
  assert.equal(daPedra.geometry.position.array.length, 2 * 4 * 3);
  assert.equal(daPedra.geometry.position.array[0], 1, "16/16 = 1 bloco");
  assert.equal(daPedra.material.map, textura);
  assert.equal(daPedra.geometry.indices.length, 2 * 6);
});

test("uma textura que falta é um erro, não um buraco", () => {
  const ponte = criarPonteDoMotor(fakeThree());
  assert.throws(
    () => ponte.malhaDeQuads([quad("sem")], {}),
    (erro) => erro.codigo === "TEXTURA_AUSENTE",
  );
});

test("o cosmético vira um grupo preso ao osso com offset, giro e escala", () => {
  const ponte = criarPonteDoMotor(fakeThree());
  const osso = new FakeObjeto("Head");
  const grupo = ponte.cosmeticoNoOsso(
    osso,
    {
      id: "chapeu",
      nome: "Chapéu",
      osso: "head",
      offset: [0, 8, 0],
      rotacao: [0, 90, 0],
      escala: [1, 1, 1],
      texturas: [],
      elementos: [
        {
          de: [4, 8, 4],
          ate: [12, 16, 12],
          faces: { north: { textura: 0 } },
        },
      ],
    },
    [{ id: "pele" }],
  );
  assert.equal(osso.children.length, 1, "o grupo entra no osso");
  assert.equal(grupo.position.y, 0.5, "8/16");
  assert.ok(Math.abs(grupo.rotation.y - Math.PI / 2) < 1e-9);
  assert.equal(grupo.children.length, 1, "uma malha para a única face");
  assert.equal(grupo.children[0].geometry.position.array[0], 12 / 16, "primeiro canto da face norte (x1)");
});

test("a malha da cena usa o mesher agrupado", () => {
  const ponte = criarPonteDoMotor(fakeThree());
  const grupo = ponte.malhaDaCena(
    {
      porTextura: {
        "minecraft:block/stone": { posicoes: [0, 0, 0], normais: [0, 1, 0], uvs: [0, 0], indices: [0, 0, 0] },
      },
      totalDeQuads: 1,
      facesCortadas: 0,
    },
    { "minecraft:block/stone": { id: "pedra" } },
  );
  assert.equal(grupo.name, "DzBotCena");
  assert.equal(grupo.children.length, 1);
  assert.equal(grupo.children[0].name, "Cena_minecraft:block/stone");
});
