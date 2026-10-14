# Windows installer install/upgrade smoke (partial)

- App versions: `0.1.0` → `0.1.1` (the replacement version was temporary test metadata; no release or tag was created)
- App source commit: [`d24acaa7776152636dadbc96bb36487ad38ab562`](https://github.com/botelhodylan/maintainer-desk/commit/d24acaa7776152636dadbc96bb36487ad38ab562)
- Run date: `2026-10-14`
- OS: Windows 11 Pro, version `10.0.26200`, build `26200`
- Base installer: `Maintainer Desk Setup 0.1.0.exe`, SHA-256 `A9B18951C1F4AF3845C79860AFBDDF1C71B22C94B651F5FA1E1EFAA4759D91AE`
- Replacement installer: `Maintainer Desk Setup 0.1.1.exe`, built into an isolated OS temporary directory by `scripts/build-upgrade-smoke-package.mjs`
- Authenticode status: base installer `NotSigned`

## Results

- The base installer was built from the clean `main` source commit above. The replacement package changed only its temporary package version; application source and package configuration were unchanged. Neither package was published or tagged.
- The machine had no existing Maintainer Desk installation. Silent installation of `0.1.0` to a unique temporary directory succeeded and created one current-user uninstall registration.
- Playwright launched the installed app with isolated user data, `APPDATA`, and `LOCALAPPDATA`. The first-run workspace appeared, the window title was `Maintainer Desk`, and the GitHub connection state was `false`.
- The harness used Electron's OS-backed `safeStorage` to encrypt a synthetic repository snapshot in the app's real user-data directory. It verified that the saved snapshot did not contain the plaintext fixture and that the app restored the repository and selection.
- Installing `0.1.1` over `0.1.0` preserved the installation path and encrypted offline snapshot; the upgraded app reported version `0.1.1` and remained disconnected. No GitHub credentials or real repository data were used.
- Silent uninstall removed the installed files and current-user uninstall registration while preserving the encrypted snapshot outside the install directory. The harness then removed its isolated test profile.

This is partial evidence, not the Windows release-candidate gate. It does not verify an official release-candidate download or `SHA256SUMS.txt`, the SmartScreen prompt for a downloaded unsigned installer, remembered-token retention or revocation, or the private sandbox. Keep `WINDOWS_INSTALL` Pending until the remaining steps in the [acceptance test plan](../V1_ACCEPTANCE_TEST_PLAN.md) are complete.
