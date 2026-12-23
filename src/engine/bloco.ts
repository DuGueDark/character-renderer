/**
 * Modelos de bloco e `blockstates`.
 *
 * Um estado de bloco (ex.: `minecraft:oak_stairs[facing=north,half=bottom]`)
 * resolve para uma ou mais VARIANTES de modelo pelo `blockstates` JSON
 * (`variants` ou `multipart`). Cada variante aplica um giro de 90° graus e um
 * `uvlock` opcional aos quads do modelo.
 */

import { ErroDoMotor, exigirObjeto } from "./formato.js";
import type { QuadDaCaixa } from "./modelo.js";
import { rotacionarPonto } from "./modelo.js";

export interface VarianteJson {
  model: string;
  x?: number;
  y?: number;
  z?: number;
  uvlock?: boolean;
  weight?: number;
}

export type CondicaoJson =
  | string
  | { OR?: CondicaoJson[]; AND?: CondicaoJson[] }
  | Record<string, string | string[]>;

export interface BlockstateJson {
  variants?: Record<string, VarianteJson | VarianteJson[]>;
  multipart?: Array<{ when?: CondicaoJson; apply: VarianteJson | VarianteJson[] }>;
}

export interface VarianteResolvida {
  modelo: string;
  rotacao: [number, number, number];
  uvlock: boolean;
}

/** `"facing=north,half=bottom"` → `{ facing: "north", half: "bottom" }`. */
function parsearPropriedades(texto: string): Record<string, string> {
  const saida: Record<string, string> = {};
  if (texto.trim() === "") return saida;
  for (const par of texto.split(",")) {
    const [chave, valor] = par.split("=");
    if (chave !== undefined && valor !== undefined) saida[chave.trim()] = valor.trim();
  }
  return saida;
}

/**
 * Uma condição do `multipart` casa com as propriedades do bloco?
 *
 * Suporta a forma texto (`"a=b"`, `"a=b|c=d"` = OU, `"a=b,c=d"` = E), a forma
 * objeto `{ propriedade: "valor" }` e os combinadores `AND`/`OR`.
 */
export function condicaoCasa(
  condicao: CondicaoJson | undefined,
  propriedades: Record<string, string>,
): boolean {
  if (condicao === undefined) return true;
  if (typeof condicao === "string") {
    // "|" separa alternativas; cada alternativa é uma conjunção por ","
    return condicao.split("|").some((alternativa) => {
      const pares = parsearPropriedades(alternativa);
      return Object.entries(pares).every(([chave, valor]) => propriedades[chave] === valor);
    });
  }
  if (Array.isArray(condicao)) {
    // Lista solta = OU (a forma que o jogo usa dentro de OR)
    return condicao.some((entrada) => condicaoCasa(entrada, propriedades));
  }
  const combinadores = condicao as { OR?: CondicaoJson[]; AND?: CondicaoJson[] };
  if (Array.isArray(combinadores.OR)) {
    return combinadores.OR.some((entrada) => condicaoCasa(entrada, propriedades));
  }
  if (Array.isArray(combinadores.AND)) {
    return combinadores.AND.every((entrada) => condicaoCasa(entrada, propriedades));
  }
  return Object.entries(condicao).every(([chave, valor]) =>
    Array.isArray(valor)
      ? valor.includes(propriedades[chave])
      : propriedades[chave] === valor,
  );
}

function escolherVariante(
  variante: VarianteJson | VarianteJson[],
  aleatorio: () => number,
): VarianteJson {
  if (!Array.isArray(variante)) return variante;
  const pesos = variante.map((entrada) => Math.max(1, entrada.weight ?? 1));
  const total = pesos.reduce((soma, peso) => soma + peso, 0);
  let alvo = aleatorio() * total;
  for (let i = 0; i < variante.length; i += 1) {
    alvo -= pesos[i];
    if (alvo < 0) return variante[i];
  }
  return variante[variante.length - 1];
}

/**
 * As variantes de modelo de um estado de bloco.
 *
 * Em `variants`, vence a chave mais ESPECÍFICA (a que declara mais
 * propriedades) entre as que casam; a chave vazia é o coringa.
 * Em `multipart`, TODAS as partes que casam entram (é o que monta uma cerca).
 */
export function resolverBlockstate(
  blockstate: BlockstateJson,
  propriedades: Record<string, string>,
  aleatorio: () => number = () => 0,
): VarianteResolvida[] {
  const variantes: VarianteResolvida[] = [];

  if (blockstate.variants) {
    let melhor: { chave: string; valor: VarianteJson | VarianteJson[]; especificidade: number } | null =
      null;
    for (const [chave, valor] of Object.entries(blockstate.variants)) {
      const pares = parsearPropriedades(chave);
      const casa = Object.entries(pares).every(([propriedade, valorDaChave]) =>
        valorDaChave.split("|").includes(propriedades[propriedade]),
      );
      if (!casa) continue;
      const especificidade = Object.keys(pares).length;
      if (!melhor || especificidade > melhor.especificidade) {
        melhor = { chave, valor, especificidade };
      }
    }
    if (!melhor) {
      throw new ErroDoMotor(
        "VARIANTE_NAO_ENCONTRADA",
        `nenhuma variante casa com ${JSON.stringify(propriedades)}`,
        { campo: "variants" },
      );
    }
    variantes.push(...empacotar(escolherVariante(melhor.valor, aleatorio)));
  } else if (blockstate.multipart) {
    for (const parte of blockstate.multipart) {
      if (!condicaoCasa(parte.when, propriedades)) continue;
      variantes.push(...empacotar(escolherVariante(parte.apply, aleatorio)));
    }
  }
  return variantes;
}

function empacotar(variante: VarianteJson): VarianteResolvida[] {
  if (typeof variante.model !== "string") {
    throw new ErroDoMotor("CAMPO_AUSENTE", "variante sem model", { campo: "variants.model" });
  }
  return [
    {
      modelo: variante.model,
      rotacao: [variante.x ?? 0, variante.y ?? 0, variante.z ?? 0],
      uvlock: variante.uvlock === true,
    },
  ];
}

/**
 * Gira os quads de uma variante em torno do centro do bloco (8,8,8), em
 * passos de 90°, na ordem X → Y → Z (a mesma do jogo).
 *
 * `uvlock` gira o retângulo de UV junto com a face para a textura não rodar
 * no mundo. Limite documentado: o bloqueio de UV é implementado para os giros
 * em Y (os mais comuns: escadas, tocos, fornos virados); em X/Z as UVs ficam
 * como vieram.
 */
export function rotacionarQuads(
  quads: QuadDaCaixa[],
  rotacao: [number, number, number],
  uvlock: boolean,
): QuadDaCaixa[] {
  const [rx, ry, rz] = rotacao;
  if (rx === 0 && ry === 0 && rz === 0) return quads;
  const centro: [number, number, number] = [8, 8, 8];

  const girarNormal = (normal: [number, number, number]): [number, number, number] => {
    const girada = rotacionarPonto(normal, [0, 0, 0], [rx, ry, rz]);
    return girada.map((valor) => (Math.abs(valor) < 1e-6 ? 0 : valor > 0 ? 1 : -1)) as [
      number,
      number,
      number,
    ];
  };

  const girarUv = (uv: Array<[number, number]>): Array<[number, number]> => {
    if (!uvlock || ry === 0) return uv;
    const passos = ((Math.round(ry / 90) % 4) + 4) % 4;
    let atual = uv;
    for (let i = 0; i < passos; i += 1) atual = [atual[1], atual[2], atual[3], atual[0]];
    return atual;
  };

  return quads.map((quad) => ({
    ...quad,
    cantos: quad.cantos.map((canto) => rotacionarPonto(canto, centro, rotacao)),
    normal: girarNormal(quad.normal),
    cullface: quad.cullface,
    uv: girarUv(quad.uv),
  }));
}

/** Lê um `blockstates` JSON cru (sem validação de formato própria: é o do jogo). */
export function lerBlockstate(json: unknown, assetId = "blockstate"): BlockstateJson {
  const objeto = exigirObjeto(json, assetId);
  return objeto as BlockstateJson;
}
