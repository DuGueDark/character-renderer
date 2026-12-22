/**
 * Demo-only texture painters: a skin and a cape drawn by hand.
 *
 * Nothing here comes from Mojang assets: the demo ships its own art so the
 * package stays free of Minecraft skin or player data.
 */
(function (global) {
  "use strict";

  function randomizer(seed) {
    let state = seed >>> 0 || 1;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function paintSkin(seed = Math.random() * 1e9) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext("2d");
    const random = randomizer(seed);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const pele = pick(["#c68642", "#8d5524", "#e0ac69", "#f1c27d", "#ffdbac"]);
    const cabelo = pick(["#2b1b12", "#5a3825", "#d6b25e", "#111111", "#8d3b1f"]);
    const camisa = pick(["#3b82f6", "#8b5cf6", "#ef4444", "#10b981", "#f59e0b"]);
    const calca = pick(["#1e293b", "#334155", "#4c1d95", "#78350f"]);

    g.fillStyle = pele;
    g.fillRect(0, 0, 32, 16); // cabeça (todas as faces)
    g.fillStyle = cabelo;
    g.fillRect(8, 0, 8, 8); // topo
    g.fillRect(8, 8, 8, 3); // franja
    g.fillRect(0, 8, 8, 3);
    g.fillRect(16, 8, 8, 3);
    g.fillRect(24, 8, 8, 3);

    g.fillStyle = camisa;
    g.fillRect(16, 16, 24, 16); // tronco
    g.fillRect(40, 16, 16, 16); // braço direito
    g.fillRect(32, 48, 16, 16); // braço esquerdo
    g.fillStyle = pele;
    g.fillRect(40, 28, 16, 4); // mão direita
    g.fillRect(32, 60, 16, 4); // mão esquerda

    g.fillStyle = calca;
    g.fillRect(0, 16, 16, 16); // perna direita
    g.fillRect(16, 48, 16, 16); // perna esquerda
    g.fillStyle = "#111318";
    g.fillRect(0, 30, 16, 2);
    g.fillRect(16, 62, 16, 2);

    // rosto (a face da frente da cabeça mora em 8,8)
    g.fillStyle = "#f8fafc";
    g.fillRect(9, 11, 2, 1);
    g.fillRect(13, 11, 2, 1);
    g.fillStyle = pick(["#1d4ed8", "#065f46", "#7c2d12", "#111"]);
    g.fillRect(10, 11, 1, 1);
    g.fillRect(14, 11, 1, 1);
    g.fillStyle = "#7f1d1d";
    g.fillRect(10, 13, 4, 1);

    return canvas.toDataURL("image/png");
  }

  function paintCape(seed = Math.random() * 1e9) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    const g = canvas.getContext("2d");
    const hue = Math.floor((seed % 1) * 360);
    const gradient = g.createLinearGradient(0, 0, 0, 16);
    gradient.addColorStop(0, `hsl(${hue} 80% 55%)`);
    gradient.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 30%)`);
    g.fillStyle = gradient;
    // frente e costas da capa (layout clássico de capa)
    g.fillRect(1, 1, 10, 16);
    g.fillRect(12, 1, 10, 16);
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.fillRect(2, 4, 8, 2);
    g.fillRect(13, 11, 8, 2);
    return canvas.toDataURL("image/png");
  }

  function paintItem(seed = Math.random() * 1e9) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const g = canvas.getContext("2d");
    const random = randomizer(seed);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const lamina = pick(["#cbd5e1", "#e2e8f0", "#a5b4fc", "#fca5a5"]);
    const cabo = pick(["#6b4a2b", "#3f3f46", "#7c2d12"]);
    const guarda = pick(["#eab308", "#f59e0b", "#94a3b8"]);

    // cabo
    g.fillStyle = cabo;
    g.fillRect(2, 12, 3, 3);
    g.fillRect(1, 14, 2, 1);
    // guarda
    g.fillStyle = guarda;
    g.fillRect(1, 10, 6, 2);
    // lâmina diagonal grossa
    for (let passo = 0; passo < 8; passo += 1) {
      g.fillStyle = passo < 3 ? "#ffffff" : lamina;
      g.fillRect(5 + passo, 9 - passo, 2, 3);
    }
    // contorno escuro para separar do fundo
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(4, 10, 1, 3);
    return canvas.toDataURL("image/png");
  }

  global.DemoSkin = { paintSkin, paintCape, paintItem };
})(window);
