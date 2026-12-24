import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";

import {
  criarMotorDeAuthoring,
  criarPacoteDeAssets,
  lerCena,
  separarNomeDeBloco,
  volumeVazio,
} from "../dist/index.js";

/* ── Three falso: só o que a ponte usa ─────────────────────────────────── */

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

/* ── pack falso: os mesmos caminhos que o PacoteDeAssets lê ───────────── */

const ARQUIVOS_DO_PACK = {
  "pack/models/item/diamond_sword.json": {
    parent: "item/handheld",
    textures: { layer0: "item/diamond_sword" },
  },
  "pack/models/item/espada_3d.json": {
    textures: { layer0: "item/espada" },
    elements: [
      {
        from: [7, 2, 7.5],
        to: [9, 12, 8.5],
        faces: { north: { texture: "#layer0" } },
      },
    ],
  },
  "pack/models/item/stone.json": {
    parent: "block/block",
    textures: { all: "block/stone" },
    elements: [
      {
        from: [0, 0, 0],
        to: [16, 16, 16],
        faces: {
          up: { texture: "#all", cullface: "up" },
          down: { texture: "#all", cullface: "down" },
          north: { texture: "#all", cullface: "north" },
          south: { texture: "#all", cullface: "south" },
          west: { texture: "#all", cullface: "west" },
          east: { texture: "#all", cullface: "east" },
        },
      },
    ],
  },
  "pack/blockstates/stone.json": { variants: { "": { model: "block/stone" } } },
  "pack/models/block/stone.json": {
    parent: "block/block",
    textures: { all: "block/stone" },
    elements: [
      {
        from: [0, 0, 0],
        to: [16, 16, 16],
        faces: {
          up: { texture: "#all", cullface: "up" },
          down: { texture: "#all", cullface: "down" },
          north: { texture: "#all", cullface: "north" },
          south: { texture: "#all", cullface: "south" },
          west: { texture: "#all", cullface: "west" },
          east: { texture: "#all", cullface: "east" },
        },
      },
    ],
  },
  "pack/models/block/block.json": {},
};

function pacoteFalso() {
  return criarPacoteDeAssets({
    raiz: "pack",
    lerArquivo: async (caminho) => {
      if (!(caminho in ARQUIVOS_DO_PACK)) throw new Error(`404 ${caminho}`);
      return ARQUIVOS_DO_PACK[caminho];
    },
  });
}

function personagemFalso() {
  const ossos = {
    Head: new FakeObjeto("Head"),
    Right_Arm: new FakeObjeto("Right_Arm"),
    Left_Arm: new FakeObjeto("Left_Arm"),
    Body: new FakeObjeto("Body"),
  };
  const cena = new FakeObjeto("cena");
  const estado = { armadura: undefined, item: undefined };
  const personagem = {
    cena,
    osso: (nome) => ossos[nome] ?? null,
    setArmor: (armadura) => {
      estado.armadura = armadura;
    },
    setHeldItem: (textura) => {
      estado.item = textura;
    },
  };
  return { cena, ossos, estado, personagem };
}

function motorFalso(extra = {}) {
  const carregadas = [];
  const { cena, ossos, estado, personagem } = personagemFalso();
  const motor = criarMotorDeAuthoring({
    three: fakeThree(),
    pacote: pacoteFalso(),
    personagem,
    carregarTextura: async (caminho) => {
      carregadas.push(caminho);
      return { caminho };
    },
    ...extra,
  });
  return { motor, carregadas, cena, ossos, estado };
}

/* ── NBT mínimo para o .schem ─────────────────────────────────────────── */

const TAG = { short: 2, int: 3, byteArray: 7, string: 8, compound: 10 };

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

function schematicDeTeste() {
  const cru = nbt({
    Version: { tipo: TAG.int, valor: 2 },
    Width: { tipo: TAG.short, valor: 2 },
    Height: { tipo: TAG.short, valor: 2 },
    Length: { tipo: TAG.short, valor: 1 },
    Palette: {
      tipo: TAG.compound,
      valor: {
        "minecraft:air": { tipo: TAG.int, valor: 0 },
        "minecraft:stone": { tipo: TAG.int, valor: 1 },
      },
    },
    BlockData: { tipo: TAG.byteArray, valor: [0, 1, 1, 0] },
  });
  return new Uint8Array(gzipSync(Buffer.from(cru)));
}

const quad = (textura, cullface) => ({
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
  ...(cullface ? { cullface } : {}),
});

/* ── nomes de bloco ───────────────────────────────────────────────────── */

test("o nome de bloco sem estado é o próprio id", () => {
  assert.deepEqual(separarNomeDeBloco("minecraft:stone"), {
    id: "minecraft:stone",
    propriedades: {},
  });
});

test("o nome de bloco com estado separa id e propriedades", () => {
  assert.deepEqual(separarNomeDeBloco("minecraft:oak_stairs[facing=north,half=bottom]"), {
    id: "minecraft:oak_stairs",
    propriedades: { facing: "north", half: "bottom" },
  });
});

/* ── texturas ─────────────────────────────────────────────────────────── */

test("a textura resolve #layer0 pelo modelo e carrega do pack", async () => {
  const { motor, carregadas } = motorFalso();
  const textura = await motor.obterTextura("#layer0", { layer0: "item/diamond_sword" });
  assert.equal(carregadas[0], "pack/textures/item/diamond_sword.png");
  assert.equal(textura.caminho, "pack/textures/item/diamond_sword.png");
});

test("a textura direta é normalizada e servida do cache", async () => {
  const { motor, carregadas } = motorFalso();
  await motor.obterTextura("item/diamond_sword");
  await motor.obterTextura("minecraft:item/diamond_sword");
  assert.deepEqual(carregadas, ["pack/textures/item/diamond_sword.png"]);
});

test("uma referência # sem modelo é um erro que diz o motivo", async () => {
  const { motor } = motorFalso();
  await assert.rejects(
    () => motor.obterTextura("#layer0"),
    (erro) => erro.codigo === "TEXTURA_NAO_RESOLVIDA" && erro.campo === "texture",
  );
});

test("sem resource pack a textura é recusada com PACOTE_AUSENTE", async () => {
  const motor = criarMotorDeAuthoring({ three: fakeThree(), carregarTextura: async () => ({}) });
  await assert.rejects(
    () => motor.obterTextura("item/diamond_sword"),
    (erro) => erro.codigo === "PACOTE_AUSENTE" && erro.campo === "pacote",
  );
});

test("o cache de texturas pode ser inspecionado e eviccionado", async () => {
  const { motor, carregadas } = motorFalso();
  await motor.obterTextura("item/diamond_sword");
  await motor.obterTextura("item/apple");
  assert.deepEqual(motor.texturasEmCache(), [
    "pack/textures/item/diamond_sword.png",
    "pack/textures/item/apple.png",
  ]);
  assert.equal(motor.esquecerTextura("pack/textures/item/diamond_sword.png"), true);
  assert.equal(motor.esquecerTextura("pack/textures/item/diamond_sword.png"), false);
  await motor.obterTextura("item/diamond_sword");
  assert.equal(carregadas.length, 3, "a evicção força uma nova leitura");
});

test("o limite de texturas em cache evicciona as mais antigas (FIFO)", async () => {
  const { motor, carregadas } = motorFalso({ limiteDeTexturas: 2 });
  await motor.obterTextura("item/diamond_sword");
  await motor.obterTextura("item/apple");
  await motor.obterTextura("item/diamond_sword");
  assert.equal(carregadas.length, 2, "reuso não conta como nova leitura");
  await motor.obterTextura("item/stick");
  assert.deepEqual(motor.texturasEmCache(), [
    "pack/textures/item/apple.png",
    "pack/textures/item/stick.png",
  ]);
  await motor.obterTextura("item/diamond_sword");
  assert.equal(carregadas.length, 4, "a eviccionada é relida");
});

test("uma textura que falhou não fica no cache", async () => {
  let tentativas = 0;
  const motor = criarMotorDeAuthoring({
    three: fakeThree(),
    pacote: pacoteFalso(),
    carregarTextura: async (caminho) => {
      tentativas += 1;
      if (tentativas === 1) throw new Error("rede caiu");
      return { caminho };
    },
  });
  await assert.rejects(() => motor.obterTextura("item/diamond_sword"), /rede caiu/);
  const textura = await motor.obterTextura("item/diamond_sword");
  assert.equal(textura.caminho, "pack/textures/item/diamond_sword.png");
  assert.equal(tentativas, 2);
});

/* ── armaduras ───────────────────────────────────────────────────────── */

test("a armadura usa humanoid nos 3 espaços e humanoid_leggings nas pernas", async () => {
  const { motor, carregadas, estado } = motorFalso();
  const texturas = await motor.equiparArmadura({
    head: "diamond",
    chest: "diamond",
    legs: "diamond",
    feet: "diamond",
  });
  /*
   * Cabeça, peito e pés apontam para a MESMA textura humanoid, e o cache do
   * motor carrega cada caminho uma vez: o que importa é o conjunto de caminhos.
   */
  assert.deepEqual(carregadas.sort(), [
    "pack/textures/entity/equipment/humanoid/diamond.png",
    "pack/textures/entity/equipment/humanoid_leggings/diamond.png",
  ]);
  assert.equal(estado.armadura.head.caminho, "pack/textures/entity/equipment/humanoid/diamond.png");
  assert.equal(estado.armadura.legs.caminho, "pack/textures/entity/equipment/humanoid_leggings/diamond.png");
  assert.equal(Object.keys(texturas).length, 4);

  const outra = await motor.equiparArmadura({ legs: "iron" });
  assert.ok(
    carregadas.includes("pack/textures/entity/equipment/humanoid_leggings/iron.png"),
    "material diferente, caminho diferente",
  );
  assert.equal(Object.keys(outra).length, 1);
  assert.equal(Object.keys(estado.armadura).length, 1, "a segunda chamada passou só as pernas");
});

test("equipar armadura sem personagem é um erro claro", async () => {
  const motor = criarMotorDeAuthoring({
    three: fakeThree(),
    pacote: pacoteFalso(),
    carregarTextura: async () => ({}),
  });
  await assert.rejects(
    () => motor.equiparArmadura({ head: "iron" }),
    (erro) => erro.codigo === "PERSONAGEM_AUSENTE",
  );
});

test("equipar armadura sem pack é um erro claro", async () => {
  const { personagem } = personagemFalso();
  const motor = criarMotorDeAuthoring({ three: fakeThree(), personagem, carregarTextura: async () => ({}) });
  await assert.rejects(
    () => motor.equiparArmadura({ head: "iron" }),
    (erro) => erro.codigo === "PACOTE_AUSENTE",
  );
});

test("um espaço nulo não carrega textura e a armadura vazia é null", async () => {
  const { motor, carregadas, estado } = motorFalso();
  await motor.equiparArmadura({ head: null, chest: "iron" });
  assert.equal(carregadas.length, 1);
  assert.deepEqual(Object.keys(estado.armadura), ["chest"]);

  await motor.equiparArmadura({});
  assert.equal(estado.armadura, null, "sem nenhum espaço, limpa");
});

/* ── item na mão ─────────────────────────────────────────────────────── */

test("um item 3D vira malha presa ao braço direito", async () => {
  const { motor, ossos, carregadas } = motorFalso();
  const resultado = await motor.adicionarItemNaMao("espada_3d");
  assert.equal(resultado.plano, false);
  assert.equal(resultado.naMaoDoPersonagem, false);
  assert.equal(ossos.Right_Arm.children.length, 1);
  assert.equal(ossos.Left_Arm.children.length, 0);
  assert.ok(carregadas.includes("pack/textures/item/espada.png"));
  assert.ok(resultado.quads.length > 0);
});

test("o item é ancorado pela empunhadura medida", async () => {
  const { motor } = motorFalso();
  const resultado = await motor.adicionarItemNaMao("espada_3d");
  const [px, py, pz] = resultado.empunhadura.ponto;
  assert.equal(resultado.malha.position.x, -px / 16);
  assert.equal(resultado.malha.position.y, -py / 16);
  assert.equal(resultado.malha.position.z, -pz / 16);
  assert.equal(resultado.pivo.children.length, 1, "a malha vive dentro do pivô");
});

test("a âncora pode ser o centro do modelo", async () => {
  const { motor } = motorFalso();
  const resultado = await motor.adicionarItemNaMao("espada_3d", { ancora: "centro" });
  const { min, max } = resultado.empunhadura.caixa;
  assert.equal(resultado.malha.position.x, -((min[0] + max[0]) / 2) / 16);
});

test("o item na mão esquerda vai para o osso esquerdo", async () => {
  const { motor, ossos } = motorFalso();
  await motor.adicionarItemNaMao("espada_3d", { mao: "esquerda" });
  assert.equal(ossos.Left_Arm.children.length, 1);
  assert.equal(ossos.Right_Arm.children.length, 0);
});

test("um item-plano sem máscara vai pelo setHeldItem", async () => {
  const { motor, estado } = motorFalso();
  const resultado = await motor.adicionarItemNaMao("diamond_sword");
  assert.equal(resultado.plano, true);
  assert.equal(resultado.malha, null);
  assert.equal(resultado.naMaoDoPersonagem, true);
  assert.equal(estado.item.caminho, "pack/textures/item/diamond_sword.png");
});

test("um item-plano com máscara é extrudado em quads", async () => {
  const { motor } = motorFalso();
  const resultado = await motor.adicionarItemNaMao("diamond_sword", {
    largura: 16,
    altura: 16,
    opaco: (x, y) => x === 8 && y === 8,
  });
  assert.equal(resultado.plano, false);
  assert.equal(resultado.naMaoDoPersonagem, false, "com máscara ele desenha a malha");
  assert.ok(resultado.quads.length >= 6, "frente, costas e laterais do único pixel");
});

test("equipar item sem pack é um erro claro", async () => {
  const { personagem } = personagemFalso();
  const motor = criarMotorDeAuthoring({ three: fakeThree(), personagem, carregarTextura: async () => ({}) });
  await assert.rejects(
    () => motor.adicionarItemNaMao("diamond_sword"),
    (erro) => erro.codigo === "PACOTE_AUSENTE",
  );
});

/* ── cena ────────────────────────────────────────────────────────────── */

test("o .schem carregado vira volume e malha na cena", async () => {
  const { motor, cena } = motorFalso();
  const resultado = await motor.carregarSchematic(schematicDeTeste(), {
    quadsDoBloco: (nome) => (nome.includes("stone") ? [quad("minecraft:block/stone")] : []),
    texturaDe: (chave) => ({ chave }),
  });
  assert.deepEqual(resultado.volume.tamanho, [2, 2, 1]);
  assert.equal(resultado.malha.totalDeQuads, 2, "dois blocos de pedra");
  assert.equal(cena.children.length, 1, "o grupo entrou na cena");
  assert.equal(resultado.grupo.name, "DzBotCena");
});

test("a malha da cena resolve o bloco no pack quando ninguém injeta", async () => {
  const { motor } = motorFalso();
  motor.definirVolumeDaCena(volumeVazio([1, 1, 1], ["minecraft:air", "minecraft:stone"]));
  motor.pintarBloco(0, 0, 0, "minecraft:stone");
  const resultado = await motor.malharCena();
  assert.equal(resultado.malha.totalDeQuads, 6, "um cubo isolado mantém as 6 faces");
  assert.ok(Object.keys(resultado.texturas).includes("minecraft:block/stone"));
});

test("recarregar a cena troca o grupo em vez de empilhar", async () => {
  const { motor, cena } = motorFalso();
  const opcoes = {
    quadsDoBloco: () => [quad("pedra")],
    texturaDe: () => ({ id: "pedra" }),
  };
  await motor.carregarSchematic(schematicDeTeste(), opcoes);
  await motor.carregarSchematic(schematicDeTeste(), opcoes);
  assert.equal(cena.children.length, 1);
});

test("a textura de reserva cobre uma textura que o pack não tem", async () => {
  const { motor } = motorFalso();
  const resultado = await motor.carregarSchematic(schematicDeTeste(), {
    quadsDoBloco: () => [quad("nao-existe")],
    texturaDe: () => {
      throw new Error("404");
    },
    texturaDeReserva: (chave) => ({ reserva: chave }),
  });
  assert.equal(resultado.texturas["nao-existe"].reserva, "nao-existe");
});

test("o teto de blocos recusa uma cena grande antes de malhar", async () => {
  const { motor } = motorFalso();
  motor.definirVolumeDaCena(volumeVazio([4, 4, 4]));
  await assert.rejects(
    () => motor.malharCena({ limiteDeBlocos: 10 }),
    (erro) => erro.codigo === "CENA_GRANDE_DEMAIS" && /64/.test(erro.message),
  );
});

test("pintar e ler um bloco do volume", () => {
  const { motor } = motorFalso();
  motor.definirVolumeDaCena(volumeVazio([4, 4, 4]));
  const indice = motor.pintarBloco(1, 2, 3, "minecraft:stone");
  assert.equal(indice, 1);
  assert.equal(motor.lerBloco(1, 2, 3), "minecraft:stone");
  assert.equal(motor.lerBloco(0, 0, 0), "minecraft:air");
});

test("pintar fora do volume não muda nada e devolve -1", () => {
  const { motor } = motorFalso();
  assert.equal(motor.pintarBloco(99, 0, 0, "minecraft:stone"), -1);
  assert.equal(motor.lerBloco(99, 0, 0), null);
});

test("o ar reaproveita o índice 0 e um bloco já na paleta não duplica", () => {
  const { motor } = motorFalso();
  motor.definirVolumeDaCena(volumeVazio([2, 1, 1]));
  motor.pintarBloco(0, 0, 0, "minecraft:stone");
  motor.pintarBloco(1, 0, 0, "minecraft:stone");
  assert.deepEqual(motor.volumeDaCena.paleta, ["minecraft:air", "minecraft:stone"]);
  assert.equal(motor.pintarBloco(0, 0, 0, "minecraft:air"), 0);
  assert.equal(motor.volumeDaCena.dados[0], 0);
});

test("a cena salva volta pelo lerCena com o mesmo tamanho e os mesmos dados", () => {
  const { motor } = motorFalso();
  motor.definirVolumeDaCena(volumeVazio([4, 3, 4]));
  motor.pintarBloco(1, 0, 2, "minecraft:stone");
  motor.pintarBloco(2, 2, 3, "minecraft:dirt");
  const json = motor.salvarCena("teste");
  assert.equal(json.format, "dzbot.scene");
  assert.equal(json.version, 1);
  const lido = lerCena(json);
  assert.deepEqual(lido.volume.tamanho, [4, 3, 4]);
  assert.deepEqual([...lido.volume.dados], [...motor.volumeDaCena.dados]);
  assert.deepEqual(lido.volume.paleta, motor.volumeDaCena.paleta);
});

test("a cena salva leva a câmera quando ela é dada", () => {
  const { motor } = motorFalso();
  const json = motor.salvarCena("com-camera", { posicao: [0, 2, 6], alvo: [0, 1, 0] });
  assert.deepEqual(json.camera, { posicao: [0, 2, 6], alvo: [0, 1, 0] });
  assert.deepEqual(lerCena(json).camera, json.camera);

  const semCamera = motor.salvarCena("sem-camera");
  assert.equal("camera" in semCamera, false);
});

test("limpar a cena zera o volume e tira o grupo da cena", async () => {
  const { motor, cena } = motorFalso();
  await motor.carregarSchematic(schematicDeTeste(), {
    quadsDoBloco: () => [quad("pedra")],
    texturaDe: () => ({ id: "pedra" }),
  });
  motor.limparCena([3, 3, 3]);
  assert.deepEqual(motor.volumeDaCena.tamanho, [3, 3, 3]);
  assert.equal(cena.children.length, 0);
});

/* ── manifesto ──────────────────────────────────────────────────────── */

test("registrar e exportar um asset do manifesto", () => {
  const { motor } = motorFalso();
  motor.registrarAsset({ tipo: "animacao", id: "nova", arquivo: "importados/nova.json" });
  const manifesto = motor.exportarManifesto();
  assert.deepEqual(manifesto.assets, [{ tipo: "animacao", id: "nova", arquivo: "importados/nova.json" }]);
  assert.equal(motor.tem("animacao", "nova"), true);
});

test("um asset repetido é recusado", () => {
  const { motor } = motorFalso();
  motor.registrarAsset({ tipo: "animacao", id: "nova", arquivo: "a.json" });
  assert.throws(
    () => motor.registrarAsset({ tipo: "animacao", id: "nova", arquivo: "b.json" }),
    (erro) => erro.codigo === "ASSET_DUPLICADO",
  );
});

test("remover um asset limpa o manifesto e o cache", () => {
  const { motor } = motorFalso();
  motor.registrarAsset({ tipo: "animacao", id: "nova", arquivo: "a.json" });
  assert.equal(motor.removerAsset("animacao", "nova"), true);
  assert.equal(motor.tem("animacao", "nova"), false);
  assert.equal(motor.exportarManifesto().assets.length, 0);
  assert.equal(motor.removerAsset("animacao", "nova"), false, "já não existe");
});
