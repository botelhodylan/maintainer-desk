import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  getReleaseValidationErrors,
  getStableV1SignoffErrors,
  REQUIRED_STABLE_V1_GATE_IDS,
} from './release-validation.mjs'

describe('release tag validation', () => {
  it.each([
    ['v0.1.0', '0.1.0'],
    ['v1.0.0-rc.1', '1.0.0-rc.1'],
  ])('accepts an annotated main tag %s for version %s', (tagName, packageVersion) => {
    expect(
      getReleaseValidationErrors({
        tagName,
        packageVersion,
        tagObjectType: 'tag',
        reachableFromMain: true,
      }),
    ).toEqual([])
  })

  it('rejects a tag that does not match the package version', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.1',
        packageVersion: '1.0.0',
        tagObjectType: 'tag',
        reachableFromMain: true,
      }),
    ).toContain('Tag v1.0.1 does not match package.json version v1.0.0.')
  })

  it.each(['1.0', '1.0.0-beta.01', '1.0.0+build..1', 'v1.0.0', 'not-a-version'])(
    'rejects invalid package.json SemVer %s even when the tag matches it',
    (packageVersion) => {
      expect(
        getReleaseValidationErrors({
          tagName: `v${packageVersion}`,
          packageVersion,
          tagObjectType: 'tag',
          reachableFromMain: true,
        }),
      ).toContain(`package.json version "${packageVersion}" must be valid SemVer.`)
    },
  )

  it('accepts valid build metadata without importing project dependencies', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v0.1.0+build.01',
        packageVersion: '0.1.0+build.01',
        tagObjectType: 'tag',
        reachableFromMain: true,
      }),
    ).toEqual([])
  })

  it('rejects lightweight tags', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0',
        packageVersion: '1.0.0',
        tagObjectType: 'commit',
        reachableFromMain: true,
      }),
    ).toContain('Tag v1.0.0 must be annotated; lightweight tags are not accepted.')
  })

  it('rejects a tag that is not reachable from main', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0',
        packageVersion: '1.0.0',
        tagObjectType: 'tag',
        reachableFromMain: false,
      }),
    ).toContain('Tag v1.0.0 must point to a commit reachable from main.')
  })

  it('requires completed 1.0 checklist items and evidence for every stable gate', () => {
    const releaseChecklist = '# Checklist\n\n- [x] Automated quality checks passed.\n'
    const acceptanceTestPlan = createSignoffPlan()
    const validSignoff = getReleaseValidationErrors({
      tagName: 'v1.0.0',
      packageVersion: '1.0.0',
      tagObjectType: 'tag',
      reachableFromMain: true,
      releaseChecklist,
      acceptanceTestPlan,
      evidencePathExists: () => true,
    })
    expect(validSignoff).toEqual([])

    const pendingSignoff = getReleaseValidationErrors({
      tagName: 'v1.0.0',
      packageVersion: '1.0.0',
      tagObjectType: 'tag',
      reachableFromMain: true,
      releaseChecklist: releaseChecklist.replace('[x]', '[ ]'),
      acceptanceTestPlan: acceptanceTestPlan.replace(
        /^\| CHROMATIC \|.*$/m,
        '| CHROMATIC | Chromatic run and visual review | Pending | |',
      ),
      evidencePathExists: () => true,
    })

    expect(pendingSignoff).toContain(
      'Stable 1.0 release checklist item is incomplete: Automated quality checks passed.',
    )
    expect(pendingSignoff).toContain('Stable 1.0 sign-off gate CHROMATIC must have Result "Pass".')
    expect(pendingSignoff).toContain(
      'Stable 1.0 sign-off gate CHROMATIC needs a linked evidence record.',
    )
  })

  it('accepts immutable GitHub Actions run links as sign-off evidence', () => {
    const acceptanceTestPlan = createSignoffPlan(
      () => '[workflow run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)',
    )
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0',
        packageVersion: '1.0.0',
        tagObjectType: 'tag',
        reachableFromMain: true,
        releaseChecklist: '- [x] All gates passed.\n',
        acceptanceTestPlan,
      }),
    ).toEqual([])
  })

  it('rejects noncanonical Passed wording in the stable sign-off result', () => {
    const acceptanceTestPlan = createSignoffPlan().replace(
      /^\| CHROMATIC \|.*$/m,
      '| CHROMATIC | Chromatic run and visual review | Passed | [evidence](./acceptance-evidence/chromatic.md) |',
    )

    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0',
        packageVersion: '1.0.0',
        tagObjectType: 'tag',
        reachableFromMain: true,
        releaseChecklist: '- [x] All gates passed.\n',
        acceptanceTestPlan,
        evidencePathExists: () => true,
      }),
    ).toContain('Stable 1.0 sign-off gate CHROMATIC must have Result "Pass".')
  })

  it('does not require stable launch sign-off for prerelease candidates', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0-rc.1',
        packageVersion: '1.0.0-rc.1',
        tagObjectType: 'tag',
        reachableFromMain: true,
      }),
    ).toEqual([])
  })

  it('keeps the acceptance-plan gate IDs aligned with the stable release validator', () => {
    const acceptanceTestPlan = readFileSync(
      path.resolve(process.cwd(), 'docs/V1_ACCEPTANCE_TEST_PLAN.md'),
      'utf8',
    )
    const signoffSection = acceptanceTestPlan.split(/^##\s+Sign-off\s*$/im)[1]
    const documentedGateIds = [...signoffSection.matchAll(/^\|\s*([A-Z][A-Z_]+)\s*\|/gm)].map(
      ([, id]) => id,
    )

    expect(documentedGateIds.sort()).toEqual([...REQUIRED_STABLE_V1_GATE_IDS].sort())
  })

  it('keeps the documented Chromatic evidence compatible with stable sign-off validation', () => {
    const acceptanceTestPlan = readFileSync(
      path.resolve(process.cwd(), 'docs/V1_ACCEPTANCE_TEST_PLAN.md'),
      'utf8',
    )
    const errors = getStableV1SignoffErrors({
      packageVersion: '1.0.0',
      releaseChecklist: '- [x] Automated quality checks passed.\n',
      acceptanceTestPlan,
      evidencePathExists: () => true,
    })

    expect(errors).not.toContain(
      'Stable 1.0 sign-off gate CHROMATIC needs a linked evidence record.',
    )
  })

  function createSignoffPlan(
    linkForGate = (id) => `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
  ) {
    const rows = REQUIRED_STABLE_V1_GATE_IDS.map(
      (id) => `| ${id} | ${id} acceptance check | Pass | ${linkForGate(id)} |`,
    )
    return [
      '## Sign-off',
      '',
      '| Gate ID | Gate | Result | Evidence |',
      '| ------- | ---- | ------ | -------- |',
      ...rows,
      '',
    ].join('\n')
  }
})
