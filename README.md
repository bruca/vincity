# Vincity

Vincity is an open-world browser game set in a recognizable, data-informed version of Nha Trang, Vietnam. The long-term goal is a multiplayer city where players can walk, ride, drive, claim virtual sites, and construct businesses. The first deliverable is intentionally smaller: a local-first downtown exploration slice that is useful before any server exists.

The repository is in pre-alpha. It includes a Babylon.js 3D game-world shell, source-backed Vietnamese labels, deterministic walking and a parked scooter/car/bus fleet, an animated local character, cosmetic road traffic, remappable keyboard/touch controls, a verified offline pack, and a finite world builder. Two pinned OpenStreetMap inputs produce content-addressed semantic, collision, road-graph, and tiled GLB products: the retired downtown v1 and the current, unpublished 0.386 km² downtown+northwest v2 with 65 source-derived building footprints. The active art direction maps those source metrics to deterministic compact low-poly city-builder archetypes while keeping provenance in immutable world artifacts and validation reports. Player photo upload, photo-to-building generation, and the normal-play building-information drawer are retired; the compatibility API fails closed. The next data milestone compares a pinned Overture Buildings bbox for coverage and moves repeatable expansion acquisition to date-pinned Geofabrik extracts. V2 is the sole runnable and packaged preview but cannot become a published world release until its geographic, visual, traversal, and migration gates pass.

## First vertical slice

The first world release covers a fixed area of at most 2 km² around the central Trần Phú beachfront and downtown corridor. It will provide:

- top-down and street-level Babylon.js cameras over the same generated 3D pack;
- named roads, coastline, parks, source-metric compact building mockups, vegetation, and tourist/place anchors from permitted sources;
- an avatar that can walk and operate a locally checkpointed generated mock fleet containing a scooter, compact car, and city bus;
- buildable parcels and generic placeholders for cafés, hotels, and vehicle shops;
- an explicit offline Solo Realm using a bounded `localStorage` save, Cache Storage for a requested world pack, and IndexedDB for pack metadata before the broader save moves there; and
- a small server-authoritative Shared Realm after the solo slice is stable.

This is a reconstruction from licensed geospatial data and original game assets. It is not a copy of Google Maps, Street View, Google business listings, or Google 3D imagery.

## Product principles

- **Local first:** loss of the API must not make the solo game unusable. Solo and shared economies remain separate.
- **Vietnamese first:** canonical content is UTF-8 Vietnamese (`vi-VN`) with English fallback where available.
- **Source aware:** every imported map feature has provenance, licence information, observation time, and confidence.
- **Constrained generation:** procedural and AI tools may propose generic art inside verified geographic envelopes, but only reviewed, content-addressed candidates enter a world release.
- **Versioned worlds:** the geographic base is immutable within a release; player construction is stored separately.
- **Functional core:** game decisions are plain JavaScript functions over immutable data. Rendering, storage, clocks, randomness, and networking are adapters.
- **Small operational footprint:** one batch world builder, one core API, and one realtime zone server are the initial backend workloads.
- **Free local core:** building, testing, generating the preview world, and Solo Realm play require no paid API or hosted service; adopted dependencies must pass the free/open-source license gate.
- **Honest realism:** missing source details use visible, documented defaults. Exact storefronts or landmarks require suitable source material and rights.

## System shape

```text
                         immutable assets
world-builder  --------------------------------> object storage / CDN
                                                        |
                                                        v
browser PWA ---- HTTP commands and sync ----> core-api ----> PostgreSQL/PostGIS
    |
    +------ realtime inputs and snapshots ----> zone-server
    |
    +------ Solo Realm state ---> bounded localStorage / IndexedDB
```

The runtime has three distinct data layers:

1. `WorldRelease`: immutable roads, parcels, place anchors, render tiles, collision, and navigation data.
2. `WorldInstance`: durable player state, claims, construction, inventory, and vehicles.
3. `ZoneSession`: transient movement and nearby presence, with periodic durable checkpoints.

The web shell and world assets are static CDN content and are not counted as backend workloads.

## Current repository layout

```text
src/client/               browser shell, Babylon world view, and persistence adapter
src/engine/               deterministic engine and trusted module contracts
src/game/                 Solo Realm rules
src/server/               prototype HTTP API and static server
src/world/                release contracts, batch builder, and asset-candidate contracts
scripts/                  build, development, and workflow validation
test/                     unit, contract, and browser tests
.agents/skills/           repository-specific AI working guides
docs/                     product and engineering contracts
```

The target workload/package extraction is described in [Architecture](docs/architecture.md). It should occur incrementally as the world builder, durable API, and zone server become real boundaries.

## Run the foundation

Vincity currently requires Node.js 24 and npm 11.

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. Development rebuilds the single current v2 pack and an optimized browser bundle, then starts the browser app on port 3000 and the prototype API on port 3001. This keeps the normal play path from waiting on hundreds of cold Babylon development-module requests. Renderer developers who specifically need hot-module replacement can use `npm run dev:hot`; that direct-module path has a substantially slower cold first load. URL parameters cannot reactivate the retired v1 runtime. Production packaging and no-argument world builds also use v2. A retired v1 Solo save is migrated explicitly: the view mode is retained, while release-bound position, vehicles, and claims are reset before play resumes on foot. The 3D geography and textures load from verified, same-origin game assets and do not require a map-tile provider. The v2 presentation uses source-driven footprints and heights with a compact flat-colour low-poly treatment, a verified CC0 Kenney daylight sky cropped high above the horizon, a narrow miniature-style overview lens, and no dynamic building shadows; it does not claim exact real-world façades or live weather conditions. During verified model loading the canvas stays hidden behind a clear miniature-city loading state, so procedural fallback shells are never presented as the finished v2 city. Close overview loads the render tiles intersecting the current view, while street mode keeps the containing tile and one neighbor ring ready. In **Top-down**, use `W`/`S` to move, hold `Shift` with `W` to sprint, and use `A`/`D` to turn; tap/click unoccupied walkable ground to run there through deterministic road-graph waypoints, drag or swipe with one pointer to pan, scroll or pinch around the pointer midpoint to zoom, and double-click/double-tap a location to focus it. The compact bottom-right character tile returns to Top-down, centers the character, and zooms close; the adjacent square switches to the other camera mode. The imported animated character follows the saved walking pose without a floating name label or attached pet followers. Moving road cars are local cosmetics rather than authoritative simulation. In **Street 3D**, the same movement keys move or accelerate/brake and reverse, a tap/click on open ground also runs there, pointer drag turns, `E` or the touch enter/exit action uses the nearest eligible parked vehicle, and `R` resets. Exit is allowed only after the active vehicle has stopped. The compact car is the fastest preview archetype, and the city bus is constrained to wider roads. The compact car uses the verified Kenney Car Kit sedan while keeping the existing gameplay rules; the scooter and bus still use generated mock visuals. These vehicles are not a claim about real vehicles or a functioning public-transit service. Touch-capable devices expose movement actions in both views plus street enter/exit actions. Place labels are visual map references rather than building-information controls; ordinary canvas clicks remain dedicated to navigation and camera interaction. The in-game control dialog can remap each primary keyboard action; sprint remains a held Shift modifier so existing saved remaps stay compatible.

Useful checks:

```bash
npm run check
npm run test:e2e
npm run build
npm run world:build
npm run world:build:development
npm run foundry:run
```

The no-argument world commands target `nha-trang-core-v2` over WGS84 bounds
`[109.1927, 12.239, 109.199, 12.2441]`. The equivalent explicit command is:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

This stages `nha-trang-core-v2` / `nha-trang-downtown-northwest-preview` as an
unpublished build result; `npm run world:build:development` assembles that
single pack for the local browser. Neither command publishes a release. The exact
source snapshot, Overpass query, checksum, acquisition record, registry, and
seeded job are checked in below `data/world/nha-trang-core-v2/`.
The recorded build emits 65 building envelopes, 91 road features, 157 place
anchors, 12 distinct sourced road names, and 24 independent `street-lod0`
tiles. All 25 GLBs, including the compatibility monolith, pass the pinned glTF
validator with no errors or warnings. Determinism tests rebuild the same
manifest and artifact hashes from identical registered inputs; the preview
nevertheless remains non-publishable.

`npm run world:build` is the base-only finite background job used by production packaging and Pages. It verifies the registered source checksum, normalizes WGS84 source features, projects gameplay geometry into UTM 49N, creates a compatibility whole-pack GLB, core-clipped `street-lod0` GLBs for each 128 m tile, collision and semantic documents, a connected access-aware road graph, safe walking and deterministic scooter/car/bus fleet spawns, a deterministic fixed-grid tile/portal index, and quality/provenance reports, then stages only the base manifest closure under `data/generated/public/worlds/`. It does not generate, reference, or ship an unapproved candidate. The index binds each render product to a content-addressed manifest artifact and records core/buffer membership, remaining LOD metadata, seams, and cross-boundary pedestrian portals. The browser renders the independent tiles; the compatibility GLB is not drawn at the same time. Collision and navigation still load as whole-pack previews, and the portals are not a pedestrian navmesh or lane-level vehicle graph. For the equivalent isolated container job, run `docker compose --profile world-build run --rm world-builder`.

Building data is acquired offline, never from the running game. Small pilot
fixtures use bounded Overpass queries. The production expansion design uses a
date-pinned Geofabrik Vietnam extract for OSM roads, names, places, and
semantics, plus an exact pinned Overture Buildings bbox audit for missing
footprints/parts. Overture is admitted only if its per-feature sources,
conflicts, confidence, stable IDs, and ODbL obligations survive deterministic
normalization. Kenney city-kit assets are CC0 and eligible for cosmetic details,
but stock square buildings cannot replace or distort canonical Nha Trang
footprints. The unpublished v2 overview now loads the exact pinned Kenney
building and tree GLBs as verified, non-pickable cosmetic instances on an
explicit 8-metre visual grid, with the upstream 20° lens, 30-cell framing,
environment colours, and lighting. Source-derived geometry continues to own
metrics, labels, selection, and collision. Street mode deliberately restores
the canonical procedural shells.
See [Using the Kenney city kit](docs/kenney-city-kit.md) for the files, runtime
boundary, local commands, licence record, and asset-admission workflow, and
[Data sources and licensing](docs/data-sources.md) for the geographic policy.

`npm run foundry:run` remains an optional offline, non-media technical sample
inside `world-builder`; it is not used to recreate buildings and no model,
checkpoint, or hosted service is required by the game. Player-facing creator
media intake is retired.

`npm run world:build:development` adds one deterministic original GLB façade candidate for local in-game inspection and writes the complete development closure below `data/generated/development/public/worlds/`. `npm run dev`, `npm run build:client:development`, and Playwright opt into that separate root explicitly. Its manifest and catalogue say development-only, review pending, and not-published; no human approval is implied. The normal `npm run build`, `npm run build:client`, CI quality gate, container image, and Pages artifact remain base-only. `npm run world:stage:reviewed-visual -- <attestation.json>` has no default attestation and fails unless an Ed25519 signature from the checked trusted-curator registry binds the exact candidate, validation, provenance, input-rights, and output-licence hashes to a distinct rebuilt release. The checked registry initially trusts nobody. Even after a curator is deliberately admitted, the command writes only to an isolated staging directory; it never overwrites the browser's public manifest or publishes a live release. See [the signed visual review contract](docs/visual-review.md).

Historical street-imagery and curator-preview commands remain private developer
evidence only. They are not part of the supported roadmap, normal client, or
release input.

Install Playwright's Chromium dependency before the browser suite when the environment does not already provide it. `npm run check` is the required formatting, lint, skill/workflow validation, coverage, and build gate.

The current fallback stores one schema-versioned Solo Realm record of at most 256,000 bytes in `localStorage`, matching the foundation requirement. Solo state version 2 checkpoints the bounded local vehicle fleet; valid version-1 scooter saves migrate deterministically to walking and reconstruct the generated fleet from the immutable release. The fleet remains Solo-only state and is not proof of a purchase, durable ownership, transit service, or Shared Realm authority. The explicit world-pack installer verifies every declared object by byte size and SHA-256, stores assets in Cache Storage, and records installation metadata in IndexedDB; failed installs delete their partial cache. Larger Solo Realm snapshots, command journals, recovery/export records, and imported assets still need the broader IndexedDB migration. Map assets and mods must never be packed into `localStorage`.

## Documentation

- [Requirements](docs/requirements.md)
- [Architecture](docs/architecture.md)
- [Using the Kenney city kit](docs/kenney-city-kit.md)
- [Data sources and licensing](docs/data-sources.md)
- [Free software and service policy](docs/software-policy.md)
- [API and realtime protocol](docs/api.md)
- [Modding boundaries](docs/modding.md)
- [Operations](docs/operations.md)
- [Roadmap](docs/roadmap.md)
- [Source-driven compact building decision](docs/adr/0002-source-driven-compact-city-buildings.md)
- [Reusable tooling and model evaluation](docs/tooling-evaluation.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## Status and expectations

Vincity is pre-alpha. There is no promise of complete real-world coverage, current business occupancy, exact building appearance, production uptime, or permanent free hosting. Static solo play can be inexpensive; an always-on multiplayer database and realtime service have ongoing costs.

## Licence

Project source code and original documentation are licensed under the [MIT License](LICENSE). Imported geographic data, third-party assets, and mods retain their own licences and must be recorded and attributed separately. Adopted dependencies and optional services follow the [free software and service policy](docs/software-policy.md).
