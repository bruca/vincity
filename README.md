# Vincity

Vincity is an open-world browser game set in a recognizable, data-informed version of Nha Trang, Vietnam. The long-term goal is a multiplayer city where players can walk, ride, drive, claim virtual sites, and construct businesses. The first deliverable is intentionally smaller: a local-first downtown exploration slice that is useful before any server exists.

The repository is in pre-alpha. It includes a Babylon.js 3D game-world shell, source-backed Vietnamese labels, deterministic walking and a parked logical scooter/car/bus fleet, an animated local character, cosmetic road traffic, remappable keyboard/touch controls, an offline-pack installer, and a finite world builder. The sole normal browser world is the planned, unpublished `nha-trang-downtown-v3` / `nha-trang-downtown-corridor-preview` release over WGS84 bounds `[109.179, 12.193, 109.22, 12.263]`, approximately 34.8 km² from northern downtown through central Trần Phú to Cầu Đá and An Viên. Its date-pinned Geofabrik and Overture inputs currently produce 30,307 buildings, 2,781 roads, 1,901 places, and 114 independently streamed render tiles with no monolithic render GLB. The active art direction gives every canonical building a deterministic fitted Kenney model through 114 tile-scoped presentation sidecars. Source footprints, metrics, and provenance remain geographic authority, while schema-4 gameplay collision follows the exact admitted visible model bounds so empty-looking gaps are traversable. Player photo upload, photo-to-building generation, and the normal-play building-information drawer are retired; the compatibility API fails closed. The smaller v2 pack remains separately pinned only for curator review, and v1 is retired. V3 is runnable but cannot become a published world release until its geographic, visual, traversal, migration, and operating gates pass. Its complete artifact closure exceeds the current offline-pack budget, so normal exploration streams verified same-origin tiles online and full-city offline play is not yet promised.

## First vertical slice

The current preview covers the fixed approximately 34.8 km² downtown corridor from the Chợ Đầm/northern downtown area through the central Trần Phú beachfront to Cầu Đá/An Viên. It provides or is intended to provide:

- top-down and street-level Babylon.js cameras over the same generated 3D pack;
- named roads, coastline, parks, source-metric compact building mockups, vegetation, and tourist/place anchors from permitted sources;
- an avatar that can walk and operate a locally checkpointed logical fleet containing a scooter, compact car, and city bus; the car renders with the verified Kenney sedan, while the scooter and bus are intentionally unrendered rather than replaced by generated fallback meshes;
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

Open `http://127.0.0.1:3000`. Development rebuilds the single current v3 pack and an optimized browser bundle, then starts the browser app on port 3000 and the prototype API on port 3001. This keeps the normal play path from waiting on hundreds of cold Babylon development-module requests. Renderer developers who specifically need hot-module replacement can use `npm run dev:hot`; that direct-module path has a substantially slower cold first load. URL parameters cannot reactivate v1 or select the separate v2 curator world. Production packaging and no-argument world builds also use v3. Solo state schema 4 is bound to v3. A recognized v1 schema-1/2 or v2 schema-3 save crosses an explicit migration boundary: only the overview/street camera-mode preference survives, while release-bound position, checkpoints, vehicle state, and claims reset before the player respawns on foot at the v3 safe spawn. The 3D geography and textures load from verified, same-origin game assets and do not require a map-tile provider. The v3 presentation uses source-driven footprints and inferred-or-sourced heights with a compact low-poly treatment, verified CC0 Kenney cosmetic assets, a daylight sky cropped high above the horizon, a miniature-style overview lens, and no dynamic building shadows; it does not claim exact real-world façades or live weather conditions. Close overview streams the render tiles intersecting the current view, while street mode keeps the containing tile and one neighbor ring ready. In **Top-down**, use `W`/`S` to move, hold `Shift` with `W` to sprint, and use `A`/`D` to turn; tap/click unoccupied walkable ground to run there through deterministic road-graph waypoints, drag or swipe with one pointer to pan, scroll or pinch around the pointer midpoint to zoom, and double-click/double-tap a location to focus it. The compact bottom-right character tile returns to Top-down, centers the character, and zooms close; the adjacent square switches to the other camera mode. The imported animated character follows the saved walking pose without a floating name label or attached pet followers. Moving road cars are local cosmetics rather than authoritative simulation. In **Street 3D**, the same movement keys move or accelerate/brake and reverse, a tap/click on open ground also runs there, pointer drag turns, `E` or the touch enter/exit action uses the nearest eligible parked vehicle, and `R` resets. Exit is allowed only after the active vehicle has stopped. The compact car is the fastest preview archetype, and the city bus is constrained to wider roads. The compact car uses the verified Kenney Car Kit sedan while keeping the existing gameplay rules. The logical scooter and bus remain available for gameplay but deliberately have no rendered model; the vehicle adapter creates no procedural meshes or materials when a registered model is unavailable. These vehicles are not a claim about real vehicles or a functioning public-transit service. Touch-capable devices expose movement actions in both views plus street enter/exit actions. Place labels are visual map references rather than building-information controls; ordinary canvas clicks remain dedicated to navigation and camera interaction. The in-game control dialog can remap each primary keyboard action; sprint remains a held Shift modifier so existing saved remaps stay compatible.

Useful checks:

```bash
npm run check
npm run test:e2e
npm run build
npm run world:build
npm run world:build:development
npm run foundry:run
```

The no-argument world commands target `nha-trang-downtown-v3` over WGS84 bounds `[109.179, 12.193, 109.22, 12.263]`. The equivalent explicit command is:

```bash
npm run world:build -- data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json
```

This stages `nha-trang-downtown-v3` / `nha-trang-downtown-corridor-preview` as an unpublished build result below `data/generated/public/worlds/nha-trang-downtown-corridor-preview/`; `npm run world:build:development` assembles the same candidate-free v3 pack below `data/generated/development/public/worlds/nha-trang-downtown-corridor-preview/` for the local browser. Neither command publishes a release. The exact source snapshots, checksums, acquisition records, registry, and seeded job are checked in below `data/world/nha-trang-downtown-v3/`. The primary registered inputs are `nha-trang-downtown-2026-08-04.geofabrik.overpass.json` with `nha-trang-downtown-2026-08-04.geofabrik.acquisition.json`, and `nha-trang-downtown-buildings-2026-07-22.overture.geojson.gz` with `nha-trang-downtown-buildings-2026-07-22.acquisition.json`. The recorded build emits 30,307 building envelopes, 2,781 roads, 1,901 place anchors, 114 independent 512 m `street-lod0` GLBs, and 114 matched building-presentation sidecars. It emits no monolithic `render-glb`; the browser verifies and streams the independent tile artifacts. Determinism tests rebuild the same manifest and artifact hashes from identical registered inputs, but the preview remains non-publishable.

`npm run world:build` is the base-only finite background job used by production packaging and Pages. It verifies both registered source checksums, normalizes WGS84 source features, projects gameplay geometry into UTM 49N, creates core-clipped `street-lod0` GLBs for each touched 512 m tile, collision and semantic documents, a connected access-aware road graph, safe walking and deterministic logical scooter/car/bus fleet spawns, a deterministic fixed-grid tile/portal index, and quality/provenance reports, then stages only the base manifest closure under `data/generated/public/worlds/`. It does not generate a monolithic render GLB or reference or ship an unapproved candidate. The index binds each render product to a content-addressed manifest artifact and records core/buffer membership, remaining LOD metadata, seams, and cross-boundary pedestrian portals. Collision and navigation still load as whole-pack previews, and the portals are not a pedestrian navmesh or lane-level vehicle graph. For the equivalent isolated container job, run `docker compose --profile world-build run --rm world-builder`.

Building data is acquired offline, never from the running game. Small pilot fixtures used bounded Overpass queries. The current v3 corridor uses a date-pinned Geofabrik Vietnam extract for OSM roads, names, places, and semantics, plus an exact pinned Overture Buildings bbox for compatible footprint coverage. Overture is admitted only when its per-feature sources, conflicts, confidence, stable IDs, and ODbL obligations survive deterministic normalization. Kenney city-kit assets are CC0 and eligible for generic presentation, but stock square buildings cannot replace or distort canonical Nha Trang footprints. The current v3 presentation uses exact pinned Kenney building, vegetation, scenery, character, and car assets as verified instances while source-derived geometry continues to own metrics, labels, and selection. Its build-time sidecars cover all 30,307 canonical buildings with 30,806 model placements, and the same exact registered bounds/transforms define the separate schema-4 gameplay-solid rings. Startup waits for a bounded verified set containing the nearest center render tile and every tile core needed to cover the player's initial collision-query envelope; the deterministic default spawn currently requires two render tiles. The presentation adapter requests, verifies, parses, and retains each building model in its template cache only when a resident sidecar first references it. A failed required presentation rejects readiness or its candidate tile instead of showing a larger shell with mismatched collision. The earlier `nha-trang-core-v2` / `nha-trang-downtown-northwest-preview` pack remains separately pinned for the curator-review workflow; it is not a normal browser or no-argument build option and is never relabelled as v3.
See [Using the Kenney city kit](docs/kenney-city-kit.md) for the files, runtime
boundary, local commands, licence record, and asset-admission workflow, and
[Data sources and licensing](docs/data-sources.md) for the geographic policy.

`npm run foundry:run` remains an optional offline, non-media technical sample
inside `world-builder`; it is not used to recreate buildings and no model,
checkpoint, or hosted service is required by the game. Player-facing creator
media intake is retired.

`npm run world:build:development` writes only the current candidate-free v3 world and static client assets below `data/generated/development/public/`. `npm run dev`, `npm run build:client:development`, and Playwright opt into that separate root explicitly. The normal `npm run build`, `npm run build:client`, CI quality gate, container image, and Pages artifact use the base v3 closure. The separate `npm run world:stage:curator-preview` command remains pinned to the exact v2 job and writes only its isolated review root. `npm run world:stage:reviewed-visual -- <attestation.json>` has no default attestation and fails unless an Ed25519 signature from the checked trusted-curator registry binds the exact candidate, validation, provenance, input-rights, and output-licence hashes to a distinct rebuilt release. The checked registry initially trusts nobody. Even after a curator is deliberately admitted, the command never overwrites the normal browser's public manifest or publishes a live release. See [the signed visual review contract](docs/visual-review.md).

Historical street-imagery and curator-preview commands remain private developer
evidence only. They are not part of the supported roadmap, normal client, or
release input.

Install Playwright's Chromium dependency before the browser suite when the environment does not already provide it. `npm run check` is the required formatting, lint, skill/workflow validation, coverage, and build gate.

The current fallback stores one schema-versioned Solo Realm record of at most 256,000 bytes in `localStorage`, matching the foundation requirement. Solo state schema 4 binds saves to v3 and checkpoints the bounded local logical fleet. Recognized v1 schema-1/2 and v2 schema-3 saves preserve only the compatible camera mode, reset all release-bound gameplay state, and respawn on foot in v3. The fleet remains Solo-only state and is not proof of a purchase, durable ownership, transit service, or Shared Realm authority. The explicit world-pack installer verifies every declared object by byte size and SHA-256, stores assets in Cache Storage, and records installation metadata in IndexedDB; failed installs delete their partial cache. Its preflight limit is 64 MiB, while the current v3 render tiles alone total about 81.8 MB and its complete 235-artifact online closure is about 108.1 MB. The complete v3 pack is therefore streamed online and cannot be installed by the current offline-pack flow. The application shell and previously requested tiles may still be cached, but ordinary browser caching is not a guaranteed complete offline release. Larger Solo Realm snapshots, command journals, recovery/export records, imported assets, and a bounded v3 offline-region design still need the broader IndexedDB and offline-pack work. Map assets and mods must never be packed into `localStorage`.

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
