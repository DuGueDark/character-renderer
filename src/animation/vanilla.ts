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
/** Quadro perdido (aba em segundo plano) não avança a fase. */
const MAX_FRAME_DT = 0.5;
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
 * envergação), as pernas juntas. É o que o LabyMod mostra no preview, e é
 * o que dá para ler num cartão.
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
}

export interface PoseDoPersonagem {
  ossos: OssosDoPersonagem;
  /** Deslocamento vertical do quadril (o "waist" do viewer). */
  quadril: { x: number; y: number; z: number };
  fase: number;
  velocidade: number;
  amplitude: number;
  noAr: number;
  agachado: number;
  planando: number;
  voandoCriativo: number;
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
  }

  return {
    ossos,
    quadril: {
      x: 0,
      y:
        -SNEAK_DROP * agachado -
        Math.abs(Math.sin(fase)) * WALK_BOB * amplitude,
      z: 0,
    },
    fase,
    velocidade,
    amplitude,
    noAr: noArBruto,
    agachado,
    planando,
    voandoCriativo: hover,
    yawDoCorpo,
    yawDaCabeca,
  };
}
