# Free software and service policy

## Required path

Vincity must be buildable, testable, runnable, and playable locally without a
paid API, proprietary map SDK, hosted model, or required cloud account. The
required application and world-generation path uses free/open-source software;
`software-license-policy.json` is the machine-readable admission policy.

This promise applies to Vincity's declared dependencies and build tools. It
does not imply that a developer's operating system, browser, hardware,
electricity, internet connection, or a future public multiplayer deployment has
zero cost.

The 2026-08-04 lockfile audit covers all 194 npm packages:

| Scope            | Packages | Reviewed licenses                                                              |
| ---------------- | -------: | ------------------------------------------------------------------------------ |
| Runtime          |       73 | Apache-2.0, BSD-3-Clause, ISC, MIT                                             |
| Development only |      121 | 0BSD, Apache-2.0, BlueOak-1.0.0, BSD-2-Clause, BSD-3-Clause, ISC, MIT, MPL-2.0 |

Runtime dependencies currently use permissive licenses. MPL-2.0 is approved
only for development dependencies, so it cannot silently move into the shipped
runtime. Missing, compound, custom, source-available, noncommercial, or unknown
license metadata fails closed until it receives an explicit review and policy
change.

`npm run validate:licenses` checks every locked package, compares installed
package identity/license metadata to the lockfile, and requires shipped runtime
packages to retain a license or notice file. The world and client build commands
run the gate, and `npm run check` runs it before tests and packaging. Pull
requests also configure GitHub's dependency review with the exact union of the
repository allowlists. Vite emits the exact bundled browser license texts as
`THIRD_PARTY_SOFTWARE_LICENSES.md`; the application links its retained notices.

The repository also invokes these non-npm tools. Each is free/open-source; the
hosted GitHub environment that may supply it is addressed separately below.

| Tool                         | Current role                                  | License status                                               |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Node.js 24                   | Required JavaScript runtime                   | MIT                                                          |
| npm 11                       | Lockfile installation and scripts             | Artistic-2.0                                                 |
| Git                          | Source/release operations                     | GPL-2.0-only                                                 |
| Bash, GNU tar, and coreutils | Checked CI/release shell scripts              | GPL family                                                   |
| curl                         | Verified actionlint download and smoke probes | curl license                                                 |
| actionlint 1.7.12            | Workflow syntax check; archive hash pinned    | MIT                                                          |
| ShellCheck                   | Shell-script analysis in CI                   | GPL-3.0                                                      |
| Chromium                     | Playwright browser testing only               | BSD-style plus retained third-party notices                  |
| Docker Engine / OCI tooling  | Optional container build and smoke test       | Apache-2.0 for Docker Engine; Docker Desktop is not required |

## Dependency and tool admission

Before adopting or updating a library, executable, container, model, or SDK:

1. Pin an exact package version, source revision, image digest, or checkpoint
   digest rather than an unbounded `latest` reference.
2. Review the exact license and transitive dependency closure. Public source,
   downloadable weights, and a free trial do not establish a free/open-source
   license.
3. Confirm that commercial use, modification, redistribution, and the intended
   deployment are allowed. Preserve all required license and NOTICE files.
4. Record any hardware, storage, bandwidth, or hosted-service cost separately
   from software-license freedom.
5. Run the license, build, security, provenance, and release gates before the
   tool enters an adopted pipeline.

Strong-copyleft command-line build tools such as Blender can be reviewed as
separate development tools; their inclusion is never automatic, and their code
must not be copied into Vincity. A custom/community/source-available license is
not treated as open source merely because the source can be viewed.

The OCI build is optional; Node.js and npm commands remain the canonical local
path, and Docker Desktop is not required. Production images must be pinned by
digest and accompanied by an SBOM and license report before a public release.

## Optional hosted services

There are no required hosted services in the software policy.

- The OpenAI issue-to-PR adapter is proprietary and metered. It is optional,
  does not run in the game or world builder, and remains disabled unless a
  maintainer explicitly sets `VINCITY_METERED_AI_ENABLED=true` and supplies a
  secret.
- GitHub Actions, Pages, artifact storage, dependency review, CodeQL, and GHCR
  are optional hosted conveniences with provider limits and terms. The local
  npm commands remain the source of truth. CodeQL is separately disabled unless
  `VINCITY_CODEQL_ENABLED=true`.
- Public Overpass is used only for occasional bounded pilot acquisition; it is
  not a runtime dependency or bulk-production backend. Repeatable expansion
  targets registered Geofabrik OSM extracts, and an Overture Buildings bbox may
  be queried from its public AWS/Azure GeoParquet release after tool and data
  review. These data services require no paid API, but their availability and
  ODbL obligations remain separate from software licensing.
- The historical `npm run world:street-imagery` KartaView experiment is not on
  the supported build or roadmap path. It remains optional, private, and
  governed by CC BY-SA 4.0 if an operator explicitly runs it.
- AWS, Azure, and Google Cloud entries in the operations guide are portable
  deployment examples, not promises of free hosting. Multiplayer needs funded
  durable storage and compute before launch.

An optional integration must have an explicit enable switch, cost limit,
credentials outside source control, and a local/provider-neutral fallback. It
cannot become necessary for Solo Realm play or deterministic world publication.

## Data, assets, and AI models

Software approval does not approve data, fonts, textures, model checkpoints,
training corpora, or generated output. OpenStreetMap, Overture, Geofabrik, and
each future source keep their own data-license and attribution records. Kenney
city kits are eligible only as exact-version CC0 art components recorded in an
asset registry; the Godot starter's MIT code is not adopted into the JavaScript
runtime. Every model candidate requires separate reviews for code, weights,
dependencies, inputs, outputs, privacy, compute cost, and redistribution. See
the [data source policy](data-sources.md) and
[tool/model evaluation](tooling-evaluation.md).
