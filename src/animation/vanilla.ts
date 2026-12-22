/**
 * Pure Minecraft player-pose math shared by character-scene adapters.
 *
 * This module has no browser, React, bot, or Three.js dependency. Angles are
 * radians; input state is supplied by the host (a fixture, replay, or app).
 *
 * ⭐ A FONTE DAS FÓRMULAS DO VANILLA: o jar do cliente 26.3
 * (`packages/dzbot-viewer/versions/26.3/26.3-client.jar`, com os nomes
 * oficiais da Mojang) foi lido por bytecode:
 *   - `net.minecraft.client.model.HumanoidModel.setupAnim` (passo, montaria,
 *     agachar, golpe, balanço dos braços, natação);
 *   - `net.minecraft.client.model.HumanoidModel.setupSwimAnimation`;
 *   - `net.minecraft.client.model.HumanoidModel.setupAttackAnimation`;
 *   - `net.minecraft.client.renderer.entity.player.AvatarRenderer.setupRotations`
 *     (elytra e natação giram o MODELO inteiro, não os ossos).
 * Os números do vanilla estão anotados em cada trecho que os usa.
 *
 * ⚠️ O NOSSO RIG NÃO É O DO VANILLA: temos 6 ossos e o GLB tem o `Body` como
 * pai de `Head`/`Right_Arm`/`Left_Arm`, enquanto no vanilla essas partes são
 * IRMÃS. Por isso a conta é feita em convenção de MUNDO (como o vanilla
 * escreve) e convertida para LOCAL no fim (`localizar`).
 */

/* ─────────────────────────────────────────────────────────────────────────────
 * CONSTANTES DO VANILLA (lidas do jar 26.3)
 * ───────────────────────────────────────────────────────────────────────────── */

/** `limbSwing * 0.6662F` do `HumanoidModel`. */
const SWING_FREQUENCY = 0.6662;
/** Braços: `cos(...) * 2.0F * amount * 0.5F`. */
const ARM_SWING = 2.0 * 0.5;
/** Pernas: `cos(...) * 1.4F * amount`. */
const LEG_SWING = 1.4;
/** Torção lateral fixa das pernas (`yRot`/`zRot` = ±0.005). */
const LEG_TWIST = 0.005;
/** Natação: as pernas batem em `cos(limbSwing * 0.33333334)` com 0.3. */
const SWIM_LEG_FREQUENCY = 0.33333334;
const SWIM_LEG_AMPLITUDE = 0.3;
/** Natação: o ciclo das braçadas mede 26. */
const SWIM_CYCLE = 26;
/** Agachar: `body.xRot = 0.5`, `arm.xRot += 0.4`. */
const CROUCH_BODY = 0.5;
const CROUCH_ARM = 0.4;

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
const MAX_SPEED = 12;
/** O vanilla trava o pitch da cabeça em ±80°. */
const PITCH_LIMIT = (80 * Math.PI) / 180;
/** E o yaw da cabeça em ±80° também. */
const HEAD_YAW_LIMIT = (80 * Math.PI) / 180;
const BODY_FOLLOW_TRIGGER = (30 * Math.PI) / 180;
const HEAD_FROM_BODY_LIMIT = (75 * Math.PI) / 180;
const BODY_YAW_LIMIT = (80 * Math.PI) / 180;
const BODY_FOLLOW_DAMP = 7;
/** Cadência do passo: a do vanilla (ver `taxaDaFase`). */
const TICKS_PER_SECOND = 20;
/** A respiração parada: quase imperceptível, como no jogo. */
const BREATH_RATE = 1.1;
/**
 * A amplitude da respiração (rad).
 *
 * ⭐ EXPORTADA pelo mesmo motivo do `SPRINT_SPEED`.
 */
export const BREATH_AMPLITUDE = 0.012;
/** Os braços não ficam colados ao tronco. */
const ARM_SPLAY = 0.06;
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
 * boneco 2D e no boneco 3D sem uma tabela de tradução.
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

export const POSTURAS = [
  "em-pe",
  "nadando",
  "escalando",
  "sentado",
  "montado",
  "deitado",
  "voando",
] as const;

export type PosturaDoPersonagem = (typeof POSTURAS)[number];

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

/** `Ease.outQuart` do vanilla: `1 - (1 - f)^4`. */
function outQuart(valor: number): number {
  const inverso = 1 - limitar(finito(valor, 0), 0, 1);
  return 1 - inverso * inverso * inverso * inverso;
}

/**
 * A curva do golpe do vanilla (`setupAttackAnimation` com `swingAnimation`).
 *
 * O vanilla usa `sin(Ease.outQuart(swing) * π)` no braço; esta função é a
 * mesma curva, normalizada em 0..1.
 */
export function curvaDoGolpe(acaoT: number): number {
  const t = limitar(finito(acaoT, 0), 0, 1);
  const curva = Math.sin(outQuart(t) * Math.PI);
  return t >= 1 ? 0 : curva;
}

/** `quadraticArmUpdate` do vanilla: `-65 * f + f * f`. */
function quadraticArmUpdate(valor: number): number {
  return -65 * valor + valor * valor;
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

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/** A rotação mais curta de `de` até `para`, em (-π, π]. */
export function menorDelta(de: number, para: number): number {
  const delta = (finito(para, 0) - finito(de, 0)) % (Math.PI * 2);
  if (delta > Math.PI) return delta - Math.PI * 2;
  if (delta < -Math.PI) return delta + Math.PI * 2;
  return delta;
}

/** `Mth.rotLerpRad` do vanilla: interpola pelo caminho curto do círculo. */
function rotLerpRad(quanto: number, de: number, para: number): number {
  return de + quanto * menorDelta(de, para);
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

/**
 * A cadência da fase, em rad/s, pela regra do vanilla.
 *
 * `LivingEntity.updateWalkAnimation`: `speed = min(velocidade * 4, 1)` e
 * `walkAnimation.position += speed` a cada tique (20/s). O `limbSwing` do
 * modelo avança `speed * 20` por segundo; com o `0.6662` do cosseno, a
 * frequência angular do passo sai daí.
 */
export function taxaDaFase(velocidade: number): number {
  return amplitudeDoPasso(velocidade) * TICKS_PER_SECOND;
}

/**
 * A amplitude do balanço: 0 parado, 1 andando (o `limbSwingAmount`).
 *
 * ⭐ É a do vanilla: `min(velocidade * 4, 1)` — satura em 0,25 bloco/s, então
 * até um passo lento tem o balanço inteiro. A versão anterior usava uma raiz
 * proporcional ao sprint, o que deixava a caminhada lenta demais.
 */
export function amplitudeDoPasso(velocidade: number): number {
  if (!Number.isFinite(velocidade)) return 0;
  return limitar(velocidade * 4, 0, 1);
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
  /** Transformação do modelo inteiro (deitado, morto, voando…). */
  raiz: RaizDaPose;
  /**
   * Deslocamento de cada osso em relação à pose de repouso, em 1/16 de bloco.
   *
   * É o que reproduz os ajustes de POSIÇÃO do vanilla que não são rotação
   * (agachar, golpe, montaria). Significados em Y para cima e Z para a
   * frente do modelo, como o resto do GLB.
   */
  deslocamentos: Partial<Record<NomeDoOsso, Angulo>>;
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

const anguloZero = (): Angulo => ({ x: 0, y: 0, z: 0 });

/* ─────────────────────────────────────────────────────────────────────────────
 * A POSE
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A pose do player, em radianos.
 *
 * A ordem segue o `HumanoidModel.setupAnim` do vanilla: passo, montaria,
 * poses de braço, golpe, agachar, balanço, natação. O que é ADAPTAÇÃO nossa
 * (e não do vanilla) está marcado com ⚠️.
 */
export function computarPoseDoPersonagem(entrada: EntradaDaPose): PoseDoPersonagem {
  const t = finito(entrada.t, 0);
  const velocidade = limitar(finito(entrada.velocidade, 0), 0, MAX_SPEED);
  const pitch = limitar(finito(entrada.pitch, 0), -PITCH_LIMIT, PITCH_LIMIT);
  const yawReferencia = finito(entrada.yawReferencia, 0);
  const headYaw = finito(entrada.headYaw, yawReferencia);
  const bodyYaw = finito(entrada.bodyYaw, headYaw);
  const noAr = entrada.noAr === true;
  const agachado = entrada.agachado === true;
  const planando = entrada.planando === true;
  const voandoCriativo = entrada.voandoCriativo === true;
  const postura = normalizarPostura(entrada.postura);
  const acao = normalizarAcao(entrada.acao);

  const fase =
    entrada.fase === undefined ? t * taxaDaFase(velocidade) : finito(entrada.fase, 0);
  const passo = amplitudeDoPasso(velocidade);
  const respiracao = Math.sin(t * BREATH_RATE * Math.PI * 2) * BREATH_AMPLITUDE;

  /* ── 1. passo (vanilla) ─────────────────────────────────────────────── */
  const swing = Math.cos(fase * SWING_FREQUENCY);
  // Convenção de MUNDO: cada osso com o ângulo absoluto que o vanilla escreve.
  const mundo: OssosDoPersonagem = {
    // rightArm = cos(f + π) * 2 * 0.5; leftArm = cos(f) * 2 * 0.5
    leftArm: { x: swing * ARM_SWING * passo, y: 0, z: ARM_SPLAY },
    rightArm: { x: -swing * ARM_SWING * passo, y: 0, z: -ARM_SPLAY },
    // rightLeg = cos(f) * 1.4; leftLeg = cos(f + π) * 1.4
    leftLeg: { x: -swing * LEG_SWING * passo, y: -LEG_TWIST, z: -LEG_TWIST },
    rightLeg: { x: swing * LEG_SWING * passo, y: LEG_TWIST, z: LEG_TWIST },
    body: { x: respiracao, y: 0, z: 0 },
    head: { x: -pitch, y: 0, z: 0 },
  };
  const quadril = {
    x: 0,
    y: -Math.abs(Math.sin(fase)) * WALK_BOB * passo,
    z: 0,
  };
  const raiz: RaizDaPose = { rotacao: anguloZero(), deslocamento: { x: 0, y: 0, z: 0 } };
  const deslocamentos: Partial<Record<NomeDoOsso, Angulo>> = {};

  /* ── 2. montaria (vanilla: isPassenger) ─────────────────────────────── */
  if (postura === "montado") {
    mundo.rightArm.x += -0.62831855; // -π/5
    mundo.leftArm.x += -0.62831855;
    mundo.rightLeg.x = -1.4137167; // -9π/20
    mundo.rightLeg.y = 0.31415927; // π/10
    mundo.rightLeg.z = 0.07853982; // π/40
    mundo.leftLeg.x = -1.4137167;
    mundo.leftLeg.y = -0.31415927;
    mundo.leftLeg.z = -0.07853982;
  } else if (postura === "sentado") {
    /*
     * ⚠️ Adaptação: o vanilla não tem pose de "sentado" para o jogador.
     *
     * A câmera da prévia é FRONTAL, e uma coxa apontada para a câmera some no
     * encurtamento. Por isso as coxas vão para a FRENTE (x > 0: para o lado da
     * câmera) — mas RETAS, lado a lado (y/z quase zerados): a abertura em V
     * larga lia como "pernas de aeróbico" no print. Com o quadril baixo e o
     * tronco um pouco reclinado, lê-se sentado de frente mesmo sem joelhos
     * no rig.
     */
    mundo.body.x = -0.1 + respiracao;
    mundo.head.x = -pitch * 0.6;
    mundo.leftArm.x = 0.75;
    mundo.leftArm.y = 0.1;
    mundo.leftArm.z = -0.15;
    mundo.rightArm.x = 0.75;
    mundo.rightArm.y = -0.1;
    mundo.rightArm.z = 0.15;
    mundo.leftLeg.x = 1.4;
    mundo.leftLeg.y = 0.12;
    mundo.leftLeg.z = 0.06;
    mundo.rightLeg.x = 1.4;
    mundo.rightLeg.y = -0.12;
    mundo.rightLeg.z = -0.06;
    // Enquadramento: o quadril puxa a raiz (o adaptador soma quadril +
    // deslocamento). −8 deixava a pose quase tocando o rodapé do canvas;
    // −2 sobe ~6 unidades (~77 px) mantendo o sinal negativo (spec).
    quadril.y = -2;
  } else if (postura === "escalando") {
    /*
     * Escada e vine no vanilla: o HumanoidModel NÃO tem pose própria — o
     * modelo fica na animação de PASSO (braços e pernas alternando com o
     * mesmo `swing` do andar). Reaproveitamos o `swing` com amplitude cheia,
     * porque a subida não depende da velocidade reportada pelo host.
     */
    const subida = Math.cos(fase * SWING_FREQUENCY);
    mundo.body.x = respiracao;
    mundo.head.x = -pitch * 0.5;
    mundo.leftArm.x = subida * ARM_SWING;
    mundo.rightArm.x = -subida * ARM_SWING;
    mundo.leftLeg.x = -subida * LEG_SWING;
    mundo.rightLeg.x = subida * LEG_SWING;
  } else if (postura === "deitado") {
    /*
     * ⚠️ Adaptação inspirada no dormir do vanilla (`LivingEntityRenderer`):
     * YP da cama + ZP 90° (getFlipDegrees) + YP 270°. O nosso host manda o
     * yaw e o adaptador não escreve o yaw da raiz, então fica o ZP: deitado
     * de lado no plano da tela, com a face ainda para a câmera.
     */
    raiz.rotacao.z = -Math.PI / 2;
    raiz.deslocamento.x = -16;
    // Enquadramento: 14 ficava ~4 unidades ACIMA do chão (o corpo boiava
    // sobre a sombra, medido com a linha do chão em y=400); 10 pousa o
    // dorso no chão (bbox maxY ≈ 400) e continua positivo (spec y > 0).
    raiz.deslocamento.y = 10;
    // Membros RETOS: os deslocamentos miúdos (e a cabeça inclinada) liam
    // como "cadáver se contorcendo" no print. O deitado do vanilla é o
    // corpo inteiro rolando em torno do pivô — sem articulação extra.
    mundo.body.x = 0;
    mundo.head.x = 0;
    mundo.leftArm.x = 0;
    mundo.leftArm.y = 0;
    mundo.leftArm.z = 0;
    mundo.rightArm.x = 0;
    mundo.rightArm.y = 0;
    mundo.rightArm.z = 0;
    mundo.leftLeg.x = 0;
    mundo.leftLeg.y = 0;
    mundo.leftLeg.z = 0;
    mundo.rightLeg.x = 0;
    mundo.rightLeg.y = 0;
    mundo.rightLeg.z = 0;
  } else if ((postura === "voando" || (voandoCriativo && postura === "em-pe")) && !planando) {
    /*
     * ⚠️ Adaptação NOSSA: o vanilla não tem pose de voo criativo (só a de
     * elitra, que é a `planando`). O dono pediu o voo nas animações, então
     * esta pose é desenhada aqui com três regras:
     *   - ela é CONTÍNUA em `t` e em `velocidade` (nada de degrau: é a única
     *     forma de uma pose inventada não piscar quadro a quadro);
     *   - o corpo inclina na razão da velocidade e a cabeça compensa, como
     *     quem voa olhando para frente;
     *   - os braços varrem para fora/atrás e as pernas vão juntas atrás, com
     *     micro-alternância assimétrica (um humano não fica simétrico).
     */
    const impulso = limitar(velocidade / SPRINT_SPEED, 0, 1);
    const flutua = Math.sin(t * 2.2);
    const batida = Math.sin(t * 3.1);
    mundo.body.x = respiracao + 0.14 + impulso * 0.55;
    mundo.head.x = -pitch * 0.8 - mundo.body.x * 0.45;
    mundo.leftArm.x = 0.22 + impulso * 0.55 + batida * 0.05;
    mundo.leftArm.y = 0.14;
    mundo.leftArm.z = -0.3 - impulso * 0.22;
    mundo.rightArm.x = 0.22 + impulso * 0.55 - batida * 0.05;
    mundo.rightArm.y = -0.14;
    mundo.rightArm.z = 0.3 + impulso * 0.22;
    mundo.leftLeg.x = -0.16 - impulso * 0.3 + flutua * 0.04;
    mundo.leftLeg.y = -0.02;
    mundo.leftLeg.z = 0.03;
    mundo.rightLeg.x = -0.1 - impulso * 0.3 - flutua * 0.04;
    mundo.rightLeg.y = 0.02;
    mundo.rightLeg.z = -0.03;
    // Flutua acima do chão: 8/16 de bloco no repouso, subindo com o impulso.
    quadril.y = 8 + impulso * 3 + flutua * 0.7;
  }

  /* ── 3. poses de braço (vanilla: poseRightArm/poseLeftArm) ──────────── */
  if (acao === "usar-item") {
    // ArmPose.ITEM do vanilla: o braço sobe até a boca.
    mundo.rightArm.x = mundo.rightArm.x * 0.5 - Math.PI / 10;
    mundo.rightArm.y = 0;
  } else if (acao === "defender") {
    // ArmPose.BLOCK: escudo à frente, braço cruzado.
    mundo.rightArm.x = mundo.rightArm.x * 0.5 - 0.9424779;
    mundo.rightArm.y = -0.5235988;
    mundo.leftArm.x = mundo.leftArm.x * 0.5 - 0.9424779;
    mundo.leftArm.y = 0.5235988;
  } else if (acao === "mirar") {
    // ArmPose.BOW_AND_ARROW: os dois braços à frente na linha do olhar.
    mundo.rightArm.y = -0.1 + mundo.head.y;
    mundo.leftArm.y = 0.1 + mundo.head.y + 0.4;
    mundo.rightArm.x = -Math.PI / 2 + mundo.head.x;
    mundo.leftArm.x = -Math.PI / 2 + mundo.head.x;
    mundo.leftArm.z = 0;
  }

  /* ── 4. golpe (vanilla: setupAttackAnimation) ───────────────────────── */
  let torcao = 0;
  if (acao === "atacar") {
    const golpe = limitar(finito(entrada.acaoT, (t * 1.5) % 1), 0, 1);
    /*
     * O vanilla torce o corpo e DESLOCA os braços junto:
     *   body.yRot = sin(sqrt(swing) * 2π) * 0.2
     *   rightArm.z = sin(bodyY) * 5 ; rightArm.x = -cos(bodyY) * 5
     *   leftArm.z  = -sin(bodyY) * 5 ; leftArm.x  = cos(bodyY) * 5
     * Os deslocamentos são POSIÇÃO (em pixels), não rotação: vão para
     * `deslocamentos` em vez de `mundo`.
     */
    torcao = Math.sin(Math.sqrt(golpe) * Math.PI * 2) * 0.2;
    deslocamentos.rightArm = {
      x: -Math.cos(torcao) * 5,
      y: 0,
      z: Math.sin(torcao) * 5,
    };
    deslocamentos.leftArm = {
      x: Math.cos(torcao) * 5,
      y: 0,
      z: -Math.sin(torcao) * 5,
    };
    mundo.rightArm.y += torcao;
    mundo.leftArm.y += torcao;
    // Quirk literal do vanilla: o braço esquerdo recebe o twist no xRot.
    mundo.leftArm.x += torcao;

    const balancoGolpe = curvaDoGolpe(golpe);
    mundo.rightArm.x -=
      balancoGolpe * 1.2 + Math.sin(golpe * Math.PI) * -(mundo.head.x - 0.7) * 0.75;
    mundo.rightArm.y += torcao * 2;
    mundo.rightArm.z += Math.sin(golpe * Math.PI) * -0.4;
  } else if (acao === "morrer") {
    /*
     * ⚠️ Adaptação da morte do vanilla (`LivingEntityRenderer`):
     *   f = sqrt((deathTime − 1) / 20 · 1.6), limitado a 1
     *   ZP.rotate(f · getFlipDegrees())   (getFlipDegrees = 90°)
     * O `acaoT` é a morte em 0..1 (o deathTime vai de 0 a 20 tiques); sem
     * ele a pose já é a queda inteira, como antes.
     */
    const morteT = limitar(finito(entrada.acaoT, 1), 0, 1);
    const deathTime = morteT * 20;
    const f = limitar(Math.sqrt(Math.max(0, ((deathTime - 1) / 20) * 1.6)), 0, 1);
    raiz.rotacao.z = (-Math.PI / 2) * f;
    raiz.deslocamento.x = -16 * f;
    // Enquadramento: 4*f cortava a pose na borda inferior; 12*f sobe
    // ~8 unidades no pico (f=1) e continua 0 com a morte em 0.
    raiz.deslocamento.y = 12 * f;
    mundo.body.x = 0.12 * f;
    mundo.head.x = 0.3 * f;
    mundo.leftArm = { x: 0.35 * f, y: 0, z: -0.9 * f };
    mundo.rightArm = { x: -0.15 * f, y: 0, z: 0.75 * f };
    mundo.leftLeg = { x: 0.1 * f, y: 0, z: -0.18 * f };
    mundo.rightLeg = { x: -0.12 * f, y: 0, z: 0.14 * f };
    quadril.y = 0;
  }

  /* ── 5. agachar (vanilla: isCrouching) ──────────────────────────────── */
  if (agachado) {
    /*
     * O vanilla é IRMÃO de tudo: `body.xRot = 0.5`, `arm.xRot += 0.4` e
     * posições (head.y +4.2, body.y +3.2, arm.y +3.2, leg.z +4).
     * Em convenção de mundo escrevemos o mesmo; a hierarquia do nosso GLB é
     * resolvida no `localizar` e as POSIÇÕES vão para `deslocamentos`.
     */
    mundo.body.x = CROUCH_BODY;
    mundo.leftArm.x += CROUCH_ARM;
    mundo.rightArm.x += CROUCH_ARM;
    /*
     * Posições do vanilla (y para baixo: +4.2 é DESCER 4.2):
     * head +4.2, body +3.2, arms +3.2, legs z +4.
     * Como `Head`/`*_Arm` são FILHOS do `Body` no GLB, o deslocamento do pai
     * já conta: a cabeça local leva só a diferença (1.0) e os braços, nada.
     */
    deslocamentos.head = { x: 0, y: -1.0, z: 0 };
    deslocamentos.body = { x: 0, y: -3.2, z: 0 };
    deslocamentos.leftLeg = { x: 0, y: 0, z: 4 };
    deslocamentos.rightLeg = { x: 0, y: 0, z: 4 };
  }

  /* ── 6. balanço dos braços (vanilla: AnimationUtils.bobModelPart) ───── */
  mundo.rightArm.z += Math.cos(t * 0.09) * 0.05;
  mundo.rightArm.x += Math.sin(t * 0.067) * 0.05;
  mundo.leftArm.z += -Math.cos(t * 0.09) * 0.05;
  mundo.leftArm.x += -Math.sin(t * 0.067) * 0.05;

  /* ── 7. natação (vanilla: setupSwimAnimation + setupRotations) ─────── */
  const nadando = postura === "nadando";
  const nadandoNaAgua = nadando;
  if (nadando) {
    /*
     * O vanilla gira o MODELO inteiro (não os ossos):
     * `rotateDegrees(XP, lerp(swimAmount, 0, -90 - xRot))`, com
     * `lerp` do Mth (não rotLerp). xRot é o pitch do protocolo (para baixo
     * positivo), que é o oposto do nosso pitch interno.
     */
    const pitchDoProtocolo = (-pitch * 180) / Math.PI;
    const alvoGraus = nadandoNaAgua ? -90 - pitchDoProtocolo : -90;
    raiz.rotacao.x = (alvoGraus * Math.PI) / 180;
    /*
     * O vanilla ainda desloca (0, -1, 0.3) no espaço girado. Aqui o corpo é
     * CENTRADO na câmera de prévia (o pivô da raiz é nos pés, então o corpo
     * horizontal ficaria 1 bloco atrás): +Z em vez do deslocamento de câmera.
     */
    raiz.deslocamento.z += 16;
    // Enquadramento: sem Y a pose morria cortada no rodapé; +12 unidades
    // (~154 px, espaço do pai — a rotação própria não desloca a posição)
    // traz o centro para perto do alvo. É nado, não há chão.
    raiz.deslocamento.y += 12;

    const tempoDaBracada = fase % SWIM_CYCLE;
    const esquerda = 1; // swimAmount
    const direita = 1;
    if (tempoDaBracada < 14) {
      mundo.leftArm.x = rotLerpRad(esquerda, mundo.leftArm.x, 0);
      mundo.rightArm.x = lerp(direita, mundo.rightArm.x, 0);
      mundo.leftArm.y = rotLerpRad(esquerda, mundo.leftArm.y, Math.PI);
      mundo.rightArm.y = lerp(direita, mundo.rightArm.y, Math.PI);
      mundo.leftArm.z = rotLerpRad(
        esquerda,
        mundo.leftArm.z,
        Math.PI + 1.8707964 * (quadraticArmUpdate(tempoDaBracada) / quadraticArmUpdate(14)),
      );
      mundo.rightArm.z = lerp(
        direita,
        mundo.rightArm.z,
        Math.PI - 1.8707964 * (quadraticArmUpdate(tempoDaBracada) / quadraticArmUpdate(14)),
      );
    } else if (tempoDaBracada < 22) {
      const fracao = (tempoDaBracada - 14) / 8;
      mundo.leftArm.x = rotLerpRad(esquerda, mundo.leftArm.x, (Math.PI / 2) * fracao);
      mundo.rightArm.x = lerp(direita, mundo.rightArm.x, (Math.PI / 2) * fracao);
      mundo.leftArm.y = rotLerpRad(esquerda, mundo.leftArm.y, Math.PI);
      mundo.rightArm.y = lerp(direita, mundo.rightArm.y, Math.PI);
      mundo.leftArm.z = rotLerpRad(esquerda, mundo.leftArm.z, 5.012389 - 1.8707964 * fracao);
      mundo.rightArm.z = lerp(direita, mundo.rightArm.z, 1.2707963 + 1.8707964 * fracao);
    } else if (tempoDaBracada < SWIM_CYCLE) {
      const fracao = (tempoDaBracada - 22) / 4;
      mundo.leftArm.x = rotLerpRad(esquerda, mundo.leftArm.x, Math.PI / 2 - (Math.PI / 2) * fracao);
      mundo.rightArm.x = lerp(direita, mundo.rightArm.x, Math.PI / 2 - (Math.PI / 2) * fracao);
      mundo.leftArm.y = rotLerpRad(esquerda, mundo.leftArm.y, Math.PI);
      mundo.rightArm.y = lerp(direita, mundo.rightArm.y, Math.PI);
      mundo.leftArm.z = rotLerpRad(esquerda, mundo.leftArm.z, Math.PI);
      mundo.rightArm.z = lerp(direita, mundo.rightArm.z, Math.PI);
    }
    mundo.leftLeg.x = lerp(
      1,
      mundo.leftLeg.x,
      SWIM_LEG_AMPLITUDE * Math.cos(fase * SWIM_LEG_FREQUENCY + Math.PI),
    );
    mundo.rightLeg.x = lerp(
      1,
      mundo.rightLeg.x,
      SWIM_LEG_AMPLITUDE * Math.cos(fase * SWIM_LEG_FREQUENCY),
    );
    mundo.head.x = rotLerpRad(1, mundo.head.x, -Math.PI / 4);
  }

  /* ── 8. elytra e ar ─────────────────────────────────────────────────── */
  if (planando) {
    /*
     * O vanilla: `head.xRot = -π/4` e o MODELO gira em XP por
     * `fallFlyingScale * (-90 - xRot)`. Usamos a escala cheia (1) e o mesmo
     * eixo, com o sinal medido no print.
     */
    mundo.head.x = -Math.PI / 4;
    const pitchDoProtocolo = (-pitch * 180) / Math.PI;
    raiz.rotacao.x += (-90 - pitchDoProtocolo) * (Math.PI / 180);
    // Centra o corpo horizontal (pivô nos pés): meia espessura para cima e
    // 1 bloco para a câmera.
    // Enquadramento: +2 deixava a pose cortada na borda inferior;
    // +14 sobe ~12 unidades (~154 px). Ela voa — não há chão para bater.
    raiz.deslocamento.y += 14;
    raiz.deslocamento.z += 16;
  }
  /*
   * Queda e voo criativo NÃO têm pose própria no vanilla: o modelo fica na
   * pose normal do passo (o `noAr` continua saindo no retorno como telemetria).
   * O flash vermelho de dano também é do renderer, não do esqueleto — quem
   * quiser recuar o personagem ao levar dano faz isso no host.
   */

  /*
   * O yaw é a nossa adaptação (o vanilla gira o modelo inteiro pelo renderer,
   * não pelo osso). Ele é decidido do jeito que sempre foi e entra por ÚLTIMO,
   * somado à torção do golpe.
   */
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

  const ossos = localizar(mundo, yawDoCorpo, yawDaCabeca, torcao);

  return {
    ossos,
    quadril,
    raiz,
    deslocamentos,
    fase,
    velocidade,
    amplitude: passo,
    noAr: noAr ? 1 : 0,
    agachado: agachado ? 1 : 0,
    planando: planando ? 1 : 0,
    voandoCriativo: noAr && voandoCriativo && !planando ? 1 : 0,
    postura,
    acao,
    yawDoCorpo,
    yawDaCabeca,
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * SUAVIZAÇÃO ENTRE POSES
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A taxa da suavização entre pose atual e pose-alvo (por segundo).
 *
 * 16/s é rápido o bastante para o passo continuar vivo (o ciclo do andar tem
 * ~13 rad/s e sai com ~77% da amplitude) e lento o bastante para a troca de
 * postura não ler como corte.
 */
export const POSE_BLEND_DAMP = 16;

/**
 * Interpola geometricamente a pose que está na tela até a pose-alvo.
 *
 * ⭐ O que é interpolado é só o que desenha o boneco (ossos, quadril, raiz e
 * deslocamentos); a telemetria (fase, velocidade, postura, ação) vem do alvo
 * SEMPRE, porque ela é o que o host consulta para decidir o que mostrar.
 * Os ângulos usam o caminho curto do círculo para um Euler perto de ±π não
 * girar 350° para o lado errado.
 */
export function suavizarPose(
  atual: PoseDoPersonagem,
  alvo: PoseDoPersonagem,
  taxa = POSE_BLEND_DAMP,
  dt = 1 / 60,
): PoseDoPersonagem {
  const angulo = (de: number, para: number) => suavizarAngulo(de, para, taxa, dt);
  const linear = (de: number, para: number) => suavizar(de, para, taxa, dt);

  const ossos = {} as OssosDoPersonagem;
  for (const nome of NOME_DOS_OSSOS) {
    const de = atual.ossos[nome];
    const para = alvo.ossos[nome];
    ossos[nome] = { x: angulo(de.x, para.x), y: angulo(de.y, para.y), z: angulo(de.z, para.z) };
  }

  const deslocamentos: Partial<Record<NomeDoOsso, Angulo>> = {};
  const chaves = new Set<NomeDoOsso>([
    ...(Object.keys(atual.deslocamentos) as NomeDoOsso[]),
    ...(Object.keys(alvo.deslocamentos) as NomeDoOsso[]),
  ]);
  for (const chave of chaves) {
    const de = atual.deslocamentos[chave] ?? { x: 0, y: 0, z: 0 };
    const para = alvo.deslocamentos[chave] ?? { x: 0, y: 0, z: 0 };
    deslocamentos[chave] = { x: linear(de.x, para.x), y: linear(de.y, para.y), z: linear(de.z, para.z) };
  }

  return {
    ...alvo,
    ossos,
    quadril: {
      x: linear(atual.quadril.x, alvo.quadril.x),
      y: linear(atual.quadril.y, alvo.quadril.y),
      z: linear(atual.quadril.z, alvo.quadril.z),
    },
    raiz: {
      rotacao: {
        x: angulo(atual.raiz.rotacao.x, alvo.raiz.rotacao.x),
        y: angulo(atual.raiz.rotacao.y, alvo.raiz.rotacao.y),
        z: angulo(atual.raiz.rotacao.z, alvo.raiz.rotacao.z),
      },
      deslocamento: {
        x: linear(atual.raiz.deslocamento.x, alvo.raiz.deslocamento.x),
        y: linear(atual.raiz.deslocamento.y, alvo.raiz.deslocamento.y),
        z: linear(atual.raiz.deslocamento.z, alvo.raiz.deslocamento.z),
      },
    },
    deslocamentos,
  };
}

/**
 * Converte as rotações ABSOLUTAS (mundo do vanilla) para o nosso rig.
 *
 * No GLB, `Body` é o pai de `Head`, `Right_Arm` e `Left_Arm` (as pernas são
 * filhas do `Orbit`). O vanilla escreve cada parte como irmã, então o que a
 * cabeça/braço herdam do corpo precisa ser DESCONTADO aqui.
 */
function localizar(
  mundo: OssosDoPersonagem,
  yawDoCorpo: number,
  yawDaCabeca: number,
  torcao: number,
): OssosDoPersonagem {
  const corpo = mundo.body;
  return {
    body: { x: corpo.x, y: yawDoCorpo + torcao, z: corpo.z },
    // A cabeça no vanilla é irmã do corpo: o delta do corpo é descontado.
    // O twist do golpe também (o vanilla não gira a cabeça no golpe).
    head: {
      x: mundo.head.x - corpo.x,
      y: yawDaCabeca - torcao,
      z: mundo.head.z - corpo.z,
    },
    leftArm: {
      x: mundo.leftArm.x - corpo.x,
      y: mundo.leftArm.y - corpo.y - torcao,
      z: mundo.leftArm.z,
    },
    rightArm: {
      x: mundo.rightArm.x - corpo.x,
      y: mundo.rightArm.y - corpo.y - torcao,
      z: mundo.rightArm.z,
    },
    // Pernas são irmãs do corpo no GLB.
    leftLeg: mundo.leftLeg,
    rightLeg: mundo.rightLeg,
  };
}

/*
 * Convenções de sinal MEDIDAS no GLB (câmera frontal em +Z), vale para toda
 * pose escrita aqui:
 *   - x > 0 leva o membro para +Z (para a câmera); x < 0, para trás;
 *   - z > 0 leva o membro para -X (a mesma direção nos dois lados);
 *   - o braço/perna ESQUERDO está em +X, o direito em -X: para ABRIR, o
 *     esquerdo pede z < 0 e o direito z > 0;
 *   - na cabeça, x > 0 inclina a face para CIMA.
 *
 * Queda, voo criativo e dano NÃO têm pose no vanilla — o modelo fica na pose
 * normal do passo (ver o comentário da seção 8). */
