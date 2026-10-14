## What changed

<!-- Describe the user problem and the change. -->

## Audit coverage and data flow

<!-- List affected audit signals, GitHub permissions, and any new data leaving the device or being persisted. Write "None" where nothing changes. -->

## Privacy and safety review

- [ ] I documented any new or changed GitHub permissions, data retention, external requests, or supported audit signals.
- [ ] Repository-provided code and workflows are still treated as data and are not executed by scans.
- [ ] Tokens, matched secret values, issue or comment bodies, and repository source are not exposed to the renderer, logged, or persisted in snapshots.
- [ ] Any new data leaving the device is disclosed and requires explicit user consent where applicable.
- [ ] Any write action remains optional, shows the complete proposed diff, requires separate authorization and explicit confirmation, and never merges automatically.
- [ ] No credentials, private repository data, or generated test output were added to this pull request.

## Evidence and review

- [ ] I added or updated focused tests for behavior changes and ran the relevant checks.
- [ ] For UI changes, I updated the affected Storybook stories and reviewed the Chromatic result.
- [ ] I included screenshots for user-visible design changes when they help reviewers.
