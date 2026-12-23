/**
 * Animação como arquivo (`dzbot.animation` v1): leitura, amostragem, camadas
 * e eventos.
 *
 * Tudo aqui é puro (sem DOM, sem Three): a animação vira um mapa de ângulos
 * por osso, e quem desenha é a cena. O mesmo quadro pode ser aplicado na pose
 * procedural (`aplicarQuadroNaPose`) ou lido por um host que tenha o próprio
 * rig.
 */

import type { Angulo, PoseDoPersonagem } from "../animation/vanilla.js";
import {
  ErroDoMotor,
  exigirCampo,
  exigirFormato,
  exigirNumero,
} from "./formato.js";

/** Os ossos que uma animação pode mover (os mesmos do rig de 6 ossos). */
export const OSSOS_DA_ANIMACAO = [
  "body",
  "head",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
] as const;

export type OssoDaAnimacao = (typeof OSSOS_DA_ANIMACAO)[number];

/** Como um keyframe chega no próximo. */
export const EASINGS = [
  "linear",
  "step",
  "easeIn",
  "easeOut",
  "easeInOut",
] as const;

export type Easing = (typeof EASINGS)[number];

export interface Keyframe {
  /** Tempo em segundos. */
  t: number;
  x: number;
  y: number;
  z: number;
  easing: Easing;
}

/** Uma pista (rotação e/ou posição) de um osso. */
export interface CanalDaAnimacao {
  rotacao?: Keyframe[];
  posicao?: Keyframe[];
}

export interface EventoDaAnimacao {
  t: number;
  nome: string;
}

export interface Animacao {
  id: string;
  loop: boolean;
  /** Duração em segundos (a maior chave, se o arquivo não disser). */
  duracao: number;
  canais: Partial<Record<OssoDaAnimacao, CanalDaAnimacao>>;
  eventos: EventoDaAnimacao[];
}

/** O estado da animação num instante. */
export interface QuadroDaAnimacao {
  /** Tempo normalizado dentro da animação (0..duracao). */
  t: number;
  ossos: Partial<Record<OssoDaAnimacao, Angulo>>;
  posicoes: Partial<Record<OssoDaAnimacao, Angulo>>;
}

function easing(nome: Easing, f: number): number {
  switch (nome) {
    case "step":
      return 0;
    case "easeIn":
      return f * f;
    case "easeOut":
      return 1 - (1 - f) * (1 - f);
    case "easeInOut":
      return f * f * (3 - 2 * f);
    default:
      return f;
  }
}

function lerCampo(valor: unknown, campo: string, assetId: string): number {
  if (valor === undefined) return 0;
  return exigirNumero(valor, campo, assetId);
}

function lerEasing(valor: unknown, campo: string, assetId: string): Easing {
  if (valor === undefined) return "linear";
  if (!(EASINGS as readonly unknown[]).includes(valor)) {
    throw new ErroDoMotor(
      "VALOR_INVALIDO",
      `easing desconhecido ${JSON.stringify(valor)} (aceita ${EASINGS.join(", ")})`,
      { assetId, campo },
    );
  }
  return valor as Easing;
}

function lerKeyframes(valor: unknown, campo: string, assetId: string): Keyframe[] {
  if (!Array.isArray(valor)) {
    throw new ErroDoMotor("TIPO_INVALIDO", "esperava uma lista de keyframes", { assetId, campo });
  }
  const quadros = valor.map((entrada, indice) => {
    const onde = `${campo}[${indice}]`;
    if (typeof entrada !== "object" || entrada === null) {
      throw new ErroDoMotor("TIPO_INVALIDO", "keyframe precisa ser um objeto", { assetId, campo: onde });
    }
    const objeto = entrada as Record<string, unknown>;
    return {
      t: exigirNumero(objeto.t, `${onde}.t`, assetId),
      x: lerCampo(objeto.x, `${onde}.x`, assetId),
      y: lerCampo(objeto.y, `${onde}.y`, assetId),
      z: lerCampo(objeto.z, `${onde}.z`, assetId),
      easing: lerEasing(objeto.easing, `${onde}.easing`, assetId),
    };
  });
  return quadros.sort((a, b) => a.t - b.t);
}

/** Lê e valida um `dzbot.animation` v1. */
export function lerAnimacao(json: unknown, assetId = "animacao"): Animacao {
  const objeto = exigirFormato(json, "dzbot.animation", assetId);
  const id = String(exigirCampo<unknown>(objeto, "id", assetId));
  const loop = objeto.loop === undefined ? true : objeto.loop === true;

  const canais: Animacao["canais"] = {};
  if (objeto.canais !== undefined) {
    if (typeof objeto.canais !== "object" || objeto.canais === null) {
      throw new ErroDoMotor("TIPO_INVALIDO", "canais precisa ser um objeto", {
        assetId,
        campo: "canais",
      });
    }
    for (const [osso, canal] of Object.entries(objeto.canais as Record<string, unknown>)) {
      if (!(OSSOS_DA_ANIMACAO as readonly string[]).includes(osso)) {
        throw new ErroDoMotor(
        "OSSO_DESCONHECIDO",
        `osso ${JSON.stringify(osso)} não existe no rig (aceita ${OSSOS_DA_ANIMACAO.join(", ")})`,
        {
          assetId,
          campo: `canais.${osso}`,
        },
      );
      }
      if (typeof canal !== "object" || canal === null) {
        throw new ErroDoMotor("TIPO_INVALIDO", "canal precisa ser um objeto", {
          assetId,
          campo: `canais.${osso}`,
        },
      );
      }
      const definicao = canal as Record<string, unknown>;
      canais[osso as OssoDaAnimacao] = {
        rotacao:
          definicao.rotacao === undefined
            ? undefined
            : lerKeyframes(definicao.rotacao, `canais.${osso}.rotacao`, assetId),
        posicao:
          definicao.posicao === undefined
            ? undefined
            : lerKeyframes(definicao.posicao, `canais.${osso}.posicao`, assetId),
      };
    }
  }

  const eventos: EventoDaAnimacao[] = [];
  if (objeto.eventos !== undefined) {
    if (!Array.isArray(objeto.eventos)) {
      throw new ErroDoMotor("TIPO_INVALIDO", "eventos precisa ser uma lista", {
        assetId,
        campo: "eventos",
      });
    }
    objeto.eventos.forEach((entrada, indice) => {
      if (typeof entrada !== "object" || entrada === null) {
        throw new ErroDoMotor("TIPO_INVALIDO", "evento precisa ser um objeto", {
          assetId,
          campo: `eventos[${indice}]`,
        });
      }
      const evento = entrada as Record<string, unknown>;
      eventos.push({
        t: exigirNumero(evento.t, `eventos[${indice}].t`, assetId),
        nome: String(exigirCampo<unknown>(evento, "nome", assetId)),
      });
    });
  }

  const maiorChave = Math.max(
    0,
    ...Object.values(canais).flatMap((canal) =>
      [...(canal.rotacao ?? []), ...(canal.posicao ?? [])].map((quadro) => quadro.t),
    ),
    ...eventos.map((evento) => evento.t),
  );
  const duracao =
    objeto.duracao === undefined
      ? maiorChave
      : exigirNumero(objeto.duracao, "duracao", assetId);
  if (!(duracao > 0)) {
    throw new ErroDoMotor("VALOR_INVALIDO", "a animação precisa de duração maior que zero", {
      assetId,
      campo: "duracao",
    });
  }

  return { id, loop, duracao, canais, eventos };
}

function amostrarCanal(chaves: Keyframe[] | undefined, tempo: number): Angulo | undefined {
  if (!chaves || chaves.length === 0) return undefined;
  if (chaves.length === 1 || tempo <= chaves[0].t) {
    const { x, y, z } = chaves[0];
    return { x, y, z };
  }
  const ultima = chaves[chaves.length - 1];
  if (tempo >= ultima.t) return { x: ultima.x, y: ultima.y, z: ultima.z };
  for (let i = 0; i < chaves.length - 1; i += 1) {
    const a = chaves[i];
    const b = chaves[i + 1];
    if (tempo < a.t || tempo > b.t) continue;
    const janela = b.t - a.t;
    const f = janela === 0 ? 0 : easing(a.easing, (tempo - a.t) / janela);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  }
  return { x: ultima.x, y: ultima.y, z: ultima.z };
}

/** A animação no instante `tempo` (com loop, se ela pedir). */
export function amostrarAnimacao(animacao: Animacao, tempo: number): QuadroDaAnimacao {
  const bruto = Number.isFinite(tempo) ? tempo : 0;
  const t = animacao.loop
    ? ((bruto % animacao.duracao) + animacao.duracao) % animacao.duracao
    : Math.min(Math.max(bruto, 0), animacao.duracao);
  const ossos: QuadroDaAnimacao["ossos"] = {};
  const posicoes: QuadroDaAnimacao["posicoes"] = {};
  for (const [osso, canal] of Object.entries(animacao.canais) as Array<
    [OssoDaAnimacao, CanalDaAnimacao]
  >) {
    const rotacao = amostrarCanal(canal.rotacao, t);
    if (rotacao) ossos[osso] = rotacao;
    const posicao = amostrarCanal(canal.posicao, t);
    if (posicao) posicoes[osso] = posicao;
  }
  return { t, ossos, posicoes };
}

/**
 * Os eventos disparados quando o tempo vai de `de` a `ate`.
 *
 * Com loop, a passagem pela emenda conta: um evento depois de `de` no fim do
 * ciclo e outro no começo do ciclo seguinte disparam na mesma passagem.
 * Eventos em `t = 0` disparam na primeira reprodução (quando `de = 0`).
 */
export function eventosEntre(animacao: Animacao, de: number, ate: number): string[] {
  if (!(ate > de)) return [];
  const nomes: string[] = [];
  const duracao = animacao.duracao;
  if (!animacao.loop) {
    for (const evento of animacao.eventos) {
      if (evento.t > de && evento.t <= ate) nomes.push(evento.nome);
    }
    return nomes;
  }
  let inicio = de;
  let primeiro = de === 0;
  while (inicio < ate) {
    const base = Math.floor(inicio / duracao) * duracao;
    const fim = Math.min(ate, base + duracao);
    const a = inicio - base;
    const b = fim - base;
    const naBorda = duracao - b < 1e-9; // o fim deste ciclo é a emenda
    for (const evento of animacao.eventos) {
      /*
       * O evento em t=0 mora NA EMENDA: ele dispara no começo da reprodução
       * (a = 0) ou quando um ciclo termina (b = duração). Sem isso o evento do
       * primeiro quadro nunca tocaria de novo.
       */
      const noZero = evento.t === 0 && ((primeiro && a === 0) || (a > 0 && naBorda));
      if (noZero || (evento.t > a && evento.t <= b)) nomes.push(evento.nome);
    }
    inicio = fim;
    primeiro = false;
  }
  return nomes;
}

/** Modo de composição de uma camada sobre as anteriores. */
export type ModoDeCamada = "substituir" | "somar" | "misturar";

export interface OpcoesDaCamada {
  peso?: number;
  modo?: ModoDeCamada;
  velocidade?: number;
}

interface CamadaEmExecucao {
  id: number;
  animacao: Animacao;
  tempo: number;
  velocidade: number;
  peso: number;
  modo: ModoDeCamada;
}

export interface QuadroComposto {
  ossos: Partial<Record<OssoDaAnimacao, Angulo>>;
  posicoes: Partial<Record<OssoDaAnimacao, Angulo>>;
  eventos: Array<{ nome: string; camada: number }>;
}

/**
 * Toca animações em camadas com relógio próprio.
 *
 * O host chama `avancar(dt)` a cada quadro; o tocador soma os tempos, compõe
 * as camadas em ordem de entrada e devolve os eventos disparados no caminho.
 */
export class TocadorDeAnimacoes {
  private camadas = new Map<number, CamadaEmExecucao>();
  private proximoId = 1;

  /** A quantidade de camadas tocando. */
  get quantidade(): number {
    return this.camadas.size;
  }

  /** Os ids das camadas, na ordem em que entraram. */
  get ids(): number[] {
    return [...this.camadas.keys()];
  }

  tocar(animacao: Animacao, opcoes: OpcoesDaCamada = {}): number {
    const id = this.proximoId;
    this.proximoId += 1;
    this.camadas.set(id, {
      id,
      animacao,
      tempo: 0,
      velocidade: Number.isFinite(opcoes.velocidade) ? (opcoes.velocidade as number) : 1,
      peso: Number.isFinite(opcoes.peso) ? Math.min(1, Math.max(0, opcoes.peso as number)) : 1,
      modo: opcoes.modo ?? "substituir",
    });
    return id;
  }

  parar(id: number): void {
    this.camadas.delete(id);
  }

  limpar(): void {
    this.camadas.clear();
  }

  /** O tempo atual de uma camada (para depurar ou sincronizar eventos). */
  tempoDaCamada(id: number): number | null {
    return this.camadas.get(id)?.tempo ?? null;
  }

  /** Avança todas as camadas e devolve o quadro composto do instante. */
  avancar(dt: number): QuadroComposto {
    const passo = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const ossos: QuadroComposto["ossos"] = {};
    const posicoes: QuadroComposto["posicoes"] = {};
    const eventos: QuadroComposto["eventos"] = [];

    for (const camada of this.camadas.values()) {
      const tempoAnterior = camada.tempo;
      camada.tempo += passo * camada.velocidade;
      const quadro = amostrarAnimacao(camada.animacao, camada.tempo);
      for (const nome of eventosEntre(camada.animacao, tempoAnterior, camada.tempo)) {
        eventos.push({ nome, camada: camada.id });
      }
      this.compor(ossos, quadro.ossos, camada);
      this.compor(posicoes, quadro.posicoes, camada);
    }

    return { ossos, posicoes, eventos };
  }

  private compor(
    acumulado: QuadroComposto["ossos"],
    novo: QuadroComposto["ossos"],
    camada: CamadaEmExecucao,
  ): void {
    for (const [osso, angulo] of Object.entries(novo) as Array<[OssoDaAnimacao, Angulo]>) {
      const atual = acumulado[osso];
      const peso = camada.peso;
      if (camada.modo === "somar") {
        acumulado[osso] = atual
          ? {
              x: atual.x + angulo.x * peso,
              y: atual.y + angulo.y * peso,
              z: atual.z + angulo.z * peso,
            }
          : { x: angulo.x * peso, y: angulo.y * peso, z: angulo.z * peso };
      } else if (camada.modo === "misturar" && atual) {
        acumulado[osso] = {
          x: atual.x + (angulo.x - atual.x) * peso,
          y: atual.y + (angulo.y - atual.y) * peso,
          z: atual.z + (angulo.z - atual.z) * peso,
        };
      } else {
        acumulado[osso] = { x: angulo.x, y: angulo.y, z: angulo.z };
      }
    }
  }
}

/**
 * Aplica um quadro de animação à pose procedural.
 *
 * `somar` (padrão) soma os ângulos à pose do vanilla; `substituir` troca a
 * rotação dos ossos que a animação move (útil para uma animação de corpo
 * inteiro, como a dança).
 */
export function aplicarQuadroNaPose(
  pose: PoseDoPersonagem,
  quadro: Pick<QuadroComposto, "ossos" | "posicoes">,
  modo: "somar" | "substituir" = "somar",
): PoseDoPersonagem {
  const ossos = { ...pose.ossos };
  for (const [osso, angulo] of Object.entries(quadro.ossos) as Array<[OssoDaAnimacao, Angulo]>) {
    const atual = ossos[osso];
    ossos[osso] =
      modo === "substituir"
        ? { x: angulo.x, y: angulo.y, z: angulo.z }
        : { x: atual.x + angulo.x, y: atual.y + angulo.y, z: atual.z + angulo.z };
  }
  const deslocamentos = { ...pose.deslocamentos };
  for (const [osso, deslocamento] of Object.entries(quadro.posicoes) as Array<
    [OssoDaAnimacao, Angulo]
  >) {
    const atual = deslocamentos[osso] ?? { x: 0, y: 0, z: 0 };
    deslocamentos[osso] = {
      x: atual.x + deslocamento.x,
      y: atual.y + deslocamento.y,
      z: atual.z + deslocamento.z,
    };
  }
  return { ...pose, ossos, deslocamentos };
}
