/**
 * Leitura de um resource pack do Minecraft: modelos de item/bloco e
 * `blockstates`.
 *
 * O pacote não traz nenhum asset do jogo: o host fornece os arquivos (o zip do
 * client, uma pasta do pack, ou um objeto em memória) e esta classe resolve as
 * cadeias de `parent` buscando os arquivos que existirem no pack.
 */

import { ErroDoMotor } from "./formato.js";
import { lerBlockstate, resolverBlockstate, type BlockstateJson, type VarianteResolvida } from "./bloco.js";
import { resolverModelo, type ModeloJson, type ModeloResolvido } from "./item.js";

export interface OpcoesDoPacote {
  /** Lê um arquivo do pack por caminho relativo à raiz. */
  lerArquivo: (caminho: string) => Promise<unknown>;
  /** Prefixo dos caminhos (padrão `assets/minecraft`). */
  raiz?: string;
}

/** Modelo de item ou de bloco: os dois vivem em `models/` com o mesmo JSON. */
export type TipoDeModelo = "item" | "block";

export class PacoteDeAssets {
  readonly raiz: string;
  private readonly lerArquivo: (caminho: string) => Promise<unknown>;
  private readonly cache = new Map<string, Promise<Record<string, unknown> | null>>();

  constructor(opcoes: OpcoesDoPacote) {
    this.raiz = (opcoes.raiz ?? "assets/minecraft").replace(/\/$/, "");
    this.lerArquivo = opcoes.lerArquivo;
  }

  /**
   * Lê um JSON do pack, ou `null` quando o arquivo não existe.
   *
   * A ausência é normal na cadeia de `parent` (os modelos embutidos do jogo não
   * têm arquivo), então ela não é erro; o que não pode é confundir ausência com
   * conteúdo vazio.
   */
  lerJson(caminho: string): Promise<Record<string, unknown> | null> {
    const existente = this.cache.get(caminho);
    if (existente) return existente;
    const leitura = (async () => {
      try {
        const valor = await this.lerArquivo(`${this.raiz}/${caminho}`);
        if (typeof valor === "string") return JSON.parse(valor) as Record<string, unknown>;
        if (valor instanceof Uint8Array) {
          return JSON.parse(new TextDecoder().decode(valor)) as Record<string, unknown>;
        }
        return (valor ?? null) as Record<string, unknown> | null;
      } catch {
        return null;
      }
    })();
    this.cache.set(caminho, leitura);
    return leitura;
  }

  /** Esquece o que foi lido (trocar o pack atrás do leitor). */
  limparCache(): void {
    this.cache.clear();
  }

  /**
   * Resolve um modelo (item ou bloco) com a cadeia de `parent`.
   *
   * O `parent` do JSON já é um caminho em `models/` (`item/handheld`,
   * `block/block`), então cada ancestral é buscado direto. Um modelo que não
   * existe é erro: é o id que o host pediu.
   */
  async modelo(tipo: TipoDeModelo, id: string): Promise<ModeloResolvido> {
    return this.resolverCaminho(`models/${tipo}/${id}.json`, `minecraft:${tipo}/${id}`, id);
  }

  /**
   * Resolve um modelo por CAMINHO dentro de `models/`.
   *
   * As referências do jogo já vêm com a pasta (`block/oak_log` no blockstate,
   * `item/handheld` no parent), então quem chama decide o caminho inteiro.
   */
  private async resolverCaminho(
    caminhoInicial: string,
    chaveInicial: string,
    assetId: string,
  ): Promise<ModeloResolvido> {
    const inicial = await this.lerJson(caminhoInicial);
    if (!inicial) {
      throw new ErroDoMotor("MODELO_NAO_ENCONTRADO", `o modelo ${chaveInicial} não existe no pack`, {
        assetId,
        campo: caminhoInicial,
      });
    }

    const modelos: Record<string, ModeloJson> = {};
    const registrar = (chave: string, modelo: Record<string, unknown>): void => {
      modelos[chave] = modelo as ModeloJson;
    };
    registrar(chaveInicial, inicial);

    let parent = inicial.parent;
    const vistos = new Set<string>([chaveInicial]);
    while (typeof parent === "string") {
      const chave = parent.includes(":") ? parent : `minecraft:${parent}`;
      if (vistos.has(chave)) break; // ciclo: o resolverModelo reclama dele
      vistos.add(chave);
      const caminho = parent.replace(/^minecraft:/, "");
      const json = await this.lerJson(`models/${caminho}.json`);
      if (!json) break; // modelo embutido do jogo (item/generated…)
      registrar(chave, json);
      parent = json.parent;
    }

    return resolverModelo(chaveInicial, modelos);
  }

  /** O `blockstates` de um bloco (null quando o pack não tem). */
  async blockstate(id: string): Promise<BlockstateJson | null> {
    const json = await this.lerJson(`blockstates/${id}.json`);
    return json ? lerBlockstate(json, id) : null;
  }

  /**
   * Um estado de bloco resolvido: as variantes que casam e os modelos delas.
   *
   * Sem propriedades, as do PRIMEIRO variant do arquivo são usadas (é o
   * estado "padrão" que o pack desenha).
   */
  async estadoDeBloco(
    id: string,
    propriedades?: Record<string, string>,
  ): Promise<{ variantes: VarianteResolvida[]; modelos: ModeloResolvido[] }> {
    const blockstate = await this.blockstate(id);
    if (!blockstate) {
      throw new ErroDoMotor("BLOCKSTATE_NAO_ENCONTRADO", `não há blockstates para ${id}`, {
        assetId: id,
      });
    }
    let props = propriedades;
    if (!props) {
      const primeiraChave = Object.keys(blockstate.variants ?? {})[0] ?? "";
      props = {};
      for (const par of primeiraChave.split(",")) {
        const [chave, valor] = par.split("=");
        if (chave && valor) props[chave] = valor;
      }
    }
    const variantes = resolverBlockstate(blockstate, props);
    const modelos: ModeloResolvido[] = [];
    for (const variante of variantes) {
      const caminho = variante.modelo.replace(/^minecraft:/, "");
      modelos.push(await this.resolverCaminho(`models/${caminho}.json`, `minecraft:${caminho}`, id));
    }
    return { variantes, modelos };
  }

  /** O caminho (no pack) da textura de uma referência já resolvida. */
  caminhoDaTextura(referencia: string): string {
    return `${this.raiz}/textures/${referencia.replace(/^minecraft:/, "")}.png`;
  }
}

/** Cria o leitor de pack com o carregador de arquivos do host. */
export function criarPacoteDeAssets(opcoes: OpcoesDoPacote): PacoteDeAssets {
  return new PacoteDeAssets(opcoes);
}
