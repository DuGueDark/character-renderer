# Character model attribution

`classic-player.glb` and `slim-player.glb` are adapted from the player models
shipped in Zalith Launcher 2's PetLib:

- [classic-player.glb](https://github.com/ZalithLauncher/ZalithLauncher2/blob/96d726a05d38dfb4d9e3e2811a6d203510c48482/PetLib/rust/src/assets/classic-player.glb)
- [slim-player.glb](https://github.com/ZalithLauncher/ZalithLauncher2/blob/96d726a05d38dfb4d9e3e2811a6d203510c48482/PetLib/rust/src/assets/slim-player.glb)

The files are from PetLib's MIT-licensed Rust crate; the accompanying
`LICENSE` preserves its MIT notice. PetLib's
[third-party notices](https://github.com/ZalithLauncher/ZalithLauncher2/blob/96d726a05d38dfb4d9e3e2811a6d203510c48482/PetLib/rust/THIRD_PARTY_NOTICES.md)
identify [Minecraft-Desktop-Pet](https://github.com/DLmember/Minecraft-Desktop-Pet)
as the rendering-core source. `skinview3d` is cited there as a source for
animation/slim-arm math, not as the source of these GLB files.

DzBot's copies remove the GLB's embedded `images`, `textures`, and material
texture references. Their mesh and animation buffer is unchanged; the site
applies the Minecraft player's skin and cape at runtime. No Zalith rendering
code, launcher UI, or embedded sample skin/cape image is included here.

# Item rendering

`demo/itens.html` renders items with
[block-model-renderer](https://github.com/ewanhowell5195/block-model-renderer)
(MPL-2.0, by Ewan Howell), which the demo loads from the host's own
`node_modules` through an import map. The library is **not** bundled,
vendored or redistributed in this package; `criarRenderizadorDeItens` only
accepts it as an injected dependency. The game assets (textures and models)
are Mojang's and are supplied by the user, never shipped here.

# Animation layers

`src/animation/skinview.ts` ports the animation poses of
[skinview3d](https://github.com/bs-community/skinview3d) (walking, running,
idle, crouch, elytra flying, swimming and waving), rewritten as pure functions
with no Three.js dependency. skinview3d is MIT-licensed:

> MIT License
>
> Copyright (c) 2014-2018 Kent Rasmussen
> Copyright (c) 2017-2022 Haowei Wen, Sean Boult and contributors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
