/**
 * Extrai do zip do cliente o subconjunto de assets que o demo do motor usa.
 *
 *   node scripts/preparar-assets-motor.mjs [caminho-do-zip]
 *
 * Os assets da Mojang NUNCA entram no git: eles ficam em `dev-assets/`, que é
 * ignorado. Sem eles, o demo cai nos placeholders gerados em código.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const zip = process.argv[2] ?? path.join(raiz, "dev-assets", "minecraft-26.3.zip");
const destino = path.join(raiz, "dev-assets", "motor");

if (!existsSync(zip)) {
  console.error(`zip não encontrado: ${zip}`);
  console.error("baixe os assets do client 26.3 ou passe o caminho do zip.");
  process.exit(1);
}

mkdirSync(destino, { recursive: true });
const padroes = [
  "assets/minecraft/models/item/*",
  "assets/minecraft/models/block/*",
  "assets/minecraft/blockstates/*",
  "assets/minecraft/textures/item/*",
  "assets/minecraft/textures/block/*",
  "assets/minecraft/textures/entity/equipment/humanoid/*",
  "assets/minecraft/textures/entity/equipment/humanoid_leggings/*",
  "assets/minecraft/textures/entity/equipment/wings/*",
];
execFileSync("unzip", ["-o", zip, ...padroes, "-d", destino], { stdio: "inherit" });

/*
 * As listas de itens e blocos: o demo não consegue listar diretório por HTTP,
 * então a extração deixa um índice pronto.
 */
const base = path.join(destino, "assets", "minecraft");
const listar = (pasta, sufixo) =>
  readdirSync(path.join(base, pasta))
    .filter((nome) => nome.endsWith(sufixo))
    .map((nome) => nome.slice(0, -sufixo.length))
    .sort();
writeFileSync(path.join(destino, "lista-itens.json"), JSON.stringify(listar("models/item", ".json")));
writeFileSync(path.join(destino, "lista-blocos.json"), JSON.stringify(listar("blockstates", ".json")));
writeFileSync(
  path.join(destino, "lista-armaduras.json"),
  JSON.stringify(listar("textures/entity/equipment/humanoid", ".png")),
);
console.log(`assets do motor em ${destino}`);
