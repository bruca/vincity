---
name: vincity-qa
description: Verify Vincity's engine, mods, gameplay, geodata releases, APIs, local fallback, multiplayer behavior, browser flows, accessibility, visual fidelity, performance, and regressions. Use for reproducing bugs, acceptance testing, map and release validation, expanding tests, or producing release evidence.
---

# Vincity QA

## Workflow

1. Map the task to observable acceptance criteria in `docs/requirements.md`.
2. Reproduce regressions before changing tests and capture world release, browser, viewport, device, and network conditions.
3. Prefer the lowest stable layer: pure system, manifest/provenance, API, protocol, then browser or visual test.
4. Cover success, boundaries, malformed input, source gaps, offline recovery, reconnect, and rollback behavior.
5. For geodata, sample named roads, coastline, crossings, parcel alignment, tile seams, attribution, and deterministic hashes.
6. For browsers, test keyboard/touch, reduced motion, WebGL failure, 320px mobile, and 1280px desktop.
7. Run `npm run check` and `npm run test:e2e`; record exact commands and actual results.
