---
name: vincity-engine
description: Extend and test Vincity's renderer-independent JavaScript engine, mod manifests, system ordering, plugin compatibility, serialization boundaries, and engine adapters. Use for changes in src/engine, the mod API, shared runtime contracts, engine lifecycle, or reusable renderer and input abstractions.
---

# Vincity Engine

## Workflow

1. Read `docs/architecture.md`, `docs/modding.md`, and relevant requirements.
2. Keep the engine free of Nha Trang identifiers, economy rules, DOM calls, network calls, and renderer objects.
3. Express state transitions as deterministic systems with JSON-serializable input, state, and events.
4. Preserve manifest compatibility or document and test a migration and engine API version change.
5. Treat JavaScript mods as trusted code; do not add runtime execution of untrusted uploads.
6. Test dependency ordering, immutability, invalid manifests, failure paths, and cross-mod isolation.
7. Update modding and architecture contracts, then run `npm run check`.

## Invariants

- Inject time, identifiers, randomness, persistence, network, and rendering at adapters.
- Keep content packs outside `src/engine/`.
- Never store DOM, MapLibre, Babylon.js, socket, or database objects in game state.
- Reject duplicate identifiers and incompatible or cyclic dependencies before starting a world.
