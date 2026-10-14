# Implementation plan

## Phase 1 — Trustworthy desktop foundation

- Set up Electron, React, TypeScript, Vite, linting, formatting, and a locked package manager.
- Keep Electron main and renderer boundaries explicit: context isolation and sandboxing on; no Node.js access in the renderer; a narrow preload API.
- Add a local-only demo workspace and a complete, keyboard-operable action queue.
- Define typed finding, evidence, repository, and priority models.
- Add Storybook for the queue, finding row, priority treatment, empty state, and connection surfaces.

## Phase 2 — Read-only GitHub dogfooding

- Add fine-grained token and optional GitHub App device-flow connections, both read-only and limited to selected repositories.
- Store a token only for the current session by default. Add opt-in OS-backed persistence.
- Read repository metadata, workflow/check results, Dependabot and code-scanning alerts, optional secret-scanning alerts, open issues, and issue comments. Keep secret-scanning values out of findings, logs, renderer state, and persisted snapshots.
- Read GitHub code-scanning alerts where configured, and keep disabled or permission-limited results explicitly unavailable.
- Offer default-off direct freshness checks for supported npm root lockfiles after a clear consent prompt; send package names only, compare versions locally, and mark unsupported ecosystems or partial coverage.
- Parse repository health files and workflow definitions locally. Do not run repository-owned code.
- Create a transparent deterministic priority queue with links to source evidence.
- Handle missing permissions, private-repository access, API rate limits, stale data, and partial scans without treating unknown as healthy.

## Phase 3 — Safe remediation

- Show proposed local diffs for a small, well-understood set of documentation and configuration fixes.
- Keep the initial GitHub connection read-only.
- Add separate optional write authorization for creating a branch and pull request.
- Require a visible review and explicit confirmation before any write. Never merge automatically.

## Phase 4 — Open-source release

- Package the desktop app for Windows, macOS, and Linux through GitHub Releases.
- Require pull requests and the complete CI/package matrix on `main`; publish installers only from version-matched tags on merged commits.
- Follow the [pull request and release process](RELEASE_PROCESS.md) and complete the [1.0 release checklist](V1_RELEASE_CHECKLIST.md).
- Publish Apache-2.0 licensing, privacy/security documentation, learner-friendly setup guidance, and contribution instructions.
- Use GitHub Actions for lint, unit tests, Storybook build, visual checks where credentials are configured, and Playwright end-to-end workflows.
- Keep the project usable without a hosted service or paid monthly dependency.

## Quality gates

- Unit coverage for prioritization, privacy boundaries, permission mapping, parsing, and data retention.
- Integration coverage for GitHub API adapters with mocked responses and failure cases.
- Playwright coverage of connection, scanning, queue filtering, evidence inspection, fix preview, and write-permission confirmation.
- Storybook stories for core states, with Chromatic visual regression when its project token is configured.
- Accessibility checks for keyboard use, screen-reader semantics, contrast, reduced motion, and focus states.
- Cross-platform packaging checks in CI; manual installer smoke checks before a release.

## Public project name

The project is named Maintainer Desk. Use this name in app metadata, documentation, and release artifacts.
