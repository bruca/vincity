# Security policy

Vincity is pre-alpha. Only the current `main` branch is supported until versioned releases exist. Local solo saves are not a security boundary; anything received from a browser or imported file is untrusted.

## Reporting a vulnerability

Do not open a public issue for an exploitable vulnerability or include live secrets, personal data, precise private locations, or proof-of-concept attacks against public infrastructure.

Use the repository's **Security** tab to create a private GitHub security advisory. Include:

- affected revision or release;
- component and deployment mode;
- reproduction steps using a local or isolated environment;
- realistic impact and prerequisites;
- logs or screenshots with tokens and personal information removed; and
- a suggested mitigation, if known.

If private reporting is unavailable, open a public issue asking maintainers to establish a private contact channel without disclosing the vulnerability.

We aim to acknowledge reports within three business days and provide an initial severity assessment within seven business days. These are response targets, not an uptime or remediation guarantee. Please allow a reasonable remediation and release window before coordinated disclosure.

## Security boundaries

- Shared-world movement, claims, construction, inventory, currency, and purchases are server-authoritative.
- A Solo Realm can be edited by its device owner and is never proof of shared ownership or value.
- Solo inventory, currency, claims, and progress are not imported into a Shared Realm. Importable blueprints and cosmetics are revalidated as untrusted content.
- Realtime clients send desired inputs, not authoritative positions.
- Anonymous and linked sessions receive short-lived, scoped tokens. WebSocket connections use single-use, short-lived tickets rather than long-lived access tokens in URLs.
- Durable commands use an idempotency key, actor/realm authorization, schema validation, rate limits, and optimistic aggregate versions.
- Player-installed/public mods are data-only. Initial clients and servers do not execute uploaded JavaScript, WebAssembly, shaders, HTML, or remote content. Trusted built-in engine modules are reviewed source code, not imported mods.
- World builds accept only registered sources and verify checksums, paths, file types, archive expansion, geometry limits, and asset budgets.
- Procedural and model-generated output is quarantined untrusted content. Generator credentials have no publication access, and promotion requires bounded validation plus human approval bound to the exact output hash.

## Sensitive data

Vincity should collect the minimum account and operational data required to run the game. Do not log access tokens, refresh tokens, cookies, raw authorization headers, secrets, private chat contents, or precise historical player movement. Player display names and messages are untrusted content.

Real-world place data must be public, appropriately licensed, and non-sensitive. Do not publish private residences as player targets, infer personal routines, retain faces or licence plates, or expose unpublished survey coordinates.

Retention periods, account deletion, moderation evidence, age policy, and regional privacy obligations must be defined before a public multiplayer launch.

## Secrets and dependencies

- Store secrets in the deployment provider's secret manager; never in source, images, world manifests, browser bundles, logs, or example configuration.
- Use separate credentials and least-privilege database schemas for the core API, zone server, and world builder.
- Pin deployable dependency versions and verify lockfiles and artifact provenance.
- Run dependency, secret, static-analysis, container, and licence checks in CI. The lockfile license gate fails closed against the reviewed runtime and development allowlists.
- Rotate a credential immediately if exposed. Preserve necessary audit evidence, remove the secret from active configuration, and do not rely only on deleting it from Git history.

## Severity guidance

High-priority reports include authentication or authorization bypass, shared-economy duplication, arbitrary code execution through mods or assets, path traversal/archive bombs, AI candidate quarantine/promotion bypass, prompt or protected-source disclosure, SQL or command injection, cross-realm data access, sensitive location disclosure, token leakage, and server-authority bypass.

Ordinary gameplay balance issues, solo-save editing, missing public map features, and denial of service requiring control of the local device are normally bugs rather than vulnerabilities unless they cross a documented trust boundary.
