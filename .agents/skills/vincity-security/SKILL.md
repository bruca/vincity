---
name: vincity-security
description: Review and harden Vincity's mods, user-generated content, multiplayer inputs, APIs, sessions, local saves, geodata pipeline, dependencies, secrets, and GitHub automation. Use for security reviews, new trust boundaries, issue-to-PR changes, uploads, networking, identity, storage, moderation, or incident remediation.
---

# Vincity Security

## Workflow

1. Identify data origins, authority changes, privileged operations, secrets, personal data, and public outputs.
2. Trace HTTP, socket, mod, UGC, map, local-save, issue, model, patch, and artifact inputs to every sink.
3. Use allowlists, schemas, size/rate limits, safe DOM APIs, argument arrays, and content-addressed artifacts.
4. Separate secret-bearing generation from token-bearing publication and never auto-merge generated changes.
5. Check session isolation, offline cheating, authorization, path safety, dependency risk, attribution integrity, privacy, and error leakage.
6. Treat uploaded JavaScript as executable code; initial public mods must be declarative data unless a reviewed sandbox exists.
7. Add regression tests and report severity, evidence, exploit conditions, and the narrowest mitigation.

Do not print credentials, execute untrusted patches, weaken a failed gate, or send private repository data to a model without authorization.
