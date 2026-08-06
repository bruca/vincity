# Modding contract

## 1. Initial scope

Vincity begins with declarative, data-only mods. A mod may add original blueprints, decorative props, material presets, localized text, and other explicitly supported content. It may not execute code or change authority.

This narrow boundary lets offline players create content without turning a downloaded archive into arbitrary browser or server execution. A scripting system, if ever proposed, requires a separate sandbox design, threat model, permission model, ADR, and security review.

The foundation engine currently calls trusted, source-controlled modules created with `defineMod` “mods.” Those modules are application code reviewed and shipped with Vincity; they are not downloadable `.vinmod` packages. This document governs imported/untrusted mods. New terminology should distinguish **trusted engine modules** from **content mods** to avoid treating source-controlled reducers as permission to execute uploaded JavaScript.

## 2. Trust and realm rules

- Every imported mod is untrusted, including a mod authored by a maintainer.
- A compatible validated mod may be enabled in a Solo Realm.
- A Shared Realm uses only exact mod versions approved by the server and identified by SHA-256 content hash.
- Local enablement never grants shared inventory, currency, ownership, permissions, or asset approval.
- Removing a mod must not corrupt the base world. Unsupported mod entities become disabled placeholders until restored or explicitly removed.
- Mods are overlays on a `WorldInstance`; they never alter an immutable `WorldRelease`.

## 3. Package format

A mod is imported as a `.vinmod` ZIP archive with normalized relative paths and a `manifest.json` at its root.

```text
manifest.json
content/blueprints/*.json
content/materials/*.json
content/decorations/*.json
assets/models/*.glb
assets/textures/*.ktx2
assets/audio/*.ogg
locales/vi-VN.json
locales/en.json
LICENSES/
```

Initial packages may not contain JavaScript, WebAssembly, HTML, CSS, SVG, custom shaders, native libraries, executables, symbolic links, device files, absolute paths, parent-directory traversal, encrypted entries, or references that fetch remote content.

## 4. Manifest

The initial manifest contract is:

```json
{
  "schemaVersion": 1,
  "id": "com.example.nhatrang-cafe-kit",
  "version": "1.0.0",
  "title": {
    "vi-VN": "Bộ quán cà phê Nha Trang",
    "en": "Nha Trang cafe kit"
  },
  "description": {
    "vi-VN": "Mô hình quán cà phê nguyên bản.",
    "en": "Original cafe building pieces."
  },
  "authors": [
    {
      "name": "Example Author",
      "url": "https://example.invalid/"
    }
  ],
  "license": {
    "id": "CC-BY-4.0",
    "notices": ["LICENSES/content.txt"]
  },
  "compatibility": {
    "modApi": ">=1.0.0 <2.0.0",
    "worldReleaseIds": ["nha-trang-downtown-v3"]
  },
  "capabilities": ["blueprints", "decorations", "materials", "locales"],
  "content": {
    "blueprints": ["content/blueprints/cafe.json"],
    "decorations": [],
    "materials": [],
    "locales": ["locales/vi-VN.json", "locales/en.json"]
  },
  "dependencies": []
}
```

`nha-trang-downtown-v3` is currently planned, not published. A successful local build or browser preview does not make it an approved mod target for a Shared Realm. The separately pinned `nha-trang-core-v2` curator release is a distinct compatibility identity; a mod that names v2 is never silently retargeted to v3. Manifest, content, and asset schemas are versioned in `packages/contracts` once scaffolded. Unknown required fields, undeclared files, duplicate normalized paths, and unsupported capabilities cause rejection.

Mod IDs use lower-case reverse-DNS syntax and namespace every content ID, for example `com.example.nhatrang-cafe-kit:blueprint/cafe`. Versions follow semantic versioning. Dependencies must be exact or bounded compatible versions and cannot form cycles.

## 5. Supported content boundaries

### Blueprints

A blueprint describes semantic building pieces, transforms, material references, construction requirements, interaction anchors, and a conservative bounding volume. It must fit a parcel's server-defined envelope and allowed category. It cannot redefine parcel geometry, collision rules, resource value, ownership, or construction authority.

### Decorations and materials

Decorations use approved GLB geometry and project-supported material properties. Unsupported extensions, external buffers, external textures, custom shader code, cameras, lights, animation events, and embedded scripts are removed or rejected.

### Localization

Mods may add strings within their namespace. They cannot override core security, purchase, attribution, moderation, consent, or account text. `vi-VN` is required for a mod marketed as Nha Trang content; `en` is recommended.

### Future content

Declarative quests, dialogue, NPC schedules, audio, and vehicle cosmetics may be added only after dedicated schemas and authority rules exist. Their presence in an archive before support is not permission to load them.

## 6. Prohibited capabilities

Mods cannot:

- execute JavaScript, WebAssembly, native code, macros, shaders, or expressions evaluated as code;
- access network, filesystem, clipboard, camera, microphone, location APIs, cookies, tokens, or other mods' storage;
- replace roads, coastline, canonical place data, source attribution, parcels, spawn safety, or world-release files;
- create or credit shared currency, inventory, claims, vehicles, achievements, or moderation privileges;
- bypass collision, build-envelope, asset-budget, content, or server validation;
- impersonate Vincity, a real business, government, or another creator;
- contain unlicensed maps, façades, logos, music, fonts, photos, or personal data; or
- load content from a URL after validation.

## 7. Import validation

Validation occurs before extraction or rendering and is deterministic for a given validator version.

1. Enforce compressed size, uncompressed size, file count, path length, recursion, and compression-ratio limits. Initial defaults are 100 MiB unpacked, 2,000 files, and a 100:1 maximum expansion ratio; deployments may choose smaller published limits.
2. Reject traversal, absolute paths, duplicate Unicode/case-normalized paths, links, devices, encryption, and undeclared files.
3. Hash the original archive and each normalized file with SHA-256.
4. Validate manifest and content against exact JSON Schema versions with finite numbers and bounded strings/arrays.
5. Parse assets in an isolated worker where practical; enforce geometry, material, texture, animation, audio, and memory budgets before GPU upload.
6. Verify references remain inside the archive and are declared.
7. Scan licences, attributions, prohibited file types, and moderation policy.
8. Generate a normalized content index. The normalized index and hashes, not ZIP entry order or timestamps, determine shared approval.

A validation failure must be actionable without rendering attacker-controlled rich text.

## 8. Runtime lifecycle

The browser stores validated solo packages and indexes in IndexedDB. Enabling a mod creates a new ordered mod-set revision for the Solo Realm. Load order is deterministic: dependencies first, then explicit user order, with namespace collisions rejected rather than overwritten.

A save records the mod ID, version, normalized content hash, and schema version for every referenced entity. Before opening a save, the client checks availability and compatibility. Missing content is represented by a safe noninteractive placeholder retaining original IDs and transforms. The schema-4 Solo migration from retired v1/v2 releases resets position, claims, checkpoints, and fleet state; it does not migrate release-bound mod content to v3 automatically.

Shared-world connection negotiation sends only the client's installed hashes. The server returns the authoritative allowlist and asset URLs; it never trusts local validation or accepts a client-uploaded shared asset during zone join.

## 9. Publishing and moderation

There is no public mod marketplace in the first release. Shared approval is a curator process that verifies creator rights, provenance, licences, performance budgets, cultural sensitivity, trademark confusion, malicious content, and schema compatibility.

Approval is for one exact content hash. Updating any byte requires a new version and review. Revocation prevents new shared sessions from loading the hash and defines a safe migration for existing entities; it must not silently delete player work.

Creators must provide a contact/removal path and grant the redistribution rights needed for the selected delivery model. The project must define reporting, appeal, retention, and repeat-infringer processes before accepting public uploads.
