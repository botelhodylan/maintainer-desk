# Pull request and release process

Maintainer Desk ships from `main`. Changes move through a short-lived branch and pull request so code, documentation, tests, and all three desktop packages are checked before merge.

## Change cycle

1. Update your local `main`, then create a branch such as `feat/code-scanning-alerts`, `fix/token-error-copy`, or `docs/release-process`.
2. Make one focused change. Run `pnpm build`; run `pnpm test:e2e` for UI or workflow changes.
3. Push the branch and open a pull request against `main`. Describe the user problem, summarize the change, and record relevant checks or screenshots.
4. Wait for all four required GitHub Actions checks: `Type, lint, tests, Storybook, and E2E`, `Package (Windows)`, `Package (macOS)`, and `Package (Linux)`. Review the diff and resolve review conversations.
5. Squash merge the pull request after reviewing the result. Delete the branch after merge.

Pull requests require the full CI matrix. Maintainer review is expected even though the solo-maintainer branch rule does not require a second approving account.

Each platform package job smoke-tests the actual distribution artifact with an isolated profile and no GitHub credentials. Windows installs and removes the NSIS package, macOS mounts and copies the app from the DMG before launching and removing it, and Linux launches and removes the AppImage under Xvfb. These checks catch packaging and first-launch regressions; they do not replace release-candidate checks for signing warnings, upgrades, or real user data retention.

Review Chromatic changes on the pull request before merging. `chromatic.config.json` limits automatic baseline acceptance to `main` so accepted visuals carry through the repository's squash-merge cycle; feature branches still require manual visual review.

The repository temporarily holds TypeScript major updates in Dependabot because its current `typescript-eslint` parser does not support TypeScript 7. Remove the hold only after a compatible parser is selected and the complete CI matrix passes.

Before a release candidate, configure the GitHub App and its two public Actions variables as described in [GitHub App setup](GITHUB_APP_SETUP.md). The packaging workflows embed the Client ID and slug so the installed app can offer device authorization. Normal PR CI can run without these variables, but 1.0.0 RC/stable preflight and tag validation reject missing or malformed App configuration. Never add the App client secret to a desktop build.

The `main` branch requires pull requests, current results from all four checks, and resolved review conversations. Administrators follow the same rules; force pushes and branch deletion are disabled, and linear history is required. The repository accepts squash merges only and deletes merged branches automatically.

An active repository ruleset makes version tags matching `v*` immutable after creation. The tag workflow validates a tag only after it has been pushed, so a rejected `v1.0.0` tag would remain and could not be corrected or reused. Run the preflight below before creating any release tag, and do not push a tag if preflight fails.

## Version and release cycle

1. Pick a SemVer version and update `package.json` in a pull request. The `v`-prefixed Git tag must exactly match that version (for example, `1.0.0-rc.1` uses tag `v1.0.0-rc.1`).
2. Merge the version change through the normal pull request checks.
3. Update a clean local `main` and run the release preflight before creating the tag:

   ```powershell
   git switch main
   git pull --ff-only origin main
   pnpm release:preflight
   ```

   The preflight fetches `origin/main`, requires the checkout to match it with no local changes, confirms the candidate tag is absent locally and remotely, and requires valid GitHub App Client ID/slug configuration for `1.0.0` RC and stable builds. For stable `1.0.0`, it also validates the release checklist and evidence. Any Actions run linked from the sign-off table must be successful on `main` at the release commit or an ancestor. The preflight verifies those runs through GitHub's Actions API and Git history. It never creates or pushes a tag or release. A protected tag cannot be corrected or reused, so treat any preflight failure as a stop.

4. After preflight passes, create an annotated tag for the exact `package.json` version and push only that tag:

   ```powershell
   git tag -a v1.0.0 -m "Maintainer Desk v1.0.0"
   git push origin v1.0.0
   ```

5. The tag workflow verifies that the version matches `package.json` and that the annotated tag points to a commit reachable from `main`. Before accepting stable `v1.0.0`, it also requires every checkbox in `docs/V1_RELEASE_CHECKLIST.md` to be complete, every required gate in the `Sign-off` table of `docs/V1_ACCEPTANCE_TEST_PLAN.md` to say `Pass` with a linked evidence record, and every linked Actions run to be successful on `main` at the release commit or an ancestor. Prerelease tags such as `v1.0.0-rc.1` skip stable sign-off so they can be used for the maintainer beta. The workflow then builds Windows NSIS, macOS DMG, and Linux AppImage installers, and creates a **draft** GitHub Release with generated notes and a `SHA256SUMS.txt` file. The release is not public until a maintainer publishes it. Tags containing a hyphen are marked as prereleases when published.
   Review the generated notes and all three installers before publishing. Notes should explain the audience and main changes, link setup and permission instructions, list known limitations, and disclose platform-specific installation warnings. Publish a release-candidate draft only when it is ready for external beta testing; publish the stable 1.0 draft only after every gate in the [1.0 release checklist](V1_RELEASE_CHECKLIST.md) is complete and recorded.
6. Before publishing a stable release, manually install and launch each platform build, confirm uninstall or replacement behavior, and verify the draft release checksums. Download the installers and `SHA256SUMS.txt` into the same folder. On macOS or Linux, run `sha256sum -c SHA256SUMS.txt`. In PowerShell, run:

   ```powershell
   Get-Content .\SHA256SUMS.txt | ForEach-Object {
     $expected, $file = $_ -split '  ', 2
     $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
     if ($actual -ne $expected) { throw "Checksum mismatch: $file" }
   }
   ```

The Windows installer built during this release cycle is currently unsigned (`Get-AuthenticodeSignature` reports `NotSigned`). Verify the signature status and exact operating-system prompts on clean machines for every stable release. Link users to checksum verification and do not tell them to bypass an unexpected security warning. Keep stable releases as drafts until the acceptance plan and release checklist have recorded the required evidence.

The tag workflow enforces the checklist and evidence sign-off before building a stable `v1.0.0` release. Build artifacts stay in Actions for seven days; only a tag-triggered release prepares a draft installer release, which remains private until a maintainer publishes it.

## Release rollback

If an installer or release note is wrong, mark the GitHub Release as a draft or prerelease while investigating. Do not move or force-update a published tag. Fix the issue in a pull request, increment the patch version, and publish a new tag so existing downloads remain traceable.
