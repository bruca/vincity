---
name: vincity-multiplayer
description: Build and test Vincity's authoritative multiplayer zones, input protocol, presence, interest management, prediction, reconciliation, interpolation, checkpoints, and abuse controls. Use for real-time connections, shared-world state, zone services, movement replication, matchmaking, or multiplayer performance.
---

# Vincity Multiplayer

## Workflow

1. Read `docs/architecture.md`, `docs/api.md`, and multiplayer acceptance criteria.
2. Declare which process is authoritative for every field and which messages are state, commands, or transient effects.
3. Validate and rate-limit inputs; simulate commands on the server and replicate only relevant nearby state.
4. Keep durable ownership in the core API and transient motion in the zone service with explicit checkpoints.
5. Inject clocks and network conditions so tests cover ordering, duplicates, loss, reconnect, prediction error, and abuse.
6. Measure bandwidth, tick cost, latency, memory, and interest-set size before adding protocol complexity.
7. Update protocol and operations documentation, then run `npm run check`.

Never trust client positions, balances, inventory, construction completion, or parcel claims as authoritative facts.
