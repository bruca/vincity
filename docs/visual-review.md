# Signed visual review contract

## Purpose and state

A technically valid generated visual is still quarantined content. Promotion requires a trusted human curator's Ed25519 signature over the exact candidate and all review evidence. Verification finishes before the staging command writes any object.

The checked trust root is [`data/world/curators/trusted-visual-curators.json`](../data/world/curators/trusted-visual-curators.json). It intentionally contains no curators, so reviewed-visual staging currently fails closed. Admitting a curator requires a reviewed repository change that adds one canonical Ed25519 SPKI public key and updates the pinned registry-file SHA-256 in `scripts/promote-approved-visual.js`. Private keys, synthetic test keys, and signatures produced by CI must never be committed.

Revoked or unknown curators do not verify. Curator IDs and public-key fingerprints must be unique. Release evidence records the registry ID, curator ID, and SPKI DER SHA-256 fingerprint; it never substitutes an attestation-supplied display name for identity.

## Machine-readable authority

These draft 2020-12 JSON Schemas are executable build-time contracts:

- `src/world/generation/schemas/visual-manifest-extension.schema.json` — pending development and approved-staging manifest extensions;
- `src/world/generation/schemas/visual-catalogue.schema.json` — pending development and approved-staging catalogues;
- `src/world/generation/schemas/visual-evidence.schema.json` — deterministic candidate provenance and verified promotion evidence;
- `src/world/generation/schemas/trusted-curator-registry.schema.json` — the bounded curator trust root; and
- `src/world/generation/schemas/visual-review-attestation.schema.json` — the signed attestation envelope.
- `src/world/generation/schemas/curator-visual-preview.schema.json` — the separate pending, inspection-only catalogue and technical report used by the local licensed-candidate inspector.

`jsonSchemaValidation.mjs` implements the bounded subset used by those repository-owned schemas without a runtime package. Schema loading rejects unsupported or malformed keywords. Cross-document equality, canonical public-key encoding, lifecycle, cryptographic, geometry, licence, and exact-byte rules remain explicit semantic checks after structural validation.

## Pending licensed-candidate inspection

The licensed curator preview is a separate loopback-only inspection surface; it is not the development visual preview and it is not the signed promotion path. `world:stage:curator-preview` accepts the checked `nha-trang-core-v2` downtown-and-northwest job plus one exact Foundry quarantine ID. Before writing its isolated public root, the stage revalidates the private record and GLB, binds the model to the canonical building envelope, removes source-item IDs, observation IDs and hashes, capture times, source-image hashes, job/request/quarantine IDs, seeds, and external resources, then validates the normalized GLB again. Raw quarantine bytes, source imagery, and the private record never enter the client root.

The resulting `curatorVisualPreview` manifest extension and catalogue remain `developmentOnly: true`, `inspectionOnly: true`, review `pending`, and publication `not-published`. Geometry, performance, and file-safety gates may be `pass`; privacy, rights, and similarity must remain `review`. This technical state cannot be interpreted as human approval. The normalized model, inspection report, and catalogue are distinct content-addressed artifacts with KartaView attribution, and none may mutate canonical geometry or geography.

The browser's `curator-review` build mode is pinned to release `nha-trang-core-v2` and pack `nha-trang-downtown-northwest-preview`; URL parameters cannot select another manifest. It fetches and verifies only the redacted catalogue while the world starts. Opening the inspector or selecting its mapped building does not request the candidate GLB. An explicit **Preview candidate** action first fetches and validates the redacted inspection report and only then requests, verifies, bounds-checks, and decodes the normalized GLB. Both artifacts use same-origin, content-addressed URLs with `cache: no-store`; closing or clearing the inspector disposes the overlay.

Curator-review state is ephemeral. This mode never loads or saves the v1 Solo Realm, enables Creator submission, offers offline-pack installation, or registers a service worker. It has no approval, attestation, promotion, publication, or realm-migration command. The separate `developmentVisualPreview` contract and normal game client remain unchanged.

## Exact bytes and hashes

Candidate creation produces the pending provenance document once. Its UTF-8 bytes use two-space JSON indentation and one trailing newline. Development preview staging and reviewed-release staging reuse those exact bytes; neither reconstructs or upgrades the provenance record after review.

The input-rights hash is the SHA-256 of the candidate's complete `inputRights` array serialized with that same JSON encoding. The output-licence hash is the SHA-256 of the complete `outputLicense` object serialized the same way. The provenance hash is over the exact provenance artifact bytes.

An attestation binds all of the following:

- base and new world release IDs, pack ID, feature ID, and candidate ID;
- candidate GLB SHA-256;
- technical-validation document SHA-256;
- pending provenance artifact SHA-256;
- complete input-rights record SHA-256; and
- complete output-licence record SHA-256.

The Ed25519 signature input is compact JSON with object keys recursively sorted, no insignificant whitespace, and no trailing newline. It contains every attestation field except `signature`. `serializeVisualReviewAttestationPayload` is the sole signing-byte implementation. The signature envelope declares `Ed25519`, canonical base64, and the registered key fingerprint.

## Staging behavior

`npm run world:stage:reviewed-visual -- <attestation.json>` accepts exactly one regular JSON file below `data/world/`. The attestation path, registry path, and staging output path must contain no symbolic links. The command loads the pinned registry, validates schemas, verifies the key and signature, rebuilds canonical products with the new release ID, validates GLBs, and only then writes below `data/generated/staging/worlds/<releaseId>/<packId>/`.

The staged review-evidence artifact retains the signed attestation and the trusted registry/key identity. The approved catalogue and manifest extension carry the same curator ID and key fingerprint. Existing content-addressed objects and immutable manifests are re-read and must be regular non-symbolic-link files with exactly the expected bytes and path hash; a conflict fails rather than being overwritten or silently reused. This command does not publish a catalogue pointer or alter a live realm.
