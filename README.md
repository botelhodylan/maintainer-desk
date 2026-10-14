# Maintainer Desk

**A private-by-default maintenance queue for GitHub repositories.**

Maintainer Desk brings repository upkeep into one local desktop workspace: failed workflows, security alerts, dependency updates, missing contributor docs, failed checks, and issue threads that may need a maintainer reply. Each item links to its evidence and explains a safe next step.

> Early development. Features and GitHub integration may change as the first release takes shape.

Design exploration: [Maintainer Desk dashboard concept in Stitch](https://stitch.google.com/projects/829858931778073113?node-id=ef72e38cb93f4da59e06757d21645073).

## Why Maintainer Desk

Maintainers often inspect Actions, Dependabot, checks, repository files, and issue conversations in separate GitHub pages. Maintainer Desk gathers actionable signals into a queue that helps you decide what to look at first.

- **Evidence first:** every finding links to the GitHub source or the repository file it inspected.
- **Local by default:** the app talks directly to GitHub. It has no Maintainer Desk backend, telemetry, or cloud AI.
- **Read only to scan:** connect a fine-grained token for selected repositories. Repository scripts and workflows are never executed.
- **Human reviewed writes:** inspect a local diff, then use a separate one-time write token to create a branch and pull request.
- **Useful without credentials:** sample mode lets people try the queue before connecting an account.

## What it checks

| Area          | Current signal                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflows     | Latest completed run per workflow on the default branch, plus static checks for mutable action references, write-all permissions, and risky pull_request_target patterns. A full 100-run window is marked incomplete. |
| Security      | Open Dependabot, code scanning, and secret scanning alerts, with GitHub-provided severity where available.                                                                                                            |
| Dependencies  | Open Dependabot or Renovate update pull requests, an optional weekly Dependabot setup suggestion, and default-off npm freshness checks for supported root lockfiles.                                                  |
| Documentation | Missing root README, CONTRIBUTING guide, or license file.                                                                                                                                                             |
| Code quality  | Failed GitHub check runs on the default branch. Results are paginated up to 500 runs; larger result sets are marked incomplete.                                                                                       |
| Issues        | Older open issues whose latest visible comment may be waiting for a maintainer response.                                                                                                                              |

An unavailable, rate-limited, or partially analyzed area is labeled **incomplete**. Maintainer Desk does not treat missing permissions or unknown evidence as a clean result. Prioritization is deterministic and visible: severity, evidence confidence, then issue age.

Workflow definitions are parsed locally as data and are never executed. The audit reviews at most 20 YAML workflow files per repository, up to 256 KB each. Findings keep the rule and file path, not the workflow contents; files beyond those limits or unavailable files are explicitly marked as incomplete.

Direct npm version checks are optional and off by default. After enabling them in Settings and confirming the disclosure, Maintainer Desk sends supported root-level direct package names to the public npm registry and compares returned versions on your device. Workspace lockfiles are marked incomplete. Package names can be confidential; the registry can see your network address and request times. Other ecosystems continue to use Dependabot and Renovate signals.

## Try the sample workspace

You can browse the fictional sample repositories and findings without signing in. Sample signals are clearly labeled and do not contact GitHub.

## Connect GitHub

When a build includes Maintainer Desk's GitHub App configuration, you can connect through GitHub's device authorization screen. Install the app for only the repositories you want to inspect, then approve read-only access. The device flow is hosted by GitHub; Maintainer Desk has no OAuth server or callback service. See [GitHub App setup](docs/GITHUB_APP_SETUP.md). Builds without that public configuration keep the fine-grained token option.

To connect with a fine-grained personal access token, limit it to the repositories you want to inspect. For scans, grant read access to:

- Metadata
- Contents
- Actions
- Issues
- Pull requests
- Dependabot alerts
- Code scanning alerts

Metadata is included automatically by GitHub. The [Checks API reference](https://docs.github.com/en/rest/checks/runs) documents fine-grained token access to check runs with **Checks: read**, but GitHub's [fine-grained PAT permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens) currently does not list a Checks permission. If GitHub does not offer **Checks: read** when you create your token, Maintainer Desk cannot read individual check runs and will label that coverage unavailable rather than clean; Actions workflow run findings remain available through **Actions: read**. Do not use a classic or broader token to work around the missing permission. A configured GitHub App can request **Checks: read**. Maintainer Desk keeps credentials in the Electron main process for the current session and encrypts local snapshots with OS-backed secure storage. **Remember me** is optional; if secure storage is unavailable or cannot be confirmed, new snapshots stay in memory instead of being written to disk, and remembered credentials cannot be saved.

For secret-scanning coverage, optionally grant **Secret scanning alerts: read**. GitHub requires the token owner to be an administrator of the repository or its organization, and may not provide this alert endpoint for public repositories or repositories where secret scanning is disabled. Maintainer Desk labels unavailable coverage instead of reporting a clean result. The response may contain a matched secret value; Maintainer Desk discards it and never shows or saves it.

To open a pull request, review the local preview and then paste a separate one-time token with **Contents: read and write** and **Pull requests: read and write** for that repository. Maintainer Desk does not save this token or merge the pull request.

See [Security and privacy](docs/SECURITY_AND_PRIVACY.md) for data retention and permission details. GitHub’s [fine-grained token permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens) describes the repository permission model.

## Run locally

Requirements: Node.js 24 and pnpm 11.25.0.

```powershell
pnpm install
pnpm dev
```

Run the project checks:

```powershell
pnpm build       # formatting, type checking, lint, unit tests, Storybook, app build
pnpm test:e2e    # browser workflows, accessibility checks, and Electron bridge smoke test
pnpm storybook   # inspect reusable UI states
```

Build a platform installer:

```powershell
pnpm package:win
pnpm package:mac
pnpm package:linux
```

The package commands target the current platform. GitHub Actions checks packaging on Windows, macOS, and Linux runners.

## Technology

- Electron with sandboxed renderer and context isolation
- React, TypeScript, Vite, and Octokit
- Zod for validated findings and local snapshots
- Vitest and Testing Library for unit and component tests
- Storybook with the accessibility addon, Chromatic when configured, and Playwright for rendered flows
- GitHub Actions for quality checks and three-platform packaging

## Project documents

- [Product context](docs/PRODUCT_CONTEXT.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Security and privacy](docs/SECURITY_AND_PRIVACY.md)
- [GitHub App setup](docs/GITHUB_APP_SETUP.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [1.0 release checklist](docs/V1_RELEASE_CHECKLIST.md)
- [1.0 acceptance test plan](docs/V1_ACCEPTANCE_TEST_PLAN.md)
- [Pull request and release process](docs/RELEASE_PROCESS.md)
- [Design system](DESIGN.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
