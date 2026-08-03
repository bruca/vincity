---
name: vincity-gameplay
description: Implement and balance Vincity's deterministic city simulation, walking, vehicles, parcels, construction, shops, inventory, economy, progression, and gameplay invariants. Use for pure rules and commands in src/game or any change to player-visible mechanics, costs, rewards, eligibility, or state transitions.
---

# Vincity Gameplay

## Workflow

1. Read `docs/requirements.md`, `docs/modding.md`, and current rule tests.
2. Define the command, preconditions, emitted domain events, and invariants before changing presentation.
3. Implement the rule as a pure system; inject generated IDs, clocks, and random seeds through validated inputs.
4. Keep Solo Realm and Shared Realm ownership and economy distinct; never promote edited offline resources to online authority.
5. Test success, every failure path, exact deltas, input immutability, serialization, and replay determinism.
6. Update requirements when mechanics or balance changes, then run `npm run check`.

## Invariants

- Currency, inventory, vehicle ownership, and parcel ownership never become negative, duplicated, or client-authoritative online.
- Geographic base features remain immutable; construction changes the world-instance layer.
- Gameplay rules do not depend on DOM, renderer, HTTP, or database details.
