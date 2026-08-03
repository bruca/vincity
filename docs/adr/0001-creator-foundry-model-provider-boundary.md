# ADR 0001: Creator Foundry model-provider boundary

- Status: Accepted
- Date: 2026-08-02

## Context

Vincity needs a path from rights-cleared creator inputs to quarantined game-art
candidates without making a model a source of geographic truth. Adopting a
generator requires the exact code, checkpoint, and transitive dependency
closure to satisfy the commercial-capable free/open-source gate in the
[software policy](../software-policy.md). Public source or a permissive
top-level repository licence is not sufficient.

The supporting candidate evidence and current trust boundary are maintained in
the [tool and model evaluation](../tooling-evaluation.md),
[Creator Foundry contract](../creator-foundry.md),
[data-source policy](../data-sources.md), [operations guide](../operations.md),
and [security policy](../../SECURITY.md). This record selects among those
evaluated options; it does not replace their admission, provenance, or safety
requirements.

## Decision

1. Keep the media-generating boundary provider-neutral and disabled by default.
   An optional worker remains a bounded stage of the existing `world-builder`
   workload; it is not a browser dependency, a `core-api` inference endpoint,
   or a fourth backend service.
2. The deterministic local `mock-generation-plan` is the only adopted Foundry
   provider. It emits content-addressed plan metadata, not a mesh or texture,
   and cannot approve or publish content.
3. Block TRELLIS.2 from Vincity's required pipeline. Its current official
   operative setup includes `nvdiffrast` and `nvdiffrec`; the reviewed NVIDIA
   source licences in that dependency closure restrict non-NVIDIA use to
   non-commercial research/evaluation. That closure therefore fails Vincity's
   required free/open-source and commercial-use gate despite TRELLIS.2's
   top-level MIT designation.
4. Keep TripoSR at `benchmark candidate only`. No controlled run or adoption is
   authorized until an exact source revision, checkpoint bytes and digest,
   checkpoint licence, complete dependency and asset closure, input/output
   rights, security behavior, hardware cost, and export quality pass review.
5. Do not train or fine-tune a model for the initial Nha Trang slice. Either
   activity requires a separate ADR and the corpus, lineage, privacy, removal,
   evaluation, and compute evidence defined by the existing policies.
6. A future media result remains an untrusted quarantined candidate. Automated
   checks may reject or flag it, but promotion requires a named human curator
   to approve the exact normalized candidate hash. Any changed bytes restart
   validation and review, and promotion may occur only through a new immutable
   `WorldRelease`.

## Consequences

- Vincity can implement and test provider-neutral job, quarantine, validation,
  and promotion ports without installing model weights or restricted runtime
  dependencies.
- Local play and deterministic world publication continue to work with no
  model, hosted service, provider credential, or GPU.
- TRELLIS.2 code, checkpoints, outputs, and its blocked operative dependency
  closure cannot enter distributable assets or the required pipeline under
  this decision.
- Adopting TripoSR or another media provider, replacing TRELLIS.2's blocked
  closure with a fully audited one, or beginning training/fine-tuning requires
  a superseding ADR and the exact evidence required by the linked policies.
