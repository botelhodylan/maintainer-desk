# GitHub App setup

Maintainer Desk supports two read-only connection paths: a fine-grained personal access token and, when configured in the build, GitHub App device authorization. The App path lets Maintainer Desk request read-only Checks access without introducing a hosted service or OAuth callback server.

## Register the App

Register the app under **botelhodylan**, the account that owns the Maintainer Desk repository. While signed in to that account, open [New GitHub App](https://github.com/settings/apps/new). You can also navigate through your profile menu: **Settings → Developer settings → GitHub Apps → New GitHub App**. GitHub's [registration guide](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) documents this path.

1. Set the name to **Maintainer Desk** and the homepage to the public Maintainer Desk repository.
2. Leave **Callback URL** and **Setup URL** blank, and leave **Request user authorization (OAuth) during installation** unchecked. Maintainer Desk starts its device flow when the user connects from the desktop app.
3. Leave webhooks disabled. The desktop app does not receive webhooks or run a server.
4. Enable **Device flow** on the registration form. Keep **Expire user authorization tokens** enabled. The app requests `offline_access` so GitHub issues an expiring access token and a rotating refresh token. See GitHub's [device-flow documentation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).
5. Request only these repository permissions:

   | Permission             | Access    | Purpose                                                                 |
   | ---------------------- | --------- | ----------------------------------------------------------------------- |
   | Metadata               | Read-only | Repository identity and visibility; GitHub includes this automatically. |
   | Contents               | Read-only | Inspect supported manifests, documentation presence, and workflow YAML. |
   | Actions                | Read-only | Read workflow runs and job evidence.                                    |
   | Checks                 | Read-only | Read GitHub check runs.                                                 |
   | Issues                 | Read-only | Read open issue metadata and comments for stale-thread detection.       |
   | Pull requests          | Read-only | Read dependency update pull requests.                                   |
   | Dependabot alerts      | Read-only | Read open Dependabot alerts.                                            |
   | Code scanning alerts   | Read-only | Read open code-scanning alerts.                                         |
   | Secret scanning alerts | Read-only | Optional secret-alert metadata; the app discards matched values.        |

6. Do not request repository write permissions, account permissions, or webhook events. Under **Where can this GitHub App be installed?**, choose **Any account** so other maintainers can use the open-source app. Each user still chooses which repositories to grant during installation; Maintainer Desk does not broaden that selection.
7. Create the App, then record its public Client ID and URL slug. Do not put its client secret in the desktop app, build variables, or repository.

### Install it only on the synthetic sandbox

From the App settings page, open **Install App**, choose the `botelhodylan` account, then select **Only select repositories** and choose `maintainer-desk-private-sandbox`. Do not grant it access to all repositories for the acceptance test. GitHub's [installation guide](https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app) describes this selection.

These permissions correspond to the endpoints in GitHub's [GitHub App permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps). GitHub's [Checks API documentation](https://docs.github.com/en/rest/checks/runs) requires Checks: read for check-run reads. GitHub device-flow tokens are limited to both the App's permissions and the user's access; `offline_access` forces token expiration and does not grant API permissions. See GitHub's [device-flow guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [refresh-token guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens).

## Configure a build

The Client ID and slug are public values embedded at build time. Set them in the environment before starting a development build:

```powershell
$env:MAINTAINER_DESK_GITHUB_APP_CLIENT_ID = 'Iv1.example'
$env:MAINTAINER_DESK_GITHUB_APP_SLUG = 'maintainer-desk'
pnpm dev
```

For GitHub Actions packaging and release builds, define repository **Actions variables** (not secrets) named `MAINTAINER_DESK_GITHUB_APP_CLIENT_ID` and `MAINTAINER_DESK_GITHUB_APP_SLUG`. On the repository page, open **Settings** (under the `…` menu if the tab is hidden), then **Security → Secrets and variables → Actions → Variables → New repository variable**. Create one variable for the Client ID and another for the URL slug. GitHub's [repository variables guide](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables#creating-configuration-variables-for-a-repository) shows the same path. The workflows pass these values to release validation and packaging. For ordinary PR CI, missing values leave the App path disabled and the fine-grained-token path remains available.

For `1.0.0` release candidates and the stable release, both the local release preflight and the pushed-tag validator require a non-empty Client ID and a slug containing 1-100 letters, digits, or hyphens. Configure the same two variables in your local shell before running `pnpm release:preflight`; GitHub Actions reads the repository variables before it packages any tagged release. This prevents a 1.0 installer from being created with device authorization silently disabled.

The desktop app needs no GitHub App client secret. Do not add one to Actions secrets or distribute it with an installer.

## Verify before release

Use a disposable private repository with synthetic issues, workflows, checks, and alerts. Confirm all of the following and keep private evidence local:

- GitHub shows the expected read-only permissions and no write permissions before installation.
- The device code is shown in the app, the user authorizes it on `github.com/login/device`, and only installed repositories are offered.
- Checks: read exposes failed check-run findings with GitHub evidence links.
- Missing or disabled permissions produce explicit unavailable coverage.
- Access and refresh tokens stay in Electron's main process, are not logged or exposed to the renderer, and are not saved unless **Remember me** is enabled.
- Remembered credentials are encrypted with OS-backed secure storage; refresh-token rotation survives restart, and revoking the GitHub App authorization requires a reconnect.
- Disconnect removes the session and remembered token while keeping the offline snapshot; **Clear local data** also deletes that snapshot.

Do not mark the private-scan or credential gates passed based on mocks. Record redacted results in the [1.0 acceptance test plan](V1_ACCEPTANCE_TEST_PLAN.md).
