/**
 * Cena de mundo em arquivo (`dzbot.scene` v1).
 *
 * Uma cena é uma paleta de blocos mais regiões (camadas e caixas) que viram um
 * `VolumeDaCena` pronto para o mesher, mais uma câmera opcional.
 */

import { ErroDoMotor, exigirCampo, exigirFormato, exigirNumero } from "./formato.js";
import { volumeDasRegioes, type RegiaoDaCena, type VolumeDaCena } from "./volume.js";

export interface CameraDaCena {
  posicao: [number, number, number];
  alvo: [number, number, number];
}

export interface CenaDoArquivo {
  id: string;
  camera?: CameraDaCena;
  volume: VolumeDaCena;
}

function lerVetorDeNumeros(valor: unknown, campo: string, assetId: string, tamanho: number): number[] {
  if (!Array.isArray(valor) || valor.length !== tamanho) {
    throw new ErroDoMotor("TIPO_INVALIDO", `esperava uma lista de ${tamanho} números`, {
      assetId,
      campo,
    });
  }
  return valor.map((entrada, indice) => exigirNumero(entrada, `${campo}[${indice}]`, assetId));
}

/** Lê e valida um `dzbot.scene` v1. */
export function lerCena(json: unknown, assetId = "cena"): CenaDoArquivo {
  const objeto = exigirFormato(json, "dzbot.scene", assetId);
  const id = String(exigirCampo<unknown>(objeto, "id", assetId));

  if (!Array.isArray(objeto.paleta) || objeto.paleta.length === 0) {
    throw new ErroDoMotor("CAMPO_AUSENTE", "a cena precisa de uma paleta", {
      assetId,
      campo: "paleta",
    });
  }
  const paleta = objeto.paleta.map((entrada, indice) =>
    typeof entrada === "string" && entrada.length > 0
      ? entrada
      : (() => {
          throw new ErroDoMotor("TIPO_INVALIDO", "a paleta precisa de nomes de bloco", {
            assetId,
            campo: `paleta[${indice}]`,
          });
        })(),
  );

  if (!Array.isArray(objeto.regioes)) {
    throw new ErroDoMotor("CAMPO_AUSENTE", "a cena precisa de regiões", {
      assetId,
      campo: "regioes",
    });
  }
  const regioes: RegiaoDaCena[] = objeto.regioes.map((entrada, indice) => {
    const campo = `regioes[${indice}]`;
    if (typeof entrada !== "object" || entrada === null) {
      throw new ErroDoMotor("TIPO_INVALIDO", "região precisa ser um objeto", { assetId, campo });
    }
    const regiao = entrada as Record<string, unknown>;
    const tipo = regiao.tipo;
    if (tipo === "camada") {
      const bloco = exigirNumero(regiao.bloco, `${campo}.bloco`, assetId);
      if (bloco >= paleta.length) {
        throw new ErroDoMotor(
          "INDICE_FORA_DA_PALETA",
          `bloco ${bloco} não existe na paleta (tem ${paleta.length})`,
          { assetId, campo: `${campo}.bloco` },
        );
      }
      const y = exigirNumero(regiao.y, `${campo}.y`, assetId);
      const ate = exigirNumero(regiao.ate, `${campo}.ate`, assetId);
      const retorno: RegiaoDaCena = { tipo: "camada", y, ate, bloco };
      if (regiao.de !== undefined) retorno.de = lerVetorDeNumeros(regiao.de, `${campo}.de`, assetId, 2) as [number, number];
      if (regiao.ate2 !== undefined) retorno.ate2 = lerVetorDeNumeros(regiao.ate2, `${campo}.ate2`, assetId, 2) as [number, number];
      return retorno;
    }
    if (tipo === "caixas") {
      if (!Array.isArray(regiao.blocos)) {
        throw new ErroDoMotor("TIPO_INVALIDO", "caixas precisa de uma lista de blocos", {
          assetId,
          campo: `${campo}.blocos`,
        });
      }
      const blocos = regiao.blocos.map((entradaBloco, i) => {
        const valores = lerVetorDeNumeros(entradaBloco, `${campo}.blocos[${i}]`, assetId, 4);
        if (valores[3] >= paleta.length) {
          throw new ErroDoMotor(
            "INDICE_FORA_DA_PALETA",
            `bloco ${valores[3]} não existe na paleta (tem ${paleta.length})`,
            { assetId, campo: `${campo}.blocos[${i}][3]` },
          );
        }
        return [valores[0], valores[1], valores[2], valores[3]] as [number, number, number, number];
      });
      return { tipo: "caixas", blocos };
    }
    throw new ErroDoMotor("VALOR_INVALIDO", `tipo de região desconhecido: ${JSON.stringify(tipo)}`, {
      assetId,
      campo: `${campo}.tipo`,
    });
  });

  let camera: CameraDaCena | undefined;
  if (objeto.camera !== undefined) {
    const crua = objeto.camera;
    if (typeof crua !== "object" || crua === null) {
      throw new ErroDoMotor("TIPO_INVALIDO", "camera precisa ser um objeto", { assetId, campo: "camera" });
    }
    const cameraJson = crua as Record<string, unknown>;
    camera = {
      posicao: lerVetorDeNumeros(cameraJson.posicao ?? [0, 2, 6], "camera.posicao", assetId, 3) as [number, number, number],
      alvo: lerVetorDeNumeros(cameraJson.alvo ?? [0, 1, 0], "camera.alvo", assetId, 3) as [number, number, number],
    };
  }

  return { id, camera, volume: volumeDasRegioes(regioes, paleta) };
}
