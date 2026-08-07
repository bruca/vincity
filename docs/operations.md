# Operations

## 1. Operating model

Vincity's required local build and Solo Realm use no paid API or hosted service, as defined by the [free software and service policy](software-policy.md). Hosting is a separate operating cost: static solo delivery can use inexpensive or limited no-charge hosting, while shared play needs a durable database and a realtime process while sessions are active. No provider tier is represented as permanently free.

Only three backend workloads are deployed initially:

1. `world-builder`: batch job, normally run in CI or on demand;
2. `core-api`: stateless HTTP service that may scale to zero; and
3. `zone-server`: long-running authoritative WebSocket simulation.

The browser PWA and immutable release assets are static deployment artifacts, not backend workloads.

## 2. Environments

- **local:** developer-owned data and mocked or containerized dependencies; never uses production credentials or writes published releases.
- **preview:** per-change static application and optional ephemeral API; uses synthetic accounts and small fixture world.
- **staging:** production-shaped single region using non-production identities, realms, buckets, and database.
- **production:** explicitly approved releases and migrations only.

Environment boundaries include separate credentials, databases/schemas, object-store prefixes, signing keys, origins, and realm IDs. World assets can be copied by verified content hash; mutable player data cannot be copied from production into lower environments without anonymization and approval.

The current scaffold uses Node.js 24 and npm 11. `npm ci` installs the lockfile. `npm run world:build` stages only the normal v3 corridor base closure, while `npm run world:build:development` stages the same candidate-free v3 world below a separate development public root. `npm run foundry:run` runs the checked-in offline deterministic Foundry plan job. `npm run dev` and `npm run test:e2e` use the development v3 closure and serve an optimized Vite build, avoiding the hundreds of Babylon module requests that make the direct development server unsuitable as the normal play path. `npm run dev:hot` retains the direct Vite module server for renderer work that specifically needs hot-module replacement; Vite pre-bundles the exact Babylon deep entrypoints for that slower cold-start path. `npm run build`, `npm run build:client`, the CI quality gate, the container, and Pages use the base v3 closure. `npm run verify` executes every format, lint, licence, data, skill, workflow, coverage, and deterministic test gate without deployment packaging. Ordinary source tests run under coverage; the required city-scale world-packaging integration test runs immediately afterward without coverage instrumentation so that its manifest and byte-integrity assertions measure deterministic output instead of low-resource runner speed. `npm run check` runs that verification and then creates the full deployable `dist/` closure. The CI quality and Pages build jobs expose verification and packaging as separate steps under 30-minute city-scale limits. Browser tests retain serial execution within each project but run desktop and mobile projects on separate bounded CI runners. Pages performs one explicit v3 world build immediately before `build:client:from-verified-world`. The client-only packaging step revalidates licences and the exact staged manifest closure before Vite emits `.build/client`; it rejects extra or unregistered world files. When invoked by itself, it establishes closure integrity rather than freshness, so operators must build or stage the intended world first.

GitHub Pages must use **Settings → Pages → Build and deployment → Source:
GitHub Actions**. Publishing `main` / repository root serves the uncompiled
source `index.html`; that document points at `/src/client/app.mjs` and has no
root `manifest.webmanifest`, service worker, hashed bundles, or packaged world.
It is not a Vincity deployment. Before upload, `npm run
validate:static-client` verifies the emitted PWA files, reviewed manifest,
relative hashed entries, Vite catalogue, complete service-worker shell closure,
and the commit revision embedded in the built index. After `deploy-pages`
reports its URL, a separate bounded smoke job
requests the deployed index, manifest, worker, Vite catalogue, entry script,
stylesheet, and current v3 world manifest below that exact Pages subpath. A
workflow is not a successful Pages release until this smoke job passes; a
failed or cancelled custom workflow leaves no new verified artifact to serve.
The Pages package step also sets the public `VITE_VINCITY_LOCAL_ONLY=true`
build boundary. That static client enters the visibly identified local Solo
Realm directly and never requests the absent `/api/v1/player-state` service.
Other builds retain the default API probe, 404/405-or-network fallback, and
visible failure for real server errors.

Pull-request dependency review also requires **Settings → Security → Advanced
Security → Dependency graph** to be enabled. The workflow intentionally fails
closed when GitHub cannot calculate the dependency change graph; disabling the
review job is not an acceptable substitute for enabling that repository
feature.

The v2 curator-review contract remains separate. `npm run world:stage:curator-preview` accepts only its exact `nha-trang-core-v2` / `nha-trang-downtown-northwest-preview` inputs, and `npm run world:stage:reviewed-visual -- <attestation.json>` remains unusable without an external signed exact-hash attestation below `data/world/` from a curator in the checked trust registry. Neither command changes the normal v3 selection. `compose.yaml` includes the prototype `core-api` and an opt-in, network-disabled `world-builder` profile; containers are optional and Docker Desktop is not required. `zone-server` remains planned.

The v3 player preview verifies a bounded startup set containing the nearest complete center render tile and every tile core needed to cover the player's initial collision-query envelope. The deterministic default spawn currently requires two render tiles and their building-presentation sidecars. The preview keeps the explicit loading presentation visible until Babylon renders that first complete tile-backed city frame. Among building model templates, only previously unseen templates referenced by the startup sidecars gate the frame; templates first referenced by later resident sidecars are verified, parsed, and retained lazily in the presentation adapter's template cache. Schema-4 collision is derived from those exact registered model bounds and transforms. Required-presentation startup failure therefore fails world readiness, while a later tile-presentation failure rejects the candidate tile and retains any prior resident tile rather than showing a larger mismatched shell. The client streams the remaining content-addressed `street-lod0` tiles through the three-request background pool rather than using a live map style. There is no tooling-only whole-world GLB to omit. The generic explicit offline installer still enforces a 64 MiB limit before download; v3's render tiles alone are 81,817,908 bytes, so a complete v3 offline installation currently fails closed while online streaming and ordinary browser caching remain available.

`npm run dev` requires its configured web port (3000 by default) and exits if
that port or the configured API port (3001 by default) is already occupied. It
checks both loopback ports before rebuilding the world or client and reports
which existing listener must be stopped. Source changes require restarting the
optimized play command; use `npm run dev:hot` only when live renderer updates
are needed.
The development client unregisters an
older Vincity service worker and clears only versioned Vincity shell/runtime
caches before loading the world; explicitly installed world-pack caches remain
intact. Built preview and production clients retain the normal offline-shell
registration behavior, while curator review remains service-worker-free. A
built client targets JavaScript chunks below 440,000 bytes and fails closed if
any emitted JavaScript chunk exceeds 500,000 bytes; source maps and immutable
world assets are measured by their own gates. A
built-in Kenney registry or asset request revalidates any browser HTTP-cache
entry before its decoded byte-size and digest checks; compressed HTTP transfer
lengths are not treated as decoded representation sizes, while the bounded
decoded stream and SHA-256 remain authoritative. A stale entry therefore
cannot masquerade as the newly registered asset. Production service workers
honor explicit `no-cache` and `reload` requests with a network-first lookup. If
the first decoded representation still fails its registered size or digest
check, the loader makes exactly one `no-store` retry to bypass an already
active older worker, then fails closed if integrity still does not match. HTTP,
redirect, and registry-format failures are not retried. A
built client discovers every direct Kenney `asset-registry.json`, verifies each
registered model, texture, licence, and retained source-evidence file by size
and SHA-256, and adds that bounded same-origin closure to the versioned
application shell. Registry or asset changes therefore create a new shell
version; unsafe paths, missing bytes, digest mismatches, or admission-budget
overruns fail the build.

The no-argument world build, development browser, production browser,
container, and Pages artifact all package only `nha-trang-downtown-v3` with
pack ID `nha-trang-downtown-corridor-preview`. Browser URL parameters do not
select world paths, reactivate v1, or select the v2 curator world. The explicit
and no-argument commands are equivalent:

```bash
npm run world:build
npm run world:build -- data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json
npm run world:build:development
```

The schema-3 job is bounded to WGS84 `[109.179, 12.193, 109.22, 12.263]`, uses
512 m render cells, and verifies both registered source artifacts before
staging generated content below its distinct pack identity. A deterministic
build currently produces 114 `street-lod0` GLBs, 114 building-presentation
sidecars, 235 total artifacts, and no monolithic `render-glb`. It remains a
local planned/unpublished preview;
operators must not add it to a published release catalogue, point a Shared
Realm at it, or infer publication merely because the batch build succeeds.
The complete artifact closure is 112,641,556 bytes. Its deterministic
serialized manifest SHA-256 is
`9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d`.
The 7,527,163-byte schema-4 collision artifact remains below the browser's
8 MiB required-artifact gate; changing its schema, precision, or size requires
matching validation, loading, and traversal evidence.

World builds are offline and do not download providers. Reproducing the
registered acquisition is a separate operator action using ignored
`data/downloads/` storage. The exact v3 Geofabrik extraction command is:

```bash
node scripts/acquire-geofabrik-osm.js \
  --input data/downloads/vietnam-260804.osm.pbf \
  --output data/world/nha-trang-downtown-v3/nha-trang-downtown-2026-08-04.geofabrik.overpass.json \
  --metadata data/world/nha-trang-downtown-v3/nha-trang-downtown-2026-08-04.geofabrik.acquisition.json \
  --bounds 109.179,12.193,109.22,12.263 \
  --source-url https://download.geofabrik.de/asia/vietnam-260804.osm.pbf \
  --source-sha256 377d47d830d1719893957144530fbb6ca44c51ffa90d26a88a9e691cca2db34f \
  --acquired-at 2026-08-05T23:30:00Z
```

The `vincity-geofabrik-pbf-extractor@1.1.0` recipe requires
`osm-pbf-parser-node@1.1.4` and verifies the complete PBF digest first. Its
registered 6,749,086-byte JSON output has SHA-256
`9bad00ef393d57570aad173dfb5c6d519e1669b7671c21e6dbb166d12e515ed5`.
It contains 1,876 tagged nodes, 8,377 tagged ways, and 10 complete outer-only
multipolygon relations, including Chợ Đầm. Fifteen candidate relations that
need inner-ring support or have incomplete outer geometry remain excluded.
Reproducing the Overture input requires the separately reviewed
`overturemaps@1.0.1` acquisition CLI followed by the checked normalizer:

```bash
overturemaps download \
  --bbox=109.179,12.193,109.220,12.263 \
  -f geojson \
  --type=building \
  --output=data/downloads/nha-trang-downtown-buildings-2026-07-22.geojson

node scripts/normalize-overture-buildings.js \
  data/downloads/nha-trang-downtown-buildings-2026-07-22.geojson \
  data/world/nha-trang-downtown-v3/nha-trang-downtown-buildings-2026-07-22.overture.geojson.gz
```

The resulting sizes and SHA-256 values must exactly match the acquisition
records and `DATA_SOURCES.json`; otherwise stop and create a new reviewed
snapshot instead of rewriting v3. Run `npm run validate:data` before any world
build.

## 3. Portable deployment shape

| Capability              | AWS example                   | GCP example                                         | Azure example                 |
| ----------------------- | ----------------------------- | --------------------------------------------------- | ----------------------------- |
| Static web/world assets | S3 + CloudFront               | Cloud Storage + Cloud CDN                           | Blob Storage + Front Door/CDN |
| Core API                | Lambda, App Runner, or ECS    | Cloud Run                                           | Container Apps                |
| Zone server             | ECS/Fargate or small instance | Cloud Run with WebSocket limits reviewed, or GKE/VM | Container Apps or small VM    |
| PostgreSQL/PostGIS      | RDS PostgreSQL                | Cloud SQL PostgreSQL                                | PostgreSQL Flexible Server    |
| Secrets                 | Secrets Manager               | Secret Manager                                      | Key Vault                     |
| Outbox wake-up/queue    | SQS/EventBridge               | Pub/Sub                                             | Service Bus                   |

One provider is selected for the first hosted realm. OCI images, standard PostgreSQL, HTTP/WebSocket protocols, and storage ports keep migration possible; operating all providers simultaneously is a non-goal.

Provider adapters must document semantics that affect correctness: WebSocket connection limits/timeouts, scale-to-zero cold starts, object-store range requests, CDN cache invalidation, database connection limits, delivery ordering, retries, and secret rotation.

## 4. Configuration

Configuration is validated at process start. Representative server variables are:

| Variable                        | Workload                      | Purpose                                                   |
| ------------------------------- | ----------------------------- | --------------------------------------------------------- |
| `VINCITY_ENV`                   | all                           | `local`, `preview`, `staging`, or `production`            |
| `WORLD_BUILD_JOB`               | builder                       | reviewed job JSON path below `data/world`                 |
| `VINCITY_RELEASE_CATALOG_URL`   | core, zone                    | trusted release catalogue base URL                        |
| `DATABASE_URL`                  | core, zone checkpoint adapter | workload-specific least-privilege connection              |
| `OBJECT_STORE_BASE_URL`         | builder, core                 | published asset location                                  |
| `ALLOWED_ORIGINS`               | core, zone                    | explicit browser origin list                              |
| `OIDC_ISSUER` / `OIDC_AUDIENCE` | core                          | linked identity verification                              |
| `TOKEN_SIGNING_KEY_REF`         | core                          | secret-manager reference, never raw browser configuration |
| `ZONE_TICK_RATE_HZ`             | zone                          | fixed simulation rate, initially 30                       |
| `ZONE_SNAPSHOT_RATE_HZ`         | zone                          | network snapshot target, initially 10                     |
| `LOG_LEVEL`                     | all                           | structured logging threshold                              |

Production configuration rejects unsafe defaults, wildcard credentialed CORS, unknown release IDs, missing secret references, invalid tick/snapshot ratios, and database credentials with excessive privileges.

Browser configuration may contain public API/asset origins and a default release ID. It must not contain signing keys, database URLs, private bucket credentials, or provider management tokens.

## 5. Database and outbox

Use one PostgreSQL/PostGIS instance initially, with schema/table ownership and separate credentials for core and zone checkpoint responsibilities. Migrations are versioned, reviewed, forward tested from the oldest supported schema, and use expand/migrate/contract sequencing for zero- or low-downtime changes.

The core command transaction writes aggregate events, projections, idempotency receipt, and outbox record atomically. The dispatcher is at-least-once; consumers deduplicate by event/outbox ID. Ordering is guaranteed only within a documented aggregate stream unless a contract states otherwise.

Do not add a broker, distributed transaction, Redis lock, or second authoritative database to repair an unclear ownership model. Add them only after a measured bottleneck and ADR.

## 6. World release publication

Publication is two phase:

1. **Build and stage:** verify source checksums/licences, run deterministic transforms and quality gates, upload content-addressed artifacts, then verify remote size/hash/range behavior.
2. **Promote:** publish an immutable signed/checksummed manifest and atomically add its release ID to the catalogue.

Required gates include provenance coverage, licence/attribution, deterministic rebuild, geometry validity, tile seams, nav portals, safe spawns, asset budgets, malware/file checks, Vietnamese text, and representative visual regression.

The preview builder's tile/portal index supplies deterministic fixed-grid membership, referential portal evidence, independently content-addressed `street-lod0` GLBs, and triangle-boundary seam signatures. The client supplies bounded verified render-tile loading and eviction evidence. The schema-4 collision document supplies 30,806 centimetre-quantized visible model parts under 30,307 canonical building IDs plus 12,928 cross-validated pedestrian centerline segments, and the bounded router accepts the complete 11,278-node/12,928-edge pedestrian graph while restricting each route to the start-reachable component. Visible collision always wins over corridor metadata. Collision/navigation still remain whole-pack, graph components are not assumed to connect, and the preview has no pedestrian navmesh, lane graph, coarse render LOD, final-polygon traversal, or curator approval, so this evidence does not satisfy the publication seam, navigation, visual, or traversal gates by itself.

Never overwrite an artifact or manifest at a published version URL. Rollback changes the realm/catalogue pointer only if player-state compatibility permits it. Assets remain available while any supported realm/save references them.

### Retired Creator intake and optional Foundry operation

The `core-api` does not accept creator media. Every method on the exact retired
Creator contribution path and its descendants returns `410 Gone` with
`Cache-Control: no-store` before body parsing, session creation, storage, or
queue work. Operators should treat that response as terminal and must not retry
or migrate local upload drafts. Browser startup deletes the retired local draft
database and writes its versioned completion marker only after successful
deletion; a blocked or failed deletion remains retryable on the next launch.

The optional media-generating AI World Foundry remains disabled by default and has no browser, `core-api`, or `zone-server` endpoint. Procedural media tools or model providers may run only as bounded stages of `world-builder` after a separate adoption decision. This remains three workloads and does not authorize a broker or fourth network service. Provider credentials stay in the build secret store; an inference worker can write only to a quarantine prefix and cannot write the release catalogue or published-artifact prefix. A separate promotion step accepts only an exact candidate hash with passing automated reports and a human approval record.

Before enabling a provider/model, archive the reviewed terms and immutable version, document input retention/training behavior, set per-job size/time/retry and cost limits, and test deletion of rejected inputs and outputs. Optional GPU workers start only for queued builds and may scale to zero; their cost is part of the world-release report. Logs contain candidate and input hashes, stable error codes, and timings—not prompts, source media, credentials, or generated bytes.

The local operational slice accepts one validated JSON job below `data/foundry/jobs` and defaults to `deterministic-generic-street-prop.json`. Run it with `npm run foundry:run`, or append a reviewed job path after `--`. The command has no network client and enables only the built-in deterministic provider. It writes artifact bytes and a provenance record atomically by content hash below the ignored private directory `data/generated/private/foundry-quarantine`; the record retains the exact provider-manifest digest and full reviewed manifest, including its execution limit. It never overwrites an existing object, returns a filesystem path, approves a candidate, or writes a release. A conflicting existing object fails closed. The container form is `docker compose --profile world-build run --rm world-builder node scripts/run-foundry-job.js`; that profile retains `network_mode: none`, and the image installs no model runtime or checkpoint.

The explicit `world:build:development` command builds only the current v3 job below `data/generated/development/public/`, separate from the production-ready staging root below `data/generated/public/`. Each build replaces the exact development public root after rejecting symbolic-link components, so a stale v1/v2 pack or private candidate cannot survive beside v3. Historical v1 visual-candidate tooling remains available only when an operator supplies its exact v1 job to the low-level build command; it is not part of normal development or browser startup. The separately pinned v2 curator command writes only its review root and cannot alter either normal v3 root.

The separate reviewed-visual staging command follows the [signed visual review contract](visual-review.md). Its checked curator registry is empty and fail-closed until a deliberately reviewed Ed25519 public key is admitted. A signed attestation binds the exact candidate, validation, pending provenance, input-rights, and output-licence hashes. Verification completes before any staging write. After validation it rebuilds semantic and tile products with the new release ID before writing content-addressed objects and an immutable manifest below `data/generated/staging/worlds/<newReleaseId>/<packId>/`. Existing objects are re-read and must contain the exact expected bytes. It does not merely relabel the base manifest, overwrite the browser's public `manifest.json`, copy the public shell, update a hosted release catalogue, or update a live realm. Publication and save/realm migration remain a separate future action. Attestations contain no private key, secret, or source media.

## 7. Application deployment

Deploy compatible changes in this order:

1. additive database migrations;
2. staged immutable world assets, if any;
3. core API supporting both old and new clients/events;
4. zone server supporting the agreed realtime compatibility window;
5. browser PWA with cache-version migration; and
6. contract, smoke, join, movement, sync, and offline probes.

Contracting schema changes happen only after old deployments and clients are outside the supported window. A service rollback must not require a destructive database rollback. Feature flags are bounded, owned, and removed after migration; they do not hide incompatible data writes.

Service images are pinned by digest and carry source revision, build time, dependency metadata, and schema/protocol compatibility. Supply-chain attestations and SBOMs are added before public beta.

## 8. Health and readiness

- `/api/health` reports whether the process event loop and essential internal workers are alive; it must not fail solely because an optional dependency is unavailable.
- `/api/ready` will report whether the process can safely receive new work, including required database/catalogue access and migrations. It is not implemented in the foundation server yet.
- The zone server stops accepting tickets before draining, sends a bounded reconnect/redirect notice, checkpoints safe states, and closes by the platform deadline.
- The world builder reports per-stage status and exits nonzero on a failed gate. Partial staging is never catalogued as published.

### Non-realtime expansion

World expansion is asynchronous and release-based. A player or curator may record demand for an adjacent area, but a client never downloads source data or invokes a generator while crossing the current boundary. An expansion follows this sequence:

1. define a bounded adjacent pack and stable pack ID; schema-1/2 pilot jobs remain capped at 2 km², while a schema-3 city job may cover at most 40 km² and must use its declared 512 m cells;
2. acquire an allowed source snapshot separately, respecting provider capacity and recording the exact query, time, terms, bytes, and digest;
3. review the registry entry, then submit a versioned build-job JSON file to the batch worker;
4. stage content-addressed render tiles, semantic, collision, navigation, tile-index, and report artifacts;
5. run licence, geometry, seam, performance, privacy, and visual gates plus curator review; and
6. promote a new immutable release/catalogue pointer, after which clients may download it in the background.

Retries use the same job ID, source digest, recipe version, and seed. Completed objects are idempotent by content hash. The local filesystem adapter maps to a mounted build directory; hosted deployments copy verified objects to S3, Cloud Storage, or Blob Storage before promotion.

The current checked-in city exercise uses release ID
`nha-trang-downtown-v3`, pack ID
`nha-trang-downtown-corridor-preview`, and the reviewed job
`data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json`. Its
approximately 34.8 km² WGS84 rectangle
`[109.179, 12.193, 109.22, 12.263]` is the sole normal browser and no-argument
build selection. It remains planned and unpublished. Solo state schema version
4 binds new saves to v3; compatible retired v1/v2 saves cross the explicit
reset-on-foot migration boundary described in the architecture. Only camera
mode survives that migration.

The v3 source closure pins the Geofabrik Vietnam snapshot at
`2026-08-04T20:20:51Z` and Overture Buildings release `2026-07-22.0`. The
deterministic build normalizes 30,307 buildings, 2,781 roads, 1,901 places, 184
trees, 135 green spaces, 17 waters, and two beaches. It emits 114 independent
512 m `street-lod0` GLBs and no monolithic render GLB. The Overture conflation
replaces 1,915 of 1,934 base OSM buildings, preserves 19 unmatched base
footprints, and adds 28,373 source-backed footprints. The importer admits 10
complete outer-only multipolygons and excludes 15 complex or incomplete
relations. In addition, 30,302 building heights are inferred because only five
source heights are present; both limitations remain explicit in the quality
report.

The 114 render tiles total 81,817,908 bytes. The 114 deterministic building-
presentation sidecars total 10,675,280 bytes. The complete 235-artifact online
closure totals 112,641,556 descriptor bytes. Its schema-4 presentation-footprint
collision artifact is 7,527,163 bytes and its deterministic serialized manifest
SHA-256 is
`9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d`,
so the closure is streamable online but is
not an installable offline pack under the current 64 MiB preflight cap. Do not
describe ordinary browser caching as an installed offline release.

The next operator work for these bounds is publication evidence, not imagery:

1. review the Overture/OSM visual and traversal evidence;
2. report remaining missing height/levels/roof/name attributes and stable-ID mappings;
3. add deterministic inner-ring and incomplete-outer handling for the 15
   excluded relations, or fix material gaps through a new reproducible source
   snapshot or reviewed correction layer; and
4. admit no adjacent pack until review creates a new immutable job/release.

The earlier `nha-trang-core-v2` /
`nha-trang-downtown-northwest-preview` job remains pinned solely for the exact
curator-review workflow. It is not a normal browser option and must not be
silently rebuilt, relabelled, or retargeted as v3.

The historical street-imagery and curator-inspection commands remain private
developer evidence only and are outside the supported roadmap. They must never
be deployed as the normal game client or merged into a published world root.

Health responses expose no secrets, stack traces, database addresses, source paths, or player data.

## 9. Observability

Use structured logs with timestamp, level, service, release revision, environment, request/connection correlation, realm/zone pseudonymous IDs where necessary, event name, outcome, duration, and stable error code.

Do not log tokens, cookies, authorization headers, secrets, raw uploaded files, chat bodies by default, exact historical movement, or sensitive source media.

Minimum metrics:

- HTTP request count, error count, latency, cold starts, and rate-limit outcomes;
- database connections, transaction latency, conflicts, and migration version;
- outbox age, retry count, and dead-letter count;
- WebSocket connections, joins, disconnect reasons, input drops, tick duration, snapshot bytes, and reconciliation magnitude;
- world tile/cache requests, bytes, failures, and hash mismatches;
- Foundry jobs, quarantined bytes, validation/review outcomes, GPU time, provider cost, and deletion completion when a generator is enabled;
- bounded browser-save and later IndexedDB migration/recovery outcomes reported with consent and without save contents; and
- cost drivers: egress, object requests, database runtime/storage, API compute, and zone instance hours.

Distributed traces propagate a request/correlation ID across core and outbox work. High-cardinality player or coordinate labels are not metric dimensions.

## 10. Service objectives and capacity gates

Pre-alpha measurements are diagnostic, not a user SLA. Before shared beta, staging must demonstrate:

- core API p95 below 300 ms excluding declared cold-start samples under reference load;
- realtime snapshot delivery p95 below 200 ms under documented network conditions;
- a fixed 30 Hz simulation without sustained tick overruns;
- 16 automated clients passing join, move, reconnect, and parcel-contention tests, with a target of 32 per 512 m zone; and
- bounded memory after the standard traversal/soak test.

Initial shared-beta availability target is 99.0% monthly for the selected region, excluding announced maintenance. Publish an external SLA only after monitoring and staffing can support it.

## 11. Backup and recovery

Before any public shared state has value:

- enable encrypted automated database backups and tested restore to an isolated environment;
- retain release manifests, source registries, migrations, and content-addressed assets independently of the runtime catalogue;
- export/verify outbox and audit data required to reconstruct accepted durable actions;
- document secret/key rotation and account recovery; and
- run a restore exercise and realm-integrity check.

Pre-alpha planning targets are RPO 24 hours and RTO 8 hours. Public beta should target RPO 15 minutes and RTO 4 hours if the selected database and budget can support them. These targets must be revised and published before launch; free tiers may not satisfy them.

Solo saves remain the player's responsibility, but the UI must support checksummed export/import and keep a last-known-good local checkpoint before migrations.

## 12. Incident and rollback process

1. Detect and assign severity; preserve request IDs, artifact hashes, and bounded audit evidence.
2. Protect users: disable joining, claiming, trading, uploads, or a release independently where possible.
3. Revoke leaked credentials/tickets and block malicious content hashes.
4. Roll back application/catalogue pointers only after checking schema and world-instance compatibility.
5. Restore or compensate durable state; never edit accepted events silently.
6. Communicate scope, affected realms/releases, data risk, workaround, and recovery state.
7. Produce a blameless review with owners and tested prevention.

Security incidents follow [SECURITY.md](../SECURITY.md). A map-data takedown must disable the affected source/release without deleting evidence or breaking unrelated player state.

## 13. Cost controls

- Set budget alerts before enabling public endpoints.
- Use content hashes and CDN caching for immutable assets.
- Keep overview/vector requests range-cacheable and cap offline-pack sizes.
- Scale the core API to zero where appropriate; schedule nonurgent world builds.
- Allocate zone servers from actual concurrency and drain idle zones when no shared realm needs them.
- Bound commands, WebSocket cadence, interest radius, asset downloads, logs, and egress.
- Review cost per active player and per world release in every capacity test.
- Keep model generation optional and batch-only; enforce a release-specific budget before enabling any hosted provider or GPU worker.

Do not trade correctness for a nominal free tier. Realm transactions, backups, security logs, and moderation paths need durable funded capacity before public launch.
