/**
 * O motor: registro de loaders, plugins, manifesto e cache de assets.
 *
 * O motor é o ponto de entrada da engine (`createMinecraftEngine`). Ele não
 * sabe desenhar: o adaptador Three da cena é do host (ou da ponte em
 * `three.ts`). O que ele dona é o CICLO DE VIDA dos assets: um manifesto
 * declara `{ tipo, id, arquivo }`, um loader por tipo transforma o arquivo no
 * valor tipado, e o cache garante que cada asset é lido uma vez.
 *
 * Ele já nasce com os loaders dos formatos próprios (`animacao`, `cena` e
 * `cosmetico`), então "carregar o meu conteúdo" é uma chamada.
 */

import { ErroDoMotor, exigirFormato } from "./formato.js";
import { lerAnimacao, TocadorDeAnimacoes, type Animacao } from "./animacao.js";
import { lerBbmodel } from "./bbmodel.js";
import { lerCena, type CenaDoArquivo } from "./cena.js";
import { lerCosmetico, type Cosmetico } from "./cosmetico.js";

/** Os tipos de asset que o motor conhece. */
export const TIPOS_DE_ASSET = ["animacao", "cosmetico", "item", "bloco", "cena"] as const;

export type TipoDeAsset = (typeof TIPOS_DE_ASSET)[number];

export interface EntradaDoAsset {
  tipo: TipoDeAsset;
  id: string;
  /** O caminho declarado no manifesto (já com a base aplicada). */
  arquivo: string;
  /** O JSON/bytes do arquivo. */
  conteudo: unknown;
}

export type LoaderDoAsset<T = unknown> = (entrada: EntradaDoAsset, motor: MinecraftEngine) => T | Promise<T>;

export interface AssetDoManifesto {
  tipo: TipoDeAsset;
  id: string;
  arquivo: string;
}

export interface Manifesto {
  format: "dzbot.manifest";
  version: 1;
  assets: AssetDoManifesto[];
}

export interface PluginDoMotor {
  id: string;
  setup(motor: MinecraftEngine): void;
}

export interface OpcoesDoMotor {
  /** Namespace Three do host (o motor não importa Three). */
  three?: unknown;
  /** Canvas do host (opcional: só quando o motor dirige a tela). */
  canvas?: unknown;
  plugins?: PluginDoMotor[];
  /** Lê um arquivo por caminho. Padrão: `fetch` (navegador/Node 18+). */
  lerArquivo?: (caminho: string) => Promise<unknown>;
  /** Prefixo aplicado aos caminhos do manifesto (ex.: `/content/`). */
  base?: string;
}

async function lerArquivoPadrao(caminho: string): Promise<unknown> {
  if (typeof fetch !== "function") {
    throw new ErroDoMotor(
      "SEM_LEITOR",
      "este ambiente não tem fetch: passe `lerArquivo` nas opções do motor",
      { campo: "lerArquivo" },
    );
  }
  const resposta = await fetch(caminho);
  if (!resposta.ok) {
    throw new ErroDoMotor("ARQUIVO_NAO_ENCONTRADO", `HTTP ${resposta.status} ao ler ${caminho}`);
  }
  const tipo = resposta.headers.get("content-type") ?? "";
  if (tipo.includes("json")) return resposta.json();
  return new Uint8Array(await resposta.arrayBuffer());
}

/** O motor de cenas: loaders, plugins e cache. */
export class MinecraftEngine {
  readonly three?: unknown;
  readonly canvas?: unknown;
  /** O tocador de animações do motor (camadas com relógio próprio). */
  readonly animacoes = new TocadorDeAnimacoes();

  private readonly loaders = new Map<TipoDeAsset, LoaderDoAsset>();
  private readonly plugins = new Map<string, PluginDoMotor>();
  private readonly entradas = new Map<string, AssetDoManifesto>();
  private readonly cache = new Map<string, Promise<unknown>>();
  private readonly lerArquivo: (caminho: string) => Promise<unknown>;
  private readonly base: string;
  private manifesto: Manifesto | null = null;

  constructor(opcoes: OpcoesDoMotor = {}) {
    this.three = opcoes.three;
    this.canvas = opcoes.canvas;
    this.lerArquivo = opcoes.lerArquivo ?? lerArquivoPadrao;
    this.base = opcoes.base ?? "";

    // Os formatos próprios já vêm registrados: carregar o conteúdo é direto.
    this.registrarLoader<Animacao>("animacao", ({ conteudo, id }) => lerAnimacao(conteudo, id));
    this.registrarLoader<CenaDoArquivo>("cena", ({ conteudo, id }) => lerCena(conteudo, id));
    this.registrarLoader<Cosmetico>("cosmetico", async ({ conteudo, id, arquivo }, motor) => {
      const json = conteudo as { modelo?: unknown };
      let modelo = null;
      if (typeof json?.modelo === "string") {
        // O caminho do modelo é relativo ao arquivo do cosmético.
        const pasta = arquivo.includes("/") ? arquivo.slice(0, arquivo.lastIndexOf("/") + 1) : "";
        const bruto = await motor.lerArquivoDeAsset(`${pasta}${json.modelo}`);
        /*
         * O `.bbmodel` é JSON, mas o leitor do host decide o formato pelo
         * tipo do arquivo e pode devolver bytes (a extensão não é `.json`).
         * Decodificar aqui é o que impede o pior desfecho: um modelo vazio
         * lido como objeto sem erro nenhum.
         */
        const texto =
          bruto instanceof Uint8Array ? new TextDecoder().decode(bruto) : bruto;
        let jsonDoModelo: unknown = texto;
        if (typeof texto === "string") {
          try {
            jsonDoModelo = JSON.parse(texto);
          } catch (erro) {
            throw new ErroDoMotor(
              "MODELO_INVALIDO",
              `o modelo ${json.modelo} não é um JSON válido: ${String(erro)}`,
              { assetId: id, campo: "modelo" },
            );
          }
        }
        modelo = lerBbmodel(jsonDoModelo, `${id}:modelo`);
      }
      return lerCosmetico(conteudo, modelo, id);
    });

    for (const plugin of opcoes.plugins ?? []) this.usarPlugin(plugin);
  }

  /** Lê um arquivo pelo caminho (com a base do motor aplicada). */
  async lerArquivoDeAsset(caminho: string): Promise<unknown> {
    return this.lerArquivo(`${this.base}${caminho}`);
  }

  registrarLoader<T>(tipo: TipoDeAsset, loader: LoaderDoAsset<T>): this {
    if (!(TIPOS_DE_ASSET as readonly string[]).includes(tipo)) {
      throw new ErroDoMotor("TIPO_DESCONHECIDO", `tipo de asset ${JSON.stringify(tipo)} não existe`, {
        campo: "tipo",
      });
    }
    this.loaders.set(tipo, loader as LoaderDoAsset);
    return this;
  }

  temLoader(tipo: TipoDeAsset): boolean {
    return this.loaders.has(tipo);
  }

  usarPlugin(plugin: PluginDoMotor): this {
    if (this.plugins.has(plugin.id)) {
      throw new ErroDoMotor("PLUGIN_DUPLICADO", `já existe um plugin com o id ${plugin.id}`, {
        assetId: plugin.id,
      });
    }
    this.plugins.set(plugin.id, plugin);
    plugin.setup(this);
    return this;
  }

  get pluginsCarregados(): string[] {
    return [...this.plugins.keys()];
  }

  /**
   * Carrega um manifesto (objeto ou caminho) e registra os assets.
   *
   * Recusa ids repetidos: dois assets com o mesmo tipo+id fariam o cache
   * devolver o primeiro para sempre, e o segundo sumiria em silêncio.
   */
  async carregarManifesto(fonte: Manifesto | string): Promise<Manifesto> {
    const json = typeof fonte === "string" ? await this.lerArquivoDeAsset(fonte) : fonte;
    const objeto = exigirFormato(json, "dzbot.manifest", "manifesto");
    if (!Array.isArray(objeto.assets)) {
      throw new ErroDoMotor("CAMPO_AUSENTE", "o manifesto precisa de assets", {
        assetId: "manifesto",
        campo: "assets",
      });
    }
    const manifesto: Manifesto = { format: "dzbot.manifest", version: 1, assets: [] };
    for (const [indice, entrada] of objeto.assets.entries()) {
      const campo = `assets[${indice}]`;
      if (typeof entrada !== "object" || entrada === null) {
        throw new ErroDoMotor("TIPO_INVALIDO", "asset do manifesto precisa ser um objeto", {
          assetId: "manifesto",
          campo,
        });
      }
      const asset = entrada as Record<string, unknown>;
      const tipo = asset.tipo;
      const id = asset.id;
      const arquivo = asset.arquivo;
      if (!(TIPOS_DE_ASSET as readonly unknown[]).includes(tipo)) {
        throw new ErroDoMotor("TIPO_DESCONHECIDO", `tipo ${JSON.stringify(tipo)} não existe`, {
          assetId: "manifesto",
          campo: `${campo}.tipo`,
        });
      }
      if (typeof id !== "string" || id.length === 0) {
        throw new ErroDoMotor("TIPO_INVALIDO", "id do asset precisa ser texto", {
          assetId: "manifesto",
          campo: `${campo}.id`,
        });
      }
      if (typeof arquivo !== "string" || arquivo.length === 0) {
        throw new ErroDoMotor("TIPO_INVALIDO", "arquivo do asset precisa ser texto", {
          assetId: "manifesto",
          campo: `${campo}.arquivo`,
        });
      }
      const chave = `${tipo}:${id}`;
      if (this.entradas.has(chave)) {
        throw new ErroDoMotor("ASSET_DUPLICADO", `o asset ${chave} aparece duas vezes no manifesto`, {
          assetId: "manifesto",
          campo,
        });
      }
      const definicao: AssetDoManifesto = { tipo: tipo as TipoDeAsset, id, arquivo };
      this.entradas.set(chave, definicao);
      manifesto.assets.push(definicao);
    }
    this.manifesto = manifesto;
    return manifesto;
  }

  /** Os assets declarados no manifesto (vazio antes de carregar). */
  get assets(): AssetDoManifesto[] {
    return this.manifesto?.assets ?? [];
  }

  /**
   * Registra UM asset no manifesto (o caminho de "importar arquivo").
   *
   * Diferente de `carregarManifesto`, que repõe a entrada inteira, este método
   * ACRESCENTA: uma tela de edição salva um asset novo sem perder os que já
   * estavam carregados. O par tipo+id repetido é recusado pelo mesmo motivo do
   * manifesto: o cache devolveria o primeiro para sempre e o segundo sumiria.
   */
  registrarAsset(asset: AssetDoManifesto): AssetDoManifesto {
    if (!(TIPOS_DE_ASSET as readonly unknown[]).includes(asset.tipo)) {
      throw new ErroDoMotor("TIPO_DESCONHECIDO", `tipo ${JSON.stringify(asset.tipo)} não existe`, {
        assetId: "manifesto",
        campo: "assets.tipo",
      });
    }
    if (typeof asset.id !== "string" || asset.id.length === 0) {
      throw new ErroDoMotor("TIPO_INVALIDO", "id do asset precisa ser texto", {
        assetId: "manifesto",
        campo: "assets.id",
      });
    }
    if (typeof asset.arquivo !== "string" || asset.arquivo.length === 0) {
      throw new ErroDoMotor("TIPO_INVALIDO", "arquivo do asset precisa ser texto", {
        assetId: "manifesto",
        campo: "assets.arquivo",
      });
    }
    const chave = `${asset.tipo}:${asset.id}`;
    if (this.entradas.has(chave)) {
      throw new ErroDoMotor("ASSET_DUPLICADO", `o asset ${chave} já está no manifesto`, {
        assetId: "manifesto",
        campo: "assets",
      });
    }
    const definicao: AssetDoManifesto = { tipo: asset.tipo, id: asset.id, arquivo: asset.arquivo };
    this.entradas.set(chave, definicao);
    if (!this.manifesto) this.manifesto = { format: "dzbot.manifest", version: 1, assets: [] };
    this.manifesto.assets.push(definicao);
    return definicao;
  }

  /**
   * Remove um asset do manifesto (e do cache).
   *
   * É o par do `registrarAsset`: a tela de edição substitui um asset salvo
   * removendo e registrando de novo, sem duplicar.
   */
  removerAsset(tipo: TipoDeAsset, id: string): boolean {
    const chave = `${tipo}:${id}`;
    if (!this.entradas.delete(chave)) return false;
    this.cache.delete(chave);
    if (this.manifesto) {
      this.manifesto.assets = this.manifesto.assets.filter(
        (asset) => `${asset.tipo}:${asset.id}` !== chave,
      );
    }
    return true;
  }

  /** O manifesto atual como objeto novo (para exportar/baixar). */
  exportarManifesto(): Manifesto {
    return {
      format: "dzbot.manifest",
      version: 1,
      assets: this.assets.map((asset) => ({ ...asset })),
    };
  }

  tem(tipo: TipoDeAsset, id: string): boolean {
    return this.entradas.has(`${tipo}:${id}`);
  }

  /**
   * Obtém um asset pelo tipo e id (lê e transforma uma vez, depois cacheia).
   *
   * O erro sempre nomeia o asset: um `CAMPO_AUSENTE` do meio de um JSON de
   * 300 linhas sem o id não ajuda ninguém.
   */
  async obter<T>(tipo: TipoDeAsset, id: string): Promise<T> {
    const chave = `${tipo}:${id}`;
    const entrada = this.entradas.get(chave);
    if (!entrada) {
      throw new ErroDoMotor("ASSET_NAO_ENCONTRADO", `o asset ${chave} não está no manifesto`, {
        assetId: id,
      });
    }
    let promessa = this.cache.get(chave);
    if (!promessa) {
      const loader = this.loaders.get(tipo);
      if (!loader) {
        throw new ErroDoMotor("SEM_LOADER", `nenhum loader registrado para o tipo ${tipo}`, {
          assetId: id,
        });
      }
      promessa = (async () => {
        const conteudo = await this.lerArquivoDeAsset(entrada.arquivo);
        return loader({ tipo, id, arquivo: entrada.arquivo, conteudo }, this);
      })();
      this.cache.set(chave, promessa);
      // Falha não fica em cache: a próxima tentativa tenta de novo.
      promessa.catch(() => this.cache.delete(chave));
    }
    return promessa as Promise<T>;
  }

  /** Esquece tudo o que foi lido (o manifesto continua). */
  limparCache(): void {
    this.cache.clear();
  }
}

/** Cria o motor, já com os formatos próprios registrados. */
export function criarMinecraftEngine(opcoes: OpcoesDoMotor = {}): MinecraftEngine {
  return new MinecraftEngine(opcoes);
}
