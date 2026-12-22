import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readFileSync } from "node:fs";

const bytes = readFileSync("assets/classic-player.glb");
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const loader = new GLTFLoader();
loader.parse(buffer, "", (gltf) => {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const nomes = ["Body", "Head", "Right_Arm", "Left_Arm", "Right_Leg", "Left_Leg"];
  const ossos = {};
  root.traverse((o) => { if (nomes.includes(o.name)) ossos[o.name] = o; });

  const dir = (osso) => {
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, -1, 0).transformDirection(osso.matrixWorld);
    return [v.x, v.y, v.z].map((n) => n.toFixed(2)).join(",");
  };
  for (const nome of nomes) {
    const osso = ossos[nome];
    if (!osso) { console.log(nome, "AUSENTE"); continue; }
    const bind = osso.quaternion.clone();
    const linhas = [];
    for (const [eixo, valor] of [["x", 1], ["x", -1], ["y", 1], ["y", -1], ["z", 1], ["z", -1]]) {
      const e = new THREE.Euler(eixo === "x" ? valor : 0, eixo === "y" ? valor : 0, eixo === "z" ? valor : 0, "ZYX");
      osso.quaternion.copy(bind).multiply(new THREE.Quaternion().setFromEuler(e));
      linhas.push(`${eixo}${valor > 0 ? "+" : "-"}=(${dir(osso)})`);
    }
    osso.quaternion.copy(bind);
    console.log(nome.padEnd(10), "repouso=(" + dir(osso) + ")", linhas.join(" "));
  }
}, (erro) => console.error("ERRO", erro));
