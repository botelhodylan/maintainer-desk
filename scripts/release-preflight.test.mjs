import { describe, expect, it } from 'vitest'
import { getReleasePreflightErrors } from './release-validation.mjs'

describe('release preflight validation', () => {
  const passingPreflight = {
    packageVersion: '1.0.0-rc.1',
    currentBranch: 'main',
    currentHead: 'abc123',
    originMainHead: 'abc123',
    worktreeClean: true,
    localTagExists: false,
    remoteTagExists: false,
    remoteTagCheckAvailable: true,
    githubAppClientId: 'Iv1.example',
    githubAppSlug: 'maintainer-desk',
  }

  it('allows a clean, current prerelease candidate before the tag is created', () => {
    expect(getReleasePreflightErrors(passingPreflight)).toEqual([])
  })

  it('blocks 1.0.0 RC preflight when GitHub App build settings are missing or malformed', () => {
    const missing = getReleasePreflightErrors({
      ...passingPreflight,
      githubAppClientId: '',
      githubAppSlug: '',
    })
    const malformedSlug = getReleasePreflightErrors({
      ...passingPreflight,
      githubAppSlug: 'maintainer/desk',
    })

    expect(missing).toContain(
      'A 1.0.0 RC or stable release requires a non-empty MAINTAINER_DESK_GITHUB_APP_CLIENT_ID.',
    )
    expect(missing).toContain(
      'A 1.0.0 RC or stable release requires MAINTAINER_DESK_GITHUB_APP_SLUG with 1-100 letters, digits, or hyphens.',
    )
    expect(malformedSlug).toContain(
      'A 1.0.0 RC or stable release requires MAINTAINER_DESK_GITHUB_APP_SLUG with 1-100 letters, digits, or hyphens.',
    )
  })

  it('rejects a release cut from a branch, dirty tree, or stale main checkout', () => {
    const errors = getReleasePreflightErrors({
      ...passingPreflight,
      currentBranch: 'codex/release-preflight',
      currentHead: 'old-main',
      worktreeClean: false,
    })

    expect(errors).toContain(
      'Release preflight must run on main (current branch: codex/release-preflight).',
    )
    expect(errors).toContain('Release preflight requires a clean working tree.')
    expect(errors).toContain(
      'Release preflight requires HEAD to equal the freshly fetched origin/main commit.',
    )
  })

  it('rejects an existing protected tag or an unavailable origin tag check', () => {
    const localTagErrors = getReleasePreflightErrors({
      ...passingPreflight,
      packageVersion: '0.1.0',
      localTagExists: true,
    })
    const remoteTagErrors = getReleasePreflightErrors({
      ...passingPreflight,
      packageVersion: '0.1.0',
      remoteTagExists: true,
    })
    const unknownRemoteState = getReleasePreflightErrors({
      ...passingPreflight,
      remoteTagCheckAvailable: false,
    })

    expect(localTagErrors).toContain(
      'Tag v0.1.0 already exists locally; version tags cannot be reused.',
    )
    expect(remoteTagErrors).toContain(
      'Tag v0.1.0 already exists on origin; version tags cannot be reused.',
    )
    expect(unknownRemoteState).toContain(
      'Could not verify whether tag v1.0.0-rc.1 already exists on origin.',
    )
  })

  it('blocks stable 1.0 while any checklist item or required gate is pending', () => {
    const errors = getReleasePreflightErrors({
      ...passingPreflight,
      packageVersion: '1.0.0',
      releaseChecklist: '# Checklist\n\n- [ ] Complete launch gates.\n',
      acceptanceTestPlan: [
        '# Acceptance plan',
        '',
        '## Sign-off',
        '',
        '| Gate ID | Gate | Result | Evidence |',
        '| ------- | ---- | ------ | -------- |',
        '| CHROMATIC | Chromatic checks | Pending | |',
        '',
      ].join('\n'),
    })

    expect(errors).toContain(
      'Stable 1.0 release checklist item is incomplete: Complete launch gates.',
    )
    expect(errors).toContain('Stable 1.0 sign-off gate CHROMATIC must have Result "Pass".')
    expect(errors).toContain('Stable 1.0 sign-off gate CHROMATIC needs a linked evidence record.')
  })

  it('rejects invalid package versions and a missing origin main reference', () => {
    const errors = getReleasePreflightErrors({
      ...passingPreflight,
      packageVersion: '1.0.0-rc.01',
      originMainHead: '',
    })

    expect(errors).toContain('package.json version "1.0.0-rc.01" must be valid SemVer.')
    expect(errors).toContain(
      'Release preflight could not verify the current main commit against origin/main.',
    )
  })
})
