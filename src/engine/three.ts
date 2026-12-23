/**
 * A ponte do motor com o Three.js.
 *
 * O motor é puro; esta ponte transforma os descritores em objetos Three reais
 * usando o namespace INJETADO pelo host (o mesmo contrato do resto do pacote:
 * o pacote nunca importa Three).
 *
 * Um cosmético é preso a um OSSO (um objeto do rig): o grupo dele entra como
 * filho do osso e a pose o leva junto, sem conta de acompanhamento.
 */

import { ErroDoMotor } from "./formato.js";
import { quadsDoElemento } from "./modelo.js";
import type { Cosmetico } from "./cosmetico.js";
import type { QuadDaCaixa } from "./modelo.js";
import type { MalhaAgrupada, MalhaSimples } from "./volume.js";

interface VetorPort {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): this;
}

interface ObjetoPort {
  name: string;
  position: VetorPort;
  rotation: VetorPort;
  scale: VetorPort;
  visible: boolean;
  children: ObjetoPort[];
  add(...objetos: ObjetoPort[]): void;
  remove(...objetos: ObjetoPort[]): void;
}

export interface TexturaPort {
  needsUpdate?: boolean;
  magFilter?: number;
  minFilter?: number;
  /** As texturas do Minecraft contam o v a partir do topo (false). */
  flipY?: boolean;
  dispose?(): void;
}

/** A textura que a ponte entrega (o subconjunto de `THREE.Texture` que usamos). */
export type TexturaDoMotor = TexturaPort;

interface GeometriaPort {
  setAttribute(nome: string, atributo: unknown): void;
  setIndex(indices: number[]): void;
  dispose?(): void;
}

interface MaterialPort {
  map?: unknown;
  transparent?: boolean;
  alphaTest?: number;
  side?: number;
  dispose?(): void;
}

interface MalhaPort extends ObjetoPort {
  geometry?: GeometriaPort;
  material?: MaterialPort;
}

/** O subconjunto do Three que a ponte usa. */
export interface ThreeDoMotor {
  Group: new () => ObjetoPort;
  Mesh: new (geometria: unknown, material: unknown) => MalhaPort;
  MeshLambertMaterial: new (opcoes: Record<string, unknown>) => MaterialPort;
  MeshBasicMaterial: new (opcoes: Record<string, unknown>) => MaterialPort;
  BufferGeometry: new () => GeometriaPort;
  Float32BufferAttribute: new (array: number[], itemSize: number) => unknown;
  CanvasTexture?: new (canvas: unknown) => TexturaPort;
  TextureLoader?: new () => {
    load(url: string, aoCarregar: (textura: TexturaPort) => void, aoProgredir?: unknown, aoFalhar?: (erro: unknown) => void): unknown;
  };
  NearestFilter?: number;
  DoubleSide?: number;
  FrontSide?: number;
}

function exigir<T>(valor: T | undefined, nome: string): T {
  if (valor === undefined) {
    throw new ErroDoMotor(
      "THREE_INCOMPLETO",
      `a ponte do motor precisa de ${nome} no namespace Three`,
    );
  }
  return valor;
}

function geometriaDeQuads(runtime: ThreeDoMotor, quads: QuadDaCaixa[]): GeometriaPort {
  const BufferGeometry = exigir(runtime.BufferGeometry, "BufferGeometry");
  const Atributo = exigir(runtime.Float32BufferAttribute, "Float32BufferAttribute");
  const posicoes: number[] = [];
  const normais: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const quad of quads) {
    const base = posicoes.length / 3;
    quad.cantos.forEach((canto, i) => {
      // O modelo do Minecraft mede em 1/16 de bloco; a cena, em blocos.
      posicoes.push(canto[0] / 16, canto[1] / 16, canto[2] / 16);
      normais.push(quad.normal[0], quad.normal[1], quad.normal[2]);
      uvs.push(quad.uv[i][0] / 16, quad.uv[i][1] / 16);
    });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometria = new BufferGeometry();
  geometria.setAttribute("position", new Atributo(posicoes, 3));
  geometria.setAttribute("normal", new Atributo(normais, 3));
  geometria.setAttribute("uv", new Atributo(uvs, 2));
  geometria.setIndex(indices);
  return geometria;
}

function geometriaDeMalha(runtime: ThreeDoMotor, malha: MalhaSimples): GeometriaPort {
  const BufferGeometry = exigir(runtime.BufferGeometry, "BufferGeometry");
  const Atributo = exigir(runtime.Float32BufferAttribute, "Float32BufferAttribute");
  const geometria = new BufferGeometry();
  geometria.setAttribute("position", new Atributo(malha.posicoes, 3));
  geometria.setAttribute("normal", new Atributo(malha.normais, 3));
  geometria.setAttribute("uv", new Atributo(malha.uvs, 2));
  geometria.setIndex(malha.indices);
  return geometria;
}

/** Agrupa quads por chave de textura. */
function porTextura(quads: QuadDaCaixa[]): Map<string, QuadDaCaixa[]> {
  const grupos = new Map<string, QuadDaCaixa[]>();
  for (const quad of quads) {
    const chave = String(quad.textura);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(quad);
    else grupos.set(chave, [quad]);
  }
  return grupos;
}

export interface PonteDoMotor {
  texturaDeCanvas(canvas: unknown): TexturaPort;
  /**
   * Carrega uma textura de uma URL.
   *
   * `flipY` desliga a inversão vertical do carregador padrão: as texturas do
   * Minecraft contam o v a partir do TOPO, então quem usa UV do jogo (blocos,
   * itens, armaduras) precisa de `flipY: false`. O padrão é o do Three (true).
   */
  texturaDeUrl(url: string, opcoes?: { flipY?: boolean }): Promise<TexturaPort>;
  /** Um grupo com uma malha por textura (as texturas vêm por chave). */
  malhaDeQuads(
    quads: QuadDaCaixa[],
    texturas: Record<string, TexturaPort>,
    opcoes?: { nome?: string; ladoDuplo?: boolean },
  ): ObjetoPort;
  /** Uma malha por textura a partir do mesher da cena. */
  malhaDaCena(malha: MalhaAgrupada, texturas: Record<string, TexturaPort>): ObjetoPort;
  /** O cosmético como grupo filho do osso. */
  cosmeticoNoOsso(osso: ObjetoPort, cosmetico: Cosmetico, texturas: TexturaPort[]): ObjetoPort;
}

/**
 * Cria a ponte com o namespace Three do host.
 *
 * Só lança na hora de USAR um recurso: um host que não desenha cosméticos não
 * precisa de `CanvasTexture`, por exemplo.
 */
export function criarPonteDoMotor(three: unknown): PonteDoMotor {
  const runtime = three as ThreeDoMotor;
  if (typeof runtime?.Mesh !== "function" || typeof runtime?.Group !== "function") {
    throw new ErroDoMotor("THREE_INCOMPLETO", "a ponte precisa de Mesh e Group no namespace Three");
  }

  const materialDeTextura = (textura: TexturaPort, ladoDuplo: boolean): MaterialPort => {
    const Material = exigir(runtime.MeshLambertMaterial, "MeshLambertMaterial");
    return new Material({
      map: textura,
      transparent: true,
      alphaTest: 0.1,
      side: ladoDuplo ? runtime.DoubleSide : runtime.FrontSide,
    });
  };

  return {
    texturaDeCanvas(canvas): TexturaPort {
      const CanvasTexture = exigir(runtime.CanvasTexture, "CanvasTexture");
      const textura = new CanvasTexture(canvas);
      if (runtime.NearestFilter !== undefined) {
        textura.magFilter = runtime.NearestFilter;
        textura.minFilter = runtime.NearestFilter;
      }
      textura.needsUpdate = true;
      return textura;
    },

    texturaDeUrl(url, opcoes = {}): Promise<TexturaPort> {
      const Loader = exigir(runtime.TextureLoader, "TextureLoader");
      return new Promise((resolver, rejeitar) => {
        new Loader().load(
          url,
          (textura) => {
            if (runtime.NearestFilter !== undefined) {
              textura.magFilter = runtime.NearestFilter;
              textura.minFilter = runtime.NearestFilter;
            }
            if (opcoes.flipY !== undefined) textura.flipY = opcoes.flipY;
            textura.needsUpdate = true;
            resolver(textura);
          },
          undefined,
          (erro) => rejeitar(new ErroDoMotor("TEXTURA_FALHOU", `não carreguei ${url}: ${String(erro)}`)),
        );
      });
    },

    malhaDeQuads(quads, texturas, opcoes = {}): ObjetoPort {
      const grupo = new runtime.Group();
      grupo.name = opcoes.nome ?? "DzBotMalha";
      for (const [chave, doGrupo] of porTextura(quads)) {
        const textura = texturas[chave];
        if (!textura) {
          throw new ErroDoMotor("TEXTURA_AUSENTE", `nenhuma textura para a chave ${chave}`);
        }
        const malha = new runtime.Mesh(
          geometriaDeQuads(runtime, doGrupo),
          materialDeTextura(textura, opcoes.ladoDuplo ?? false),
        );
        malha.name = `Malha_${chave}`;
        grupo.add(malha);
      }
      return grupo;
    },

    malhaDaCena(malha, texturas): ObjetoPort {
      const grupo = new runtime.Group();
      grupo.name = "DzBotCena";
      for (const [chave, simples] of Object.entries(malha.porTextura)) {
        const textura = texturas[chave];
        if (!textura) {
          throw new ErroDoMotor("TEXTURA_AUSENTE", `nenhuma textura para a chave ${chave}`);
        }
        const objeto = new runtime.Mesh(
          geometriaDeMalha(runtime, simples),
          materialDeTextura(textura, false),
        );
        objeto.name = `Cena_${chave}`;
        grupo.add(objeto);
      }
      return grupo;
    },

    cosmeticoNoOsso(osso, cosmetico, texturas): ObjetoPort {
      const grupo = new runtime.Group();
      grupo.name = `Cosmetico_${cosmetico.id}`;
      grupo.position.set(cosmetico.offset[0] / 16, cosmetico.offset[1] / 16, cosmetico.offset[2] / 16);
      grupo.rotation.set(
        (cosmetico.rotacao[0] * Math.PI) / 180,
        (cosmetico.rotacao[1] * Math.PI) / 180,
        (cosmetico.rotacao[2] * Math.PI) / 180,
      );
      grupo.scale.set(...cosmetico.escala);

      for (const [indice, elemento] of cosmetico.elementos.entries()) {
        const quads = quadsDoElemento(elemento);
        if (quads.length === 0) continue;
        const porIndice = new Map<string, QuadDaCaixa[]>();
        for (const quad of quads) {
          const chave = String(quad.textura);
          const lista = porIndice.get(chave) ?? [];
          lista.push(quad);
          porIndice.set(chave, lista);
        }
        for (const [chave, lista] of porIndice) {
          const textura = texturas[Number(chave)] ?? texturas[0];
          if (!textura) continue;
          const malha = new runtime.Mesh(geometriaDeQuads(runtime, lista), materialDeTextura(textura, true));
          malha.name = `Cosmetico_${cosmetico.id}_${indice}_${chave}`;
          grupo.add(malha);
        }
      }
      osso.add(grupo);
      return grupo;
    },
  };
}
