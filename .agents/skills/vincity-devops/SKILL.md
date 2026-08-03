---
name: vincity-devops
description: Maintain Vincity's GitHub Actions, AI issue-to-PR automation, dependency updates, CI gates, containers, world-build jobs, release workflows, and cloud-neutral deployment packaging. Use for changes under .github, scripts, Docker or operations files, package automation, object-storage publication, or AWS, Azure, and GCP deployment preparation.
---

# Vincity DevOps

## Workflow

1. Read `SECURITY.md` and `docs/operations.md` before changing privileged automation.
2. Pin the Node major, use `npm ci`, declare minimal permissions, set timeouts and concurrency, and pin third-party actions.
3. Pass untrusted GitHub content through environment values or files, never shell source.
4. Keep model secrets out of validation and publishing jobs; transfer only a bounded patch artifact.
5. Validate generated changes without write credentials, require review, and never auto-merge.
6. Package services as non-root OCI images with health checks and immutable commit tags.
7. Publish world artifacts immutably with hashes and attribution; never overwrite an existing release.
8. Preserve format, lint, coverage, skill/workflow, browser, dependency, container, and provenance gates.
