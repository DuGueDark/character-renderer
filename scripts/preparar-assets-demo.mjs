#!/usr/bin/env node
/**
 * Prepara os assets do demo de itens (`demo/itens.html`).
 *
 * Uso: node scripts/preparar-assets-demo.mjs <client.jar> [saida.zip]
 *
 * Ele extrai `assets/minecraft` do jar do cliente para uma pasta temporária e
 * monta o zip que a página busca em `/dev-assets/minecraft-26.3.zip`.
 *
 * ⚠️ Os assets são da Mojang: o zip fica em `dev-assets/` (ignorado pelo git)
 * e NUNCA entra no pacote publicado. Este script é a ferramenta; o dado é do
 * dono do jogo.
 *
 * O zip é escrito aqui mesmo (deflate do node:zlib) porque não há dependência
 * de zip no projeto e instalar uma por causa de um demo não se paga.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";

const jar = process.argv[2];
if (!jar) {
  console.error("uso: node scripts/preparar-assets-demo.mjs <client.jar> [saida.zip]");
  process.exit(1);
}
const saida = resolve(process.argv[3] ?? join("dev-assets", "minecraft-26.3.zip"));

/* ── 1. extrai do jar ──────────────────────────────────────────────────── */
const temporario = mkdtempSync(join(tmpdir(), "dz-assets-"));
try {
  execFileSync("unzip", ["-q", resolve(jar), "assets/minecraft/*", "-d", temporario]);
  const raiz = join(temporario, "assets", "minecraft");
  if (!statSync(raiz).isDirectory()) throw new Error("o jar não tem assets/minecraft");

  /* ── 2. lê a árvore ─────────────────────────────────────────────────── */
  const entradas = [];
  const andar = (pasta, prefixo) => {
    for (const nome of readdirSync(pasta).sort()) {
      const caminho = join(pasta, nome);
      const relativo = prefixo ? `${prefixo}/${nome}` : nome;
      if (statSync(caminho).isDirectory()) andar(caminho, relativo);
      else entradas.push([`assets/minecraft/${relativo}`, readFileSync(caminho)]);
    }
  };
  andar(raiz, "");

  /* ── 3. escreve o zip (deflate, sem data fixa) ──────────────────────── */
  const tabelaCrc = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabelaCrc[n] = c >>> 0;
  }
  const crc32 = (dados) => {
    let c = 0xffffffff;
    for (const byte of dados) c = tabelaCrc[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const locais = [];
  const centrais = [];
  let deslocamento = 0;
  for (const [nome, dados] of entradas) {
    const nomeBuf = Buffer.from(nome, "utf8");
    const comprimido = deflateRawSync(dados, { level: 9 });
    const crc = crc32(dados);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versão necessária
    local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // hora
    local.writeUInt16LE(0x21, 12); // data (1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locais.push(local, nomeBuf, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuf.length, 28);
    central.writeUInt32LE(deslocamento, 42);
    centrais.push(central, nomeBuf);
    deslocamento += local.length + nomeBuf.length + comprimido.length;
  }

  const fim = Buffer.alloc(22);
  const tamanhoCentral = centrais.reduce((soma, parte) => soma + parte.length, 0);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(tamanhoCentral, 12);
  fim.writeUInt32LE(deslocamento, 16);

  mkdirSync(dirname(saida), { recursive: true });
  writeFileSync(saida, Buffer.concat([...locais, ...centrais, fim]));

  /* ── 4. confere lendo de volta com o unzip ─────────────────────────── */
  const listagem = execFileSync("unzip", ["-l", saida]).toString();
  console.log(`zip escrito: ${saida}`);
  console.log(`${entradas.length} arquivos · ${statSync(saida).size} bytes`);
  console.log(listagem.split("\n").slice(-3).join("\n"));
} finally {
  rmSync(temporario, { recursive: true, force: true });
}
