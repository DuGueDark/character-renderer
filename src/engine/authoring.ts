/**
 * O motor de authoring: o `MinecraftEngine` mais as peças que uma tela de
 * edição precisa.
 *
 * O motor de cenas sabe carregar assets; uma tela de authoring também precisa
 * de: um resource pack do jogo (textura de item/bloco/armadura), a ponte Three
 * e o personagem montado (onde equipar armadura, item e pendurar as malhas do
 * cenário). Esta classe junta isso num objeto só, sem esconder nada: tudo o
 * que ela faz é composto das funções puras do motor.
 *
 * O Three continua injetado e nenhum asset da Mojang entra no pacote: o pack é
 * do host, em runtime.
 */

import { ErroDoMotor } from "./formato.js";
import { camadaDaTextura, type EspacoDeArmadura } from "../item/armadura.js";
import { rotacionarQuads } from "./bloco.js";
import type { CameraDaCena } from "./cena.js";
import {
  extrudarTextura,
  pontoDeEmpunhadura,
  quadsDoModelo,
  resolverTextura,
  type Empunhadura,
  type ModeloResolvido,
} from "./item.js";
import type { QuadDaCaixa } from "./modelo.js";
import { MinecraftEngine, type OpcoesDoMotor } from "./motor.js";
import type { PacoteDeAssets } from "./pacote.js";
import { lerSchematic } from "./schematic.js";
import { criarPonteDoMotor, type PonteDoMotor, type TexturaDoMotor } from "./three.js";
import {
  blocoEm,
  definirBloco,
  indiceDaPaleta,
  malharVolume,
  volumeVazio,
  type MalhaAgrupada,
  type VolumeDaCena,
} from "./volume.js";

/** Um objeto da cena Three que a ponte devolve (grupo ou malha). */
export type ObjetoDaCena = ReturnType<PonteDoMotor["malhaDaCena"]>;

/** O mínimo de um objeto Three para liberar os recursos dele. */
interface Descartavel {
  children?: Descartavel[];
  geometry?: { dispose?(): void };
  material?: { dispose?(): void } | Array<{ dispose?(): void }>;
}

/** Descarta geometria e material de uma árvore (a textura é do cache). */
function descartarObjeto(objeto: Descartavel): void {
  objeto.geometry?.dispose?.();
  if (Array.isArray(objeto.material)) {
    for (const material of objeto.material) material.dispose?.();
  } else {
    objeto.material?.dispose?.();
  }
  for (const filho of objeto.children ?? []) descartarObjeto(filho);
}

/** Os quatro espaços de armadura do modelo do jogador. */
export const ESPACOS_DE_ARMADURA = ["head", "chest", "legs", "feet"] as const;

/** O personagem montado, do jeito que o authoring o enxerga. */
export interface PersonagemDeAuthoring {
  /** Equipa/larga o item plano (o `setHeldItem` do `mountCharacter`). */
  setHeldItem?(textura: TexturaDoMotor | null): Promise<void> | void;
  /** Equipa/larga a armadura por espaço (o `setArmor` do `mountCharacter`). */
  setArmor?(armadura: Partial<Record<EspacoDeArmadura, TexturaDoMotor>> | null): Promise<void> | void;
  /** A raiz da cena onde as malhas do cenário entram. */
  cena?: ObjetoDaCena;
  /** Um osso do rig pelo nome (`Head`, `Right_Arm`, `Left_Arm`…). */
  osso?(nome: string): ObjetoDaCena | null;
  /**
   * Onde fica a mão, no espaço LOCAL do osso do braço.
   *
   * O motor não conhece o rig do host; quem mediu o membro (a caixa do osso)
   * é quem sabe. Sem isto, a mão é estimada no fim do braço.
   */
  pontoDaMao?(mao: "direita" | "esquerda"): [number, number, number] | null;
}

export interface OpcoesDoAuthoring extends OpcoesDoMotor {
  /** Resource pack do jogo (sem ele, só os assets próprios funcionam). */
  pacote?: PacoteDeAssets;
  /** Ponte Three (criada do namespace injetado quando omitida). */
  ponte?: PonteDoMotor;
  /** O personagem montado (equipar e pendurar malhas). */
  personagem?: PersonagemDeAuthoring;
  /**
   * Como carregar uma textura por caminho.
   *
   * O padrão usa a ponte (`texturaDeUrl`, com `flipY: false`: as texturas do
   * Minecraft contam o v a partir do topo). Um host pode trocar isto pela
   * própria fila de carregamento.
   */
  carregarTextura?: (caminho: string) => Promise<TexturaDoMotor>;
  /**
   * Teto do cache de texturas (FIFO). Sem ele, abrir 1300 itens deixa 1300
   * texturas na GPU até o fim da sessão. `0`/ausente = sem teto.
   */
  limiteDeTexturas?: number;
}

export interface OpcoesDoItemNaMao {
  /** Mão que recebe o item (padrão: direita). */
  mao?: "direita" | "esquerda";
  /** Tamanho da textura, para extrudar itens-plano. */
  largura?: number;
  altura?: number;
  /** Máscara de opacidade do sprite (x da esquerda, y do topo). */
  opaco?: (x: number, y: number) => boolean;
  /** Ajuste fino no espaço do osso (padrão: o `display` do modelo). */
  posicao?: [number, number, number];
  rotacao?: [number, number, number];
  escala?: number;
  /**
   * O que fica no pivô da mão: a EMPUNHADURA (onde se segura, padrão) ou o
   * CENTRO do modelo (para itens que se apoiam, como um quadro).
   */
  ancora?: "empunhadura" | "centro";
}

export interface ItemNaMao {
  modelo: ModeloResolvido;
  textura: TexturaDoMotor;
  quads: QuadDaCaixa[];
  /** A malha do modelo (null quando foi para o `setHeldItem`). */
  malha: ObjetoDaCena | null;
  /** O pivô preso ao osso (o que se remove para desequipar). */
  pivo: ObjetoDaCena | null;
  /** A empunhadura medida (ponto e caixa, em 1/16 de bloco). */
  empunhadura: Empunhadura;
  /** O modelo não tem elementos: é sprite 2D. */
  plano: boolean;
  /** O item foi entregue ao `setHeldItem` do personagem. */
  naMaoDoPersonagem: boolean;
}

export interface OpcoesDaMalhaDaCena {
  /** Os quads de um bloco da paleta (padrão: resolve o blockstate no pack). */
  quadsDoBloco?: (nome: string) => QuadDaCaixa[] | Promise<QuadDaCaixa[]>;
  /** A textura de uma chave já resolvida (`minecraft:block/stone`). */
  texturaDe?: (chave: string) => TexturaDoMotor | Promise<TexturaDoMotor>;
  /** Textura de reserva quando o pack não tem a chave (o demo usa cor). */
  texturaDeReserva?: (chave: string) => TexturaDoMotor;
  /** Adiciona o grupo na cena do personagem (padrão true). */
  adicionarNaCena?: boolean;
  /** Posição do grupo na cena. */
  posicao?: [number, number, number];
  /**
   * Teto de blocos do volume a malhar.
   *
   * Uma cena enorme vira milhões de quads em arrays JS e trava a aba (ou
   * estoura a memória) antes de desenhar qualquer coisa. Com o teto, a recusa
   * é um erro claro e a tela pode mostrar o volume em 2D mesmo assim.
   */
  limiteDeBlocos?: number;
}

export interface CenaMalhada {
  volume: VolumeDaCena;
  malha: MalhaAgrupada;
  texturas: Record<string, TexturaDoMotor>;
  grupo: ObjetoDaCena | null;
}

/** O `dzbot.scene` que o editor exporta. */
export interface CenaJson {
  format: "dzbot.scene";
  version: 1;
  id: string;
  camera?: CameraDaCena;
  paleta: string[];
  regioes: Array<{ tipo: "caixas"; blocos: Array<[number, number, number, number]> }>;
}

/**
 * Separa `minecraft:oak_stairs[facing=north,half=bottom]` em id e propriedades.
 *
 * O nome com estado é o que o `.schem` guarda na paleta; o blockstate do pack
 * só entende o id curto mais o mapa de propriedades.
 */
export function separarNomeDeBloco(nome: string): {
  id: string;
  propriedades: Record<string, string>;
} {
  const inicio = nome.indexOf("[");
  if (inicio < 0) return { id: nome, propriedades: {} };
  const id = nome.slice(0, inicio);
  const dentro = nome.slice(inicio + 1, nome.endsWith("]") ? -1 : undefined);
  const propriedades: Record<string, string> = {};
  for (const par of dentro.split(",")) {
    const [chave, valor] = par.split("=");
    if (chave !== undefined && valor !== undefined) {
      propriedades[chave.trim()] = valor.trim();
    }
  }
  return { id, propriedades };
}

/**
 * O motor de uma tela de authoring.
 *
 * Ele é um `MinecraftEngine` de verdade (manifesto, loaders, cache e o tocador
 * de animações continuam sendo os mesmos), com os atalhos do editor por cima.
 */
export class MotorDeAuthoring extends MinecraftEngine {
  readonly pacote?: PacoteDeAssets;
  readonly personagem?: PersonagemDeAuthoring;

  private readonly ponteFornecida: PonteDoMotor | null;
  private ponteCriada: PonteDoMotor | null = null;
  private readonly carregarTexturaDoHost: (caminho: string) => Promise<TexturaDoMotor>;
  private readonly texturas = new Map<string, Promise<TexturaDoMotor>>();
  private readonly limiteDeTexturas: number;
  private readonly quadsDeBlocos = new Map<string, Promise<QuadDaCaixa[]>>();
  private volume: VolumeDaCena;
  private grupoDaCena: ObjetoDaCena | null = null;

  constructor(opcoes: OpcoesDoAuthoring = {}) {
    super(opcoes);
    this.pacote = opcoes.pacote;
    this.personagem = opcoes.personagem;
    this.ponteFornecida = opcoes.ponte ?? null;
    this.carregarTexturaDoHost =
      opcoes.carregarTextura ?? ((caminho) => this.ponte.texturaDeUrl(caminho, { flipY: false }));
    this.limiteDeTexturas =
      typeof opcoes.limiteDeTexturas === "number" && opcoes.limiteDeTexturas > 0
        ? Math.floor(opcoes.limiteDeTexturas)
        : 0;
    this.volume = volumeVazio([16, 8, 16]);
  }

  /** A ponte Three (criada na primeira uso a partir do namespace injetado). */
  get ponte(): PonteDoMotor {
    if (this.ponteCriada) return this.ponteCriada;
    if (this.ponteFornecida) {
      this.ponteCriada = this.ponteFornecida;
      return this.ponteCriada;
    }
    this.ponteCriada = criarPonteDoMotor(this.three);
    return this.ponteCriada;
  }

  /** As chaves do cache de texturas, na ordem em que entraram. */
  texturasEmCache(): string[] {
    return [...this.texturas.keys()];
  }

  /** Esquece uma textura do cache (o host decide se libera o recurso). */
  esquecerTextura(caminho: string): boolean {
    return this.texturas.delete(caminho);
  }

  /** O volume que o editor de cena está editando. */
  get volumeDaCena(): VolumeDaCena {
    return this.volume;
  }

  /** Troca o volume editado (ex.: o de um `.schem` lido). */
  definirVolumeDaCena(volume: VolumeDaCena): void {
    this.volume = volume;
  }

  /** Esquece o cache de assets E os derivados (texturas e modelos de bloco). */
  override limparCache(): void {
    super.limparCache();
    this.texturas.clear();
    this.quadsDeBlocos.clear();
  }

  /**
   * Resolve uma referência de textura (`#layer0` ou um nome) e carrega do pack.
   *
   * A referência `#chave` precisa do modelo para ser seguida (é a indireção do
   * JSON do Minecraft); um nome direto (`item/diamond_sword`) não.
   */
  async obterTextura(
    referencia: string,
    modelo?: ModeloResolvido | Record<string, string>,
  ): Promise<TexturaDoMotor> {
    let nome = referencia;
    if (nome.startsWith("#")) {
      if (!modelo) {
        throw new ErroDoMotor(
          "TEXTURA_NAO_RESOLVIDA",
          `a referência ${referencia} precisa do modelo para ser resolvida`,
          { assetId: referencia, campo: "texture" },
        );
      }
      const texturas =
        typeof (modelo as ModeloResolvido).texturas === "object"
          ? (modelo as ModeloResolvido).texturas
          : (modelo as Record<string, string>);
      const resolvida = resolverTextura(
        { id: "", texturas, elementos: [], display: {}, plano: false },
        nome,
      );
      if (!resolvida) {
        throw new ErroDoMotor(
          "TEXTURA_NAO_ENCONTRADA",
          `a chave ${referencia} não existe nas texturas do modelo`,
          { assetId: referencia, campo: "texture" },
        );
      }
      nome = resolvida;
    }
    if (nome.startsWith("data:") || nome.startsWith("/") || nome.startsWith("http")) {
      return this.texturaDoCaminho(nome);
    }
    if (!this.pacote) {
      throw new ErroDoMotor(
        "PACOTE_AUSENTE",
        `nenhum resource pack no motor para a textura ${nome}`,
        { assetId: nome, campo: "pacote" },
      );
    }
    const chave = nome.includes(":") ? nome : `minecraft:${nome}`;
    return this.texturaDoCaminho(this.pacote.caminhoDaTextura(chave));
  }

  /** Carrega (uma vez) a textura de um caminho já completo. */
  texturaDoCaminho(caminho: string): Promise<TexturaDoMotor> {
    const existente = this.texturas.get(caminho);
    if (existente) return existente;
    const promessa = this.carregarTexturaDoHost(caminho);
    this.texturas.set(caminho, promessa);
    if (this.limiteDeTexturas > 0) {
      while (this.texturas.size > this.limiteDeTexturas) {
        const maisAntiga = this.texturas.keys().next().value;
        if (maisAntiga === undefined || maisAntiga === caminho) break;
        this.texturas.delete(maisAntiga);
      }
    }
    // Falha não fica em cache: a próxima tentativa tenta de novo.
    promessa.catch(() => this.texturas.delete(caminho));
    return promessa;
  }

  /**
   * Equipa a armadura de cada espaço, carregando a textura do pack.
   *
   * Peito/cabeça/pés usam `humanoid`; as pernas usam `humanoid_leggings` (é o
   * layout do jogo: a textura das calças tem pixels no tronco). O valor de cada
   * espaço é o MATERIAL (`diamond`); `null` tira.
   */
  async equiparArmadura(
    slots: Partial<Record<EspacoDeArmadura, string | null>>,
  ): Promise<Partial<Record<EspacoDeArmadura, TexturaDoMotor>>> {
    if (!this.personagem?.setArmor) {
      throw new ErroDoMotor("PERSONAGEM_AUSENTE", "o personagem montado não sabe equipar armadura", {
        campo: "personagem.setArmor",
      });
    }
    if (!this.pacote) {
      throw new ErroDoMotor("PACOTE_AUSENTE", "equipar armadura precisa do resource pack", {
        campo: "pacote",
      });
    }
    const texturas: Partial<Record<EspacoDeArmadura, TexturaDoMotor>> = {};
    for (const espaco of ESPACOS_DE_ARMADURA) {
      const material = slots[espaco];
      if (material === null || material === undefined || material === "") continue;
      const caminho = `${this.pacote.raiz}/textures/entity/equipment/${camadaDaTextura(espaco)}/${material}.png`;
      texturas[espaco] = await this.texturaDoCaminho(caminho);
    }
    await this.personagem.setArmor(Object.keys(texturas).length > 0 ? texturas : null);
    return texturas;
  }

  /**
   * Resolve um item do pack e o põe na mão (modelo 3D ou sprite plano).
   *
   * Um item com elementos vira uma malha presa ao osso do braço. Um item-plano
   * (sprite) vira a extrusão da máscara (`opaco`) quando o host fornece a
   * máscara; sem ela, o item vai pelo `setHeldItem` (o plano que o adaptador já
   * desenha).
   */
  async adicionarItemNaMao(idDoItem: string, opcoes: OpcoesDoItemNaMao = {}): Promise<ItemNaMao> {
    if (!this.pacote) {
      throw new ErroDoMotor("PACOTE_AUSENTE", "equipar item do jogo precisa do resource pack", {
        assetId: idDoItem,
        campo: "pacote",
      });
    }
    const modelo = await this.pacote.modelo("item", idDoItem);
    const quads = quadsDoModelo(modelo).map((quad) => {
      const resolvida =
        typeof quad.textura === "string" ? resolverTextura(modelo, quad.textura) : null;
      return resolvida ? { ...quad, textura: resolvida } : quad;
    });

    const chaves = new Set(quads.map((quad) => String(quad.textura)));
    const texturas: Record<string, TexturaDoMotor> = {};
    for (const chave of chaves) texturas[chave] = await this.obterTextura(chave, modelo);
    if (chaves.size === 0) {
      const referencia = Object.values(modelo.texturas)[0];
      if (!referencia) {
        throw new ErroDoMotor("TEXTURA_NAO_ENCONTRADA", `o item ${idDoItem} não declara textura`, {
          assetId: idDoItem,
          campo: "textures",
        });
      }
      texturas[referencia] = await this.obterTextura(referencia, modelo);
    }
    const textura =
      texturas[Object.keys(texturas)[0]] ??
      (await this.obterTextura(Object.values(modelo.texturas)[0] ?? "", modelo));

    let quadsFinais = quads;
    let plano = modelo.plano;
    if (modelo.plano && opcoes.opaco && opcoes.largura && opcoes.altura) {
      /*
       * A extrusão nasce com a textura "0" (o índice do sprite); a malha é
       * agrupada pela chave resolvida, então ela é renomeada aqui para o grupo
       * achar a textura certa.
       */
      const chave = Object.keys(texturas)[0] ?? "0";
      quadsFinais = extrudarTextura(opcoes.largura, opcoes.altura, opcoes.opaco).map((quad) => ({
        ...quad,
        textura: chave,
      }));
      plano = false;
    }

    if (quadsFinais.length === 0) {
      await this.personagem?.setHeldItem?.(textura);
      return {
        modelo,
        textura,
        quads: quadsFinais,
        malha: null,
        pivo: null,
        empunhadura: pontoDeEmpunhadura(idDoItem, modelo, undefined),
        plano,
        naMaoDoPersonagem: true,
      };
    }

    const mao = opcoes.mao ?? "direita";
    const malha = this.ponte.malhaDeQuads(
      quadsFinais,
      Object.fromEntries(
        Object.entries(texturas).length > 0
          ? Object.entries(texturas)
          : [[String(quadsFinais[0].textura), textura]],
      ),
      { nome: `ItemNaMao_${idDoItem}`, ladoDuplo: true },
    );
    const espelho = mao === "esquerda" ? -1 : 1;
    /*
     * A pose do item vem do `display` do PRÓPRIO modelo do jogo
     * (thirdperson_righthand/lefthand), aplicada num pivô na mão, com o
     * modelo centrado (−0,5) como o ItemRenderer do vanilla faz. Nada de
     * posição escolhida a dedo: os números são os do jogo.
     */
    const contexto = `thirdperson_${mao === "esquerda" ? "lefthand" : "righthand"}`;
    const outroContexto = `thirdperson_${mao === "esquerda" ? "righthand" : "lefthand"}`;
    const display =
      modelo.display[contexto] ??
      modelo.display[outroContexto] ??
      modelo.display.gui ?? {
        rotacao: [0, 0, 0] as [number, number, number],
        translacao: [0, 0, 0] as [number, number, number],
        escala: [1, 1, 1] as [number, number, number],
      };

    /*
     * A mão segura a EMPUNHADURA, não o centro geométrico: o ponto sai da
     * caixa real do modelo (com a máscara do sprite) e da família do item.
     */
    const empunhadura = pontoDeEmpunhadura(
      idDoItem,
      modelo,
      opcoes.opaco && opcoes.largura && opcoes.altura
        ? { largura: opcoes.largura, altura: opcoes.altura, opaco: opcoes.opaco }
        : undefined,
    );
    const ancora =
      opcoes.ancora === "centro"
        ? ([
            -(empunhadura.caixa.min[0] + empunhadura.caixa.max[0]) / 2,
            -(empunhadura.caixa.min[1] + empunhadura.caixa.max[1]) / 2,
            -(empunhadura.caixa.min[2] + empunhadura.caixa.max[2]) / 2,
          ] as [number, number, number])
        : (empunhadura.ponto.map((valor) => -valor) as [number, number, number]);

    const pivo = this.ponte.malhaDeQuads([], {}, { nome: `Pivo_${idDoItem}_${mao}` });
    const pontoDaMao = this.personagem?.pontoDaMao?.(mao) ?? [0.06 * espelho, -1.35, 0];
    pivo.position.set(
      opcoes.posicao?.[0] ?? pontoDaMao[0] + display.translacao[0] / 16,
      opcoes.posicao?.[1] ?? pontoDaMao[1] + display.translacao[1] / 16,
      opcoes.posicao?.[2] ?? pontoDaMao[2] + display.translacao[2] / 16,
    );
    pivo.rotation.set(
      (opcoes.rotacao?.[0] ?? display.rotacao[0]) * (Math.PI / 180),
      (opcoes.rotacao?.[1] ?? display.rotacao[1]) * (Math.PI / 180),
      (opcoes.rotacao?.[2] ?? display.rotacao[2]) * (Math.PI / 180),
    );
    pivo.scale.set(
      opcoes.escala ?? display.escala[0],
      opcoes.escala ?? display.escala[1],
      opcoes.escala ?? display.escala[2],
    );
    malha.position.set(ancora[0] / 16, ancora[1] / 16, ancora[2] / 16);
    pivo.add(malha);

    const osso = this.personagem?.osso?.(mao === "esquerda" ? "Left_Arm" : "Right_Arm");
    osso?.add(pivo);

    return {
      modelo,
      textura,
      quads: quadsFinais,
      malha,
      pivo,
      empunhadura,
      plano,
      naMaoDoPersonagem: false,
    };
  }

  /**
   * Pinta um bloco no volume do editor.
   *
   * O índice da paleta é reaproveitado quando o nome já existe; `air` é sempre
   * o índice 0. Devolve o índice usado (fora do volume, nada muda e devolve -1).
   */
  pintarBloco(x: number, y: number, z: number, nome: string): number {
    if (blocoEm(this.volume, x, y, z) < 0) return -1;
    const indice = nome === "minecraft:air" ? 0 : indiceDaPaleta(this.volume, nome);
    definirBloco(this.volume, x, y, z, indice);
    return indice;
  }

  /** O nome do bloco numa posição (`null` fora do volume). */
  lerBloco(x: number, y: number, z: number): string | null {
    const indice = blocoEm(this.volume, x, y, z);
    if (indice < 0) return null;
    return this.volume.paleta[indice] ?? null;
  }

  /** Esvazia o cenário (o volume volta ao tamanho padrão). */
  limparCena(tamanho: [number, number, number] = [16, 8, 16]): void {
    this.volume = volumeVazio(tamanho);
    if (this.grupoDaCena && this.personagem?.cena) {
      this.personagem.cena.remove(this.grupoDaCena);
    }
    this.grupoDaCena = null;
  }

  /**
   * Carrega um `.schem` como o cenário do editor.
   *
   * O volume lido SUBSTITUI o atual (é o "abrir arquivo" do editor); a malha
   * entra na cena do personagem e é devolvida junto para quem quiser medir.
   */
  async carregarSchematic(
    arquivo: Uint8Array,
    opcoes: OpcoesDaMalhaDaCena = {},
  ): Promise<CenaMalhada> {
    const lido = await lerSchematic(arquivo);
    this.volume = lido.volume;
    return this.malharCena(opcoes);
  }

  /**
   * Transforma o volume atual numa malha Three e (por padrão) a põe na cena.
   *
   * Os quads e as texturas vêm do pack por bloco; o host pode trocar os dois
   * (o demo troca a textura por cor quando o pack não tem o arquivo).
   */
  async malharCena(opcoes: OpcoesDaMalhaDaCena = {}): Promise<CenaMalhada> {
    const [largura, altura, profundidade] = this.volume.tamanho;
    const total = largura * altura * profundidade;
    if (opcoes.limiteDeBlocos !== undefined && total > opcoes.limiteDeBlocos) {
      throw new ErroDoMotor(
        "CENA_GRANDE_DEMAIS",
        `a cena tem ${total} blocos (${largura}×${altura}×${profundidade}) e o limite é ${opcoes.limiteDeBlocos}`,
        { campo: "volume" },
      );
    }
    const quadsDoBloco = opcoes.quadsDoBloco ?? ((nome: string) => this.quadsDoBlocoDoPack(nome));
    const porIndice = new Map<number, QuadDaCaixa[]>();
    for (let indice = 1; indice < this.volume.paleta.length; indice += 1) {
      const nome = this.volume.paleta[indice];
      if (!nome) continue;
      porIndice.set(indice, await quadsDoBloco(nome));
    }
    const malha = malharVolume(this.volume, (indice) => porIndice.get(indice) ?? []);

    const texturaDe = opcoes.texturaDe ?? ((chave: string) => this.obterTextura(chave));
    const texturas: Record<string, TexturaDoMotor> = {};
    for (const chave of Object.keys(malha.porTextura)) {
      try {
        texturas[chave] = await texturaDe(chave);
      } catch (erro) {
        if (opcoes.texturaDeReserva) {
          texturas[chave] = opcoes.texturaDeReserva(chave);
        } else {
          throw erro;
        }
      }
    }

    const grupo = this.ponte.malhaDaCena(malha, texturas);
    const posicao = opcoes.posicao ?? [0, 0, 0];
    grupo.position.set(posicao[0], posicao[1], posicao[2]);

    if ((opcoes.adicionarNaCena ?? true) && this.personagem?.cena) {
      if (this.grupoDaCena) {
        this.personagem.cena.remove(this.grupoDaCena);
        // Remover da cena não libera a GPU: geometria e material são descartados.
        descartarObjeto(this.grupoDaCena);
      }
      this.personagem.cena.add(grupo);
      this.grupoDaCena = grupo;
    }
    return { volume: this.volume, malha, texturas, grupo };
  }

  /**
   * Serializa o volume atual (e a câmera) num `dzbot.scene`.
   *
   * Cada bloco não-ar vira uma entrada da região `caixas`, então o arquivo é
   * fiel ao editor (e não depende de reconstruir as regiões originais).
   */
  salvarCena(id = "editada", camera?: CameraDaCena): CenaJson {
    const [largura, altura, profundidade] = this.volume.tamanho;
    /*
     * A quina do volume vai primeiro (como ar): as regiões não têm tamanho
     * próprio, então é ela que garante que uma caixa aberta não encolha na
     * volta. Ela é aplicada antes dos blocos reais, que a sobrescrevem.
     */
    const blocos: Array<[number, number, number, number]> = [
      [largura - 1, altura - 1, profundidade - 1, 0],
    ];
    for (let y = 0; y < altura; y += 1) {
      for (let z = 0; z < profundidade; z += 1) {
        for (let x = 0; x < largura; x += 1) {
          const indice = this.volume.dados[x + z * largura + y * largura * profundidade];
          if (indice !== 0) blocos.push([x, y, z, indice]);
        }
      }
    }
    return {
      format: "dzbot.scene",
      version: 1,
      id,
      ...(camera ? { camera } : {}),
      paleta: [...this.volume.paleta],
      regioes: [{ tipo: "caixas", blocos }],
    };
  }

  /** Os quads de um bloco do pack (blockstate resolvido + giro da variante). */
  private quadsDoBlocoDoPack(nome: string): Promise<QuadDaCaixa[]> {
    const chave = nome;
    const existente = this.quadsDeBlocos.get(chave);
    if (existente) return existente;
    const promessa = this.resolverQuadsDoBloco(nome);
    this.quadsDeBlocos.set(chave, promessa);
    promessa.catch(() => this.quadsDeBlocos.delete(chave));
    return promessa;
  }

  private async resolverQuadsDoBloco(nome: string): Promise<QuadDaCaixa[]> {
    if (!this.pacote) {
      throw new ErroDoMotor("PACOTE_AUSENTE", `sem resource pack não há modelo para ${nome}`, {
        assetId: nome,
        campo: "pacote",
      });
    }
    const { id, propriedades } = separarNomeDeBloco(nome);
    if (id === "minecraft:air") return [];
    const curto = id.replace(/^minecraft:/, "");
    const { variantes, modelos } = await this.pacote.estadoDeBloco(
      curto,
      Object.keys(propriedades).length > 0 ? propriedades : undefined,
    );
    const quads: QuadDaCaixa[] = [];
    modelos.forEach((modelo, indice) => {
      const variante = variantes[indice] ?? { modelo: curto, rotacao: [0, 0, 0] as [number, number, number], uvlock: false };
      const resolvidos = quadsDoModelo(modelo).map((quad) => {
        const resolvida =
          typeof quad.textura === "string" ? resolverTextura(modelo, quad.textura) : null;
        return resolvida ? { ...quad, textura: resolvida } : quad;
      });
      quads.push(...rotacionarQuads(resolvidos, variante.rotacao, variante.uvlock));
    });
    return quads;
  }
}

/** Cria o motor de authoring (o `MinecraftEngine` com os atalhos do editor). */
export function criarMotorDeAuthoring(opcoes: OpcoesDoAuthoring = {}): MotorDeAuthoring {
  return new MotorDeAuthoring(opcoes);
}
