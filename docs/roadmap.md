# Roadmap

The roadmap is ordered by risk and evidence, not dates. A stage begins only when the prior exit criteria are met or an explicit decision records the accepted debt. Each stage must leave a runnable, understandable increment rather than a collection of disconnected services.

## Delivery status — 2026-08-03

| Stage                        | Status                                                                                                                                               | Evidence in the runnable repository                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Next blocking gate                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundation               | Complete for the repository scaffold                                                                                                                 | Architecture, data/licensing, API, mod, security, operations, AI-pipeline, CI, functional-engine, local-save, core-API, and finite world-worker boundaries are implemented and tested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Public-product policy decisions remain intentionally open; they do not block the local preview.                                                                                                                                                                                                                                                                                                         |
| 1 — Data and overview proof  | Active; preview render tiles now exist                                                                                                               | A pinned, reviewed-for-preview OSM snapshot deterministically builds 11 content-addressed, core-clipped `street-lod0` GLBs plus semantic, collision, road-graph, source, attribution, and quality products. Its fixed-grid index binds those render products and records processing-buffer membership, remaining LOD metadata, seam references, and cross-boundary pedestrian portals. Triangle-boundary signatures provide preview physical render-seam evidence. Babylon presents source-backed Vietnamese road/place names in accessible DOM.                                                                                                                                                                                                                                                                            | Replace the 0.17 km² fixture rectangle with the reviewed pilot polygon; add authored corrections/release diffs, coarse render and tiled collision/navigation products, playable seam traversal evidence, and publication/curator gates.                                                                                                                                                                 |
| 2 — Local exploration        | Active; render-streaming and local-fleet slices implemented                                                                                          | Overview and street cameras share independently verified render tiles without drawing the compatibility monolith. The Solo preview adds fixed-step walking and a pure deterministic parked scooter/car/bus fleet, generated mock visuals and spawns, nearest-vehicle keyboard/touch entry, archetype speed and road-width rules, stop-before-exit, safe reset, version-2 fleet checkpoints with deterministic version-1 migration, remapping, and an offline browser reload.                                                                                                                                                                                                                                                                                                                                                | Add coarse render LODs, streamed collision/navigation, a pedestrian navmesh and lane-level vehicle graph, swept oriented vehicle collision, camera focus/bearing transitions, Solo Realm IndexedDB journaling/recovery/export, reduced motion, true public-transit routing/passenger service, traffic, vehicle purchases, Shared Realm vehicle authority, and published traversal/performance evidence. |
| 3 — Parcels and construction | Active; direct building mockup flow, creator intake, offline Foundry contracts, quarantined 3D candidate paths, and a curator-inspection slice exist | A building or sourced place label opens an English-first photo drawer and offers three deterministic envelope-bound overlays whose only photo-derived input is a sampled colour. Separately, the optional KartaView batch can discover bounded licensed imagery, propose canonical-building matches, reduce images to muted palette/coarse rhythm cues, and create generic CC BY-SA envelope-bound GLBs only in private quarantine. The bounded v2 pilot quarantined one candidate; an explicit operator command can now normalize and metadata-redact it into an isolated loopback-only v2 inspector. The report and model load only on an explicit preview action, and the UI exposes no approval or publication operation. None is an exact façade reconstruction, approved asset, map correction, or published release. | Stable parcel/site and pure placement/economy rules; durable quarantine/outbox and persisted Solo recipe choices; completed imagery-rights/privacy/similarity human review, Panoramax self-hosted capture pilot, reviewed inference or photogrammetry adapter, real attestation storage, exact-hash release promotion, interiors, and rigged runtime assets.                                            |
| 4 — Shared downtown          | Not started                                                                                                                                          | The memory API is development scaffolding, not shared authority.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Durable PostgreSQL adapter, zone server, identity/policy decisions, and multiplayer capacity evidence.                                                                                                                                                                                                                                                                                                  |
| 5 — Measured expansion       | Active as an unpublished build exercise; promotion remains blocked                                                                                   | The checked-in `nha-trang-core-v2` registry, exact OSM snapshot, and seeded job build a combined downtown-and-northwest preview over `[109.1927, 12.239, 109.199, 12.2441]` without changing v1. Its recorded build contains 65 buildings, 91 roads, 157 place anchors, 12 distinct road names, and 24 independent render tiles; all 25 GLBs and tile bounds/seams pass. The development client can select v2 with temporary state that cannot touch the v1 save. A distinct curator build can inspect one redacted licensed candidate without making it a game asset. Production packaging remains allowlisted to the exact base v1 manifest closure.                                                                                                                                                                      | Complete geographic/visual QA, playable traversal evidence, source correction and release-diff review, migration/catalogue design, operating-cost evidence, and the remaining rights/privacy/similarity and signed curator gates. Stage 1–4 publication evidence still blocks promotion.                                                                                                                |

Stage 2 traversal work is intentionally prototyped against the small Stage 1 preview before the final pilot polygon is promoted. This overlap shortens the rendering/gameplay feedback loop, but it does not waive Stage 1. The current `world-tile-index` binds independent `street-lod0` render artifacts and also carries deterministic continuity metadata over canonical projected features and the pedestrian centerline graph. Render triangles are clipped to core cells with half-open ownership and matching seam signatures, but collision/navigation remain whole-pack, its portals are not a navmesh, and the checks do not yet prove a gap-free playable physics boundary. Neither Stage 1 nor Stage 2 may exit until the final polygon, complete tiled release products, playable seams, provenance, publication, and traversal gates pass.

Stage 5 source/job preparation similarly starts early as an explicit evidence-gathering exercise. It tests bounded expansion and immutable versioning while Stages 1–4 remain incomplete; it cannot exit, become the browser default, or promote a release until those earlier gates and the expansion-specific review are complete.

## Stage 0 — Foundation

### Outcomes

- Agree on requirements, architecture, data policy, API envelopes, mod boundary, and operations model.
- Establish repository conventions for plain JavaScript/JSDoc, JSON Schema, functional core, testing, security, and Vietnamese localization.
- Create CI/agent workflows that inspect, test, review, and release without granting unsafe secrets or permissions.
- Maintain the current Babylon/Express/engine foundation as an executable proof: its bounded `localStorage` Solo fallback, verified offline-pack path, generated render tiles, and deterministic walking plus scooter/car/bus fleet preview are supported, while the memory store and whole-pack collision/navigation products remain transitional.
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

- Select and commit the `nha-trang-core` polygon, at most 2 km² around the central Trần Phú/downtown corridor.
- Register a legally reviewed source snapshot and original-art asset set.
- Build deterministic normalized roads, names, coast/parks, footprints, place anchors, parcels, and coverage metrics.
- Publish a content-addressed manifest and close-overview game pack with Vietnamese labels and attribution; evaluate self-hosted PMTiles only for distant city navigation.
- Establish authored correction layers, stable-ID matching, and release diffs.
- Continue the Foundry candidate/provenance work with deterministic normalization, executable geometry/performance/similarity/privacy checks, human approval storage, and exact-hash promotion without selecting a required provider/model. The current worker already binds a job to an immutable approved manifest, retains its complete supply-chain record, bounds provider execution and output, and writes only to private quarantine.

The current preview advances this stage with a deterministic fixed-grid index over canonical UTM features and the pedestrian road-centerline graph. It records stable core/buffer memberships, three LOD descriptors, neighboring seams, and cross-boundary portals. `street-lod0` now binds a generated render artifact per tile; finished triangles are core-clipped and rebased to tile-centre UTM anchors with a half-open ownership rule. `block-lod1` and `overview-lod2` remain `indexed-not-generated`, collision/navigation are not tiled, and the portal graph is not a pedestrian navmesh.

### Exit criteria

- A clean environment reproduces manifest/artifact hashes from the same registered inputs.
- Topology, bounds, Unicode, provenance, licence, attribution, and tile-range checks pass.
- Missing names/attributes, inferred values, and source freshness appear in a quality report.
- Babylon can orbit, zoom, switch camera modes, expose names in accessible DOM, and display attribution without calling restricted/public community tile infrastructure.
- A fixture candidate can be rejected or approved through the provider-neutral validation contract without changing canonical geodata; approval alone cannot mutate a published release.

### Non-goals

Street gameplay, construction, accounts, multiplayer, live traffic, the whole city, production model inference, foundation-model training, and fine-tuning.

## Stage 2 — Local-first exploration slice

### Outcomes

- Evolve the scaffolded browser PWA without React or TypeScript.
- Extend renderer-neutral camera/state across the Babylon close-overview and street cameras.
- Evolve the preview GLB/collision/navigation output into tiled LOD, pedestrian navmesh, and lane-level vehicle-graph products.
- Cross-fade between overview and street modes while preserving focus and bearing.
- Walk the reference route, operate the generated scooter/car/bus mock fleet, stop before exiting a vehicle, and reset safely.
- Preserve the versioned 256,000-byte `localStorage` fallback; add IndexedDB when snapshots, journals, offline-pack metadata, and imported content exceed that foundation boundary. Cache the shell and an explicit offline map pack outside `localStorage`.
- Provide Vietnamese-first UI, English fallback, keyboard remapping, equivalent semantic touch controls, DOM-accessible place information, and reduced motion.

The runnable preview already supports walking and deterministic parked scooter, compact-car, and city-bus mock vehicles. The pure fleet rules reuse the fixed-step kinematic kernel; the generated spawn rules, browser road-width and simplified collision checks, and generated mock visuals remain separate adapters. Keyboard `E` and the equivalent touch action enter the nearest eligible parked vehicle, each archetype can accelerate, brake/reverse, and steer, and exit succeeds only at a complete stop. The car has the highest gameplay speed cap, while the bus is constrained to wider preview roads. A version-2 Solo checkpoint records the bounded fleet, and legacy version-1 saves migrate deterministically back to walking before the immutable release reconstructs the fleet. The settings dialog persists remapped keyboard actions locally. The renderer verifies tile sizes and hashes before Babylon decoding, bounds concurrent requests and residency, keeps prior geometry on tile failure, and disposes evicted containers. The explicit offline-pack button installs the complete manifest artifact closure into Cache Storage, records metadata in IndexedDB, cleans partial installs, and is exercised by a real offline browser reload. These foundations do not complete coarse LOD, collision/navigation streaming, a pedestrian navmesh or lane-level vehicle graph, swept oriented vehicle collision, save recovery, camera transitions, reduced-motion coverage, true public-transit routing/passenger service, traffic, vehicle purchases, Shared Realm vehicle authority, performance evidence, or full accessibility gates.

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
- Optionally pilot one generic envelope-bound asset candidate through a reviewed procedural or AI adapter; using original/manual assets remains a complete supported path.
- Exercise the licensed street-imagery boundary through bounded KartaView acquisition and a privacy-minimized muted-palette/coarse-rhythm descriptor; retain the resulting generic CC BY-SA candidate only in private quarantine without changing canonical OSM geometry or names.
- Evolve the active Creator Foundry intake slice without changing the workload count: `core-api` owns session-authorized intake/quarantine/status/deletion, while optional asynchronous generation remains a module in `world-builder`.

The active contribution slice proves selection, privacy-safe preparation,
rights/consent validation, IndexedDB fallback, API quarantine, queue state, and
a deterministic mock plan. The separate offline worker also proves provider
admission, immutable provenance, bounded orchestration, and private
content-addressed candidate storage. The additional KartaView operator path
proves bounded public/provider-blurred imagery admission, view-and-distance
matching proposals, non-reconstructive descriptor reduction, and generic
procedural GLB quarantine in tests. Its first live invocation queried one item,
admitted none, and produced no candidate, correctly treating that result as a
successful fail-closed no-op. Any admitted candidate embeds no source
pixels, URLs, text, logos,
business identity, or inferred geometry, and it does not change OSM-derived
footprints, heights, roads, or names. Its candidates remain CC BY-SA 4.0,
pending, private, and subject to attribution, share-alike, privacy, similarity,
rights, and exact-hash human review. It does not yet run image-to-3D inference
or multi-photo reconstruction, generate enterable 3D interiors, approve or
publish a candidate, create a public attribution badge, rig an avatar/pet/animal,
or implement companion-follow behavior. Those outputs remain blocked on their
specific licence, privacy, quality, gameplay, moderation, and release gates;
accepting metadata for an asset kind is not completion of its runtime feature.

### Exit criteria

- Decision/evolution replays are deterministic and property tests protect ledgers and build envelopes.
- Mods cannot execute code, fetch remote content, replace the world release, or exceed declared budgets.
- Any generated pilot records provider/model/generator version, prompt-or-recipe hash, input rights, output licence, seed, automated reports, human approval, and exact artifact hash before entering a new release.
- Contribution source media is private and deletable under the documented retention policy; source images, faces, licence plates, sensitive details, and raw selfies cannot leak into logs, public read models, hover cards, or release artifacts.
- Public credit, when separately opted in and approved, reads `Visual contribution by {displayName}` and cannot imply ownership, business affiliation, sponsorship, endorsement, or source-data authorship.
- The gameplay never implies real ownership, endorsement, construction advice, or a current guaranteed tenant.
- Removing/upgrading a mod or world release has a tested, recoverable migration.

### Non-goals

Real-money value, public marketplace, executable scripting, arbitrary building geometry, exact commercial façade reconstruction from street imagery, promoting solo gains into shared play, autonomous content publication, arbitrary recognizable-person avatars, foundation-model training, or fine-tuning.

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
- Multi-zone handoff after one-zone profiling demonstrates need.
- Declarative quests, NPC schedules, traffic, an expanded vehicle roster, gamepad support, true public-transit routing/passenger service, and creator workflows.
- Public correction tooling with provenance review and owner removal requests.
- Measured Foundry-assisted generic asset production after provider/model terms, rights, quality, privacy, similarity, human-review throughput, and cost are demonstrated.
- A self-hosted Panoramax capture and acquisition pilot after contributor grants, item-level licences, privacy controls, and actual downtown Nha Trang coverage are demonstrated.

Each candidate must have its own performance, rights, moderation, migration, and operating-cost gate. Expansion is adjacent/versioned; it is not one unbounded scene or database migration.

The first checked-in exercise is `nha-trang-core-v2` /
`nha-trang-downtown-northwest-preview`. It combines the current downtown area
with a northwest extension inside WGS84 bounds
`[109.1927, 12.239, 109.199, 12.2441]`, using a separately registered ODbL
snapshot and a new immutable release identity rather than modifying v1. The
browser and no-argument build remain on v1. Operators can stage the v2 preview
with:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

They can run optional candidate preparation against the same job with:

```bash
npm run world:street-imagery -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

The second command does not publish or approve anything: any generated result
stays in private quarantine with review `pending`. The v2 run at
`2026-08-03T01:43:58Z` queried three items, admitted and matched one, and
quarantined one generic candidate with no failure. The recorded v2 world build
contains 65 buildings, 91 roads, 157 place anchors, 12 distinct road names, and
24 independent `street-lod0` tiles. Neither result changes the browser default,
promotes a release, or constitutes geographic or visual acceptance.

## Later ideas that require a new decision

- executable mod scripting or user shaders;
- public mod marketplace or paid creator economy;
- real-money purchases, advertising, booking, cryptocurrency, or NFTs;
- live commercial map/business feeds;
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
