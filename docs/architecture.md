# Architecture

## 1. Goals and constraints

The architecture must make the local Nha Trang exploration slice simple to ship while preserving credible boundaries for authoritative multiplayer. It favors immutable geographic releases, a functional JavaScript domain, coarse deployable services, portable storage contracts, and content-addressed assets.

It deliberately avoids a service per domain, a universal renderer, a realtime event for every frame, and automatic reconciliation of untrusted offline economies.

## 2. System context

```text
licensed sources + authored corrections
                 |
                 v
          [world-builder] ------> immutable release assets ------> CDN
                 |                         |                         |
                 |                         |                         v
                 +--> build reports        |                   [browser PWA]
                                           |                    /          \
                                           |          HTTP sync /            \ WebSocket
                                           v                  v              v
                                      release catalog     [core-api]    [zone-server]
                                                               \            /
                                                                PostgreSQL/PostGIS
```

The browser uses its bounded `localStorage` record for the current Solo Realm, Cache Storage for an explicitly requested world pack, and IndexedDB for that pack's installation metadata. Larger Solo Realm state, journals, recovery records, and validated mod packages also use IndexedDB as they arrive. Map/building provider data is acquired by the offline world worker, never by the browser. The browser never exposes database or object-store credentials.

## 3. Three-layer world model

### `WorldRelease`

An immutable, content-addressed geographic baseline. It contains:

- release manifest and source/attribution registry;
- vector overview tiles;
- 3D render, collision, navigation, and road-graph tiles;
- stable sites, parcels, place anchors, spawn points, and build rules; and
- schema, renderer, and mod compatibility ranges.

A release ID never points to different bytes. Corrections produce a new ID and a machine-readable diff/migration report.

### `WorldInstance`

Durable state for one realm using exactly one compatible world release. It contains players, virtual claims, buildings, construction, inventories, ledgers, vehicle ownership, and last safe checkpoints. A realm has `kind: "solo" | "shared"`.

The foundation stores its small version-4 Solo instance in a bounded `localStorage` record. Version 4 is bound to planned release `nha-trang-downtown-v3` and retains the bounded fleet checkpoint with transports identified as `walking`, `scooter`, `car`, or `bus`. A deterministic retired-release migration recognizes v1 schema versions 1/2 and v2 schema version 3, preserves only the compatible overview/street camera mode, clears release-bound positions, checkpoints, vehicle state, and parcel claims, then respawns on foot from the v3 release. The persistence envelope remains version 1. Offline-pack metadata is isolated in a small IndexedDB store while successfully installed pack bytes live in Cache Storage. The Solo instance itself moves to IndexedDB when it adds journals, larger snapshots, recovery/export records, or imported content. Shared instances are authoritative in server storage. Realm IDs and assets never imply real land ownership.

### `ZoneSession`

Transient simulation state: connections, input buffers, positions, velocities, animation, occupied vehicles, and interest sets. The zone server checkpoints safe positions and important transitions but does not append one durable event per tick.

## 4. Planned modules and dependency direction

```text
domain <- application <- adapters <- entrypoints
   ^          ^             ^
   |          |             +-- MapLibre, Babylon, IndexedDB, PostgreSQL, HTTP, WS
   |          +-- command handlers, use cases, projections
   +-- values, decisions, events, geometry/build/economy rules
```

Target paths or ownership boundaries are:

- `packages/domain`: pure decisions and evolution;
- `packages/contracts`: JSON Schema, examples, JSDoc typedefs, compatibility tests;
- `packages/adapters`: functions that implement storage, renderer, network, identity, and cloud ports;
- `apps/web`: browser composition root and UI;
- `services/core-api`: durable HTTP composition root;
- `services/zone-server`: realtime composition root; and
- `tools/world-builder`: reproducible data pipeline.

The current foundation keeps these concerns under `src/client`, `src/engine`, `src/game`, `src/server`, and `src/world`. The prototype core API and finite `world-builder` job are implemented; `zone-server` remains planned. Extract target packages/services only when their contracts need independent testing or deployment; moving files alone does not create a service boundary.

The domain cannot import from another layer. Adapters may depend inward through documented ports. Library objects do not cross adapter boundaries. The current Babylon world shell, bounded `localStorage` fallback, and memory persistence are foundation adapters behind inward-facing contracts. The local adapter evolves to IndexedDB as state grows; the memory server is not the target Shared Realm store.

## 5. Functional core and evented durability

Important aggregate rules follow two pure operations:

```text
decide(previousState, validatedCommand) -> { ok, events | error }
evolve(previousState, domainEvent)       -> nextState
```

The imperative command handler performs:

1. authenticate and authorize actor/realm;
2. validate the versioned command schema and limits;
3. load aggregate state/projection;
4. call the pure decision function;
5. atomically append events using `expectedVersion`;
6. update the read projection and transactional outbox; and
7. return idempotent results.

Evented aggregates are limited initially to parcel claims, construction, ownership, inventory ledger, and important vehicle state. Read models and catalog data remain relational. Map tiles and realtime movement are not event sourced.

Random outcomes receive a recorded deterministic seed. Domain code cannot read wall-clock time, generate IDs, access global randomness, or perform I/O.

World-generation randomness follows a stricter content pipeline described below: a seed helps reproduce a recipe, but an approved candidate's content hash—not an assumption that a model will return the same output—is its release identity.

## 6. Coordinates and identity

- Ingested/interchange geometry: WGS84 (`EPSG:4326`), longitude then latitude.
- Overview tile projection: Web Mercator (`EPSG:3857`).
- Nha Trang gameplay: UTM zone 49N (`EPSG:32649`) in meters. The current movement slice stores authoritative checkpoints in UTM and rebases them into the local render frame; broader streamed-zone physics remains future work.
- Babylon rendering: local right-handed meter frame derived from UTM and a rebased origin.
- Canonical gameplay heading is zero at grid north and increases clockwise toward grid east. Because grid north rebases to Babylon local `-Z`, the Babylon adapter uses `yawRad = -headingRad`; renderer yaw is never stored as canonical state.

The world manifest declares all transforms and the anchor used for each 3D tile. Dynamic wire values use named `eastingM`, `northingM`, `elevationM`, and `headingRad` fields plus a `crs` value. The client rebases the Babylon origin as needed while preserving canonical UTM coordinates.

Game IDs are stable opaque ULIDs. Upstream identifiers such as an OSM node or way are stored in provenance and may participate in ID-matching, but changing or splitting an upstream feature must not silently transfer a claimed parcel.

## 7. Rendering and world streaming

### Overview adapter

`createMapLibreOverviewAdapter` owns MapLibre, PMTiles protocol registration, styles, labels, feature picking, and camera conversion. The rest of the application exchanges a renderer-neutral camera and selected game IDs.

The foundation now loads a locally generated Babylon.js preview pack. The prior OpenFreeMap tile preview has been removed from the player path. A future overview adapter may use reviewed, immutable, self-hosted PMTiles for very distant zoom levels, but street and close overview modes use generated game geometry rather than live raster/vector tiles.

### Street adapter

`createBabylonWorld` currently owns the Babylon engine, overview and street cameras, scene, lighting, simplified walking/fleet collision, local-origin rebase, input mapping, and render loop. It loads semantic, collision, navigation, and tile-index artifacts through release-manifest URLs, then passes renderer-neutral tile selections to a Babylon asset-container adapter. That adapter verifies each GLB before decoding, bounds concurrent loads and residency, positions tile-anchor-local roots in the release frame, retains prior geometry across failed replacements, and disposes evicted containers. Normal v3 play does not expose building selection or a building-information drawer; ordinary picks remain movement/camera input and place labels are non-interactive observations. The separately packaged curator-review adapter retains stable-ID inspection and non-pickable overlays only for its exact v2 world. Collision and navigation remain whole-pack preview documents behind the existing gameplay sessions. V3 collision uses schema 4: each canonical building ID groups one to four centimetre-quantized rings derived offline from the exact registered model bounds and sidecar transforms, while 128 m cells index only their aggregate bounds. Before a schema-4 snapshot becomes queryable, the client binds its origin, canonical-building count, and presentation-placement count to the manifest, reconstructs the complete obstacle index, and reconstructs all corridor tuples and cells from the navigation graph; any mismatch fails closed. The trusted current-world selection pins collision schema 4, while release and recipe bindings independently reject a schema-1/2/3 downgrade in walking, scooter, and fleet sessions. Legacy collision support therefore remains reachable only for legacy pack contracts. Player collision uses an exact circle-to-visible-ring test; the frozen grid of 12,928 pedestrian centerline segments is cross-validated metadata and cannot override a visible building. It is neither a sidewalk survey nor a navmesh.

The compact Kenney adapter also verifies one registered same-origin CC0
equirectangular daylight texture before decoding it into a Street 3D
background layer. Top-down uses the clear-colour field outside the miniature
terrain, so the panorama's lower hemisphere cannot appear beneath the city.
The layer remains outside Babylon's 3D depth buffer so it cannot hide playable
city meshes. Sky verification or decode failure degrades to the existing clear
colour without changing world loading, lighting authority, movement,
collision, or semantic state.

In overview mode, a pure camera-distance LOD rule drives one Babylon
presentation root shared by streamed road geometry, Kenney buildings and
surface pads, vegetation, vehicle visuals, and inspected overlays. DOM labels
apply the same point transform. This makes the layout, roads, and buildings
compact together instead of shrinking buildings inside full-width streets.
Camera focus, label projection, semantic ray selection, and render-tile
streaming cross an explicit forward/inverse presentation-coordinate boundary;
collision, navigation, saves, source envelopes, and immutable release products
remain in canonical local metres. Street mode restores the presentation root
to unit scale and zero translation.

### Local vehicle fleet

The local fleet is split across inward-facing boundaries:

- `src/game/vehicleFleet.mjs` owns immutable scooter, car, and bus profiles, occupancy, nearest-entry decisions, stop-before-exit rules, and generic replayable vehicle events. It applies each profile through the existing deterministic fixed-step kinematic kernel; Babylon, DOM, storage, roads, and network objects do not enter the pure rules.
- The world builder chooses stable procedural fleet spawns from access-aware road segments using a versioned rule. Each spawn records its vehicle kind, road reference, confidence, and rule ID. This is gameplay placement derived from the release road graph, not a sourced fact about where a real vehicle is parked.
- `src/client/worldVehicleFleet.mjs` converts release-local coordinates to canonical UTM, normalizes headings, rejects incompatible checkpoints, validates a kind-specific minimum road width, and applies the preview's simplified collision/road-corridor checks before accepting a movement result.
- The Babylon vehicle adapter owns zero-mesh pose anchors for the logical scooter, compact car, and city bus. Only exact registered asset bytes may attach renderable meshes to those anchors; a missing or rejected asset fails closed without procedural vehicle geometry. The verified Kenney sedan currently attaches to the car anchor and its own meshes provide the optional click target. Camera height and presentation remain separate from gameplay state.

The current client checks a circular vehicle radius at the proposed pose against whole-pack building footprints and a centerline road corridor. It does not yet provide swept oriented vehicle bodies, lane direction, turn restrictions, vehicle-to-vehicle traffic simulation, or a lane-level route graph. The bus therefore has a conservative wider-road minimum, but this is not proof of a valid transit route.

This fleet session and its version-4 save are Solo Realm authority only. They do not purchase or confer ownership of a vehicle, create a transit service, or authorize a Shared Realm position. A future `zone-server` must own shared occupancy and motion from player inputs, while durable purchases and ownership remain `core-api` commands.

The pure ambient-traffic boundary defines an asset-neutral Nha Trang cosmetic roster with deterministic 3:2 `small-vehicle`-to-`car` weighting and at most 64 simultaneous entries. Eight entries apportion to five small vehicles and three cars; 51 entries apportion to 31 and 20. Routes and sampled poses retain only the stable traffic ID and kind, never a renderer asset ID. `small-vehicle` is an explicit stylized front-row placeholder category, not a factual bicycle, motorbike, scooter, or real traffic observation. The Babylon adapter separately binds each entry to an admitted presentation model; the roster contract carries no authority, collision, persistence, or geographic-truth role and cannot authorize procedural fallback geometry.

### Transition

The target application camera model records geographic focus, altitude/scale, bearing, pitch, and follow target. Around the configured threshold, the destination adapter preloads required tiles, converts the camera, and cross-fades. The source adapter can be suspended after the transition. A visually seamless shared WebGL context is not required for the first slice. The current preview directly switches between Babylon cameras through a compact destination tile; its character locator returns to Top-down, applies a close focus, and follows rule-owned movement while distance-gating render-tile selection. Preserving renderer-neutral focus/bearing through a cross-fade remains Stage 2 work.

### Tile products

Target published releases contain:

- overview PMTiles for roads, water, land use, footprints, parcels, and labels;
- proximity-loaded GLB tiles with coarse and street LODs;
- KTX2 textures and reusable instanced props;
- collision meshes separate from visual detail;
- pedestrian navmesh chunks with tested edge portals; and
- a vehicle graph with lanes/widths derived from source attributes or versioned fallback rules.

Tiles include a processing buffer before clipping so roads and sidewalks join. The manifest sets asset and memory budgets. A client loads near detail, prefetches one ring, and evicts least-recently-used unpinned tiles.

The current v3 builder implements a bounded render-first step toward that target. Its deterministic schema-3 `world-tile-index` covers canonical EPSG:32649 features and the access-aware road-centerline graph in 512 m cells. The planned corridor contains 114 populated cells with stable core membership, neighbor/seam references, three LOD descriptors, and cross-boundary pedestrian portal metadata. It binds one independently content-addressed `street-lod0` GLB per populated cell. Finished procedural triangles are routed through a spatial tile-candidate index, clipped to the global tile core, assigned with half-open boundary ownership, rebased to a tile-centre UTM anchor, and checked by matching physical seam signatures. The current deterministic build reports zero physical seam-signature or bounds failures.

The v3 recipe deliberately emits no compatibility or monolithic `render-glb`.
The manifest contains 114 streamed render GLBs, 114 immutable per-tile building
presentation sidecars, and seven semantic/collision/navigation/index/report/
provenance products. The sidecars contain 30,806 unique fitted Kenney
placements covering all 30,307 canonical buildings and 32,625 tile references.
They never replace canonical source geometry, but their exact admitted bounds
and transforms also deterministically define schema-4 gameplay-solid parts as
specified by ADR 0003. The render set is
81,817,908 bytes (about 81.8 MB), the sidecars total 10,675,280 bytes (about
10.7 MB), the presentation-footprint whole-pack collision artifact is 7,527,163
bytes, and all 235 artifact descriptors total 112,641,556 bytes before the
manifest. The deterministic serialized manifest SHA-256 is
`9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d`.
The runtime selects view-intersecting tiles for close overview and
the containing tile plus one neighbor ring for street mode. Startup awaits a
bounded verified set containing the nearest complete center tile and every
tile core needed to cover the player's initial collision-query envelope. The
deterministic default spawn currently requires two render tiles; a restored
player can require a different small set. The client then compiles and renders
the first complete tile-backed city frame behind the explicit loading
presentation. The remaining view selection is scheduled without blocking
interaction through the three-request streaming pool.

The tile streamer verifies each referenced sidecar by size, SHA-256, release,
tile, origin, registry IDs, allowed asset IDs, transform bounds, and declared
counts before instantiation. Boundary references share one instance through a
stable-ID reference count. A tile hides its procedural building materials only
after its complete admitted placement set succeeds. The presentation adapter
requests, verifies, and parses a building model template on its first resident
sidecar reference, then reuses the cached template; a serialized deduplicating
barrier prevents overlapping sidecar preparations from loading the same model
twice. Sidecar fetch, validation, template, or instantiation failure rejects
the candidate tile so the streamer can retain a prior resident tile; failure
for the required startup presentation fails readiness rather than exposing a
larger canonical shell with smaller collision. Tile cleanup releases
presentation references before disposing the GLB container.

Whole-release collision is queryable only inside locally visible presentation.
Before a walking or vehicle translation, the browser expands the current actor
position by its collision radius, the maximum distance of one fixed step, and
the collision precision pad. The exact rectangle-union check must be covered
by resident tile cores. If an edge or corner core is missing, state remains
at its current visible pose while those specific products are prioritized in
the bounded stream; any active walking or vehicle motion stops safely. Held
input and point-run retry after admission. Turning and stopping do not wait,
and unrelated overview/prefetch failure does not disable local movement.

This remains transitional: only `street-lod0` is generated; there is no generated block/overview LOD, shared KTX2 texture set, independently generated collision/navigation chunk, true navmesh, lane graph, or proof of walkable physics continuity. The semantic browser document samples 4,096 nearest buildings, while render generation, footprint-aware collision at declared 0.01 m precision, and the build-time presentation sidecars retain complete 30,307-building coverage. Collision and navigation remain whole-pack fail-safe documents until their query boundaries can accept verified per-decision tiled snapshots. The point-and-run router now accepts the full bounded v3 graph—11,278 nodes and 12,928 pedestrian edges—copies and indexes it once at release load, and reuses indexed deterministic shortest-path search only inside the component reachable from its start. It does not assert or create connectivity between separate source components. The geometry graph and presentation fitter are still built in memory before tile publication, so independent tile-local source generation remains future work. The v2 curator-review pack keeps its separately pinned 128 m products and inspection contract; none of those bytes are relabelled as v3.

## 8. AI World Foundry

The active building-source and art decisions are
[ADR 0002](adr/0002-source-driven-compact-city-buildings.md) and its
[presentation-aligned collision amendment](adr/0003-presentation-aligned-building-collision.md).

The foundation retains provider-neutral request and candidate validation contracts for an optional AI World Foundry inside `world-builder`. It is no longer a player photo or building-recreation path. Canonical Nha Trang buildings come from registered open geodata and deterministic art recipes; the Foundry may later propose generic non-geographic props, materials, or vegetation only after a separate rights, privacy, quality, cost, and model decision. No external model is required to build or run Vincity, the browser and `core-api` do not send media to a generator, and this boundary does not add a fourth workload.

The retired Creator Foundry intake prototype is not part of the supported architecture. Its exact compatibility routes return `410 Gone` before body parsing and cannot retain or queue media. Historical pure contracts, quarantine fixtures, and curator-inspection evidence may remain in the repository until a separate cleanup migration removes them, but neither development nor production clients call them.

The Foundry preserves two independent layers:

- **Canonical world constraints:** deterministically normalized, licensed geodata and curator-authored rules defining coordinates, roads, parcels, footprints, envelopes, names, and factual place metadata.
- **Candidate content:** generic models, textures, materials, vegetation, and props proposed by deterministic procedural code or an optional reviewed model adapter.

Candidate content can fill a validated envelope; it cannot move or correct the envelope, invent a tenant, infer a road, copy a real façade, or change canonical feature provenance. Style and palette inputs produce replaceable visual proposals, not factual corrections. Original/manual assets use the same validation and approval path when destined for a world release.

Generic procedural interiors are also candidate content. Unless based on a separately rights-cleared survey, they are labeled `mock interior — not surveyed or verified`, cannot reproduce a real interior or private area, and never become a source for occupancy or building facts. Exterior imagery cannot establish hidden sides or interior geometry.

### Archived street-imagery experiment

The bounded KartaView acquisition-to-private-quarantine experiment remains
historical evidence only. It is not on the active roadmap, is not invoked by a
supported client or release build, and cannot supply building geometry, height,
names, façades, or publication content. The active path uses open building data
and registered free art components without source photography.

### Provider-neutral boundary

A future media-producing `GeneratorPort` accepts a bounded semantic brief, canonical envelope, permitted non-player input references, generation parameters, and seed. It returns an isolated candidate package plus provider/model response metadata. Provider SDKs, credentials, retention settings, and request formats remain inside a build-time adapter. They never enter domain packages, the browser, `core-api`, `zone-server`, or a release's runtime dependency graph. A real implementation remains an optional `world-builder` module.

The port does not imply adoption. Before enabling an adapter, maintainers must review the provider and exact model/version for input-use terms, retention, privacy, security, geographic availability, cost, output rights, and operational failure behavior. A deterministic local procedural generator may implement the same port with `modelId: null`.

### Candidate record and promotion

Every candidate record contains:

- generator kind, provider ID, model or procedural generator ID, and immutable version;
- SHA-256 of the exact prompt or procedural recipe, with the controlled source record retained where rights permit;
- a manifest of each input hash, rights basis, allowed generator use, and licence;
- reviewed output licence and redistribution/offline/commercial permissions;
- seed, request/recipe parameters, and candidate artifact hash; downstream normalization tool versions belong to the world-build manifest;
- automated geometry, performance, similarity, privacy, file-safety, and semantic validation results; and
- human reviewer, decision, time, notes, and exact approved content hash.

Promotion is one way:

```text
canonical constraints + permitted brief/inputs
                    |
                    v
          generator adapter (optional)
                    |
                    v
          quarantined candidate bytes
                    |
        deterministic normalization
                    |
                    v
 geometry/performance/similarity/privacy/security gates
                    |
                    v
             human curator review
                    |
                    v
 approved content layer --content hash--> new immutable WorldRelease
```

Automated gates check, at minimum, archive/file safety, finite transforms, coordinate frame, envelope and clearance fit, collision/navigation compatibility, polygon/triangle/material/texture/draw-call/compressed-size budgets, unsupported asset features, embedded text and metadata, disallowed logos or suspicious visual similarity, and faces/licence plates/personal or sensitive information. Similarity and privacy classifiers are triage tools, not proof of non-infringement or permission; human approval remains mandatory.

A generator never writes to canonical geodata, a published artifact, the release catalogue, or a live realm. Failed candidates remain quarantined or are deleted under the build retention policy. Approval applies only to exact bytes; any regeneration or edit changes the hash and restarts validation and review.

### Training policy

The initial Foundry performs no foundation-model training and no fine-tuning. Future fine-tuning requires an ADR, corpus manifest, item-level lineage, security/privacy review, evaluation plan, and removal process. Its complete training/evaluation corpus must be owned by the project, explicitly licensed for that use, or documented synthetic data derived only from such material. Restricted geodata or a generated output with unclear ancestry cannot be laundered into a training corpus.

## 9. Workloads and bounded contexts

The domain has several logical contexts but only three initial backend workloads.

### `world-builder`

A batch/CI job owning source verification, reprojection, normalization, inference rules, topology, optional Foundry candidate orchestration, approval records, tile generation, asset optimization, quality reports, manifests, and release publication. It may use specialist geospatial executables and reviewed generator adapters behind pinned, recorded tooling. It cannot mutate an existing published release.

The implemented city-scale slice is a one-shot Node.js worker with a local filesystem object-store adapter. It verifies the exact v3 Geofabrik-derived OSM snapshot and normalized Overture Buildings artifact, projects the bounded corridor, creates one in-memory deterministic geometry graph, routes triangles only to candidate 512 m cells, and emits 114 independently content-addressed `street-lod0` GLBs. It also emits a bounded semantic sample, a schema-4 whole-pack collision document with centimetre-quantized presentation-part polygons and cross-validated pedestrian centerline cells, the complete bounded road-graph navigation document, deterministic walking and scooter/car/bus spawns, a runtime tile index, provenance, attribution, and quality documents. The graph may contain disconnected source components; routing remains within the component reachable from the selected start. The worker validates every GLB, writes an immutable manifest copy, updates only the selected local build-variant pointer, reports structured status, and exits. The v3 recipe has `wholePackGlb: false`; no monolithic model is generated or catalogued.

Normal base and development builds use disjoint generated public roots but expose only `nha-trang-downtown-v3` / `nha-trang-downtown-corridor-preview`, with no candidate visual bytes. URL values cannot reactivate v1 or select v2. The separately packaged curator-review command remains pinned to the exact `nha-trang-core-v2` job and does not redefine the normal world. Acquisition is a separate finite step: the registered OSM input derives from dated Geofabrik `vietnam-260804.osm.pbf`, and building infill derives from Overture release `2026-07-22.0`. Release builds have no network access. The PBF importer now admits 10 complete outer-only multipolygon relations, including Chợ Đầm, but excludes 15 relations whose inner rings or incomplete outer geometry are unsupported. Most heights remain explicit inference defaults, embedded PNG textures repeat by GLB, collision/navigation are not tiled, and coarse generated mesh LODs remain later worker work.

### `core-api`

A scale-to-zero-capable HTTP service containing modules for identity/session, release catalogue, player/profile, places/parcels, construction, inventory/economy, and durable mobility. Modules own tables/projections inside one PostgreSQL/PostGIS instance and communicate in process or through the outbox. Retired creator-contribution paths are tombstones only and cannot parse or enqueue media.

### `zone-server`

A long-running WebSocket service owning authoritative movement, vehicles in motion, connections, interest management, and zone handoff. It writes only through its checkpoint persistence port and sends durable gameplay commands to the core boundary. It never updates economy or parcel tables directly.

The browser application and immutable CDN assets are deployment units but not stateful backend workloads.

## 10. Storage and messaging

- One PostgreSQL/PostGIS instance is the initial durable store.
- Separate schema ownership and least-privilege credentials preserve extraction boundaries.
- The core API stores accepted event, projection, idempotency receipt, and outbox row in one transaction.
- A small outbox dispatcher calls consumers or a provider queue adapter. PostgreSQL polling is sufficient initially.
- Redis and Kafka are excluded until profiling demonstrates a concrete need.
- World assets and manifests use content hashes in object storage with CDN range support.
- The web client stores one bounded solo state in `localStorage`; the explicit offline-pack adapter stores verified pack metadata in IndexedDB and bytes in Cache Storage. Larger solo snapshots, journals, recovery records, cached release metadata, and validated imported data-only content use IndexedDB with transactional migrations.

## 11. Offline and synchronization model

At startup the client resolves a realm explicitly:

1. load settings and compatible local manifests;
2. try configured API health/session within a bounded timeout;
3. enter the requested Shared Realm if authenticated and reachable; otherwise display the Solo Realm state clearly;
4. never write shared commands into a solo journal under the same realm ID.

A solo journal uses the same command/event schemas where practical, but its authority is local. If future synchronization is enabled:

- settings and harmless decoration may merge by explicit field rules;
- blueprint documents may use a dedicated merge format after validation;
- parcel claims, inventory, currency, construction completion, and vehicle ownership use server compare-and-swap and cannot be promoted from solo authority; and
- location resumes at a server-approved checkpoint or spawn.

This is intentional realm isolation, not an eventual-consistency bug.

The explicit offline-pack flow is separate from Solo Realm authority. Its generic installer resolves only unique same-origin artifact URLs inside the selected pack, enforces a 512-artifact and 64 MiB declared-byte limit before download, verifies files in bounded sixteen-file batches, and commits metadata only after all bytes and SHA-256 digests pass. The v3 render GLBs alone total 81,817,908 bytes and the complete catalogue is larger, so the current installer rejects the full corridor before downloading it. V3 therefore runs as an online streamed static world with normal HTTP/service-worker caching, but complete offline exploration is not supported. A future regional pack or reviewed budget/format change must receive its own manifest, tests, and storage/performance evidence. This does not affect the bounded schema-4 `localStorage` Solo fallback, and it does not yet provide Solo journaling, save export/import, or incomplete-save migration recovery.

## 12. Realtime model

The first deployment uses one 512 m zone and supports neighboring interest cells within it. The browser obtains a single-use ticket from the core API, connects by WebSocket, sends sequenced input at up to 20 Hz, and receives authoritative snapshots at a target 10 Hz plus reliable domain notifications.

The zone server:

- validates input cadence and values;
- simulates at a fixed tick independent of snapshot rate;
- acknowledges the last processed input for client reconciliation;
- filters entities by interest set;
- checkpoints safe positions periodically and on important transitions; and
- rejects impossible movement, stale tickets, realm mismatch, and unapproved assets.

JSON is the first wire encoding. A binary encoding requires profiling, a versioned schema, compatibility tests, and an ADR.

## 13. Security and privacy

Trust boundaries exist at HTTP, WebSocket, IndexedDB import, mod archive, geospatial source, asset decoder, database, and object-store publication. All boundary values are authenticated where relevant, schema validated, size bounded, and authorized by realm.

The supported browser has no creator-media input. Exact retired contribution routes are intercepted before body parsing, return `410 Gone` with `Cache-Control: no-store`, and have no store or queue dependency. This removes the prior image, consent, display-name, quarantine, and deletion trust boundary from the active product; historical local prototype records are not release inputs.

The planned optional media-producing Foundry adds build-input, external-provider, candidate-archive, similarity/privacy-classifier, reviewer, and promotion boundaries. Generator credentials stay in the build environment; permitted project-owned or training-licensed inputs and prompts/recipes follow least privilege and retention policy; candidates remain quarantined until exact-hash approval. It does not receive player photos or author geographic facts.

The browser never receives signing keys or database credentials. Access tokens are short lived; refresh material uses an appropriate secure browser mechanism. WebSocket URLs carry only short-lived, single-use tickets. Logs redact authorization and avoid precise historical movement.

Public multiplayer cannot launch before moderation, retention, deletion, abuse reporting, and age/privacy decisions are documented.

## 14. Portability and deployment

Workloads ship as OCI images, use configuration rather than provider branching, and depend on ports for object storage, secrets, identity, and asynchronous delivery. Reference mappings are:

- AWS: S3/CloudFront, Lambda or App Runner/ECS, RDS PostgreSQL;
- GCP: Cloud Storage/CDN, Cloud Run, Cloud SQL PostgreSQL; and
- Azure: Blob/Front Door, Container Apps, PostgreSQL Flexible Server.

The core API can scale to zero; the zone server generally cannot while hosting active sessions. Cloud-provider-specific infrastructure stays outside domain packages. A single cloud provider is selected for the first hosted environment; simultaneous multi-cloud deployment is not a goal.

## 15. Changes requiring an ADR

- changing the three-layer world model or realm isolation;
- adding a backend workload, broker, cache, or second database;
- changing canonical coordinate systems or stable ID strategy;
- replacing MapLibre or Babylon.js;
- adding executable mods or user shaders;
- changing event/command authority or event retention;
- adopting Google or another restricted source;
- adopting a generator provider/model, adding foundation-model training, or fine-tuning on a reviewed owned/licensed/synthetic corpus;
- adding real-money value, public asset sales, or multi-region authority.
