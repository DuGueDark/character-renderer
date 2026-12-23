/**
 * Camadas de animação portadas do skinview3d (https://github.com/bs-community/skinview3d).
 *
 * O skinview3d anima um `PlayerObject` do Three.js com poses ESTILIZADAS (mais
 * expressivas que a matemática crua do `HumanoidModel`). Este módulo traz essas
 * poses para cá como funções PURAS que devolvem ângulos no espaço de MUNDO do
 * nosso contrato (o mesmo que o `vanilla.ts` escreve), sem nenhuma dependência
 * de Three.js:
 *
 *   - `WalkingAnimation` + `RunningAnimation` + `IdleAnimation` → `camadaDoPasso`
 *     (as duas primeiras MESCLADAS por um fator de corrida, em vez de classes
 *     separadas: o host só precisa dizer a velocidade);
 *   - `CrouchAnimation` → `camadaDeAgachar`;
 *   - `FlyingAnimation` → `camadaDeVoar`;
 *   - `SwimAnimation` → `camadaDeNadar`;
 *   - `WaveAnimation` → `camadaDeAcenar`.
 *
 * ⚠️ O QUE NÃO FOI PORTADO, E POR QUÊ: o nosso rig tem SEIS ossos
 * (`body`, `head`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg`) e NÃO tem os
 * ossos de capa/elitra que o skinview3d anima (`player.cape`,
 * `player.elytra.leftWing`…). O movimento de capa/elitra deles fica no host,
 * que é quem tem a malha. As POSIÇÕES deles estão em pixels do modelo
 * (1/16 de bloco) e entram em `deslocamentos`, como as do vanilla.
 *
 * Licença: MIT (ver NOTICE.md). As fórmulas são deles; a conversão para o
 * nosso espaço e a mesclagem são nossas.
 */

import type { Angulo, OssosDoPersonagem } from "./vanilla.js";

/** O que uma camada muda na pose, em espaço de mundo (o do `vanilla.ts`). */
export interface CamadaDeAnimacao {
  ossos: Partial<OssosDoPersonagem>;
  /** Deslocamentos de osso, em 1/16 de bloco (como o `deslocamentos` da pose). */
  deslocamentos?: Partial<Record<keyof OssosDoPersonagem, Angulo>>;
  /** Deslocamento do quadril, em 1/16 de bloco (Y para cima, Z para a frente). */
  quadril?: { x?: number; y?: number; z?: number };
  /** Transformação do modelo inteiro. */
  raiz?: {
    rotacao?: Partial<Angulo>;
    deslocamento?: { x?: number; y?: number; z?: number };
  };
}

function limitar(valor: number, minimo: number, maximo: number): number {
  if (!Number.isFinite(valor)) return minimo;
  if (valor < minimo) return minimo;
  if (valor > maximo) return maximo;
  return valor;
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/* ─────────────────────────────────────────────────────────────────────────────
 * QUATÉRNIOS (a natação deles interpola orientações, não ângulos)
 * ───────────────────────────────────────────────────────────────────────────── */

interface Quaternio {
  x: number;
  y: number;
  z: number;
  w: number;
}

function quatDeEixoAngulo(eixo: "x" | "y" | "z", angulo: number): Quaternio {
  const metade = angulo / 2;
  const seno = Math.sin(metade);
  return {
    x: eixo === "x" ? seno : 0,
    y: eixo === "y" ? seno : 0,
    z: eixo === "z" ? seno : 0,
    w: Math.cos(metade),
  };
}

/** `a * b` (a rotação de `b` aplicada antes da de `a`, como o THREE.Quaternion). */
function quatMultiplicar(a: Quaternio, b: Quaternio): Quaternio {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function quatNormalizar(q: Quaternio): Quaternio {
  const tamanho = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / tamanho, y: q.y / tamanho, z: q.z / tamanho, w: q.w / tamanho };
}

/** Interpolação esférica (a mesma do THREE.Quaternion.slerp). */
function quatSlerp(a: Quaternio, b: Quaternio, t: number): Quaternio {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let destino = b;
  if (cos < 0) {
    cos = -cos;
    destino = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
  }
  if (cos > 0.9995) {
    return quatNormalizar({
      x: lerp(a.x, destino.x, t),
      y: lerp(a.y, destino.y, t),
      z: lerp(a.z, destino.z, t),
      w: lerp(a.w, destino.w, t),
    });
  }
  const angulo = Math.acos(cos);
  const seno = Math.sin(angulo);
  const fa = Math.sin((1 - t) * angulo) / seno;
  const fb = Math.sin(t * angulo) / seno;
  return {
    x: a.x * fa + destino.x * fb,
    y: a.y * fa + destino.y * fb,
    z: a.z * fa + destino.z * fb,
    w: a.w * fa + destino.w * fb,
  };
}

/**
 * O equivalente em Euler ZYX (a ordem que o adaptador do Three aplica nos
 * nossos ossos: `new THREE.Euler(x, y, z, "ZYX")`).
 *
 * A conta é a do `THREE.Euler.setFromQuaternion(q, "ZYX")` (lida do fonte),
 * escrita aqui para não depender do Three: monta os termos da matriz de
 * rotação do quatérnio e extrai `y = asin(-m31)`, `x = atan2(m32, m33)`,
 * `z = atan2(m21, m11)`, com o caso de gimbal em `|m31| ≈ 1`.
 */
export function eulerZyxDeQuat(q: Quaternio): Angulo {
  const { x, y, z, w } = quatNormalizar(q);
  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - w * z);
  const m21 = 2 * (x * y + w * z);
  const m22 = 1 - 2 * (x * x + z * z);
  const m31 = 2 * (x * z - w * y);
  const m32 = 2 * (y * z + w * x);
  const m33 = 1 - 2 * (x * x + y * y);
  const alvoY = Math.asin(limitar(-m31, -1, 1));
  if (Math.abs(m31) < 0.9999999) {
    return { x: Math.atan2(m32, m33), y: alvoY, z: Math.atan2(m21, m11) };
  }
  return { x: 0, y: alvoY, z: Math.atan2(-m12, m22) };
}

/** O inverso do `eulerZyxDeQuat` (a fórmula do `THREE.Quaternion.setFromEuler`). */
export function quatDeEulerZyx(angulo: Angulo): Quaternio {
  const c1 = Math.cos(angulo.x / 2);
  const c2 = Math.cos(angulo.y / 2);
  const c3 = Math.cos(angulo.z / 2);
  const s1 = Math.sin(angulo.x / 2);
  const s2 = Math.sin(angulo.y / 2);
  const s3 = Math.sin(angulo.z / 2);
  return {
    x: s1 * c2 * c3 - c1 * s2 * s3,
    y: c1 * s2 * c3 + s1 * c2 * s3,
    z: c1 * c2 * s3 - s1 * s2 * c3,
    w: c1 * c2 * c3 + s1 * s2 * s3,
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * PASSO: Walking + Running + Idle
 * ───────────────────────────────────────────────────────────────────────────── */

/** Amplitudes deles: caminhada (0) → corrida (1). */
const PASSO_PERNA = { devagar: 0.5, rapido: 1.3 };
const PASSO_BRACO = { devagar: 0.5, rapido: 1.5 };
const PASSO_BRACO_Z = { devagar: Math.PI * 0.02, rapido: Math.PI * 0.1 };
const PASSO_OSCILA_Z = { devagar: 0.03, rapido: 0.1 };

/**
 * A camada do passo, mesclando as três animações deles.
 *
 * `t` é a fase do membro (rad) — a mesma `fase` do nosso contrato, então a
 * cadência continua saindo da velocidade real do bot. `corrida` (0..1)
 * mistura Walking (0) com Running (1): pernas e braços crescem, a cabeça para
 * de balançar e o corpo ganha o pulo e o gingado da corrida. `amplitude`
 * (0..1) é o `limbSwingAmount` do vanilla: parado, os membros não balançam e
 * entra o Idle deles (micro-balanço dos braços).
 */
export function camadaDoPasso(t: number, corrida: number, amplitude: number): CamadaDeAnimacao {
  const c = limitar(corrida, 0, 1);
  const a = limitar(amplitude, 0, 1);
  const parado = 1 - a;

  const perna = Math.sin(t) * lerp(PASSO_PERNA.devagar, PASSO_PERNA.rapido, c) * a;
  const braco = Math.sin(t + Math.PI) * lerp(PASSO_BRACO.devagar, PASSO_BRACO.rapido, c) * a;
  const baseZ = lerp(PASSO_BRACO_Z.devagar, PASSO_BRACO_Z.rapido, c);
  const oscilaZ = Math.cos(t) * lerp(PASSO_OSCILA_Z.devagar, PASSO_OSCILA_Z.rapido, c) * a;
  // IdleAnimation deles: t = progresso * 2 e um micro-balanço de 0.03.
  const ocioso = Math.cos(t * 2) * 0.03 * parado;

  /*
   * O balanço da cabeça é só da caminhada (o comentário deles: "you
   * shouldn't glance right and left when running"). Ele SOMA ao olhar real
   * (o pitch/yaw do bot continuam mandando) e por isso é pequeno.
   */
  const cabecaPeso = (1 - c) * a;

  return {
    ossos: {
      leftLeg: { x: perna, y: 0, z: 0 },
      rightLeg: { x: -perna, y: 0, z: 0 },
      leftArm: { x: braco, y: 0, z: Math.cos(t) * oscilaZ + baseZ + ocioso },
      rightArm: { x: -braco, y: 0, z: -Math.cos(t) * oscilaZ - baseZ - ocioso },
      head: { x: Math.sin(t / 5) * 0.1 * cabecaPeso, y: Math.sin(t / 4) * 0.2 * cabecaPeso, z: 0 },
      // RunningAnimation: gingado do corpo (player.rotation.z no modelo deles).
      // O `+ 0` evita devolver -0 (o deepEqual do Node distingue -0 de 0).
      body: { x: 0, y: 0, z: Math.cos(t + Math.PI) * 0.01 * c * a + 0 },
    },
    quadril: {
      // RunningAnimation: pulo (cos(2t)) e desvio lateral (cos(t) * 0.15).
      // O pulo fica só PARA CIMA (0..1): afundar abaixo do chão some da sombra.
      y: (Math.cos(t * 2) * 0.5 + 0.5) * c * a,
      x: Math.cos(t) * 0.15 * c * a,
    },
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * AGACHAR: CrouchAnimation
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A pose do CrouchAnimation deles no ponto ASSENTADO (`|sin| = 1`), que é o
 * que um bot agachado mantém. O `agachado` do nosso contrato é booleano; a
 * transição fica com a suavização de pose da cena.
 *
 * ⚠️ TRADUÇÃO DE POSIÇÕES: no modelo deles a origem é o pescoço e as posições
 * de repouso são `body.y = -6`, `arm.y = -2`, `leg.z = -0.1`. Aqui só os
 * DESLOCAMENTOS entram (em 1/16 de bloco), e como a nossa hierarquia tem
 * `Head`/`*_Arm` como filhos de `Body`, o deslocamento do pai é descontado
 * (o mesmo motivo do agachar do vanilla).
 */
export function camadaDeAgachar(): CamadaDeAnimacao {
  const corpoX = 0.4537860552;
  const corpoY = -2.103677462;
  const corpoZ = -2.1244129377;
  const cabecaY = -3.618325234674;
  const bracoY = -2.53943318;
  const bracoZ = 0.168294196974;
  return {
    ossos: {
      body: { x: corpoX, y: 0, z: 0 },
      leftArm: { x: 0.410367746202, y: 0, z: 0.1 },
      rightArm: { x: 0.410367746202, y: 0, z: -0.1 },
    },
    deslocamentos: {
      body: { x: 0, y: corpoY, z: corpoZ },
      // Filhos do Body no nosso GLB: o delta do pai já conta.
      head: { x: 0, y: cabecaY - corpoY, z: 0 },
      leftArm: { x: 0, y: bracoY - corpoY, z: bracoZ },
      rightArm: { x: 0, y: bracoY - corpoY, z: bracoZ },
    },
    // Nota: a perna deles desloca z −3.35 (absoluto −3.45); o nosso vanilla
    // desloca +4. Lá o eixo Z do modelo é oposto ao do nosso GLB (medido), então
    // o SINAL deles seria para trás aqui: fica o nosso, que foi lido do jar.
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * VOAR: FlyingAnimation
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A abertura de braço do voo de elitra deles (`leftWing/rightWing` ficam com o
 * host, que tem a malha). O sinal é o NOSSO, medido: abrir é `leftArm.z < 0`
 * e `rightArm.z > 0`.
 */
export function camadaDeVoar(abertura = 1): CamadaDeAnimacao {
  const a = limitar(abertura, 0, 1);
  const asa = (Math.PI / 4) * a;
  return {
    ossos: {
      leftArm: { x: 0, y: 0, z: -asa },
      rightArm: { x: 0, y: 0, z: asa },
    },
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * NADAR: SwimAnimation
 * ───────────────────────────────────────────────────────────────────────────── */

const NADO_PERIODO = 1.3;
const NADO_TEMPOS = [0, 0.7 / NADO_PERIODO, 1.1 / NADO_PERIODO, 1.0];

function quadroDeBraco(z: number, y: number, x: number): Quaternio {
  // A composição deles: qx * qy * qz.
  return quatMultiplicar(quatMultiplicar(quatDeEixoAngulo("x", x), quatDeEixoAngulo("y", y)), quatDeEixoAngulo("z", z));
}

const NADO_ESQUERDO = [
  quadroDeBraco(Math.PI, Math.PI, 0),
  quadroDeBraco((287.2 * Math.PI) / 180, Math.PI, 0),
  quadroDeBraco(Math.PI, Math.PI, Math.PI / 2),
  quadroDeBraco(Math.PI, Math.PI, 0),
];
// A tabela deles do braço direito é a da esquerda com o z trocado de sinal
// (lida do fonte: −180 / −287.2 / −180 / −180, y e x iguais).
const NADO_DIREITO = [
  quadroDeBraco(-Math.PI, Math.PI, 0),
  quadroDeBraco((-287.2 * Math.PI) / 180, Math.PI, 0),
  quadroDeBraco(-Math.PI, Math.PI, Math.PI / 2),
  quadroDeBraco(-Math.PI, Math.PI, 0),
];

/** A camada da natação deles: braçada em keyframes + pernas batendo. */
export function camadaDeNadar(t: number): CamadaDeAnimacao {
  const tempo = Number.isFinite(t) ? Math.max(0, t) : 0;
  const fase = (tempo % NADO_PERIODO) / NADO_PERIODO;

  let segmento = NADO_TEMPOS.length - 2;
  for (let i = 0; i < NADO_TEMPOS.length - 1; i += 1) {
    if (fase >= NADO_TEMPOS[i] && fase <= NADO_TEMPOS[i + 1]) {
      segmento = i;
      break;
    }
  }
  const t0 = NADO_TEMPOS[segmento];
  const t1 = NADO_TEMPOS[segmento + 1];
  const p = t1 === t0 ? 0 : limitar((fase - t0) / (t1 - t0), 0, 1);

  const esquerdo = eulerZyxDeQuat(quatSlerp(NADO_ESQUERDO[segmento], NADO_ESQUERDO[segmento + 1], p));
  const direito = eulerZyxDeQuat(quatSlerp(NADO_DIREITO[segmento], NADO_DIREITO[segmento + 1], p));

  // Pernas: 390°/unidade de progresso, 17.2° de amplitude (deles).
  const frequencia = (390 * Math.PI) / 180;
  const amplitude = (17.2 * Math.PI) / 180;
  const fininho = (0.1 * Math.PI) / 180;

  return {
    ossos: {
      leftArm: esquerdo,
      rightArm: direito,
      leftLeg: { x: amplitude * Math.cos(tempo * frequencia + Math.PI), y: fininho, z: fininho },
      rightLeg: { x: amplitude * Math.cos(tempo * frequencia), y: -fininho, z: -fininho },
    },
  };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * ACENAR: WaveAnimation
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * A mão acenando: o braço sobe (`x = -π` é o medido "para cima" no nosso rig)
 * e oscila. O deles escreve `rotation.x = 180` achando que é GRAU, mas o
 * Three usa RADIANO (180 rad ≡ 233°): aqui vale a INTENÇÃO (braço no alto).
 */
export function camadaDeAcenar(t: number, braco: "left" | "right" = "left"): CamadaDeAnimacao {
  const onda = Math.sin(t * 4) * 0.5;
  const lado = braco === "left" ? 1 : -1;
  return {
    ossos:
      braco === "left"
        ? { leftArm: { x: -Math.PI, y: 0, z: onda }, rightArm: { x: 0, y: 0, z: 0 } }
        : { rightArm: { x: -Math.PI, y: 0, z: -onda * lado }, leftArm: { x: 0, y: 0, z: 0 } },
  };
}
