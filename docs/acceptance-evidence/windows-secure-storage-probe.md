# Windows secure-storage provider probe (partial)

- Date: 2026-10-13 (America/New_York)
- Source commit: `bf623eaebf1d5860b191d89df14025788edb54c7`
- Platform: Microsoft Windows 11 Pro, version 10.0.26200, build 26200.
- Command: Set `$env:MAINTAINER_DESK_VERIFY_SECURE_STORAGE = '1'`, then run `pnpm exec playwright test e2e/electron.spec.ts` in PowerShell.
- Result: Passed, 1 Playwright test.

The opt-in Electron probe reported secure snapshot storage available, encrypted a synthetic non-credential sentinel with Electron `safeStorage`, and confirmed the ciphertext did not contain the plaintext. It saved that ciphertext in the disposable user-data directory, closed and relaunched Electron with the same directory, then decrypted the value in the new process. The probe file and temporary directory were deleted after the run. It made no GitHub requests and did not create the app's remembered-token file.

This probe does not exercise the product's `loadRememberedToken` restoration path, GitHub account verification, credential revocation, secure-storage failure and recovery, or other operating systems. The `REMEMBER_ME` acceptance gate remains **Pending** until those scenarios are verified.
