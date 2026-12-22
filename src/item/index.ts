/**
 * Itens do Minecraft, renderizados a partir dos assets do próprio jogo.
 *
 * ⭐ O TRABALHO PESADO NÃO É MEU: a geometria de item do vanilla (modelos JSON,
 * definições de item, UVs por face, transformações de display, camadas de
 * tint) é resolvida pelo `block-model-renderer` (Ewan Howell, MPL-2.0), que é
 * uma dependência OPCIONAL do host. Este módulo é a porta do pacote para ele:
 *   - ele NÃO importa a biblioteca (o host passa o módulo já carregado), então
 *     o build do pacote não depende de um pacote ESM/wasm só do navegador;
 *   - os assets (texturas e modelos) são os do client do jogo, fornecidos pelo
 *     host como zip/pasta — nada da Mojang entra neste pacote;
 *   - os nomes e as opções ficam num contrato mínimo (abaixo), para uma versão
 *     nova da biblioteca não quebrar o nosso build.
 *
 * Uso no navegador (o caminho medido no demo):
 *
 * ```js
 * import * as THREE from "three";
 * import * as biblioteca from "block-model-renderer";
 * const renderizador = await criarRenderizadorDeItens({
 *   three: THREE,
 *   biblioteca,
 *   assets: await fetch("assets.zip").then((r) => r.arrayBuffer()),
 *   versao: "26.3",
 * });
 * await renderizador.desenharSprite("diamond_sword", canvas);
 * ```
 */

/** O contrato mínimo que o `block-model-renderer` precisa cumprir. */
export interface BibliotecaDeItens {
  configure(options: { THREE: unknown }): void;
  prepareAssets(
    assets: unknown,
    options?: { cache?: boolean; version?: string },
  ): Promise<unknown>;
  renderItem(options: {
    id: string;
    assets: unknown;
    canvas: unknown;
    width?: number;
    height?: number;
    display?: string;
  }): Promise<void>;
  parseItemDefinition(assets: unknown, id: string): Promise<readonly unknown[]>;
  resolveModelData(assets: unknown, referencia: unknown): Promise<unknown>;
  loadModel(
    assets: unknown,
    modelo: unknown,
    options?: { display?: string },
  ): Promise<unknown>;
  listDirectory(assets: unknown, diretorio: string): Promise<string[]>;
}

export interface CriarRenderizadorDeItensOptions {
  /** O namespace Three do host (a biblioteca usa para montar os modelos 3D). */
  three: unknown;
  /** O módulo `block-model-renderer` já importado pelo host. */
  biblioteca: BibliotecaDeItens;
  /** Os assets do jogo (zip/pasta), como a biblioteca aceita. */
  assets: unknown;
  /** Versão dos assets, quando o zip não declara (ex.: "26.3"). */
  versao?: string;
  /** Cacheia texturas/modelos entre chamadas (padrão: true). */
  cache?: boolean;
}

export interface DesenharSpriteOptions {
  /** Largura do canvas em pixels (padrão: 64). */
  largura?: number;
  /** Altura do canvas em pixels (padrão: 64). */
  altura?: number;
  /** `fixed` (padrão da GUI), `ground`, `head`… */
  display?: string;
}

export interface RenderizadorDeItens {
  /** O objeto de assets preparado, para reusar em chamadas da biblioteca. */
  assets: unknown;
  /** Todos os ids de item que os assets definem (`minecraft/items`), ordenados. */
  listarItens(): Promise<string[]>;
  /**
   * Desenha o ícone 2D do item no canvas.
   *
   * O sprite sai em resolução nativa; quem exibe amplia com CSS
   * (`image-rendering: pixelated`) para não borrar.
   */
  desenharSprite(id: string, canvas: HTMLCanvasElement, options?: DesenharSpriteOptions): Promise<void>;
  /** Carrega o modelo 3D do item (um `THREE.Group` do host, opaco aqui). */
  carregarModelo3D(id: string, options?: { display?: string }): Promise<unknown>;
}

const PADRAO_SPRITE = 64;

/**
 * Prepara os assets e devolve as funções de desenho.
 *
 * Quem chama já tem a biblioteca carregada; nada aqui é importado por nome.
 */
export async function criarRenderizadorDeItens(
  options: CriarRenderizadorDeItensOptions,
): Promise<RenderizadorDeItens> {
  const { biblioteca, three } = options;
  biblioteca.configure({ THREE: three });
  const assets = await biblioteca.prepareAssets(options.assets, {
    cache: options.cache ?? true,
    ...(options.versao ? { version: options.versao } : {}),
  });

  return {
    assets,
    async listarItens(): Promise<string[]> {
      /*
       * O caminho depende de como o pack foi montado: um zip no formato do jar
       * do jogo guarda `assets/minecraft/...`; um pack "solto" guarda
       * `minecraft/...`. Tenta o do jar primeiro, porque é o caso medido.
       */
      let arquivos: string[] = [];
      for (const raiz of ["assets/minecraft/items", "minecraft/items"]) {
        try {
          arquivos = await biblioteca.listDirectory(assets, raiz);
        } catch {
          arquivos = [];
        }
        if (arquivos.length > 0) break;
      }
      return arquivos
        .filter((nome) => nome.endsWith(".json"))
        .map((nome) => nome.slice(0, -".json".length))
        .sort();
    },
    async desenharSprite(id, canvas, spriteOptions = {}): Promise<void> {
      const largura = spriteOptions.largura ?? PADRAO_SPRITE;
      const altura = spriteOptions.altura ?? PADRAO_SPRITE;
      canvas.width = largura;
      canvas.height = altura;
      const contexto = canvas.getContext("2d");
      // O vanilla é pixel art: nenhum filtro suaviza o pixel ao ampliar.
      if (contexto) contexto.imageSmoothingEnabled = false;
      await biblioteca.renderItem({
        id,
        assets,
        canvas,
        width: largura,
        height: altura,
        ...(spriteOptions.display ? { display: spriteOptions.display } : {}),
      });
    },
    async carregarModelo3D(id, modeloOptions = {}): Promise<unknown> {
      const referencias = await biblioteca.parseItemDefinition(assets, id);
      const modelo = await biblioteca.resolveModelData(assets, referencias[0]);
      return biblioteca.loadModel(assets, modelo, {
        display: modeloOptions.display ?? "flat",
      });
    },
  };
}
