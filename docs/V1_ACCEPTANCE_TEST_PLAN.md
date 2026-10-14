# Maintainer Desk 1.0 acceptance test plan

Run these checks on the release candidate after the code is merged and before publishing `v1.0.0`. Use throwaway repositories with synthetic content. Do not put access tokens, private repository names, issue titles, or source code in screenshots or test notes.

## Record the run

For each test, record the app version, commit SHA, date, operating system and version, pass/fail result, and a redacted evidence path. Keep private-repository evidence local. Record follow-up issue numbers without copying private content into the public issue.

## GitHub access and scan evidence

Use a fine-grained personal access token restricted to the sandbox repository and the read permissions listed in the [setup guide](../README.md#connect-github). If the PAT permission form offers Checks: read, grant it and verify private check-run findings; otherwise verify Actions workflow findings still work and individual check-run coverage is labeled unavailable. Do not substitute broader access. Configure the GitHub App using the [App setup guide](GITHUB_APP_SETUP.md), then separately verify its device flow, installed-repository selection, and check-run findings with read-only Checks permission.
Secret-scanning alert reads also require the token owner to be an administrator of the repository or its organization. Use only a non-functional synthetic credential in the disposable sandbox; never seed a working secret.

Before creating any `v1.0.0-rc.*` or `v1.0.0` tag, verify the local release preflight rejects missing or malformed GitHub App Client ID/slug settings. The tag workflow repeats that check before packaging. This configuration guard does not count as evidence that device authorization or repository permissions work; keep the `GITHUB_APP_AUTH` gate pending until the live sandbox steps pass.

1. Connect with access to one sandbox repository and confirm the picker does not offer repositories outside the token's selection.
2. Select a private sandbox repository, scan it, and confirm findings link to the expected repository and file, issue, check, workflow, or alert evidence.
3. Seed synthetic fixtures for a failed Actions workflow and a failed GitHub check run, a missing project document, a stale unanswered issue, an open dependency update pull request, and an open secret-scanning alert. Confirm workflow failures remain visible when another workflow succeeds, a newer success clears an older failure for that workflow, and check-run coverage is either available with Checks: read or explicitly unavailable when that permission cannot be granted. A separate GitHub App-authenticated test must confirm failed check runs appear with evidence. Verify check runs are paginated against one resolved commit, a failure on a later page remains visible, and result sets above 500 check runs are marked incomplete. Also verify a full 100-run workflow window is marked incomplete, issue-thread limits are labeled as incomplete when older threads may be missing, and a secret alert shows only its type and location, never its matched value.
   Automated regression tests must also verify that Dependabot, code-scanning, secret-scanning, and dependency-update PR lists are marked incomplete when display caps omit returned rows or GitHub reports another page. Confirm that higher-severity security alerts and older dependency update PRs are kept ahead of lower-priority items within those display caps; secret fixtures must continue to prove that matched values are not retained.
4. Repeat with one required read permission removed. Confirm affected coverage is labeled unavailable or incomplete, never healthy; restore the permission and rescan.
5. Disable code scanning on a fixture repository, then scan it. Confirm the UI explains that code-scanning evidence is unavailable rather than reporting a clean result.
6. Inspect the local snapshot after scanning. Confirm it contains derived findings but not issue/comment bodies, matched secret values, or a copy of repository source files.
7. Disconnect and repeat the connection with the GitHub App device flow. Confirm the one-time code expires, cancellation stops polling, the token is not exposed to renderer state, and check-run evidence is available only for installed repositories.

## Optional npm registry checks

1. Confirm checks start off, declining the first native consent prompt keeps them off, and a scan makes no npm registry requests.
2. Enable checks for a sandbox repository with a supported root lockfile. Confirm requests go only to `registry.npmjs.org` and contain package names but no installed versions, repository name, source, or GitHub token.
3. Confirm the app compares versions locally, reports workspace, unsupported, or custom registry entries as incomplete, and never treats failed lookups as current.
4. Disable checks during a scan. Confirm outstanding requests are cancelled, registry findings are removed, and GitHub dependency alerts and update pull requests remain.

## Optional pull-request creation

Use a separate sandbox repository and a separate one-time token with only the required write permissions.

1. Review a supported fix and its complete local diff. Cancel once and confirm GitHub is unchanged.
2. Repeat, confirm explicitly, and verify the app creates only the expected branch and pull request.
3. Confirm the write token is not remembered, the PR is not merged automatically, and the created PR links to the reviewed changes.

## Session and local-data behavior

Run on every supported operating system.

The opt-in Electron probe checks the current OS encryption provider using a dummy value in memory; it does not use a GitHub token or write a credential. On Windows PowerShell, run:

```powershell
$env:MAINTAINER_DESK_VERIFY_SECURE_STORAGE = '1'
pnpm exec playwright test e2e/electron.spec.ts --grep "OS secure storage"
Remove-Item Env:MAINTAINER_DESK_VERIFY_SECURE_STORAGE
```

On macOS or Linux, run `MAINTAINER_DESK_VERIFY_SECURE_STORAGE=1 pnpm exec playwright test e2e/electron.spec.ts --grep "OS secure storage"`. The probe checks that Linux's `basic_text` fallback is rejected and otherwise performs an encryption/decryption round trip. It supplements the save, restart, revoke, and recovery checks below; it does not replace them.

CI runs the synthetic provider probe on Linux in the quality job and on Windows and macOS in their packaging jobs. Each run must report its platform and provider status; it uses no GitHub token and does not complete the Remember me gate.

1. Connect with Remember me unchecked. Restart the app; confirm it opens without an authenticated session while the local snapshot remains available.
2. Connect with Remember me enabled. Restart the app; confirm the saved token is verified with GitHub before restoring the session.
3. Disconnect. Confirm the token is forgotten while the cached snapshot remains visible offline.
4. Reconnect, then revoke the token at GitHub and restart. Confirm the app stays offline, offers reconnection, and preserves the snapshot.
5. Use Clear local data and confirm the prompt. Confirm the repository list, findings, selection, and remembered token are removed. Cancel once and confirm the data remains.
6. Where the platform permits, make its secure credential store unavailable. Confirm Remember me cannot be enabled or saved, the failure is explained, and a session-only connection remains possible.

## Install, upgrade, launch, and remove

Download the release-candidate installers from the draft GitHub Release or tagged GitHub Actions artifacts, verify `SHA256SUMS.txt`, and test on clean machines or clean user accounts. Keep stable releases in draft state until every gate is complete and recorded.

| Platform | Install and launch                                                                                                                    | Upgrade or replace                                                                                                       | Remove and observe                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Windows  | Run the NSIS installer and record the exact SmartScreen or signing warning. Launch, quit fully, restart, then connect to the sandbox. | Install a newer release-candidate build over the previous one; confirm it launches and expected local data is readable.  | Uninstall, then record whether app data and OS-stored credentials remain. Reinstall and use Clear local data to verify deletion.         |
| macOS    | Mount the DMG, install the app, record the exact Gatekeeper warning, launch, then quit with Cmd+Q and confirm the process exits.      | Replace the installed app with a newer release-candidate build; confirm it launches and expected local data is readable. | Remove the app, then record whether app data and Keychain credentials remain. Reinstall and use Clear local data to verify deletion.     |
| Linux    | Mark the AppImage executable, launch it, confirm it quits fully, and test supported and unavailable secure-storage states.            | Replace the AppImage with a newer release-candidate build; confirm it launches and expected local data is readable.      | Remove the AppImage, then record whether app data and keyring credentials remain. Reinstall and use Clear local data to verify deletion. |

On Windows, `scripts/windows-installer-smoke.mjs` accepts a specific release-candidate installer without copying it into the checkout's `release/` directory. Check out the matching tagged source (so its `package.json` version matches the installer filename), create a next-patch replacement package in an isolated temporary directory, then run:

```powershell
$env:RUNNER_TEMP = Join-Path $env:TEMP 'maintainer-desk-upgrade-smoke-run'
New-Item -ItemType Directory -Path $env:RUNNER_TEMP -Force | Out-Null
pnpm exec node scripts/build-upgrade-smoke-package.mjs Windows
$env:MAINTAINER_DESK_WINDOWS_INSTALLER_PATH = 'C:\path\to\Maintainer Desk Setup 1.0.0-rc.1.exe'
pnpm exec node scripts/windows-installer-smoke.mjs
Remove-Item Env:MAINTAINER_DESK_WINDOWS_INSTALLER_PATH
Remove-Item Env:RUNNER_TEMP
```

The replacement builder writes only under `$env:RUNNER_TEMP`. The smoke rejects a base filename whose version does not match `package.json`; it uses a temporary install path and isolated profile, refuses to overwrite an existing current-user installation, verifies an encrypted synthetic offline snapshot survives the replacement, and confirms uninstall preserves that snapshot outside the app install directory. It does not use a GitHub credential or real repository data.

Recorded partial evidence: [Windows installer install/upgrade smoke](acceptance-evidence/windows-installer-smoke.md). The package matrix builds a next-patch replacement package and tests NSIS install/upgrade/uninstall on Windows, app-bundle replacement on macOS, and AppImage replacement on Linux. These disconnected CI smokes use synthetic data and isolated profiles; they verify encrypted snapshot retention when the app's bounded secure-storage check reports availability, and otherwise test replacement without persisting a snapshot. They do not replace release-candidate checksum checks, operating-system warning observations, sandbox connections, or real user-data and credential-retention checks. Keep the `WINDOWS_INSTALL`, `MACOS_INSTALL`, and `LINUX_INSTALL` gates Pending until the platform steps above are completed.

The macOS package smoke verifies Electron's `before-quit`, window-close, `will-quit`, `quit(0)`, and Node `exit(0)` events. If the host keeps the native process alive after those events, the harness force-stops only its isolated smoke process after a short timeout. This is not evidence that an installed app exits cleanly on a user's Mac; keep `MACOS_INSTALL` Pending until that is confirmed on target hardware.

Do not tell users to bypass an unexpected operating-system warning. Update the troubleshooting guide with the exact warning and checksum steps observed for each platform.

## Visual regression pipeline

1. Configure `CHROMATIC_PROJECT_TOKEN` as a GitHub Actions repository secret.
2. Open a pull request that changes a Storybook component and confirm the workflow runs Chromatic rather than reporting that it was skipped.
3. Review the captured visual changes. Confirm that the same pull request's Playwright interaction and accessibility checks pass; resolve unexpected changes before merge.

## Maintainer beta

Ask a small group of maintainers who did not build the app to use the release candidate with repositories they choose. Collect answers without requesting private repository names or contents:

- Can they identify the highest-priority action and find its supporting evidence?
- Are any findings false, duplicate, confusing, or missing a safe next step?
- Do they understand which repository data stays on their device, which GitHub permissions are needed, and what Remember me stores?
- Can they tell the difference between Disconnect and Clear local data?
- Do they understand that pull-request creation is optional, separately authorized, reviewed before writing, and never merged automatically?

Fix safety, privacy, or misleading-finding problems before stable release. Add other beta findings to public issues only after removing private repository details.

## Sign-off

Give every gate the stable ID shown below. Link each passed result to an immutable CI run or a redacted evidence note committed under `docs/acceptance-evidence/`. Keep a gate open if the test was skipped, run only with mocks, or produced ambiguous evidence. Never commit raw screenshots, logs, repository names, issue titles, or source from private-repository tests; keep those raw materials local and link only the sanitized result.
For stable `1.0.0`, Actions links in this table must resolve to completed successful runs on `main` at the release commit or one of its ancestors. The release preflight and tag validator verify run status through GitHub's Actions API and verify commit ancestry locally; an unavailable or unrelated run blocks the stable tag.

| Gate ID             | Gate                                          | Result  | Evidence                                                                                                                                                                                        |
| ------------------- | --------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CHROMATIC           | Chromatic run and visual review               | Pass    | [merged-main run 38495334262](https://github.com/botelhodylan/maintainer-desk/actions/runs/38495334262)                                                                                         |
| GITHUB_APP_AUTH     | GitHub App device flow and read-only checks   | Pending |                                                                                                                                                                                                 |
| PRIVATE_SCAN        | Private-repository permissions and scan       | Pending |                                                                                                                                                                                                 |
| PARTIAL_PERMISSIONS | Partial permission and unavailable coverage   | Pending |                                                                                                                                                                                                 |
| PR_CREATION         | Optional pull-request creation                | Pending |                                                                                                                                                                                                 |
| REMEMBER_ME         | Remember me and secure-store failure          | Pending | [cross-platform CI provider probe](./acceptance-evidence/ci-secure-storage-provider-probe.md); [local Windows provider probe](./acceptance-evidence/windows-secure-storage-probe-2026-10-14.md) |
| WINDOWS_INSTALL     | Windows install, upgrade, launch, and removal | Pending | [partial evidence](./acceptance-evidence/windows-installer-smoke.md); upgrade remains open                                                                                                      |
| MACOS_INSTALL       | macOS install, upgrade, launch, and removal   | Pending |                                                                                                                                                                                                 |
| LINUX_INSTALL       | Linux install, upgrade, launch, and removal   | Pending |                                                                                                                                                                                                 |
| BETA_FEEDBACK       | Maintainer beta feedback and follow-ups       | Pending |                                                                                                                                                                                                 |

Chromatic details: the final PR run captured 28 stories with no visual changes ([Build 21](https://www.chromatic.com/build?appId=6aceb3f954b5840d076184ff&number=21)). The merged-main run captured 28 stories and accepted the five reviewed device-flow baselines ([Build 22](https://www.chromatic.com/build?appId=6aceb3f954b5840d076184ff&number=22)).
