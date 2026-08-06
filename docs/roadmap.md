# Roadmap

The roadmap is ordered by risk and evidence, not dates. A stage begins only when the prior exit criteria are met or an explicit decision records the accepted debt. Each stage must leave a runnable, understandable increment rather than a collection of disconnected services.

## Delivery status — 2026-08-06

| Stage                        | Status                                              | Evidence in the runnable repository                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Next blocking gate                                                                                                                                                                                                                                                        |
| ---------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundation               | Complete for the repository scaffold                | Architecture, data/licensing, API, mod, security, operations, AI-pipeline, CI, functional-engine, local-save, core-API, and finite world-worker boundaries are implemented and tested.                                                                                                                                                                                                                                                                                                                                                                    | Public-product policy decisions remain intentionally open; they do not block the local preview.                                                                                                                                                                           |
| 1 — Data and overview proof  | Active; downtown corridor tiles now exist           | The planned v3 corridor covers approximately 34.8 km² at WGS84 `[109.179, 12.193, 109.22, 12.263]`. Pinned Geofabrik and Overture inputs deterministically produce 114 content-addressed 512 m `street-lod0` GLBs plus semantic, schema-4 presentation-aligned collision, complete bounded road-graph, source, attribution, index, and quality products. The importer includes 10 complete outer-only multipolygon relations, including Chợ Đầm.                                                                                                          | Support or correct the 15 inner-ring/incomplete relations still excluded, then add coarse render and tiled collision/navigation products, playable seam traversal evidence, and publication/curator gates.                                                                |
| 2 — Local exploration        | Active; v3 streaming and local movement implemented | Overview and street cameras stream the same verified v3 tiles. Walking, character focus, keyboard/touch movement, panning, pinch/focus gestures, asset-backed cosmetic traffic, and the logical vehicle slice remain available without generated primitive vehicle meshes. The router accepts all 11,278 v3 nodes and 12,928 pedestrian edges but stays inside the start-reachable component. Schema-4 Solo saves bind to v3 and reset retired v1/v2 state safely.                                                                                        | Keep online streaming within published budgets; the 81,817,908-byte render set already exceeds the 64 MiB offline installer cap. Add coarse LODs, streamed collision/navigation, IndexedDB recovery/export, reduced motion, and published traversal/performance evidence. |
| 3 — Parcels and construction | Active; source-driven compact buildings implemented | The photo-upload path is retired. The v3 `downtown-corridor-streaming@1.0.0` build retains source geometry and deterministic height/style evidence for 30,307 buildings. Its 114 presentation sidecars provide 30,806 fitted Kenney placements whose exact registered bounds also define gameplay-solid parts; mismatched shell fallback fails closed. Overture replaces 1,915 of 1,934 base OSM footprints, preserves 19 unmatched base footprints, and adds 28,373. Only five buildings have source heights; 30,302 heights remain explicitly inferred. | Complete parcel/site and construction rules, named-building labels, remaining relation/height corrections, coarse LOD, geographic/visual review, and promotion evidence.                                                                                                  |
| 4 — Shared downtown          | Not started                                         | The memory API is development scaffolding, not shared authority.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Durable PostgreSQL adapter, zone server, identity/policy decisions, and multiplayer capacity evidence.                                                                                                                                                                    |
| 5 — Measured expansion       | Active as an unpublished corridor coverage exercise | The v3 normalized closure contains 30,307 buildings, 2,781 roads, 1,901 places, 184 trees, 135 green spaces, 17 waters, and two beaches. It records exact Geofabrik and Overture provenance and lineage. The 114 render GLBs total 81,817,908 bytes; the 7,527,163-byte collision artifact remains whole-pack; all 235 artifacts total 112,641,556 descriptor bytes and remain an online-streamed planned set.                                                                                                                                            | Visual/traversal QA, source corrections, remaining relation support, tiled collision/navigation, lower-detail/transfer optimization, migration evidence, and Stage 1–4 promotion gates.                                                                                   |

Stage 2 traversal work is intentionally prototyped against the planned Stage 1 v3 corridor before that immutable job is promoted. This overlap shortens the rendering/gameplay feedback loop, but it does not waive Stage 1. The current `world-tile-index` binds independent `street-lod0` render artifacts and also carries deterministic continuity metadata over canonical projected features and the pedestrian centerline graph. The schema-4 whole-pack collision product follows all 30,806 admitted visible model parts at 0.01 m precision under 30,307 canonical IDs and supplies 12,928 cross-validated pedestrian centerline segments that cannot override visible solids. The bounded router now consumes the complete v3 graph but routes only within the start-reachable component. Render triangles are clipped to core cells with half-open ownership and matching seam signatures, but collision/navigation remain whole-pack, graph components are not assumed to connect, portals are not a navmesh, and the checks do not yet prove a gap-free playable physics boundary. Neither Stage 1 nor Stage 2 may exit until the reviewed release polygon, complete tiled release products, playable seams, provenance, publication, and traversal gates pass.

Stage 5 source/job preparation similarly starts early as an explicit evidence-gathering exercise. Its v3 pack is now the sole normal browser and no-argument build selection, but it remains planned/unpublished and cannot exit or be promoted until the earlier gates and expansion-specific review are complete. The v2 pack remains separately pinned for its exact curator-review contract only.

## Stage 0 — Foundation

### Outcomes

- Agree on requirements, architecture, data policy, API envelopes, mod boundary, and operations model.
- Establish repository conventions for plain JavaScript/JSDoc, JSON Schema, functional core, testing, security, and Vietnamese localization.
- Create CI/agent workflows that inspect, test, review, and release without granting unsafe secrets or permissions.
- Maintain the current Babylon/Express/engine foundation as an executable proof: its bounded `localStorage` Solo fallback, generated world render tiles, deterministic walking, and logical scooter/car/bus fleet preview are supported. Vehicle presentation accepts registered assets only; primitive/generated vehicle meshes are absent. The full v3 world is online-streamed rather than installable under the current offline-pack cap, and the memory store plus whole-pack collision/navigation products remain transitional.
- Maintain the provider-neutral AI World Foundry as an optional stage inside `world-builder`: licensed geodata stays canonical, candidates remain quarantined until automated gates and human approval, and no foundation-model training or fine-tuning occurs initially.
- Record unresolved legal, geographic, account, privacy, and hosting decisions.

### Exit criteria

- Foundation documents are internally linked and reviewed.
- The exact responsibilities of `world-builder`, `core-api`, `zone-server`, and static web delivery are accepted.
- Google-derived data is excluded from the canonical dataset.
- No AI generator provider/model is represented as adopted; deterministic procedural preview output remains staged and cannot become a release without the full promotion gates.
- The initial repo scaffold can be designed without inventing a fourth service or mixing renderer/database code into domain rules.

## Stage 1 — Nha Trang data and overview proof

### Outcomes

- Keep the planned `nha-trang-downtown-v3` corridor bounded to the reviewed approximately 34.8 km² WGS84 rectangle `[109.179, 12.193, 109.22, 12.263]`; any expansion requires a new immutable job and release.
- Register a legally reviewed source snapshot and original-art asset set.
- Build deterministic normalized roads, names, coast/parks, footprints, place anchors, parcels, and coverage metrics.
- Use bounded Overpass snapshots only as historical pilot/review fixtures. Reproduce the v3 source closure from the date-pinned Geofabrik Vietnam extract and the pinned Overture Buildings bbox without runtime provider access.
- Generate source-aware compact low-poly building archetypes while preserving one gameplay unit per canonical metre and reporting every inferred height, roof, and style decision.
- Publish a content-addressed manifest and close-overview game pack with Vietnamese labels and attribution; evaluate self-hosted PMTiles only for distant city navigation.
- Establish authored correction layers, stable-ID matching, and release diffs.
- Continue the Foundry candidate/provenance work with deterministic normalization, executable geometry/performance/similarity/privacy checks, human approval storage, and exact-hash promotion without selecting a required provider/model. The current worker already binds a job to an immutable approved manifest, retains its complete supply-chain record, bounds provider execution and output, and writes only to private quarantine.

The current preview advances this stage with a deterministic fixed-grid index over canonical UTM features and the pedestrian road-centerline graph. It records stable core/buffer memberships, three LOD descriptors, neighboring seams, and cross-boundary portals. `street-lod0` now binds a generated render artifact per tile; finished triangles are core-clipped and rebased to tile-centre UTM anchors with a half-open ownership rule. Its separate schema-4 collision grid indexes 0.01 m presentation-part rings and cross-validated pedestrian corridor metadata but remains whole-pack. `block-lod1` and `overview-lod2` remain `indexed-not-generated`, collision/navigation are not tiled, separate graph components are not joined, and the portal graph is not a pedestrian navmesh.

### Exit criteria

- A clean environment reproduces manifest/artifact hashes from the same registered inputs.
- Topology, bounds, Unicode, provenance, licence, attribution, and tile-range checks pass.
- Missing names/attributes, inferred values, and source freshness appear in a quality report.
- Babylon can orbit, zoom, switch camera modes, expose names in accessible DOM, and display attribution without calling restricted/public community tile infrastructure.
- A fixture candidate can be rejected or approved through the provider-neutral validation contract without changing canonical geodata; approval alone cannot mutate a published release.

### Non-goals

Street gameplay, construction, accounts, multiplayer, authoritative live traffic, municipal coverage outside the v3 downtown corridor, production model inference, foundation-model training, and fine-tuning.

## Stage 2 — Local-first exploration slice

### Outcomes

- Evolve the scaffolded browser PWA without React or TypeScript.
- Extend renderer-neutral camera/state across the Babylon close-overview and street cameras.
- Evolve the preview GLB/collision/navigation output into tiled LOD, pedestrian navmesh, and lane-level vehicle-graph products.
- Cross-fade between overview and street modes while preserving focus and bearing.
- Walk the reference route, operate the logical scooter/car/bus preview fleet, stop before exiting a vehicle, and reset safely; render only admitted asset-backed vehicle models.
- Preserve the versioned 256,000-byte `localStorage` fallback; add IndexedDB when snapshots, journals, offline-pack metadata, and imported content exceed that foundation boundary. Cache the shell outside `localStorage`; do not offer the full v3 closure as installed offline content until it fits or the explicit cap changes through review.
- Provide Vietnamese-first UI, English fallback, keyboard remapping, equivalent semantic touch controls, DOM-accessible place information, and reduced motion.

The runnable preview supports walking in Top-down and Street 3D plus a deterministic logical parked scooter, compact car, and city bus. The pure fleet rules reuse the fixed-step kinematic kernel; spawn rules, browser road-width and simplified collision checks, and presentation adapters remain separate. Fleet entities use zero-mesh logical pose anchors and never create primitive fallback vehicles. The drivable car presents an exact verified Kenney sedan; scooter and bus gameplay remains logical and unrendered until compatible registered models are admitted. One animated Mini Character follows the saved walking pose, a compact bottom-right locator centers and zooms to it without a floating label, and exact registered Car Kit vehicles move cosmetically on deterministic road-graph edges. Cube Pet followers are not instantiated. Cosmetic road cars are unsaved and non-colliding; they are not authoritative traffic simulation. Keyboard `E` and equivalent touch input enter the nearest eligible logical vehicle, and exit succeeds only at a complete stop. A schema-4 Solo checkpoint binds the realm to v3. Compatible retired v1/v2 saves keep camera mode but reset location, claims, and fleet state before spawning on foot. Top-down supports one-finger panning, anchored pinch zoom, double-tap focus, semantic keyboard/touch movement, and point-and-run routing over the full bounded v3 graph while respecting start-component reachability. The 7,527,163-byte schema-4 collision document tests the exact admitted visible model parts at 0.01 m precision; its 12,928 road-centerline segments are validation metadata and do not override visible solids. Distance-gated tile refresh follows the character; the renderer verifies tile sizes and hashes before Babylon decoding, bounds concurrent requests and residency, keeps prior geometry on tile failure, and disposes evicted containers. V3 has no whole-world render GLB: its 114 independent GLBs total 81,817,908 bytes, already beyond the 64 MiB installer cap. Online streaming and ordinary browser caching work, but complete installed-offline v3 play does not. These foundations do not complete compatible scooter and bus presentation, coarse LOD, collision/navigation streaming, a pedestrian navmesh or lane-level vehicle graph, swept oriented vehicle collision, save recovery, camera transitions, reduced-motion coverage, true public-transit routing/passenger service, authoritative traffic simulation, vehicle purchases, Shared Realm vehicle authority, performance evidence, or full accessibility gates.

### Exit criteria

- All local vertical-slice acceptance criteria in [requirements](requirements.md) pass.
- Browser restart, incomplete IndexedDB write, save migration, API absence, and offline-map tests recover safely.
- Reference traversal meets published transfer, memory, frame-time, tile-seam, and collision budgets.
- No shared service is required to complete the solo route.

### Non-goals

Shared economy or vehicle authority, vehicle purchases or durable ownership, true public-transit routing or passenger service, lane-level routing, swept oriented vehicle collision, traffic, public UGC, interiors, crowds, or photorealistic storefronts.

## Stage 3 — Parcels and construction game loop

### Outcomes

- Implement pure parcel, placement, resource ledger, construction phase, completion, and vehicle-ownership rules.
- Separate stable sites/parcels from time-bound place occupancy.
- Provide at least one generic café/hotel/shop-compatible blueprint flow on an eligible parcel.
- Import and validate data-only `.vinmod` packages in Solo Realm.
- Render construction and completed buildings consistently in both adapters.
- Export/import a checksummed solo save and preserve missing-mod placeholders.
- Keep the retired player photo and building-information workflows out of normal play; preserve source facts and art provenance in immutable semantic artifacts and validation reports, with asset selection limited to curator review.
- Map source footprint, height/levels, roof, category, and footprint shape to deterministic compact low-poly archetypes without changing canonical geometry.
- Register reusable CC0 building details, props, vegetation, and street furniture by exact pack version, digest, local bounds, anchors, and licence; do not stretch stock grid buildings over irregular source footprints.
- Keep the pinned Overture Buildings `2026-07-22.0` supplement for the exact v3 bbox only while its per-feature sources, ODbL obligations, conflicts, confidence, and stable IDs survive normalization.
- Keep v3 acquisition reproducible from the date-pinned Geofabrik Vietnam extract; retain exact bounded Overpass inputs only as historical small review fixtures.

The retired photo/Creator experiment remains historical code and private test
evidence only. The supported client neither prepares nor uploads media, and
the compatibility HTTP surface returns `410 Gone` before parsing a body. The
optional KartaView quarantine experiment is no longer on the delivery path and
cannot block source-driven building work. AI Foundry remains optional for
generic non-geographic candidates after a separate rights/cost/quality decision;
it is not required to generate the city.

### Exit criteria

- Decision/evolution replays are deterministic and property tests protect ledgers and build envelopes.
- Mods cannot execute code, fetch remote content, replace the world release, or exceed declared budgets.
- Every building reports canonical dimensions, source/inference basis, visual recipe/archetype, and asset provenance; a model or transform change must rebuild and version its presentation-aligned collision while never altering canonical geometry, navigation, or place facts.
- OSM/Overture coverage and conflict metrics, missing height/roof/name counts, source release, bbox, acquisition time, checksums, and attribution pass the release gate.
- The supported browser and API accept no building photos, portraits, animal photos, or other creator media.
- Every reused art component has compatible commercial/modification/redistribution rights and an exact registry entry.
- The gameplay never implies real ownership, endorsement, construction advice, or a current guaranteed tenant.
- Removing/upgrading a mod or world release has a tested, recoverable migration.

### Non-goals

Real-money value, public marketplace, executable scripting, player photo uploads, photo-to-3D reconstruction, arbitrary building geometry, exact commercial façade reconstruction, promoting solo gains into shared play, autonomous content publication, arbitrary recognizable-person avatars, foundation-model training, or fine-tuning.

## Stage 4 — Authoritative shared downtown

### Outcomes

- Deploy the modular core API, PostgreSQL/PostGIS, transactional outbox, and one zone server.
- Add anonymous sessions, account linking, snapshots, push/pull sync, realtime tickets, interest management, reconciliation, and periodic checkpoints.
- Make shared claims, construction, inventory, and vehicle ownership transactional and server authoritative.
- Add rate limits, audit events, abuse/moderation hooks, privacy/retention/deletion behavior, backups, and restore drills.
- Allow only server-approved mod hashes.

### Exit criteria

- Sixteen automated clients join, move, reconnect, and contend for one parcel without duplication; capacity results document progress toward 32 clients in one 512 m zone.
- Packet loss, stale/duplicate input, replayed durable commands, expired tickets, process drain, and database restart are tested.
- Solo economy/claims cannot cross into the Shared Realm.
- Staging meets the stated latency, tick, backup, observability, security, and cost gates.
- Public launch policy covers accounts, age, privacy, moderation, appeals, business corrections, trademarks, and UGC rights.

### Non-goals

Multi-region authority, a service per bounded context, cross-city seamless handoff, or permanent free hosting.

## Stage 5 — Content depth and measured expansion

### Candidate outcomes

- Curated original/licensed landmark models and improved accessibility/road detail.
- Adjacent immutable releases expanding downtown coverage through measured tiles.
- Expand the validated pinned Kenney Starter Kit catalogue with separately
  reviewed CC0 windows, doors, awnings, roof props, vegetation, and street
  furniture fitted inside canonical source envelopes.
- Pinned Overture Buildings and Geofabrik acquisition adapters with deterministic bbox extraction, source conflict reports, and no runtime provider dependency.
- Multi-zone handoff after one-zone profiling demonstrates need.
- Declarative quests, NPC schedules, traffic, an expanded vehicle roster, gamepad support, and true public-transit routing/passenger service.
- Public correction tooling with provenance review and owner removal requests.
- Measured Foundry-assisted generic asset production after provider/model terms, rights, quality, privacy, similarity, human-review throughput, and cost are demonstrated.

Each candidate must have its own performance, rights, moderation, migration, and operating-cost gate. Expansion is adjacent/versioned; it is not one unbounded scene or database migration.

The current checked-in exercise is `nha-trang-downtown-v3` /
`nha-trang-downtown-corridor-preview`. It covers the approximately 34.8 km²
WGS84 rectangle `[109.179, 12.193, 109.22, 12.263]` with a new immutable release
identity. The production browser, development browser, and no-argument build
use only this v3 pack; historical v1 inputs remain provenance, while v2 remains
available only through the exact curator-review command. Operators can build
the normal preview explicitly with:

```bash
npm run world:build -- data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json
```

The recorded v3 world build contains 30,307 buildings, 2,781 roads, 1,901 place
anchors, 184 trees, 135 green spaces, 17 waters, and two beaches. Pinned
Geofabrik and Overture source records carry exact timestamps, sizes, digests,
and permitted-use metadata. The build emits 114 independently addressed 512 m
`street-lod0` GLBs and no monolithic GLB. Ten complete outer-only multipolygon
relations, including Chợ Đầm, are imported; 15 inner-ring or incomplete
relations remain excluded. Only five source heights are present, and the
81,817,908-byte render set exceeds the 64 MiB offline installer cap. This
planned preview does not promote a release without the normal geographic,
visual, traversal, performance, migration, and human-review gates.

The earlier `nha-trang-core-v2` / `nha-trang-downtown-northwest-preview`
inputs remain immutable evidence for curator review. Their exact staging and
attestation contracts must not be retargeted to v3.

## Later ideas that require a new decision

- executable mod scripting or user shaders;
- public mod marketplace or paid creator economy;
- real-money purchases, advertising, booking, cryptocurrency, or NFTs;
- live commercial map/business feeds;
- player photo uploads or photo-derived building generation;
- procedural interiors at city scale beyond separately reviewed, explicitly labeled generic mock pilots;
- foundation-model training or model fine-tuning, which would require a separate decision and an item-level corpus limited to owned, explicitly training-licensed, or documented synthetic material derived from permitted inputs;
- adopting a specific generator provider/model as required infrastructure;
- multi-cloud active-active or multi-region authoritative simulation; and
- additional Vietnamese cities.

These are not commitments. They must not shape the initial domain or deployment until evidence justifies them.

## Cross-stage quality gates

Every stage checks:

- **scope:** improves the current playable slice;
- **data:** canonical geodata provenance, licence, attribution, privacy, confidence, deterministic release output, and exact-hash Foundry candidate lineage where applicable;
- **architecture:** three layers, realm isolation, functional core, and adapter boundaries;
- **compatibility:** schemas, releases, saves, mods, and migrations;
- **quality:** automated tests, Vietnamese text, accessibility, performance, supported browsers, generated-asset gates, and recorded human approval where applicable;
- **security:** untrusted inputs, server authority, secrets, rate limits, and dependency/artifact integrity; and
- **operations:** observability, rollback, backup where applicable, capacity, and actual cost.

A failed gate is resolved, explicitly deferred with an owner and consequence, or used to reduce scope. It is not hidden by broadening the architecture.
