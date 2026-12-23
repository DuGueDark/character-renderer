/**
 * Leitor de `.schem` do Sponge (v2 e v3) para um volume da cena.
 *
 * O arquivo é NBT (quase sempre gzip): uma paleta de nomes de bloco e um array
 * de índices comprimidos em varints, na ordem YZX
 * (`índice = (y * Length + z) * Width + x`), a mesma do nosso `VolumeDaCena`.
 *
 * v2: raiz com `Palette`, `BlockData`, `Width`/`Height`/`Length`, `Offset`
 * v3: raiz com `Schematic: { Blocks: { Palette, Data }, Width…, Offset }`
 */

import { ErroDoMotor, } from "./formato.js";
import { descomprimirGzip, lerNbt, pareceGzip, type NbtValor } from "./nbt.js";
import { volumeVazio, type VolumeDaCena } from "./volume.js";

export interface SchematicLido {
  nome?: string;
  volume: VolumeDaCena;
  /** Deslocamento declarado pelo arquivo (em blocos). */
  offset: [number, number, number];
  dataVersion?: number;
}

function obter(objeto: { [chave: string]: NbtValor }, chave: string): NbtValor | undefined {
  return objeto[chave];
}

function exigirNumero(objeto: { [chave: string]: NbtValor }, chave: string, assetId: string): number {
  const valor = obter(objeto, chave);
  if (typeof valor !== "number") {
    throw new ErroDoMotor("CAMPO_AUSENTE", `o schematic não tem ${chave} numérico`, {
      assetId,
      campo: chave,
    });
  }
  return valor;
}

/** Lê varints sem sinal de um byteArray. */
export function lerVarints(bytes: Uint8Array, quantidade: number): Uint16Array {
  const saida = new Uint16Array(quantidade);
  let posicao = 0;
  for (let i = 0; i < quantidade; i += 1) {
    let valor = 0;
    let deslocamento = 0;
    while (true) {
      if (posicao >= bytes.length) {
        throw new ErroDoMotor("SCHEMATIC_TRUNCADO", "os BlockData acabaram antes dos blocos");
      }
      const byte = bytes[posicao];
      posicao += 1;
      valor |= (byte & 0x7f) << deslocamento;
      if ((byte & 0x80) === 0) break;
      deslocamento += 7;
    }
    saida[i] = valor;
  }
  return saida;
}

/**
 * Lê um schematic (aceita gzip ou NBT cru).
 *
 * A paleta do volume sai na ordem dos índices do arquivo (0 = ar, como o
 * formato do Sponge garante).
 */
export async function lerSchematic(bytes: Uint8Array, assetId = "schematic"): Promise<SchematicLido> {
  const nbt = pareceGzip(bytes) ? await descomprimirGzip(bytes) : bytes;
  const { raiz } = lerNbt(nbt);

  const versao = obter(raiz, "Version");
  const schematic =
    obter(raiz, "Schematic") !== undefined
      ? (obter(raiz, "Schematic") as { [chave: string]: NbtValor })
      : raiz;

  const largura = exigirNumero(schematic, "Width", assetId);
  const altura = exigirNumero(schematic, "Height", assetId);
  const profundidade = exigirNumero(schematic, "Length", assetId);

  const blocos =
    obter(schematic, "Blocks") !== undefined
      ? (obter(schematic, "Blocks") as { [chave: string]: NbtValor })
      : schematic;
  const paletaCrua = obter(blocos, "Palette");
  const dadosCrus = obter(blocos, "Data") ?? obter(blocos, "BlockData");
  if (typeof paletaCrua !== "object" || paletaCrua === null || Array.isArray(paletaCrua)) {
    throw new ErroDoMotor("CAMPO_AUSENTE", "o schematic não tem Palette", { assetId, campo: "Palette" });
  }
  if (!(dadosCrus instanceof Uint8Array)) {
    throw new ErroDoMotor("CAMPO_AUSENTE", "o schematic não tem BlockData/Data", {
      assetId,
      campo: "BlockData",
    });
  }

  const quantidade = largura * altura * profundidade;
  const dados = lerVarints(dadosCrus, quantidade);

  const paleta: string[] = [];
  for (const [nome, indice] of Object.entries(paletaCrua as { [chave: string]: NbtValor })) {
    if (typeof indice === "number") paleta[indice] = nome;
  }
  for (let i = 0; i < paleta.length; i += 1) paleta[i] ??= "minecraft:air";

  const volume = volumeVazio([largura, altura, profundidade], paleta.length ? paleta : ["minecraft:air"]);
  volume.dados.set(dados);

  const offsetCru = obter(schematic, "Offset") ?? obter(schematic, "Metadata");
  let offset: [number, number, number] = [0, 0, 0];
  if (offsetCru && typeof offsetCru === "object" && !Array.isArray(offsetCru)) {
    const objeto = offsetCru as { [chave: string]: NbtValor };
    const x = obter(objeto, "x") ?? obter(objeto, "WEOffsetX");
    const y = obter(objeto, "y") ?? obter(objeto, "WEOffsetY");
    const z = obter(objeto, "z") ?? obter(objeto, "WEOffsetZ");
    offset = [
      typeof x === "number" ? x : 0,
      typeof y === "number" ? y : 0,
      typeof z === "number" ? z : 0,
    ];
  }

  const dataVersion = obter(schematic, "DataVersion");
  return {
    nome: typeof versao === "number" ? `schematic v${versao}` : undefined,
    volume,
    offset,
    dataVersion: typeof dataVersion === "number" ? dataVersion : undefined,
  };
}
