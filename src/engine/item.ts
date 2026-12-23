/**
 * Modelos de item do Minecraft: cadeia de `parent`, texturas, elementos e
 * transformações de `display`.
 *
 * O mesmo leitor serve para modelos de BLOCO (o JSON é o mesmo formato:
 * `parent`/`textures`/`elements`), por isso `resolverModelo` é genérico e o
 * `bloco.ts` o reaproveita.
 *
 * Um modelo sem `elements` é um SPRITE 2D (`builtin/generated`): a textura
 * `layer0` é extrudada em camadas 3D por `extrudarTextura` (a ideia do
 * minecraft-item-renderer do chaotischer, MIT).
 */

import { ErroDoMotor, exigirObjeto, exigirVetor } from "./formato.js";
import {
  quadsDoElemento,
  type ElementoDaCaixa,
  type FaceDaCaixa,
  type QuadDaCaixa,
} from "./modelo.js";

/**
 * Uma textura no JSON do modelo.
 *
 * Desde o 26.x o jogo também escreve um OBJETO com o caminho dentro de
 * `sprite` (mais sinalizadores, como `force_translucent`). Quem só desenha
 * precisa do caminho; o resto é ignorado.
 */
export type TexturaDoModeloJson =
  | string
  | { sprite?: string; force_translucent?: boolean };

/** O JSON de um modelo, como o resource pack o escreve. */
export interface ModeloJson {
  parent?: string;
  textures?: Record<string, TexturaDoModeloJson>;
  elements?: unknown[];
  display?: Record<string, TransformacaoDeDisplayJson>;
  gui_light?: "front" | "side";
  ambientocclusion?: boolean;
}

export interface TransformacaoDeDisplayJson {
  rotation?: number[];
  translation?: number[];
  scale?: number[];
}

export interface TransformacaoDeDisplay {
  rotacao: [number, number, number];
  translacao: [number, number, number];
  escala: [number, number, number];
}

export interface ModeloResolvido {
  id: string;
  texturas: Record<string, string>;
  elementos: ElementoDaCaixa[];
  display: Record<string, TransformacaoDeDisplay>;
  guiLight?: "front" | "side";
  /** Sem elementos: é um sprite 2D para extrudar. */
  plano: boolean;
}

function normalizarId(id: string): string {
  return id.includes(":") ? id : `minecraft:${id}`;
}

/** Lê um elemento do JSON do Minecraft (item ou bloco). */
export function lerElemento(
  json: unknown,
  indice: number,
  assetId: string,
): ElementoDaCaixa {
  const campo = `elements[${indice}]`;
  const objeto = exigirObjeto(json, assetId);
  const de = exigirVetor(objeto.from, `${campo}.from`, assetId);
  const ate = exigirVetor(objeto.to, `${campo}.to`, assetId);

  let origem: [number, number, number] = [0, 0, 0];
  let rotacao: [number, number, number] = [0, 0, 0];
  if (objeto.rotation !== undefined) {
    const giro = exigirObjeto(objeto.rotation, assetId);
    origem =
      giro.origin === undefined ? [0, 0, 0] : exigirVetor(giro.origin, `${campo}.rotation.origin`, assetId);
    const angulo = typeof giro.angle === "number" ? giro.angle : 0;
    const eixo = giro.axis;
    rotacao =
      eixo === "x" ? [angulo, 0, 0] : eixo === "y" ? [0, angulo, 0] : eixo === "z" ? [0, 0, angulo] : [0, 0, 0];
  }

  const faces: ElementoDaCaixa["faces"] = {};
  if (objeto.faces !== undefined) {
    const facesJson = exigirObjeto(objeto.faces, assetId);
    for (const [nome, definicao] of Object.entries(facesJson)) {
      if (!["down", "up", "north", "south", "west", "east"].includes(nome)) {
        throw new ErroDoMotor("FACE_DESCONHECIDA", `face ${JSON.stringify(nome)} não existe`, {
          assetId,
          campo: `${campo}.faces`,
        });
      }
      const face = exigirObjeto(definicao, assetId);
      if (face.texture === undefined) {
        throw new ErroDoMotor("CAMPO_AUSENTE", "face sem textura", {
          assetId,
          campo: `${campo}.faces.${nome}.texture`,
        });
      }
      faces[nome as FaceDaCaixa] = {
        uv: Array.isArray(face.uv) ? (face.uv as number[]) : undefined,
        textura: String(face.texture),
        cullface: face.cullface as FaceDaCaixa | undefined,
        rotacao: typeof face.rotation === "number" ? face.rotation : undefined,
        tintindex: typeof face.tintindex === "number" ? face.tintindex : undefined,
      };
    }
  }

  return { de, ate, origem, rotacao, faces };
}

function lerDisplay(
  json: Record<string, TransformacaoDeDisplayJson> | undefined,
  assetId: string,
): Record<string, TransformacaoDeDisplay> {
  const saida: Record<string, TransformacaoDeDisplay> = {};
  if (!json) return saida;
  for (const [perspectiva, transformacao] of Object.entries(json)) {
    const objeto = exigirObjeto(transformacao, assetId);
    const lerVetor = (valor: unknown, padrao: [number, number, number]): [number, number, number] =>
      Array.isArray(valor) && valor.length === 3
        ? [Number(valor[0]), Number(valor[1]), Number(valor[2])]
        : padrao;
    saida[perspectiva] = {
      rotacao: lerVetor(objeto.rotation, [0, 0, 0]),
      translacao: lerVetor(objeto.translation, [0, 0, 0]),
      escala: lerVetor(objeto.scale, [1, 1, 1]),
    };
  }
  return saida;
}

/**
 * Resolve um modelo seguindo a cadeia de `parent` (do ancestral ao filho).
 *
 * Texturas e `display` são mescladas (o filho vence campo a campo); os
 * elementos vêm do primeiro modelo que os definir (como no jogo). Um parent
 * que não está no catálogo é um modelo embutido do jogo (`item/generated`,
 * `block/block`…) e simplesmente não contribui.
 */
export function resolverModelo(
  id: string,
  modelos: Record<string, ModeloJson>,
): ModeloResolvido {
  const cadeia: Array<{ id: string; modelo: ModeloJson }> = [];
  const vistos = new Set<string>();
  let atual = normalizarId(id);
  while (true) {
    if (vistos.has(atual)) {
      throw new ErroDoMotor("CICLO_DE_PARENT", `a cadeia de parent de ${id} entra em ciclo em ${atual}`, {
        assetId: id,
        campo: "parent",
      });
    }
    vistos.add(atual);
    const modelo = modelos[atual] ?? modelos[atual.replace(/^minecraft:/, "")];
    if (!modelo) break;
    cadeia.unshift({ id: atual, modelo });
    if (modelo.parent === undefined) break;
    atual = normalizarId(modelo.parent);
  }

  if (cadeia.length === 0) {
    throw new ErroDoMotor("MODELO_NAO_ENCONTRADO", `o modelo ${id} não está no catálogo`, {
      assetId: id,
    });
  }

  const texturas: Record<string, string> = {};
  const display: Record<string, TransformacaoDeDisplay> = {};
  let elementos: ElementoDaCaixa[] = [];
  let guiLight: "front" | "side" | undefined;
  for (const { id: idDoModelo, modelo } of cadeia) {
    /*
     * A textura pode vir como texto ou como objeto `{ sprite }` (26.x). O
     * valor resolvido é sempre o caminho: um objeto vazando para o
     * `resolverTextura` quebra com "startsWith is not a function".
     */
    for (const [chave, valor] of Object.entries(modelo.textures ?? {})) {
      const caminho = typeof valor === "string" ? valor : valor?.sprite;
      if (typeof caminho === "string") texturas[chave] = caminho;
    }
    Object.assign(display, lerDisplay(modelo.display, idDoModelo));
    if (elementos.length === 0 && modelo.elements !== undefined) {
      elementos = modelo.elements.map((elemento, indice) => lerElemento(elemento, indice, idDoModelo));
    }
    if (modelo.gui_light !== undefined) guiLight = modelo.gui_light;
  }

  return {
    id: normalizarId(id),
    texturas,
    elementos,
    display,
    guiLight,
    plano: elementos.length === 0,
  };
}

/**
 * A textura final de uma chave de textura (`#layer0` → `minecraft:item/x`).
 *
 * A indireção (`"#texto"`) pode atravessar vários níveis e o valor final pode
 * ser um caminho sem namespaço (o padrão é `minecraft`).
 */
export function resolverTextura(modelo: ModeloResolvido, chave: string): string | null {
  let atual: string | undefined = chave;
  const vistos = new Set<string>();
  while (atual !== undefined && atual.startsWith("#")) {
    if (vistos.has(atual)) return null;
    vistos.add(atual);
    const proxima: unknown = modelo.texturas[atual.slice(1)];
    // Um valor que não é texto (objeto do 26.x que escapou) encerra a busca.
    atual = typeof proxima === "string" ? proxima : undefined;
  }
  if (atual === undefined) return null;
  return normalizarId(atual);
}

/** Os quads de um modelo com elementos (item ou bloco). */
export function quadsDoModelo(modelo: ModeloResolvido): QuadDaCaixa[] {
  return modelo.elementos.flatMap((elemento) => quadsDoElemento(elemento));
}

/* ─────────────────────────────────────────────────────────────────────────────
 * EMPUNHADURA: onde a mão pega cada item
 * ───────────────────────────────────────────────────────────────────────────── */

/** A máscara de opacidade de um sprite (para achar a área real do desenho). */
export interface MascaraDeSprite {
  largura: number;
  altura: number;
  /** `x` da esquerda, `y` do topo (a convenção da imagem). */
  opaco: (x: number, y: number) => boolean;
}

/** A caixa que um modelo ocupa, em 1/16 de bloco. */
export interface CaixaDoModelo {
  min: [number, number, number];
  max: [number, number, number];
}

/** Onde a mão segura e o quanto o modelo ocupa. */
export interface Empunhadura {
  /** O ponto da mão, em 1/16 de bloco, no espaço do modelo. */
  ponto: [number, number, number];
  caixa: CaixaDoModelo;
}

/**
 * As famílias de empunhadura por nome de item.
 *
 * `centro` é para o que se segura pelo meio (arco, escudo, tridente); o resto
 * se segura pela base (o cabo das ferramentas, o fundo de um bloco).
 */
export const EMPUNHADURA_CENTRO = [
  "bow",
  "crossbow",
  "trident",
  "mace",
  "shield",
  "fishing_rod",
  "carrot_on_a_stick",
  "warped_fungus_on_a_stick",
  "elytra",
  "bundle",
] as const;

/**
 * A caixa de um modelo.
 *
 * Com elementos, é a união dos cantos dos quads (a rotação do elemento já está
 * neles). Sem elementos é um sprite: a caixa sai da MÁSCARA (a área desenhada,
 * não a imagem inteira) ou da textura inteira quando não há máscara.
 */
export function caixaDoModelo(modelo: ModeloResolvido, mascara?: MascaraDeSprite): CaixaDoModelo {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const incluir = (canto: readonly number[]): void => {
    for (let eixo = 0; eixo < 3; eixo += 1) {
      min[eixo] = Math.min(min[eixo], canto[eixo]);
      max[eixo] = Math.max(max[eixo], canto[eixo]);
    }
  };
  for (const quad of quadsDoModelo(modelo)) for (const canto of quad.cantos) incluir(canto);
  if (Number.isFinite(min[0])) return { min, max };

  if (mascara) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let y = 0; y < mascara.altura; y += 1) {
      for (let x = 0; x < mascara.largura; x += 1) {
        if (!mascara.opaco(x, y)) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
    }
    if (Number.isFinite(x0)) {
      // A linha 0 da textura é o TOPO; o modelo usa y para cima.
      return {
        min: [x0, mascara.altura - y1, -0.5],
        max: [x1, mascara.altura - y0, 0.5],
      };
    }
  }

  const largura = mascara?.largura ?? 16;
  const altura = mascara?.altura ?? 16;
  return { min: [0, 0, -0.5], max: [largura, altura, 0.5] };
}

/** O nome curto do item (`minecraft:item/diamond_sword` → `diamond_sword`). */
function nomeCurtoDoItem(id: string): string {
  const semNamespace = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
  return semNamespace.includes("/") ? semNamespace.slice(semNamespace.lastIndexOf("/") + 1) : semNamespace;
}

/**
 * O ponto onde a mão segura o item.
 *
 * A família vem do NOME (o que é segurado pelo meio) e o ponto vem da
 * GEOMETRIA medida: base ou centro da caixa real do modelo. Assim cada item
 * tem a sua empunhadura sem uma tabela de 1300 linhas.
 */
export function pontoDeEmpunhadura(
  idDoItem: string,
  modelo: ModeloResolvido,
  mascara?: MascaraDeSprite,
): Empunhadura {
  const caixa = caixaDoModelo(modelo, mascara);
  const centro: [number, number, number] = [
    (caixa.min[0] + caixa.max[0]) / 2,
    (caixa.min[1] + caixa.max[1]) / 2,
    (caixa.min[2] + caixa.max[2]) / 2,
  ];
  const nome = nomeCurtoDoItem(idDoItem);
  const peloCentro = (EMPUNHADURA_CENTRO as readonly string[]).includes(nome);
  const ponto: [number, number, number] = peloCentro
    ? centro
    : [centro[0], caixa.min[1], centro[2]];
  return { ponto, caixa };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * EXTRUSÃO DE SPRITE (o item 2D vira camadas 3D)
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * Extruda uma máscara de pixels num bloco fino.
 *
 * Cada pixel opaco vira uma face da frente e uma de trás, mais as laterais nas
 * bordas em que o vizinho é transparente (as faces internas entre dois pixels
 * opacos não existem: é o mesmo culling da cena de blocos). O espaço é o do
 * pixel: 1 unidade = 1 pixel, x para a direita, y para cima, z na profundidade,
 * centrado em `z = 0`.
 */
export function extrudarTextura(
  largura: number,
  altura: number,
  opaco: (x: number, y: number) => boolean,
  profundidade = 1,
): QuadDaCaixa[] {
  const meia = profundidade / 2;
  const quads: QuadDaCaixa[] = [];
  const dentro = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < largura && y < altura && opaco(x, y);

  for (let py = 0; py < altura; py += 1) {
    for (let px = 0; px < largura; px += 1) {
      if (!opaco(px, py)) continue;
      const x0 = px;
      const x1 = px + 1;
      // y do modelo é para cima; a linha 0 da textura é o topo.
      const y1 = altura - py;
      const y0 = y1 - 1;
      const u0 = px;
      const u1 = px + 1;
      const v0 = py;
      const v1 = py + 1;

      // Frente (+Z) e costas (−Z).
      quads.push({
        face: "south",
        normal: [0, 0, 1],
        cantos: [
          [x0, y1, meia],
          [x0, y0, meia],
          [x1, y0, meia],
          [x1, y1, meia],
        ],
        uv: [
          [u0, v0],
          [u0, v1],
          [u1, v1],
          [u1, v0],
        ],
        textura: 0,
      });
      quads.push({
        face: "north",
        normal: [0, 0, -1],
        cantos: [
          [x1, y1, -meia],
          [x1, y0, -meia],
          [x0, y0, -meia],
          [x0, y1, -meia],
        ],
        uv: [
          [u1, v0],
          [u1, v1],
          [u0, v1],
          [u0, v0],
        ],
        textura: 0,
      });

      const lateral = (
        face: FaceDaCaixa,
        normal: [number, number, number],
        cantos: Array<[number, number, number]>,
        uv: Array<[number, number]>,
      ): void => {
        quads.push({ face, normal, cantos, uv, textura: 0 });
      };
      if (!dentro(px, py - 1)) {
        lateral(
          "up",
          [0, 1, 0],
          [
            [x0, y1, -meia],
            [x0, y1, meia],
            [x1, y1, meia],
            [x1, y1, -meia],
          ],
          [
            [u0, v0],
            [u0, v0],
            [u1, v0],
            [u1, v0],
          ],
        );
      }
      if (!dentro(px, py + 1)) {
        lateral(
          "down",
          [0, -1, 0],
          [
            [x0, y0, meia],
            [x0, y0, -meia],
            [x1, y0, -meia],
            [x1, y0, meia],
          ],
          [
            [u0, v1],
            [u0, v1],
            [u1, v1],
            [u1, v1],
          ],
        );
      }
      if (!dentro(px - 1, py)) {
        lateral(
          "west",
          [-1, 0, 0],
          [
            [x0, y1, meia],
            [x0, y0, meia],
            [x0, y0, -meia],
            [x0, y1, -meia],
          ],
          [
            [u0, v0],
            [u0, v1],
            [u0, v1],
            [u0, v0],
          ],
        );
      }
      if (!dentro(px + 1, py)) {
        lateral(
          "east",
          [1, 0, 0],
          [
            [x1, y1, -meia],
            [x1, y0, -meia],
            [x1, y0, meia],
            [x1, y1, meia],
          ],
          [
            [u1, v0],
            [u1, v1],
            [u1, v1],
            [u1, v0],
          ],
        );
      }
    }
  }
  return quads;
}
