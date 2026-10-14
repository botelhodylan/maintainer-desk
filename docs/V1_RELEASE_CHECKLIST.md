# Maintainer Desk 1.0 release checklist

Version 1.0 should deliver a dependable, private-by-default maintenance queue with evidence people can act on. This is a release gate, not a promise to implement every repository linter or replace GitHub's specialized security tools.

Run the [1.0 acceptance test plan](V1_ACCEPTANCE_TEST_PLAN.md) for the private-repository, credential, beta, and installer gates below. Keep skipped or mock-only checks open.

## Product promise

- [x] Show unsuccessful latest completed runs per workflow and failed default-branch checks; mark full 100-run workflow and 500-check windows incomplete.
- [x] Show open Dependabot, code-scanning, and secret-scanning security alerts, plus Dependabot/Renovate update pull requests.
- [x] Mark bounded alert and dependency-update lists incomplete when results are omitted or GitHub reports additional pages; prioritize higher-severity alerts and older update PRs within the visible limits.
- [x] Identify missing root-level README, CONTRIBUTING, and license files.
- [x] Surface older unanswered issues with a link to the original conversation.
- [x] Inspect workflow YAML as data for selected high-impact GitHub Actions risks; never execute it.
- [x] Show source links, evidence, severity, rationale, and a suggested next action.
- [x] Include a demo workspace that works without a GitHub token.
- [x] Include GitHub code-scanning security alerts, with honest unavailable states when code scanning is disabled or access is missing.
- [x] Make scan time, stale cache, rate limits, partial permissions, and unsupported evidence easy to understand in the UI.
- [ ] Prove private check-run access with the supported read-only credential path. GitHub's Checks API reference allows fine-grained tokens with Checks: read, but the PAT permission reference and the sandbox token form currently do not expose that permission; use read-only GitHub App authentication when PAT access is unavailable. Keep coverage explicitly unavailable whenever Checks: read is not granted.
- [ ] Register the Maintainer Desk GitHub App with device flow, expiring user tokens, and only the documented read-only repository permissions; configure its public Client ID and slug as Actions variables and verify the packaged build exposes the App path.
- [x] Keep category boundaries clear: dependency freshness comes from Dependabot/Renovate alerts and PRs plus opt-in direct checks for supported npm lockfiles; code quality comes from GitHub check results. Other package registries and in-app language linters stay out of 1.0.

## Safe fixes and privacy

- [x] Keep read scans separate from optional write authorization; show the local diff and ask before opening a PR.
- [x] Never merge automatically or run repository-owned code.
- [x] Ship two deterministic, reviewable PR fixes: a starter CONTRIBUTING guide and weekly Dependabot setup for detected supported manifests; reject stale previews or conflicting files without writing.
- [x] Encrypt persisted local snapshots with OS-backed secure storage; keep new scans session-only when encryption is unavailable and visibly preserve any legacy plaintext cache until migration or deletion.
- [ ] Verify selected-repository access, private-repository scans, missing permissions, and disconnect/cache deletion using a real GitHub test repository.
- [ ] Verify GitHub App device authorization, read-only Checks access, rotating-token persistence, and revocation with the synthetic private sandbox; mocks do not satisfy this gate.
- [x] Cover in automated user-flow tests: session-only by default, explicit Remember me, disabled Remember me when secure storage is unavailable, and session-only fallback after a storage failure.
- [x] Test that Disconnect keeps the offline snapshot and Clear local data removes it only after explicit confirmation.
- [ ] Verify OS credential storage on real supported platforms, including an opt-in save, restart restore, explicit revocation, and failure/recovery behavior.
- [x] Review the privacy and security documents against the actual data stored, permissions requested, and each API response retained.
- [x] Keep npm registry checks off by default; require an explicit confirmation before sending package names, compare installed versions locally, skip identified custom registry entries, and remove registry findings when the setting is disabled.
- [x] Read secret-scanning alert metadata without persisting or displaying the matched secret value; label unavailable permissions and unsupported coverage as incomplete.

## Release quality and adoption

- [x] Complete unit, component, API-mock, Playwright, accessibility, and production-build checks for the current launch scope.
- [x] Run Chromatic visual checks in CI after configuring `CHROMATIC_PROJECT_TOKEN`; Storybook must still build without it.
- [x] Smoke-test the Windows installer, macOS DMG, and Linux AppImage in CI with isolated profiles, disconnected launches, and app removal.
- [ ] Do a maintainer beta with the owner's public and private repositories and a small group of external maintainers; fix confusing or unsafe findings before stable release.
- [ ] Test clean install, launch, upgrade/replacement, and uninstall on Windows, macOS, and Linux. Document any operating-system warning for unsigned installers.
- [x] Provide setup, permissions, troubleshooting, contribution, vulnerability-reporting, Apache-2.0 license, and release-process documentation; review generated release notes before a stable announcement.
- [x] Require a pull request and all four quality/packaging checks before merging to `main`; keep checks up to date and block force pushes.
- [x] Protect `v*` version tags from updates and deletion so releases stay tied to their original source commit.
- [x] Block 1.0.0 RC and stable packaging when the public GitHub App Client ID or slug is missing or malformed, in both preflight and tag validation.
- [x] Configure tagged releases to create draft releases only for version-matched tags that point to `main`; publish the stable 1.0 draft only after the remaining launch gates are complete.
- [x] Unit-test release validation for exact package-version matching, annotated tags, and ancestry on `main`.
- [x] Block stable `1.0.0` tags until every release-checklist item is checked and every required acceptance gate has a passing result with linked evidence; verify Actions evidence succeeded on the exact release commit, and allow prerelease candidates to support beta testing.

## Deliberately post-1.0

- Compare every dependency manifest directly against package registries across multiple ecosystems.
- Reimplement language-specific static analysis or claim a universal code-quality score.
- Use hosted scanning, cloud AI, repository ingestion, paid hosting, automatic issue changes, or automatic merging.
- Add platform signing/notarization that requires paid accounts until the cost and distribution benefit are reviewed.
