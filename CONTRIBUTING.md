# Contributing to Vincity

Vincity welcomes code, documentation, map corrections, original art, translations, and testing. The project is pre-alpha, so proposals that make the Nha Trang downtown vertical slice playable take priority over broad systems or whole-city content.

## Before starting

1. Read [the requirements](docs/requirements.md), [architecture](docs/architecture.md), [free software and service policy](docs/software-policy.md), and the document for the subsystem you plan to change.
2. Search existing issues and discussions when those facilities are available.
3. For a large dependency, service, protocol, data source, executable mod system, or irreversible storage decision, propose an architecture decision record before implementation.
4. Check the working tree and do not overwrite unrelated work.

## Development setup

Use Node.js 24 and npm 11 as declared by the repository:

```bash
npm ci
npm run dev
```

The web development server listens on `127.0.0.1:3000` and proxies the prototype API on port 3001. It loads the checked-in, generated preview world and does not require a live map service.

Before handoff, run the checks relevant to the change. The complete local gate is:

```bash
npm run check
```

Browser changes also run `npm run test:e2e`; install the declared Playwright Chromium dependency if needed. Other focused scripts are listed in `package.json`. Do not rely on undocumented global tools or claim a check passed when its dependency was unavailable.

## Changes we prioritize

- deterministic world-data ingestion and provenance;
- the MapLibre overview and Babylon street-view adapters;
- local Solo Realm reliability and save migrations;
- pure construction, parcel, inventory, and mobility rules;
- accessibility and Vietnamese localization;
- contract, replay, performance, and browser testing; and
- security at API, WebSocket, file-import, and mod boundaries.

Whole-city generation, photorealistic replicas, interiors, live traffic, blockchain ownership, real-money trading, and executable mods are outside the first vertical slice.

## Code style

- Use plain ECMAScript modules with JSDoc. Do not introduce TypeScript, TSX, JSX, or React.
- Prefer `const`, immutable values, explicit dependencies, and pure functions.
- Keep domain packages free of browser, renderer, database, framework, and cloud imports.
- Validate external values with versioned JSON Schema at the boundary.
- Give units and coordinate systems in names or types. A bare `position: [x, y]` is not an acceptable public contract.
- Keep canonical Vietnamese text in Unicode NFC with its diacritics. Add `en` translations without replacing `vi-VN` source text.
- Add comments for reasons and constraints, not restatements of the code.

Example domain style:

```js
// @ts-check

/**
 * @param {Readonly<ParcelState>} state
 * @param {Readonly<ClaimParcelCommand>} command
 * @returns {{ok: true, events: readonly DomainEvent[]} | {ok: false, error: DomainError}}
 */
export function decideParcelClaim(state, command) {
  // Pure validation and decision logic only.
}
```

Side effects belong in adapters that load state, call the pure function, atomically append events with the expected version, update projections, and write an outbox record.

## Tests

Every behavioral change should have the narrowest meaningful automated test. Important categories are:

- command decision and event evolution tests;
- property tests for geometry, ledgers, and deterministic generation;
- JSON Schema valid/invalid examples and backward-compatibility tests;
- bounded `localStorage` fallback, IndexedDB migration, and offline restart tests;
- MapLibre/Babylon adapter contract and visual-regression tests;
- world-build golden hashes, topology, tile-seam, and licence checks;
- WebSocket replay, interest-management, disconnect, and load tests; and
- keyboard, reduced-motion, screen-reader, and Vietnamese text tests.

Do not update a golden fixture without explaining the intentional source or rendering change.

## Contributing map or place data

Every contribution must identify:

- source name and stable URL or custodian;
- source feature ID, when present;
- acquisition and observation dates;
- exact licence and required attribution;
- whether commercial use, redistribution, modification, and offline storage are permitted;
- transformations performed;
- geographic bounds and checksum for an imported file; and
- uncertainty or inferred attributes.

Do not submit content copied, traced, or inferred from Google Maps, Street View, Google imagery, or another source that forbids creation of a persistent game dataset. Do not upload raw private survey data, faces, licence plates, personal addresses, or credentials.

Map corrections belong in a source or authored correction layer, never in generated PMTiles, GLB, collision, or navmesh output. See [data source policy](docs/data-sources.md).

## Contracts and compatibility

- Additive optional fields are normally backward compatible.
- Renaming, removing, changing meaning, changing units, or narrowing accepted values requires a schema/protocol version and migration plan.
- Commands and events are immutable facts after acceptance. Correct a mistake with a compensating event.
- Published world releases are immutable. A changed source snapshot produces a new release and a parcel/player-state migration report.
- Realtime protocol support follows the compatibility window in [the API guide](docs/api.md).

## Pull request checklist

- The change is scoped to the current roadmap or explains why it should precede it.
- User-visible behavior and non-obvious failure modes are documented.
- Tests and declared validation commands pass.
- Public schemas, examples, and migrations are included where needed.
- No secrets, raw downloads, generated world output, or unlicensed assets are committed.
- New dependencies and tools pass the free/open-source license policy; optional paid services stay disabled and are never required by the local path.
- Provenance and attribution are complete for data or assets.
- Solo/shared boundaries and server authority are preserved.
- Vietnamese localization, accessibility, privacy, and performance were considered.
- Security-sensitive details are reported privately as described in [SECURITY.md](SECURITY.md).

## Licence

By contributing project code or original documentation, you agree that it may be distributed under the repository's MIT License. Data, models, textures, audio, fonts, and other assets must include their own compatible licence and attribution metadata; the MIT licence does not automatically apply to third-party material.
