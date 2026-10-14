import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  getReleaseValidationErrors,
  getStableV1ActionRunEvidenceLinks,
  getStableV1SignoffErrors,
  REQUIRED_STABLE_V1_GATE_IDS,
  verifyStableV1ActionRunEvidence,
} from './release-validation.mjs'

describe('release tag validation', () => {
  const appReleaseConfig = {
    githubAppClientId: 'Iv1.example',
    githubAppSlug: 'maintainer-desk',
  }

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
        ...(packageVersion.startsWith('1.0.0-') ? appReleaseConfig : {}),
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
      ...appReleaseConfig,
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
      ...appReleaseConfig,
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
        ...appReleaseConfig,
        releaseChecklist: '- [x] All gates passed.\n',
        acceptanceTestPlan,
      }),
    ).toEqual([])
  })

  it('requires Actions evidence links to belong to Maintainer Desk', () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[evidence](https://github.com/another/project/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )

    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0',
        packageVersion: '1.0.0',
        tagObjectType: 'tag',
        reachableFromMain: true,
        ...appReleaseConfig,
        releaseChecklist: '- [x] All gates passed.\n',
        acceptanceTestPlan,
        evidencePathExists: () => true,
      }),
    ).toContain('Stable 1.0 sign-off gate CHROMATIC needs a linked evidence record.')
  })

  it('verifies each Actions evidence run is successful on the exact main release commit', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[merged-main run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'completed',
          conclusion: 'success',
          head_branch: 'main',
          head_sha: 'release-sha',
        }),
        { status: 200 },
      ),
    )

    await expect(
      verifyStableV1ActionRunEvidence({
        packageVersion: '1.0.0',
        acceptanceTestPlan,
        releaseCommitSha: 'release-sha',
        authorizationToken: 'test-token',
        fetcher,
      }),
    ).resolves.toEqual([])
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.github.com/repos/botelhodylan/maintainer-desk/actions/runs/12345',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        redirect: 'error',
      }),
    )
  })

  it('fails closed when an Actions evidence run did not succeed', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[failed run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'completed',
          conclusion: 'failure',
          head_branch: 'main',
          head_sha: 'release-sha',
        }),
        { status: 200 },
      ),
    )

    await expect(
      verifyStableV1ActionRunEvidence({
        packageVersion: '1.0.0',
        acceptanceTestPlan,
        releaseCommitSha: 'release-sha',
        fetcher,
      }),
    ).resolves.toContain(
      'Stable 1.0 sign-off evidence for gate CHROMATIC must point to a completed successful Actions run.',
    )
  })

  it('fails closed when an Actions evidence run is not for the release commit', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[older run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'completed',
          conclusion: 'success',
          head_branch: 'main',
          head_sha: 'older-sha',
        }),
        { status: 200 },
      ),
    )

    await expect(
      verifyStableV1ActionRunEvidence({
        packageVersion: '1.0.0',
        acceptanceTestPlan,
        releaseCommitSha: 'release-sha',
        isReleaseAncestor: vi.fn().mockResolvedValue(false),
        fetcher,
      }),
    ).resolves.toContain(
      'Stable 1.0 sign-off evidence for gate CHROMATIC must come from a successful main-branch run at the release commit or an ancestor.',
    )
  })

  it('accepts successful main-branch evidence from an ancestor release commit', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[earlier main run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const isReleaseAncestor = vi.fn().mockResolvedValue(true)
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'completed',
          conclusion: 'success',
          head_branch: 'main',
          head_sha: 'ancestor-sha',
        }),
        { status: 200 },
      ),
    )

    await expect(
      verifyStableV1ActionRunEvidence({
        packageVersion: '1.0.0',
        acceptanceTestPlan,
        releaseCommitSha: 'release-sha',
        isReleaseAncestor,
        fetcher,
      }),
    ).resolves.toEqual([])
    expect(isReleaseAncestor).toHaveBeenCalledWith('ancestor-sha', 'release-sha')
  })

  it('fails closed when GitHub cannot verify an Actions evidence run', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[unavailable run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'private response details' }), { status: 404 }),
      )

    const errors = await verifyStableV1ActionRunEvidence({
      packageVersion: '1.0.0',
      acceptanceTestPlan,
      releaseCommitSha: 'release-sha',
      fetcher,
    })

    expect(errors).toContain(
      'Stable 1.0 sign-off evidence for gate CHROMATIC could not be verified through the GitHub Actions API.',
    )
    expect(JSON.stringify(errors)).not.toContain('private response details')
  })

  it('does not fetch Actions run evidence for prerelease candidates', async () => {
    const acceptanceTestPlan = createSignoffPlan((id) =>
      id === 'CHROMATIC'
        ? '[candidate run](https://github.com/botelhodylan/maintainer-desk/actions/runs/12345)'
        : `[evidence](./acceptance-evidence/${id.toLowerCase()}.md)`,
    )
    const fetcher = vi.fn()

    await expect(
      verifyStableV1ActionRunEvidence({
        packageVersion: '1.0.0-rc.1',
        acceptanceTestPlan,
        releaseCommitSha: 'release-sha',
        fetcher,
      }),
    ).resolves.toEqual([])
    expect(
      getStableV1ActionRunEvidenceLinks({
        packageVersion: '1.0.0-rc.1',
        acceptanceTestPlan,
      }),
    ).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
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
        ...appReleaseConfig,
        releaseChecklist: '- [x] All gates passed.\n',
        acceptanceTestPlan,
        evidencePathExists: () => true,
      }),
    ).toContain('Stable 1.0 sign-off gate CHROMATIC must have Result "Pass".')
  })

  it('allows a prerelease with valid App configuration without requiring stable sign-off', () => {
    expect(
      getReleaseValidationErrors({
        tagName: 'v1.0.0-rc.1',
        packageVersion: '1.0.0-rc.1',
        tagObjectType: 'tag',
        reachableFromMain: true,
        ...appReleaseConfig,
      }),
    ).toEqual([])
  })

  it('requires valid GitHub App build settings for 1.0 RC releases', () => {
    const missing = getReleaseValidationErrors({
      tagName: 'v1.0.0-rc.1',
      packageVersion: '1.0.0-rc.1',
      tagObjectType: 'tag',
      reachableFromMain: true,
    })
    const invalidSlug = getReleaseValidationErrors({
      tagName: 'v1.0.0-rc.1',
      packageVersion: '1.0.0-rc.1',
      tagObjectType: 'tag',
      reachableFromMain: true,
      ...appReleaseConfig,
      githubAppSlug: 'not/a/slug',
    })

    expect(missing).toContain(
      'A 1.0.0 RC or stable release requires a non-empty MAINTAINER_DESK_GITHUB_APP_CLIENT_ID.',
    )
    expect(missing).toContain(
      'A 1.0.0 RC or stable release requires MAINTAINER_DESK_GITHUB_APP_SLUG with 1-100 letters, digits, or hyphens.',
    )
    expect(invalidSlug).toContain(
      'A 1.0.0 RC or stable release requires MAINTAINER_DESK_GITHUB_APP_SLUG with 1-100 letters, digits, or hyphens.',
    )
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
