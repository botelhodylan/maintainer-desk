import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { REQUIRED_STABLE_V1_GATE_IDS } from './release-validation.mjs'

describe('release tag validation command', () => {
  let fixtureRoot

  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true })
    fixtureRoot = undefined
  })

  it('validates an annotated prerelease tag without stable sign-off', () => {
    prepareFixture({ version: '1.0.0-rc.1', tagName: 'v1.0.0-rc.1' })

    const result = runValidator('v1.0.0-rc.1')

    expect(result.status).toBe(0)
    expect(result.stdout).toContain(
      'Validated v1.0.0-rc.1: annotated release tag on main for version 1.0.0-rc.1.',
    )
  })

  it('rejects an RC tag when the GitHub App is not configured for the release build', () => {
    prepareFixture({ version: '1.0.0-rc.1', tagName: 'v1.0.0-rc.1' })

    const result = runValidator('v1.0.0-rc.1', { clientId: '', slug: '' })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('requires a non-empty MAINTAINER_DESK_GITHUB_APP_CLIENT_ID')
    expect(result.stderr).toContain('requires MAINTAINER_DESK_GITHUB_APP_SLUG')
  })

  it('blocks a stable tag with pending gates and accepts recorded sign-off', () => {
    prepareFixture({
      version: '1.0.0',
      tagName: 'v1.0.0',
      releaseChecklist: '# Checklist\n\n- [ ] Finish launch checks.\n',
      acceptanceTestPlan: createSignoffPlan('Pending'),
    })

    const blocked = runValidator('v1.0.0')
    expect(blocked.status).toBe(1)
    expect(blocked.stderr).toContain(
      'Stable 1.0 release checklist item is incomplete: Finish launch checks.',
    )
    expect(blocked.stderr).toContain('Stable 1.0 sign-off gate CHROMATIC must have Result "Pass".')

    writeFileSync(
      path.join(fixtureRoot, 'docs/V1_RELEASE_CHECKLIST.md'),
      '# Checklist\n\n- [x] Finish launch checks.\n',
    )
    writeFileSync(
      path.join(fixtureRoot, 'docs/V1_ACCEPTANCE_TEST_PLAN.md'),
      createSignoffPlan('Pass'),
    )
    const evidenceDirectory = path.join(fixtureRoot, 'docs/acceptance-evidence')
    mkdirSync(evidenceDirectory)
    for (const gateId of REQUIRED_STABLE_V1_GATE_IDS) {
      writeFileSync(
        path.join(evidenceDirectory, `${gateId.toLowerCase()}.md`),
        `${gateId} passed with synthetic fixture data.\n`,
      )
    }
    runGit(['add', 'docs'])
    runGit(['commit', '-m', 'test: record all stable release gates'])
    runGit(['tag', '-d', 'v1.0.0'])
    runGit(['tag', '-a', 'v1.0.0', '-m', 'Maintainer Desk v1.0.0'])
    runGit(['update-ref', 'refs/remotes/origin/main', 'HEAD'])

    const chromaticEvidence = path.join(evidenceDirectory, 'chromatic.md')
    rmSync(chromaticEvidence)
    const missingEvidence = runValidator('v1.0.0')
    expect(missingEvidence.status).toBe(1)
    expect(missingEvidence.stderr).toContain(
      'Stable 1.0 sign-off gate CHROMATIC links to missing evidence: ./acceptance-evidence/chromatic.md.',
    )

    writeFileSync(chromaticEvidence, 'Chromatic passed with synthetic fixture data.\n')
    const accepted = runValidator('v1.0.0')
    expect(accepted.status).toBe(0)
    expect(accepted.stdout).toContain('Stable 1.0 release gates are signed off.')
  })

  function prepareFixture({ version, tagName, releaseChecklist, acceptanceTestPlan }) {
    fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'maintainer-desk-tag-validation-'))
    const scriptsDirectory = path.join(fixtureRoot, 'scripts')
    const docsDirectory = path.join(fixtureRoot, 'docs')
    mkdirSync(scriptsDirectory)
    mkdirSync(docsDirectory)
    writeFileSync(
      path.join(fixtureRoot, 'package.json'),
      JSON.stringify({ name: 'release-fixture', type: 'module', version }),
    )
    if (releaseChecklist) {
      writeFileSync(path.join(docsDirectory, 'V1_RELEASE_CHECKLIST.md'), releaseChecklist)
    }
    if (acceptanceTestPlan) {
      writeFileSync(path.join(docsDirectory, 'V1_ACCEPTANCE_TEST_PLAN.md'), acceptanceTestPlan)
    }
    for (const scriptName of ['validate-release-tag.mjs', 'release-validation.mjs']) {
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
    runGit(['commit', '-m', 'test: release validator fixture'])
    runGit(['tag', '-a', tagName, '-m', `Maintainer Desk ${tagName}`])
    runGit(['update-ref', 'refs/remotes/origin/main', 'HEAD'])
  }

  function runGit(args) {
    execFileSync('git', args, { cwd: fixtureRoot, stdio: 'pipe' })
  }

  function runValidator(tagName, { clientId = 'Iv1.test', slug = 'maintainer-desk' } = {}) {
    return spawnSync(
      process.execPath,
      [path.join(fixtureRoot, 'scripts/validate-release-tag.mjs')],
      {
        cwd: fixtureRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_REF_NAME: tagName,
          MAINTAINER_DESK_GITHUB_APP_CLIENT_ID: clientId,
          MAINTAINER_DESK_GITHUB_APP_SLUG: slug,
        },
      },
    )
  }

  function createSignoffPlan(result) {
    const rows = REQUIRED_STABLE_V1_GATE_IDS.map(
      (id) =>
        `| ${id} | ${id} acceptance check | ${result} | [evidence](./acceptance-evidence/${id.toLowerCase()}.md) |`,
    )
    return [
      '# Acceptance plan',
      '',
      '## Sign-off',
      '',
      '| Gate ID | Gate | Result | Evidence |',
      '| ------- | ---- | ------ | -------- |',
      ...rows,
      '',
    ].join('\n')
  }
})
