# Using the Kenney city kit

Vincity reuses exact CC0 art from Kenney's
[Starter Kit City Builder](https://github.com/KenneyNL/Starter-Kit-City-Builder)
and a bounded set of compatible Kenney packs to give the unpublished Nha Trang
v2 curator preview and the normal v3 corridor a compact city-builder look. The
browser uses the admitted model files directly through Babylon.js; it does not
use Godot or copy a sample map, building layout, save system, or camera
implementation from the starter project. Nha Trang's topology is still
produced from the registered OpenStreetMap snapshot.

## Pinned source and licence

The checked-in files come from upstream commit
`4535092b740b378b700efd9df9e27a631815b84a`, tree
`528433a6580c8f48c9a1fcd7ddcae251a6f75c00`, acquired on 2026-08-03. The
upstream README declares the bundled 2D sprites, 3D models, and sounds to be
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). CC0 permits the
required commercial use, modification, redistribution, and offline caching
without attribution. Vincity nevertheless retains the source credit and exact
evidence.

The upstream project code is separately MIT-licensed. Vincity includes no
upstream scripts, scenes, resources, or sample map and has no upstream Godot
runtime dependency. The local `LICENSE.md` is retained as provenance and notice
material, not as the licence for the CC0 models.

The machine-readable
[asset registry](../src/client/public/vendor/kenney/starter-kit-city-builder/asset-registry.json)
pins every included file by relative path, byte size, SHA-256, media type, and
model-local bounds or texture dimensions. The
[third-party notice](../src/client/public/THIRD_PARTY_SOFTWARE_NOTICES.md)
preserves the human-readable source and licence distinction.

### Separately pinned large-building packs

The source registry also admits two art-only expansion packs from Kenney's
official site. They complement the starter's small one-cell buildings; they do
not replace the starter kit or change the eight-metre overview grid.

| Pack                                                                  | Official release and archive                                                                                                        | Checked-in subset                                                             |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | Version 2.1; 4,096,974-byte ZIP; SHA-256 `f8b09b081c2bb88bcc126e2dec1cb40fd0dad7e7e591b6c26aaefe96fb35276b`; 41 GLBs in the archive | Nine detailed wide, tall, and skyscraper GLBs plus their 512×512 colour map   |
| [City Kit (Industrial)](https://kenney.nl/assets/city-kit-industrial) | Version 1.0; 3,805,564-byte ZIP; SHA-256 `99a09ff148056678c0c3b7977ad9dbce55d2f243e06fbfc7c28642accef4dd9e`; 25 GLBs in the archive | Seven broad or irregular factory/warehouse GLBs plus their 512×512 colour map |

Both official pages and the exact retained `LICENSE.txt` files declare CC0
1.0 and explicitly permit commercial use. The archives were acquired on
2026-08-04 from the exact official download URLs in these registries:

- [Commercial registry](../src/client/public/vendor/kenney/city-kit-commercial/asset-registry.json)
- [Industrial registry](../src/client/public/vendor/kenney/city-kit-industrial/asset-registry.json)

The ZIP archives themselves are not committed. The registries record their
exact size and digest, the complete GLB name inventory inspected inside each
archive, and the selected files' source paths, byte hashes, texture dependency,
and accessor bounds. The retained models pass the Khronos glTF validator with
no errors or warnings. FBX, OBJ, sample compositions, screenshots, shortcuts,
alternate palettes, separate detail props, and unselected GLBs are excluded.

The selected Commercial IDs are `commercial-building-i`, `-j`, `-k`, `-l`,
`-m`, `-n`, `-skyscraper-a`, `-skyscraper-c`, and `-skyscraper-e`. The selected
Industrial IDs are `industrial-building-a`, `-b`, `-c`, `-q`, `-r`, `-s`, and
`-t`. Each descriptor records local `+Z` as the frontage direction under the
Kenney model convention. Some towers have finished facades on every side, and
some industrial models are asymmetric, so the runtime still has to rotate and
uniformly scale a chosen model inside the canonical footprint rather than
stretching or treating that orientation as geographic evidence.

Commercial or industrial art selection must be driven by permitted source
semantics or an honest generic fallback. A model cannot infer that a real
building is a hotel, office, factory, warehouse, or skyscraper, and the
canonical source/inferred height remains authoritative even when overview art
uses a taller-looking silhouette.

## Files used by the game

The runtime catalogue verifies twelve isolated registries: Starter Kit City
Builder, City Kit Commercial, City Kit Industrial, City Kit Suburban, City Kit
Roads, Car Kit, Modular Buildings, Retro Urban Kit, Nature Kit, Skyboxes, Cube
Pets, and Mini Characters. Runtime identifiers are qualified as
`namespace:sourceAssetId`; legacy bare Starter IDs are resolved only through
the catalogue's explicit aliases. The complete admitted inventory, source
evidence, and reason for each bounded subset are documented in
[Additional Kenney 3D asset packs](kenney-asset-packs.md).

The shared v2/v3 layout uses complete building models, overview-only Starter
pavement and grass cells, the Starter fountain only for a matching source amenity, Starter tree
clusters for ordinary mapped green space, Nature Kit palms for mapped green
space beside Trần Phú, source-bound Nature Kit beach accents, registered
presentation-only Nature Kit cliffs and rocks beyond the canonical envelope,
and a Roads Kit streetlight as optional roadside dressing. Building semantics
select among small Starter buildings, Suburban
houses, complete Modular samples, Commercial buildings, and explicit
Industrial forms. The selected Skyboxes daylight panorama is a verified,
same-origin Street 3D background and never establishes real weather, time,
visibility, or lighting conditions. Top-down uses the blue-gray clear field.
The Retro Urban assets remain admitted modules; the runtime does not
misrepresent a single wall or roof module as a complete building.

The Car Kit registry admits all 25 complete vehicle GLBs. A deterministic
51-entry cosmetic roster binds 31 `small-vehicle` entries across the five
front-row `kart-*` models and binds 20 `car` entries once across the remaining
complete models. The karts are four-wheel stylized placeholders with static
drivers, not factual bikes or scooters. Traffic actors are non-colliding,
unsaved, and non-authoritative; they neither replace the logical scooter/car/bus
fleet nor claim a real traffic observation.

Actor startup has an explicit fault boundary. The verified Mini Characters
local-player model loads and instantiates first and is required for world
readiness. The drivable sedan and the 25 ambient model templates are optional:
a missing, rejected, or unloadable optional template leaves its own instances
unavailable while the player and every surviving actor remain usable. A valid
startup still verifies all 25 traffic templates and instantiates the complete
51-route roster. There is no generated vehicle fallback.

Kenney's square road tiles remain available to reviewed future presentation
work, but the current renderer does not force Nha Trang's curved and irregular
source centerlines into a fictional square grid. The deterministic procedural
road ribbon preserves the source path, width evidence, junctions, and names
while using the same low-poly visual language. Merely being registered does not
authorize an asset to invent or reshape a geographic feature.

## Geographic and cosmetic responsibilities

| Concern                                                  | Authority                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------- |
| Road geometry and names                                  | Registered OpenStreetMap snapshot and deterministic world build           |
| Building footprints, dimensions, and height evidence     | OSM-first Overture semantic products and versioned inference rules        |
| Beach geometry                                           | Registered OSM `natural=beach` polygon                                    |
| Sea continuation and mountain silhouettes                | Presentation-only scenery; not geographic truth                           |
| Selection, walking, vehicles, and collision              | Vincity semantic/navigation products and release-owned schema-4 collision |
| Compact façades, roofs, trees, and palette in both views | Renderer-only Kenney instances                                            |

Kenney assets have `geographicTruth: false` and `collision: "none"`: the GLBs
do not contain or execute an authoritative collider. Their exact registered
model-local X/Z bounds nevertheless become deterministic inputs to Vincity's
separate schema-4 gameplay proxy after the world builder applies the admitted
sidecar position, yaw, and uniform scale. Native dimensions are upstream grid
units, not metres surveyed in Nha Trang.
The deterministic layout chooses a coherent generic building family, applies
only uniform scaling up to one-and-a-half 8-metre visual grid cells, and fits
each complete model's ground footprint inside one source-derived building
envelope. The
12-metre ceiling applies only to building templates: pavement, greenery, palms,
and street furniture remain on the eight-metre cosmetic grid. This reduces the
false empty inset created by undersized art without moving a building centroid,
road, label, selection envelope, or canonical source boundary. ADR 0003 makes
the remaining genuinely visible inset traversable instead of overloading the
larger source envelope as close-range collision.

V3 performs this fit once in `world-builder` for all 30,307 canonical building
footprints, rather than fitting only the 4,096-feature semantic browser sample.
The build currently emits 30,806 reusable model placements. Thirteen extremely
thin source polygons need a building-only uniform scale below the ordinary
0.35 presentation threshold; the admitted minimum is 0.02. Their stable feature
IDs and the rule `source-sliver-uniform-prefab-reduction-v1` are recorded in the
quality report. The renderer does not widen, discard, or reinterpret those
source envelopes.

A very large low- or mid-rise envelope may arrange compatible complete models
from the same Kenney silhouette family as a bounded horizontal compound: two
components from 900 m², three from
1,800 m², and four from 3,000 m². The polygon fitter may emit fewer when a
component cannot fit. Every component keeps the same canonical feature ID,
uniform scale, and façade axis. Its renderer instance ID also maps to one
release-owned gameplay-solid part without implying a separate real building.
Secondary models may be at most five per cent
wider or deeper than the primary; model-width spacing and a final per-model
polygon fit keep their native ground rectangles from intersecting or leaving
the source envelope. Compatible variation avoids visibly cloning one finished
building across a large parcel. Buildings over 32 metres and every selected
tower or skyscraper model remain one silhouette, preventing a sourced tower
from becoming a fictional tower row. A compound is stylized massing for one
building, not evidence of separate real buildings, ownership, entrances, or
walkable courtyards.

The layout deliberately does not repeat or stack a complete model as floors
because each model already contains a finished slab, façade, and roof.
Canonical source or inferred height remains available in semantic and quality
records; the presentation collision product does not claim a surveyed height.
Tree and
palm placements remain bounded to source-derived green-space polygons; a palm
also requires bounded proximity to the source road named `Trần Phú` or its
English name `Tran Phu`. These placements cannot move a footprint, rename a
road, change building collision, or make a generic façade a representation
of the real building.

The overview uses a 20° perspective lens, 45° yaw, approximately 35°
elevation, the upstream-inspired blue-gray background and ambient light, and
the upstream sun direction. Live shadow maps are disabled because their
camera-dependent projections shimmered on buildings, roads, and sidewalks;
the verified assets retain their authored shading. One cosmetic cell is eight local
metres. The initial 56-cell/448-metre camera radius frames the source-backed
tabletop as a miniature and reduces foreground perspective distortion. A
camera-distance presentation LOD smoothly scales one complete visible city
layout from full size at a 120-metre close focus to 24% at and beyond a
1,000-metre overview radius. The 448-metre home view is approximately 48%.
Road ribbons, buildings, ground pads, vegetation, vehicles, optional reviewed
overlays, and labels share the same forward transform around a fixed downtown
focus. Camera streaming focus and semantic selection apply the inverse
transform before crossing back into canonical local metres. Collision,
navigation, source positions and envelopes, immutable artifacts, and saved
coordinates are never scaled. Street 3D restores the shared city root to unit
scale and the full source-envelope-fitted building scale. The local character
alone uses a 72% renderer-only Street scale so it does not dominate the close
third-person camera; its rule-owned position, collision, movement, and save are
unchanged. The opening focus remains anchored in the densest
source-backed downtown building cluster and moves only partway toward the
nearest sourced Trần Phú segment, keeping the downtown and beachfront edge in
the opening composition. The generated overview ground plane is hidden so the
real Nha Trang roads, source-backed green spaces, and exact model pads read as
a compact island on the blue-gray field. The broad Starter pavement/grass
slabs have a fixed 0.02-metre presentation top, safely below the canonical
0.08-metre asphalt, and are disabled entirely in Street 3D. Street restores
canonical ground coverage while keeping the Kenney buildings, vegetation,
landmarks, and props at their source-aligned transforms. This prevents the
cosmetic tabletop from becoming a coplanar dark road layer. The camera,
lighting, labels, streamed-tile selection, and gameplay controls also change
between views.

## Runtime flow

1. `world-builder` turns the pinned map snapshot into immutable semantic,
   navigation, and tiled render products in EPSG:32649 local metres, fits the
   admitted building presentation, then derives schema-4 gameplay-solid rings
   from those exact registered model bounds and transforms.
2. The v2 curator pack uses the bounded `compact-city-diorama@1.0.0` layout.
   The normal v3 `downtown-corridor-streaming@1.0.0` build additionally emits
   one immutable building-presentation sidecar for each of its 114 render
   tiles. Each sidecar binds canonical feature IDs to deterministic fitted
   Kenney transforms and the exact five admitted building registries.
3. The pure renderer-neutral layout emits presentation descriptors. It does
   not mutate source geometry, semantic facts, navigation, names, or
   provenance. The builder deterministically derives the separate release-owned
   collision proxy from those descriptors as specified by ADR 0003.
4. The adapter first verifies every pinned same-origin registry. V3 then
   verifies the texture dependencies shared by the bounded admitted building
   set and loads the non-building templates emitted by the initial
   renderer-neutral layout; it does not request or parse every building-model
   GLB at initialization. Each asset byte length and SHA-256 is checked before
   Babylon parses it. A GLB may resolve only its declared, verified PNG
   dependencies; an undeclared or external URL fails. Self-contained Nature
   Kit scenery requires no texture fetch. The exact Skyboxes daylight PNG is
   hashed before Babylon decodes it into a non-pickable background layer. The
   layer is enabled only in Street 3D and uses a bounded vertical crop and
   offset to keep its cloud band high above the street horizon; Top-down uses
   the blue-gray clear field so the panorama's lower hemisphere cannot appear
   beneath the city. A failed sky check leaves the verified city usable with
   that fallback.
5. V3 fetches and hashes only the sidecars attached to resident render tiles.
   A sidecar's first reference to a building asset requests, verifies, and
   parses that model template; later references reuse the cached template.
   Overlapping sidecar preparations pass through one serialized,
   deduplicating template-load barrier, so a shared model is not fetched or
   parsed twice. Stable instance IDs and reference counts likewise prevent a
   boundary-crossing building from being duplicated while adjacent tiles
   overlap, and final tile eviction disposes its instances. The instances are
   not pickable and do not use Babylon mesh collision; the independently built
   schema-4 rings carry the matching gameplay result. Source-backed labels
   remain active.
6. After every placement for a resident v3 tile has been verified and
   instantiated, only that tile's superseded procedural building materials are
   hidden. Roads, trees, street furniture, labels, collision, and navigation
   remain immutable release products. Missing, malformed, mismatched, or
   unloadable presentation data rejects the candidate v3 tile so a prior
   resident tile can remain; failure for any tile in the required bounded
   startup set fails world readiness rather than exposing a larger shell with
   smaller collision.
   Before a schema-4 walking or vehicle translation, the actor's collision
   radius plus one maximum fixed step must be covered by resident tile cores.
   Missing edge and corner tiles are prioritized while translation waits; held
   input and point-run resume after they become resident. The bounded v2
   curator layout keeps its
   existing all-at-once replacement behavior.
   Close overview also hides the broad procedural ground to expose the tabletop
   edge; Street 3D restores that ground and disables the broad pavement/grass
   cells so traversal never opens onto the clear-color void or renders
   coplanar road surfaces. Other exact Kenney instances remain enabled in both
   modes. The v3 path never admits a partial cosmetic replacement.

Built preview and production service workers discover the pack registries
rather than keeping a second hard-coded asset list. Every registered asset,
registry, retained licence, and source-evidence file is integrity checked at
build time and included in the bounded application-shell cache. New admitted
pack directories are covered automatically; unsafe paths, missing files,
digest mismatches, or the 16 MiB/1,024-file aggregate ceiling fail the build.

For diagnostics, the world canvas exposes
`data-kenney-city-kit-state="ready"`, `"error"`, or `"unavailable"`, together
with `data-kenney-city-kit-mode="overview"` or `"street"`, the pinned commit,
`data-kenney-visual-grid-cell-m="8"`, and current template and instance counts.
The renderer-neutral miniature diagnostics expose the active and target shared
layout scale in `data-overview-presentation-scale` and
`data-overview-presentation-target-scale`, with
`data-overview-presentation-lod="camera-distance-layout"`.
Street presentation diagnostics also expose `data-player-presentation-scale`,
`data-shadow-motion-state="disabled"`, and the camera-specific
`data-kenney-sky-visibility` value. V3 additionally exposes the resident
streamed building instance and feature counts, presentation error count, and
`data-kenney-building-replacement-mode="streamed-per-tile"`.
Actor diagnostics expose the required-player state separately in
`data-kenney-player-state`. `data-kenney-actor-state` is `"ready"` for a
complete set or `"degraded"` when only optional actors failed. Traffic reports
its own state plus requested, resident, failed-instance, and failed-model
counts. The drivable sedan has an independent state, and
`data-kenney-optional-actor-failure-count` records the bounded optional failure
total. A required-player failure sets the player/actor state to `"error"` and
rejects world startup.

## Run it locally

Vincity requires Node.js 24 and npm 11. The assets are checked in, so no Godot
installation, asset-site account, API key, or additional download is required.

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. Development and production both select the
unpublished v3 downtown-corridor preview and should show the Kenney overview.
World query values are ignored and cannot reactivate v1 or select the separately
pinned v2 curator-review world. Switching to **Street 3D** keeps the same
verified Kenney buildings, vegetation, and cosmetic props
while using street movement, collision, labels, and tile streaming. Live
Vite development also unregisters an older Vincity service worker and clears
only its shell/runtime caches; this prevents an earlier build from making new
source code appear unchanged. Verified registry and asset requests also
revalidate browser-cached responses before their size and SHA-256 checks, so a
changed built-in asset cannot remain silently stuck behind an older HTTP-cache
entry. Built preview, production, and offline behavior continue to use the
service worker normally.

Useful repository commands are:

```bash
npm run world:build:development
npm run build:client:development
npm run test
npm run check
npm run test:e2e
```

`npm run world:build:development` rebuilds the single current v3 local pack and
copies the checked-in public asset directory into its generated static root.
The normal production build uses the same v3 release identity; seeing the kit
locally does not promote or publish a `WorldRelease`.

## Admit another asset safely

Do not drop an unreviewed file into the vendor directory or load a remote model
URL. A new asset or upstream revision needs one coherent admission change:

1. Confirm the exact source grants commercial use, modification,
   redistribution, and offline caching. Pin a commit, release, archive digest,
   and acquisition date; public availability alone is insufficient.
2. Copy only the minimum model, texture, and licence evidence. Exclude Godot
   code, scenes, sample maps, executables, symlinks, remote URLs, and unrelated
   pack contents.
3. Inspect the GLB and every external resource. Record exact bytes, SHA-256,
   media type, local bounds, dependencies, intended archetype, and licence in
   the pack's `asset-registry.json`. Keep `geographicTruth: false` and
   `collision: "none"` for the GLB itself. If a model participates in v3
   building presentation, verify that its exact registered X/Z bounds also pass
   the deterministic schema-4 proxy tests.
4. Add an exact runtime descriptor only when the layout actually needs the
   asset. Update its native bounds and deterministic placement rule without
   stretching it non-uniformly or moving canonical geography. A surface,
   landmark, or road-like asset also needs source-semantic eligibility; the
   asset's appearance is not evidence that the feature exists.
5. Extend the registry, loader, layout, and visual tests together. Run the unit,
   full quality, and browser suites above, inspect representative desktop and
   mobile views, and retain the notice in offline/static packaging.

Never replace bytes under an already published identity. A changed file,
licence, source revision, transform, or placement recipe requires new
content-addressed evidence and, when it affects a release, a new immutable
release plus review.

## Current limitations

- This is a miniature overview treatment, not a matching reconstruction of
  real façades, roofs, storefronts, trees, or interiors.
- Generic Kenney templates and bounded compounds cannot match every irregular
  footprint, height, or real façade. Sparse source building coverage remains
  visibly sparse rather than being filled with invented canonical structures.
- Only source-derived green spaces receive trees. Nature Kit palms additionally
  require proximity to the mapped Trần Phú corridor, and beach accents must fit
  inside a source-backed beach polygon; neither rule claims a surveyed object.
- Registered Nature Kit cliffs and tall rocks replace generated mountain cones,
  but remain presentation-only context outside the canonical envelope. They are
  not evidence of Nha Trang elevation or terrain.
- Square road tiles cannot preserve every Nha Trang curve or junction, so they
  are not used as road geometry in this slice. The Roads Kit streetlight is
  cosmetic, and canonical procedural road ribbons remain authoritative.
- Retro Urban models are modular parts and are not treated as complete
  buildings. The Isometric Tiles Buildings pack is 2D and is intentionally not
  loaded into the Babylon 3D world.
- The Kenney layer is shared by close overview and Street 3D. Collision remains
  an independent immutable Vincity product derived offline from pinned bounds
  and admitted transforms, never from runtime Babylon mesh inspection.
  Navigation, vehicles, road geometry, labels, and curator-only asset review
  remain independent world products.
- The daylight dome is fixed stylized art, not a live weather or time-of-day
  system and not evidence of actual Nha Trang conditions.
- Source data can omit heights, levels, roofs, and use. Documented inference
  remains an estimate even when the cosmetic result looks plausible.
- V2 remains an unpublished curator preview and v3 remains a planned local
  corridor build. Both still need their applicable geographic, traversal,
  performance, accessibility, and visual review before promotion.
