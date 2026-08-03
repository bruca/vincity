---
name: vincity-frontend
description: Build and refine Vincity's browser map, top-down and street-level transitions, HUD, input, loading and offline states, responsive layout, accessibility, and rendering performance. Use for work in src/client, MapLibre or Babylon adapters, keyboard/touch controls, PWA behavior, or player-facing browser flows.
---

# Vincity Frontend

## Workflow

1. Read `docs/requirements.md`, `docs/api.md`, `docs/modding.md`, and relevant performance budgets.
2. Emit semantic commands into the engine; do not edit authoritative resources from renderer callbacks.
3. Keep MapLibre and Babylon objects out of saved state and synchronize views through coordinates, bearing, pitch, and stable feature IDs.
4. Fall back locally only for network failure or missing APIs; keep real server failures visible.
5. Render external strings with safe text APIs and preserve source attribution on every map view.
6. Support keyboard, pointer, touch, browser zoom, visible focus, reduced motion, errors, and WebGL failure.
7. Add Playwright coverage at mobile and desktop sizes, then run `npm run check` and `npm run test:e2e`.
