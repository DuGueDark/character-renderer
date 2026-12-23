# Rig medido

Gerado por `node medir-rig.mjs` (Chrome real, GLB `assets/classic-player.glb`).

## Ossos

| osso | pai | pivô (mundo) | eixos locais no mundo (x · y · z) | malhas | caixa das malhas (mundo) |
| --- | --- | --- | --- | --- | --- |
| `Body` | `Orbit` | 0, 0.75, 0 | (-1, 0, 0) · (0, 1, -0.01) · (0, -0.01, -1) | 2 | -0.266, 0.733, -0.149 → 0.266, 1.517, 0.141 |
| `Head` | `Body` | 0, 1.5, -0.008 | (-1, 0, 0) · (0, 1, 0) · (0, 0, -1) | 2 | -0.281, 1.468, -0.289 → 0.281, 2.032, 0.274 |
| `Right_Arm` | `Body` | -0.312, 1.375, -0.007 | (-0.99, -0.1, 0.02) · (-0.11, 0.98, -0.17) · (0, -0.17, -0.98) | 2 | -0.53, 0.702, -0.171 → -0.167, 1.545, 0.247 |
| `Left_Arm` | `Body` | 0.313, 1.375, -0.007 | (-0.99, 0.1, 0.02) · (0.11, 0.98, 0.17) · (0, 0.17, -0.98) | 2 | 0.167, 0.702, -0.26 → 0.53, 1.545, 0.158 |
| `Right_Leg` | `Orbit` | -0.119, 0.75, 0 | (-1, 0, 0.01) · (0, 0.98, 0.17) · (0, 0.17, -0.98) | 2 | -0.264, -0.029, -0.272 → 0.023, 0.79, 0.142 |
| `Left_Leg` | `Orbit` | 0.119, 0.75, 0 | (-1, -0.01, 0) · (0, 0.98, -0.17) · (0, -0.17, -0.98) | 2 | -0.023, -0.029, -0.142 → 0.264, 0.791, 0.272 |

## Mãos (no espaço local do osso do braço)

| mão | osso | ponto local |
| --- | --- | --- |
| direita | `Right_Arm` | 0.101, -0.613, 0.065 |
| esquerda | `Left_Arm` | -0.101, -0.613, -0.065 |

## Convenção dos eixos

O frame dos ossos é ESPELHADO em relação ao mundo: local **+x = mundo −x** e
local **+z = mundo −z** (o +y continua para cima). Uma rotação positiva em x
no osso gira no sentido oposto ao do mundo.

## Mapeamento dos nomes

### Animação e cosméticos → GLB

| osso do arquivo | osso do GLB |
| --- | --- |
| `body` | `Body` |
| `back` (cosmético) | `Body` |
| `head` | `Head` |
| `leftArm` | `Left_Arm` |
| `rightArm` | `Right_Arm` |
| `leftLeg` | `Left_Leg` |
| `rightLeg` | `Right_Leg` |

### Armadura → partes

| espaço | partes do GLB |
| --- | --- |
| `head` | `Head` |
| `chest` | `Body` + os dois braços |
| `legs` | `Body` + as duas pernas (as calças têm pixels no tronco) |
| `feet` | as duas pernas |

### Item na mão

| mão | osso | contexto do `display` |
| --- | --- | --- |
| direita | `Right_Arm` | `thirdperson_righthand` |
| esquerda | `Left_Arm` | `thirdperson_lefthand` |

A mão segura a **empunhadura** medida do modelo (base do desenho por padrão;
centro para arco, escudo, tridente, maça, vara de pesca, elytra e bundle). O
ponto é o fim do braço (a caixa do osso), convertido para o espaço local.

## O que isso implica

- **As pernas são IRMÃS do `Body`** (pai `Orbit`): girar o tronco NÃO move as
  pernas. Toda pose que deita ou senta precisa mexer nos dois.
- Os pivôs são articulações (pescoço, ombro, quadril), não o centro da caixa:
  um offset de cosmético é relativo à articulação.
- A caixa das malhas é do membro (armadura inclusa quando equipada).

