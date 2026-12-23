# Motor de cenas Minecraft

O motor transforma o `character-renderer` de "renderizador de um personagem" em uma
**engine orientada a arquivos**: animações, cosméticos, itens, blocos e cenas são
assets declarados num manifesto, carregados por loaders e desenhados pela ponte Three.

```
manifesto.json ──► MinecraftEngine ──► loader por tipo ──► valor tipado (cache)
                        │
                        ├── animacoes (TocadorDeAnimacoes) ──► camada de pose do personagem
                        ├── cosmetico (bbmodel) ──► ponte.cosmeticoNoOsso(osso, …)
                        ├── item (modelo JSON)  ──► ponte.malhaDeQuads(…)
                        └── cena (regiões)      ──► malharVolume(…) ──► ponte.malhaDaCena(…)
```

Tudo no núcleo é **puro** (sem DOM, sem Three): os bytes entram, descritores saem.
A ponte (`src/engine/three.ts`) converte descritores em objetos Three com o namespace
**injetado** pelo host, exatamente como o resto do pacote.

## Módulos

| arquivo | dono de |
| --- | --- |
| `formato.ts` | `ErroDoMotor` (código + asset + campo) e a validação `format`/`version` |
| `modelo.ts` | a geometria de caixa compartilhada (quads, UV do Minecraft, rotação) |
| `item.ts` | modelos de item (cadeia de `parent`, `display`, elementos) e a extrusão de sprites |
| `bloco.ts` | `blockstates` (variants/multipart) e o giro de variante (`uvlock`) |
| `bbmodel.ts` | leitor do `.bbmodel` do Blockbench (elementos, texturas, grupos) |
| `cosmetico.ts` | `dzbot.cosmetic`: encaixe do modelo num osso |
| `animacao.ts` | `dzbot.animation`: leitura, amostragem, camadas e eventos |
| `cena.ts` | `dzbot.scene`: paleta + regiões → volume |
| `volume.ts` | o volume de blocos e o mesher com culling |
| `nbt.ts` | leitor de NBT (o formato binário do `.schem`) |
| `schematic.ts` | `.schem` do Sponge v2/v3 (+ gzip) → volume |
| `motor.ts` | `MinecraftEngine`: loaders, plugins, manifesto, cache |
| `authoring.ts` | `MotorDeAuthoring`: o motor + pack + ponte + personagem (a tela de edição) |
| `three.ts` | a ponte: quads/malhas/cosméticos → objetos Three |

## Formatos

Todos os formatos próprios têm `format` + `version` (hoje `1`) e são recusados com
erro claro quando não casam: `FORMATO_INVALIDO`, `VERSAO_NAO_SUPORTADA`,
`CAMPO_AUSENTE`, `TIPO_INVALIDO`, `VALOR_INVALIDO`, `INDICE_FORA_DA_PALETA`,
`OSSO_DESCONHECIDO`, `ASSET_DUPLICADO`, `ASSET_NAO_ENCONTRADO`, `SEM_LOADER`,
`MODELO_NAO_CARREGADO`, `CICLO_DE_PARENT`, `VARIANTE_NAO_ENCONTRADA`,
`NBT_INVALIDO`, `SCHEMATIC_TRUNCADO`.

### `dzbot.manifest`

```json
{
  "format": "dzbot.manifest",
  "version": 1,
  "assets": [
    { "tipo": "animacao", "id": "aceno", "arquivo": "animacoes/aceno.json" },
    { "tipo": "cosmetico", "id": "chapeu", "arquivo": "cosmeticos/chapeu.json" },
    { "tipo": "cena", "id": "exemplo", "arquivo": "cenas/exemplo.json" }
  ]
}
```

`tipo` ∈ `animacao`, `cosmetico`, `item`, `bloco`, `cena`. O caminho é relativo à
`base` do motor. O mesmo `id` pode existir em tipos diferentes (a chave do cache é
`tipo:id`), e dois assets com a mesma chave são recusados (o segundo sumiria).

### `dzbot.animation`

```json
{
  "format": "dzbot.animation", "version": 1, "id": "aceno", "loop": true,
  "canais": {
    "leftArm": {
      "rotacao": [
        { "t": 0, "x": -3.14, "z": 0 },
        { "t": 0.5, "x": -3.14, "z": 0.45, "easing": "easeInOut" }
      ]
    }
  },
  "eventos": [{ "t": 0.25, "nome": "aceno-1" }]
}
```

- Ossos: `body`, `head`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg` (o rig de 6 ossos).
- Pistas: `rotacao` e `posicao` (esta vira `deslocamentos`, em 1/16 de bloco).
- Easing por chave: `linear`, `step`, `easeIn`, `easeOut`, `easeInOut`.
- `loop` (padrão `true`), `duracao` opcional (derivada da maior chave).
- `eventos` dispararam no `avancar` do tocador (inclusive na emenda do loop; o evento em `t = 0` dispara na primeira reprodução e a cada volta).

API: `lerAnimacao`, `amostrarAnimacao`, `eventosEntre`, `TocadorDeAnimacoes`
(`tocar`/`parar`/`limpar`/`avancar`) e `aplicarQuadroNaPose(pose, quadro, "somar" | "substituir")`.

### `dzbot.cosmetic`

```json
{
  "format": "dzbot.cosmetic", "version": 1, "id": "chapeu", "nome": "Cartola",
  "osso": "head", "offset": [-8, 0, -8], "rotacao": [0, 0, 0], "escala": [1, 1, 1],
  "modelo": "chapeu.bbmodel"
}
```

- `osso`: `head`, `body`, `back`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg` (o host mapeia para o osso real; `back` costuma ser o `Body` com offset).
- `modelo` pode ser um caminho (relativo ao arquivo do cosmético) ou um `.bbmodel` embutido.
- O `.bbmodel` é lido pelo `lerBbmodel` (elementos, UV, texturas por índice, grupos do outliner com rotação).
- As texturas do `.bbmodel` são mantidas como referências (data URI ou caminho): quem carrega é o host, que as passa para a ponte. Vários cosméticos vivem no mesmo osso: cada um é um grupo próprio.

### `dzbot.scene`

```json
{
  "format": "dzbot.scene", "version": 1, "id": "exemplo",
  "camera": { "posicao": [0, 2, 6], "alvo": [0, 1, 0] },
  "paleta": ["minecraft:air", "minecraft:stone", "minecraft:grass_block"],
  "regioes": [
    { "tipo": "camada", "y": 0, "ate": 0, "bloco": 1, "de": [0, 0], "ate2": [6, 6] },
    { "tipo": "caixas", "blocos": [[1, 3, 1, 2]] }
  ]
}
```

O volume resultante usa a ordem `x + z * largura + y * largura * profundidade` (YZX,
a mesma do `.schem`). `malharVolume(volume, quadsDoBloco, opaco?)` devolve a malha
agrupada por textura, já sem as faces internas (culling). Qualquer bloco não-ar
esconde a face do vizinho por padrão.

## Resource pack (itens e blocos do jogo)

`resolverModelo(id, modelos)` resolve a cadeia de `parent` (texturas e `display`
mesclados, elementos do primeiro que os definir), e `resolverTextura` segue a
indireção `#chave`. `lerBlockstate` + `resolverBlockstate` resolvem um estado
(`variants` com a chave mais específica, `multipart` somando todas as partes),
`rotacionarQuads` aplica o giro da variante em torno do centro do bloco.

Itens sem elementos (`builtin/generated`) são sprites 2D: `extrudarTextura(largura,
altura, opaco, profundidade)` extruda a máscara em camadas (frente/costas + laterais
só nas bordas expostas), a ideia do `minecraft-item-renderer` do chaotischer.

Nenhum asset da Mojang entra no pacote: o resource pack é do host, em runtime.

`ponte.texturaDeUrl(url, { flipY })`: as texturas do Minecraft contam o `v` a
partir do topo, então quem usa UV do jogo (bloco, item, armadura) pede
`flipY: false`.

## Painel de authoring (`MotorDeAuthoring`)

`criarMotorDeAuthoring({ three?, pacote?, ponte?, personagem?, carregarTextura?, … })`
é o `MinecraftEngine` com as peças de uma tela de edição:

- `pacote`: um `PacoteDeAssets` (resource pack) para modelos/texturas do jogo.
- `ponte`: a ponte Three (criada do namespace injetado quando omitida).
- `personagem`: `{ setArmor?, setHeldItem?, cena?, osso?(nome), pontoDaMao?(mao) }`
  — o personagem montado, onde as malhas entram e as peças são equipadas
  (`pontoDaMao` devolve a mão no espaço local do osso do braço: o motor não
  conhece o rig, o host é quem o mede).

| método | o que faz |
| --- | --- |
| `obterTextura(referencia, modelo?)` | resolve `#layer0` (precisa do modelo) e carrega do pack, com cache |
| `texturaDoCaminho(caminho)` | carrega uma textura por caminho já completo |
| `equiparArmadura({ head, chest, legs, feet })` | carrega `humanoid/<material>.png` (e `humanoid_leggings` nas pernas) e chama `setArmor` |
| `adicionarItemNaMao(idDoItem, opcoes?)` | resolve modelo + textura; a pose vem do `display` do modelo (`thirdperson_righthand/lefthand`) num pivô na mão (`pontoDaMao` do host), ou `setHeldItem` no item-plano |
| `carregarSchematic(bytes, opcoes?)` | `lerSchematic` + profundidade: troca o volume e malha |
| `malharCena(opcoes?)` | o volume atual → `malharVolume` → `ponte.malhaDaCena` (entra na cena) |
| `pintarBloco(x, y, z, nome)` / `lerBloco(...)` | o editor de grade pinta e lê o volume |

O mapa do rig (ossos, pivôs, caixas, eixos e as mãos) é medido e mora em
`docs/RIG.md` (`node medir-rig.mjs`). O item na mão usa o `display` do modelo e
a **empunhadura** medida: `pontoDeEmpunhadura(id, modelo, máscara)` devolve o
ponto onde a mão pega (base do desenho; centro para arco, escudo, tridente,
maça, vara de pesca, elytra e bundle) e a caixa real do modelo
(`caixaDoModelo`).
| `limparCena(tamanho?)` | esvazia o volume e tira o grupo da cena |
| `salvarCena(id?, camera?)` | o volume atual (e a câmera) em `dzbot.scene` |

O motor já valida ao importar: um arquivo com `format`/`version` errados é
recusado com o código e o campo.

O demo `demo/motor.html` é o painel completo: barra de importação
(`.json`, `.bbmodel`, `.schem`), abas de animações (editor com easings por
chave, tocar/parar/loop/velocidade), cosméticos (upload de `.bbmodel`, osso,
offset/rotação/escala, textura), itens (seletor do pack, mão direita/esquerda),
armaduras (4 espaços), blocos (seletor + pintar na cena) e cena (grade 2D,
importação `.schem`), com o registro de eventos ao lado. O personagem aceita
skin/capa por arquivo ou busca pelo nome do jogador (PlayerDB + a capa da
conta), troca clássico ↔ slim e uma elitra que usa a textura da capa
(as asas do cosmético). A câmera é livre (OrbitControls) e a cena pode ser
enquadrada pela caixa real. Sem os assets do jogo
(`dev-assets/`, fora do git) ele cai em placeholders gerados em código.
`node medir-motor.mjs` mede esse roteiro no Chrome real e falha com qualquer
erro de console.

O conteúdo próprio em `content/` cresceu junto: 20 animações, 7 cosméticos e
3 cenas.

## Extensão

```ts
const motor = criarMinecraftEngine({ three, lerArquivo, base: "/content/" });
motor.registrarLoader("item", ({ conteudo }) => lerItemDoPacote(conteudo));
motor.usarPlugin({ id: "meu-plugin", setup: (m) => { /* … */ } });
await motor.carregarManifesto("manifesto.json");
const animacao = await motor.obter("animacao", "aceno");
```

Os loaders de `animacao`, `cena` e `cosmetico` já vêm registrados. `item` e `bloco`
ficam para o host (eles dependem do resource pack dele).

## Limites conhecidos (honestos)

- O rig tem 6 ossos: cosméticos não animam capa/elitra (não há ossos para elas).
- `uvlock` é aplicado nos giros em Y (os comuns); em X/Z as UVs ficam como vieram.
- A rotação de um GRUPO do Blockbench vira a caixa envolvente girada (fiel para
  ângulos pequenos).
- A textura de um cosmético é do host (o motor não baixa imagem).
- Sem física, rede ou servidor de jogo: o motor desenha, não joga.
