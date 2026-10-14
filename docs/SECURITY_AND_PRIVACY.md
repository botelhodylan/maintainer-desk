# Security and privacy

## Data flow

- The desktop app contacts GitHub directly from the user's device.
- No repository data, issue content, comments, or scan results are sent to a Maintainer Desk server.
- The offline snapshot is saved as encrypted `snapshot.json` in Electron's per-user app-data directory using OS-backed secure storage. The app bounds its availability check; if secure encryption is unavailable or cannot be confirmed, new snapshots stay in memory and are not written to disk, and **Remember me** remains disabled until the app is restarted.
- An opt-in remembered token is encrypted with the same OS-backed secure storage. On startup, Maintainer Desk asks GitHub to verify it; if storage is unavailable or GitHub cannot verify the token, the app keeps the encrypted token for recovery and opens the offline workspace. Reconnecting replaces or removes the saved token; **Disconnect** and **Clear local data** remove it.
- Electron's [`safeStorage`](https://www.electronjs.org/docs/latest/api/safe-storage) delegates encryption to platform providers such as Windows DPAPI, macOS Keychain, or Linux secret stores. On Linux, Maintainer Desk refuses the `basic_text` fallback and disables disk persistence when its secure-storage check fails. These protections depend on the operating system and do not cover every threat from software running under the same user account.
- A pre-encryption plaintext snapshot is preserved and labeled in the UI if it cannot be migrated. When secure storage is available, Maintainer Desk replaces it atomically with an encrypted snapshot; the user can also clear it from Settings.
- The snapshot includes selected repository IDs and metadata (owner, name, description, visibility, branch, and update time), the last scan time, and derived findings. Findings can include issue and dependency-PR titles, advisory summaries and package names, secret types and validity, check/workflow names, branch names, alert rule descriptions, file paths, source links, and local finding status.
- GitHub's secret-scanning alert response can contain the matched secret value. Maintainer Desk does not read that field into a finding, send it to the renderer, log it, or save it in the snapshot. Findings retain only allowlisted alert metadata such as alert number, secret type, validity, first file path and line, and the GitHub alert link. The app does not request the alert's location history.
- Older issue titles and metadata are retained only as derived findings. Issue scans review at most 20 open items and read comments for up to 8 older issue threads per repository; when more issues may meet the follow-up threshold, coverage is marked limited. Issue bodies and comment text are not copied into findings; comment data is processed in memory to identify the latest activity and comment count, then discarded.
- Repository files are read only for local checks and are not retained as a source-code mirror.
- Check runs are paginated against the commit resolved from the default branch, capped at 500 results, and marked incomplete when the cap is reached. Snapshots retain only derived check names, conclusions, and evidence links.
- Direct npm freshness checks are off by default and require an explicit Settings toggle plus an action-time confirmation. When enabled, the app reads supported root lockfiles from GitHub and sends direct npm package names to `registry.npmjs.org`; it compares the response against locally read installed versions. The request contains no installed version, repository name, source file, or GitHub token. Registry operators can see the device network address, request time, and package names, which may be confidential. Custom registry package entries are skipped when their lockfile identifies a non-public source. Supported files are `package-lock.json`, `npm-shrinkwrap.json`, and `pnpm-lock.yaml`; checks cover only the root importer and mark workspaces, other package ecosystems, and unsupported entries incomplete.
- Registry-derived findings are stored only in the local snapshot, protected by OS-backed secure storage when available. Turning the setting off removes these findings and prevents further registry calls; existing GitHub dependency alerts and update pull request findings remain.
- Dependency update setup checks read names of supported root manifests and workflow files. It checks whether `.github/dependabot.yml` or `.github/dependabot.yaml` exists by listing `.github`; it never reads or retains those configuration contents.
- GitHub Actions YAML is parsed locally as data. The scanner reviews at most 20 workflow files per repository and skips files larger than 256 KB; it never executes workflow code. Findings retain the rule and file path, not YAML contents.
- Workflow files that exceed the analysis limits or cannot be read are reported as incomplete, never as secure.
- Scan coverage is stored only as a small status (`unavailable`, `rate-limited`, or `limited`); raw API error bodies, response headers, and rate-limit counters are not retained.
- Scan timestamps are stored locally so the interface can identify snapshots that may be stale.
- **Disconnect** removes the active session and remembered token but keeps the offline snapshot. **Clear local data** deletes the encrypted or legacy snapshot and remembered token.
- No product analytics or telemetry is collected by default.

GitHub App device authorization sends the one-time device code and public Client ID directly to GitHub's OAuth endpoints. GitHub returns short-lived access and rotating refresh tokens to the desktop app; tokens stay in Electron's main process and are kept only in memory unless the user enables **Remember me**, in which case the OS-backed secure store encrypts them. The app does not contain a GitHub App client secret. The flow asks for no repository write permissions and requires users to install the GitHub App for the repositories they choose. Revoke the authorization from GitHub account settings at any time.

## GitHub access

- Begin with selected repositories and read-only permissions.
- Use read-only API access for repository metadata, Actions workflow runs, Dependabot, code scanning, and secret scanning alerts, dependency update pull requests, issues, and comments.
- The optional GitHub App device flow also requests Checks: read. Its repository permissions are fixed by the Maintainer Desk GitHub App registration, and access is limited to repositories where the user has installed the app. Builds without the app's public Client ID and slug do not enable this path.
- The fine-grained read token needs Metadata, Contents, Actions, Issues, Pull requests, Dependabot alerts, and Code scanning alerts set to read access for only the repositories you select. GitHub's [Checks API reference](https://docs.github.com/en/rest/checks/runs) documents fine-grained token access to check runs with Checks: read, but the [fine-grained PAT permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens) currently does not list a Checks permission. If GitHub does not offer Checks: read when a token is created, individual check-run findings are unavailable through that connection; Actions workflow runs remain available with Actions: read. Do not use a classic or broader token to work around the missing permission. A GitHub App can request read-only Checks access for check-run findings; see GitHub's [GitHub App permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps). Secret-scanning alerts are optional; grant Secret scanning alerts: read only if you want that coverage. GitHub requires a repository or organization administrator for those reads. Code or secret scanning may be unavailable when it is not enabled or supported for a repository; Maintainer Desk reports that state instead of treating it as clean.
- Treat missing permissions and inaccessible data as “Unavailable,” never “Passed.”
- Ask for additional write access only when the user enables pull-request creation.
- Pull request creation uses a separate one-time token with Contents and Pull requests write access for the selected repository; Maintainer Desk does not remember it.
- Pin and review any third-party GitHub Actions used in CI.

## Credential handling

- Do not persist credentials unless the user enables “Remember me.”
- Use operating-system-backed secure storage for saved credentials and snapshots; disable “Remember me” and disk snapshot persistence if secure storage is unavailable.
- Keep secrets in the Electron main process; never expose them to renderer JavaScript, logs, crash reports, or URLs.
- Keep GitHub App Client ID and slug as public build configuration only. Never compile a GitHub App client secret into the desktop application; the device flow and refresh requests do not use one.
- Keep the separate write-enabled token in memory only for the pull-request request; never save it.
- Provide a disconnect and local-data deletion control.

## Safe analysis

- Never execute repository scripts, workflows, or build commands automatically.
- Parse repository files as data and use explicit safe parsers.
- Do not send private code to third-party scanners or AI providers.
- Require a local diff review and an explicit confirmation before creating a GitHub branch or pull request.

## Reporting vulnerabilities

Until a public security contact is configured, report vulnerabilities privately to the repository owner. Do not post sensitive exploit details in public issues.
