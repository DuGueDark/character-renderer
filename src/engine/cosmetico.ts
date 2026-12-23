/**
 * Cosméticos: modelos presos a um osso do personagem (`dzbot.cosmetic` v1).
 *
 * O cosmético é um `.bbmodel` do Blockbench (ou um modelo inline) mais um
 * encaixe: em qual osso, com que deslocamento/rotação/escala. Vários
 * cosméticos podem viver no mesmo osso: cada um é um objeto próprio, anexado
 * por cima dos outros.
 */

import { ErroDoMotor, exigirCampo, exigirFormato, exigirNumero, exigirTexto, exigirVetor } from "./formato.js";
import { lerBbmodel, type ModeloDoBlockbench, type TexturaDoBlockbench } from "./bbmodel.js";
import type { ElementoDaCaixa } from "./modelo.js";

/** Onde um cosmético pode ser preso (os 6 ossos do rig). */
export const OSSOS_DO_COSMETICO = [
  "head",
  "body",
  "back",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
] as const;

export type OssoDoCosmetico = (typeof OSSOS_DO_COSMETICO)[number];

export interface Cosmetico {
  id: string;
  nome: string;
  osso: OssoDoCosmetico;
  /** Em 1/16 de bloco, no espaço do osso. */
  offset: [number, number, number];
  /** Graus nos eixos X, Y, Z. */
  rotacao: [number, number, number];
  escala: [number, number, number];
  texturas: TexturaDoBlockbench[];
  elementos: ElementoDaCaixa[];
}

/**
 * Lê um `dzbot.cosmetic`.
 *
 * O modelo pode vir embutido (`modelo` como objeto `.bbmodel`) ou ser
 * carregado antes pelo motor e entregue aqui (`modeloCarregado`) — o arquivo
 * aponta um caminho e quem resolve é o loader do motor.
 */
export function lerCosmetico(
  json: unknown,
  modeloCarregado: ModeloDoBlockbench | null = null,
  assetId = "cosmetico",
): Cosmetico {
  const objeto = exigirFormato(json, "dzbot.cosmetic", assetId);
  const id = exigirTexto(exigirCampo(objeto, "id", assetId), "id", assetId);
  const nome = objeto.nome === undefined ? id : String(objeto.nome);

  const osso = exigirTexto(exigirCampo(objeto, "osso", assetId), "osso", assetId);
  if (!(OSSOS_DO_COSMETICO as readonly string[]).includes(osso)) {
    throw new ErroDoMotor(
      "OSSO_DESCONHECIDO",
      `osso ${JSON.stringify(osso)} não existe (aceita ${OSSOS_DO_COSMETICO.join(", ")})`,
      { assetId, campo: "osso" },
    );
  }

  let modelo = modeloCarregado;
  if (objeto.modelo !== undefined && modelo === null) {
    if (typeof objeto.modelo !== "object" || objeto.modelo === null) {
      throw new ErroDoMotor(
        "MODELO_NAO_CARREGADO",
        "o cosmético aponta um arquivo de modelo; carregue-o antes (lerBbmodel) ou embuta o modelo",
        { assetId, campo: "modelo" },
      );
    }
    modelo = lerBbmodel(objeto.modelo, `${assetId}:modelo`);
  }

  const offset: [number, number, number] =
    objeto.offset === undefined ? [0, 0, 0] : exigirVetor(objeto.offset, "offset", assetId);
  const rotacao: [number, number, number] =
    objeto.rotacao === undefined ? [0, 0, 0] : exigirVetor(objeto.rotacao, "rotacao", assetId);
  const escala: [number, number, number] =
    objeto.escala === undefined ? [1, 1, 1] : exigirVetor(objeto.escala, "escala", assetId);

  return {
    id,
    nome,
    osso: osso as OssoDoCosmetico,
    offset,
    rotacao,
    escala,
    texturas: modelo?.texturas ?? [],
    elementos: modelo?.elementos ?? [],
  };
}

/** A resolução da textura do cosmético (para mapear UV em textura HD). */
export function resolucaoDoCosmetico(modelo: ModeloDoBlockbench | null): { largura: number; altura: number } {
  return modelo === null ? { largura: 16, altura: 16 } : { largura: modelo.resolucao.largura, altura: modelo.resolucao.altura };
}

/** Valida uma escala positiva (0 ou negativo colapsa o modelo). */
export function validarEscala(escala: [number, number, number], assetId = "cosmetico"): void {
  for (const [eixo, valor] of escala.entries()) {
    exigirNumero(valor, `escala[${eixo}]`, assetId);
    if (valor <= 0) {
      throw new ErroDoMotor("VALOR_INVALIDO", `escala[${eixo}] precisa ser positiva (${valor})`, {
        assetId,
        campo: `escala[${eixo}]`,
      });
    }
  }
}
