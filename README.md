# Vincity

Vincity is an open-world browser game set in a recognizable, data-informed version of Nha Trang, Vietnam. The long-term goal is a multiplayer city where players can walk, ride, drive, claim virtual sites, and construct businesses. The first deliverable is intentionally smaller: a local-first downtown exploration slice that is useful before any server exists.

The repository is in its pre-alpha exploration stage. It now includes a Babylon.js 3D game-world shell, source-backed Vietnamese in-world labels, deterministic local walking and a parked scooter/car/bus mock fleet, versioned walking/fleet checkpoints, remappable keyboard and equivalent touch controls, a user-triggered verified offline pack, a PWA application shell, a deterministic batch world builder, a pinned Nha Trang downtown OpenStreetMap fixture, a separate checked-in combined downtown-and-northwest v2 preview input/job, a development-only v1/v2 selector with isolated temporary state, content-addressed semantic/collision/road-graph products, independently generated `street-lod0` render tiles, bounded verified render-tile streaming, a deterministic tile/portal index, one original code-only GLB façade candidate available only in the explicit development build as a pending/not-published technical preview, an optional licensed street-imagery-to-generic-building-candidate batch, and an isolated loopback curator surface for a privacy-redacted derivative of one licensed candidate. It also contains deterministic engine primitives, a bounded browser save fallback, an Express prototype API, a provider-neutral offline Foundry worker with private content-addressed candidate quarantine, tests, and CI. The production browser and default build still use `nha-trang-core-v1`; neither v2 nor a candidate is a promoted release. Coarse render LODs, streamed collision/navigation, a true pedestrian navmesh, a lane-level vehicle graph, swept oriented vehicle collision, traffic, true public-transit routing/passenger service, vehicle purchases, IndexedDB Solo Realm journals, construction, reviewed 3D-model inference, and authoritative multiplayer vehicle movement remain planned.

## First vertical slice

The first world release covers a fixed area of at most 2 km² around the central Trần Phú beachfront and downtown corridor. It will provide:

- top-down and street-level Babylon.js cameras over the same generated 3D pack;
- named roads, coastline, parks, generic building massing, vegetation, and tourist/place anchors from permitted sources;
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

Open `http://127.0.0.1:3000`. Development rebuilds an exact two-pack catalogue, then starts the browser app on port 3000 and the prototype API on port 3001. Use **Development world** to switch between the v1 downtown core and the unpublished v2 downtown + northwest expansion. A v2 session is temporary: it never loads or changes the v1 Solo Realm save. The 3D geography and textures load from verified, same-origin game assets and do not require a map-tile provider. The generated preview uses richer generic procedural façades and street detail, not exact real-world façade reconstruction. Close overview loads the render tiles intersecting the current view, while street mode keeps the containing tile and one neighbor ring ready. In **Top-down**, scroll at the pointer, pinch around a touch midpoint, or double-click/double-tap a location to zoom into it. Switch to **Street 3D**, use `W`/`S` to move or accelerate/brake and reverse, hold `Shift` with `W` to sprint on foot, use `A`/`D` or pointer drag to turn, press `E` or the touch enter/exit action to use the nearest eligible parked vehicle, and press `R` to reset. Exit is allowed only after the active vehicle has stopped. The compact car is the fastest preview archetype, and the city bus is constrained to wider roads. All three vehicles use generated mock visuals; they are not models of real vehicles or a functioning public-transit service. The street HUD exposes touch steering, forward, brake/reverse, and enter/exit actions on touch-capable devices. The in-game control dialog can remap each primary keyboard action; sprint remains a held Shift modifier so existing saved remaps stay compatible.

In the normal development game, click a mapped building or **Customize a building** to open the English-first mockup flow. Its code-only visual is deterministic local art, not output from a player photo or an AI checkpoint; it remains pending human review and cannot replace canonical geography.

Useful checks:

```bash
npm run check
npm run test:e2e
npm run build
npm run world:build
npm run world:build:development
npm run world:street-imagery
npm run foundry:run
```

The no-argument world commands continue to target the default
`nha-trang-core-v1` downtown pack. To build the separately versioned,
unpublished combined downtown-and-northwest preview over WGS84 bounds
`[109.1927, 12.239, 109.199, 12.2441]`, run:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

This stages `nha-trang-core-v2` / `nha-trang-downtown-northwest-preview` as an
unpublished build result; `npm run world:build:development` assembles the exact
v1/v2 catalogue used by the local selector. Neither command replaces the
production browser's default manifest, publishes a release, or migrates a
realm. The exact
source snapshot, Overpass query, checksum, acquisition record, registry, and
seeded job are checked in below `data/world/nha-trang-core-v2/`.
The recorded build emits 65 building envelopes, 91 road features, 157 place
anchors, 12 distinct sourced road names, and 24 independent `street-lod0`
tiles. All 25 GLBs, including the compatibility monolith, pass the pinned glTF
validator with no errors or warnings. Two executions produced the same manifest
SHA-256, `13a1d6344128e392c89e23e08ad400df88eb0ace51bd96f3814c0663c52c95a2`;
the preview nevertheless remains non-publishable.

`npm run world:build` is the base-only finite background job used by production packaging and Pages. It verifies the registered source checksum, normalizes WGS84 source features, projects gameplay geometry into UTM 49N, creates a compatibility whole-pack GLB, core-clipped `street-lod0` GLBs for each 128 m tile, collision and semantic documents, a connected access-aware road graph, safe walking and deterministic scooter/car/bus fleet spawns, a deterministic fixed-grid tile/portal index, and quality/provenance reports, then stages only the base manifest closure under `data/generated/public/worlds/`. It does not generate, reference, or ship an unapproved candidate. The index binds each render product to a content-addressed manifest artifact and records core/buffer membership, remaining LOD metadata, seams, and cross-boundary pedestrian portals. The browser renders the independent tiles; the compatibility GLB is not drawn at the same time. Collision and navigation still load as whole-pack previews, and the portals are not a pedestrian navmesh or lane-level vehicle graph. For the equivalent isolated container job, run `docker compose --profile world-build run --rm world-builder`.

`npm run world:street-imagery` is an optional, finite acquisition and candidate-preparation command. With no argument it uses the default v1 job; it requires no paid API credentials. To evaluate the checked-in v2 bounds instead, run:

```bash
npm run world:street-imagery -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

The command builds the selected checked-in pack, makes bounded requests through the current KartaView adapter, admits only public provider-blurred Vietnamese JPEG observations, proposes view-and-distance matches to canonical buildings, and reduces each admitted image to a muted palette and coarse rhythm descriptor. The local procedural provider uses those limited cues to create a generic, unbranded GLB inside the existing building envelope. It embeds no source pixels, image URL, text, logo, business identity, or inferred geometry. The command writes only to private content-addressed Foundry quarantine and prints a privacy-minimized JSON summary; finding no exact match is a successful no-op. Every candidate remains `pending` and `not-published`, with face, licence-plate, sensitive-detail, similarity, and rights review still required. Canonical OpenStreetMap-derived geometry, street names, and place facts are unchanged. The recorded v1 pilot queried one item and admitted none. The v2 pilot at `2026-08-03T01:43:58Z` queried three items, admitted one licensed observation, matched one canonical building, and quarantined one generic candidate with no processing failure; that is evidence of the private pipeline only, not coverage, approval, or publication.

KartaView imagery and these conservatively licensed derivative candidates use CC BY-SA 4.0 and require `© Grab and KartaView Contributors`, a licence link, change indication, and share-alike distribution. This optional hosted acquisition is not part of `npm run world:build`, Solo play, or the deterministic release path. Panoramax is the strategic self-hostable imagery platform, but its public federation had no downtown Nha Trang coverage when checked on 2026-08-02. Vincity does not use Google Maps or Street View for this workflow and does not claim exact commercial façade reconstruction. See [Data sources and licensing](docs/data-sources.md).

`npm run foundry:run` executes the checked-in offline Foundry sample inside the same `world-builder` workload. It admits only the deterministic non-media provider, verifies the exact provider-manifest hash, and atomically stores candidate bytes plus self-contained provenance under the ignored private quarantine tree. The result remains pending and cannot publish a release. No AI checkpoint or hosted service is installed; see the [Creator Foundry boundary](docs/creator-foundry.md) and [TripoSR admission audit](docs/audits/triposr-2026-08-02.md).

`npm run world:build:development` adds one deterministic original GLB façade candidate for local in-game inspection and writes the complete development closure below `data/generated/development/public/worlds/`. `npm run dev`, `npm run build:client:development`, and Playwright opt into that separate root explicitly. Its manifest and catalogue say development-only, review pending, and not-published; no human approval is implied. The normal `npm run build`, `npm run build:client`, CI quality gate, container image, and Pages artifact remain base-only. `npm run world:stage:reviewed-visual -- <attestation.json>` has no default attestation and fails unless an Ed25519 signature from the checked trusted-curator registry binds the exact candidate, validation, provenance, input-rights, and output-licence hashes to a distinct rebuilt release. The checked registry initially trusts nobody. Even after a curator is deliberately admitted, the command writes only to an isolated staging directory; it never overwrites the browser's public manifest or publishes a live release. See [the signed visual review contract](docs/visual-review.md).

For a deliberately separate review of the recorded licensed v2 candidate, an
operator can provide its exact private quarantine ID explicitly:

```bash
npm run world:stage:curator-preview -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json <foundry-quarantine-id>
npm run build:client:curator-review
npm run serve:curator-preview
```

Open the loopback URL, click **Inspect pending visual**, then **Preview
candidate**. Opening the inspector fetches only the redacted catalogue; the
inspection report and GLB are fetched with `no-store` after that explicit
preview action and are verified before decoding. This client has no Solo save,
Creator upload, offline pack, service worker, approval, or publication action.
Staging replaces only `data/generated/curator-preview/public`; it never copies
the raw candidate, observation identifiers, source media, or private record.

Install Playwright's Chromium dependency before the browser suite when the environment does not already provide it. `npm run check` is the required formatting, lint, skill/workflow validation, coverage, and build gate.

The current fallback stores one schema-versioned Solo Realm record of at most 256,000 bytes in `localStorage`, matching the foundation requirement. Solo state version 2 checkpoints the bounded local vehicle fleet; valid version-1 scooter saves migrate deterministically to walking and reconstruct the generated fleet from the immutable release. The fleet remains Solo-only state and is not proof of a purchase, durable ownership, transit service, or Shared Realm authority. The explicit world-pack installer verifies every declared object by byte size and SHA-256, stores assets in Cache Storage, and records installation metadata in IndexedDB; failed installs delete their partial cache. Larger Solo Realm snapshots, command journals, recovery/export records, and imported assets still need the broader IndexedDB migration. Map assets and mods must never be packed into `localStorage`.

## Documentation

- [Requirements](docs/requirements.md)
- [Architecture](docs/architecture.md)
- [Data sources and licensing](docs/data-sources.md)
- [Free software and service policy](docs/software-policy.md)
- [API and realtime protocol](docs/api.md)
- [Modding boundaries](docs/modding.md)
- [Operations](docs/operations.md)
- [Roadmap](docs/roadmap.md)
- [Reusable tooling and model evaluation](docs/tooling-evaluation.md)
- [Creator Foundry](docs/creator-foundry.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## Status and expectations

Vincity is pre-alpha. There is no promise of complete real-world coverage, current business occupancy, exact building appearance, production uptime, or permanent free hosting. Static solo play can be inexpensive; an always-on multiplayer database and realtime service have ongoing costs.

## Licence

Project source code and original documentation are licensed under the [MIT License](LICENSE). Imported geographic data, third-party assets, and mods retain their own licences and must be recorded and attributed separately. Adopted dependencies and optional services follow the [free software and service policy](docs/software-policy.md).
