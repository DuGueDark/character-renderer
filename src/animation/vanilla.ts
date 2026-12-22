/**
 * Pure Minecraft player-pose math shared by character-scene adapters.
 *
 * This module has no browser, React, bot, or Three.js dependency. Angles are
 * radians; input state is supplied by the host (a fixture, replay, or app).
 */

/* ─────────────────────────────────────────────────────────────────────────────
 * CONSTANTES (as do viewer, que são as do vanilla)
 * ───────────────────────────────────────────────────────────────────────────── */

/** Teto do balanço de membro: um teleporte não pode girar os braços. */
const MAX_SWING = 0.9;
/**
 * A velocidade de corrida do jogador (blocos/s).
 *
 * ⭐ EXPORTADA: o rig da prévia do inventário (o `rigDoAvatar.ts`) usa este
 * número para a mesma conta, e uma CÓPIA dele seria dois donos do mesmo
 * número — mudando um, a prévia passaria a andar num ritmo diferente do
 * palco.
 */
export const SPRINT_SPEED = 4.3176;
/** Abaixo disso, o jogador está parado. */
const IDLE_SPEED = 0.05;
const MAX_SPEED = 12;
/** O vanilla trava o pitch da cabeça em ±80°. */
const PITCH_LIMIT = (80 * Math.PI) / 180;
/** E o yaw da cabeça em ±80° também. */
const HEAD_YAW_LIMIT = (80 * Math.PI) / 180;
/**
 * O CORPO SEGUE A CABEÇA — e os três números do vanilla estão escritos no
 * `playerAnimation.js` do viewer, com o porquê de cada um:
 *
 *   - 30° é o GATILHO: dentro dele o corpo não se mexe (é por isso que um
 *     personagem andando de lado continua virado para onde ia);
 *   - 75° é o TETO: passando dele o corpo é arrastado, senão a cabeça vira as
 *     costas — o Minecraft nunca faz isso;
 *   - o corpo tem limite de 80°, igual ao da cabeça: nenhum dos dois pode
 *     cortar a faixa de que o outro precisa.
 */
const BODY_FOLLOW_TRIGGER = (30 * Math.PI) / 180;
const HEAD_FROM_BODY_LIMIT = (75 * Math.PI) / 180;
const BODY_YAW_LIMIT = (80 * Math.PI) / 180;
/** Com que velocidade o corpo alcança a cabeça depois do gatilho. */
const BODY_FOLLOW_DAMP = 7;
/** Cadência do passo: mínima (parado) e máxima (correndo). */
const PHASE_RATE_MIN = 1.1;
const PHASE_RATE_MAX = 4.4;
/** A respiração parada: quase imperceptível, como no jogo. */
const BREATH_RATE = 1.1;
/**
 * A amplitude da respiração (rad).
 *
 * ⭐ EXPORTADA pelo mesmo motivo do `SPRINT_SPEED`: o rig da prévia do
 * inventário usa este número, e uma cópia seria dois donos dele.
 */
export const BREATH_AMPLITUDE = 0.012;
/** Os braços não ficam colados ao tronco. */
const ARM_SPLAY = 0.06;
/** Deslocamento do quadril ao agachar (0.3 bloco, como o vanilla). */
const SNEAK_DROP = 4.8;
const SNEAK_LEAN = 0.32;
/** O sobe-e-desce do quadril a cada passo. */
const WALK_BOB = 0.45;
/** Com que velocidade o ângulo da cabeça/pitch acompanha o dado. */
export const ROTATION_DAMP = 14;
/** Com que velocidade a pose de ar entra e sai (nunca dá um salto). */
export const BLEND_DAMP = 8;

/**
 * ⭐ OS NOMES DOS OSSOS SÃO OS DO VANILLA (e os do viewer 3D).
 *
 * `body`, `head`, `leftArm`… são os nomes do MODELO (e do `playerAnimation.js`
 * do viewer). Usar o nome do modelo é o que permite aplicar a MESMA pose no
 * boneco 2D e no boneco 3D sem uma tabela de tradução — e sem o risco de a
 * tradução ficar dessincronizada.
 */
const NOME_DOS_OSSOS = [
  "body",
  "head",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
] as const;

type NomeDoOsso = (typeof NOME_DOS_OSSOS)[number];

export interface Angulo {
  x: number;
  y: number;
  z: number;
}

export type OssosDoPersonagem = Record<NomeDoOsso, Angulo>;

/* ─────────────────────────────────────────────────────────────────────────────
 * POSTURAS E AÇÕES
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A postura do corpo inteiro. Ela é escolhida, não misturada com o passo: um
 * personagem sentado não "anda um pouco".
 */
export const POSTURAS = [
  "em-pe",
  "nadando",
  "escalando",
  "sentado",
  "montado",
  "deitado",
] as const;

export type PosturaDoPersonagem = (typeof POSTURAS)[number];

/** O que os braços (e às vezes o tronco) estão fazendo. */
export const ACOES = [
  "nenhuma",
  "atacar",
  "usar-item",
  "defender",
  "mirar",
  "levar-dano",
  "morrer",
] as const;

export type AcaoDoPersonagem = (typeof ACOES)[number];

/**
 * A curva do golpe: rápida na descida, lenta na volta.
 *
 * `acaoT` é o progresso (0..1) da ação. Sem ele, o golpe é periódico no tempo.
 * A curva é quadrática de propósito: o pico fica em `sin²`, ou seja, o braço
 * chega rápido e sai devagar, como o `attackTime` do vanilla.
 */
export function curvaDoGolpe(acaoT: number): number {
  const t = limitar(finito(acaoT, 0), 0, 1);
  const pico = Math.sin(t * Math.PI);
  const curva = pico * pico;
  // sin(π)² não é exatamente 0 em ponto flutuante; o repouso é exato.
  return t >= 1 ? 0 : curva;
}

function normalizarPostura(valor: PosturaDoPersonagem | undefined): PosturaDoPersonagem {
  return valor !== undefined && (POSTURAS as readonly string[]).includes(valor)
    ? valor
    : "em-pe";
}

function normalizarAcao(valor: AcaoDoPersonagem | undefined): AcaoDoPersonagem {
  return valor !== undefined && (ACOES as readonly string[]).includes(valor)
    ? valor
    : "nenhuma";
}

/* ─────────────────────────────────────────────────────────────────────────────
 * A POSE
 * ───────────────────────────────────────────────────────────────────────────── */

/** Pose de QUEDA: braços abertos, uma perna puxada para trás. */
const POSE_DA_QUEDA: Record<NomeDoOsso, Angulo> = {
  body: { x: -0.12, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0 },
  leftArm: { x: 0.2, y: 0, z: 1.15 },
  rightArm: { x: 0.2, y: 0, z: -1.15 },
  leftLeg: { x: -0.2, y: 0, z: 0.12 },
  rightLeg: { x: 0.3, y: 0, z: -0.12 },
};

/**
 * VOO CRIATIVO (sem queda): braços colados ao corpo, pernas paralelas e
 * esticadas, corpo levemente inclinado para a frente.
 */
const POSE_DO_VOO: Record<NomeDoOsso, Angulo> = {
  body: { x: 0.08, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0 },
  leftArm: { x: 0.12, y: 0, z: 0.08 },
  rightArm: { x: 0.12, y: 0, z: -0.08 },
  leftLeg: { x: 0.06, y: 0, z: 0 },
  rightLeg: { x: 0.06, y: 0, z: 0 },
};

/**
 * ⭐ PLANANDO — e a pose foi LIDA DEPOIS DE OLHADA.
 *
 * O vanilla deita o corpo (x = −1.15, o corpo horizontal, porque quem plana
 * está caindo de bruços). Mas o painel olha o boneco DE FRENTE: com o corpo
 * horizontal, o print mostra um monte de braços e cabeça — e o boneco some
 * atrás da própria pose (medido).
 *
 * ⇒ A pose do painel é a do vanilla LIDA DE FRENTE: o corpo em pé (com um
 * leve inclinação para a frente), os braços PARA TRÁS e abertos (a
 * envergação), as pernas juntas. É o que o LabyMod mostra no preview, e é o
 * que dá para ler num cartão.
 */
const POSE_DO_PLANO: Record<NomeDoOsso, Angulo> = {
  body: { x: 0.16, y: 0, z: 0 },
  head: { x: -0.12, y: 0, z: 0 },
  leftArm: { x: -0.6, y: 0, z: 0.3 },
  rightArm: { x: -0.6, y: 0, z: -0.3 },
  leftLeg: { x: 0.18, y: 0, z: 0.04 },
  rightLeg: { x: 0.18, y: 0, z: -0.04 },
};

/* ─────────────────────────────────────────────────────────────────────────────
 * FERRAMENTAS NUMÉRICAS
 * ───────────────────────────────────────────────────────────────────────────── */

function finito(valor: unknown, reserva = 0): number {
  return Number.isFinite(valor) ? (valor as number) : reserva;
}

function limitar(valor: number, minimo: number, maximo: number): number {
  if (valor < minimo) return minimo;
  if (valor > maximo) return maximo;
  return valor;
}

/** A rotação mais curta de `de` até `para`, em (-π, π]. */
export function menorDelta(de: number, para: number): number {
  const delta = (finito(para, 0) - finito(de, 0)) % (Math.PI * 2);
  if (delta > Math.PI) return delta - Math.PI * 2;
  if (delta < -Math.PI) return delta + Math.PI * 2;
  return delta;
}

/**
 * Suavização exponencial independente da taxa de quadros.
 * `alpha = 1 - exp(-k*dt)` fica sempre dentro de [0,1), então o valor CONVERGE
 * para o alvo em vez de oscilar em volta dele.
 */
export function suavizar(atual: number, alvo: number, taxa: number, dt: number): number {
  const de = finito(atual, 0);
  if (!Number.isFinite(dt) || dt <= 0) return de;
  return de + (finito(alvo, 0) - de) * (1 - Math.exp(-taxa * dt));
}

/** Como `suavizar`, mas pelo caminho curto do círculo. */
export function suavizarAngulo(
  atual: number,
  alvo: number,
  taxa: number,
  dt: number,
): number {
  const de = finito(atual, 0);
  return suavizar(de, de + menorDelta(de, alvo), taxa, dt);
}

/**
 * Para onde o CORPO deve estar, dado para onde a CABEÇA está.
 *
 * É a regra do vanilla (gatilho de 30°, teto de 75°). `atual === null` é o
 * primeiro quadro: ainda não há histórico, e o corpo nasce alinhado com a
 * cabeça em vez de dar um salto na primeira vez que o bot olha de lado.
 */
export function corpoSegueAHead(
  atual: number | null,
  cabeca: number,
  dt: number,
): number {
  if (atual === null) return cabeca;
  const delta = menorDelta(atual, cabeca);
  const magnitude = Math.abs(delta);
  if (magnitude > HEAD_FROM_BODY_LIMIT) {
    return cabeca - Math.sign(delta) * HEAD_FROM_BODY_LIMIT;
  }
  if (magnitude <= BODY_FOLLOW_TRIGGER) return atual;
  return suavizarAngulo(atual, cabeca, BODY_FOLLOW_DAMP, dt);
}

/** A cadência do passo: cresce com a velocidade e tem teto. */
export function taxaDaFase(velocidade: number): number {
  return limitar(
    PHASE_RATE_MIN + finito(velocidade, 0) * 0.75,
    PHASE_RATE_MIN,
    PHASE_RATE_MAX,
  );
}

/**
 * A amplitude do balanço: 0 parado, 1 correndo.
 *
 * É uma RAIZ, e não uma reta: os primeiros blocos percorridos já mexem bem
 * mais do que os últimos — é assim que o vanilla responde à aceleração.
 */
export function amplitudeDoPasso(velocidade: number): number {
  if (!Number.isFinite(velocidade) || velocidade <= IDLE_SPEED) return 0;
  return Math.sqrt(Math.min(1, velocidade / SPRINT_SPEED));
}

function misturar(de: number, para: number, quanto: number): number {
  return de + (para - de) * quanto;
}

function misturarAngulo(angulo: Angulo, eixo: "x" | "y" | "z", valor: number, quanto: number): void {
  angulo[eixo] = misturar(angulo[eixo], valor, quanto);
}

function anguloZero(): Angulo {
  return { x: 0, y: 0, z: 0 };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * A ENTRADA DA POSE
 * ───────────────────────────────────────────────────────────────────────────── */

export interface EntradaDaPose {
  /** Segundos do relógio da animação (o `t` do vanilla). */
  t: number;
  /** Velocidade HORIZONTAL real, em blocos/s. */
  velocidade: number;
  /** Acumulador de fase; sem ele, é derivado de `t` e da velocidade. */
  fase?: number;
  /** Pitch da cabeça, em radianos (interno do mineflayer). */
  pitch: number;
  /** Yaw da cabeça, em radianos. */
  headYaw: number;
  /** Yaw do corpo, em radianos. */
  bodyYaw: number;
  /** Yaw da malha (a referência de todos os ângulos). */
  yawReferencia: number;
  /** O bot está no ar (medido). */
  noAr?: boolean;
  /** O bot está planando de elitra (medido). */
  planando?: boolean;
  /** O bot está em voo criativo (medido). */
  voandoCriativo?: boolean;
  /** O bot está agachado (medido). */
  agachado?: boolean;
  /** Postura do corpo inteiro (nadando, sentado…). Padrão `em-pe`. */
  postura?: PosturaDoPersonagem;
  /** Ação dos braços (atacar, defender…). Padrão `nenhuma`. */
  acao?: AcaoDoPersonagem;
  /** Progresso da ação (0..1). Sem ele, o golpe é periódico no tempo. */
  acaoT?: number;
}

/** Rotação e deslocamento aplicados ao modelo inteiro (além da pose). */
export interface RaizDaPose {
  rotacao: Angulo;
  /** Em 1/16 de bloco, como o `quadril`. */
  deslocamento: { x: number; y: number; z: number };
}

export interface PoseDoPersonagem {
  ossos: OssosDoPersonagem;
  /** Deslocamento vertical do quadril (o "waist" do viewer). */
  quadril: { x: number; y: number; z: number };
  /** Transformação do modelo inteiro (deitado, morto…). */
  raiz: RaizDaPose;
  fase: number;
  velocidade: number;
  amplitude: number;
  noAr: number;
  agachado: number;
  planando: number;
  voandoCriativo: number;
  postura: PosturaDoPersonagem;
  acao: AcaoDoPersonagem;
  /** Yaw do corpo em relação à malha (radianos). */
  yawDoCorpo: number;
  /** Yaw da cabeça em relação ao corpo (radianos). */
  yawDaCabeca: number;
}

/**
 * A pose do player, em radianos.
 *
 * ⚠️ O QUE É DO VANILLA E O QUE É ADAPTAÇÃO:
 *   - os ÂNGULOS dos membros e da cabeça são as fórmulas do `ModelPlayer`;
 *   - a REGRA do corpo seguir a cabeça (30°/75°) é a do cliente vanilla;
 *   - o ACUMULADOR de fase é proporcional à velocidade real medida aqui
 *     (o cliente vanilla acumula a distância percorrida; aqui a velocidade
 *     vem da posição real do bot).
 */
export function computarPoseDoPersonagem(entrada: EntradaDaPose): PoseDoPersonagem {
  const t = finito(entrada.t, 0);
  const velocidade = limitar(finito(entrada.velocidade, 0), 0, MAX_SPEED);
  const pitch = limitar(finito(entrada.pitch, 0), -PITCH_LIMIT, PITCH_LIMIT);
  const yawReferencia = finito(entrada.yawReferencia, 0);
  const headYaw = finito(entrada.headYaw, yawReferencia);
  const bodyYaw = finito(entrada.bodyYaw, headYaw);
  const noArBruto = entrada.noAr === true ? 1 : 0;
  const agachado = entrada.agachado === true ? 1 : 0;
  const planando = entrada.planando === true ? 1 : 0;
  const voandoCriativo = entrada.voandoCriativo === true ? 1 : 0;
  const postura = normalizarPostura(entrada.postura);
  const acao = normalizarAcao(entrada.acao);

  const fase =
    entrada.fase === undefined ? t * taxaDaFase(velocidade) : finito(entrada.fase, 0);

  const amplitude = amplitudeDoPasso(velocidade);
  const balanco = Math.sin(fase) * amplitude * MAX_SWING;
  const balancoDoBraco = -balanco * 0.85;
  const respiracao = Math.sin(t * BREATH_RATE * Math.PI * 2) * BREATH_AMPLITUDE;

  const ossos: OssosDoPersonagem = {
    leftArm: { x: balancoDoBraco, y: 0, z: ARM_SPLAY },
    rightArm: { x: -balancoDoBraco, y: 0, z: -ARM_SPLAY },
    leftLeg: { x: balanco, y: 0, z: 0 },
    rightLeg: { x: -balanco, y: 0, z: 0 },
    body: { x: respiracao, y: 0, z: 0 },
    head: { x: -pitch, y: 0, z: 0 },
  };

  /*
   * A POSE DE AR É ESCOLHIDA, NÃO MISTURADA.
   *
   * A primeira versão aplicava a pose de QUEDA e depois a de VOO por cima, e
   * o corpo saía torto — a média de duas poses opostas não é pose nenhuma.
   * A prioridade é da mais específica para a menos: PLANO > VOO > QUEDA.
   */
  const hover = voandoCriativo * (1 - planando);
  if (noArBruto > 0) {
    const poseDeAr = planando > 0 ? POSE_DO_PLANO : hover > 0 ? POSE_DO_VOO : POSE_DA_QUEDA;
    for (const nome of NOME_DOS_OSSOS) {
      const alvo = poseDeAr[nome];
      misturarAngulo(ossos[nome], "x", alvo.x, noArBruto);
      misturarAngulo(ossos[nome], "y", alvo.y, noArBruto);
      misturarAngulo(ossos[nome], "z", alvo.z, noArBruto);
    }
  }

  const quadril = {
    x: 0,
    y: -Math.abs(Math.sin(fase)) * WALK_BOB * amplitude,
    z: 0,
  };
  const raiz: RaizDaPose = {
    rotacao: anguloZero(),
    deslocamento: { x: 0, y: 0, z: 0 },
  };

  aplicarPostura(postura, ossos, quadril, raiz, {
    fase,
    pitch,
    t,
    respiracao,
    balanco,
    noAr: noArBruto,
    agachado,
  });

  aplicarAcao(acao, ossos, quadril, raiz, {
    t,
    pitch,
    acaoT: entrada.acaoT,
    postura,
  });

  // A cabeça é filha do corpo, então ela carrega só a sobra do yaw.
  const yawDoCorpo = limitar(
    menorDelta(yawReferencia, bodyYaw),
    -BODY_YAW_LIMIT,
    BODY_YAW_LIMIT,
  );
  const yawDaCabeca = limitar(
    menorDelta(yawReferencia + yawDoCorpo, headYaw),
    -HEAD_YAW_LIMIT,
    HEAD_YAW_LIMIT,
  );
  ossos.body.y = yawDoCorpo;
  ossos.head.y = yawDaCabeca;

  // Quem plana olha para onde vai: a cabeça sobe em relação ao corpo.
  if (planando > 0) {
    ossos.head.x -= 0.45 * planando;
  }

  if (agachado > 0) {
    ossos.body.x -= SNEAK_LEAN * agachado;
    ossos.head.x += 0.12 * agachado;
    ossos.leftLeg.x += 0.18 * agachado;
    ossos.rightLeg.x -= 0.18 * agachado;
    quadril.y -= SNEAK_DROP * agachado;
  }

  return {
    ossos,
    quadril,
    raiz,
    fase,
    velocidade,
    amplitude,
    noAr: noArBruto,
    agachado,
    planando,
    voandoCriativo: hover,
    postura,
    acao,
    yawDoCorpo,
    yawDaCabeca,
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * POSTURAS
 * ───────────────────────────────────────────────────────────────────────────── */

interface ContextoDaPose {
  fase: number;
  pitch: number;
  t: number;
  respiracao: number;
  balanco: number;
  noAr: number;
  agachado: number;
}

function aplicarPostura(
  postura: PosturaDoPersonagem,
  ossos: OssosDoPersonagem,
  quadril: PoseDoPersonagem["quadril"],
  raiz: RaizDaPose,
  ctx: ContextoDaPose,
): void {
  switch (postura) {
    case "nadando": {
      /*
       * O corpo de bruços lido de frente (mesma decisão da pose de elytra):
       * o tronco inclina, a cabeça compensa para olhar à frente e os braços
       * fazem o crawl em oposição. A fase dá a braçada.
       */
      const bracada = Math.sin(ctx.fase * 1.7);
      ossos.body.x = -0.8 + ctx.respiracao;
      ossos.head.x = 0.5 - ctx.pitch * 0.35;
      ossos.leftArm = { x: 2.15 + bracada * 0.65, y: 0, z: 0.28 };
      ossos.rightArm = { x: 2.15 - bracada * 0.65, y: 0, z: -0.28 };
      ossos.leftLeg = { x: 0.22 + bracada * 0.18, y: 0, z: 0.06 };
      ossos.rightLeg = { x: 0.22 - bracada * 0.18, y: 0, z: -0.06 };
      quadril.y = -2;
      return;
    }
    case "escalando": {
      // Braços para cima, alternando; pernas dobradas acompanham.
      const subida = Math.sin(ctx.fase * 1.4);
      ossos.body.x = 0.1 + ctx.respiracao;
      ossos.head.x = -0.15 - ctx.pitch * 0.4;
      ossos.leftArm = { x: 2.45 + subida * 0.4, y: 0, z: 0.12 };
      ossos.rightArm = { x: 2.45 - subida * 0.4, y: 0, z: -0.12 };
      ossos.leftLeg = { x: 0.55 - subida * 0.3, y: 0, z: 0.04 };
      ossos.rightLeg = { x: 0.55 + subida * 0.3, y: 0, z: -0.04 };
      quadril.y = 0;
      return;
    }
    case "sentado": {
      /*
       * Coxas para a frente E abertas: vistas de frente, coxas 100%
       * horizontais somem no encurtamento (medido no print de contato) — o
       * afastamento lateral é o que faz a pose ler como "sentado".
       */
      ossos.body.x = 0.04 + ctx.respiracao;
      ossos.head.x = -ctx.pitch * 0.6;
      ossos.leftArm = { x: 0.5, y: 0, z: 0.2 };
      ossos.rightArm = { x: 0.5, y: 0, z: -0.2 };
      ossos.leftLeg = { x: 1.15, y: 0, z: 0.32 };
      ossos.rightLeg = { x: 1.15, y: 0, z: -0.32 };
      quadril.y = -5;
      return;
    }
    case "montado": {
      // Pernas abertas em volta da montaria, rédeas na frente.
      ossos.body.x = 0.06 + ctx.respiracao;
      ossos.head.x = -ctx.pitch * 0.6;
      ossos.leftArm = { x: 0.85, y: 0, z: 0.1 };
      ossos.rightArm = { x: 0.85, y: 0, z: -0.1 };
      ossos.leftLeg = { x: 0.9, y: 0, z: 0.55 };
      ossos.rightLeg = { x: 0.9, y: 0, z: -0.55 };
      quadril.y = -3;
      return;
    }
    case "deitado": {
      /*
       * Deitado de costas: o MODELO INTEIRO gira pela raiz (os ossos são
       * irmãos, girar o `body` não levaria a cabeça junto). O pivô da raiz é
       * nos pés, então o deslocamento põe o corpo na horizontal e acima do
       * chão.
       *
       * ⭐ O eixo é o Z, não o X: girando em X o corpo fica apontando para
       * DENTRO da tela e o print mostra um emaranhado encurtado (medido). Em
       * Z ele deita atravessado, que é o que se lê de frente.
       */
      raiz.rotacao.z = -Math.PI / 2;
      raiz.deslocamento.x = -16;
      raiz.deslocamento.y = 4;
      ossos.body.x = 0;
      ossos.head.x = 0.25;
      ossos.leftArm = { x: 0, y: 0, z: 0.16 };
      ossos.rightArm = { x: 0, y: 0, z: -0.16 };
      ossos.leftLeg = { x: 0.05, y: 0, z: 0.05 };
      ossos.rightLeg = { x: 0.05, y: 0, z: -0.05 };
      quadril.y = 0;
      return;
    }
    case "em-pe":
    default:
      return;
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
 * AÇÕES
 * ───────────────────────────────────────────────────────────────────────────── */

interface ContextoDaAcao {
  t: number;
  pitch: number;
  acaoT?: number;
  postura: PosturaDoPersonagem;
}

function aplicarAcao(
  acao: AcaoDoPersonagem,
  ossos: OssosDoPersonagem,
  quadril: PoseDoPersonagem["quadril"],
  raiz: RaizDaPose,
  ctx: ContextoDaAcao,
): void {
  if (acao === "nenhuma") return;
  // A ação não rouba a postura deitada (dormindo), mas anda sobre as outras.
  const progresso = limitar(
    finito(ctx.acaoT, (ctx.t * 1.5) % 1),
    0,
    1,
  );

  switch (acao) {
    case "atacar": {
      // Braço direito desce em arco; o tronco acompanha de leve.
      // O pico é ~1,65 rad (braço na horizontal, à frente): 2,25 passava do
      // ombro e o print lia como continência (medido na folha de poses).
      const golpe = curvaDoGolpe(progresso);
      ossos.rightArm.x = 0.15 + golpe * 1.5;
      ossos.rightArm.z = -0.08 - golpe * 0.2;
      ossos.leftArm.x -= golpe * 0.25;
      ossos.body.x += golpe * 0.08;
      ossos.head.x -= golpe * 0.08;
      return;
    }
    case "usar-item": {
      // A mão sobe até a boca.
      ossos.rightArm.x = 1.75;
      ossos.rightArm.z = -0.45;
      ossos.head.x += 0.1;
      return;
    }
    case "defender": {
      // Os dois braços à frente, como quem segura o escudo.
      ossos.leftArm.x = 1.1;
      ossos.leftArm.z = 0.55;
      ossos.rightArm.x = 1.1;
      ossos.rightArm.z = -0.55;
      ossos.body.x += 0.06;
      return;
    }
    case "mirar": {
      // Braço direito estendido (arco/espada), esquerdo apoiando.
      ossos.rightArm.x = 1.6;
      ossos.rightArm.z = -0.05;
      ossos.leftArm.x = 1.35;
      ossos.leftArm.z = 0.2;
      return;
    }
    case "levar-dano": {
      // Cabeça para trás, braços abrindo, tronco recuando.
      ossos.head.x -= 0.35;
      ossos.body.x -= 0.12;
      ossos.leftArm.x -= 0.15;
      ossos.rightArm.x -= 0.15;
      ossos.leftArm.z = 0.7;
      ossos.rightArm.z = -0.7;
      return;
    }
    case "morrer": {
      // Cai para o lado: a raiz gira e o corpo fica mole.
      raiz.rotacao.z = -Math.PI / 2;
      raiz.deslocamento.x = -16;
      raiz.deslocamento.y = 4;
      ossos.body.x = 0.12;
      ossos.head.x = 0.3;
      ossos.leftArm = { x: 0.2, y: 0, z: 0.25 };
      ossos.rightArm = { x: 0.2, y: 0, z: -0.25 };
      ossos.leftLeg = { x: 0.08, y: 0, z: 0.08 };
      ossos.rightLeg = { x: 0.08, y: 0, z: -0.08 };
      quadril.y = 0;
      return;
    }
  }
}
