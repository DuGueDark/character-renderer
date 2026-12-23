/**
 * Armadura vestida do Minecraft: geometria, UV e regras por espaço.
 *
 * ⭐ A FONTE É O BYTECODE do cliente 26.3 (`HumanoidModel.createMesh`,
 * `createBaseArmorMesh`, `createArmorMeshSet`, `ADULT_ARMOR_PARTS_PER_SLOT`,
 * `usesInnerModel` e `LayerDefinitions`), não uma suposição a partir do desenho:
 *   - o modelo da armadura É o humanóide (não existe `models/armor/*.json`);
 *   - as texturas moram em
 *     `textures/entity/equipment/humanoid/<material>.png` (capacete, peitoral,
 *     botas) e `.../humanoid_leggings/<material>.png` (calças);
 *   - só as calças usam a inflação INTERNA (0.5); o resto usa a EXTERNA (1.0);
 *   - as pernas da base ainda encolhem 0.1 (senão a bota briga com a calça).
 *
 * Este módulo é PURO (sem Three.js): ele descreve caixas e retângulos de
 * textura. Quem monta a malha é o adaptador Three.
 */

/** Os quatro espaços de equipamento do vanilla (`EquipmentSlot`). */
export type EspacoDeArmadura = "head" | "chest" | "legs" | "feet";

/** As partes do humanóide (os nomes do MODELO vanilla). */
export type ParteDaArmadura =
  | "head"
  | "body"
  | "leftArm"
  | "rightArm"
  | "leftLeg"
  | "rightLeg";

export interface CaixaDaArmadura {
  parte: ParteDaArmadura;
  /** O osso correspondente no GLB do character-renderer. */
  osso: string;
  /** Origem UV na textura 64×32, em texels (`CubeListBuilder.texOffs`). */
  uv: readonly [number, number];
  /** Tamanho da caixa em texels (`addBox`). */
  tamanho: readonly [number, number, number];
  /** Pivô da caixa em relação ao pivô do osso, em texels (modelo vanilla). */
  origem: readonly [number, number, number];
}

/**
 * As caixas de `HumanoidModel.createMesh` (medidas no bytecode).
 *
 * A origem é relativa ao pivô do osso: no vanilla o `PartPose` da cabeça é
 * (0,0,0) e o do braço direito, (-5,2,0) etc. Como aqui a caixa é FILHA do osso
 * do rig, o que vale é o delta em relação ao pivô.
 */
export const CAIXAS_DA_ARMADURA: readonly CaixaDaArmadura[] = [
  {
    parte: "head",
    osso: "Head",
    uv: [0, 0],
    tamanho: [8, 8, 8],
    origem: [-4, -8, -4],
  },
  {
    parte: "body",
    osso: "Body",
    uv: [16, 16],
    tamanho: [8, 12, 4],
    origem: [-4, 0, -2],
  },
  {
    parte: "rightArm",
    osso: "Right_Arm",
    uv: [40, 16],
    tamanho: [4, 12, 4],
    origem: [-3, -2, -2],
  },
  {
    parte: "leftArm",
    osso: "Left_Arm",
    uv: [40, 16],
    tamanho: [4, 12, 4],
    origem: [-1, -2, -2],
  },
  {
    parte: "rightLeg",
    osso: "Right_Leg",
    uv: [0, 16],
    tamanho: [4, 12, 4],
    origem: [-2, 0, -2],
  },
  {
    parte: "leftLeg",
    osso: "Left_Leg",
    uv: [0, 16],
    tamanho: [4, 12, 4],
    origem: [-2, 0, -2],
  },
];

/**
 * `ADULT_ARMOR_PARTS_PER_SLOT` (lido do `<clinit>` do `HumanoidModel`).
 *
 * ⚠️ As calças incluem o `body` (a cintura) — é por isso que a textura das
 * calças tem pixels na região do tronco. A capa da armadura não tem `hat`:
 * ele é irmão da cabeça na raiz do mesh e o `retainPartsAndChildren("head")`
 * o descarta.
 */
export const PARTES_POR_ESPACO: Record<EspacoDeArmadura, readonly ParteDaArmadura[]> = {
  head: ["head"],
  chest: ["body", "leftArm", "rightArm"],
  legs: ["leftLeg", "rightLeg", "body"],
  feet: ["leftLeg", "rightLeg"],
};

/** A textura 64×32 da armadura (o mesmo layout da pele do jogador). */
export const TAMANHO_DA_TEXTURA_DE_ARMADURA = { largura: 64, altura: 32 } as const;

/**
 * `usesInnerModel`: só as PERNAS usam o modelo interno (0.5).
 *
 * Lido do corpo do método: `return slot == EquipmentSlot.LEGS`.
 */
export function inflacaoDoEspaco(espaco: EspacoDeArmadura): number {
  return espaco === "legs" ? 0.5 : 1;
}

/**
 * O encolhimento extra das pernas (`createBaseArmorMesh`:
 * `deformation.extend(-0.1f)`).
 */
export const ENCOLHIMENTO_DAS_PERNA = -0.1;

/** Qual arquivo de textura cada espaço lê (`EquipmentClientInfo.LayerType`). */
export function camadaDaTextura(espaco: EspacoDeArmadura): "humanoid" | "humanoid_leggings" {
  return espaco === "legs" ? "humanoid_leggings" : "humanoid";
}

/** O caminho da textura dentro do jar (material como `diamond`). */
export function caminhoDaTextura(
  material: string,
  espaco: EspacoDeArmadura,
): string {
  const nome = material.replace(/^minecraft:/, "").replace(/_overlay$/, "");
  return `assets/minecraft/textures/entity/equipment/${camadaDaTextura(espaco)}/${nome}.png`;
}

export interface RetanguloUv {
  u: number;
  v: number;
  largura: number;
  altura: number;
}

export interface FacesDaCaixa {
  north: RetanguloUv;
  east: RetanguloUv;
  south: RetanguloUv;
  west: RetanguloUv;
  up: RetanguloUv;
  down: RetanguloUv;
}

/**
 * O layout de UV de uma caixa do Minecraft (`ModelPart.Cube` / `BoxUV`).
 *
 * É o mesmo desenho da pele: com `uv = (0,0)` e um cubo 8×8×8 a face da
 * frente cai em (8,8) e o topo em (8,0) — exatamente a tabela conhecida da
 * cabeça. A tira horizontal é [direita][frente][esquerda][costas], cada uma
 * com a sua largura, e o vanilla a ordena assim:
 *   - east  = (u, v+d)           lado do -X (o "direito" do jogador)
 *   - north = (u+d, v+d)         frente (+Z)
 *   - west  = (u+d+w, v+d)       lado do +X
 *   - south = (u+2d+w, v+d)      costas (-Z)
 *   - up    = (u+d, v)           topo
 *   - down  = (u+d+w, v)         base
 */
export function uvDaCaixa(
  u: number,
  v: number,
  largura: number,
  altura: number,
  profundidade: number,
): FacesDaCaixa {
  return {
    north: { u: u + profundidade, v: v + profundidade, largura, altura },
    east: { u, v: v + profundidade, largura: profundidade, altura },
    south: {
      u: u + 2 * profundidade + largura,
      v: v + profundidade,
      largura,
      altura,
    },
    west: {
      u: u + profundidade + largura,
      v: v + profundidade,
      largura: profundidade,
      altura,
    },
    up: { u: u + profundidade, v, largura, altura: profundidade },
    down: { u: u + profundidade + largura, v, largura, altura: profundidade },
  };
}

/** Os buffers de uma caixa: o que qualquer motor 3D precisa para desenhá-la. */
export interface MalhaDaCaixa {
  posicoes: number[];
  normais: number[];
  uvs: number[];
  indices: number[];
}

/**
 * Os 6 quads de uma caixa de armadura, com o UV do atlas 64×32.
 *
 * ⭐ É PURO de propósito: o adaptador Three e o demo montam a malha pelo
 * MESMO código, então o UV do atlas não pode divergir entre eles. Convenções:
 *   - unidade de saída: BLOCO (a caixa entra em texels e sai /16), como o GLB;
 *   - `u` cresce no sentido "visto de fora" de cada face (a frente com +X,
 *     a lateral direita com +Z…) e `v` para cima, compensando o `flipY`;
 *   - a ordem dos vértices é anti-horária vista de fora (normal para fora),
 *     que é o que o `FrontSide` desenha.
 */
export function malhaDaCaixa(peca: CaixaDaPeca): MalhaDaCaixa {
  const [ox, oy, oz] = peca.caixa.origem;
  const [largura, altura, profundidade] = peca.caixa.tamanho;
  const g = peca.inflacao;
  const x0 = ox - g;
  /*
   * ⭐ O ESPAÇO DO MODELO DO VANILLA TEM +Y PARA BAIXO (é o que faz a cabeça
   * ser `(-4,-8,-4) 8×8×8` em volta do pivô do pescoço). O nosso GLB tem +Y
   * para cima. Então a conversão é `y = -y - altura`: uma caixa em `[y, y+h]`
   * (descendo) vira `[-(y+h), -y]` (subindo).
   */
  const y0 = -(oy + altura) - g;
  const y1 = -oy + g;
  const z0 = oz - g;
  const x1 = ox + largura + g;
  const z1 = oz + profundidade + g;
  const { largura: larguraDaTextura, altura: alturaDaTextura } =
    TAMANHO_DA_TEXTURA_DE_ARMADURA;

  const posicoes: number[] = [];
  const normais: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  type Canto = readonly [number, number, number];
  const face = (
    retangulo: RetanguloUv,
    normal: Canto,
    cantos: readonly Canto[],
  ): void => {
    const base = posicoes.length / 3;
    const u0 = retangulo.u / larguraDaTextura;
    const u1 = (retangulo.u + retangulo.largura) / larguraDaTextura;
    /*
     * ⭐ CONVENÇÃO DA TEXTURA DO MINECRAFT: o v do modelo conta a partir do
     * TOPO da imagem e a textura é carregada com `flipY = false` (é o que o
     * `loadCharacterTexture` do pacote faz: a linha 0 da imagem é a linha 0
     * do buffer). Então v cresce para BAIXO, igual ao arquivo: o topo da face
     * (Y grande) recebe o v pequeno.
     */
    const v0 = (retangulo.v + retangulo.altura) / alturaDaTextura;
    const v1 = retangulo.v / alturaDaTextura;
    const uvDoCanto = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
    cantos.forEach((canto, i) => {
      posicoes.push(canto[0] / 16, canto[1] / 16, canto[2] / 16);
      normais.push(normal[0], normal[1], normal[2]);
      uvs.push(uvDoCanto[i][0], uvDoCanto[i][1]);
    });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  face(peca.faces.north, [0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
  face(peca.faces.south, [0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
  face(peca.faces.east, [-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
  face(peca.faces.west, [1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
  face(peca.faces.up, [0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
  face(peca.faces.down, [0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);

  /*
   * ⭐ OS OSSOS DO NOSSO GLB SÃO GIRADOS 180° EM Y em relação ao espaço do
   * modelo vanilla (medido em docs/RIG.md: local +x = mundo −x e local +z =
   * mundo −z). Sem esta volta, a "frente" da armadura (a janela do rosto, o
   * peitoral) cai nas costas do personagem. Uma rotação preserva a ordem dos
   * vértices, então o winding continua anti-horário visto de fora e pode ser
   * aplicada depois de montar as faces.
   */
  for (let i = 0; i < posicoes.length; i += 3) {
    posicoes[i] *= -1;
    posicoes[i + 2] *= -1;
  }
  for (let i = 0; i < normais.length; i += 3) {
    normais[i] *= -1;
    normais[i + 2] *= -1;
  }

  return { posicoes, normais, uvs, indices };
}

/**
 * O ajuste de cada caixa para o pivô dos NOSSOS ossos, em texels (Y para
 * cima), medido no GLB (`classic-player.glb`): o centro da caixa de pele de
 * cada parte menos o centro da caixa do vanilla.
 *
 * O GLB não usa os pivôs do modelo vanilla: o osso `Body` pivota no QUADRIL
 * (12 texels abaixo da origem do vanilla, que fica no pescoço), e os braços
 * pivotam 2 texels para dentro (o direito em +2, o esquerdo em −2). Cabeça e
 * pernas batem exatamente. Sem esta tabela, o peitoral cobre as pernas e as
 * mangas saem deslocadas para o meio do corpo.
 */
export const AJUSTE_DO_RIG: Record<ParteDaArmadura, readonly [number, number, number]> = {
  head: [0, 0, 0],
  body: [0, 12, 0],
  rightArm: [2, 0, 0],
  leftArm: [-2, 0, 0],
  rightLeg: [0, 0, 0],
  leftLeg: [0, 0, 0],
};

/**
 * O pivô de cada parte do humanóide no espaço do modelo, em texels e com Y
 * PARA CIMA (a mesma convenção da `malhaDaCaixa`): y=0 na linha do pescoço e
 * −24 nos pés. O vanilla escreve +Y para baixo (`arm (…,2,0)`, `leg
 * (…,12,0)`), então os valores de Y aqui são os negativos dos dele.
 */
export const PIVOS_DAS_PARTES: Record<ParteDaArmadura, readonly [number, number, number]> = {
  head: [0, 0, 0],
  body: [0, 0, 0],
  rightArm: [-5, -2, 0],
  leftArm: [5, -2, 0],
  rightLeg: [-1.9, -12, 0],
  leftLeg: [1.9, -12, 0],
};

export interface CaixaDaPeca {
  caixa: CaixaDaArmadura;
  /** Inflação efetiva em texels (já inclui o encolhimento da perna). */
  inflacao: number;
  faces: FacesDaCaixa;
}

/**
 * As caixas que uma peça desenha, com a inflação e os UV já resolvidos.
 *
 * `material` não muda a geometria (só a textura), então ele não entra aqui.
 */
export function caixasDaPeca(espaco: EspacoDeArmadura): readonly CaixaDaPeca[] {
  const partes = PARTES_POR_ESPACO[espaco];
  const inflacao = inflacaoDoEspaco(espaco);
  return CAIXAS_DA_ARMADURA.filter((caixa) => partes.includes(caixa.parte)).map(
    (caixa) => {
      const [largura, altura, profundidade] = caixa.tamanho;
      return {
        caixa,
        inflacao:
          inflacao + (caixa.parte === "leftLeg" || caixa.parte === "rightLeg"
            ? ENCOLHIMENTO_DAS_PERNA
            : 0),
        faces: uvDaCaixa(caixa.uv[0], caixa.uv[1], largura, altura, profundidade),
      };
    },
  );
}

/** Os materiais de armadura que o client 26.3 traz (medido na pasta do jar). */
export const MATERIAIS_DE_ARMADURA = [
  "leather",
  "chainmail",
  "copper",
  "iron",
  "gold",
  "diamond",
  "netherite",
  "turtle_scute",
] as const;

export type MaterialDeArmadura = (typeof MATERIAIS_DE_ARMADURA)[number];

/** O nome em português da peça, para a tela. */
export function nomeDaPeca(espaco: EspacoDeArmadura): string {
  return { head: "capacete", chest: "peitoral", legs: "calças", feet: "botas" }[espaco];
}
