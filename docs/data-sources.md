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

| Category                   | Initial policy                                                                                                                         | Examples of intended use                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| OpenStreetMap data         | Baseline candidate, with ODbL obligations recorded and honored                                                                         | roads, names, footprints, land use, public POIs                                                                               |
| OSM public raster tiles    | Prohibited as production/offline source                                                                                                | none; generate or contract for appropriate tiles                                                                              |
| Live third-party map tiles | Not used by the game or world builder; require separate review before any future adapter                                               | none in the current preview                                                                                                   |
| Licensed street imagery    | Optional acquisition input only after item-level terms, privacy, attribution, and output-licence review; never canonical geography     | muted palette and coarse visual-rhythm cues for generic, quarantined building candidates                                      |
| Government/open data       | Candidate only after exact licence review                                                                                              | boundaries, elevation, public parks, transport                                                                                |
| Commercial data            | Candidate only with a written licence covering all uses                                                                                | imagery, terrain, business or building detail                                                                                 |
| On-site survey             | Allowed with consent, privacy controls, contributor grant, and provenance                                                              | reviewed widths, accessibility, and authored reference photography; visual contributions alone are not geographic corrections |
| Business/owner submission  | Allowed after rights and identity checks appropriate to the claim                                                                      | occupancy correction, original logo or façade asset                                                                           |
| Original project art       | Allowed with contributor/asset licence                                                                                                 | generic roads, vegetation, props, building kits                                                                               |
| Procedural/AI candidate    | Quarantined proposal only after input/provider terms review; requires complete Foundry provenance, automated gates, and human approval | generic envelope-bound models, textures, vegetation, or props; never geography or factual-place replacement                   |

OpenStreetMap data is licensed under ODbL. Follow the [OSM attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines), preserve notices, and review share-alike obligations for derived databases. Do not mix source layers in a way that makes compliance impossible.

The current preview loads only generated, same-origin game assets from the pinned source snapshot. A future live overview adapter would require a separate data, provider-terms, privacy, offline, cost, and architecture review and could never authorize tracing its rendered content.

### 3.1 Licensed street imagery for generic visual candidates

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

`npm run world:street-imagery` currently uses KartaView. The adapter accepts
only bounded, public, active, provider-blurred Vietnamese JPEG observations
from the admitted API and CDN origins. It bounds discovery and image bytes,
checks media signatures and hashes, and does not retain source pixels or image
URLs in the generated GLB or public summary. Provider blurring does not clear
privacy: face, licence-plate, sensitive-detail, visual-similarity, and rights
gates remain `review`. Zero accepted matches is a successful no-op. The command
never edits a source layer, world manifest, public catalogue, or published
`WorldRelease`.

Current source decisions are:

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

The zero digest is an explanatory placeholder and cannot pass publication checks. The rectangular bounds mirror the current planned scaffold and must be replaced by the reviewed gameplay polygon. `observedAt` is distinct from acquisition time and may be unknown. Permissions are recorded from the actual terms; they are not inferred from the source being accessible. An approved entry cannot be changed in place after a release; corrections create a new registry version.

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

This v2 material is an unpublished preview input, not a promoted
`WorldRelease`. It can be built side-by-side without changing the browser or
the no-argument v1 build:

```bash
npm run world:build -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

The optional licensed-imagery worker accepts the same reviewed job path:

```bash
npm run world:street-imagery -- data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json
```

Any result from that second command stays private, pending, and unpublished.
The v2 KartaView registry entry has `candidate` status and no approved release
artifact. A recorded run at `2026-08-03T01:43:58Z` queried three items, admitted
one item, matched `osm-way-1050183741-building`, and quarantined one generic
candidate with no failure. This proves the bounded acquisition-to-quarantine
path for one observation only; it is not a coverage guarantee, accepted source
snapshot, reviewed likeness, or published world asset.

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

1. Define the exact `nha-trang-core` polygon and intended use.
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

Examples:

- road width may be computed from lane count and road class, with `confidence: "inferred"` and a rule such as `road-width-v1`;
- missing building height may use levels or a neighborhood/class default;
- procedural trees may be seeded inside eligible green-space polygons while respecting road/building clearance;
- a tourist landmark without a licensed model may use a generic massing block and factual label; and
- a business anchor may reserve a site category without branded geometry.

Procedural generation uses a recorded seed and rule version so the same release inputs produce identical output.

Deterministically processed, licensed geodata remains canonical. A procedural rule or AI generator may consume a derived envelope and semantic category to propose generic content, but it cannot supply or override coordinates, road connectivity, parcels, place names, tenant observations, or other claims about Nha Trang. Generation is optional: the project must be able to publish from licensed geodata and original/manual assets without an external model.

## 8. AI World Foundry provenance and approval

The foundation implements provider-neutral generation-request and candidate validation contracts plus deterministic procedural massing/texture recipes. No AI generator adapter, provider, or model has been adopted. `nha-trang-core-v1` has independently content-addressed `street-lod0` render tiles. A separate, explicit development build adds one original code-only GLB façade candidate bound to `osm-way-776833646-building`; the base/production manifest and public asset root contain no candidate descriptor or candidate bytes. The candidate consumes no image or model input, stays inside the source-derived footprint/height envelope, passes pinned GLB, geometry, performance, file-safety, privacy, and code-only similarity gates, and is exposed only through the development build's `developmentVisualPreview` catalogue whose review is `pending` and publication is `not-published`. It is not a promoted release artifact and must be labeled `Technical preview — not approved`. These deterministic procedural products do not change canonical geography or imply exact façade reconstruction. The Foundry's initial role is candidate inference or deterministic procedural generation, not foundation-model training or fine-tuning.

The Creator Foundry contribution slice is a separate intake layer. It records a release/feature reference, rights attestations, deterministic style and palette inputs, optional public credit, and a digest of separately quarantined media. Its current asynchronous adapter emits only a `mock-generation-plan` with substantive gates left at `review`; it generates no mesh, texture, interior, avatar, pet, tree, or release artifact. Intake never upgrades a photograph into canonical evidence. A factual map correction still requires an approved source or authored-correction workflow and a new release build.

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

Creator attribution is a separate visual-asset field. When explicitly opted in
and approved, use `Visual contribution by {displayName}`. Never combine the name
into the real venue title or describe the contributor as the owner of a place,
building, land, tenant, trademark, source dataset, or photographed animal.

Public factual names can still create trademark, consumer-confusion, or local-law concerns. The presentation policy must be reviewed before public release.

## 10. Privacy and sensitive geography

Exclude personal routines, unpublished addresses, private access details, faces, licence plates, Wi-Fi identifiers, private security infrastructure, and any source collected without appropriate consent. General public building geometry is not permission to turn a residence into a named gameplay target.

Survey and creator media should be access controlled, minimized, redacted before use, and deleted according to a documented retention policy. The browser contribution boundary decodes, dimension-bounds, and re-encodes supported images before upload so the original EXIF and unnecessary metadata are not transmitted. The server still validates media signatures, byte and quota limits, hashes, session ownership, and deletion; re-encoding and an uploader attestation do not replace malware, face, plate, sensitive-detail, similarity, and human review.

Building reference media must be uploader-owned or authorized, lawfully captured from a public place, and free of bystanders, readable licence plates, private access information, and sensitive geography. One exterior image does not prove hidden façades, exact dimensions, ownership, occupancy, or any interior. A generic generated fit-out must be labeled `mock interior — not surveyed or verified` unless a separate rights-cleared interior survey supports a more specific claim.

Portrait intake is limited to a self portrait or one explicitly consenting adult. Minors, random recognizable people, and photos containing other recognizable people are excluded from the initial workflow. Raw selfies and portraits remain private source inputs, never public hover images; a generated public avatar badge requires separate review and opt-in. Animal and tree photos remain subject to the same ownership, privacy, metadata, and output-review controls.

The development memory quarantine is process-lifetime storage, not a production retention policy. A public service requires a documented retention duration, purpose limitation, least-privilege access and access logs, deletion and backup-expiry behavior, takedown/appeal handling, and a way to withdraw public credit through a replacement release. Published assets must not allow recovery of unnecessary raw imagery or metadata.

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
