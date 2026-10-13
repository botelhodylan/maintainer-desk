import { describe, expect, it } from 'vitest'
import { getReleaseValidationErrors } from './release-validation.mjs'

describe('release tag validation', () => {
  it.each([
    ['v1.0.0', '1.0.0'],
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
        tagName: 'v1.0.0+build.01',
        packageVersion: '1.0.0+build.01',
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
})
