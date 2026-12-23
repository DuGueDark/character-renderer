# O que o `@duguedark/character-renderer` pode fazer

Uma página só, com tudo o que o pacote entrega hoje. O detalhe de cada função
está em [`docs/API.md`](./docs/API.md); a demonstração interativa é
[`demo/index.html`](./demo/index.html).

Resumo em uma frase: ele desenha e anima um personagem do Minecraft (modelo,
skin, capa, clipes e a matemática de movimento do vanilla) em qualquer host,
com Three.js no navegador ou no Node — sem empacotar Three.js e sem depender de
nenhum framework.

---

## 1. Núcleo: a cena e o ciclo de vida

- `createCharacterScene(adapter, options)` / `new CharacterScene(adapter, options)`
  — cria a cena e devolve um objeto com `ready`, `update`, `resize`, `dispose`.
- Contrato de **adaptador** (`CharacterSceneAdapter`): o motor 3D (ou 2D) é
  injetado; o núcleo cuida da política. Um host novo não mexe no núcleo.
- `character.ready` — promessa da primeira carga do modelo; resolve **em
  silêncio** se a cena for descartada no meio.
- `character.setModel("slim")` — troca o modelo a quente (`classic` ↔ `slim`)
  **preservando** skin, capa, clipe e pose procedural; a carga anterior é
  cancelada e o modelo antigo é descartado.
- `character.modelAsset` e `character.isReady` — leitura do estado atual.
- `character.setSkin(texture)` / `character.setCape(texture | null)` — aplicáveis
  **antes** do modelo terminar de carregar (a textura entra junto com ele).
- `character.playAnimation(clipe, { repeat, fadeSeconds, speed })` — toca um
  clipe do GLB com fade, repetição e velocidade (0,1× a 4×) configuráveis.
- `character.setProceduralMotion(motion | null)` — troca para a pose procedural
  (ou volta ao repouso).
- `character.update(delta, beforeRender?)` — avança animação, aplica a pose e
  desenha; `beforeRender` é o gancho do host entre a atualização e o desenho.
- `character.resize(largura, altura, pixelRatio)` — com limites (mínimo 1 px,
  pixel ratio entre 0,5 e 2).
- `character.dispose()` — idempotente; aborta carga em andamento, descarta
  modelo e cena.
- `character.sceneObjects` — acesso ao `{ scene, camera, renderer }` do adaptador
  (para quem precisa mexer além da API).
- Opções de cena: modelo, luz (`neutral`/`brand`), fundo transparente, campo de
  visão e posição/alvo da câmera.
- Não depende de React, Next, bot, DOM ou Three.js; roda igual em Node e no
  navegador.
- Campos opcionais passados como `undefined` **não** apagam os padrões.

## 2. Catálogo de modelos e carregamento seguro

- Dois modelos de jogador embutidos: `classic-player.glb` (braço de 4 px) e
  `slim-player.glb` (braço de 3 px), com os clipes `idle`, `idle_sub_1`,
  `idle_sub_2`, `idle_sub_3` e `interact`.
- `getCharacterModelAsset("default" | "classic" | "slim")` — o descritor do
  modelo (variante, nome do arquivo e caminho dentro do pacote).
- `normalizeModelVariant(input)` — normaliza `default` para `classic`.
- `resolveCharacterModelUrl(baseUrl, modelo)` — monta a URL sem assumir Next.js,
  pasta `public` ou bundler; recusa base vazia.
- `fetchSafeCharacterModel(url, parse, signal?, fetcher?, maxBytes?)`:
  - só aceita a **mesma origem** (recusa URL absoluta de outro host, `//host`,
    `data:` e `blob:` antes de qualquer requisição);
  - recusa GLB com **imagens/texturas embutidas** ou **buffers externos**;
  - valida cabeçalho, tamanho declarado e tamanho real (teto de 8 MiB);
  - é **abortável** (`AbortSignal`) e checa o abort entre o download e o parse;
  - aceita um `fetch` injetado (testável, sem rede).
- `readSafeGlbDocument(bytes)` — o parser do GLB (glTF 2 só, sem baixar nada).
- `MAX_CHARACTER_MODEL_BYTES` — o teto usado por padrão.

## 3. Animações

### Clipes do modelo (glTF)

| clipe | quando usar |
| --- | --- |
| `idle` | parado, respiração do vanilla |
| `idle_sub_1` | variação da ociosidade |
| `idle_sub_2` | variação da ociosidade |
| `idle_sub_3` | variação da ociosidade |
| `interact` | interação (mão/braço) |

`CHARACTER_CLIPS` lista os nomes válidos. Clipe inexistente no modelo devolve
`false` (e não deixa a cena presa no clipe).

### Movimento procedural (a matemática do vanilla)

As fórmulas vêm do **jar do cliente 26.3** (lido por bytecode), não de aproximação:
`HumanoidModel.setupAnim`, `setupSwimAnimation`, `setupAttackAnimation` e
`AvatarRenderer.setupRotations`.

`computarPoseDoPersonagem(entrada)` devolve a pose (ossos, quadril, raiz,
deslocamentos, fase, amplitude, yaw do corpo e da cabeça) a partir de:

- **velocidade real** (blocos/s) — a cadência é a do jogo:
  `amplitude = min(velocidade*4, 1)` e a fase avança `amplitude*20` rad/s
  (é a distância percorrida que move as pernas, como no `WalkAnimationState`);
- **pitch, yaw da cabeça, yaw do corpo e yaw de referência**;
- **estados**: no ar, agachado, planando de elytra, voo criativo;
- **postura**: em pé (padrão), nadando, escalando, sentado, montado,
  deitado ou voando;
- **ação**: nenhuma (padrão), atacar, usar item, defender, mirar, acenar,
  levar dano ou morrer (com progresso `acaoT` opcional para o golpe);
- `fase` opcional (acumulador) ou derivada do tempo;
- `t` (relógio da animação).

O que a pose cobre:

- andar/correr com as poses do **skinview3d** (Walking/Running mesclados pela
  velocidade: pernas 0,5→1,3 · braços 0,5→1,5 · pulo e gingado da corrida ·
  balanço da cabeça na caminhada) sobre a cadência real do passo, mais o
  balanço ocioso dos braços;
- **elytra/planando**: a cabeça a −45° e o **modelo inteiro** girado a −90°
  (menos o pitch), como o `AvatarRenderer` — centrado na câmera de prévia;
- **voo criativo (`voando`)**: ⚠️ acréscimo NOSSO (o vanilla não tem pose de
  voo criativo) — flutua acima do chão, o tronco inclina na razão da
  velocidade, a cabeça compensa, os braços varrem para fora/atrás e as pernas
  vão juntas atrás, com micro-alternância assimétrica. Tudo é contínuo em `t`
  e em `velocidade` (nunca pisca entre quadros);
- **natação**: a braçada em keyframes do **skinview3d** (braços em círculo) e
  as pernas batendo, com o corpo na horizontal do vanilla;
- **montaria**: rotações exatas do passageiro (−π/5 nos braços, −9π/20 nas
  pernas, ±π/10 e ±π/40);
- **agachar**: a pose do **skinview3d** (tronco a 0,454 rad, braços +0,41 com
  ±0,1 de abertura e os deslocamentos de posição em `pose.deslocamentos`) mais
  o deslocamento das pernas do vanilla;
- **golpe**: a curva `outQuart` do vanilla, com a torção do corpo, o
  deslocamento dos braços e o braço em arco;
- **poses de braço**: item à boca, escudo cruzado e mira estendida;
- **posturas completas**: sentado (coxas à frente, lado a lado), escalando
  (a caminhada do vanilla na escada) e deitado (membros retos, só o giro da
  raiz);
- **transformação da raiz**: deitar/morrer giram o MODELO inteiro (rotação e
  deslocamento publicados em `pose.raiz`) sem escrever o yaw do host;
- **cabeça segue o pitch** com limite de ±80°;
- **corpo segue a cabeça** com gatilho de 30°, teto de 75° e limite de 80°;
- **respiração** parada e oscilação vertical do quadril no passo;
- **conversão de convenção**: o vanilla escreve cada parte em coordenadas
  absolutas; o nosso GLB tem `Body` como pai de `Head`/braços, então a pose é
  convertida para local no fim (`localizar`).

O vanilla **não tem pose própria** para queda nem levar dano: nesse caso o
personagem fica na caminhada normal (o flash vermelho de dano é do renderer
do host, não da pose). Para voo criativo o vanilla também não tem pose — a
`voando` é uma acréscimo nosso, marcado como tal no código.

As trocas de postura são **interpoladas** na cena (`suavizarPose`, taxa
`POSE_BLEND_DAMP`): os ângulos caminham pelo caminho mais curto até a pose
nova em ~0,2 s em vez de cortar no meio do quadro, e a telemetria (postura,
ação, fase) vem sempre do alvo.

Funções puras exportadas para reaproveitar a matemática fora do renderizador:
`menorDelta`, `suavizar`, `suavizarAngulo`, `corpoSegueAHead`, `taxaDaFase`,
`amplitudeDoPasso`, `curvaDoGolpe`, `SPRINT_SPEED`, `BREATH_AMPLITUDE`,
`ROTATION_DAMP`, `BLEND_DAMP`, `POSE_BLEND_DAMP`, `suavizarPose`, as listas
`POSTURAS` e `ACOES`, além dos tipos
`EntradaDaPose`, `PoseDoPersonagem`, `OssosDoPersonagem`, `Angulo`,
`PosturaDoPersonagem`, `AcaoDoPersonagem`, `RaizDaPose`.

## 4. Adaptador Three.js (injetado)

- `createThreeCharacterAdapter(THREE, options)` — compatível com Three.js
  **0.128 até 0.186**, sem empacotar o Three.js (o host passa o namespace).
- Aplica **skin** e **capa** (a malha da capa fica oculta sem textura, mas a
  âncora do osso `Cape` continua existindo para a elytra).
- **Item na mão**: um plano texturizado preso ao osso do braço direito, que
  acompanha qualquer pose (e nunca é pintado pela skin).
- **Câmera por preset**: corpo inteiro, busto, voo e costas (esta última é a
  que mostra as asas da elytra), ou campos parciais (posição, alvo, FOV).
- **Sombra de contato** opcional, com textura gerada em código (o pacote não
  embute imagem nenhuma).
- Toca os clipes do GLB com mixer, fade e loop.
- Aplica a pose procedural nos ossos do rig (`Body`, `Head`, `Left_Arm`,
  `Right_Arm`, `Left_Leg`, `Right_Leg`) e o deslocamento do quadril.
- Redimensiona câmera e renderer com pixel ratio limitado.
- Descarta geometria, materiais, mixer e renderer no teardown.
- Recusa um namespace Three.js incompatível com mensagem clara (nunca importa
  uma cópia global).
- `getSceneObjects()` devolve `{ scene, camera, renderer }`.
- **Fundo do viewer**: cor (`setBackground("#123")`), textura do host ou
  `null`; e panorama 360° equiretangular (`loadPanoramaTexture`).
- **Nome flutuante**: um `Sprite` acima da cabeça (`setNameTag`), que segue o
  osso no espaço do mundo; o texto é pintado pelo host.
- **Camadas da pele**: `setLayerVisible("inner" | "outer", visível)` — a 2ª
  camada é identificada pelo sufixo `_Layer` do GLB.
- **Giro automático**: `rotateCamera` orbita a CÂMERA em volta do alvo (o yaw
  do modelo continua sendo do host).
- **Intensidade das luzes**: `lightIntensity` escala as três luzes da cena.

## 5. Camada de navegador (`./browser`)

### `mountCharacter(options)` — uma chamada

- Cria adaptador + cena e **já devolve** um `CharacterMount`.
- Laço de `requestAnimationFrame` com `start()`/`stop()` (e `animate: false` para
  não iniciar sozinho).
- `ResizeObserver` opcional seguindo o tamanho CSS do canvas.
- Carrega skin/capa por URL ou textura, com dono da memória (as texturas que ele
  carregou são descartadas no `dispose`; as suas não).
- `setSkin`, `setCape(null)`, `setHeldItem`, `setCamera`, `setModel`, `play`,
  `setMotion`, `resize`, `render`, `capture()` (PNG em data URL), `dispose`.
- **Viewer**: `setBackground`, `setPanorama(url)`, `setNameTag(texto)`,
  `setLayerVisible(camada, visível)` e `setAutoRotate(rad/s)`.
- Opções de item na mão (`heldItemUrl`), câmera (`camera`), sombra
  (`groundShadow`), fundo (`background`/`panoramaUrl`), nome (`nameTag`),
  camadas (`layers`) e luz (`lightIntensity`, `autoRotateSpeed`) direto no
  `mountCharacter`.
- `onReady`, `onError`, `onFrame` para integrar com a UI do host.
- Exige `canvas` + `three` + (`loadModel` ou `gltfLoader` + `modelBaseUrl`),
  com erro explícito quando falta algo.

### `loadCharacterTexture(three, url, options?)`

Carrega a textura com as convenções do Minecraft: `flipY = false`, filtro
nearest, sem mipmaps, sRGB quando o runtime suporta, `crossOrigin` anônimo,
abortável. Opções: `crossOrigin`, `flipY`, `nearest`, `colorSpace`,
`generateMipmaps`, `signal`.

### `createGltfModelLoader(GLTFLoader, modelBaseUrl)`

Monta o carregador de modelo que o adaptador espera: download seguro
(mesma origem, GLB validado, abortável) + `GLTFLoader.parse`.

### `<dzbot-character>` — o Web Component

`defineCharacterElement(setup, tagName?)` registra o elemento (o bundle
standalone já registra `dzbot-character` automaticamente).

- Atributos reativos: `model`, `skin`, `cape`, `item`, `clip`, `motion` (JSON),
  `paused`, `background`, `panorama`, `nametag`, `autorotate`, `layers`.
- Propriedades/métodos: `mount`, `character`, `play`, `setSkin`, `setCape`,
  `setModel`, `setMotion`.
- Eventos `character-ready` e `character-error` (bubbles + composed).
- Em SSR (sem `HTMLElement`) a função devolve `null` em vez de quebrar.

### Bundles prontos (sem bundler)

| arquivo | formato | Three.js | tamanho |
| --- | --- | --- | --- |
| `dist/browser/character-renderer.js` | IIFE `DzBotCharacter` | injetado pelo host | ~20 KB |
| `dist/browser/character-renderer.module.js` | ESM | injetado pelo host | ~20 KB |
| `dist/browser/character-renderer.standalone.js` | IIFE `DzBotCharacter` | **embutido** + GLTFLoader + os 2 GLBs | ~1 MB |

No standalone, `DzBotCharacter.mountCharacter({ canvas })` basta: modelo,
carregador e Three.js já estão dentro.

## 6. Onde ele roda

| ambiente | o que funciona |
| --- | --- |
| Node.js >= 18 | núcleo, matemática, catálogo, validação de GLB (sem cena real de WebGL) |
| navegador com WebGL | tudo: cena, `mountCharacter`, elemento, bundles |
| Next.js / React | `./browser` em client components; núcleo em servidor |
| qualquer bundler | ESM ou CJS (`exports` com `import`/`require`) |
| sem bundler | os bundles IIFE do `dist/browser/` |
| qualquer motor 3D | pelo contrato de adaptador (o Three.js é só o adaptador incluído) |

## 7. O que ele **não** faz (honesto)

- Não baixa skins da Mojang: a skin e a capa vêm do host.
- Não faz o login/consulta do perfil do jogador.
- Não importa Three.js sozinho no bundle leve: você passa o namespace.
- Não passa de 8 MiB de GLB, nem aceita modelo de outra origem.
- O bundle standalone carrega o GLTFLoader e os dois modelos; o bundle leve não.
- Não é um sistema de partículas, mundo ou física de jogo: é o personagem.

## 8. Verificação

- `npm test`: build completo (ESM + CJS + 3 bundles) e **49 testes** em
  `node --test` (11 originais + 7 da camada de navegador/troca de modelo +
  16 de poses, posturas, ações, voo e suavização + 5 de item na mão, câmera
  e sombra + 7 de armadura (UV, caixas, malha, espaços) + 3 do renderizador
  de itens).
- As poses foram desenhadas num Chrome real (headless, WebGL 2 via
  SwiftShader) numa folha de contato pelo próprio renderizador, e corrigidas
  depois de OLHADAS (deitado com o eixo errado, sentado sem afastamento,
  golpe alto demais, item atrás do corpo).
- As fórmulas das poses principais vêm do jar do cliente 26.3 (bytecode), não
  de aproximação.
- O bundle leve foi exercitado com Three.js 0.186 injetado por import map e o
  modelo servido de `assets/`.
- A galeria de itens e armaduras (`demo/itens.html`) foi medida num Chrome
  real com os assets do 26.3: 1658 itens listados, sprites 2D, 12 modelos 3D
  girando, as 4 peças de armadura e o conjunto vestido no personagem, com
  **0 erros de console**.
- A galeria animada de poses (`demo/animacoes.html`) mostra as 11 poses ao
  vivo, cada uma num `<dzbot-character>`: medido no Chrome real, **11 de 11
  com canvas e 0 erros de console**.

## 9. Itens e armaduras

Itens reais do jogo, desenhados a partir dos assets do client:

- **`criarRenderizadorDeItens({ three, biblioteca, assets, versao })`** (subcaminho
  `./item`): recebe o `block-model-renderer` (MPL-2.0) **já importado pelo host**
  como dependência opcional, prepara os assets uma vez e devolve
  `listarItens()`, `desenharSprite(id, canvas)` e `carregarModelo3D(id)`.
  Nenhum asset da Mojang vem no pacote: o host fornece o zip/pasta do jogo.
- **Armaduras vestidas** (o modelo humanóide, não um modelo de item): as
  caixas, o UV e as regras por espaço foram lidos do bytecode do 26.3 e são
  exportados como dados puros (`CAIXAS_DA_ARMADURA`, `PARTES_POR_ESPACO`,
  `PIVOS_DAS_PARTES`, `AJUSTE_DO_RIG`, `caixasDaPeca`, `uvDaCaixa`,
  `malhaDaCaixa`, `MATERIAIS_DE_ARMADURA`, `caminhoDaTextura`). Só as
  calças usam a inflação interna (0,5); o resto usa a externa (1,0) e as
  pernas encolhem 0,1.
- **Na cena**: `CharacterScene.setArmor({ head, chest, legs, feet })` ou o
  `handle.setArmor(...)` do `mountCharacter` (URL/textura por espaço; veja
  `armorUrl`).

## 10. Motor de cenas (engine orientada a arquivos)

`createMinecraftEngine({ three?, canvas?, plugins?, lerArquivo?, base? })`:
o ciclo de vida dos assets vem do manifesto, o desenho vem da ponte Three.

- **Assets em arquivo**: `motor.carregarManifesto(...)` lê um `dzbot.manifest` e
  `motor.obter("animacao", "aceno")` devolve o valor tipado com cache (uma
  leitura por asset; falha não fica em cache).
- **Plugins e loaders**: `motor.usarPlugin({ id, setup })` e
  `motor.registrarLoader("item", ...)`; `animacao`, `cena` e `cosmetico` já vêm
  registrados.
- **Animação como arquivo** (`dzbot.animation`): canais por osso, keyframes com
  easings, loop, eventos e o `TocadorDeAnimacoes` com camadas
  (`substituir`/`somar`/`misturar`, peso e velocidade). Ela entra na cena como
  uma **camada de pose** (`character.setPoseLayer(id, fn)`).
- **Cosméticos** (`dzbot.cosmetic` + `.bbmodel` do Blockbench): anexados a um
  osso com offset/rotação/escala; vários no mesmo osso.
- **Itens 3D** (`resolverModelo`/`quadsDoModelo`): modelos do Minecraft com
  cadeia de `parent`, `display`, UV por face e **extrusão de sprite**
  (`extrudarTextura`) para os itens 2D.
- **Blocos** (`resolverBlockstate` + `rotacionarQuads`): `variants` (a chave
  mais específica vence) e `multipart` (todas as partes que casam), giros de 90°
  e `uvlock` em Y.
- **Cena de mundo** (`dzbot.scene`, `malharVolume`): regiões viram um volume
  YZX e o mesher remove as faces internas, agrupando por textura.
- **Schematic**: `.schem` do Sponge v2/v3 (gzip incluso) → volume, via um leitor
  de NBT próprio.
- **Ponte Three** (`criarPonteDoMotor(three)`): quads → `BufferGeometry`, malha
  agrupada por textura, cosméticos presos ao osso, textura de URL com
  `flipY` desligável (as do Minecraft contam o v a partir do topo).
- **Armadura no frame certo**: o rig é girado 180° em Y (local +x = mundo −x,
  +z = mundo −z), então a armadura é montada e girada para o frame do osso
  antes de entrar (sem isso a janela do rosto cai nas costas).
- **Painel de authoring** (`MotorDeAuthoring` / `criarMotorDeAuthoring`): o
  motor mais o resource pack, a ponte e o personagem montado. Ele equipa
  armadura nos 4 espaços (`equiparArmadura`), põe item na mão
  (`adicionarItemNaMao`), carrega `.schem` (`carregarSchematic`), pinta e lê
  blocos da grade (`pintarBloco`/`lerBloco`) e exporta o volume (e a câmera) de
  volta como `dzbot.scene` (`salvarCena`).
- **Demo `demo/motor.html`**: o painel completo no navegador — importar
  `.json`/`.bbmodel`/`.schem`, editar animações (easings por chave, loop,
  velocidade), salvar cosméticos (osso/offset/rotação/escala/textura), escolher
  item e equipar na mão, equipar armadura nos 4 espaços, escolher bloco e
  pintar, editar a cena na grade 2D e exportar manifesto/cena. Os assets reais
  do jogo vêm de `dev-assets/` (fora do git); sem eles, placeholders gerados em
  código. `node medir-motor.mjs` mede o roteiro no Chrome real.
- Conteúdo próprio em `content/` (manifesto com **20 animações, 8 cosméticos e
  3 cenas**). Detalhes em `docs/MOTOR.md`; o mapa medido do rig e das mãos está
  em `docs/RIG.md`.
