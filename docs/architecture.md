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

The browser uses its bounded `localStorage` record for the current Solo Realm, Cache Storage for an explicitly requested world pack, and IndexedDB for that pack's installation metadata. Larger Solo Realm state, journals, recovery records, validated mod packages, and private Creator Foundry drafts also use IndexedDB as they arrive. Uploaded images and other imported content never enter `localStorage`. The browser never exposes database or object-store credentials.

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

The foundation stores its small version-2 Solo instance in a bounded `localStorage` record. Version 2 replaces the singular scooter field with a bounded fleet checkpoint and transports identified as `walking`, `scooter`, `car`, or `bus`. A deterministic version-1 migration preserves the compatible camera, claims, and player checkpoint, resumes on foot, rejects the legacy vehicle payload as untrusted, and reconstructs the fleet from the immutable release. Offline-pack metadata is already isolated in a small IndexedDB store while pack bytes live in Cache Storage. The Solo instance itself moves to IndexedDB when it adds journals, larger snapshots, recovery/export records, or imported content. Shared instances are authoritative in server storage. Realm IDs and assets never imply real land ownership.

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

`createBabylonWorld` currently owns the Babylon engine, overview and street cameras, scene, lighting, simplified walking/fleet collision, local-origin rebase, input mapping, and render loop. It loads semantic, collision, navigation, and tile-index artifacts through release-manifest URLs, then passes renderer-neutral tile selections to a Babylon asset-container adapter. That adapter verifies each GLB before decoding, bounds concurrent loads and residency, positions tile-anchor-local roots in the release frame, retains prior geometry across failed replacements, and disposes evicted containers. A separate Babylon Creator adapter resolves a stable semantic building ID, draws a non-pickable selection outline, and renders one envelope-bound procedural sample overlay at a time; it never recolours the aggregate canonical tile mesh or changes collision and semantics. Interactive place labels preserve their displayed observation ID while resolving a contribution target through the building's source-linked `placeAnchors`. Collision and navigation remain whole-pack preview documents behind the existing gameplay sessions.

### Local vehicle fleet

The local fleet is split across inward-facing boundaries:

- `src/game/vehicleFleet.mjs` owns immutable scooter, car, and bus profiles, occupancy, nearest-entry decisions, stop-before-exit rules, and generic replayable vehicle events. It applies each profile through the existing deterministic fixed-step kinematic kernel; Babylon, DOM, storage, roads, and network objects do not enter the pure rules.
- The world builder chooses stable procedural fleet spawns from access-aware road segments using a versioned rule. Each spawn records its vehicle kind, road reference, confidence, and rule ID. This is gameplay placement derived from the release road graph, not a sourced fact about where a real vehicle is parked.
- `src/client/worldVehicleFleet.mjs` converts release-local coordinates to canonical UTM, normalizes headings, rejects incompatible checkpoints, validates a kind-specific minimum road width, and applies the preview's simplified collision/road-corridor checks before accepting a movement result.
- The Babylon vehicle factory owns bounded generated mock visuals for a scooter, compact car, and city bus. Visual kind, colour, camera height, meshes, and interaction markers are presentation only and never determine gameplay state.

The current client checks a circular vehicle radius at the proposed pose against whole-pack building footprints and a centerline road corridor. It does not yet provide swept oriented vehicle bodies, lane direction, turn restrictions, vehicle-to-vehicle traffic simulation, or a lane-level route graph. The bus therefore has a conservative wider-road minimum, but this is not proof of a valid transit route.

This fleet session and its version-2 save are Solo Realm authority only. They do not purchase or confer ownership of a vehicle, create a transit service, or authorize a Shared Realm position. A future `zone-server` must own shared occupancy and motion from player inputs, while durable purchases and ownership remain `core-api` commands.

### Transition

The target application camera model records geographic focus, altitude/scale, bearing, pitch, and follow target. Around the configured threshold, the destination adapter preloads required tiles, converts the camera, and cross-fades. The source adapter can be suspended after the transition. A visually seamless shared WebGL context is not required for the first slice. The current preview directly switches between Babylon cameras; preserving renderer-neutral focus/bearing through a cross-fade remains Stage 2 work.

### Tile products

Target published releases contain:

- overview PMTiles for roads, water, land use, footprints, parcels, and labels;
- proximity-loaded GLB tiles with coarse and street LODs;
- KTX2 textures and reusable instanced props;
- collision meshes separate from visual detail;
- pedestrian navmesh chunks with tested edge portals; and
- a vehicle graph with lanes/widths derived from source attributes or versioned fallback rules.

Tiles include a processing buffer before clipping so roads and sidewalks join. The manifest sets asset and memory budgets. A client loads near detail, prefetches one ring, and evicts least-recently-used unpinned tiles.

The current builder implements a bounded render-first step toward that target. Its deterministic `world-tile-index` covers canonical EPSG:32649 features and the access-aware road-centerline graph. Fixed 128 m cells record stable core and processing-buffer membership, neighbor/seam references, three LOD descriptors, and cross-boundary pedestrian portal metadata. It binds one independently content-addressed `street-lod0` GLB per cell. Finished procedural triangles are clipped to the global tile core, assigned with half-open boundary ownership, rebased to a tile-centre UTM anchor, and checked by matching physical seam signatures.

The runtime selects view-intersecting tiles for close overview and the containing tile plus one neighbor ring for street mode. It never draws the compatibility whole-pack GLB together with tiled geometry. This remains a transitional render-only implementation: there is no block/overview render LOD, KTX2 sharing, independently generated collision/navigation chunk, true navmesh, lane graph, or proof of walkable physics continuity. Whole-pack collision and navigation keep movement fail-safe until their query boundaries can accept verified per-decision snapshots.

## 8. AI World Foundry

The foundation implements provider-neutral request and candidate validation contracts for an AI World Foundry inside `world-builder`. The current builder uses deterministic procedural massing and textures. Its explicit development variant emits one original, code-only GLB façade candidate for the local technical-preview path into a separate development asset root; the canonical/production build omits the candidate, its evidence, its catalogue, and its manifest descriptor. That candidate is envelope-bound, content-addressed, technically gated, and exposed through a development manifest catalogue with review `pending` and publication `not-published`; the catalogue is not a `WorldRelease` promotion and cannot claim a curator. A separate explicit operator path can read one exact private licensed candidate, normalize and redact its metadata in memory, and assemble an isolated loopback curator closure. Its client verifies the catalogue and report before requesting the GLB, exposes no approval operation, persists no realm state, and is never an input to production packaging. The signed-promotion command remains separate: it accepts no default approval and can stage a distinct rebuilt release only after verifying an Ed25519 attestation from the checked curator trust root over the exact candidate, validation, provenance, input-rights, and output-licence hashes. The registry is empty and fail-closed until a curator key is deliberately admitted. There is still no AI provider/model adapter or automated approval, and no external model is required to build or run Vincity. This does not add a fourth workload.

The Creator Foundry contribution slice adds a distinct intake path. A player-facing module in `core-api` accepts schema-validated metadata and separately re-encoded image bytes, isolates them by session in private quarantine, exposes bounded status and deletion operations, and queues asynchronous work. This intake module is not a generator, candidate approver, geodata editor, or release publisher. The current development adapter stores at most 20 records and 32 MiB of source media per session, with a 128 MiB process limit; its process-lifetime memory is not production durability or a retention policy.

```text
browser selection + private contribution
                    |
                    v
     core-api intake / quarantine / status
                    |
       internal queue or transactional outbox
                    |
                    v
 optional generation stage inside world-builder
                    |
                    v
     candidate gates -> human exact-hash review
                    |
                    v
          new immutable WorldRelease
```

The queue is an in-process development adapter and currently produces only mock-plan metadata to exercise status transitions. That is a contract simulator, not media inference. A durable deployment uses the planned transactional-outbox boundary and an isolated batch process within the `world-builder` workload; introducing another network service, broker, or database still requires an ADR and measured need. `zone-server` never invokes generation.

The Foundry preserves two independent layers:

- **Canonical world constraints:** deterministically normalized, licensed geodata and curator-authored rules defining coordinates, roads, parcels, footprints, envelopes, names, and factual place metadata.
- **Candidate content:** generic models, textures, materials, vegetation, and props proposed by deterministic procedural code or an optional reviewed model adapter.

Candidate content can fill a validated envelope; it cannot move or correct the envelope, invent a tenant, infer a road, copy a real façade, or change canonical feature provenance. Style and palette inputs produce replaceable visual proposals, not factual corrections. Original/manual assets use the same validation and approval path when destined for a world release.

Generic procedural interiors are also candidate content. Unless based on a separately rights-cleared survey, they are labeled `mock interior — not surveyed or verified`, cannot reproduce a real interior or private area, and never become a source for occupancy or building facts. Exterior imagery cannot establish hidden sides or interior geometry.

### Licensed street-imagery candidate path

The optional `npm run world:street-imagery` command is a bounded acquisition
and candidate-preparation entry point owned by `world-builder`; it is not a new
service and is not called by the browser, `core-api`, `zone-server`, Solo play,
or the deterministic release build. The command builds the checked-in world
pack, discovers a bounded set of observations through the current KartaView
adapter, and proposes at most one best view per canonical building from camera
position, heading, field of view, and distance. A proposal is not a correction
or a claim that the photograph depicts the selected building.

The acquisition boundary admits only public, active, provider-blurred
Vietnamese JPEG observations from allowlisted HTTPS origins. It bounds response
and decoder memory, validates media signatures and hashes, and reduces each
image to a content-addressed descriptor containing a deliberately muted palette
and coarse normalized vertical, horizontal, and opening rhythm. The descriptor
contains no source pixels, image URL, extracted text, logo, business identity,
coordinates, or inferred geometry. The in-process procedural provider then
creates a generic, unbranded GLB inside the immutable OSM-derived footprint and
height constraint. Canonical geometry, road/place names, occupancy, collision,
and navigation are never rewritten.

The resulting GLB, provider manifest, input-rights record, source/descriptor
hashes, CC BY-SA 4.0 output licence, attribution, and pending review state are
written only to the existing private content-addressed Foundry quarantine. The
operator receives a privacy-minimized summary; source image bytes and URLs are
not returned. Zero matches is a successful no-op. Automated checks cannot
approve the candidate, and provider-side blurring does not satisfy the face,
licence-plate, sensitive-detail, similarity, or rights gates. Promotion still
requires the exact-hash human-review path and a new immutable `WorldRelease`.

KartaView is the immediate optional hosted acquisition adapter. Panoramax is
the strategic self-hostable provider boundary, but no adapter or current
downtown Nha Trang coverage is claimed. Google Maps, Street View, Google Earth,
and Google imagery are prohibited inputs. The pipeline deliberately avoids
exact façade reconstruction because an image licence does not clear depicted
architecture, artwork, marks, people, or commercial-use rights.

### Provider-neutral boundary

A future media-producing `GeneratorPort` accepts a bounded semantic brief, canonical envelope, permitted input references, generation parameters, and seed. It returns an isolated candidate package plus provider/model response metadata. Provider SDKs, credentials, retention settings, and request formats remain inside a build-time adapter. They never enter domain packages, the browser, the `core-api` contribution-intake module, `zone-server`, or a release's runtime dependency graph. The current contribution module simulates this handoff with a deterministic local adapter that emits only a content-addressed `mock-generation-plan`; it generates no mesh or texture and leaves every substantive gate for review. A real implementation of the media-producing port remains a `world-builder` module.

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

The implemented first slice is a one-shot Node.js worker with a local filesystem object-store adapter. It verifies a pinned source snapshot; generates a compatibility whole-pack GLB, independent core-clipped `street-lod0` GLBs, semantic, whole-pack collision, connected road-graph navigation, deterministic walking and scooter/car/bus fleet spawns, tile/portal index, and quality documents; validates every GLB; writes an immutable manifest copy; updates only the selected local build-variant pointer; reports structured status; and exits. Base, development, and curator-inspection variants use disjoint generated public roots. The base variant is the production/package default and contains only the exact v1 manifest closure. Development assembles an exact v1/v2 catalogue and invokes the unapproved code-only visual-candidate stage only for v1; selecting v2 creates an unsaved temporary session. A separate optional operator command performs bounded licensed street-imagery acquisition, descriptor reduction, and generic candidate quarantine through KartaView; another explicit command can assemble a redacted v2 inspection closure without approving or publishing it. The release-builder container has no network access because acquisition and review are separate steps. The preview tile partitioner operates on one complete in-memory mesh and repeats embedded PNG textures, so incremental generation, shared KTX2 textures, collision/navigation tiling, and navmesh generation remain later worker work.

### `core-api`

A scale-to-zero-capable HTTP service containing modules for identity/session, release catalogue, player/profile, places/parcels, construction, inventory/economy, durable mobility, and Creator Foundry contribution intake/quarantine/status. Modules own tables/projections inside one PostgreSQL/PostGIS instance and communicate in process or through the outbox. Contribution intake may enqueue a build request but cannot execute an inference provider, approve candidates, or promote a release.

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
- The web client stores one bounded solo state in `localStorage`; the explicit offline-pack adapter stores verified pack metadata in IndexedDB and bytes in Cache Storage. Larger solo snapshots, journals, recovery records, cached release metadata, imported content, and private unsent creator drafts use IndexedDB with transactional migrations.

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

The current explicit offline-pack flow is separate from Solo Realm authority. A player requests the downtown pack, the installer resolves only unique same-origin artifact URLs inside the selected pack, enforces count/size limits, verifies declared byte sizes and SHA-256 digests, and writes to a versioned Cache Storage namespace. Installation metadata is committed to IndexedDB only after all artifacts pass; a failed install deletes its partial cache, and the service worker can satisfy subsequent world requests from the verified cache. This does not yet provide Solo Realm journaling, save export/import, or incomplete-save migration recovery.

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

Creator intake adds untrusted image, rights-attestation, public-display-name, session-authorization, private-quarantine, deletion, and queue boundaries. Browser-selected media is decoded, dimension-bounded, and re-encoded before upload to remove EXIF and unnecessary embedded metadata; the server independently validates supported media signatures, bytes, digests, quotas, and ownership of the contribution record. Raw portraits and source photos are never public read models, routine log fields, or hover images. Portraits are limited to the uploader or one explicitly consenting adult; minors, bystanders, licence plates, and sensitive or private details are rejected or redacted.

The planned media-producing Foundry adds build-input, external-provider, candidate-archive, similarity/privacy-classifier, reviewer, and promotion boundaries. Generator credentials stay in the build environment; prompts/recipes and source media follow least privilege and retention policy; candidates remain quarantined until exact-hash approval. Public credit is separately opted in and presented as `Visual contribution by {displayName}` without implying property ownership, animal ownership, business affiliation, endorsement, or authorship of canonical geodata.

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
