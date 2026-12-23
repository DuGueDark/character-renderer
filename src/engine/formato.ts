/**
 * O erro do motor e a validação de formato dos assets.
 *
 * Regra: nenhum loader falha em silêncio. Todo erro diz o CÓDIGO, o asset e o
 * campo que o causou, para o host mostrar algo útil em vez de "deu erro".
 */

/** Erro tipado do motor. */
export class ErroDoMotor extends Error {
  /** Código estável (ex.: `FORMATO_INVALIDO`, `CAMPO_AUSENTE`). */
  readonly codigo: string;
  /** O id do asset que falhou, quando há um. */
  readonly assetId?: string;
  /** O campo (ou caminho) dentro do arquivo. */
  readonly campo?: string;

  constructor(
    codigo: string,
    mensagem: string,
    detalhe: { assetId?: string; campo?: string } = {},
  ) {
    const onde = [detalhe.assetId, detalhe.campo].filter(Boolean).join(" · ");
    super(onde ? `${mensagem} (${onde})` : mensagem);
    this.name = "ErroDoMotor";
    this.codigo = codigo;
    this.assetId = detalhe.assetId;
    this.campo = detalhe.campo;
  }
}

/** Os nomes de formato que o motor entende hoje. */
export const FORMATOS = {
  animacao: "dzbot.animation",
  cosmetico: "dzbot.cosmetic",
  item: "dzbot.item",
  bloco: "dzbot.block",
  cena: "dzbot.scene",
  manifesto: "dzbot.manifest",
} as const;

export type NomeDeFormato = (typeof FORMATOS)[keyof typeof FORMATOS];

/** A versão dos formatos que este pacote lê. */
export const VERSAO_DOS_FORMATOS = 1 as const;

export function exigirObjeto(valor: unknown, assetId: string): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw new ErroDoMotor("TIPO_INVALIDO", "o arquivo precisa ser um objeto JSON", { assetId });
  }
  return valor as Record<string, unknown>;
}

/**
 * Valida o cabeçalho `{ format, version }` de um arquivo.
 *
 * Recusa formato errado e versão desconhecida ANTES de qualquer campo ser
 * lido: um arquivo de outro tipo pode ter campos com o mesmo nome e passar
 * por engano.
 */
export function exigirFormato(
  json: unknown,
  formato: NomeDeFormato,
  assetId: string,
): Record<string, unknown> {
  const objeto = exigirObjeto(json, assetId);
  if (objeto.format !== formato) {
    throw new ErroDoMotor(
      "FORMATO_INVALIDO",
      `esperava o formato "${formato}", veio ${JSON.stringify(objeto.format)}`,
      { assetId, campo: "format" },
    );
  }
  if (objeto.version !== VERSAO_DOS_FORMATOS) {
    throw new ErroDoMotor(
      "VERSAO_NAO_SUPORTADA",
      `a versão ${JSON.stringify(objeto.version)} não é suportada (esta build lê a ${VERSAO_DOS_FORMATOS})`,
      { assetId, campo: "version" },
    );
  }
  return objeto;
}

/** Exige um campo e devolve o valor tipado. */
export function exigirCampo<T>(
  objeto: Record<string, unknown>,
  campo: string,
  assetId: string,
): T {
  const valor = objeto[campo];
  if (valor === undefined || valor === null) {
    throw new ErroDoMotor("CAMPO_AUSENTE", "campo obrigatório ausente", { assetId, campo });
  }
  return valor as T;
}

/** Um número finito (NaN e Infinity não passam). */
export function exigirNumero(valor: unknown, campo: string, assetId: string): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new ErroDoMotor("TIPO_INVALIDO", `esperava um número, veio ${JSON.stringify(valor)}`, {
      assetId,
      campo,
    });
  }
  return valor;
}

/** Uma string não vazia. */
export function exigirTexto(valor: unknown, campo: string, assetId: string): string {
  if (typeof valor !== "string" || valor.length === 0) {
    throw new ErroDoMotor("TIPO_INVALIDO", `esperava um texto, veio ${JSON.stringify(valor)}`, {
      assetId,
      campo,
    });
  }
  return valor;
}

/** Uma lista de três números (vetor). */
export function exigirVetor(
  valor: unknown,
  campo: string,
  assetId: string,
): [number, number, number] {
  if (
    !Array.isArray(valor) ||
    valor.length !== 3 ||
    valor.some((entrada) => typeof entrada !== "number" || !Number.isFinite(entrada))
  ) {
    throw new ErroDoMotor("TIPO_INVALIDO", "esperava [x, y, z] com três números", {
      assetId,
      campo,
    });
  }
  return [valor[0], valor[1], valor[2]];
}
