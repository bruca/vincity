# Repository instructions for AI agents

These instructions apply to the entire repository. A more specific `AGENTS.md` may refine them for a subtree. User instructions take priority.

## Start here

Before changing a subsystem, read the relevant documents in `docs/` and any matching skill under `.agents/skills/` completely. Treat these as the current contracts:

- `docs/requirements.md` defines scope and acceptance criteria.
- `docs/architecture.md` defines boundaries and dependency direction.
- `docs/data-sources.md` is mandatory for map, place, imagery, terrain, or generated content.
- `docs/software-policy.md` defines the free/open-source dependency and optional-service boundary.
- `docs/api.md` defines HTTP, command, event, sync, and realtime envelopes.
- `docs/modding.md` defines the untrusted-content boundary.
- `docs/operations.md` defines deployment and configuration expectations.

When documents disagree, stop and resolve the contract in the same change rather than choosing silently.

## Architecture invariants

1. Keep `WorldRelease`, `WorldInstance`, and `ZoneSession` separate.
2. Never mutate an already published world release. Publish a new release and migration report.
3. Never merge Solo Realm currency, ownership, inventory, or construction progress into a Shared Realm.
4. The server is authoritative for shared movement, ownership, construction, and economy.
5. Keep the domain independent of MapLibre, Babylon.js, IndexedDB, HTTP, WebSocket, PostgreSQL, and cloud SDKs.
6. Keep the initial backend to three deployable workloads: `world-builder`, `core-api`, and `zone-server`. Static web/CDN content is not a workload.
7. Use a transactional outbox before adding a message broker. Do not add Kafka, Redis, a database per service, or a new network service without an ADR and measured need.
8. Treat clients, local saves, map imports, mods, and timestamps supplied by clients as untrusted input.

## JavaScript conventions

- Write standards-based ECMAScript modules in plain JavaScript. Do not add TypeScript, TSX, JSX, React, decorators, or a compile-time-only type system.
- Use JSDoc plus checked JavaScript (`// @ts-check` where supported) for public types and function contracts.
- Define wire formats with JSON Schema. JSDoc is developer guidance; schemas are the runtime authority.
- Prefer small pure functions and immutable values. A domain decision has the shape `decide(state, command) -> result`, and state reconstruction has the shape `evolve(state, event) -> state`.
- Inject clocks, random sources, ID generation, storage, and network functions. Domain code must be deterministic under a supplied seed and inputs.
- Return explicit result values for expected domain failures. Reserve thrown errors for programmer errors or unavailable infrastructure at adapter boundaries.
- Keep modules focused. Avoid generic `utils` dumping grounds and speculative abstractions.
- Library-specific objects must remain inside adapters created by functions such as `createMapLibreOverviewAdapter` and `createBabylonStreetAdapter`.

## Coordinates, identifiers, and time

- Source and interchange geometry uses WGS84 longitude/latitude (`EPSG:4326`).
- Web map tile addressing uses Web Mercator (`EPSG:3857`).
- Nha Trang gameplay simulation uses meters in UTM zone 49N (`EPSG:32649`) plus a rebased Babylon local origin.
- Never pass an unlabelled pair of numbers as a coordinate. Include the coordinate reference system in types, manifests, and fixtures.
- Use opaque stable IDs. Preserve upstream IDs as provenance, not as the only game identity.
- Durable IDs are ULIDs unless a documented external contract requires another form.
- Wire timestamps are UTC RFC 3339 strings. Server time determines shared-world ordering; client time is diagnostic only.
- Normalize authored Vietnamese text to Unicode NFC and preserve diacritics.

## World-data rules

- Do not scrape, trace, screenshot, bulk-download, or derive map geometry, businesses, trees, façades, or 3D models from Google Maps, Street View, or Google imagery.
- Do not use `tile.openstreetmap.org` as a game tile backend or offline tile source. Build and host permitted extracts or use a provider whose terms allow the intended use.
- Every imported feature must link to a source-registry entry containing licence, attribution, acquisition time, checksum, and permitted uses.
- Keep source layers and transformations reproducible. Never hand-edit generated tiles.
- Mark inferred widths, heights, tree placement, and other defaults with confidence and rule identifiers.
- Real business names are occupancy observations, not permanent parcel identity. Do not imply endorsement or real property ownership.
- Reject assets with unknown or incompatible rights. AI generation does not remove copyright, trademark, privacy, or provenance obligations.
- Treat procedural and model-generated output as quarantined asset candidates, never as geographic truth. A generator may not move roads, parcels, place anchors, or source-derived envelopes.
- Record the generator/provider, model and checkpoint version, prompt or recipe hash, seed, input rights and digests, output hash, and review decision. Human approval is required before a candidate enters an immutable world release.

## Offline, multiplayer, and mods

- Preserve the foundation's schema-versioned `localStorage` Solo Realm fallback, bounded to 256,000 bytes. Use IndexedDB when saves require larger snapshots, journals, cached manifests, offline-pack metadata, or imported content; never put map tiles, mods, or secrets in `localStorage`.
- Falling back from an unavailable API must visibly enter a Solo Realm. Never silently continue a Shared Realm as writable local state.
- Durable commands require idempotency IDs and expected aggregate versions. Offline scarce-resource operations are not authoritative online.
- Realtime clients send inputs, not trusted positions. Do not persist movement every tick.
- Player-installed/public `.vinmod` packages are data-only initially. Trusted built-in JavaScript modules committed, reviewed, tested, and shipped with Vincity may register engine systems; never treat that internal mechanism as permission to execute uploaded JavaScript, WebAssembly, shaders, HTML, or remote URLs.
- Shared realms load only server-approved mod IDs and content hashes.

The current preview uses generated, same-origin game assets and no live map provider. Any future overview adapter needs separate data, provider-terms, privacy, cost, and architecture review and cannot be an ingestion or tracing source.

## Change workflow

1. Inspect the working tree and preserve unrelated or concurrent changes.
2. Identify the owning bounded context and contract before editing.
3. Make the smallest coherent change; include schema and documentation changes with behavior changes.
4. Add tests at the lowest useful level:
   - pure decision/evolution tests for domain rules;
   - JSON Schema examples and compatibility tests for contracts;
   - adapter contract tests for storage and rendering boundaries;
   - deterministic golden fixtures for world builds;
   - replay and load tests for realtime changes.
5. Run only commands declared by the repository. If the scaffold does not yet provide a command, report that instead of inventing successful validation.
6. Review data provenance, security, localization, accessibility, and offline behavior before handoff.

Do not commit generated build output, secrets, downloaded source extracts, proprietary assets, or personal location data. Do not weaken tests or validation to make a change pass.

## Definition of done

A change is done when its behavior and failure modes are documented, public contracts are versioned, relevant tests pass, Vietnamese text remains intact, untrusted inputs are validated, licences are recorded, and the local/shared realm boundary is preserved.
