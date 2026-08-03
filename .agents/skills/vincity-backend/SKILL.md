---
name: vincity-backend
description: Extend and test Vincity's portable JavaScript APIs, sessions, service modules, state stores, synchronization, database adapters, JSON validation, errors, and health checks. Use for work in src/server, service contracts, player saves, persistence, migrations, outbox behavior, or cloud-neutral backend boundaries.
---

# Vincity Backend

## Workflow

1. Read `docs/api.md`, `docs/architecture.md`, and `docs/operations.md`.
2. Keep domain decisions in pure game modules and HTTP, store, clock, ID, and cloud concerns in adapters.
3. Inject stores and factories so tests own isolated state; do not add process-global player state.
4. Validate media type, body size, exact shape, identifiers, versions, sessions, and authorization.
5. Return the documented JSON error envelope without stack traces or internal details.
6. Make commands idempotent and address concurrency, migrations, retention, export, and deletion before durable storage.
7. Add API and store tests, update contracts, then run `npm run check`.

Start with a modular core service and extract a separately deployed service only when its ownership, scaling, or failure boundary is real.
