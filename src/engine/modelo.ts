/**
 * Geometria de caixa compartilhada pelos modelos de item, de bloco e do
 * Blockbench.
 *
 * Uma caixa do Minecraft é `de`/`ate` em 1/16 de bloco, com uma face por lado.
 * Cada face vira um QUAD com 4 cantos, normal própria e UV no espaço 0..16 da
 * textura. A ordem dos cantos é anti-horária vista DE FORA, então o índice
 * padrão `[0,1,2, 0,2,3]` já sai com a frente para fora.
 *
 * ⭐ A CONVENÇÃO DE UV É A DO MINECRAFT: o retângulo `[u1,v1,u2,v2]` é mapeado
 * com o canto (u1,v1) no TOPO-ESQUERDA da face como ela é vista de fora (a
 * mesma convenção que a `malhaDaCaixa` da armadura usa, com o v contado a
 * partir do topo da imagem). Os eixos por face:
 *
 *   - norte/up/down seguem o eixo X na horizontal, sul também;
 *   - leste/oeste seguem o eixo Z;
 *   - o v é vertical (Y) nas faces laterais e Z no topo/fundo.
 */

export const FACES_DA_CAIXA = ["down", "up", "north", "south", "west", "east"] as const;

export type FaceDaCaixa = (typeof FACES_DA_CAIXA)[number];

export interface FaceDoElemento {
  /** Retângulo de UV no espaço 0..16 da textura. */
  uv?: readonly number[];
  /** Chave da textura no modelo (`"#all"`) ou índice (Blockbench). */
  textura: string | number;
  cullface?: FaceDaCaixa;
  /** Giro da textura na face: 0, 90, 180 ou 270. */
  rotacao?: number;
  tintindex?: number;
}

export interface ElementoDaCaixa {
  de: [number, number, number];
  ate: [number, number, number];
  origem?: readonly [number, number, number];
  /** Giro em graus nos eixos X, Y, Z (aplicado em torno de `origem`). */
  rotacao?: readonly [number, number, number];
  faces: Partial<Record<FaceDaCaixa, FaceDoElemento>>;
  nome?: string;
}

export interface QuadDaCaixa {
  face: FaceDaCaixa;
  normal: [number, number, number];
  /** 4 cantos, anti-horários vistos de fora. */
  cantos: Array<[number, number, number]>;
  /** 4 UVs, na mesma ordem dos cantos, no espaço 0..16. */
  uv: Array<[number, number]>;
  textura: string | number;
  cullface?: FaceDaCaixa;
  tintindex?: number;
}

type Canto = [number, number, number];

/** Roda `ponto` em torno de `origem` por um Euler XYZ em graus. */
export function rotacionarPonto(
  ponto: readonly [number, number, number],
  origem: readonly [number, number, number],
  rotacao: readonly [number, number, number],
): [number, number, number] {
  const [rx, ry, rz] = rotacao.map((valor) => (valor * Math.PI) / 180);
  if (rx === 0 && ry === 0 && rz === 0) return [ponto[0], ponto[1], ponto[2]];
  let [x, y, z] = [ponto[0] - origem[0], ponto[1] - origem[1], ponto[2] - origem[2]];
  // Z, depois Y, depois X (a ordem do Euler XYZ do Three).
  if (rz !== 0) {
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  }
  if (ry !== 0) {
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  }
  if (rx !== 0) {
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  }
  return [x + origem[0], y + origem[1], z + origem[2]];
}

/**
 * Os quads de uma caixa, já com o giro do elemento aplicado.
 *
 * Uma face só existe se o modelo a declarar (é o que faz uma caixa ser um
 * plano, como as folhas de item).
 */
export function quadsDoElemento(elemento: ElementoDaCaixa): QuadDaCaixa[] {
  const [x0, y0, z0] = elemento.de;
  const [x1, y1, z1] = elemento.ate;
  const origem = elemento.origem ?? [0, 0, 0];
  const rotacao = elemento.rotacao ?? [0, 0, 0];
  const gira = (canto: Canto): Canto => rotacionarPonto(canto, origem, rotacao);

  /*
   * [topo-esquerda, baixo-esquerda, baixo-direita, topo-direita] vistos DE
   * FORA (anti-horário), e a normal de cada face.
   */
  const tabela: Record<
    FaceDaCaixa,
    { normal: [number, number, number]; cantos: [Canto, Canto, Canto, Canto] }
  > = {
    north: {
      normal: [0, 0, -1],
      cantos: [
        [x1, y1, z0],
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
      ],
    },
    south: {
      normal: [0, 0, 1],
      cantos: [
        [x0, y1, z1],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
      ],
    },
    east: {
      normal: [1, 0, 0],
      cantos: [
        [x1, y1, z1],
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
      ],
    },
    west: {
      normal: [-1, 0, 0],
      cantos: [
        [x0, y1, z0],
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
      ],
    },
    up: {
      normal: [0, 1, 0],
      cantos: [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
    },
    down: {
      normal: [0, -1, 0],
      cantos: [
        [x0, y0, z0],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y0, z0],
      ],
    },
  };

  const quads: QuadDaCaixa[] = [];
  for (const face of FACES_DA_CAIXA) {
    const definicao = elemento.faces[face];
    if (!definicao) continue;
    const { normal, cantos } = tabela[face];
    const girou = rotacao.some((valor) => valor !== 0);
    const normalGirada: [number, number, number] = girou
      ? rotacionarPonto(normal, [0, 0, 0], rotacao).map((valor) =>
          Math.round(valor) === 0 ? 0 : valor > 0 ? 1 : -1,
        ) as [number, number, number]
      : normal;

    const uv = definirUv(definicao.uv, definicao.rotacao);
    quads.push({
      face,
      normal: normalGirada,
      cantos: cantos.map(gira),
      uv,
      textura: definicao.textura,
      cullface: definicao.cullface,
      tintindex: definicao.tintindex,
    });
  }
  return quads;
}

/**
 * As 4 UVs de uma face, na ordem dos cantos [topo-esq, baixo-esq, baixo-dir,
 * topo-dir].
 *
 * O retângulo `[u1,v1,u2,v2]` é ESTICADO sobre a face inteira (é o que o jogo
 * faz: o tamanho do retângulo no arquivo não limita nada). Sem `uv`, a face
 * usa a textura toda. `rotacao` gira as UVs na face em passos de 90°.
 */
function definirUv(
  uv: readonly number[] | undefined,
  rotacao: number | undefined,
): Array<[number, number]> {
  const [u1, v1, u2, v2] = uv && uv.length === 4 ? uv : [0, 0, 16, 16];
  const cantos: Array<[number, number]> = [
    [u1, v1],
    [u1, v2],
    [u2, v2],
    [u2, v1],
  ];
  const giros = (((Math.round((rotacao ?? 0) / 90) % 4) + 4) % 4);
  for (let i = 0; i < giros; i += 1) cantos.unshift(cantos.pop() as [number, number]);
  return cantos;
}
