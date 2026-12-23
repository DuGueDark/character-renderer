/**
 * Mapeia o rig do personagem no Chrome real.
 *
 *   node medir-rig.mjs [> docs/RIG.md]
 *
 * Para cada osso do GLB: pai, pivô no mundo, caixa das malhas PRÓPRIAS do osso
 * e para onde apontam os eixos locais. É a tabela que qualquer cosmético,
 * armadura ou item na mão precisa consultar.
 */
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const raiz = path.dirname(fileURLToPath(import.meta.url));
const requireDoWorkspace = createRequire("/home/duguedark/DzBot-Workspace/package.json");
const puppeteer = requireDoWorkspace("puppeteer");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".bbmodel": "application/json; charset=utf-8",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
};
const servidor = createServer((pedido, resposta) => {
  const url = new URL(pedido.url, "http://localhost");
  const real = path.join(raiz, decodeURIComponent(url.pathname));
  if (!real.startsWith(raiz) || !existsSync(real) || statSync(real).isDirectory()) {
    resposta.writeHead(404).end("404");
    return;
  }
  resposta.writeHead(200, {
    "content-type": MIME[path.extname(real)] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  resposta.end(readFileSync(real));
});
await new Promise((resolver) => servidor.listen(0, "127.0.0.1", resolver));
const porta = servidor.address().port;

function acharChrome() {
  const base = path.join(process.env.HOME ?? "", ".cache", "puppeteer", "chrome");
  if (!existsSync(base)) return undefined;
  for (const versao of readdirSync(base)) {
    for (const sub of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
      const caminho = path.join(base, versao, sub);
      if (existsSync(caminho)) return caminho;
    }
  }
  return undefined;
}

const navegador = await puppeteer.launch({
  headless: true,
  executablePath: acharChrome(),
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const pagina = await navegador.newPage();
await pagina.setViewport({ width: 1000, height: 900 });
await pagina.goto(`http://127.0.0.1:${porta}/demo/motor.html`, { waitUntil: "domcontentloaded" });
await pagina.waitForFunction(() => window.__motorPronto === true, { timeout: 90000 });

const dados = await pagina.evaluate(() => {
  const d = window.__motorDebug;
  const cena = d.cena;
  const Vetor = Object.getPrototypeOf(cena.position).constructor;
  const ossos = [];
  cena.updateMatrixWorld(true);
  cena.traverse((objeto) => {
    // O GLB do personagem não marca os nós como Bone: o rig são os grupos nomeados.
    const ehOsso =
      objeto.isBone ||
      (/^(Head|Body|Right_Arm|Left_Arm|Right_Leg|Left_Leg)$/.test(objeto.name) &&
        !objeto.isMesh);
    if (!ehOsso) return;
    const mundo = new Vetor();
    objeto.getWorldPosition(mundo);
    const quaternion = objeto.getWorldQuaternion(new (objeto.quaternion.constructor)());
    const eixos = [
      new Vetor(1, 0, 0),
      new Vetor(0, 1, 0),
      new Vetor(0, 0, 1),
    ].map((eixo) => eixo.applyQuaternion(quaternion).toArray().map((n) => +n.toFixed(2)));
    const malhas = objeto.children.filter((filho) => filho.isMesh);
    let caixa = null;
    if (malhas.length > 0) {
      // Box3.setFromObject só desce pelos children: um invólucro basta.
      caixa = d.caixaDe({ updateWorldMatrix() {}, children: malhas });
    }
    ossos.push({
      nome: objeto.name,
      pai: objeto.parent?.name ?? "(cena)",
      pivo: mundo.toArray().map((n) => +n.toFixed(3)),
      eixos,
      malhas: malhas.length,
      caixa: caixa
        ? [caixa.min.map((n) => +n.toFixed(3)), caixa.max.map((n) => +n.toFixed(3))]
        : null,
    });
  });
  const maos = {
    direita: d.pontoDaMao("direita")?.map((n) => +n.toFixed(3)),
    esquerda: d.pontoDaMao("esquerda")?.map((n) => +n.toFixed(3)),
  };
  return { ossos, maos };
});

console.log("# Rig medido\n");
console.log(`Gerado por \`node medir-rig.mjs\` (Chrome real, GLB \`assets/classic-player.glb\`).\n`);
console.log("## Ossos\n");
console.log("| osso | pai | pivô (mundo) | eixos locais no mundo (x · y · z) | malhas | caixa das malhas (mundo) |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const osso of dados.ossos) {
  console.log(
    `| \`${osso.nome}\` | \`${osso.pai}\` | ${osso.pivo.join(", ")} | ${osso.eixos
      .map((eixo) => `(${eixo.join(", ")})`)
      .join(" · ")} | ${osso.malhas} | ${osso.caixa ? `${osso.caixa[0].join(", ")} → ${osso.caixa[1].join(", ")}` : "—"} |`,
  );
}
console.log("\n## Mãos (no espaço local do osso do braço)\n");
console.log("| mão | osso | ponto local |");
console.log("| --- | --- | --- |");
console.log(`| direita | \`Right_Arm\` | ${dados.maos.direita?.join(", ")} |`);
console.log(`| esquerda | \`Left_Arm\` | ${dados.maos.esquerda?.join(", ")} |`);

console.log(`
## Convenção dos eixos

O frame dos ossos é ESPELHADO em relação ao mundo: local **+x = mundo −x** e
local **+z = mundo −z** (o +y continua para cima). Uma rotação positiva em x
no osso gira no sentido oposto ao do mundo.

## Mapeamento dos nomes

### Animação e cosméticos → GLB

| osso do arquivo | osso do GLB |
| --- | --- |
| \`body\` | \`Body\` |
| \`back\` (cosmético) | \`Body\` |
| \`head\` | \`Head\` |
| \`leftArm\` | \`Left_Arm\` |
| \`rightArm\` | \`Right_Arm\` |
| \`leftLeg\` | \`Left_Leg\` |
| \`rightLeg\` | \`Right_Leg\` |

### Armadura → partes

| espaço | partes do GLB |
| --- | --- |
| \`head\` | \`Head\` |
| \`chest\` | \`Body\` + os dois braços |
| \`legs\` | \`Body\` + as duas pernas (as calças têm pixels no tronco) |
| \`feet\` | as duas pernas |

### Item na mão

| mão | osso | contexto do \`display\` |
| --- | --- | --- |
| direita | \`Right_Arm\` | \`thirdperson_righthand\` |
| esquerda | \`Left_Arm\` | \`thirdperson_lefthand\` |

A mão segura a **empunhadura** medida do modelo (base do desenho por padrão;
centro para arco, escudo, tridente, maça, vara de pesca, elytra e bundle). O
ponto é o fim do braço (a caixa do osso), convertido para o espaço local.

## O que isso implica

- **As pernas são IRMÃS do \`Body\`** (pai \`Orbit\`): girar o tronco NÃO move as
  pernas. Toda pose que deita ou senta precisa mexer nos dois.
- Os pivôs são articulações (pescoço, ombro, quadril), não o centro da caixa:
  um offset de cosmético é relativo à articulação.
- A caixa das malhas é do membro (armadura inclusa quando equipada).
`);


await navegador.close();
servidor.close();
