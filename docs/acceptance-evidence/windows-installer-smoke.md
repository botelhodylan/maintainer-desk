# Windows installer smoke (partial)

- App version: `0.1.0`
- Tested commit: `ecead48986999e7996ef5aded643e33204c736e0`
- Date: `2026-10-13`
- OS: Windows 11 Pro, version `10.0.26200`, build `26200`
- Build: `pnpm build:app`, then `electron-builder --win nsis --publish never --config.directories.output=<temporary-directory>`
- Installer: `Maintainer Desk Setup 0.1.0.exe`
- SHA-256: `9B3165970441F08D83FFC49FC3F4B22D5AC99E79554ABDAC9C70A688F535996B`
- Authenticode status: `NotSigned`

## Results

- Silent installation into a unique temporary directory succeeded. The app executable and current-user uninstall registration appeared.
- Playwright launched the installed executable with a disposable `--user-data-dir` and temporary `APPDATA`/`LOCALAPPDATA` paths. The window title was `Maintainer Desk`, `Sample workspace` appeared, and GitHub connection state was `false`.
- The isolated test tree contained no `github-token.enc`. No GitHub credential or repository was used.
- Silent uninstall exited successfully and removed the installed files and current-user uninstall registration. It left the disposable browser profile intact; the test verified the install destination was empty, removed that empty directory, then removed the temporary installer and test data.
- The build was local and unsigned. It did not exercise the warning shown for an installer downloaded from GitHub.
- The existing checkout `release/` artifacts were not modified.

This is a partial smoke, not the release-candidate gate. It does not verify an official release-candidate download or `SHA256SUMS.txt`, the exact SmartScreen prompt, an upgrade over a previous release candidate, or retention and deletion of real app data and OS credentials. It did not connect to the private sandbox. Keep `WINDOWS_INSTALL` Pending until the remaining steps in the [acceptance test plan](../V1_ACCEPTANCE_TEST_PLAN.md) are complete.
