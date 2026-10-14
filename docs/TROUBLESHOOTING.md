# Troubleshooting

This guide covers common connection, scan, storage, and pull request issues. Maintainer Desk does not collect diagnostic telemetry. When reporting a problem, share the app version, operating system, and the exact error message. Never share a GitHub token, private source code, or sensitive repository details.

## GitHub connection

If Maintainer Desk cannot connect or does not list a repository:

1. Check that the fine-grained personal access token is active and has access to the repositories you selected.
2. Confirm the read permissions in the [setup instructions](../README.md#connect-github). GitHub includes Metadata automatically. GitHub's Checks API reference documents fine-grained token support with Checks: read, but its fine-grained PAT permission reference currently does not list Checks. If the PAT setup form did not offer Checks: read, individual check-run coverage is unavailable for this connection; Actions workflow runs still use Actions: read. Do not widen the token to compensate. GitHub App authentication can provide the missing read permission.
3. If the token was revoked or expired, create a new one and connect again.

The token stays in memory unless you select **Remember me**. A read-only token cannot create a pull request.

## Incomplete scan results

Open the scan status banner and select **Review checks** to see which evidence is missing.

- **Unavailable:** GitHub did not provide the data, often because the token lacks a permission or code scanning is not enabled. Maintainer Desk does not treat unavailable data as a clean result.
- **Rate limited:** Wait for GitHub's cooldown, then scan again.
- **Limited workflow evidence:** Maintainer Desk analyzes at most 20 workflow files per repository and skips files over 256 KB. It reports missing evidence instead of declaring those checks clear.

For a genuinely missing fine-grained PAT permission, update the token's repository permissions and reconnect. If GitHub does not offer Checks: read for that PAT, check-run coverage remains unavailable; the API documentation and PAT permission list are currently inconsistent on this capability. GitHub App authentication can request Checks: read. Secret-scanning alert reads also require repository or organization administrator access. Public repositories and repositories without secret scanning may not return secret-alert data; Maintainer Desk marks this coverage unavailable instead of healthy. The scanner reads workflow files as data and never executes them.

## Offline snapshots and secure storage

Maintainer Desk saves offline repository data and findings in the app's local data directory using Electron's OS secure storage. Its availability check is bounded; if secure storage is unavailable or cannot be confirmed, new changes remain in memory for the current session. Any earlier snapshot stays on disk, and **Remember me** remains disabled until restart.

- **Secure storage unavailable:** Restore access to the operating system's credential store and restart Maintainer Desk. On Linux, Maintainer Desk refuses Electron's `basic_text` fallback.
- **An existing snapshot is not encrypted:** Maintainer Desk preserves it and shows a warning. Restore secure storage and restart to migrate it, or choose **Clear local data** in Settings to delete it.
- **An encrypted snapshot cannot be opened:** Restore the same operating system account and credential store used to create it, then restart. If the snapshot cannot be recovered, clear local data to remove it.

**Disconnect** removes the active session and remembered token but keeps the offline snapshot. **Clear local data** deletes the snapshot and remembered token.

## Remember me

Remember me is available only when OS secure storage is available. If the option is disabled, you can still connect for the current session; Maintainer Desk will not save the token.

- **Your remembered GitHub token is locked:** Unlock or restore access to the same operating system credential store, then restart Maintainer Desk. You can also reconnect from Settings for the current session. The saved token and offline snapshot remain on this device until you reconnect or clear local data.
- **Your remembered GitHub token could not be opened:** Reconnect with an active token to replace it, or choose **Clear local data** in Settings to delete the saved token and snapshot.
- **Reconnect to GitHub:** Maintainer Desk opened the saved token, but GitHub could not verify it. Check your network or reconnect with an active token. Your offline snapshot remains available.

## Creating a pull request

Pull request creation uses a separate one-time token with **Contents: read and write** and **Pull requests: read and write** for the selected repository. Maintainer Desk does not save this token or merge the pull request.

If a fix preview is stale, its target file already exists, or repository contents changed since the preview was created, scan again and review the updated preview. Maintainer Desk will not overwrite a conflicting file.

## Installer warnings

The current Windows NSIS installer is unsigned, so Windows may show a security warning. Download installers only from the official GitHub release and compare the file's SHA-256 hash with `SHA256SUMS.txt` before opening it. If the checksum is missing or does not match, stop and report the release issue. The project still needs clean-install checks on each supported operating system before 1.0.

## Still stuck?

Open an issue with the app version, operating system, the relevant error text, and steps to reproduce the problem. Do not include tokens, private repository names, issue contents, or source code. For security issues, follow [SECURITY.md](../SECURITY.md) instead of posting details publicly.
