# ADR 0003: Presentation-aligned building collision

- Status: Accepted
- Date: 2026-08-06
- Supersedes: ADR 0002 decisions 2, 6, and 7 only where they require the
  gameplay-solid building footprint to equal the canonical source envelope or
  retain a larger canonical shell after presentation failure

## Context

ADR 0002 correctly separated real-world source geometry from replaceable
low-poly art. The first city-scale implementation nevertheless used each full
canonical source envelope for walking collision while fitting smaller complete
Kenney models inside it. Across the planned Nha Trang v3 build, the canonical
collision occupied 4,581,828.18 m² while the exact transformed visible model
bounds occupied 1,672,683.46 m². The remaining 2,909,144.72 m², or 63.49 per
cent of the old collision area, looked empty but blocked movement.

Canonical source envelopes are geographic evidence. A gameplay collider is a
release-owned simulation product. Keeping those concepts separate does not
permit art to move roads or change source facts, but it does require a player
to collide with what the release actually renders.

## Decision

1. Preserve every admitted WGS84 and UTM building envelope, stable feature ID,
   dimensions, height evidence, provenance, and inference record unchanged in
   reproducible source and semantic products.
2. The planned v3 runtime uses collision schema 4 with representation
   `building-presentation-footprints-grid-v1`. For each canonical building ID,
   the builder emits one to four closed gameplay-solid rings derived from the
   exact pinned model-local X/Z bounds and the same position, yaw, and uniform
   scale published in its building-presentation sidecar.
3. The builder deduplicates boundary sidecar references by stable instance ID,
   groups the resulting parts under their canonical feature ID, quantizes them
   to 0.01 m, computes an aggregate broad-phase bound, and indexes that bound in
   128 m cells. The current manifest binds 30,307 canonical IDs to 30,806
   presentation parts.
4. The model bounds are authoritative only for this release's gameplay-solid
   presentation proxy. They are not geographic observations and cannot change
   the canonical source envelope, feature identity, placement recipe, height,
   navigation graph, or provenance.
5. Walking, scooter, fleet, and later authoritative shared simulation consume
   the immutable release collision product. They never derive collision from
   Babylon runtime bounding information or a client-specific asset-load result.
6. A visible building part always wins a collision conflict. Width-derived
   pedestrian centerline corridors remain cross-validated preview metadata but
   cannot make a visible model walk-through.
7. A schema-4 tile is admitted only when its complete registered building
   presentation succeeds. A sidecar, template, or instantiation failure rejects
   the candidate tile so the streamer can retain a prior resident tile. Failure
   during required presentation startup fails world readiness. The renderer
   does not expose a larger canonical shell with smaller gameplay collision.
   Before a walking or vehicle translation reaches whole-release collision, the
   browser requires the actor's collision envelope plus one maximum fixed step
   to be completely covered by resident render-tile cores. It pauses the
   translation and requests every intersecting tile, including corner tiles,
   until that local presentation is resident. Turning and stopping remain
   available, and a failed unrelated overview tile does not disable movement.
8. Published releases remain immutable. A later model, registry-bound change,
   placement change, or collision rule requires a new release and migration
   evidence. The current v3 corridor is still planned and unpublished, so its
   staged artifacts may be rebuilt before promotion.

## Consequences

- Players can walk through genuinely visible gaps between adjacent fitted
  models, including separate parts assigned to one large source envelope.
- Visible models remain solid even where imperfect source geometry overlaps a
  generated pedestrian centerline.
- The complete gameplay collision artifact becomes smaller because every part
  is a five-point transformed rectangle rather than an arbitrary source ring.
- Canonical envelopes remain reproducible geographic truth but are no longer
  overloaded as close-range player collision.
- Presentation availability is required for a schema-4 city tile; silent shell
  fallback is not compatible with the visible-collision contract.
- Movement waits at an unready tile boundary instead of allowing whole-release
  collision to reveal a building that has not reached the scene. Held movement
  and point-run resume when the complete local presentation becomes resident.
