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

The current scaffold uses Node.js 24 and npm 11. `npm ci` installs the lockfile. `npm run world:build` stages only the canonical base preview closure, while `npm run world:build:development` stages the separate development closure containing the unapproved deterministic visual candidate. `npm run foundry:run` runs the checked-in offline deterministic Foundry plan job. `npm run dev` and `npm run test:e2e` opt into the development closure; `npm run build`, `npm run build:client`, the CI quality gate, the container, and Pages use the base-only closure. `npm run check` executes the CI-quality gate, and `npm run build` creates `dist/`. `npm run world:stage:reviewed-visual -- <attestation.json>` is deliberately unusable without an external signed exact-hash attestation below `data/world/` from a curator in the checked trust registry; it has no default curator or approval fixture, and the initial registry is empty. `compose.yaml` includes the prototype `core-api` and an opt-in, network-disabled `world-builder` profile; containers are optional and Docker Desktop is not required. `zone-server` remains planned. The player preview loads verified, content-addressed `street-lod0` game tiles rather than a live map style. Its explicit offline-pack action verifies the complete manifest closure before caching pack bytes, records installation metadata in IndexedDB, removes partial caches on failure, and has a browser test that reloads the world with the network disabled.

The no-argument build and browser remain pinned to `nha-trang-core-v1`. A
checked-in `nha-trang-core-v2` job exercises a combined downtown-and-northwest
preview side-by-side without promoting it or changing that default:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

The job is bounded to WGS84
`[109.1927, 12.239, 109.199, 12.2441]` and verifies the registered source bytes
and digest before staging generated artifacts below its distinct pack identity.
It is a local unpublished preview; operators must not add it to a release
catalogue, point a realm at it, or infer browser compatibility merely because
the batch build succeeds.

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

The preview builder's tile/portal index supplies deterministic fixed-grid membership, referential portal evidence, independently content-addressed `street-lod0` GLBs, and triangle-boundary seam signatures. The client supplies bounded verified render-tile loading and eviction evidence. Collision/navigation still remain whole-pack, and the preview has no pedestrian navmesh, lane graph, coarse render LOD, final-polygon traversal, or curator approval, so this evidence does not satisfy the publication seam, navigation, visual, or traversal gates by itself.

Never overwrite an artifact or manifest at a published version URL. Rollback changes the realm/catalogue pointer only if player-state compatibility permits it. Assets remain available while any supported realm/save references them.

### Creator intake and planned Foundry candidate operation

The prototype `core-api` now exposes session-scoped Creator Foundry contribution intake, source-image quarantine, status, and deletion routes. Those endpoints validate and queue contributions and may produce the deterministic development `mock-generation-plan`; they do not perform model inference, approve output, mutate canonical geodata, or publish a release. The process-memory quarantine is bounded and process-lifetime only, so it is not a production retention or durability design.

The optional media-generating AI World Foundry remains disabled by default and has no browser or `zone-server` endpoint. Procedural media tools or model providers run only as bounded stages of `world-builder`; a durable `core-api` implementation will hand work across the planned transactional-outbox boundary rather than becoming an inference service. The current in-memory queue is development scaffolding, not an outbox. This remains three workloads and does not authorize a broker or fourth network service. Provider credentials stay in the build secret store; an inference worker can write only to a quarantine prefix and cannot write the release catalogue or published-artifact prefix. A separate promotion step accepts only an exact candidate hash with passing automated reports and a human approval record.

Before enabling a provider/model, archive the reviewed terms and immutable version, document input retention/training behavior, set per-job size/time/retry and cost limits, and test deletion of rejected inputs and outputs. Optional GPU workers start only for queued builds and may scale to zero; their cost is part of the world-release report. Logs contain candidate and input hashes, stable error codes, and timings—not prompts, source media, credentials, or generated bytes.

The local operational slice accepts one validated JSON job below `data/foundry/jobs` and defaults to `deterministic-generic-street-prop.json`. Run it with `npm run foundry:run`, or append a reviewed job path after `--`. The command has no network client and enables only the built-in deterministic provider. It writes artifact bytes and a provenance record atomically by content hash below the ignored private directory `data/generated/private/foundry-quarantine`; the record retains the exact provider-manifest digest and full reviewed manifest, including its execution limit. It never overwrites an existing object, returns a filesystem path, approves a candidate, or writes a release. A conflicting existing object fails closed. The container form is `docker compose --profile world-build run --rm world-builder node scripts/run-foundry-job.js`; that profile retains `network_mode: none`, and the image installs no model runtime or checkpoint.

The explicit `world:build:development` variant has a second development-only stage after the canonical base pack is built. It creates original façade panels and inward trim for the unnamed one-level feature `osm-way-776833646-building`, validates the GLB with the pinned Khronos validator and deterministic budget/privacy/similarity rules, then appends content-addressed model, validation, provenance, and catalogue artifacts. It writes below `data/generated/development/public/`, separate from the base assets below `data/generated/public/`. Each build replaces only its exact generated pack directory after rejecting symbolic-link components, so stale development objects cannot enter the base public root. The development manifest keeps release ID `nha-trang-core-v1` and declares `developmentVisualPreview.developmentOnly: true`, review `pending`, and publication `not-published`. No reviewer identity or approved hash is invented. The base manifest has no development-preview descriptor; the client treats that optional feature as unavailable while loading the canonical world normally. The client may render the development layer for local inspection only after verifying every descriptor and cross-document binding.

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

1. define a bounded adjacent pack (at most 2 km²) and stable pack ID;
2. acquire an allowed source snapshot separately, respecting provider capacity and recording the exact query, time, terms, bytes, and digest;
3. review the registry entry, then submit a versioned build-job JSON file to the batch worker;
4. stage content-addressed render tiles, semantic, collision, navigation, tile-index, and report artifacts;
5. run licence, geometry, seam, performance, privacy, and visual gates plus curator review; and
6. promote a new immutable release/catalogue pointer, after which clients may download it in the background.

Retries use the same job ID, source digest, recipe version, and seed. Completed objects are idempotent by content hash. The local filesystem adapter maps to a mounted build directory; hosted deployments copy verified objects to S3, Cloud Storage, or Blob Storage before promotion.

The first checked-in expansion exercise uses release ID `nha-trang-core-v2`,
pack ID `nha-trang-downtown-northwest-preview`, and the reviewed job
`data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json`. Its combined
downtown-and-northwest snapshot was observed at `2026-08-03T01:33:21Z`, acquired
at `2026-08-03T01:34:51Z`, and is bound to SHA-256
`bf95ab601e60ba8c69da26ad2059ff82e5165205723508bea6904ea2e046bf99`.
It remains a side-by-side, unpublished preview and is not the browser default.

Operators may run the optional licensed-imagery preparation over the same
bounds with:

```bash
npm run world:street-imagery -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

This networked operator command is outside the deterministic release build. It
may write only generic candidates to private Foundry quarantine; every candidate
remains `pending` and `not-published` until the full rights, privacy, similarity,
attribution, and exact-hash human-review path succeeds. A no-match result is
successful. The previously recorded v1 live run queried one item and admitted
none. The v2 run at `2026-08-03T01:43:58Z` queried three items, admitted and
matched one, and placed one generic candidate in private quarantine with no
failure. That operator result is pending, unpublished, and not a coverage or
approval signal.

An operator may prepare one redacted, local curator-inspection closure only by
supplying both the checked v2 job and the exact private quarantine ID:

```bash
npm run world:stage:curator-preview -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json <foundry-quarantine-id>
npm run build:client:curator-review
npm run serve:curator-preview
```

The stage replaces the isolated `data/generated/curator-preview/public` root
only after the complete closure validates. It does not copy the private record,
raw candidate, or source imagery and does not update a release catalogue. The
curator client is pinned to the v2 downtown-and-northwest preview and is an
ephemeral loopback inspection surface: it does not load or save a Solo Realm,
register a service worker, install an offline pack, enable Creator submission,
approve the candidate, or publish anything. The candidate GLB is requested with
`no-store` only after an explicit inspector action. Remove or replace this
isolated generated root according to the operator retention policy; never deploy
it as the normal game client or merge it into a published world root.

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
