# Windows installer smoke (partial)

- App version: `0.1.0`
- App source commit: [`14e408442594517568f6e042ae45713dec722bb5`](https://github.com/botelhodylan/maintainer-desk/commit/14e408442594517568f6e042ae45713dec722bb5)
- Run date: `2026-10-14`
- OS: Windows 11 Pro, version `10.0.26200`, build `26200`
- Build: `pnpm build:app`, then `pnpm exec electron-builder --win nsis --publish never --config.directories.output=<temporary-directory>`
- Installer: `Maintainer Desk Setup 0.1.0.exe`
- SHA-256: `9786B9828326E44A152DE4541C295EEC9604C1FA0636525A01FBAF28ABE0AF07`
- Authenticode status: `NotSigned`

## Results

- The smoke accepted the installer through `MAINTAINER_DESK_WINDOWS_INSTALLER_PATH` without copying it into the checkout's `release/` directory. A mismatched installer filename was rejected before installation.
- Silent installation into a unique temporary directory succeeded. The app executable and current-user uninstall registration appeared.
- Playwright launched the installed executable with a disposable `--user-data-dir` and temporary `APPDATA`/`LOCALAPPDATA` paths. The window title was `Maintainer Desk`, `Sample workspace` appeared, and GitHub connection state was `false`.
- The isolated test tree contained no `github-token.enc`. No GitHub credential or repository was used.
- Silent uninstall exited successfully and removed the installed files and current-user uninstall registration. It left the disposable browser profile intact; the test verified the install destination was empty before cleaning the profile and test directory.
- The local build is unsigned and does not exercise the warning shown for an installer downloaded from GitHub. The installer was built from the source commit above; the smoke harness included the pending installer-path change from this PR.
- The checkout's existing `release/` artifacts were not modified.

This is a partial smoke, not the release-candidate gate. It does not verify an official release-candidate download or `SHA256SUMS.txt`, the exact SmartScreen prompt, an upgrade over a previous release candidate, or retention and deletion of real app data and OS credentials. It did not connect to the private sandbox. Keep `WINDOWS_INSTALL` Pending until the remaining steps in the [acceptance test plan](../V1_ACCEPTANCE_TEST_PLAN.md) are complete.
