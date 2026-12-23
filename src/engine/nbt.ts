/**
 * Leitor de NBT (Named Binary Tag), o formato binário do Minecraft.
 *
 * É o que o `.schem` do Sponge usa por dentro. Puro: trabalha sobre bytes, sem
 * DOM nem Node. Valores:
 *
 *   - byte/short/int → number · long → bigint
 *   - float/double → number · string → string
 *   - byteArray → Uint8Array · intArray → Int32Array · longArray → BigInt64Array
 *   - list → array · compound → objeto
 */

import { ErroDoMotor } from "./formato.js";

export type NbtValor =
  | number
  | bigint
  | string
  | Uint8Array
  | Int32Array
  | BigInt64Array
  | NbtValor[]
  | { [chave: string]: NbtValor };

export interface NbtLido {
  nome: string;
  raiz: { [chave: string]: NbtValor };
}

class LeitorDeBytes {
  readonly view: DataView;
  posicao = 0;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get restam(): number {
    return this.bytes.byteLength - this.posicao;
  }

  u8(): number {
    if (this.restam < 1) throw new ErroDoMotor("NBT_TRUNCADO", "o NBT terminou no meio de um byte");
    const valor = this.view.getUint8(this.posicao);
    this.posicao += 1;
    return valor;
  }

  i8(): number {
    const valor = this.view.getInt8(this.posicao);
    this.posicao += 1;
    return valor;
  }

  i16(): number {
    const valor = this.view.getInt16(this.posicao, false);
    this.posicao += 2;
    return valor;
  }

  u16(): number {
    const valor = this.view.getUint16(this.posicao, false);
    this.posicao += 2;
    return valor;
  }

  i32(): number {
    const valor = this.view.getInt32(this.posicao, false);
    this.posicao += 4;
    return valor;
  }

  i64(): bigint {
    const valor = this.view.getBigInt64(this.posicao, false);
    this.posicao += 8;
    return valor;
  }

  f32(): number {
    const valor = this.view.getFloat32(this.posicao, false);
    this.posicao += 4;
    return valor;
  }

  f64(): number {
    const valor = this.view.getFloat64(this.posicao, false);
    this.posicao += 8;
    return valor;
  }

  texto(): string {
    const tamanho = this.u16();
    const pedaco = this.bytes.subarray(this.posicao, this.posicao + tamanho);
    this.posicao += tamanho;
    return new TextDecoder().decode(pedaco);
  }
}

const TAG_FIM = 0;
const TAG_BYTE = 1;
const TAG_SHORT = 2;
const TAG_INT = 3;
const TAG_LONG = 4;
const TAG_FLOAT = 5;
const TAG_DOUBLE = 6;
const TAG_BYTE_ARRAY = 7;
const TAG_STRING = 8;
const TAG_LIST = 9;
const TAG_COMPOUND = 10;
const TAG_INT_ARRAY = 11;
const TAG_LONG_ARRAY = 12;

function lerPayload(leitor: LeitorDeBytes, tipo: number): NbtValor {
  switch (tipo) {
    case TAG_BYTE:
      return leitor.i8();
    case TAG_SHORT:
      return leitor.i16();
    case TAG_INT:
      return leitor.i32();
    case TAG_LONG:
      return leitor.i64();
    case TAG_FLOAT:
      return leitor.f32();
    case TAG_DOUBLE:
      return leitor.f64();
    case TAG_BYTE_ARRAY: {
      const tamanho = leitor.i32();
      const inicio = leitor.posicao;
      leitor.posicao += tamanho;
      return leitor.bytes.slice(inicio, inicio + tamanho);
    }
    case TAG_STRING:
      return leitor.texto();
    case TAG_LIST: {
      const tipoDosItens = leitor.u8();
      const tamanho = leitor.i32();
      const itens: NbtValor[] = [];
      for (let i = 0; i < tamanho; i += 1) itens.push(lerPayload(leitor, tipoDosItens));
      return itens;
    }
    case TAG_COMPOUND: {
      const objeto: { [chave: string]: NbtValor } = {};
      while (true) {
        const tipoDoCampo = leitor.u8();
        if (tipoDoCampo === TAG_FIM) break;
        const nome = leitor.texto();
        objeto[nome] = lerPayload(leitor, tipoDoCampo);
      }
      return objeto;
    }
    case TAG_INT_ARRAY: {
      const tamanho = leitor.i32();
      const valores = new Int32Array(tamanho);
      for (let i = 0; i < tamanho; i += 1) valores[i] = leitor.i32();
      return valores;
    }
    case TAG_LONG_ARRAY: {
      const tamanho = leitor.i32();
      const valores = new BigInt64Array(tamanho);
      for (let i = 0; i < tamanho; i += 1) valores[i] = leitor.i64();
      return valores;
    }
    default:
      throw new ErroDoMotor("NBT_INVALIDO", `tipo de tag desconhecido: ${tipo}`);
  }
}

/** Lê um NBT já descomprimido. */
export function lerNbt(bytes: Uint8Array): NbtLido {
  const leitor = new LeitorDeBytes(bytes);
  const tipo = leitor.u8();
  if (tipo !== TAG_COMPOUND) {
    throw new ErroDoMotor("NBT_INVALIDO", `a raiz do NBT precisa ser um compound, veio o tipo ${tipo}`);
  }
  const nome = leitor.texto();
  const raiz = lerPayload(leitor, TAG_COMPOUND) as { [chave: string]: NbtValor };
  return { nome, raiz };
}

/** O NBT é gzip? (os `.schem` do Sponge são) */
export function pareceGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Descomprime gzip via `DecompressionStream` (existe no navegador moderno e no
 * Node 18+), sem importar `node:zlib` — assim o mesmo código roda nos dois.
 */
export async function descomprimirGzip(bytes: Uint8Array): Promise<Uint8Array> {
  const Alvo = globalThis as { DecompressionStream?: typeof DecompressionStream };
  if (typeof Alvo.DecompressionStream !== "function") {
    throw new ErroDoMotor(
      "SEM_DESCOMPRESSAO",
      "este ambiente não tem DecompressionStream: descomprima o arquivo antes de passar",
    );
  }
  const fluxo = new Alvo.DecompressionStream("gzip");
  const escritor = fluxo.writable.getWriter();
  void escritor.write(bytes as unknown as BufferSource);
  void escritor.close();
  const resposta = new Response(fluxo.readable);
  return new Uint8Array(await resposta.arrayBuffer());
}
