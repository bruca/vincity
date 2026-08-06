# Kenney Nature Kit source record

This is a Vincity provenance record, not an upstream README. The exact
upstream `License.txt` from the downloaded archive is retained beside it as
`LICENSE.txt`.

- Creator: Kenney
- Official page: https://kenney.nl/assets/nature-kit
- Page checked: 2026-08-04
- Page-declared release: 1.0
- Page-declared category and count: 3D, 330 files
- Page-declared licence: Creative Commons CC0
- First-party archive:
  https://kenney.nl/media/pages/assets/nature-kit/37ac38a37b-1677698939/kenney_nature-kit.zip
- Archive bytes: 10,537,521
- Archive SHA-256:
  `fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d`
- Archive integrity: ZIP test passed before admission
- Archive contents: 329 GLB models; the archive licence identifies version 2.1
  and creation time 29-04-2020 01:02

The official page's version/count and the downloaded archive's licence/count
do not agree, so both are retained without guessing which label Kenney intends
to supersede. The pinned archive bytes and exact licence are the evidence for
the admitted files. Vincity retains normalized runtime copies of ten models:
`tree_palmShort.glb`, `tree_palmTall.glb`, `platform_beach.glb`,
`rock_largeA.glb`, `rock_largeB.glb`, `cliff_blockSlope_rock.glb`,
`cliff_large_rock.glb`, `cliff_top_rock.glb`, `rock_tallA.glb`, and
`rock_tallB.glb`. All ten are self-contained and reference no image or external
texture.

The upstream GLBs make scene node 1 a root even though it is also a child of
node 0, which the Khronos validator reports as `SCENE_NON_ROOT_NODE`. Vincity's
`kenney-scene-root-normalization-v1` changes only the scene root reference from
`[1]` to `[0]`; file length, nodes, mesh, accessors, binary geometry, and
materials remain unchanged. The registry records each exact source hash and
normalized runtime hash. The normalized files have zero validator errors,
warnings, or hints.

Palm, beach-platform, and coastal-rock templates may decorate only
source-backed coastal, beach, or green-space features and never create or move
an observation. Cliff and tall-rock templates are presentation-only context
outside the canonical world envelope. They do not establish real elevation or
terrain and remain non-pickable and non-colliding until a separately licensed
and registered elevation source is admitted.
