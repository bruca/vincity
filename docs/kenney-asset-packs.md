# Additional Kenney 3D asset packs

Vincity vendors small, exact subsets from nine additional Kenney packs for a
same-origin cosmetic catalogue. All were checked on 2026-08-04. Their official
pages and exact archive `License.txt` files declare Creative Commons CC0, which
permits commercial use, modification, redistribution, and offline caching.
Credit is not required, but Vincity retains it and the original licence bytes.

These assets are presentation only. They cannot move or reshape canonical Nha
Trang roads or footprints, create a tree or place observation, set collision or
navigation, supply a real façade, or imply a tenant or endorsement. Runtime
selection must remain deterministic and eligible only from source-derived
semantics.

## Verified sources

The public-page file count is not assumed to equal the number of GLBs in the
download archive. Both observations are retained because several current packs
do not match.

| Pack                                                              | Official page release / files | Downloaded archive GLBs | Exact archive SHA-256                                              | Admitted runtime subset |
| ----------------------------------------------------------------- | ----------------------------: | ----------------------: | ------------------------------------------------------------------ | ----------------------: |
| [City Kit (Suburban)](https://kenney.nl/assets/city-kit-suburban) |                      2.0 / 40 |                      40 | `5869c35cf30b1c87bdb2d197b6d325eebadd2ef08ea27f04797e8e08d77a9a39` |      6 GLBs + 1 texture |
| [City Kit (Roads)](https://kenney.nl/assets/city-kit-roads)       |                      2.0 / 70 |                      72 | `2c1644a293a85d98837ef788b0cbc4b9d53dffb1280fbe9a4f927b644aaba4b0` |      8 GLBs + 1 texture |
| [Car Kit](https://kenney.nl/assets/car-kit)                       |                      3.1 / 45 |                      50 | `fac7dacac5c7874348cf19729af3ef205f3d366493edaf0a827d93f4fdf3d0c4` |     25 GLBs + 1 texture |
| [Modular Buildings](https://kenney.nl/assets/modular-buildings)   |                     2.1 / 100 |                     108 | `47e1614686b4c0fe55190e88b22ff2b8b10935edf61f37f478a9b6a99477edc6` |      7 GLBs + 1 texture |
| [Retro Urban Kit](https://kenney.nl/assets/retro-urban-kit)       |                     2.0 / 120 |                     124 | `19201cbcb0d90080dfc33b54f5b4be2089de927c2a23274180798e7166d6b6ca` |   14 GLBs + 11 textures |
| [Nature Kit](https://kenney.nl/assets/nature-kit)                 |                     1.0 / 330 |                     329 | `fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d` |  10 self-contained GLBs |
| [Skyboxes](https://kenney.nl/assets/skyboxes)                     |                       1.0 / 5 |                       0 | `ff339713105fe1b777ecafa0b66094e8fb1431cfcf88df761b9ad015aadf4028` |      1 daylight texture |
| [Cube Pets](https://kenney.nl/assets/cube-pets)                   |                      2.0 / 24 |                      24 | `b3bdc99a2ec92c687b875718c5d01e9231d2711ed0e2845f295b474bb42a1283` |      2 GLBs + 1 texture |
| [Mini Characters](https://kenney.nl/assets/mini-characters)       |                      1.0 / 25 |                      26 | `9e1d48e6d7b8479ebbe84df71eb5bd8e1b3f0da546dea641890dccc8a02d0999` |      2 GLBs + 1 texture |

The Nature Kit page currently says version 1.0, while the exact archive's
licence says `Nature Kit (2.1)` and its page/archive counts differ by one. The
registry records this mismatch instead of inventing a resolution. The pinned
archive URL, byte size, digest, licence digest, and both version observations
make the admitted source reproducible.

Each separate public root contains:

- exact upstream `LICENSE.txt` bytes;
- `UPSTREAM_README.md`, clearly identified as a Vincity source record;
- `asset-registry.json` with archive evidence and per-file SHA-256, byte size,
  dependencies, semantic role, and model-local bounds; and
- only the selected GLBs and textures they actually reference.

The archives, alternate FBX/OBJ/STL/DAE formats, previews, web shortcuts, and
unselected models are intentionally not checked in.

## Admitted models

### City Kit (Suburban)

`building-type-a`, `building-type-e`, `building-type-h`, `building-type-l`,
`building-type-q`, and `building-type-u` provide low-rise, two-storey,
flat-roof, carport, and larger detached residential silhouettes. They share the
pack's exact `colormap.png`.

Registry:
[`city-kit-suburban/asset-registry.json`](../src/client/public/vendor/kenney/city-kit-suburban/asset-registry.json)

### City Kit (Roads)

`road-straight`, `road-bend`, `road-bend-square`, `road-intersection`,
`road-crossroad`, `road-split`, `road-crossing`, and `light-curved` cover the
smallest useful set of straight/bend/junction/crossing style tiles and one
streetlight. They remain fixed-grid cosmetic templates and must never replace
the source-derived road network. In particular, a round-looking asset is not
permission to change an intersection into a roundabout.

Registry:
[`city-kit-roads/asset-registry.json`](../src/client/public/vendor/kenney/city-kit-roads/asset-registry.json)

### Car Kit

All 25 complete vehicle GLBs are admitted: 17 road/service/commercial models,
five `kart-*` models with static drivers, and three tractors. The other 25 GLBs
in the archive are boxes, cones, debris, and separate wheel components and are
not complete traffic actors. The `sedan` remains the local drivable-car
presentation; a deterministic 51-entry ambient roster cycles every complete
model once and repeats the five front-row karts to produce 31 stylized
`small-vehicle` entries and 20 cars.

The front-row models are four-wheel go-karts, not bikes, scooters, mopeds, or
motorcycles, and the archive has no bus. They are therefore explicit small-
vehicle placeholders rather than evidence of Nha Trang traffic. Every ambient
actor remains non-authoritative, non-colliding, and unsaved; gameplay profiles,
collision, save identity, and entry rules remain separate.

Registry:
[`car-kit/asset-registry.json`](../src/client/public/vendor/kenney/car-kit/asset-registry.json)

### Modular Buildings

`building-sample-house-a`, `building-sample-house-b`,
`building-sample-house-c`, and `building-sample-tower-a` through
`building-sample-tower-d` are the pack's seven complete sample buildings. They
give the runtime coherent low-rise and tower templates without requiring it to
assemble every wall and roof piece. They share the exact pack colour map.

Registry:
[`modular-buildings/asset-registry.json`](../src/client/public/vendor/kenney/modular-buildings/asset-registry.json)

### Retro Urban Kit

The admitted `wall-a*` and `wall-b*` solid, door, window, wide-opening, open-bay,
and detailed-roof modules provide two generic apartment/storefront material
families. `balcony-type-a` and `detail-awning-wide` add optional façade detail.
Only the eleven textures referenced by these fourteen models are present.

Registry:
[`retro-urban-kit/asset-registry.json`](../src/client/public/vendor/kenney/retro-urban-kit/asset-registry.json)

### Nature Kit

The ten admitted source IDs and exact scene-space bounds are:

| Model                   | Presentation eligibility           | Minimum XYZ                                         | Maximum XYZ                                     |
| ----------------------- | ---------------------------------- | --------------------------------------------------- | ----------------------------------------------- |
| `platform_beach`        | source-backed beach accent         | `[-0.445000023, -0.05, -0.3539196]`                 | `[0.4481971, 0.0324999958, 0.369999975]`        |
| `rock_largeA`           | source-backed coastal rock         | `[-0.392453343, -0.050000000000000294, -0.5077307]` | `[0.392453343, 0.20977596600000004, 0.5077307]` |
| `rock_largeB`           | source-backed coastal rock         | `[-0.383357555, -0.05000000000000059, -0.5077307]`  | `[0.383357555, 0.38025400000000004, 0.5077307]` |
| `cliff_blockSlope_rock` | presentation-only mountain context | `[-0.599999964, -0.050000005021570273, -0.5]`       | `[0.6, 0.95, 0.5]`                              |
| `cliff_large_rock`      | presentation-only mountain context | `[-0.5, -0.05, 0.0814999938]`                       | `[0.5, 0.95, 0.5]`                              |
| `cliff_top_rock`        | presentation-only mountain context | `[-0.5, -0.05000000000000018, 0.231499985]`         | `[0.5, 0.95, 0.5]`                              |
| `rock_tallA`            | presentation-only mountain context | `[-0.491534442, -0.05, -0.3416054]`                 | `[0.491534442, 0.9459259, 0.3416054]`           |
| `rock_tallB`            | presentation-only mountain context | `[-0.382394224, -0.050000000000000544, -0.3850187]` | `[0.382394224, 0.8337796, 0.3850187]`           |
| `tree_palmShort`        | source-backed coastal palm, short  | `[-0.5171644, -0.05, -0.514597654]`                 | `[0.517164767, 1.00623186, 0.5197315]`          |
| `tree_palmTall`         | source-backed coastal palm, tall   | `[-0.5171644, -0.05, -0.514597654]`                 | `[0.517164767, 1.305659, 0.5197315]`            |

The approximately `-0.05` ground offsets come from the upstream scene-node
transforms and are included in the validated bounds. All ten GLBs contain
embedded material data and no images, external buffers, or texture dependency.
Palms, the beach platform, and coastal rocks are eligible only inside
source-backed coastal, beach, or green-space features such as reviewed Trần
Phú corridor dressing. Cliff and tall-rock instances form a bounded miniature
backdrop beyond the canonical release envelope. They remain non-pickable,
non-colliding, and `geographicTruth: false`; they do not assert real terrain.

All ten upstream GLBs incorrectly make scene node 1 a root while it is also a
child of node 0. The deterministic
`kenney-scene-root-normalization-v1` recipe changes only `scene.nodes` from
`[1]` to `[0]`, without changing file length, geometry, materials, or the
transformed bounds above. The registry retains each original archive hash and
the resulting runtime hash; the normalized files have zero Khronos validator
errors, warnings, or hints.

Registry:
[`nature-kit/asset-registry.json`](../src/client/public/vendor/kenney/nature-kit/asset-registry.json)

### Skyboxes

The admitted `skybox-day.png` is the pack's original 4096×2048 indexed PNG,
SHA-256 `b7d98fe95157e74b3899a1dd468a1e478005bcd1f668b29b5b42a48cb5358fa2`.
Babylon displays it as a non-pickable, infinite-distance equirectangular dome
in both Top-down and Street 3D. It contributes no image-based lighting,
collision, navigation, weather, time, visibility, or geographic facts. The
other four archive panoramas, preview and sample images, and shortcuts are not
retained.

Registry:
[`skyboxes/asset-registry.json`](../src/client/public/vendor/kenney/skyboxes/asset-registry.json)

### Cube Pets

The admitted animated dog and cat remain available as quarantined cosmetic
templates, but the current preview does not instantiate them or attach pet
followers to the player. They do not establish a real animal observation,
ownership, collision, or shared-world authority.

Registry:
[`cube-pets/asset-registry.json`](../src/client/public/vendor/kenney/cube-pets/asset-registry.json)

### Mini Characters

Two animated character variants are admitted as cosmetic local-player
templates. The official page reports 25 files while the downloaded archive
contains 26 GLBs; the registry records the mismatch. These models do not
establish identity, consent, collision, inventory, or shared-world authority.
The current local preview uses `characters:variant-b` for the single saved
walking pose. A bottom-right “You” locator focuses the model in Top-down; no
floating text marker is rendered over the model. It is hidden while the player
occupies a vehicle; that presentation rule does not alter the player checkpoint.

Registry:
[`mini-characters/asset-registry.json`](../src/client/public/vendor/kenney/mini-characters/asset-registry.json)

## Evaluated but not admitted

[Isometric Tiles Buildings](https://kenney.nl/assets/isometric-tiles-buildings)
is CC0 version 1.0 with 128 files, but its official category is **2D / Isometric
Tiles**. It is not a source of GLB geometry and is therefore not vendored into
the Babylon 3D runtime. Reconsidering it for a separate 2D UI or distant-map
adapter would require its own exact archive and asset registry.

## Validation

`test/kenneyAdditionalPackRegistry.test.js` fails if an admitted byte changes,
an undeclared file appears, a dependency escapes its pack, a GLB references an
unregistered image or external buffer, source evidence changes, or registered
bounds differ from the transformed glTF scene. It also fixes each selected
subset and exact source archive; the browser fetches only models required by
the active scene.
