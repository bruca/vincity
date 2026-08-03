---
name: vincity-world-data
description: Import, normalize, validate, attribute, and publish Vincity real-world geodata including roads, names, terrain, buildings, vegetation, parcels, and place anchors. Use for world releases, map ingestion, projections, PMTiles or mesh generation, source licensing, provenance, geographic QA, or files under src/world and data tooling.
---

# Vincity World Data

## Workflow

1. Read `docs/data-sources.md`, `docs/architecture.md`, and the target release manifest.
2. Confirm the source permits persistent, offline, modified, and commercial game use before downloading or deriving anything.
3. Record source URL, release, access date, area, digest, license, attribution, transformation recipe, and confidence.
4. Clip reproducibly in WGS84, retain original IDs, and derive gameplay geometry in EPSG:32649 without replacing the source geometry.
5. Produce immutable, content-addressed artifacts and keep the geodata database separate from player state and original game art.
6. Quarantine procedural or model-generated assets as candidates. Record generator, model/checkpoint, recipe or prompt hash, seed, input rights/digests, output hash, and review; never let generation alter canonical geography.
7. Test schema, bounds, topology, stable IDs, seam continuity, deterministic output, attribution, and representative visual samples. Require human approval before a generated candidate enters a release.
8. Update source and operations documentation, then run `npm run check`.

## Stop conditions

- Never trace, scrape, compare against, or derive data or art from Google Maps, Places, Street View, Google Earth, or Google map tiles.
- Never bulk-download `tile.openstreetmap.org`; use licensed extracts and self-hosted tiles.
- Do not treat a government portal as an open license without dataset-specific terms.
- Do not publish a release with missing notices, unknown provenance, or invented street/place facts.
