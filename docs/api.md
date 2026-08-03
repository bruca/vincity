# HTTP, sync, and realtime contracts

## 1. Contract status

This document defines the target version-1 durable and realtime contract. The current Express foundation implements a deliberately transitional save API and a session-scoped Creator Foundry contribution API described below; neither is the Shared Realm protocol. The contribution JSON Schemas currently live with the pure domain contract and will move to the future `packages/contracts` directory, whose schemas become the machine-readable authority. Examples here must remain valid against them.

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
- `GET /api/v1/world-releases/nha-trang-core-v1/manifest` returns `{ "release": <planned-release-definition> }`; any other ID returns 404.
- `GET /api/v1/player-state` creates or resumes the `vincity_session` HttpOnly, SameSite cookie and returns `{ "state": <solo-state> }`.
- `PUT /api/v1/player-state` accepts exactly `{ "state": <validated-solo-state> }` as `application/json`.

The prototype store is process memory, so it is lost on restart and is neither multi-instance safe nor durable. Request JSON is limited to 64 KiB. Prototype error bodies use `{ "error": { "code", "message" } }`; new target endpoints use Problem Details. The browser's schema-versioned `localStorage` fallback is a supported foundation path, bounded to 256,000 bytes. Migration must preserve existing solo saves or explicitly offer export/recovery before larger state moves to IndexedDB.

### Creator Foundry contribution routes

These implemented prototype routes exercise contribution intake, private
quarantine, asynchronous status, deletion, and IndexedDB fallback. They do not
provide 3D inference, review, approval, or release publication. Contribution
records are session isolated and returned with
`Cache-Control: private, no-store`; deletion is also no-store. Success bodies
contain `{ "contribution": <record> }`, except a successful delete, and errors
use the transitional `{ "error": { "code", "message" } }` envelope.

#### `POST /api/v1/creator-contributions`

Creates metadata before source bytes are uploaded. The JSON body has an exact
shape; unknown properties fail validation. A building must carry both a release
ID and feature ID intended to identify an existing building. The development
endpoint validates identifier shape but does not yet resolve that pair against
an immutable release catalogue; server-side target existence, kind, and
envelope authorization remain a required gate before generation or publication.
Other asset kinds may use both target fields as `null`.

```json
{
  "schemaVersion": 1,
  "assetKind": "building",
  "target": {
    "worldReleaseId": "nha-trang-core-v1",
    "featureId": "building:01EXAMPLE"
  },
  "customization": {
    "style": "modern",
    "palette": {
      "primary": "#F2C879",
      "secondary": "#2F6B5F",
      "accent": "#F8F3E7"
    }
  },
  "attribution": {
    "publicCredit": true,
    "displayName": "James Lock"
  },
  "contentPolicy": {
    "genericInterpretation": true,
    "exactReplica": false,
    "brandedMarks": false
  },
  "rights": {
    "sourceKind": "building-exterior",
    "rightsBasis": "uploader-owned",
    "depictedPerson": "none",
    "adultSubjectConsent": false,
    "noMinorsDepicted": true,
    "noOtherRecognizablePeople": true,
    "capturedFromPublicPlace": true,
    "uploaderOwnsOrControlsPhoto": true,
    "generatorUseAllowed": true,
    "projectUseAllowed": true,
    "noPropertyOwnershipClaim": true
  }
}
```

`assetKind` is `building`, `avatar`, `pet`, `animal`, or `tree`. `style` is
`original`, `modern`, or `retro`; these are generic visual recipes, not factual
claims. Palette values are six-digit hexadecimal colours and are normalized to
uppercase. Public credit requires a trimmed, NFC-normalized display name of at
most 64 characters; private contributions require `displayName: null`.

Rights combinations are cross-validated:

- a building requires `building-exterior`, no depicted person, and lawful
  public-place capture;
- a self avatar requires an uploader-owned `selfie` and adult consent;
- an authorized adult avatar requires `authorized-adult-portrait`, an
  `authorized` basis, and explicit adult-subject consent;
- pets and animals require `animal-photo`; trees require `tree-photo`; and
- all kinds reject minors, other recognizable people, exact replicas, branded
  marks, and real-property claims.

Response `201` begins at `status: "awaiting-upload"` and includes a ULID
`contributionId`, normalized request fields, `sourceImage: null`,
`candidate: null`, `failure: null`, and server timestamps.

#### `PUT /api/v1/creator-contributions/{contributionId}/source-image`

Attaches one raw request body using exactly `image/jpeg`, `image/png`, or
`image/webp`. The browser first decodes, bounds either dimension to 2048 pixels,
and re-encodes the selected image so original EXIF and unnecessary embedded
metadata are not sent. The API independently limits the re-encoded body to
8 MiB, validates its magic signature against the media type, computes SHA-256,
and stores only private quarantined bytes. It returns `200` with source metadata
containing media type, byte count, and digest; no API route returns the bytes.

#### `POST /api/v1/creator-contributions/{contributionId}/submit`

Accepts exactly:

```json
{ "schemaVersion": 1 }
```

The contribution must have a source image. Response `202` reports
`status: "queued"`; repeated submit after queueing is idempotent. The internal
development queue advances through `generating` and then either `needs-review`
or `failed`. `needs-review` currently contains only a deterministic,
content-addressed `mock-generation-plan`: substantive file-safety, geometry,
performance, privacy, rights, and similarity results remain `review`, human
review is `pending`, and publication is `not-published`.

#### `GET /api/v1/creator-contributions/{contributionId}`

Returns `200` with the session-owned record. Status is one of
`awaiting-upload`, `queued`, `generating`, `needs-review`, or `failed`. A record
created by another session is indistinguishable from an unknown ID and returns
`404`.

#### `DELETE /api/v1/creator-contributions/{contributionId}`

Deletes the session-owned development record and zeroes its in-memory source
buffer before removal. Success is `204` with no body. Unknown or other-session
records return `404`. A production adapter must document deletion from durable
quarantine and backups; this route is not that production guarantee.

The memory adapter permits at most 20 records and 32 MiB of raw source bytes per
session, and 128 MiB per process. It returns `429` when a quota is exhausted.
All records disappear on process restart. Raw source media is not stored in
`localStorage`; an unavailable API may leave a private, unsubmitted IndexedDB
draft that must pass the entire contract again when retried. See
[Creator Foundry contribution slice](creator-foundry.md).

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
  "releaseId": "nha-trang-core-v1",
  "status": "planned",
  "defaultLocale": "vi-VN",
  "supportedLocales": ["vi-VN", "en"],
  "bounds": {
    "type": "Polygon",
    "coordinates": [
      [
        [109.185, 12.225],
        [109.21, 12.225],
        [109.21, 12.255],
        [109.185, 12.255],
        [109.185, 12.225]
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

Example host names are non-deployable placeholders. `nha-trang-core-v1` is accurately shown as planned with no artifacts; publication requires nonempty immutable artifacts and successful release gates. The rectangular bounds mirror the current scaffold and must be replaced by the reviewed release polygon. Artifact URLs are same-origin or explicitly allowlisted and must match their declared hash and size.

## 7. Realm reads

### `GET /api/v1/realms/{realmId}/snapshot`

Returns an authorized durable projection for initial shared join:

```json
{
  "schemaVersion": 1,
  "realmId": "01JREALM",
  "realmKind": "shared",
  "worldReleaseId": "nha-trang-core-v1",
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
  "worldReleaseId": "nha-trang-core-v1",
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

The current bounded Solo state is schema version 2. Its `player.transport` is exactly `walking`, `scooter`, `car`, or `bus`; vehicle kinds are not accepted as arbitrary strings. `player.checkpoint` remains the canonical versioned walking/player pose, while `player.vehicleFleetCheckpoint` is either `null` before the world pack initializes or a bounded fleet snapshot with this logical shape:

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

The persistence envelope remains version 1 while the contained Solo state is version 2. Loading a valid version-1 scooter state runs a deterministic migration before persistence validation: compatible view state, claims, and the last player checkpoint survive, the session resumes visibly on foot, the legacy scooter payload is not trusted, and the generated fleet is reconstructed from the immutable release. The fleet checkpoint is local Solo authority only. It is never accepted as a Shared Realm position, occupancy, vehicle purchase, or ownership claim.
