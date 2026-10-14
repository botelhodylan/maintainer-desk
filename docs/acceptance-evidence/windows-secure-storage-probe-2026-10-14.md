# Windows secure-storage provider probe (partial)

- App version: `0.1.0`
- Source commit: [`70c8cb9820557450dc7c4e11daaa63baf3476ef6`](https://github.com/botelhodylan/maintainer-desk/commit/70c8cb9820557450dc7c4e11daaa63baf3476ef6)
- Date: 2026-10-14 (America/New_York)
- Platform: Microsoft Windows 11 Pro, version 10.0.26200, build 26200, 64-bit.
- Command: Set `$env:MAINTAINER_DESK_VERIFY_SECURE_STORAGE = '1'`, then run `pnpm exec playwright test e2e/electron.spec.ts --grep 'OS secure storage'` in PowerShell.
- Result: `win32; available; backend=platform-default`; 1 Playwright test passed.

The opt-in Electron probe launched an isolated profile while disconnected from GitHub. It generated a synthetic non-credential value, verified Electron `safeStorage` encrypted it without the plaintext appearing in the ciphertext, restarted Electron with the same temporary profile, and decrypted the synthetic value. The test then removed the probe file and temporary profile. It made no GitHub requests and did not create or read the app's remembered-token file.

This proves the Windows secure-storage provider works for a synthetic round trip on this machine. It does not exercise the app's Remember me save and restore flow with a GitHub credential, GitHub account verification or revocation, or secure-storage failure and recovery. The `REMEMBER_ME` acceptance gate remains **Pending** until those scenarios are verified.
