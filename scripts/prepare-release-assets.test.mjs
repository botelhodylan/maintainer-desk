import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepareReleaseAssets } from './prepare-release-assets.mjs'

const platforms = [
  { directory: 'windows', platform: 'Windows', filename: 'Maintainer Desk.exe' },
  { directory: 'macos', platform: 'macOS', filename: 'Maintainer Desk.dmg' },
  { directory: 'linux', platform: 'Linux', filename: 'Maintainer Desk.AppImage' },
]

describe('release asset preparation', () => {
  let root
  let stagingDir
  let outputDir

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'maintainer-desk-release-assets-'))
    stagingDir = path.join(root, 'release-staging')
    outputDir = path.join(root, 'release-assets')
    for (const { directory } of platforms)
      mkdirSync(path.join(stagingDir, directory), { recursive: true })
    writePlatformInstallers()
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('copies exactly one installer per platform and writes download-ready checksums', () => {
    const checksums = prepareReleaseAssets({ stagingDir, outputDir })

    expect(readdirSync(outputDir).sort()).toEqual(
      [...platforms.map(({ filename }) => filename), 'SHA256SUMS.txt'].sort(),
    )
    expect(checksums).toHaveLength(3)

    const checksumLines = readFileSync(path.join(outputDir, 'SHA256SUMS.txt'), 'utf8')
      .trimEnd()
      .split('\n')
    expect(checksumLines).toHaveLength(3)
    for (const line of checksumLines) {
      const match = line.match(/^([a-f0-9]{64})\x20{2}(.+)$/)
      expect(match).not.toBeNull()
      const [, expectedHash, filename] = match
      expect(filename).not.toContain('release-assets/')
      const actualHash = createHash('sha256')
        .update(readFileSync(path.join(outputDir, filename)))
        .digest('hex')
      expect(expectedHash).toBe(actualHash)
    }
  })

  it('runs from the tagged release workflow working directory', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/prepare-release-assets.mjs')

    execFileSync(process.execPath, [scriptPath], { cwd: root })

    expect(readdirSync(outputDir).sort()).toEqual(
      [...platforms.map(({ filename }) => filename), 'SHA256SUMS.txt'].sort(),
    )
  })

  it.each(platforms)(
    'rejects a missing $platform installer before creating release assets',
    ({ directory, filename, platform }) => {
      rmSync(path.join(stagingDir, directory, filename))

      expect(() => prepareReleaseAssets({ stagingDir, outputDir })).toThrow(
        `Expected exactly one ${platform} ${path.extname(filename)} installer, found 0.`,
      )
      expect(() => readdirSync(outputDir)).toThrow()
    },
  )

  it.each(platforms)(
    'rejects duplicate $platform installers instead of publishing an incomplete matrix',
    ({ directory, filename, platform }) => {
      writeFileSync(
        path.join(stagingDir, directory, `duplicate${path.extname(filename)}`),
        'duplicate',
      )

      expect(() => prepareReleaseAssets({ stagingDir, outputDir })).toThrow(
        `Expected exactly one ${platform} ${path.extname(filename)} installer, found 2.`,
      )
      expect(() => readdirSync(outputDir)).toThrow()
    },
  )

  it('preserves and refuses to overwrite a non-empty output directory', () => {
    mkdirSync(outputDir)
    const existingFile = path.join(outputDir, 'keep.txt')
    writeFileSync(existingFile, 'existing output')

    expect(() => prepareReleaseAssets({ stagingDir, outputDir })).toThrow(
      `Release asset directory must be empty: ${outputDir}`,
    )
    expect(readFileSync(existingFile, 'utf8')).toBe('existing output')
  })

  function writePlatformInstallers() {
    for (const { directory, filename } of platforms) {
      writeFileSync(path.join(stagingDir, directory, filename), `installer:${directory}`)
    }
  }
})
