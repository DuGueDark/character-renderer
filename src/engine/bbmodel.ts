/**
 * Leitor do `.bbmodel` do Blockbench.
 *
 * O Blockbench guarda o modelo como uma lista de ELEMENTOS (caixas com faces e
 * UV) mais uma ÁRVORE de grupos (`outliner`). Aqui o resultado é a mesma
 * estrutura de caixa que os modelos de item/bloco usam (`ElementoDaCaixa`),
 * com as texturas separadas por índice.
 *
 * ⚠️ LIMITE CONHECIDO: a rotação de um GRUPO é aplicada aos cantos da caixa
 * (o elemento vira a caixa envolvente girada). Para os ângulos pequenos de
 * cosméticos (chapéus, asas) isso é fiel o bastante; um grupo com giro grande
 * perde a forma exata. A rotação PRÓPRIA do elemento é preservada.
 */

import {
  ErroDoMotor,
  exigirNumero,
  exigirObjeto,
  exigirTexto,
  exigirVetor,
} from "./formato.js";
import { FACES_DA_CAIXA, rotacionarPonto, type ElementoDaCaixa, type FaceDaCaixa } from "./modelo.js";

export interface TexturaDoBlockbench {
  nome: string;
  /** Data URI (textura embutida) ou caminho relativo. */
  origem: string;
}

export interface ModeloDoBlockbench {
  nome: string;
  resolucao: { largura: number; altura: number };
  elementos: ElementoDaCaixa[];
  texturas: TexturaDoBlockbench[];
}

interface ElementoCru {
  de: [number, number, number];
  ate: [number, number, number];
  origem: [number, number, number];
  rotacao: [number, number, number];
  faces: ElementoDaCaixa["faces"];
}

function lerElemento(cru: Record<string, unknown>, indice: number, assetId: string): ElementoCru {
  const campo = `elements[${indice}]`;
  const de = exigirVetor(cru.from, `${campo}.from`, assetId);
  const ate = exigirVetor(cru.to, `${campo}.to`, assetId);
  const origem: [number, number, number] =
    cru.origin === undefined ? [0, 0, 0] : exigirVetor(cru.origin, `${campo}.origin`, assetId);
  const rotacao: [number, number, number] =
    cru.rotation === undefined
      ? [0, 0, 0]
      : exigirVetor(cru.rotation, `${campo}.rotation`, assetId);

  const faces: ElementoDaCaixa["faces"] = {};
  if (cru.faces !== undefined) {
    const cruas = exigirObjeto(cru.faces, assetId);
    for (const face of FACES_DA_CAIXA) {
      const definicao = cruas[face];
      if (definicao === undefined) continue;
      const objeto = exigirObjeto(definicao, assetId);
      const uv = objeto.uv;
      faces[face] = {
        uv:
          uv === undefined
            ? undefined
            : Array.isArray(uv) && uv.length === 4
              ? uv.map((valor) => exigirNumero(valor, `${campo}.faces.${face}.uv`, assetId))
              : (() => {
                  throw new ErroDoMotor("TIPO_INVALIDO", "uv precisa de 4 números", {
                    assetId,
                    campo: `${campo}.faces.${face}.uv`,
                  });
                })(),
        textura: objeto.texture === undefined ? 0 : exigirNumero(objeto.texture, `${campo}.faces.${face}.texture`, assetId),
        cullface: (objeto.cullface as FaceDaCaixa | undefined) ?? undefined,
        rotacao: objeto.rotation === undefined ? undefined : exigirNumero(objeto.rotation, `${campo}.faces.${face}.rotation`, assetId),
        tintindex: objeto.tintindex === undefined ? undefined : exigirNumero(objeto.tintindex, `${campo}.faces.${face}.tintindex`, assetId),
      };
    }
  }
  return { de, ate, origem, rotacao, faces };
}

/**
 * Aplica a transformação acumulada dos grupos à caixa.
 *
 * Os 8 cantos são girados e o resultado é a caixa envolvente (ver o limite no
 * topo do arquivo); o elemento mantém a própria origem e rotação.
 */
function aplicarGrupo(
  caixa: { de: [number, number, number]; ate: [number, number, number] },
  origem: [number, number, number],
  rotacao: [number, number, number],
): void {
  if (rotacao.every((valor) => valor === 0)) return;
  const minimo: [number, number, number] = [Infinity, Infinity, Infinity];
  const maximo: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const x of [caixa.de[0], caixa.ate[0]]) {
    for (const y of [caixa.de[1], caixa.ate[1]]) {
      for (const z of [caixa.de[2], caixa.ate[2]]) {
        const ponto = rotacionarPonto([x, y, z], origem, rotacao);
        for (let eixo = 0; eixo < 3; eixo += 1) {
          minimo[eixo] = Math.min(minimo[eixo], ponto[eixo]);
          maximo[eixo] = Math.max(maximo[eixo], ponto[eixo]);
        }
      }
    }
  }
  caixa.de = minimo;
  caixa.ate = maximo;
}

interface GrupoDoOutliner {
  children?: unknown[];
  origin?: unknown;
  rotation?: unknown;
}

/**
 * Lê e valida um `.bbmodel`.
 *
 * O que não é usado do arquivo (animações do Blockbench, câmeras, UV de editor)
 * é ignorado de propósito: o cosmético só precisa de caixas, texturas e nomes.
 */
export function lerBbmodel(json: unknown, assetId = "bbmodel"): ModeloDoBlockbench {
  const objeto = exigirObjeto(json, assetId);
  const nome = objeto.name === undefined ? assetId : exigirTexto(objeto.name, "name", assetId);

  const resolucao = { largura: 16, altura: 16 };
  if (objeto.resolution !== undefined) {
    const resolucaoCrua = exigirObjeto(objeto.resolution, assetId);
    resolucao.largura = exigirNumero(resolucaoCrua.width, "resolution.width", assetId);
    resolucao.altura = exigirNumero(resolucaoCrua.height, "resolution.height", assetId);
  }

  const texturas: TexturaDoBlockbench[] = [];
  if (objeto.textures !== undefined) {
    if (!Array.isArray(objeto.textures)) {
      throw new ErroDoMotor("TIPO_INVALIDO", "textures precisa ser uma lista", {
        assetId,
        campo: "textures",
      });
    }
    objeto.textures.forEach((entrada, indice) => {
      const textura = exigirObjeto(entrada, assetId);
      texturas.push({
        nome: textura.name === undefined ? `texture_${indice}` : String(textura.name),
        origem: String(textura.source ?? textura.path ?? ""),
      });
    });
  }

  const elementos: ElementoDaCaixa[] = [];
  const elementosCrus = objeto.elements;
  if (elementosCrus !== undefined) {
    if (!Array.isArray(elementosCrus)) {
      throw new ErroDoMotor("TIPO_INVALIDO", "elements precisa ser uma lista", {
        assetId,
        campo: "elements",
      });
    }
    elementosCrus.forEach((entrada, indice) => {
      const elemento = lerElemento(exigirObjeto(entrada, assetId), indice, assetId);
      elementos.push({
        de: elemento.de,
        ate: elemento.ate,
        origem: elemento.origem,
        rotacao: elemento.rotacao,
        faces: elemento.faces,
        nome: String((entrada as Record<string, unknown>).name ?? `elemento_${indice}`),
      });
    });

    /*
     * Os grupos do outliner giram os filhos: acumula a transformação de cada
     * grupo e aplica ao elemento quando ele aparece como filho.
     */
    const aplicarNosFilhos = (
      grupo: GrupoDoOutliner,
      origemPai: [number, number, number],
      rotacaoPai: [number, number, number],
    ): void => {
      const origem =
        grupo.origin === undefined ? origemPai : exigirVetor(grupo.origin, "outliner.origin", assetId);
      const rotacaoDoGrupo =
        grupo.rotation === undefined ? [0, 0, 0] : exigirVetor(grupo.rotation, "outliner.rotation", assetId);
      // Soma dos Eulers (aprox.): a rotação do pai entra antes da do grupo.
      const rotacao: [number, number, number] = [
        rotacaoPai[0] + rotacaoDoGrupo[0],
        rotacaoPai[1] + rotacaoDoGrupo[1],
        rotacaoPai[2] + rotacaoDoGrupo[2],
      ];
      for (const filho of grupo.children ?? []) {
        if (typeof filho === "string") {
          const indice = elementosCrus.findIndex(
            (elemento) => (elemento as Record<string, unknown>).uuid === filho,
          );
          if (indice >= 0) aplicarGrupo(elementos[indice], origem, rotacao);
        } else if (filho && typeof filho === "object") {
          aplicarNosFilhos(filho as GrupoDoOutliner, origem, rotacao);
        }
      }
    };
    if (Array.isArray(objeto.outliner)) {
      for (const entrada of objeto.outliner) {
        if (entrada && typeof entrada === "object") {
          aplicarNosFilhos(entrada as GrupoDoOutliner, [0, 0, 0], [0, 0, 0]);
        }
      }
    }
  }

  return { nome, resolucao, elementos, texturas };
}
