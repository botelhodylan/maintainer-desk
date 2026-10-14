import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getReleasePreflightErrors } from './release-validation.mjs'

describe('release preflight validation', () => {
  let fixtureRoot
  let remoteRoot

  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true })
    if (remoteRoot) rmSync(remoteRoot, { recursive: true, force: true })
    fixtureRoot = undefined
    remoteRoot = undefined
  })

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

  it('CLI preflight rejects a 1.0.0 RC when GitHub App build settings are unset', () => {
    fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'maintainer-desk-preflight-'))
    remoteRoot = mkdtempSync(path.join(os.tmpdir(), 'maintainer-desk-preflight-origin-'))
    const scriptsDirectory = path.join(fixtureRoot, 'scripts')
    mkdirSync(scriptsDirectory)
    writeFileSync(
      path.join(fixtureRoot, 'package.json'),
      JSON.stringify({ name: 'release-fixture', type: 'module', version: '1.0.0-rc.1' }),
    )
    for (const scriptName of ['preflight-release.mjs', 'release-validation.mjs']) {
      copyFileSync(
        path.resolve(process.cwd(), `scripts/${scriptName}`),
        path.join(scriptsDirectory, scriptName),
      )
    }

    runGit(['init'])
    runGit(['checkout', '-b', 'main'])
    runGit(['config', 'user.name', 'Maintainer Desk Test'])
    runGit(['config', 'user.email', 'maintainer-desk-test@example.invalid'])
    runGit(['add', '.'])
    runGit(['commit', '-m', 'test: release preflight fixture'])
    execFileSync('git', ['init', '--bare', remoteRoot], { cwd: fixtureRoot, stdio: 'pipe' })
    runGit(['remote', 'add', 'origin', remoteRoot])
    runGit(['push', '-u', 'origin', 'main'])

    const result = spawnSync(
      process.execPath,
      [path.join(fixtureRoot, 'scripts/preflight-release.mjs')],
      {
        cwd: fixtureRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          MAINTAINER_DESK_GITHUB_APP_CLIENT_ID: '',
          MAINTAINER_DESK_GITHUB_APP_SLUG: '',
        },
      },
    )

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('requires a non-empty MAINTAINER_DESK_GITHUB_APP_CLIENT_ID')
    expect(result.stderr).toContain('requires MAINTAINER_DESK_GITHUB_APP_SLUG')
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

  function runGit(args) {
    execFileSync('git', args, { cwd: fixtureRoot, stdio: 'pipe' })
  }
})
