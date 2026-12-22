// demo1 — usa o pacote open-source @daidr/minecraft-skin-renderer
// bundle: npx esbuild demo1/main.js --bundle --outfile=demo1/bundle.js --format=iife --platform=browser
import { use, createSkinViewer, getRegisteredAnimations } from "@daidr/minecraft-skin-renderer";
import { WebGLRendererPlugin } from "@daidr/minecraft-skin-renderer/webgl";

use(WebGLRendererPlugin);

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const notaEl = $("nota");

function status(msg, classe) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (classe ? " " + classe : "");
}

function habilitarControles() {
  for (const id of [
    "capturar",
    "trocar-skin",
    "animacao",
    "velocidade",
    "zoom",
    "slim",
    "auto-rot",
  ]) {
    $(id).disabled = false;
  }
}

function atualizarHud(viewer) {
  $("hud-backend").textContent = "backend: " + viewer.backend;
  $("hud-anim").textContent = "anim: " + (viewer.currentAnimation || "—");
  $("hud-zoom").textContent = "zoom: " + Math.round(viewer.getZoom());
}

async function main() {
  const canvas = $("palco");

  // Checagem de WebGL ANTES de criar o viewer: falha vira linha de status,
  // nunca página em branco.
  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2") || probe.getContext("webgl");
  if (!gl) {
    status(
      "ERRO: WebGL indisponível neste navegador/dispositivo — o palco não pode renderizar.",
      "erro"
    );
    return;
  }

  let viewer;
  try {
    viewer = await createSkinViewer({
      canvas,
      preferredBackend: "auto",
      skin: "skin.png",
      slim: false,
      fov: 50,
      zoom: 60,
      autoRotate: false,
      preserveDrawingBuffer: true,
    });
  } catch (e) {
    status("ERRO ao criar o viewer: " + (e && e.message ? e.message : e), "erro");
    return;
  }

  viewer.startRenderLoop();
  viewer.playAnimation("idle");

  const animacoes = getRegisteredAnimations().join(", ");
  status(
    `ok · backend=${viewer.backend} · animações registradas: [${animacoes}] · skin=skin.png`,
    "ok"
  );
  notaEl.textContent = "Controles ativos.";
  habilitarControles();
  atualizarHud(viewer);

  // --- controles ---

  $("capturar").addEventListener("click", () => {
    try {
      const dataUrl = viewer.screenshot("png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = "demo1-screenshot.png";
      a.click();
      status("screenshot PNG gerado (" + dataUrl.length + " chars).", "ok");
    } catch (e) {
      status("ERRO no screenshot: " + e.message, "erro");
    }
  });

  $("trocar-skin").addEventListener("click", async () => {
    const url = $("skin-url").value.trim();
    if (!url) {
      status("ERRO: informe a URL/caminho da skin.", "erro");
      return;
    }
    try {
      await viewer.setSkin(url);
      status("skin trocada via setSkin: " + url, "ok");
    } catch (e) {
      status("ERRO ao carregar skin '" + url + "': " + (e && e.message ? e.message : e), "erro");
    }
  });

  $("animacao").addEventListener("change", (ev) => {
    viewer.playAnimation(ev.target.value);
    atualizarHud(viewer);
    status("playAnimation(" + ev.target.value + ")", "ok");
  });

  $("velocidade").addEventListener("input", (ev) => {
    const v = Number(ev.target.value);
    viewer.setAnimationSpeed(v);
    document.querySelector('[data-valor="velocidade"]').textContent = v.toFixed(1) + "×";
  });

  $("zoom").addEventListener("input", (ev) => {
    const v = Number(ev.target.value);
    viewer.setZoom(v);
    document.querySelector('[data-valor="zoom"]').textContent = String(v);
    $("hud-zoom").textContent = "zoom: " + v;
  });

  $("slim").addEventListener("change", (ev) => {
    viewer.setSlim(ev.target.checked);
    status("setSlim(" + ev.target.checked + ")", "ok");
  });

  $("auto-rot").addEventListener("change", (ev) => {
    viewer.setAutoRotate(ev.target.checked);
    status("setAutoRotate(" + ev.target.checked + ")", "ok");
  });

  // Redimensiona o renderer quando o palco muda de tamanho.
  const redimensionar = () => viewer.resize(canvas.clientWidth, canvas.clientHeight);
  window.addEventListener("resize", redimensionar);
  redimensionar();

  // Alvo de inspeção para o teste automatizado (puppeteer).
  window.__demo1 = { viewer, pronto: true };
}

main().catch((e) => {
  status("ERRO inesperado: " + (e && e.message ? e.message : e), "erro");
});
