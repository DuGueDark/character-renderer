/**
 * Volume de blocos da cena e o mesher com culling.
 *
 * O volume é uma grade `x + z * largura + y * largura * profundidade` (ordem
 * YZX, a mesma do `.schem` do Sponge), com uma paleta de nomes: o índice 0 é o
 * ar. O mesher varre o volume, consulta os quads de cada bloco e descarta as
 * faces internas (as que têm vizinho opaco), agrupando o resultado por
 * textura.
 */

import type { QuadDaCaixa } from "./modelo.js";

export interface VolumeDaCena {
  tamanho: [number, number, number];
  /** Nome do bloco por índice (a posição 0 é o ar). */
  paleta: string[];
  dados: Uint16Array;
}

export function volumeVazio(tamanho: [number, number, number], paleta: string[] = ["minecraft:air"]): VolumeDaCena {
  const [x, y, z] = tamanho;
  return {
    tamanho: [x, y, z],
    paleta: [...paleta],
    dados: new Uint16Array(Math.max(0, x * y * z)),
  };
}

export function indiceNoVolume(volume: VolumeDaCena, x: number, y: number, z: number): number {
  const [largura, altura, profundidade] = volume.tamanho;
  if (x < 0 || y < 0 || z < 0 || x >= largura || y >= altura || z >= profundidade) return -1;
  return x + z * largura + y * largura * profundidade;
}

export function blocoEm(volume: VolumeDaCena, x: number, y: number, z: number): number {
  const indice = indiceNoVolume(volume, x, y, z);
  return indice < 0 ? -1 : volume.dados[indice];
}

export function definirBloco(volume: VolumeDaCena, x: number, y: number, z: number, bloco: number): void {
  const indice = indiceNoVolume(volume, x, y, z);
  if (indice < 0) return;
  volume.dados[indice] = bloco;
}

/** Registra um nome na paleta (ou acha o índice que já existe). */
export function indiceDaPaleta(volume: VolumeDaCena, nome: string): number {
  const existente = volume.paleta.indexOf(nome);
  if (existente >= 0) return existente;
  volume.paleta.push(nome);
  return volume.paleta.length - 1;
}

/** Uma região da cena em arquivo (`dzbot.scene`). */
export type RegiaoDaCena =
  | { tipo: "camada"; y: number; ate: number; bloco: number; de?: [number, number]; ate2?: [number, number] }
  | { tipo: "caixas"; blocos: Array<[number, number, number, number]> };

/**
 * Monta o volume a partir das regiões.
 *
 * `camada` preenche de `y` até `ate` (inclusive), opcionalmente limitada por
 * um retângulo `de`/`ate2` no plano XZ. `caixas` são pares
 * `[x, y, z, índice]`. O tamanho sai do maior índice usado + 1.
 */
export function volumeDasRegioes(regioes: RegiaoDaCena[], paleta: string[]): VolumeDaCena {
  let largura = 1;
  let altura = 1;
  let profundidade = 1;

  for (const regiao of regioes) {
    if (regiao.tipo === "camada") {
      const [x0, z0] = regiao.de ?? [0, 0];
      const [x1, z1] = regiao.ate2 ?? [x0, z0];
      largura = Math.max(largura, x1 + 1);
      profundidade = Math.max(profundidade, z1 + 1);
      altura = Math.max(altura, Math.max(regiao.y, regiao.ate) + 1);
    } else {
      for (const [x, y, z] of regiao.blocos) {
        largura = Math.max(largura, x + 1);
        altura = Math.max(altura, y + 1);
        profundidade = Math.max(profundidade, z + 1);
      }
    }
  }

  const volume = volumeVazio([largura, altura, profundidade], paleta);
  for (const regiao of regioes) {
    if (regiao.tipo === "camada") {
      const [x0, z0] = regiao.de ?? [0, 0];
      const [x1, z1] = regiao.ate2 ?? [largura - 1, profundidade - 1];
      const de = Math.min(regiao.y, regiao.ate);
      const ate = Math.max(regiao.y, regiao.ate);
      for (let y = de; y <= ate; y += 1) {
        for (let z = z0; z <= z1; z += 1) {
          for (let x = x0; x <= x1; x += 1) definirBloco(volume, x, y, z, regiao.bloco);
        }
      }
    } else {
      for (const [x, y, z, bloco] of regiao.blocos) definirBloco(volume, x, y, z, bloco);
    }
  }
  return volume;
}

/** Uma malha simples: os mesmos arrays que um BufferGeometry recebe. */
export interface MalhaSimples {
  posicoes: number[];
  normais: number[];
  uvs: number[];
  indices: number[];
}

export interface MalhaAgrupada {
  /** Geometria por chave de textura (`"minecraft:block/stone"`). */
  porTextura: Record<string, MalhaSimples>;
  totalDeQuads: number;
  /** Faces descartadas por terem vizinho opaco. */
  facesCortadas: number;
}

const OFFSET_DA_NORMAL: Record<string, [number, number, number]> = {
  "0,1,0": [0, 1, 0],
  "0,-1,0": [0, -1, 0],
  "0,0,1": [0, 0, 1],
  "0,0,-1": [0, 0, -1],
  "1,0,0": [1, 0, 0],
  "-1,0,0": [-1, 0, 0],
};

/**
 * Transforma o volume numa malha, uma por textura.
 *
 * `quadsDoBloco` devolve os quads de um índice da paleta (já com o giro da
 * variante aplicado); `opaco` decide se um vizinho esconde a face (padrão:
 * qualquer coisa que não seja ar).
 */
export function malharVolume(
  volume: VolumeDaCena,
  quadsDoBloco: (indice: number) => QuadDaCaixa[],
  opaco: (indice: number) => boolean = (indice) => indice !== 0,
): MalhaAgrupada {
  const [largura, altura, profundidade] = volume.tamanho;
  const porTextura: Record<string, MalhaSimples> = {};
  let totalDeQuads = 0;
  let facesCortadas = 0;

  const malhaDe = (chave: string | number): MalhaSimples => {
    const texto = String(chave);
    porTextura[texto] ??= { posicoes: [], normais: [], uvs: [], indices: [] };
    return porTextura[texto];
  };

  for (let y = 0; y < altura; y += 1) {
    for (let z = 0; z < profundidade; z += 1) {
      for (let x = 0; x < largura; x += 1) {
        const bloco = volume.dados[x + z * largura + y * largura * profundidade];
        if (bloco === 0) continue;
        const quads = quadsDoBloco(bloco);
        for (const quad of quads) {
          if (quad.cullface) {
            const normal = OFFSET_DA_NORMAL[quad.normal.join(",")];
            if (normal) {
              const vizinho = blocoEm(volume, x + normal[0], y + normal[1], z + normal[2]);
              if (vizinho > 0 && opaco(vizinho)) {
                facesCortadas += 1;
                continue;
              }
            }
          }
          const malha = malhaDe(quad.textura);
          const base = malha.posicoes.length / 3;
          quad.cantos.forEach((canto, i) => {
            malha.posicoes.push(x + canto[0] / 16, y + canto[1] / 16, z + canto[2] / 16);
            malha.normais.push(quad.normal[0], quad.normal[1], quad.normal[2]);
            malha.uvs.push(quad.uv[i][0] / 16, quad.uv[i][1] / 16);
          });
          malha.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
          totalDeQuads += 1;
        }
      }
    }
  }
  return { porTextura, totalDeQuads, facesCortadas };
}
