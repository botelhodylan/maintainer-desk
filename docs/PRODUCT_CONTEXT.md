# Product context

## Working title

Maintainer Desk is a local-first GitHub maintenance queue for independent maintainers and small teams.

## Product decision

Build a local-first GitHub maintenance cockpit for solo open-source maintainers, small teams, and people learning repository maintenance. It brings repo health signals and issue context into one explainable queue, then helps the maintainer review a safe next step.

## User job

When maintaining one or more GitHub repositories, users want to see what deserves attention, understand the evidence, and move toward a fix without hunting through separate Actions, security, dependency, and issue pages.

## Outcomes

- A maintainer can recognize the highest-priority work quickly.
- Every finding links to evidence and explains its priority.
- Users can include private repositories without sending source data to our servers.
- Suggested changes are reviewable and reversible.
- Learners can understand why a finding matters and what to do next.

## Audience

- Solo open-source maintainers who cannot continually watch several GitHub pages.
- Small teams that need a shared, low-overhead view of repository upkeep.
- Learners who want clear explanations for common repository-health findings.

## Product principles

1. **Local by default.** No hosted service, repository ingestion backend, paid monthly account, or product analytics.
2. **Least access.** Start with selected repositories and read-only GitHub access. Ask separately for write access when the user turns on PR creation.
3. **Evidence before score.** Each item shows its source and reasoning. Avoid opaque quality grades and false precision.
4. **Human approval.** Preview proposed changes before writing a branch or opening a pull request.
5. **Safe inspection.** Never execute repository-owned scripts or workflows automatically.
6. **Useful to learners.** Explain findings in plain language and show concrete, linked next steps.

## V1 product scope

- Cross-platform desktop dashboard for Windows, macOS, and Linux.
- Multi-repository overview and a prioritized action queue.
- Signals for workflow failures, dependency/security findings (including secret-scanning alerts), missing project documentation, and existing code-quality checks.
- Optional direct npm freshness checks for `package-lock.json`, `npm-shrinkwrap.json`, and `pnpm-lock.yaml`; package names are disclosed before requests and versions are compared locally.
- Read open issue data and comments to surface stale or unanswered conversations with links to the original thread.
- Suggest optional pull requests for a starter contribution guide and weekly Dependabot configuration when supported files are detected.
- Show evidence, freshness, severity, confidence, and a suggested action for each finding.
- Local persistence for derived findings and preferences, with clear cache deletion controls.
- Optional “Remember me” using the operating system credential store.
- Optional GitHub App device authorization with expiring, rotating user credentials and read-only repository permissions, including Checks when the app is configured.
- Optional, explicit pull-request creation after a local diff preview; no silent writes.
- Seeded demo mode so the product is useful without credentials and can be evaluated safely.

## V1 boundaries

- No hosted backend or cloud AI service.
- No automatic execution of repository code, build scripts, tests, or workflows.
- Do not reimplement full language-specific code-quality analyzers; display supported GitHub check results and connect findings to the tool that produced them.
- Do not open or update issues automatically.
- Do not claim a repository is healthy when evidence is unavailable.

## Privacy and retention

GitHub API requests go directly from the desktop app to GitHub. Repository file contents and issue/comment text are processed locally and are not sent to a Maintainer Desk server. Optional npm lookups are off by default; after a separate confirmation, direct package names are sent to npm's public registry while installed versions are compared locally. The registry sees the device network address and request times. Keep only the derived data needed to render findings and local history. The user can clear repository data and disconnect at any time. Credentials remain session-only by default; “Remember me” is opt-in and uses OS-backed secure storage. If the OS secure store is unavailable, do not save credentials.

## Success measures

- The first useful view explains the top actions without requiring a tutorial.
- Findings are traceable to live GitHub evidence or an identified local file.
- A maintainer can move from a finding to its source and safe next step in a few interactions.
- Dogfooding identifies actionable work in the owner's repositories without a hosted service.
- Public adoption is measured through repeat use, installations, and useful community feedback; GitHub stars alone are not a product-quality measure.

## Known uncertainty

The value of combining these checks into one queue needs validation through dogfooding and early maintainer feedback. Existing GitHub and open-source tools already cover many individual checks, so prioritization, privacy, and safe remediation must be clear differentiators.

## Design reference

The first Stitch dashboard concept is [Maintainer Desk — Maintainer Triage Dashboard](https://stitch.google.com/projects/829858931778073113?node-id=ef72e38cb93f4da59e06757d21645073). It uses the user's screenshot as a visual reference while centering the UI on maintainer actions rather than workflow analytics.
