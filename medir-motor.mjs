/**
 * Mede o painel de authoring no Chrome real.
 *
 *   node medir-motor.mjs
 *
 * Sobe um servidor estático da raiz do pacote, abre `demo/motor.html` no
 * Chrome (puppeteer) e executa o roteiro: importar `.bbmodel` e equipar,
 * selecionar item e equipar, equipar armadura nos 4 espaços, carregar um
 * `.schem` e meshá-lo, exportar a cena. Falha se houver QUALQUER erro de
 * console/página ou se um passo não chegar ao estado esperado.
 *
 * Os assets do jogo (dev-assets) são opcionais: sem eles o demo usa os
 * placeholders e a medição continua.
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const raiz = path.dirname(fileURLToPath(import.meta.url));
const puppeteer = (await import("puppeteer")).default;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".bbmodel": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".glb": "model/gltf-binary",
  ".schem": "application/octet-stream",
  ".gz": "application/gzip",
  ".txt": "text/plain; charset=utf-8",
};

const servidor = createServer((pedido, resposta) => {
  try {
    const url = new URL(pedido.url, "http://localhost");
    const caminho = path.join(raiz, decodeURIComponent(url.pathname));
    const real = path.resolve(caminho);
    if (!real.startsWith(raiz)) {
      resposta.writeHead(403).end("fora da raiz");
      return;
    }
    if (!existsSync(real) || statSync(real).isDirectory()) {
      resposta.writeHead(404).end("404");
      return;
    }
    resposta.writeHead(200, {
      "content-type": MIME[path.extname(real)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    resposta.end(readFileSync(real));
  } catch (erro) {
    resposta.writeHead(500).end(String(erro));
  }
});
await new Promise((resolver) => servidor.listen(0, "127.0.0.1", resolver));
const porta = servidor.address().port;
const endereco = `http://127.0.0.1:${porta}`;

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

/* ── um .schem mínimo para o passo de importação ─────────────────────── */

const TAG = { short: 2, int: 3, byteArray: 7, string: 8, compound: 10 };
const textoNbt = (texto) => {
  const bytes = Buffer.from(texto, "utf8");
  const tamanho = Buffer.alloc(2);
  tamanho.writeUInt16BE(bytes.length);
  return Buffer.concat([tamanho, bytes]);
};
function payload(tag) {
  if (tag.tipo === TAG.int) {
    const bytes = Buffer.alloc(4);
    bytes.writeInt32BE(tag.valor);
    return bytes;
  }
  if (tag.tipo === TAG.short) {
    const bytes = Buffer.alloc(2);
    bytes.writeInt16BE(tag.valor);
    return bytes;
  }
  if (tag.tipo === TAG.string) return textoNbt(tag.valor);
  if (tag.tipo === TAG.byteArray) {
    const tamanho = Buffer.alloc(4);
    tamanho.writeInt32BE(tag.valor.length);
    return Buffer.concat([tamanho, Buffer.from(tag.valor)]);
  }
  if (tag.tipo === TAG.compound) {
    const partes = [];
    for (const [campo, filho] of Object.entries(tag.valor)) {
      partes.push(Buffer.from([filho.tipo]), textoNbt(campo), payload(filho));
    }
    partes.push(Buffer.from([0]));
    return Buffer.concat(partes);
  }
  throw new Error(`tipo NBT não suportado: ${tag.tipo}`);
}
function nbt(raizNbt) {
  const partes = [Buffer.from([TAG.compound]), textoNbt("")];
  for (const [campo, filho] of Object.entries(raizNbt)) {
    partes.push(Buffer.from([filho.tipo]), textoNbt(campo), payload(filho));
  }
  partes.push(Buffer.from([0]));
  return Buffer.concat(partes);
}

const pastaTemporaria = "/tmp/opencode";
mkdirSync(pastaTemporaria, { recursive: true });
const arquivoSchem = path.join(pastaTemporaria, "medicao.schem");
const blocos = [];
for (let y = 0; y < 2; y += 1) {
  for (let z = 0; z < 4; z += 1) {
    for (let x = 0; x < 4; x += 1) blocos.push((x + z) % 2 === 0 ? 1 : 2);
  }
}
writeFileSync(
  arquivoSchem,
  gzipSync(
    nbt({
      Version: { tipo: TAG.int, valor: 2 },
      Width: { tipo: TAG.short, valor: 4 },
      Height: { tipo: TAG.short, valor: 2 },
      Length: { tipo: TAG.short, valor: 4 },
      Palette: {
        tipo: TAG.compound,
        valor: {
          "minecraft:air": { tipo: TAG.int, valor: 0 },
          "minecraft:stone": { tipo: TAG.int, valor: 1 },
          "minecraft:oak_planks": { tipo: TAG.int, valor: 2 },
        },
      },
      BlockData: { tipo: TAG.byteArray, valor: blocos },
    }),
  ),
);

/* ── o roteiro ───────────────────────────────────────────────────────── */

const navegador = await puppeteer.launch({
  headless: true,
  executablePath: acharChrome(),
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const pagina = await navegador.newPage();
await pagina.setViewport({ width: 1400, height: 1100 });

const erros = [];
const falhasDeRede = [];
const respostasRuins = [];
pagina.on("console", (mensagem) => {
  if (mensagem.type() === "error") erros.push(`console: ${mensagem.text()}`);
});
pagina.on("pageerror", (erro) => erros.push(`página: ${erro.message}`));
pagina.on("error", (erro) => erros.push(`crash: ${erro.message}`));
pagina.on("requestfailed", (pedido) => {
  falhasDeRede.push(`${pedido.url()} (${pedido.failure()?.errorText ?? "?"})`);
});
pagina.on("response", (resposta) => {
  if (resposta.status() >= 400) respostasRuins.push(`${resposta.status()} ${resposta.url()}`);
});

const passos = [];
const medir = async (nome, funcao) => {
  const inicio = Date.now();
  try {
    await funcao();
    passos.push({ nome, ok: true, ms: Date.now() - inicio });
    console.log(`✔ ${nome} (${Date.now() - inicio}ms)`);
  } catch (erro) {
    passos.push({ nome, ok: false, ms: Date.now() - inicio, erro: String(erro?.message ?? erro) });
    console.log(`✖ ${nome}: ${erro?.message ?? erro}`);
  }
};

const esperarRegistro = (trecho, prazo = 20000) =>
  pagina.waitForFunction(
    (texto) => document.getElementById("registro")?.textContent.includes(texto),
    { timeout: prazo },
    trecho,
  );

try {
  await pagina.goto(`${endereco}/demo/motor.html`, { waitUntil: "domcontentloaded" });
  await pagina.waitForFunction(() => window.__motorPronto === true, { timeout: 90000 });
  console.log("motor pronto");

  /*
   * O laço de render é o que dá vida à página: se ele morre (exceção no
   * onFrame), tudo parece "travado" e os outros passos ainda passam, porque
   * eles só olham o registro. Este passo é o que pega isso.
   */
  await medir("laço de render rodando", async () => {
    const antes = await pagina.evaluate(() => window.__motorDebug.quadros());
    await new Promise((resolver) => setTimeout(resolver, 500));
    const depois = await pagina.evaluate(() => window.__motorDebug.quadros());
    if (depois <= antes) throw new Error(`o laço não avançou (${antes} → ${depois})`);
    console.log(`   quadros em 0,5 s: ${depois - antes}`);
  });

  /*
   * O idle que o boot toca NÃO pode manter a página desenhando em taxa cheia:
   * era isso que congelava a aba em WebGL por software. Ocioso = nada de
   * redesenho contínuo (e mexer o mouse não acorda o laço). Em software o
   * idle do boot nem roda sozinho.
   */
  await medir("ocioso não redesenha sem ação", async () => {
    await pagina.waitForFunction(
      () => (window.__motorDebug.estadoDoLaco?.()?.ateEmMs ?? -1) < 0,
      { timeout: 15000 },
    );
    await pagina.mouse.move(300, 250);
    await pagina.mouse.move(700, 350);
    const antes = await pagina.evaluate(() => window.__motorDebug.quadros());
    await new Promise((resolver) => setTimeout(resolver, 1500));
    const depois = await pagina.evaluate(() => window.__motorDebug.quadros());
    const quadros = depois - antes;
    console.log(`   quadros em 1,5 s ocioso: ${quadros}`);
    if (quadros > 12) throw new Error(`ocioso desenhou demais (${quadros} quadros em 1,5 s)`);
  });

  await medir("importar .bbmodel e equipar", async () => {
    const entrada = await pagina.$("#importar");
    await entrada.uploadFile(path.join(raiz, "examples", "chapeu.bbmodel"));
    await esperarRegistro("cosmético 'chapeu' equipado");
  });

  /*
   * Trocar classic↔slim troca os ossos: o cosmético equipado é filho do osso
   * antigo e sumia da cena (a UI dizia "equipado"), e o ponto da mão medido
   * no modelo clássico ficava errado para o braço slim. Este passo pega os dois.
   */
  await medir("trocar classic↔slim mantém o cosmético e remede a mão", async () => {
    const antes = await pagina.evaluate(() => {
      const d = window.__motorDebug;
      return { mao: d.pontoDaMao("direita"), cosmeticos: [...d.gruposDeCosmeticos.keys()] };
    });
    if (antes.cosmeticos.length === 0) throw new Error("nenhum cosmético equipado para o passo");
    await pagina.select("#skin-modelo", "slim");
    await esperarRegistro("modelo slim: aplicado");
    const depois = await pagina.evaluate(() => {
      const d = window.__motorDebug;
      let todosNaCena = true;
      for (const grupo of d.gruposDeCosmeticos.values()) {
        let achou = false;
        d.cena.traverse((objeto) => {
          if (objeto === grupo) achou = true;
        });
        if (!achou) todosNaCena = false;
      }
      return { mao: d.pontoDaMao("direita"), todosNaCena };
    });
    if (!depois.todosNaCena) throw new Error("o cosmético saiu da cena ao trocar para slim");
    const maoMudou = antes.mao?.some((valor, i) => Math.abs(valor - depois.mao[i]) > 1e-6);
    if (!maoMudou) throw new Error("o ponto da mão não foi remediado no modelo slim");
    console.log(`   mão classic (${antes.mao.map((v) => v.toFixed(3)).join(", ")}) → slim (${depois.mao.map((v) => v.toFixed(3)).join(", ")})`);
    await pagina.select("#skin-modelo", "classic");
    await esperarRegistro("modelo classic: aplicado");
  });

  await medir("selecionar item e equipar na mão direita", async () => {
    await pagina.click('[data-aba="itens"]');
    await pagina.select("#item-selecao", "diamond_sword");
    await pagina.waitForFunction(() => window.__itemPronto === "diamond_sword", { timeout: 20000 });
    await pagina.click("#item-equipar-dir");
    await esperarRegistro("item 'diamond_sword' equipado na mão direita");

    /*
     * O item tem de estar PRESO ao osso: com a animação rodando, a posição no
     * mundo do pivô muda junto com o braço. Um item "parado no lugar" falha
     * aqui (foi o que o dono viu).
     */
    const posicaoDoItem = () =>
      pagina.evaluate(() => {
        const pivo = window.__motorDebug.malhasNaMao()[0];
        if (!pivo) return null;
        const vetor = new (pivo.position.constructor)();
        pivo.getWorldPosition(vetor);
        return vetor.toArray();
      });
    const antesDoItem = await posicaoDoItem();
    await new Promise((resolver) => setTimeout(resolver, 400));
    const depoisDoItem = await posicaoDoItem();
    if (!antesDoItem || !depoisDoItem) throw new Error("o item não foi encontrado na mão");
    const andou = antesDoItem.some((valor, i) => Math.abs(valor - depoisDoItem[i]) > 1e-6);
    if (!andou) throw new Error("o item não seguiu a animação do braço");
  });

  await medir("equipar item 3D e o sprite na mão esquerda", async () => {
    // spyglass_in_hand é um dos poucos modelos de item COM elementos (3D).
    await pagina.select("#item-selecao", "spyglass_in_hand");
    await pagina.waitForFunction(() => window.__itemPronto === "spyglass_in_hand", { timeout: 20000 });
    await pagina.click("#item-equipar-dir");
    await esperarRegistro("item 'spyglass_in_hand' equipado na mão direita");
    await pagina.select("#item-selecao", "diamond_sword");
    await pagina.waitForFunction(() => window.__itemPronto === "diamond_sword", { timeout: 20000 });
    await pagina.click("#item-equipar-esq");
    await esperarRegistro("item 'diamond_sword' equipado na mão esquerda");
  });

  await medir("equipar armadura nos 4 espaços", async () => {
    await pagina.click('[data-aba="armaduras"]');
    const materiais = { head: "gold", chest: "diamond", legs: "iron", feet: "leather" };
    for (const [espaco, material] of Object.entries(materiais)) {
      await pagina.select(`#armadura-${espaco}-material`, material);
      await pagina.click(`#armadura-${espaco}-equipar`);
      await pagina.waitForFunction(
        (nome, valor) => window.__armaduraAtual?.[nome] === valor,
        { timeout: 20000 },
        espaco,
        material,
      );
    }
    const atual = await pagina.evaluate(() => window.__armaduraAtual);
    const preenchidos = ["head", "chest", "legs", "feet"].filter((espaco) => atual?.[espaco]);
    if (preenchidos.length !== 4) throw new Error(`só ${preenchidos.length} espaços equipados`);
    const malhas = await pagina.evaluate(() => window.__armaduraMalhas);
    if (!malhas) throw new Error("a armadura não chegou ao adaptador (0 malhas)");
  });

  await medir("carregar .schem e meshá-lo", async () => {
    const entrada = await pagina.$("#importar");
    await entrada.uploadFile(arquivoSchem);
    await pagina.waitForFunction(() => (window.__cenaCarregada?.quads ?? 0) > 0, { timeout: 30000 });
    const carregada = await pagina.evaluate(() => window.__cenaCarregada);
    console.log(`   cena: ${carregada.tamanho.join("×")} · ${carregada.quads} quads`);
  });

  await medir("exportar a cena", async () => {
    await pagina.click("#exportar-cena");
    await pagina.waitForFunction(() => window.__ultimaExportacao?.format === "dzbot.scene", {
      timeout: 10000,
    });
    const exportada = await pagina.evaluate(() => window.__ultimaExportacao);
    if (!exportada.regioes?.[0]?.blocos?.length) throw new Error("a cena exportada está vazia");
    console.log(`   exportada: ${exportada.regioes[0].blocos.length} blocos`);
  });

  await medir("exportar o manifesto", async () => {
    await pagina.click("#exportar-manifesto");
    await pagina.waitForFunction(() => window.__ultimaExportacao?.format === "dzbot.manifest", {
      timeout: 10000,
    });
    const exportado = await pagina.evaluate(() => window.__ultimaExportacao);
    console.log(`   manifesto: ${exportado.assets.length} assets`);
  });

  if (process.argv.includes("--prints")) {
    for (const aba of ["animacoes", "cosmeticos", "itens", "armaduras", "blocos", "cena"]) {
      if (pagina.isClosed()) break;
      await pagina.click(`[data-aba="${aba}"]`);
      await pagina.screenshot({ path: path.join(pastaTemporaria, `motor-aba-${aba}.png`) });
    }
    await pagina.click('[data-aba="cena"]');
  }
  if (!pagina.isClosed()) {
    const captura = path.join(pastaTemporaria, "motor-painel.png");
    await pagina.screenshot({ path: captura });
    console.log(`print: ${captura}`);
  }
} finally {
  await navegador.close().catch(() => {});
  servidor.closeAllConnections?.();
  servidor.close();
}

const falhos = passos.filter((passo) => !passo.ok);
if (falhasDeRede.length > 0) {
  console.log("pedidos que falharam:");
  for (const falha of falhasDeRede) console.log(`  ${falha}`);
}
if (respostasRuins.length > 0) {
  console.log("respostas HTTP de erro:");
  for (const ruim of respostasRuins) console.log(`  ${ruim}`);
}
if (erros.length > 0) {
  console.log("erros de console/página:");
  for (const erro of erros) console.log(`  ${erro}`);
}
const sucesso = falhos.length === 0 && erros.length === 0 && falhasDeRede.length === 0;
console.log(
  `${passos.filter((passo) => passo.ok).length}/${passos.length} passos · ${erros.length} erros de console · ${falhasDeRede.length} pedidos falhos`,
);
process.exit(sucesso ? 0 : 1);
