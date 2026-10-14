import { describe, expect, it } from 'vitest'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import {
  getBuilderArguments,
  getUpgradeSmokeOutputDirectory,
  nextUpgradeVersion,
} from './build-upgrade-smoke-package.mjs'

describe('upgrade smoke package builder', () => {
  it('derives a higher next-patch version for stable and prerelease package versions', () => {
    expect(nextUpgradeVersion('0.1.0')).toBe('0.1.1')
    expect(nextUpgradeVersion('1.0.0-rc.1')).toBe('1.0.0')
  })

  it('rejects invalid package versions and unsupported platforms', () => {
    expect(() => nextUpgradeVersion('not-semver')).toThrow('Invalid package version')
    expect(() => getBuilderArguments('Plan9', 'C:/temp/output', '0.1.1')).toThrow(
      'Unsupported platform',
    )
    expect(() => getBuilderArguments('Windows', 'C:/temp/output', 'next')).toThrow(
      'Invalid upgrade version',
    )
  })

  it('builds only the matching installable target without publishing', () => {
    const windowsArguments = getBuilderArguments('Windows', 'C:/temp/output with spaces', '0.1.1')
    expect(windowsArguments.slice(0, 4)).toEqual(['--win', 'nsis', '--publish', 'never'])
    expect(windowsArguments[4]).toBe(
      `--config.directories.output=${resolve('C:/temp/output with spaces')}`,
    )
    expect(windowsArguments[5]).toBe('--config.extraMetadata.version=0.1.1')
    expect(getBuilderArguments('macOS', '/tmp/output', '0.1.1').slice(0, 2)).toEqual([
      '--mac',
      'dmg',
    ])
    expect(getBuilderArguments('Linux', '/tmp/output', '0.1.1').slice(0, 2)).toEqual([
      '--linux',
      'AppImage',
    ])
  })

  it('places upgrade smoke artifacts under the temporary runner folder', () => {
    const runnerTemp = join(tmpdir(), 'runner-temp')
    expect(getUpgradeSmokeOutputDirectory(runnerTemp)).toBe(
      join(runnerTemp, 'maintainer-desk-upgrade-smoke'),
    )
  })
})
