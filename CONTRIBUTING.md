# Contributing

Thanks for considering a contribution. Maintainer Desk is early in development, so focused changes with clear evidence are easiest to review.

## Local setup

1. Install Node.js 24 and pnpm 11.25.0.
2. Clone the repository and run `pnpm install`.
3. Start the desktop app with `pnpm dev`.

The sample workspace is available without a GitHub token. Use a test repository when exercising live permissions or pull request creation.

## Before opening a pull request

- Explain the user problem and the change.
- Add or update focused tests for behavior changes.
- Run `pnpm build` and `pnpm test:e2e` when the change touches the UI or its workflows.
- Include screenshots for visual changes when they clarify the review.
- Update the product or security docs when data flow, permissions, retention, or supported signals change.
- Follow the [pull request and release process](docs/RELEASE_PROCESS.md) for branch, merge, and version-tag conventions.

## Security boundaries

- Do not add a service that receives repository contents, issue text, comments, or credentials.
- Do not execute repository-provided scripts or workflows during scans.
- Keep GitHub credentials in the Electron main process; never log them or expose them to renderer code.
- Keep write actions behind a local preview, a separate write token, and explicit confirmation.
- Pin third-party GitHub Actions to reviewed commit SHAs.

## Design and accessibility

Keep findings traceable to evidence, use plain explanations, and preserve keyboard access, visible focus, readable contrast, and reduced-motion behavior. Reusable UI states belong in Storybook.
