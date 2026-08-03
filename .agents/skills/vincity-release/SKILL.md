---
name: vincity-release
description: Prepare, package, verify, and hand off Vincity client, service, mod, and immutable world releases with versioning, provenance, smoke checks, migrations, release notes, and rollback evidence. Use for release readiness, tags, containers, world publication, deployment preparation, or rollback planning.
---

# Vincity Release

## Workflow

1. Read requirements, operations, data-source documentation, and all changes since the previous release.
2. Confirm independent versions for the client, services, engine API, mods, schemas, and world release.
3. Run `npm ci`, `npm run check`, and `npm run test:e2e`; validate representative world artifacts and attribution.
4. Build containers and the static client, smoke-test `/api/health`, and verify Solo Realm behavior without an API.
5. Publish immutable artifacts using reviewed semantic versions and commit or content hashes.
6. Confirm migrations, compatibility, protected environments, previous artifacts, and a tested rollback path.
7. Publish player-visible changes, data access dates, validation evidence, limitations, and required notices.

Never release from an unclean tree, overwrite a world release, or bypass a failed required check.
