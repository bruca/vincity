# HTTP, sync, and realtime contracts

## 1. Contract status

This document defines the target version-1 durable and realtime contract. The current Express foundation implements a deliberately transitional save API; it is not the Shared Realm protocol. The former Creator Foundry contribution API is retired and retained only as a fail-closed compatibility tombstone described below.

The API is designed for plain JavaScript/JSDoc clients and servers. JSON is the initial HTTP and WebSocket encoding.

## 2. Conventions

- HTTP base path: `/api/v1`.
- Current liveness path: `/api/health`; target dependency readiness path: `/api/ready`.
- Media type: `application/json`; problem responses use `application/problem+json`.
- Authentication: `Authorization: Bearer <short-lived-access-token>` except documented public endpoints.
- IDs: opaque ULID strings unless a catalog defines another stable identifier.
- Time: UTC RFC 3339. Client-provided time is diagnostic and never orders shared state.
- Coordinates: named meter fields in `EPSG:32649`; manifests and source geometry may use `EPSG:4326` GeoJSON.
- Numbers must be finite. Unknown enum values and unsupported major schema versions are rejected.
- Clients send `X-Request-Id` when retry correlation is useful; servers always return a request ID.
- Responses containing immutable releases use `ETag` and long-lived immutable caching where the URL is content/version specific.

## 3. Transitional foundation routes

These routes exist to exercise the current browser, tests, and local fallback. Do not extend them into the final sync/economy design.

- `GET /api/health` returns `{ "ok": true, "service": "vincity-core-api", "version": "0.1.0" }`.
- `GET /api/v1/world-releases/nha-trang-downtown-v3/manifest` returns the normal planned v3 release definition. The separately pinned `nha-trang-core-v2` ID remains available for curator-review compatibility; any other ID returns 404.
- `GET /api/v1/player-state` creates or resumes the `vincity_session` HttpOnly, SameSite cookie and returns `{ "state": <solo-state> }`.
- `PUT /api/v1/player-state` accepts exactly `{ "state": <validated-solo-state> }` as `application/json`.

The prototype store is process memory, so it is lost on restart and is neither multi-instance safe nor durable. Request JSON is limited to 64 KiB. Prototype error bodies use `{ "error": { "code", "message" } }`; new target endpoints use Problem Details. The browser's schema-versioned `localStorage` fallback is a supported foundation path, bounded to 256,000 bytes. Migration must preserve existing solo saves or explicitly offer export/recovery before larger state moves to IndexedDB.

### Retired Creator contribution routes

Photo contribution intake is no longer accepted. Every HTTP method on the
exact `/api/v1/creator-contributions` path and every descendant path returns
`410 Gone` before JSON, form, or image body parsers and before session/store
creation. The response is `Cache-Control: no-store` and uses the transitional
error envelope:

```json
{
  "error": {
    "code": "creator_contributions_retired",
    "message": "Photo contribution uploads are no longer accepted."
  }
}
```

The tombstone intentionally has no authentication, queue, persistence,
generation, review, or publication behavior. Nearby paths that do not begin
with the exact segment `creator-contributions` retain normal routing, including
`404` for unknown routes. Clients must not retry or retain upload drafts after
receiving this terminal response. The supported browser also runs a versioned,
best-effort deletion of the retired `vincity-creator-contributions` IndexedDB
database. It records completion only after IndexedDB confirms deletion; blocked
or failed cleanup remains unmarked and is retried on a later launch.

The remainder of this document is the target API contract.

## 4. Errors

HTTP failures follow RFC 9457 Problem Details:

```json
{
  "type": "https://vincity.example/problems/aggregate-version-conflict",
  "title": "Aggregate version conflict",
  "status": 409,
  "detail": "Parcel state changed after expected version 7.",
  "instance": "/api/v1/sync/push#01JEXAMPLE",
  "code": "aggregate_version_conflict",
  "requestId": "01JREQUEST",
  "errors": []
}
```

`code` is the stable programmatic identifier. `detail` is localized for a person and must not be parsed. Validation errors add bounded entries containing JSON Pointer `path` and `code` without echoing secrets.

## 5. Sessions

### `POST /api/v1/sessions/anonymous`

Creates or resumes an anonymous shared-world identity. A device-generated resume secret may be exchanged through a secure, rate-limited flow defined by the eventual identity adapter; it is not a Solo Realm save.

Response `201`:

```json
{
  "sessionId": "01JSESSION",
  "actorId": "01JPLAYER",
  "accessToken": "<opaque-or-JWT-token>",
  "accessTokenExpiresAt": "2026-08-01T12:15:00Z",
  "refreshMode": "secure-cookie"
}
```

Linked OIDC identities are added later without changing `actorId`. Refresh material must not be exposed to JavaScript when the chosen deployment supports a secure HttpOnly, SameSite cookie flow.

## 6. World catalogue

### `GET /api/v1/world-releases`

Returns supported release summaries, locales, compatibility, and status. It is public and paginated with an opaque cursor.

### `GET /api/v1/world-releases/{releaseId}`

Returns or redirects to an immutable manifest. A minimal manifest has:

```json
{
  "schemaVersion": 1,
  "releaseId": "nha-trang-downtown-v3",
  "status": "planned",
  "defaultLocale": "vi-VN",
  "supportedLocales": ["vi-VN", "en"],
  "bounds": {
    "type": "Polygon",
    "coordinates": [
      [
        [109.179, 12.193],
        [109.22, 12.193],
        [109.22, 12.263],
        [109.179, 12.263],
        [109.179, 12.193]
      ]
    ]
  },
  "coordinateSystems": {
    "source": "EPSG:4326",
    "overview": "EPSG:3857",
    "simulation": "EPSG:32649"
  },
  "artifacts": [],
  "sourceRegistryUrl": "https://assets.example.invalid/releases/example/sources.json",
  "attributionUrl": "https://assets.example.invalid/releases/example/attribution.html",
  "compatibility": {
    "client": ">=0.1.0 <0.2.0",
    "modApi": ">=1.0.0 <2.0.0"
  }
}
```

Example host names are non-deployable placeholders. `nha-trang-downtown-v3` is accurately shown as planned; a successful build does not publish it. Its approximately 34.8 km² rectangle is the exact current job boundary, not a claim of final municipal coverage. The transitional HTTP release definition has an empty `artifacts` list. The generated same-origin pack manifest closes over 235 artifacts totalling 112,641,556 bytes: 114 independent 512 m `street-lod0` GLBs, 114 corresponding building-presentation JSON sidecars, and seven shared products, with no monolithic render GLB. Its deterministic serialized manifest SHA-256 is `9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d`. Each schema-3 tile product binds its sidecar by product kind, artifact ID, canonical feature count, placement count, and the `geometry-vertex-mean-half-open-tile-v1` ownership rule. The sidecar wire shape is authoritative in [`building-presentation-tile-v1.schema.json`](../src/world/presentation/schemas/building-presentation-tile-v1.schema.json); build and browser adapters add cross-field, digest, registry, and complete-coverage checks. Release publication still requires immutable remote artifacts and all promotion gates. Artifact URLs are same-origin or explicitly allowlisted and must match their declared hash and size. V2 remains pinned only for the exact curator-review path; clients must not silently reinterpret it as v3.

The required v3 `collision` artifact is 7,527,163 raw bytes and uses `schemaVersion: 4`, `representation: "building-presentation-footprints-grid-v1"`, 128 m cells, `coordinatePrecisionM: 0.01`, and `coordinatePrecisionRule: "decimal-to-fixed-2-v1"`. Its stable-ID-sorted obstacle catalogue carries a quantized aggregate `[minX,minZ,maxX,maxZ]` bound plus `footprints`, an array of one to four closed five-point `[x,z]` rings derived from exact registered model bounds and the sidecar transform. `presentationPlacementCount` is 30,806 across 30,307 canonical IDs; cell values are bounded obstacle indexes used only as the broad phase. `pedestrianRoadCorridors` uses `representation: "pedestrian-centerline-clearance-grid-v1"` and contains 12,928 deduplicated `[startX,startZ,endX,endZ,halfWidthM]` segments in width-expanded cells, but those segments cannot override visible model collision. Before enabling movement, the browser binds the collision origin, obstacle count, and presentation-placement count to the manifest, reconstructs exact obstacle-cell coverage, and reconstructs every corridor tuple and cell from the navigation graph. The trusted current-world selection carries `collisionSchemaVersion: 4`; the v3 release ID and `downtown-corridor-streaming@1.0.0` recipe independently imply the same requirement. A conflict or schema-1/2/3 substitution fails before walking, scooter, or fleet state is created. Missing, extra, inconsistent, or forged references likewise fail closed. Only that frozen cross-validated snapshot may perform exact player-circle-to-visible-ring tests.

The whole-pack `navigation-preview` artifact carries the complete admitted v3 graph of 11,278 nodes and 12,928 pedestrian edges. Point-and-run has a pure defensive ceiling of 250,000 nodes and 250,000 edges, validates and indexes one private snapshot at release load, and routes deterministically within the component reachable from the nearest start node without re-indexing on each pointer action. The browser's separate 8 MiB required-artifact gate is tighter than that algorithmic ceiling; a future graph cannot claim browser admission merely because it remains under 250,000. The router does not connect separate components, supply a navmesh, or make collision/navigation tiled products.

## 7. Realm reads

### `GET /api/v1/realms/{realmId}/snapshot`

Returns an authorized durable projection for initial shared join:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "realmKind": "shared",
  "worldReleaseId": "nha-trang-downtown-v3",
  "actorId": "01JPLAYER",
  "cursor": "opaque-event-cursor",
  "player": {},
  "inventory": {},
  "buildings": [],
  "vehicles": []
}
```

Snapshots are read models, not trusted command input. Large spatial state is obtained through release tiles and realtime interest management.

### `GET /api/v1/parcels/{parcelId}?realmId={realmId}`

Returns immutable parcel rules from the release combined with authorized realm projection such as claim and construction state. The response includes `aggregateVersion`, `worldReleaseId`, and provenance links.

## 8. Durable command envelope

Clients submit durable state changes through sync push:

```json
{
  "schemaVersion": 1,
  "commandId": "01JCOMMAND",
  "commandType": "parcel.claim",
  "realmId": "01JREALM",
  "actorId": "01JPLAYER",
  "deviceId": "01JDEVICE",
  "clientSequence": 42,
  "clientCreatedAt": "2026-08-01T12:00:00Z",
  "aggregate": {
    "kind": "parcel",
    "id": "01JPARCEL",
    "expectedVersion": 7
  },
  "payload": {
    "claimKind": "build-lease"
  }
}
```

Rules:

- `commandId` is globally idempotent for its realm and never reused for different bytes.
- `actorId` must match the authenticated actor or an explicitly delegated subject.
- `deviceId` and monotonically increasing `clientSequence` help diagnostics and replay detection but do not replace `commandId`.
- `expectedVersion` is zero for a not-yet-created aggregate and otherwise the last version observed by the client.
- The server validates authorization, current release compatibility, schema, limits, and current aggregate state.
- Accepted commands and emitted events are immutable. Corrections use compensating commands/events.

## 9. Push and pull synchronization

### `POST /api/v1/sync/push`

Request:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "commands": []
}
```

Commands are evaluated in list order, but the batch is not globally atomic across aggregates. Each result is independently durable and idempotent.

Response `200`:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "results": [
    {
      "commandId": "01JCOMMAND",
      "status": "accepted",
      "aggregateVersion": 8,
      "eventIds": ["01JEVENT"],
      "problem": null
    }
  ],
  "cursor": "opaque-event-cursor"
}
```

`status` is `accepted`, `duplicate`, `conflict`, or `rejected`. A duplicate returns the original durable result. A conflict includes a problem and current aggregate version when disclosure is authorized. A rejected command is not retried unchanged. Transport failures may be retried with the same command IDs.

### `GET /api/v1/sync/pull?realmId={realmId}&cursor={cursor}&limit={limit}`

Returns events visible to the actor after an opaque realm cursor:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "events": [],
  "nextCursor": "opaque-next-cursor",
  "hasMore": false
}
```

An expired cursor returns a problem directing the client to fetch a fresh realm snapshot. Cursors are opaque, scoped to realm/actor visibility, and must not encode an authorization assumption the server fails to recheck.

## 10. Domain event envelope

```json
{
  "schemaVersion": 1,
  "eventId": "01JEVENT",
  "eventType": "parcel.claimed",
  "realmId": "01JREALM",
  "aggregate": {
    "kind": "parcel",
    "id": "01JPARCEL",
    "version": 8
  },
  "actorId": "01JPLAYER",
  "recordedAt": "2026-08-01T12:00:00Z",
  "payload": {}
}
```

Initial durable events include `parcel.claimed`, `blueprint.placed`, `construction.started`, `construction.materials-contributed`, `construction.completed`, `vehicle.purchased`, and `player.checkpointed`. Exact payloads require their own versioned schemas.

## 11. Realtime tickets

### `POST /api/v1/realtime/tickets`

Request:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "zoneId": "nha-trang-core:z0",
  "protocolVersion": "1.0"
}
```

Response `201`:

```json
{
  "socketUrl": "wss://realtime.example.invalid/api/v1/zones/nha-trang-core%3Az0/socket",
  "ticket": "<single-use-ticket>",
  "expiresAt": "2026-08-01T12:00:30Z"
}
```

The browser connects with `?ticket=<url-encoded-ticket>`. Tickets are short lived, single use, scoped to actor/realm/zone/protocol, and never accepted as an HTTP access token. Proxies, access logs, traces, and error reporting must redact the query value and must not retain the complete socket URL.

## 12. WebSocket envelope and messages

Every message uses:

```json
{
  "protocolVersion": "1.0",
  "type": "player.input",
  "sequence": 12,
  "sentAt": "2026-08-01T12:00:00Z",
  "payload": {}
}
```

Client sequence is monotonic per connection. Server sequence is monotonic per connection. `sentAt` is diagnostic.

### Server `zone.welcome`

```json
{
  "worldReleaseId": "nha-trang-downtown-v3",
  "realmId": "01JREALM",
  "zoneId": "nha-trang-core:z0",
  "entityId": "01JENTITY",
  "serverTick": 1000,
  "tickRateHz": 30,
  "snapshotRateHz": 10,
  "simulationCrs": "EPSG:32649",
  "localOrigin": {
    "eastingM": 0,
    "northingM": 0,
    "elevationM": 0
  }
}
```

### Client `player.input`

```json
{
  "inputSequence": 91,
  "clientTick": 1012,
  "moveX": 0.0,
  "moveY": 1.0,
  "lookHeadingRad": 1.57,
  "actions": ["sprint"]
}
```

The server clamps values and rate, checks action state, and simulates motion. Direct client position updates are not accepted.

### Server `zone.snapshot`

```json
{
  "serverTick": 1015,
  "acknowledgedInputSequence": 91,
  "entities": [
    {
      "entityId": "01JENTITY",
      "kind": "player",
      "eastingM": 0,
      "northingM": 0,
      "elevationM": 0,
      "headingRad": 1.57,
      "velocityEastMps": 0,
      "velocityNorthMps": 1.4,
      "revision": 8
    }
  ],
  "removedEntityIds": []
}
```

Other initial messages are `zone.delta`, `zone.interest-changed`, `zone.durable-cursor-advanced`, `zone.redirect`, `connection.ping`, `connection.pong`, and `connection.problem`. Realtime notification may prompt HTTP pull; it does not replace the durable event stream.

## 13. Reconnection and realm behavior

On disconnect, the client retains a bounded input buffer, attempts reconnect with backoff and a new ticket, then reconciles from the authoritative snapshot. If the shared service remains unavailable, the UI may offer a separate Solo Realm. It must not replay shared movement or durable commands into solo under the shared realm ID and must not later promote solo economic state.

## 14. Versioning and compatibility

- `/api/v1` changes only compatibly: additive optional response fields and new endpoints/message types.
- Removing/renaming fields, changing meaning/units, or narrowing inputs requires `/api/v2` or a versioned payload schema with an explicit migration window.
- Realtime versions use `major.minor`. A server accepts the current major and may accept one previous minor; major mismatch fails before simulation join.
- Commands and events carry independent integer `schemaVersion` values and are upcast only by tested deterministic transformations.
- World manifests declare client and mod compatibility. Published bytes and IDs remain immutable.

## 15. Limits and caching

The server publishes request, batch, payload, and rate limits in documentation and returns standard rate-limit headers plus `Retry-After` where applicable. Limits apply before expensive parsing or asset work.

Release manifests and content-hashed assets may be cached immutably. Session, realm, parcel, sync, ticket, and personalized responses use private/no-store policies as appropriate. CORS uses an explicit origin allowlist; credentials are never combined with wildcard origins.

## 16. Local Solo Realm contract

Solo mode does not call shared endpoints. It uses the same semantic command/event names where useful, with a separate local authority and IDs prefixed only by metadata, not by weakening schema validation. The current `localStorage` record contains schema version and bounded solo state. The future IndexedDB database adds:

- save and schema version;
- realm kind and ID;
- exact world release ID and hashes;
- snapshots and ordered local events/commands;
- applied migration IDs;
- enabled mod IDs, versions, and hashes; and
- last known-good recovery checkpoint.

Local data is exportable only through a bounded, checksummed archive that is validated as untrusted on import.

The current bounded Solo state is schema version 4 and is bound to `nha-trang-downtown-v3`. Its `player.transport` is exactly `walking`, `scooter`, `car`, or `bus`; vehicle kinds are not accepted as arbitrary strings. `player.checkpoint` remains the canonical versioned walking/player pose, while `player.vehicleFleetCheckpoint` is either `null` before the world pack initializes or a bounded fleet snapshot with this logical shape:

```json
{
  "schemaVersion": 1,
  "playerId": "solo-player-v1",
  "activeVehicleId": "downtown-preview-car-v1",
  "vehicles": [
    {
      "vehicleId": "downtown-preview-car-v1",
      "archetypeId": "car",
      "spawnRef": {
        "id": "downtown-preview-car-spawn-v1",
        "version": 1
      },
      "position": {
        "crs": "EPSG:32649",
        "eastingM": 303824.2,
        "northingM": 1353862.68,
        "elevationM": 0.12
      },
      "headingRad": 6.2476,
      "speedMps": 0,
      "steeringAngleRad": 0,
      "velocityEastMps": 0,
      "velocityNorthMps": 0,
      "occupancy": {
        "mode": "ridden",
        "riderId": "solo-player-v1"
      }
    }
  ]
}
```

The actual initialized checkpoint contains at least one scooter, car, and bus and is bounded to 64 vehicles. IDs are unique, coordinates are canonical UTM meters, and each vehicle retains a versioned spawn reference. At most one vehicle may be ridden by the local player. When `transport` is `walking`, `activeVehicleId` must be `null`; otherwise the active vehicle must exist, be ridden by the same `playerId`, and have the matching archetype. A parked vehicle has null rider, zero speed, zero steering, and zero velocity.

The persistence envelope remains version 1 while the contained Solo state is version 4. Loading a valid v1 state with schema 1 or 2, or a valid v2 state with schema 3, runs a deterministic migration before persistence validation. Only compatible camera mode survives; position, checkpoints, claims, and fleet state reset, and the player respawns visibly on foot in v3. The fleet checkpoint is local Solo authority only. It is never accepted as a Shared Realm position, occupancy, vehicle purchase, or ownership claim.
