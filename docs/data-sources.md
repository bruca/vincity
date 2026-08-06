# Data sources, provenance, and licensing

## 1. Policy

Vincity may resemble Nha Trang only through data and assets that the project has the right to acquire, transform, store, redistribute, cache offline, and use commercially. A source being publicly visible or technically downloadable does not grant those rights.

Every source must pass a documented review before ingestion. Every resulting feature must remain traceable through the transformation pipeline. Unknown provenance is a build failure, not a backlog item.

This document is an engineering policy, not legal advice. Material licence, privacy, trademark, or database-right uncertainty requires review by qualified counsel before publication.

## 2. Google Maps is not a source dataset

Do not scrape, trace, digitize, screenshot, bulk-download, or manually transcribe Google Maps, Google Earth, Street View, Google satellite imagery, Google 3D tiles, or Google business content into Vincity.

Current [Google Maps Platform Terms](https://cloud.google.com/maps-platform/terms) specifically restrict exporting/scraping content and creating content such as traced roads, building outlines, 3D buildings, terrain, and tree-location datasets. [Places API policies](https://developers.google.com/maps/documentation/places/web-service/policies) also restrict storage and require attribution. Vincity's offline, editable, non-Google map dataset is therefore built independently.

Do not use Google as a visual QA surface for copying missing geometry or appearance. A future live Google integration requires a separate legal and architectural decision and must not feed the canonical world release.

## 3. Source categories

| Category                   | Initial policy                                                                                                                                               | Examples of intended use                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| OpenStreetMap data         | Baseline candidate, with ODbL obligations recorded and honored                                                                                               | roads, names, footprints, land use, public POIs                                                                               |
| Overture Buildings         | Approved for the unpublished v2 curator pack and planned v3 corridor after exact pinned-bbox comparison, per-feature lineage preservation, and ODbL handling | missing building footprints and supported dimensional attributes; never businesses                                            |
| Geofabrik OSM extracts     | Registered source for the planned v3 corridor; exact dated PBF, timestamp, checksum, extraction recipe, and relation limitation are retained                 | offline Vietnam road, place, and building extraction in `world-builder`                                                       |
| OSM public raster tiles    | Prohibited as production/offline source                                                                                                                      | none; generate or contract for appropriate tiles                                                                              |
| Live third-party map tiles | Not used by the game or world builder; require separate review before any future adapter                                                                     | none in the current preview                                                                                                   |
| Licensed street imagery    | Archived experiment; not on the active building pipeline and never canonical geography                                                                       | no current release input                                                                                                      |
| Government/open data       | Candidate only after exact licence review                                                                                                                    | boundaries, elevation, public parks, transport                                                                                |
| Commercial data            | Candidate only with a written licence covering all uses                                                                                                      | imagery, terrain, business or building detail                                                                                 |
| On-site survey             | Allowed with consent, privacy controls, contributor grant, and provenance                                                                                    | reviewed widths, accessibility, and authored reference photography; visual contributions alone are not geographic corrections |
| Business/owner submission  | Allowed after rights and identity checks appropriate to the claim                                                                                            | occupancy correction, original logo or façade asset                                                                           |
| Original project art       | Allowed with contributor/asset licence                                                                                                                       | generic roads, vegetation, props, building kits                                                                               |
| Procedural/AI candidate    | Quarantined proposal only after input/provider terms review; requires complete Foundry provenance, automated gates, and human approval                       | generic envelope-bound models, textures, vegetation, or props; never geography or factual-place replacement                   |

OpenStreetMap data is licensed under ODbL. Follow the [OSM attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines), preserve notices, and review share-alike obligations for derived databases. Do not mix source layers in a way that makes compliance impossible.

The current preview loads only generated world products and registered,
same-origin game assets tied to the pinned source snapshot. A future live
overview adapter would require a separate data, provider-terms, privacy,
offline, cost, and architecture review and could never authorize tracing its
rendered content.

### 3.1 Source-driven building acquisition

The pilot uses bounded OpenStreetMap Overpass snapshots because Overpass can
query footprints together with useful semantics such as `height`,
`building:levels`, `building:part`, `min_height`, roofs, names, addresses, and
use tags. Public Overpass is an acquisition convenience for small reviewed
bounds, not a browser/runtime API or the production expansion backend. Exact
queries, response timestamps, bytes, checksums, bbox, and attribution are
registered before normalization.

The planned v3 corridor applies that expansion path to the exact WGS84 bounds
`[109.179, 12.193, 109.22, 12.263]`. Roads, names, places, mapped vegetation,
water, beaches, land use, and OSM building semantics derive from dated
Geofabrik `vietnam-260804.osm.pbf`. A same-bounds Overture Buildings release
`2026-07-22.0` supplies the separately conflated footprint layer. Overture is
admitted only because the measured comparison materially improves coverage;
its ODbL licence, upstream `sources[]`, stable IDs, geometry conflicts, and
missing attributes remain in the build report. OSM continues to own
road/street names and place/occupancy observations. No source is silently
preferred merely because it has more features.

Canonical semantic/source geometry and street-detail metrics remain in metres.
The v3 schema-4 runtime collision product is a separate release-owned gameplay
layer. It groups one to four closed `[x,z]` rings under each canonical building
ID, derived from exact pinned model-local X/Z bounds and the same position, yaw,
and uniform scale published in the building-presentation sidecars. Rings and
aggregate bounds are quantized to a declared 0.01 m precision; this encoding
does not alter the lossless WGS84 normalized source envelope or canonical
feature identity. Its 128 m cells contain only broad-phase obstacle references.
A separate clearance grid derives from the same pedestrian centerlines and
sourced-or-versioned-inferred road widths used by navigation and rendering, but
it never makes a visible building part walk-through. Compact low-poly
archetypes, Kenney CC0 components, and an isometric overview remain generated
presentation rather than geographic truth. The 13 source slivers needing
sub-0.35 visual scale are explicitly reported as low-confidence presentation
exceptions rather than altered geography.

### 3.2 Archived licensed-street-imagery experiment

Street-level imagery is neither a map source nor permission to reconstruct a
building. It may enter only the optional acquisition stage of `world-builder`,
after which the deterministic release build remains offline. An admitted image
may influence a deliberately muted colour palette and coarse normalized visual
rhythm inside an already canonical building envelope. It cannot supply or
change a footprint, height, road, street or place name, tenant, logo, sign,
storefront, hidden side, interior, or other geographic fact. Matching a camera
view to a building is a review proposal, not proof that the image depicts that
building.

The implemented operator path is:

```text
bounded licensed-image discovery
              |
              v
view/distance proposal against canonical OSM-derived buildings
              |
              v
privacy-minimized muted palette + coarse rhythm descriptor
              |
              v
generic unbranded envelope-bound GLB
              |
              v
private content-addressed quarantine -> human review -> new release only
```

The unsupported historical `npm run world:street-imagery` experiment uses KartaView. The adapter accepts
only bounded, public, active, provider-blurred Vietnamese JPEG observations
from the admitted API and CDN origins. It bounds discovery and image bytes,
checks media signatures and hashes, and does not retain source pixels or image
URLs in the generated GLB or public summary. Provider blurring does not clear
privacy: face, licence-plate, sensitive-detail, visual-similarity, and rights
gates remain `review`. Zero accepted matches is a successful no-op. The command
never edits a source layer, world manifest, public catalogue, or published
`WorldRelease`.

Historical source decisions were:

| Provider  | Decision                                              | Licence and operational boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KartaView | Immediate optional adapter                            | [KartaView terms](https://kartaview.org/terms) license street images and 3D spatial data under CC BY-SA 4.0. Each admitted observation records the item ID, capture and acquisition times, image digest, terms and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) links, and `© Grab and KartaView Contributors`. Candidate output is conservatively CC BY-SA 4.0: preserve attribution, identify changes, link the licence, distribute adaptations under the same licence, and do not add contradictory restrictions. The hosted API is an optional acquisition convenience, not a required runtime or release-build dependency. The v1 pilot queried one item and admitted none. A bounded v2 pilot at `2026-08-03T01:43:58Z` queried three items, admitted one licensed observation, matched one canonical building, and wrote one generic candidate to private quarantine with no failure. Neither run establishes catalogue coverage or accepts imagery into a release. |
| Panoramax | Strategic self-hosted target; adapter not implemented | Panoramax publishes an [open-source server and clients](https://gitlab.com/panoramax) and a [STAC/OGC API](https://docs.panoramax.fr/backend/api/api/). Its [federation policy](https://docs.panoramax.fr/federated-catalog/) accepts Etalab Open Licence 2.0 or CC BY-SA 4.0 content, but instances and items can use other or proprietary terms. Ingestion must validate every item and fail closed. The public federation returned no downtown Nha Trang items for the pilot bounds on 2026-08-02, so Vincity must not imply present coverage. A future Vincity-hosted instance and contributor-authorized capture programme is preferred over dependence on a hosted catalogue.                                                                                                                                                                                                                                                                                                           |

The imagery licence covers the image, not every depicted right. Architectural
copyright, artwork, trademarks, branded trade dress, privacy, publicity,
property access, and contributor authority need separate review. In particular,
Vietnam's current public-place exception describes photographing architectural
and artistic works for image presentation **not for commercial purposes**; see
Article 25(1)(h) of [Law No. 07/2022/QH15](https://www.wipo.int/wipolex/en/legislation/details/21740).
Vincity therefore does not claim that this pipeline creates an exact or
commercially cleared façade reconstruction. It intentionally produces generic
visual candidates and keeps every exact output private and pending until
qualified rights and human review.

## 4. Source registry

Each acquisition is represented by a machine-readable registry entry stored with the future world definition. A minimum entry has this shape:

```json
{
  "schemaVersion": 1,
  "sourceId": "osm-vietnam-2026-08-01",
  "title": "OpenStreetMap Vietnam extract",
  "custodian": "OpenStreetMap contributors",
  "homepage": "https://www.openstreetmap.org/copyright",
  "acquiredAt": "2026-08-01T00:00:00Z",
  "observedAt": null,
  "license": {
    "id": "ODbL-1.0",
    "url": "https://opendatacommons.org/licenses/odbl/1-0/",
    "attribution": "© OpenStreetMap contributors"
  },
  "permissions": {
    "commercialUse": true,
    "modify": true,
    "redistribute": true,
    "offlineCache": true
  },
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
  "artifact": {
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "bytes": 123456
  },
  "review": {
    "status": "approved",
    "reviewedAt": "2026-08-01T00:00:00Z",
    "notes": "ODbL attribution and derived-database handling required."
  }
}
```

The zero digest and coordinates are explanatory placeholders and cannot pass publication checks; this example is not the v3 registry entry. Each real entry must use its exact reviewed release bounds. `observedAt` is distinct from acquisition time and may be unknown. Permissions are recorded from the actual terms; they are not inferred from the source being accessible. An approved entry cannot be changed in place after a release; corrections create a new registry version.

Raw downloads normally live in controlled build storage, not Git. The registry, checksum, licence text/reference, fetch procedure, and minimal fixtures belong in version control. The first preview is such a minimal fixture: `nha-trang-core-v1/downtown-2026-08-02.overpass.json`, bounded to roughly 0.17 km² and paired with its exact Overpass query. It is sufficient to exercise local deterministic generation and is not a complete downtown source extract.

The next bounded expansion exercise is checked in separately as
`nha-trang-core-v2`, rather than changing v1 in place. Its combined
downtown-and-northwest WGS84 bounds are
`[109.1927, 12.239, 109.199, 12.2441]`. OpenStreetMap reported source timestamp
`2026-08-03T01:33:21Z`; acquisition completed at
`2026-08-03T01:34:51Z`. The 152,937-byte snapshot has SHA-256
`bf95ab601e60ba8c69da26ad2059ff82e5165205723508bea6904ea2e046bf99`
and is paired with the exact query, approved ODbL registry record, and seeded
job below `data/world/nha-trang-core-v2/`.

This v2 material remains an unpublished preview input, not a promoted
`WorldRelease`. It is retained for the separately packaged curator-review
contract and exact-hash visual inspection; it is no longer the normal browser
or no-argument world-build input. The v1 fixture remains historical provenance
and cannot be selected at runtime. Operators reproducing the v2 source pack
must name its job explicitly:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

The v2 density job also pins Overture Buildings release `2026-07-22.0` for the
same bbox. The 202,863-byte GeoJSON has SHA-256
`2442d76ee489e623c0436e4c06acf29b3e495e6d49d412f19903f8357f755a28`.
Its raw extract contains 394 features; release clipping admits 392. Overture's
OSM-first lineage represents all 65 base OSM building ways, so the versioned
merge replaces those matches and admits 327 additional footprints without
dropping an unmatched base building. The semantic product retains the GERS ID,
dataset release, every upstream dataset/record/confidence entry, ODbL notice,
and the explicit `overture-osm-first-building-coverage-v1` rule. The quality
report records zero unresolved base conflicts.

The normal browser and no-argument build now target a third immutable identity,
`nha-trang-downtown-v3` / `nha-trang-downtown-corridor-preview`. It remains
`status: planned` and unpublished even though it is runnable. Its exact
registered inputs are:

- Geofabrik `vietnam-260804.osm.pbf`, source timestamp
  `2026-08-04T20:20:51Z`, 326,025,468 bytes, SHA-256
  `377d47d830d1719893957144530fbb6ca44c51ffa90d26a88a9e691cca2db34f`;
- the deterministic `vincity-geofabrik-pbf-extractor@1.1.0` output, 6,749,086
  bytes, SHA-256
  `9bad00ef393d57570aad173dfb5c6d519e1669b7671c21e6dbb166d12e515ed5`,
  containing 10,263 elements: 1,876 tagged nodes, 8,377 tagged ways, and 10
  complete outer-only multipolygon relations; and
- Overture Buildings `2026-07-22.0`, whose 30,304-feature raw same-bounds
  GeoJSON is 15,258,975 bytes with SHA-256
  `9f41873f39bb2b706cc6332d40d93cd3c002e5219d1bd1fe28c6cb6f64343a89`.
  Its deterministic lossless-geometry normalized gzip is 2,158,801 bytes with
  SHA-256
  `0aeb3439d0e2cc75ff1803c1e4b49133144c67dd343219f874130293fd1d891d`.

The OSM normalization yields 1,934 base buildings, 2,781 roads, 1,901 places,
184 mapped trees, 135 green spaces, 17 water features, and 2 beaches. The
Overture comparison admits 30,288 supplemental footprints, replaces 1,915
OSM-lineage matches, preserves 19 unmatched base buildings, and produces
30,307 final building footprints. Normalized upstream-source occurrences are
20,583 Microsoft ML Buildings, 7,776 Google Open Buildings, and 1,929
OpenStreetMap records; these are Overture lineage records, not permission to
ingest Google Maps, Street View, Places, or imagery. Only 5 final buildings
have a sourced height and 672 have a sourced level count; 30,302 heights are
explicit inference results. No roof shapes and only 2 building addresses are
sourced in the current build.

The current PBF adapter admits a deliberately bounded relation subset: 10
complete outer-only multipolygons, including Chợ Đầm. It excludes 15 candidate
relations that require inner-ring support or have incomplete outer geometry,
so some relation-defined buildings, water, land use, or boundaries may still
be absent. The 0.02-degree node-completion padding is an extraction aid, not
additional release coverage; normalization clips features to the registered
v3 bounds. The supported relation policy, excluded-relation count, inferred
dimensions, and every unresolved base building ID remain release-quality
evidence rather than being hidden by procedural art.

The measured build emits 114 populated 512 m `street-lod0` GLBs and no
monolithic `render-glb`. Those render artifacts total 81,817,908 bytes (about
81.8 MB). Another 114 building-presentation sidecars total 10,675,280 bytes
and cover all 30,307 canonical buildings with 30,806 unique Kenney placements.
The schema-4 whole-pack collision artifact is 7,527,163 raw bytes. It indexes
30,806 admitted visible model parts under 30,307 canonical building IDs at
0.01 m precision and includes 12,928 deduplicated pedestrian centerline
segments. The complete admitted
road graph contains 11,278 nodes and 12,928 pedestrian edges; the bounded
router consumes the full graph but routes only inside the component reachable
from its start and does not infer missing cross-component connections. This is
not a pedestrian navmesh, surveyed sidewalk layer, or tiled collision product.

The manifest catalogues 235 artifacts totalling 112,641,556 bytes before the
manifest itself, so the complete corridor exceeds the current 64 MiB offline-
pack cap and remains an online streamed set. Its deterministic serialized
manifest SHA-256 is
`9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d`.
These sizes and hashes are deterministic build evidence, not a licence or
publication approval.

The registered OSM snapshots contain source ways tagged `natural=beach`; the
builder clips and renders admitted polygons as canonical sand. It
does not turn the open coastline line into a guessed ocean polygon. The sea
continuation is generated presentation context, while the mountain frame uses
exact registered Kenney Nature Kit cliff and rock models outside the pack. Both
are non-pickable, non-colliding presentation scenery with
`geographicTruth: false`; real terrain must wait for a separately licensed and
registered elevation source.

V3 is accepted as an input to an unpublished local build, not as a published
world release. Promotion still requires licence/attribution, deterministic
rebuild, geographic and visual review, representative traversal, migration,
performance, and operating gates. A successful local build does not change
that status.
The earlier KartaView result remains private historical quarantine evidence and
is not a world input or active roadmap dependency.

## 5. Feature provenance

Every normalized feature must carry or reference:

- stable Vincity feature ID;
- source registry ID and source feature ID;
- observation/acquisition time;
- transformation pipeline and version;
- confidence: `surveyed`, `sourced`, `inferred`, `procedural`, or `unknown`;
- rule IDs for inferred attributes;
- contributor/correction reference where applicable; and
- superseded feature ID when a release migration replaces it.

If a normalized feature references generated content, it must also link the exact approved candidate hash and AI World Foundry record. Generated geometry cannot become the provenance for a real-world coordinate, name, occupancy, parcel, road, or source correction.

When multiple sources disagree, do not silently select the most convenient value. Preserve candidates in the build report, apply a versioned precedence rule, and surface unresolved material conflicts for curator review.

## 6. Ingestion and release workflow

1. Define the exact immutable release bounds or polygon and intended use.
2. Register the source and verify its checksum, terms, geographic scope, and acquisition method.
3. Keep a lossless normalized layer in WGS84 (`EPSG:4326`).
4. Validate geometry, Unicode, required tags, bounds, duplicate IDs, and prohibited/sensitive content.
5. Derive gameplay geometry in UTM 49N (`EPSG:32649`) using pinned tools.
6. Apply deterministic, versioned inference rules to canonical geodata.
7. Optionally create generic content candidates through the planned provider-neutral AI World Foundry, without allowing the generator to alter canonical constraints.
8. Quarantine and deterministically normalize candidates; run geometry, performance, similarity, privacy, security, rights, and semantic checks followed by explicit human review.
9. Admit only exact-hash-approved content to the release input layer.
10. Generate overview, render, collision, navmesh, road-graph, and semantic outputs from canonical geodata plus approved content.
11. Run topology, seam, routing, asset-budget, provenance, licence, and deterministic-hash checks.
12. Produce a human-readable coverage/quality report and machine-readable release manifest.
13. Stage assets by content hash; promote the catalogue entry only after all checks pass.

Generated-visual promotion uses the machine-readable schemas and authenticated curator workflow in the [signed visual review contract](visual-review.md). A review signature binds the exact pending provenance, input-rights, and output-licence records as well as model and validation bytes; changing any record requires a new review.

Generated PMTiles, GLB, textures, collision, and navmesh files are build products. Corrections must target a registered source snapshot or authored correction layer and then rebuild.

## 7. Inference, procedural content, and canonical truth

Source data will omit widths, lanes, sidewalks, heights, roofs, tree positions, and materials. Versioned rules may infer them, but must never present inference as surveyed fact.

The OSM normalizer preserves the parsed source height and level-count values
alongside bounded gameplay values. A height above 180 m or a level count above
256 remains sourced evidence, but its semantic record keeps the explicit cap
rule and original numeric value, while the world quality report counts the
capped subset separately. A height calculated from sourced levels remains
inferred even though its level-count evidence is sourced.

Examples:

- road width may be computed from lane count and road class, with `confidence: "inferred"` and a rule such as `road-width-v1`;
- missing building height may use levels or a neighborhood/class default;
- procedural trees may be seeded inside eligible green-space polygons while respecting road/building clearance;
- a tourist landmark without a licensed model may use a generic massing block and factual label; and
- a business anchor may reserve a site category without branded geometry.

Procedural generation uses a recorded seed and rule version so the same release inputs produce identical output.

Deterministically processed, licensed geodata remains canonical. A procedural rule or AI generator may consume a derived envelope and semantic category to propose generic content, but it cannot supply or override coordinates, road connectivity, parcels, place names, tenant observations, or other claims about Nha Trang. Generation is optional: the project must be able to publish from licensed geodata and original/manual assets without an external model.

## 8. AI World Foundry provenance and approval

The foundation implements provider-neutral generation-request and candidate validation contracts plus deterministic procedural massing/texture recipes. No AI generator adapter, provider, or model has been adopted. Normal v3 base and development manifests contain independently content-addressed `street-lod0` render tiles and registered CC0 cosmetic art, with no generated-candidate descriptor or candidate bytes. The separately packaged v2 curator-review world retains its exact inspection fixtures as non-runtime review evidence; they are not copied or relabelled into v3 and are not promoted release artifacts. These deterministic procedural products do not change canonical geography or imply exact façade reconstruction. The Foundry's initial role is candidate inference or deterministic procedural generation, not foundation-model training or fine-tuning.

The retired Creator Foundry intake is not a source layer and accepts no new
media. Its dormant schemas and private fixtures cannot enter a world build. A
factual map correction still requires an approved source or authored-correction
workflow and a new release build.

Each request and candidate must have machine-readable records equivalent to:

```json
{
  "request": {
    "schemaVersion": 1,
    "requestId": "generic-cafe-shell-request",
    "envelope": {
      "crs": "EPSG:32649",
      "minEastingM": 520000,
      "minNorthingM": 1353000,
      "minElevationM": 0,
      "maxEastingM": 520020,
      "maxNorthingM": 1353020,
      "maxElevationM": 12
    },
    "assetKind": "generic-cafe-shell",
    "brief": "Create a generic, unbranded café shell appropriate for Nha Trang.",
    "contentPolicy": {
      "generic": true,
      "branded": false,
      "exactReplica": false
    },
    "inputRights": [
      {
        "inputId": "generic-cafe-brief-v1",
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "rightsBasis": "owned",
        "licenseId": "project-original",
        "rightsReviewed": true,
        "generatorUseAllowed": true
      }
    ]
  },
  "candidate": {
    "schemaVersion": 1,
    "candidateId": "generic-cafe-shell-candidate",
    "requestId": "generic-cafe-shell-request",
    "generator": {
      "kind": "ai",
      "providerId": "reviewed-provider-id",
      "modelId": "reviewed-model-id",
      "version": "immutable-provider-version"
    },
    "promptOrRecipeSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "inputRights": [
      {
        "inputId": "generic-cafe-brief-v1",
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "rightsBasis": "owned",
        "licenseId": "project-original",
        "rightsReviewed": true,
        "generatorUseAllowed": true
      }
    ],
    "outputLicense": {
      "id": "project-original",
      "rightsReviewed": true,
      "commercialUse": true,
      "modify": true,
      "redistribute": true,
      "offlineCache": true
    },
    "seed": "foundry-example-0001",
    "artifact": {
      "mediaType": "model/gltf-binary",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "bytes": 8192,
      "bounds": {
        "crs": "EPSG:32649",
        "minEastingM": 520004,
        "minNorthingM": 1353004,
        "minElevationM": 0,
        "maxEastingM": 520008,
        "maxNorthingM": 1353008,
        "maxElevationM": 8
      }
    },
    "validation": {
      "geometry": "pass",
      "performance": "pass",
      "similarity": "review",
      "privacy": "pass",
      "fileSafety": "pass"
    },
    "approval": {
      "status": "approved",
      "reviewerId": "curator-id",
      "reviewedAt": "2026-08-02T00:00:00Z",
      "approvedSha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "notes": null
    }
  }
}
```

For a deterministic procedural generator, `providerId` identifies the internal tool, `modelId` is explicitly `null`, and `version` identifies the pinned generator. The exact prompt or recipe is retained in controlled build storage when its rights and sensitivity permit; the release-facing record always includes its hash. A seed is required but is not a claim that an external model is deterministic. Candidate bytes and their SHA-256 identity are authoritative after generation.

`inputRights` must cover possession, modification, disclosure to the reviewed provider when applicable, generator use, and the intended output/distribution. Inputs are limited to project-owned work, material explicitly licensed for the workflow, or documented synthetic material with traceable permitted ancestry. Google/restricted map content, unknown-rights images, real storefront copying, private survey media without consent, and personal data are prohibited even as prompts or references. Generation cannot launder an incompatible source or licence.

Automated checks must include:

- file/archive safety, supported formats/extensions, finite transforms, coordinate frame, and content hashes;
- fit within the canonical envelope, setbacks/clearance, collision, navmesh interfaces, scale, and ground contact;
- triangle/polygon, draw-call, material, texture, animation, compressed-size, memory, and LOD budgets;
- suspicious similarity to disallowed references, logos, readable marks, branded trade dress, and exact real façades; and
- faces, licence plates, personal/sensitive information, embedded metadata/text, and other privacy risks.

Automated similarity and privacy results are triage signals, not proof of rights or safety. A human curator reviews the exact normalized bytes, provenance, licence, cultural fit, factual implications, flagged similarity/privacy findings, and visual quality. Approval binds that content hash. Any edit or regeneration creates a new candidate requiring all gates and review again.

Only an approved candidate may enter a new immutable world release. A generator cannot write to canonical geodata, overwrite a published artifact, update a live realm, or self-approve. Rejected candidates are quarantined or deleted under the recorded retention policy.

The initial project performs no foundation-model training or fine-tuning. Future fine-tuning requires a separate architecture/legal decision and an item-level corpus manifest containing only project-owned, explicitly training-licensed, or documented synthetic items derived from such material. The corpus must support lineage, removal, reevaluation, and licence/privacy audits.

## 9. Place names, businesses, and trademarks

A `PlaceAnchor` is an observed fact with a source and time. A `Site` or `Parcel` is longer-lived game geometry. Occupancy changes must not change parcel identity or silently overwrite player construction.

- Preserve `name:vi` or the best permitted Vietnamese name as canonical.
- Normalize to Unicode NFC; do not strip diacritics for IDs or search storage.
- Store alternate and English names as attributed variants, not replacements.
- Record category separately from brand/name.
- Display an observation or release date when current occupancy matters.
- Provide a correction/removal path for business owners and affected people.
- Do not reproduce logos, uniforms, distinctive interiors, exact storefront art, copyrighted photos, or trade dress without rights.
- Do not imply that a real business sponsors, owns, approves, or is purchasable through Vincity.

Art-asset authorship and source-data attribution remain separate from real
venue titles. Never describe an asset author as the owner of a place, building,
land, tenant, trademark, or source dataset.

Public factual names can still create trademark, consumer-confusion, or local-law concerns. The presentation policy must be reviewed before public release.

## 10. Privacy and sensitive geography

Exclude personal routines, unpublished addresses, private access details, faces, licence plates, Wi-Fi identifiers, private security infrastructure, and any source collected without appropriate consent. General public building geometry is not permission to turn a residence into a named gameplay target.

The supported client and API do not accept building photos, portraits, animal
photos, or tree photos. If survey media is introduced by a future separately
approved operator workflow, it requires its own access, minimization, privacy,
rights, retention, deletion, and release decision. A generic fit-out remains
`mock interior — not surveyed or verified` unless a separately rights-cleared
interior survey supports a more specific claim.

## 11. Attribution and distribution

The release manifest lists all source registry entries and required attribution. The client must show concise attribution in both map modes and link to a complete, locally available attribution page. Offline map packs include the same notices.

Asset downloads, source databases, produced maps, and compiled game bundles can have different obligations. Keep licences adjacent to each artifact class; do not suggest that the repository MIT licence covers imported data or third-party assets.

## 12. Updates and corrections

World releases are immutable snapshots. A refresh:

1. registers new source snapshots;
2. rebuilds deterministically;
3. compares geometry, names, occupancy, and IDs;
4. classifies changes as safe, review required, or incompatible;
5. produces parcel/building migration proposals; and
6. publishes a new release without deleting the prior assets while a supported realm references them.

Player construction is never moved or deleted solely because an upstream feature changed. Material conflicts require a migration decision, player communication, and recoverable rollback.
