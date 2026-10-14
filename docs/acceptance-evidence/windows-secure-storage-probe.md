# Windows secure-storage provider probe (partial)

- Date: 2026-10-13 (America/New_York)
- Source commit: `e63e0db99134e42d7c06102f65228afe3de19bf4`
- Platform: Microsoft Windows 11 Pro, version 10.0.26200, build 26200.
- Command: `MAINTAINER_DESK_VERIFY_SECURE_STORAGE=1 pnpm exec playwright test e2e/electron.spec.ts --grep "OS secure storage"` (PowerShell environment assignment).
- Result: Passed, 1 Playwright test.

The opt-in Electron probe reported secure snapshot storage available, round-tripped a dummy in-memory value through Electron `safeStorage`, and confirmed the ciphertext did not contain the plaintext. The test used a disposable Electron user-data directory and cleaned it after the run.

This probe did not connect to GitHub, persist a remembered token, restart the app, revoke a credential, or simulate secure-storage failure. The `REMEMBER_ME` acceptance gate remains **Pending** until those scenarios are verified.
