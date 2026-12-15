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
