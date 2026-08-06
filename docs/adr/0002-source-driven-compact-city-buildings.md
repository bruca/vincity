# ADR 0002: Source-driven compact city buildings

- Status: Accepted
- Date: 2026-08-03
- Supersedes: the player-facing building-photo path in ADR 0001
- Amended by: ADR 0003 for presentation-aligned gameplay collision and
  schema-4 tile-failure behavior; canonical source geometry remains unchanged

## Context

Vincity needs a recognizable Nha Trang world with real street layout, building
footprints, useful height/level data, names, and honest provenance. The earlier
player photo flow added privacy, rights, moderation, storage, and model risks
without improving geographic coverage. Stock grid-city models alone also
cannot represent Nha Trang's irregular footprints and roads.

The desired presentation is a compact, bright, low-poly city-builder similar in
readability to Kenney's Starter Kit City Builder. Presentation must not silently
change simulation units or turn procedural art into a real-world observation.

## Decision

1. Retire player photo intake and photo-to-building generation. Exact legacy
   contribution routes return `410 Gone` before parsing or storage.
2. Keep canonical WGS84/UTM geometry, collision, navigation, footprint spans,
   and height rules at one gameplay/render unit per metre for `street-lod0`.
3. Acquire small pilot snapshots with bounded OpenStreetMap Overpass queries.
   A public Overpass instance is never a runtime or bulk-production dependency.
4. Build repeatable expansion inputs from date-pinned Geofabrik Vietnam OSM
   extracts with registered checksums, timestamps, licences, and extraction
   recipes.
5. Compare a pinned Overture Buildings release against each expansion bbox.
   Overture may fill missing footprints or parts only when the comparison shows
   a material improvement and preserves `sources[]`, stable IDs, conflicts,
   confidence, and ODbL obligations. OSM remains the source for roads, street
   names, POIs, and occupancy observations.
6. Generate a deterministic visual profile for each building. It records the
   art recipe/seed, form and use archetypes, roof/style basis, canonical metric
   contract, palette/asset provenance, and every inference rule. Cosmetic
   details stay within the canonical envelope.
   The first implementation is the opt-in
   `compact-city-diorama@1.0.0` recipe; it changes render presentation only and
   leaves semantic, collision, and navigation products invariant.
7. Create the miniature city-builder feeling through low-poly form, flat
   colour, a 20° perspective overview lens at a 45° bearing, and later
   `overview-lod2`. Apply one declared, reversible overview-only presentation
   transform to the complete visible city layout so roads, buildings, pads,
   vegetation, vehicles, labels, and reviewed overlays retain consistent
   proportions. The transform must not alter canonical simulation geometry,
   source envelopes, navigation, collision, selection identity, or saves;
   Street mode remains one metre per render unit.
   Complete building templates may use a declared building-only uniform scale
   ceiling of 12 metres per upstream grid unit when the source envelope admits
   it. Surface cells and street furniture remain at eight metres; the fit may
   reduce but never move or stretch a template beyond its canonical footprint.
   Low- and mid-rise envelopes of at least 900, 1,800, or 3,000 m² may receive
   at most two, three, or four horizontally spaced complete models from one
   compatible silhouette family. Secondary footprints may be no more than five
   per cent wider or deeper than the primary model, and every slot receives a
   final polygon-fit check. Geometry fit may reduce the count; buildings over
   32 metres plus tower and skyscraper archetypes stay singular, and every
   instance retains one canonical feature identity and envelope.
8. Admit only free art compatible with commercial use, modification, and
   redistribution. Kenney city-kit GLBs are eligible CC0 cosmetic components,
   but a stock square building cannot replace or distort a source footprint.

## Source choices

| Source                                                                | Role                                                                      | Useful data                                                                        | Decision                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright)              | Canonical roads, names, POIs, building semantics                          | footprints, parts, heights, levels, roofs, names, addresses, use tags              | Adopted under ODbL                              |
| [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API)      | Bounded pilot acquisition                                                 | filtered OSM JSON by bbox/tag                                                      | Development only; no runtime/bulk dependency    |
| [Geofabrik Vietnam](https://download.geofabrik.de/asia/vietnam.html)  | Repeatable expansion acquisition                                          | date-pinned OSM PBF extracts                                                       | Planned production input                        |
| [Overture Buildings](https://docs.overturemaps.org/guides/buildings/) | Coverage comparison and possible fill layer                               | footprints/parts, height/floors/roofs where present, stable IDs and source records | Planned audit; admit only after measured review |
| Google Open Buildings                                                 | Indirect Overture upstream or separately reviewed low-confidence evidence | ML footprints; the temporal product has coarse relative height                     | Not a direct initial input                      |

Google Open Buildings is an open research dataset distinct from Google Maps.
This decision does not permit Google Maps, Street View, Earth, imagery, business
content, or 3D tiles as source or visual QA material.

## Art choices

The [Kenney Starter Kit City Builder](https://github.com/KenneyNL/Starter-Kit-City-Builder)
uses MIT-licensed Godot code and declares its bundled sprites, GLBs, and sounds
CC0. Vincity does not adopt its Godot runtime or scripts. Its exact GLBs,
colormap, README, and licence evidence are pinned at commit
`4535092b740b378b700efd9df9e27a631815b84a` in a machine-readable registry that
records every file's digest, size, bounds, intended role, licence, and collision
policy.

The v2 overview admits five building and two tree GLBs plus their shared
colormap. The browser accepts them only from same-origin paths and verifies
their registered byte size and SHA-256 before Babylon parses or instances them.
They are cosmetic, non-pickable, and collision-free. Building instances use
the declared 12-metre ceiling and bounded compound tiers above; vegetation and
surface instances retain their eight-metre ceiling. Every instance fits within
its source building or green-space polygon and cannot move or rename canonical
features. The registered square road, pavement, grass, and
fountain tiles are not instantiated because a fictional grid or unobserved
landmark would replace real Nha Trang facts. Source centerlines and widths
instead receive the compatible flat palette and deterministic join geometry.
Kenney's official City Kit (Commercial) 2.1 and City Kit (Industrial) 1.0 are
separately admitted as bounded large-building catalogues. Their exact official
archive sizes and SHA-256 digests, retained CC0 licence evidence, complete GLB
inventories, selected byte hashes, shared textures, native bounds, and local
`+Z` frontage convention live in pack-specific registries. Only nine
Commercial and seven Industrial GLBs are vendored. They remain cosmetic and
collision-free: a source semantic may make an industrial form eligible, but a
stock model cannot infer use, height, footprint, identity, or appearance.

## Consequences

- The city can expand asynchronously without a live provider or paid API.
- Footprint/layout similarity is source-backed; façade likeness is not claimed.
- Missing heights, roofs, addresses, and names remain visible quality gaps.
- Overture adds a conflation and ODbL review step rather than becoming an
  automatic source of truth.
- Procedural shells remain source-backed render evidence for irregular
  buildings. ADR 0003 supersedes their use as the normal schema-4 gameplay
  collider or as a larger runtime fallback beneath admitted CC0 templates.
- Existing photo-intake modules and private candidate fixtures are dormant
  historical code until a separate cleanup change removes them safely.
- The supported browser deletes legacy local photo-draft storage on startup and
  retries after blocked or failed deletion instead of stranding inaccessible
  personal media.

## Delivery order

1. Retire upload UI/API. The interim normal-play building-information drawer was
   subsequently removed; source facts remain in artifacts and asset inspection
   is curator-only.
2. Add deterministic compact archetypes to the existing v2 OSM pack.
3. Preserve additional OSM levels/roof/address fields and expose quality gaps.
4. Build and validate an exact Kenney cosmetic-component catalogue. (Complete
   for the pinned Starter Kit subset.)
5. Produce the Overture-vs-OSM v2 bbox coverage/conflict report.
6. Add date-pinned Geofabrik extraction and adjacent immutable releases.
7. Generate `overview-lod2`, then complete geographic, visual, traversal,
   performance, migration, and publication gates.
