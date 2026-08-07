# Product requirements

## 1. Purpose

Vincity is a browser-based open-world game set in a recognizable, licensed-data reconstruction of Nha Trang. Players should be able to explore from a top-down city view or a street-level 3D view, move on foot or by vehicle, and eventually build businesses on virtual parcels with other players.

The first product milestone is not a complete city or photorealistic simulation. It is a dependable local-first vertical slice that proves the world-data, rendering, traversal, persistence, and construction boundaries before public multiplayer.

The words **must**, **should**, and **may** describe required, recommended, and optional behavior.

## 2. Product truths

- Vincity is inspired by real geography, not a Google Maps replica.
- Real-world source data is incomplete and changes over time. The UI must not claim stronger accuracy or freshness than recorded provenance supports.
- Virtual parcel control has no connection to legal land ownership, tenancy, or endorsement by a real business.
- Exact façades, logos, branded interiors, and landmark models require explicit rights or original designs.
- Deterministically processed, licensed geodata is the canonical source of roads, parcels, footprints, names, coordinates, and other real-world facts. Procedural or AI output cannot replace, correct, or invent that geography.
- Generated content is an untrusted candidate until automated gates and a human curator approve its exact bytes for an immutable release.
- Solo play and shared play are separate realms with different trust models.
- Permanently free multiplayer hosting is not a requirement; portability and low idle cost are.

## 3. Initial geographic scope

The normal browser and no-argument world build now use the planned, unpublished `nha-trang-downtown-v3` corridor preview. Its version-controlled WGS84 bounds are `[109.179, 12.193, 109.22, 12.263]`, approximately 34.8 km² from the Chợ Đầm/northern downtown area through central Trần Phú to the southern Cầu Đá/An Viên corridor. These bounds and release identity are immutable inputs to this preview, but they are not a publication claim: geographic, visual, traversal, migration, and operating gates must still pass before a catalogue or realm may treat v3 as published. `nha-trang-core-v2` remains a separately pinned curator-review world and must not be silently relabelled as v3; v1 remains retired.

The deterministic v3 build currently reports 30,307 buildings, 2,781 roads, 1,901 places, 184 mapped trees, 135 green spaces, 17 water features, and 2 beaches. It emits 114 independently content-addressed 512 m `street-lod0` GLBs, 114 matched building-presentation sidecars, and no monolithic `render-glb`. Its complete pedestrian road graph contains 11,278 nodes and 12,928 edges, but those inputs are not a claim that every graph component connects to every other component. The importer includes 10 complete outer-only OSM multipolygon relations, including Chợ Đầm; 15 relations that require inner-ring or incomplete-geometry handling remain explicitly excluded. These are measured preview counts, not a guarantee that every real feature is mapped, current, or visually exact.

The release should include, where permitted data exists:

- road centerlines, names, hierarchy, intersections, and inferred or sourced widths;
- coastline, water, beaches, parks, and major pedestrian space;
- building footprints with sourced or clearly inferred massing;
- place anchors for tourist sites, cafés, hotels, retail, and vehicle shops;
- buildable parcel/site polygons distinct from current business occupancy; and
- sourced vegetation plus deterministic procedural vegetation in suitable land-use polygons.

The project does not promise that every road attribute, tree, shop, tenant, or building appearance is exact. Missing and inferred values must be measurable in a release quality report.

## 4. Users and modes

### Explorer

An explorer opens the application, sees Nha Trang with Vietnamese labels, switches between overview and street mode, walks or rides, and returns to the same solo state after restarting the browser.

### Builder

A builder selects an eligible virtual parcel, previews a data-only blueprint within its envelope, contributes game resources through simplified construction phases, and sees the resulting generic building in both modes.

### Shared-world player

A shared-world player authenticates anonymously or with a linked identity, joins an authoritative downtown realm, sees nearby players, and interacts with server-owned parcels and inventory.

### Curator or mod author

A curator proposes a source-backed correction. A mod author imports validated, data-only blueprints and original assets into a Solo Realm. Shared use requires server approval and an allowlisted content hash.

## 5. Functional requirements

### World and rendering

- **FR-WORLD-001:** The client must load an immutable world manifest before loading world tiles.
- **FR-WORLD-002:** The manifest must identify release ID, bounds, coordinate systems, asset URLs and hashes, schema versions, source registry, attribution, and compatibility requirements.
- **FR-WORLD-003:** The close overview must render the same generated game-world geometry as street mode through its Babylon.js adapter. A future distant city overview may use a renderer-neutral adapter over project-hosted or contractually permitted vector products, but live third-party tiles are not the playable world.
- **FR-WORLD-004:** Street mode must render through a Babylon.js adapter using streamed 3D, collision, and navigation assets.
- **FR-WORLD-005:** A shared camera state must preserve geographic center, bearing, and intended focus when crossing between modes. The first slice may use a short cross-fade rather than a continuous renderer.
- **FR-WORLD-006:** The client must stream detail by proximity and level of detail rather than loading the complete release.
- **FR-WORLD-007:** Road, sidewalk, building, and navigation geometry must join across tile boundaries within documented tolerances.
- **FR-WORLD-008:** Vietnamese names must be canonical. English names may be shown as fallback or optional secondary labels.
- **FR-WORLD-009:** The UI must expose data attribution, release date, coverage, and correction reporting.
- **FR-WORLD-010:** Top-down touch input must support a fresh one-finger pan, midpoint-anchored two-finger pinch zoom, and double-tap focus without reclassifying a finger left after a pinch as a new pan.
- **FR-WORLD-011:** The playable map must keep its primary city view unobstructed by large information cards. A compact bottom-right dock must expose the inactive Map/Street 3D destination and a character locator that returns to Top-down, centers the current player pose, and applies a close character-scale zoom.
- **FR-WORLD-012:** Moving or turning either camera must not make buildings, roads, or sidewalks visibly swim, shimmer, or flicker. The current preview must not allocate or restore a live shadow map; it uses directional and ambient lighting plus asset-authored shading in every movement state. A future shadow implementation requires representative visual regression evidence before it can replace this stable fallback.
- **FR-WORLD-013:** Browser startup must reveal a verified center set without waiting for every visible detailed overview tile. Remaining tiles must stream in the background under the existing concurrency and residency limits, while failures retain already visible verified geometry.
- **FR-WORLD-014:** The browser must not announce a 3D world as ready until Babylon has compiled and rendered its first complete city frame. The explicit loading presentation remains visible until that frame exists.
- **FR-WORLD-015:** The daylight panorama is a Street 3D background only. Top-down must use its clear-colour field outside the miniature terrain so the panorama's lower hemisphere can never read as ground beneath the city. Street 3D must crop and vertically offset the panorama so its main cloud band stays in the upper sky rather than sitting on the building or road horizon.
- **FR-WORLD-016:** The v3 corridor must provide a deterministic admitted Kenney presentation for every canonical building, streamed with resident render tiles rather than allocated city-wide at startup. Boundary references must deduplicate by stable instance ID. A tile may hide its procedural building shell materials only after its complete sidecar is verified and instantiated. Because schema-4 gameplay collision follows the admitted visible model bounds, a sidecar, template, or instantiation failure must reject the candidate tile and retain any prior resident tile; required-presentation startup failure must fail world readiness rather than expose a larger shell with smaller collision. Before walking or vehicle translation queries whole-release collision, the collision radius plus one maximum fixed step must be covered completely by resident tile cores; otherwise movement pauses, requests all intersecting edge or corner tiles, and resumes only after their complete verified presentation is resident. Canonical source envelopes, height evidence, identity, and provenance remain unchanged.

### Movement and vehicles

- **FR-MOVE-001:** A player must be able to spawn at a safe, versioned location, walk or sprint at rule-owned fixed-step speeds, stop, turn, and collide with simplified world geometry in both Top-down and Street 3D. Forward and backward movement must remain aligned with the player heading after either turn direction, and Top-down follow must not rebuild road tiles on every simulation step.
- **FR-MOVE-002:** The local slice must provide a deterministic parked fleet containing at least one scooter, compact car, and city bus. A player must be able to enter the nearest eligible vehicle, steer, accelerate, brake or reverse, reset safely, and exit only after stopping. The car is the fastest preview archetype, while the bus requires a wider eligible road. These are logical preview vehicles, not a claim of public-transit service or real vehicle behavior. Runtime presentation may use only exact registered assets: the renderer must not generate fallback vehicle meshes when a model is absent or rejected.
- **FR-MOVE-003:** Controls must support keyboard, remapping, reduced-motion settings, and touch controls that emit the same bounded semantic movement and enter/exit actions as keyboard input. Gamepad support may follow after the keyboard-and-touch slice.
- **FR-MOVE-004:** Shared clients send inputs; the zone server determines authoritative motion and validates impossible movement.
- **FR-MOVE-005:** Position checkpoints must be periodic and event-based, not a database write for every simulation tick.
- **FR-MOVE-006:** While walking, the client must render one local-player character at the rule-owned player pose. The exact registered local-player model is required presentation: missing, rejected, or unloadable player bytes fail world readiness instead of opening a world without its player. Street 3D must use a smaller renderer-only character scale than Top-down without changing position, collision, movement, or saved state. A compact “You” locator identifies and focuses it without placing a floating text marker above the in-world model. Entering a vehicle hides the walking character without changing player authority or saved position.
- **FR-MOVE-007:** Ambient road traffic and any future local animals may be deterministic cosmetic actors. Ambient traffic must use a bounded renderer-neutral roster of at most 64 simultaneous entries, with stable IDs and kinds but no presentation asset IDs; the current Nha Trang profile apportions stylized `small-vehicle` and `car` entries at 3:2. `small-vehicle` is a presentation placeholder, not a factual bicycle, motorbike, scooter, or real traffic observation. Cosmetic actors must be non-colliding, non-persistent, and explicitly separate from shared-world authority, ownership, and a lane-level traffic simulation. A rejected optional vehicle or ambient model must degrade only its own presentation; it cannot remove the required player or stop surviving cosmetic actors from updating. The current preview must not attach pet followers to the player.
- **FR-MOVE-008:** A primary click or tap on unoccupied walkable ground must build a deterministic pedestrian route over the complete admitted v3 road graph and make the walking character turn and run through its waypoints. The client validates and indexes the immutable graph once when the release loads, then reuses that private snapshot for pointer routes instead of rebuilding adjacency on every click. The pure router rejects more than the builder's defensive ceiling of 250,000 graph nodes or edges, while the browser's independent 8 MiB required-artifact gate remains the tighter end-to-end download bound. It must accept the current 11,278-node/12,928-edge product, choose only destinations reachable from the start component, and never invent a connection between disconnected components. Direct keyboard/touch movement, reset, vehicle use, asset selection, or a camera drag must cancel automatic running. Double-click/double-tap remains a camera-focus gesture, and automatic movement must stop safely when a route is unreachable or collision blocks progress.
- **FR-MOVE-009:** V3 walking collision must query the schema-4 whole-pack presentation-footprint index. Each canonical building ID owns one to four gameplay-solid rings derived offline from the exact pinned model-local X/Z bounds and the same position, yaw, and uniform scale used by its admitted visible sidecar placements. The rings, aggregate bounds, and pedestrian centerline metadata are deterministically represented at 0.01 m precision; canonical source envelopes remain separate geographic evidence. The 128 m grid is a bounded lookup accelerator only, and an exact player-circle-to-ring test decides occupancy. A visible building part always remains solid, so pedestrian corridor metadata cannot create a walk-through model. Before movement, the client must bind the collision origin, 30,307-building count, and 30,806-placement count to the manifest, reconstruct the complete expected obstacle-cell coverage, and match every corridor segment and width-expanded cell to the navigation graph; missing, extra, inconsistent, or forged data fails closed. Translation must additionally wait until the actor's next collision-query envelope is covered by resident presentation tiles, while turning and stopping remain available and automatic running waits rather than treating streaming as building collision. The trusted current-world selection independently requires collision schema 4, and the v3 release/recipe may never fall back to schema 1, 2, or 3. This does not establish a surveyed sidewalk, pedestrian navmesh, globally connected road graph, or tiled collision product.

The preview's rule-owned speed caps are 12 m/s for the scooter, 22 m/s for the compact car, and 15 m/s for the city bus. They are deterministic gameplay tuning values, not source-derived road limits, legal speed limits, routing advice, or a statement about safe real-world operation.

### Places, parcels, and construction

- **FR-SITE-001:** A stable site/parcel represents geometry and build rules. A place occupancy represents a time-bound observed tenant or category.
- **FR-SITE-002:** Place anchors must record source, observation time, category, localized name, confidence, and optional relationship to a parcel.
- **FR-SITE-003:** A placeholder may reserve a parcel for a category such as café, hotel, or vehicle shop without copying an unlicensed façade or implying endorsement.
- **FR-BUILD-001:** Building placement must validate parcel, setback/envelope, collision, blueprint version, and realm permissions.
- **FR-BUILD-002:** Initial construction uses deterministic game phases such as site preparation, structure, envelope, fit-out, and opening. It is gameplay, not real construction advice.
- **FR-BUILD-003:** The server must atomically enforce shared claims, resource consumption, ownership, and aggregate version.
- **FR-BUILD-004:** Completed buildings must use bounded, streamable assets and appear consistently in overview and street projections.

### AI World Foundry

- **FR-FOUNDRY-001:** A planned, provider-neutral AI World Foundry may propose generic models, textures, materials, vegetation, or prop candidates inside canonical site/building envelopes. It must not author real-world coordinates, road topology, parcel boundaries, place names, tenant facts, or source corrections.
- **FR-FOUNDRY-002:** The Foundry must be an optional stage of the `world-builder` workload, not a browser/runtime dependency, a fourth initial service, or an authority over geodata or player state.
- **FR-FOUNDRY-003:** Every candidate must record generator kind, provider, model or procedural generator ID, immutable version, prompt-or-recipe hash, all input rights, reviewed output licence and permissions, seed, and candidate artifact hash. Fields that do not apply to a deterministic procedural generator must be explicitly null rather than omitted.
- **FR-FOUNDRY-004:** Inputs must be owned, suitably licensed for the generator workflow, or synthetic with traceable ancestry. Restricted map content, unlicensed façades, private imagery, personal data, and unknown-rights inputs are prohibited.
- **FR-FOUNDRY-005:** Candidate generation may be nondeterministic, but seed and recipe provenance must be retained. Deterministic normalization and release builds operate on approved, content-addressed bytes; regenerating different bytes creates a new candidate and review.
- **FR-FOUNDRY-006:** Before review, automated gates must validate schema/file safety, finite geometry, coordinate frame, parcel/envelope fit, collision/navigation constraints, asset/performance budgets, prohibited visual similarity or marks, embedded text/metadata, and privacy-sensitive content.
- **FR-FOUNDRY-007:** Automated checks may reject or flag a candidate but cannot approve it. A named human curator must review rights, cultural fit, factual implications, visual similarity, privacy, and quality before the candidate can be promoted.
- **FR-FOUNDRY-008:** Approval binds the exact candidate hash, validation report, curator decision, and licence record. Approved content enters only a new immutable `WorldRelease`; generators cannot write directly to a published release or live realm.
- **FR-FOUNDRY-009:** The initial project must not train a foundation model or fine-tune a model. Any future fine-tuning requires a separate decision and may use only owned, explicitly licensed-for-training, or documented synthetic corpus items.
- **FR-FOUNDRY-010:** No model or provider is adopted by this decision. A provider/model adapter requires terms, privacy, security, retention, reproducibility, cost, and output-rights review before use.

### Source-driven building catalogue

- **FR-CITY-001:** Buildings come from registered, permitted open geodata snapshots. A canonical building retains its stable Vincity ID, upstream provenance, projected footprint, source attributes, inference rules, and confidence; a visual recipe cannot move or rewrite those facts.
- **FR-CITY-002:** Acquisition and expansion run asynchronously in `world-builder`. The browser never calls a live map or building provider, and a published release remains playable from same-origin, content-addressed assets without a provider account.
- **FR-CITY-003:** The v1/v2 pilots use bounded OpenStreetMap snapshots for roads, names, places, and building semantics. The v3 corridor uses a date-pinned Geofabrik Vietnam extract rather than a public Overpass service, plus a same-bounds pinned Overture Buildings release whose footprint infill retains per-feature source lineage, conflation evidence, and ODbL compliance.
- **FR-CITY-004:** Source `height`, `building:levels`, `min_height`, `building:part`, roof, name, address, and use attributes are retained when present and supported. Missing dimensions use deterministic versioned rules whose values, confidence, and rule IDs appear in semantic artifacts and quality reports.
- **FR-CITY-005:** The compact city-builder art layer selects a deterministic low-poly archetype inside each canonical envelope. It must record the recipe, seed, archetype, palette/kit provenance, canonical dimensions, and any presentation scale. Street and gameplay collision remain one unit per metre. Canonical envelopes remain geographic evidence, while the release-owned gameplay-solid building layer may use exact admitted presentation bounds inside those envelopes so visible gaps are traversable; this derived layer must never be represented as source geometry. A miniature overview is a camera/LOD presentation and never silently changes canonical metrics. A distance-dependent overview scale must transform the complete visible city layout together—including roads, buildings, pads, vegetation, vehicles, labels, and reviewed overlays—so road width, building size, and spacing retain one coherent visual proportion.
- **FR-CITY-006:** Real business and venue names remain time-bound occupancy observations rather than building identity, ownership, endorsement, or a promise that the tenant is current. Unnamed buildings remain honestly unnamed.
- **FR-CITY-007:** Normal play has no building-information button, dialog, or click-to-inspect action. Sourced place labels remain visible but non-interactive, and ordinary canvas taps/clicks remain available for ground navigation and camera gestures. Asset selection is enabled only in the separately packaged curator-review mode, while source facts, inference basis, art recipes, and attribution remain available in immutable world artifacts and validation reports.
- **FR-CITY-008:** The initial product has no player photo upload or photo-to-building generation flow. Retired prototype creator-upload routes fail closed and do not accept, parse, retain, queue, or publish media.
- **FR-CITY-009:** Reused art must be free for the intended commercial/modifiable/redistributable use and registered by exact source/version/digest/licence. Kenney CC0 city assets are eligible cosmetic components; stock grid buildings cannot replace or distort canonical Nha Trang footprints.
- **FR-CITY-010:** Enterable interiors remain separate generic gameplay spaces. Without a rights-cleared survey, they are explicitly labeled `mock interior — not surveyed or verified` and cannot claim the layout, access, or current occupants of the real building.
- **FR-CITY-011:** A registered beach polygon may render as canonical sand and admit bounded procedural palms. Any ocean continuation, mountain silhouette, or other scenery outside registered release geometry must be non-pickable, non-colliding, explicitly presentation-only, and marked `geographicTruth: false` until an approved coastline or elevation source is registered.

### Solo Realm and offline behavior

- **FR-SOLO-001:** If the API is unavailable during startup, the application must offer or enter a visibly identified Solo Realm without requiring authentication.
- **FR-SOLO-002:** The foundation may store one schema-versioned Solo Realm record of at most 256,000 bytes in `localStorage` when the API is unavailable. Once saves require larger snapshots, an append-only command journal, cached manifests/offline-pack metadata, or imported content, those records must move to IndexedDB. Map tiles, mods, and secrets must never be stored in `localStorage`.
- **FR-SOLO-003:** A service worker must cache the application shell. Full offline exploration is guaranteed only for an explicitly downloaded map pack or previously cached tiles.
- **FR-SOLO-004:** Solo saves must have schema versions, atomic migrations, backup/export, import validation, and recovery from an incomplete write.
- **FR-SOLO-005:** The client must not silently convert a disconnected Shared Realm into writable solo state.
- **FR-SOLO-006:** Solo currency, inventory, ownership, claims, vehicles, and construction progress must not merge into a Shared Realm.
- **FR-SOLO-007:** Blueprints and cosmetics may be imported to a shared account only after schema, asset, rights, safety, and server-rule validation.

The current bounded Solo state is schema version 4 and is bound to `nha-trang-downtown-v3`. Loading a recognized v1 schema-1/2 or v2 schema-3 state preserves only the compatible overview/street camera-mode preference; release-bound position, checkpoints, vehicle occupancy/fleet state, and parcel claims reset before the player respawns on foot at the v3 safe spawn. The persistence envelope remains version 1. The v3 render tiles alone total 81,817,908 bytes (about 81.8 MB), its whole-pack schema-4 collision artifact is 7,527,163 bytes, and all 235 online artifacts total 112,641,556 bytes. The complete set therefore exceeds the existing 64 MiB explicit offline-pack cap. The application shell and individually cached tiles may still work offline, but complete v3 offline exploration is not promised until a bounded regional pack or a separately reviewed budget change exists.

### Shared Realm

- **FR-SHARED-001:** Shared durable commands must include a unique command ID, actor, realm, aggregate, expected version, schema version, and payload.
- **FR-SHARED-002:** The API must handle command retries idempotently and return accepted, duplicate, conflict, or rejected outcomes.
- **FR-SHARED-003:** The first multiplayer milestone must support at least 16 test clients and target 32 concurrent players in one 512 m zone on the documented reference deployment.
- **FR-SHARED-004:** Realtime interest management must send only relevant zones/entities, with client prediction and interpolation separated from authority.
- **FR-SHARED-005:** Anonymous accounts must be linkable without changing durable player identity. Account linking must not merge conflicting realm economies.
- **FR-SHARED-006:** Public multiplayer requires rate limits, moderation hooks, audit events, account deletion behavior, and a defined privacy/retention policy.

### Localization and accessibility

- **FR-I18N-001:** `vi-VN` is the canonical authored locale; `en` is the first fallback. Vietnamese text must remain Unicode NFC with diacritics.
- **FR-I18N-002:** UI strings, content strings, units, dates, and number formats must not be hard-coded in renderer or domain modules.
- **FR-A11Y-001:** Core menus and map-mode controls must be keyboard usable with visible focus, semantic labels, sufficient contrast, and reduced-motion support.
- **FR-A11Y-002:** Essential parcel and place information must have a non-canvas DOM representation usable by assistive technology.

### Mods and corrections

- **FR-MOD-001:** Initial player-installed/public mods must be declarative packages containing JSON, localized text, and approved asset formats. Executable uploaded code is prohibited. Trusted built-in JavaScript modules are application source, not public mods.
- **FR-MOD-002:** Solo mods must be validated, namespaced, versioned, size bounded, and stored separately from the immutable world release.
- **FR-MOD-003:** A Shared Realm must load only server-approved mod versions identified by a content hash.
- **FR-DATA-001:** Map corrections must change a source/authored layer and generate a new release; generated tiles must never be edited directly.

## 6. Non-functional requirements

- **NFR-PERF-001:** The vertical slice targets 30 frames per second at 1080p on the documented mid-tier reference laptop under the standard traversal route. Overview interaction targets 50 frames per second.
- **NFR-PERF-002:** The initial interactive route should transfer no more than 10 MiB compressed, excluding an explicitly requested offline map pack. Budgets must be measured in CI once assets exist.
- **NFR-PERF-003:** Active street rendering should remain below 1 GiB browser memory on the reference route, with bounded tile and asset caches.
- **NFR-NET-001:** Under the reference region and load, durable API requests target p95 below 300 ms excluding cold starts; realtime snapshots target p95 delivery below 200 ms. Measurements must state network conditions.
- **NFR-DATA-001:** Identical registered inputs, tool versions, configuration, and seed must produce identical release manifests and content hashes.
- **NFR-DATA-002:** Generated candidates must never make the canonical geodata build depend on an external model response. Given the same canonical layers and exact approved candidate bytes, the release pipeline must remain reproducible.
- **NFR-SEC-001:** All boundary inputs require size limits, schema validation, authorization where applicable, and safe failure behavior.
- **NFR-PORT-001:** Backend workloads must be OCI-container deployable and avoid provider-specific domain code. Object storage, identity, queue/outbox dispatch, and secrets use ports/adapters.
- **NFR-OPS-001:** Static solo hosting may scale to zero. Documentation must not claim that persistent multiplayer is free.
- **NFR-OBS-001:** Services must emit structured logs with request/session correlation, metrics, and health/readiness signals without secrets or precise movement history.
- **NFR-TEST-001:** Domain rules must be replayable and deterministic. Public schemas need valid, invalid, and compatibility fixtures.

## 7. Vertical-slice acceptance

The local-first slice is complete when:

1. a reproducible build promotes one immutable Nha Trang downtown release with attribution and a quality report; the currently staged v3 preview does not satisfy this item merely by building successfully;
2. a player can pan, pinch, and focus its overview, move the local character with keyboard or touch in either camera mode, tap or click walkable ground to run there through deterministic road-graph waypoints, use the compact character locator to return to a close Top-down focus without road flicker, cross into street mode, walk a documented route, enter the nearest eligible logical scooter, compact car, or city bus, stop before exiting, and return to overview without losing geographic context; any visible vehicle uses an exact registered asset rather than generated fallback geometry;
3. road names supplied by approved sources render correctly in Vietnamese, missing details are reported, and tile seams do not create blocking gaps on the test route;
4. at least 25 permitted-source place/tourist anchors across the selected polygon are represented as factual anchors or generic placeholders;
5. one eligible parcel accepts a blueprint and advances through deterministic construction phases in a Solo Realm;
6. reload, browser restart, API failure, and an offline cached-map run preserve or safely recover the solo save;
7. data licences, source checksums, transformations, asset rights, and visible attribution pass automated checks; any generated asset additionally has complete Foundry provenance, automated reports, and human approval;
8. performance, accessibility, localization, and supported-browser results are published with the release.

The current foundation's schema-4 bounded `localStorage` save satisfies the initial fallback in FR-SOLO-002. Its server-memory `player-state` endpoint is development scaffolding and does not provide durable sync or Shared Realm authority. Journaling, IndexedDB migration, export/recovery, a complete v3 offline pack, and server durability remain later acceptance work.

The current foundation implements provider-neutral generation-request and asset-candidate validation contracts plus deterministic procedural massing and embedded texture generation. The normal v3 base and development manifests contain no generated-candidate descriptor or candidate bytes. The separately packaged v2 curator-review path remains pinned to its exact v2 release/pack and requires explicit inspection; the locked promotion command still requires an Ed25519 attestation from the checked curator trust root binding exact candidate, validation, provenance, input-rights, and output-licence hashes before it can stage a distinct rebuilt release. That registry initially trusts nobody. There is no adopted AI provider/model, trained or fine-tuned model, promoted default generated release artifact, or automated human approval. A release may ship entirely with licensed geodata and original/manual or procedural assets.

The current direction retires the earlier Creator Foundry photo experiment and the interim normal-play building-information drawer. Place labels remain visual references, ordinary clicks remain navigation gestures, and source facts stay in immutable artifacts and curator-only inspection. The browser does not prepare, store, or upload photos. The world builder instead maps registered building footprints and metrics to deterministic compact low-poly archetypes. Retired intake routes fail closed during their compatibility window; archived prototype modules and records are not part of the supported player workflow or release pipeline. Browser startup also removes the retired IndexedDB photo-draft database with a versioned, retryable privacy cleanup that marks completion only after deletion succeeds.

The first multiplayer slice is separately complete when 16 automated clients can join one zone, move under server authority, reconnect, observe one another, and contend for a parcel without duplication or cross-realm import.

## 8. Explicit non-goals for the first release

- Copying Google Maps, Google Street View, Google imagery, or Google business data.
- Full Nha Trang municipal coverage outside the bounded downtown corridor, or a guarantee that every tree, shop, tenant, lane, or building is current.
- Photorealistic storefronts, interiors, full traffic simulation, crowds, combat, police, weather, or public transit simulation.
- Public photo uploads, biometric identity claims, arbitrary-person NPC creation, city-scale interiors, autonomous creator publication, or a public generated-asset marketplace.
- Autonomous generation or publication of real-world facts, exact façades, recognizable branded trade dress, or assets that bypass human review.
- Foundation-model training, initial fine-tuning, or adopting a specific generator/model as a required platform dependency.
- Seamless globe-to-interior zoom in one renderer.
- Real navigation, autonomous vehicle control, or safety-critical routing.
- Real property rights, real-money trading, cryptocurrency, NFTs, advertising listings, or commercial booking.
- Executable mods, arbitrary user shaders, remote mod code, or an open public asset marketplace.
- A service per bounded context, distributed databases, or multi-region active-active multiplayer.
- A guarantee of permanent zero-cost cloud operation.

## 9. Decisions required before public multiplayer

- final pilot polygon and reviewed source registry;
- account, age, privacy, retention, deletion, moderation, and appeal policies;
- trademark and business-name presentation policy;
- capacity and cost envelope for the first hosted region;
- backup/recovery objectives and customer-support ownership;
- terms for future user-created blueprints, translations, and imported data-only mods; and
- if generated candidates will be used, the reviewed provider/model terms, input/reference rights, retention policy, validation thresholds, curator responsibility, and approved output licence.
