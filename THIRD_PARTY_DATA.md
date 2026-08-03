# Third-party data notices

Vincity's code is MIT-licensed. Real-world data and generated world databases
keep their own licenses and notices; they are not relicensed as MIT.
Software dependencies follow the separate
[`docs/software-policy.md`](docs/software-policy.md) policy and ship their own
license and NOTICE material.

The `nha-trang-core-v1` preview includes one bounded OpenStreetMap Overpass
snapshot acquired on 2026-08-02. Its exact query, source timestamp, byte size,
SHA-256 digest, and review record live beside it in
`data/world/nha-trang-core-v1/`. It is a build input, not a published release.

The separate `nha-trang-core-v2` expansion exercise includes a combined
downtown-and-northwest OpenStreetMap Overpass snapshot for WGS84 bounds
`[109.1927, 12.239, 109.199, 12.2441]`. The source was observed at
`2026-08-03T01:33:21Z` and acquired at `2026-08-03T01:34:51Z`; the exact
152,937-byte artifact has SHA-256
`bf95ab601e60ba8c69da26ad2059ff82e5165205723508bea6904ea2e046bf99`.
Its query, registry, and versioned build job live beside the snapshot in
`data/world/nha-trang-core-v2/`. These are unpublished preview inputs staged
under a new release and pack identity so they do not mutate v1. The browser and
the no-argument world build continue to use v1.

Expected notices include:

- OpenStreetMap-derived databases: `© OpenStreetMap contributors`, ODbL 1.0.
- KartaView street imagery admitted by the optional acquisition worker:
  `© Grab and KartaView Contributors`, CC BY-SA 4.0, with a link to the
  licence and an indication that Vincity mutes colours and reduces the image
  to coarse visual-rhythm cues for generic candidate art. Conservatively
  licensed derivative GLB candidates remain CC BY-SA 4.0 and share-alike.
- Overture data: Overture Maps Foundation plus every source notice shipped
  with the selected release; OSM-derived themes retain ODbL obligations.
- Google Research Open Buildings, if selected: the dataset's chosen open-data
  license and attribution. This dataset is distinct from Google Maps content.
- Copernicus DEM and ESA WorldCover, if selected: their dataset-specific source
  and attribution notices after review.

Google Maps, Google Places, Street View, Google Earth, and Google map tiles are
not permitted sources for the persistent, offline, editable game world.

The current KartaView adapter is an optional bounded acquisition step, not a
runtime imagery service or a public-release dependency. Discovery validates
the exact item, capture and acquisition times, licence, terms, and attribution.
The private candidate binding retains the observation/source identities,
image and descriptor hashes, licence, and attribution; a complete durable
source-registry record is still required before promotion. The adapter emits
only generic private candidates. It does not copy source pixels, logos, text,
business identity, image URLs, geometry, or names into those GLBs, and it
cannot alter the canonical OpenStreetMap-derived world. The production/public
game preview includes no KartaView imagery or KartaView-derived candidate.
Every such candidate is pending and not published until its exact hash passes
privacy, similarity, rights, attribution, and human review. An optional,
loopback-only curator build can stage a normalized and metadata-redacted
derivative under its isolated generated root for inspection. That derivative
retains the CC BY-SA 4.0 licence, attribution, and change indication; it is not
an approved release asset and is excluded from normal client packaging.

The v2 registry also lists KartaView only as a candidate source for optional
private acquisition; it is not an approved release input. A bounded v2 run at
`2026-08-03T01:43:58Z` queried three items, admitted one licensed observation,
matched one canonical building, and wrote one generic derivative candidate to
private quarantine with no failure. It remains pending and unpublished. This
single observation is not evidence of area-wide coverage or visual clearance.

Panoramax is a planned self-hostable acquisition platform, not a current data
source or dependency. Its public federation had no downtown Nha Trang coverage
when checked on 2026-08-02. A future import must validate each item's licence
and reject missing, proprietary, or incompatible terms; the Panoramax software
licence does not determine the licence of hosted photographs.

Procedural or model-generated files are quarantined candidates, not source
facts or release assets. Before promotion, retain the generator/model version,
input-rights records, recipe or prompt hash, seed, output hash, applicable
provider and output terms, automated reports, and human approval beside the
candidate notice. Generation does not remove upstream data, copyright,
trademark, privacy, or attribution obligations.

Neither CC BY-SA imagery nor a provider's blur clears depicted architectural
copyright, artwork, trademarks, trade dress, people, property access, or
commercial-use rights. Vincity's licensed-imagery pipeline creates deliberately
generic visual cues and does not claim an exact or commercially cleared façade
reconstruction.
