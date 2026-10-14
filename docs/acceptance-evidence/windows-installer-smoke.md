# Windows installer smoke (partial)

- App version: `0.1.0`
- App source commit: [`694d1d490e52e5d78d001cec29f5b0a5beabb0e3`](https://github.com/botelhodylan/maintainer-desk/commit/694d1d490e52e5d78d001cec29f5b0a5beabb0e3)
- Run date: `2026-10-14`
- OS: Windows 11 Pro, version `10.0.26200`, build `26200`
- Build: `pnpm build:app`, then `pnpm exec electron-builder --win nsis --publish never --config.directories.output=<temporary-directory>`
- Installer: `Maintainer Desk Setup 0.1.0.exe`
- SHA-256: `F19B6576A0F722C2C257A2715CB084A6081491BC4AA00A56DA5E4F5E89CE9BC5`
- Authenticode status: `NotSigned`

## Results

- The installer was built from clean `main` without modifying the checkout's `release/` directory. The output path was passed through `MAINTAINER_DESK_WINDOWS_INSTALLER_PATH`; the harness accepted the version-matched filename.
- The machine had no existing Maintainer Desk installation. Silent installation to a unique temporary directory succeeded and created one current-user uninstall registration.
- Playwright launched the installed executable with isolated user data, `APPDATA`, and `LOCALAPPDATA` directories. The first-run workspace appeared, the window title was `Maintainer Desk`, and the GitHub connection state was `false`.
- The isolated profile contained no `github-token.enc`. The smoke process removed GitHub token, secret, credential, private-key, and GitHub App configuration environment variables. No GitHub credential or repository was used.
- Silent uninstall removed the installed files and current-user uninstall registration while leaving the isolated user-data directory intact. The harness verified removal before cleaning its temporary test tree.

This remains partial evidence, not the Windows release-candidate gate. It does not verify an official release-candidate download or `SHA256SUMS.txt`, the SmartScreen prompt shown for a downloaded unsigned installer, an upgrade over an earlier release, remembered-token retention or revocation, or the private sandbox. Keep `WINDOWS_INSTALL` Pending until the remaining steps in the [acceptance test plan](../V1_ACCEPTANCE_TEST_PLAN.md) are complete.
