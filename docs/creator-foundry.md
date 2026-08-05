# Creator Foundry contribution slice

> **Retired 2026-08-03:** this document preserves the design and security
> evidence of an abandoned prototype. The supported client has no photo input,
> the API returns `410 Gone` before parsing every former contribution route,
> and none of the workflow below is on the roadmap or release path. The active
> replacement is the source-driven building catalogue in
> [requirements](requirements.md) and [roadmap](roadmap.md).

## 1. Decision and current status

This document records the historical Creator Foundry product and trust boundary
as of 2026-08-02. The retired player-facing slice let a player click a building or a
sourced place label, prepare one rights-attested exterior photo, view exactly
three deterministic local 3D mock styles, and choose one. The chosen style is
submitted asynchronously, or preserved with the sanitized photo as an
IndexedDB draft if the prototype API is unavailable. The lower-level intake
contract still carries other planned asset kinds, but they are not exposed in
this simplified building journey.

The runnable intake development adapter produces only a content-addressed
`mock-generation-plan`. It does **not** infer a mesh, texture a building, make
an interior, rig an avatar or animal, add a follower, approve a candidate, or
publish a world release. Those capabilities remain later work. The deterministic
mock proves the contribution, quarantine, queue, provenance, and review-state
boundaries without adopting a model or pretending that generated detail is
real-world truth.

Separately from player intake, the explicit development world build produces
one original, code-only GLB façade candidate for a fixed OSM building. The base
and production builds omit its descriptor and bytes. Its verified loader and
security tests remain development evidence, but the unrelated candidate is no
longer shown inside the player photo journey. It consumes no uploaded image or
AI checkpoint, remains pending human review and not published, and cannot alter
the canonical footprint, height, collision, road or place data. This is an
asset-review demonstration, not evidence that photo-to-3D generation or release
promotion is complete.

## 2. Product promise

Vincity starts with source-backed building footprints, road geometry, heights
where available, clearly inferred height rules where not, and sourced Vietnamese
place names. A selected building can receive a proposed visual contribution,
but the proposal may change only replaceable game art inside its canonical
envelope.

The desired creator journey is:

1. click a semantic building or a visible sourced place label;
2. resolve any place observation, such as a restaurant name, to its containing
   building while keeping the displayed place and immutable building target
   separate;
3. select one uploader-owned exterior photo and confirm the compact rights,
   public-place, privacy, project-use, and no-ownership statement;
4. let the browser remove metadata, bound the image, sample one colour locally,
   and build `original`, `modern`, and `retro` procedural recipes;
5. preview one recipe at a time as a presentation-only Babylon overlay inside
   the canonical building envelope;
6. choose one recipe, submit only that contribution to private quarantine, or
   retain the sanitized draft in IndexedDB when the API is unavailable; and
7. after future automated gates and human review, see an approved asset only in
   a **new** immutable `WorldRelease`.

These three immediate choices are not inference results. Their contract records
`scope: solo-local-preview`, procedural generator identity with `modelId: null`,
`reference.use: palette-only`, and not-published status. Real logos and trade
dress are not reproduced. A mapped place name is an observation and does not
turn an entire host footprint into that business's building.

`original` means a generic interpretation constrained by the submitted photo;
it is not a promise of exact reconstruction. The three style choices and colour
palette are versioned deterministic recipe inputs. A new preset version or any
manual edit produces new candidate bytes and therefore a new hash and review.

## 3. Canonical city versus replaceable art

The Creator Foundry has no authority to change any of the following:

- WGS84 or UTM coordinates;
- road names, topology, widths, or access rules;
- parcel, site, or building-footprint geometry;
- sourced or rule-derived building height and envelope constraints;
- place names, categories, tenant observations, or observation dates; or
- source registry, confidence, attribution, or stable feature identity.

A request references both `worldReleaseId` and `featureId`; it does not submit
coordinates or factual replacements. Generated geometry must fit the referenced
canonical envelope and pass scale, ground-contact, collision, navigation,
performance, and visual review. A plausible result never becomes evidence of
what exists in Nha Trang.

Named restaurants, hotels, cafés, and shops remain time-bound `PlaceAnchor`
observations. A visual contribution cannot copy a logo, branded interior,
distinctive trade dress, or exact façade unless a later rights-review policy
explicitly permits those exact materials. The current request contract requires
`genericInterpretation: true`, `exactReplica: false`, and
`brandedMarks: false`.

## 4. Intake and generation boundaries

Creator contribution intake is not itself the AI World Foundry:

```text
browser
  |  metadata + separately re-encoded image
  v
core-api contribution module
  |  session authorization / schema / signatures / quotas
  v
private quarantine + contribution status
  |  asynchronous internal queue/outbox boundary
  v
optional media-generating Foundry stage inside world-builder
  |  generator adapter -> deterministic normalization -> automated gates
  v
needs-review candidate --exact hash--> human curator
  |  explicit promotion input
  v
new immutable WorldRelease
```

`core-api` owns authenticated contribution intake, private quarantine,
deletion, and status. It never performs model inference, changes geodata,
self-approves output, or writes a release catalogue. The optional generation
module stays inside the existing `world-builder` workload. It may later run as
an isolated process or scale-to-zero batch worker behind the same port, but that
does not create a fourth initial backend service. `zone-server` has no role in
generation or approval.

The development memory adapter is deliberately temporary: at most 20 records
per session, 32 MiB of raw source media per session, and 128 MiB per process.
Records survive only for the process lifetime or until deletion. It is not a
durable store, production retention policy, moderation system, or Shared Realm
authority. A production adapter requires least-privilege object storage,
malware/decoder isolation, durable job state, per-actor rate limits, an outbox,
audited deletion, and a documented retention schedule.

## 5. Supported contribution classes

The version-1 metadata contract recognizes `building`, `avatar`, `pet`,
`animal`, and `tree` so the trust rules can be exercised consistently. That is
not a claim that those five runtime asset types are generated or playable yet.

### Buildings and interiors

A building contribution must target an existing feature in an immutable world
release and use a lawful exterior photo taken from a public place. A single
exterior photo cannot establish hidden sides, structural details, occupancy, or
interior layout. Future building reconstruction should prefer multiple
rights-cleared views, while still labeling model-completed views as inferred.

An enterable interior is a separate gameplay and asset product. Until a
licensed or owner-authorized interior survey exists, Vincity may generate only
a generic procedural fit-out based on category and the canonical envelope. The
UI must label it **mock interior — not surveyed or verified**. It cannot claim
to reproduce a real restaurant, hotel room, residence, or staff-only area.

### Avatars and guests

An avatar source may depict only the uploader or one explicitly consenting
adult. A guest is a player-created fictional game role based on that consent;
the contribution does not confer control over the real person or license use
outside the recorded grant. The preview rejects minors and photos containing
other recognizable people. It does not support turning an arbitrary person into
a recognizable NPC.

Raw portraits remain private source material and are never used as the public
hover image. A future public avatar badge must be separately generated,
reviewed, and enabled through explicit opt-in.

### Pets, animals, and trees

Animal and tree photos must be owned or authorized and must not include
recognizable people. A generated pet or animal mesh is only a visual candidate.
Following, ownership relationships, schedules, collision, animation, and
behavior are deterministic gameplay systems and cannot be inferred safely from
a photograph. `created by` or `companion of` is a game relationship, not legal
ownership of the photographed animal or its source media.

## 6. Upload, privacy, and safety policy

The browser accepts one JPEG, PNG, or WebP source, decodes it, caps either
dimension at 2048 pixels, and re-encodes it before upload. Re-encoding is the
EXIF and embedded-metadata removal boundary; clients must not upload the
original file bytes. The API independently caps the re-encoded body at 8 MiB,
checks the declared media type and magic signature, hashes the exact bytes, and
does not expose raw bytes through a read route.

An uploader must attest that:

- they created or control the photo, or have recorded authorization from the
  creator;
- the generator workflow and Vincity review/use are permitted;
- no minor or unconsenting recognizable person appears;
- exterior building media was captured lawfully from a public place;
- bystanders, readable licence plates, private access details, and sensitive
  geography have been removed; and
- the proposal makes no real-property ownership claim.

An attestation is an intake gate, not proof. Automated face, plate, metadata,
malware, similarity, and rights checks remain review signals, followed by a
human decision. Raw photos and portraits require purpose limitation, access
logging, a documented short retention period, user deletion, deletion from
backups under a defined schedule, and incident/takedown procedures before a
public upload service exists. Prompts, source media, faces, and exact locations
must not appear in routine logs or metrics.

Offline source media is stored only as a bounded IndexedDB draft, never in
`localStorage`. A local draft is not submitted, approved, shared, or entitled to
later promotion; replay into an available API must repeat schema, rights,
authorization, and image validation.

## 7. Attribution and ownership language

Public credit is optional and requires an NFC-normalized display name. After a
candidate is approved and published, the only default credit presentation is:

> Visual contribution by James Lock

It must not read `James Lock's Phúc Long`, `owned by James Lock`, or otherwise
suggest that the contributor owns the building, land, tenant, photographed
animal, trademark, or real business. Real place information and creator credit
remain separate fields. Hover cards must also avoid implying sponsorship,
employment, endorsement, authorship of canonical map data, or current occupancy.

The exact credit and optional reviewed public badge bind to the approved
candidate hash. Deleting private source media does not silently rewrite an
immutable release; a public-credit removal request is handled through the
documented takedown and replacement-release process.

## 8. Candidate and publication rules

The deterministic intake mock adapter records a procedural provider ID, versioned
recipe hash, source-image digest, style, palette, target IDs, and plan hash. It
sets canonical-geography validation to `pass`, leaves all substantive content
gates at `review`, sets human review to `pending`, and marks publication
`not-published`.

A future media-producing adapter must additionally record exact code revision,
checkpoint digest and licence, complete dependency/SBOM audit, input-rights
manifest, output licence, hardware/tool versions, seed, prompt or recipe hash,
generated-byte hashes, and all automated reports. Automated checks may reject
or flag output but never approve it. A named human curator approves the exact
normalized candidate hash. Any different output, crop, recolour, mesh edit,
rig, texture, or animation restarts every gate. Only an explicit promotion job
may include that approved hash in a new immutable release.

## 9. Model and tooling decision — 2026-08-02

The binding provider boundary is recorded in
[ADR 0001: Creator Foundry model-provider boundary](adr/0001-creator-foundry-model-provider-boundary.md).

Vincity will not use [Kimi K2](https://github.com/MoonshotAI/Kimi-K2) as the
3D generator: it is a large language/agentic model rather than an image-to-mesh
reconstruction system. Vincity will not train from scratch, fine-tune, or train
a foundation model for this slice. That work would require a separate ADR,
rights-cleared item-level corpus, removal process, evaluation suite, and a
compute/maintenance case; it would not make missing real-world geometry true.

The first useful comparison is the local deterministic mock. [TripoSR](https://github.com/VAST-AI-Research/TripoSR)
is only a benchmark candidate because its upstream project describes MIT code
and weights and roughly 6 GB VRAM inference; no code, checkpoint, or output is
adopted until an exact revision, checkpoint digest, all dependencies and assets,
input use, output rights, quality, and hardware cost pass the pinned audit.
[COLMAP](https://github.com/colmap/colmap) is a separate multi-photo
reconstruction candidate, also pending a pinned binary, dependency, licence,
privacy, capture, and quality audit.

[TRELLIS.2](https://github.com/microsoft/TRELLIS.2),
[Pixal3D](https://github.com/TencentARC/Pixal3D), and
[InstantMesh](https://github.com/TencentARC/InstantMesh) are blocked from the
required free/open-source path. Their currently documented or implemented
pipelines depend on NVIDIA components such as
[nvdiffrast](https://github.com/NVlabs/nvdiffrast/blob/main/LICENSE.txt) or
[nvdiffrec](https://github.com/NVlabs/nvdiffrec/blob/main/LICENSE.txt), whose
source licences restrict use to non-commercial research/evaluation. An
upstream MIT or Apache label does not override that transitive restriction.

[OpenLRM](https://github.com/3DTopia/OpenLRM) is rejected because its published
checkpoint is CC BY-NC 4.0 and the project identifies proprietary NVIDIA
components. [Stable Fast 3D](https://github.com/Stability-AI/stable-fast-3d)
is rejected because its Stability AI Community License is a custom,
revenue-thresholded source-available licence rather than a recognized free/open-source
licence.

[MakeHuman](https://github.com/makehumancommunity/makehuman),
[MediaPipe](https://github.com/google-ai-edge/mediapipe), and
[UniRig](https://github.com/VAST-AI-Research/UniRig) remain future avatar,
landmark, or rigging research candidates. Their exact code/assets/checkpoints,
dependencies, biometric/privacy behavior, export formats, and output rights
have not been audited, so none is adopted.

See [Reusable tooling and model evaluation](tooling-evaluation.md) for the
admission table and [Data sources, provenance, and licensing](data-sources.md)
for the release provenance rules.

## 10. Completion boundary

This vertical slice is complete only as an intake/queue contract when the
selection UI, privacy-safe preparation, API fallback, session isolation,
deletion, deterministic mock plan, and status path pass their tests. The larger
creator vision still requires, at minimum:

- a durable quarantined object-store and outbox adapter;
- production retention, deletion, identity, abuse, moderation, and appeal
  policies;
- a reviewed FOSS inference or photogrammetry adapter with measured output;
- automated asset/privacy/similarity gates and curator tooling;
- exact-hash promotion into a new release plus rollback evidence;
- enterable generic interior assets and navigation;
- reviewed, rigged avatar, pet, animal, and tree assets; and
- deterministic companion/NPC behavior and creator-credit presentation in the
  runtime.

No public upload or generated-content publication should be inferred from the
prototype endpoints.
