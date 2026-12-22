/**
 * Medidor de direção dos membros: aplica `computarPoseDoPersonagem` no GLB real
 * (Three.js em Node) e imprime para onde cada osso aponta.
 *
 * uso: node medir-direcoes.mjs '<json do motion>'
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readFileSync } from "node:fs";
import { computarPoseDoPersonagem } from "./dist/index.js";

const bytes = readFileSync("assets/classic-player.glb");
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const loader = new GLTFLoader();

const NOMES = {
  body: "Body",
  head: "Head",
  leftArm: "Left_Arm",
  rightArm: "Right_Arm",
  leftLeg: "Left_Leg",
  rightLeg: "Right_Leg",
};

const motion = JSON.parse(process.argv[2] ?? "{}");

loader.parse(buffer, "", (gltf) => {
  const root = gltf.scene;
  const ossos = {};
  root.traverse((o) => {
    for (const [chave, nome] of Object.entries(NOMES)) if (o.name === nome) ossos[chave] = o;
  });
  const binds = {};
  for (const [chave, osso] of Object.entries(ossos)) {
    binds[chave] = { quaternion: osso.quaternion.clone(), position: osso.position.clone() };
  }

  const pose = computarPoseDoPersonagem({
    t: 1.2,
    velocidade: 0,
    pitch: 0,
    headYaw: 0,
    bodyYaw: 0,
    yawReferencia: 0,
    ...motion,
  });

  for (const [chave, osso] of Object.entries(ossos)) {
    const angulo = pose.ossos[chave];
    const bind = binds[chave];
    const euler = new THREE.Euler(angulo.x, angulo.y, angulo.z, "ZYX");
    osso.quaternion.copy(bind.quaternion).multiply(new THREE.Quaternion().setFromEuler(euler));
    const off = pose.deslocamentos?.[chave];
    osso.position.set(
      bind.position.x + (off?.x ?? 0) / 16,
      bind.position.y + (off?.y ?? 0) / 16,
      bind.position.z + (off?.z ?? 0) / 16,
    );
  }
  root.rotation.set(pose.raiz.rotacao.x, 0, pose.raiz.rotacao.z);
  root.position.set(pose.raiz.deslocamento.x / 16, pose.raiz.deslocamento.y / 16, pose.raiz.deslocamento.z / 16);
  root.updateMatrixWorld(true);

  const vetor = (osso, x, y, z) => {
    const v = new THREE.Vector3(x, y, z).transformDirection(osso.matrixWorld);
    return `(${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)})`;
  };
  console.log("motion:", JSON.stringify(motion));
  console.log("eixos do mundo: -Z = frente (rosto), +Y = cima, +X = direita da tela");
  for (const [chave, osso] of Object.entries(ossos)) {
    console.log(
      chave.padEnd(9),
      "membro(-Y)=" + vetor(osso, 0, -1, 0).padEnd(22),
      "frente(-Z)=" + vetor(osso, 0, 0, -1),
    );
  }
  console.log("raiz:", JSON.stringify(pose.raiz));
}, (erro) => {
  console.error("ERRO", erro);
  process.exit(1);
});
