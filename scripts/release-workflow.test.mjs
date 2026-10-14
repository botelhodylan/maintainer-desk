import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const workflowPath = path.resolve(process.cwd(), '.github/workflows/release.yml')
const workflow = parse(readFileSync(workflowPath, 'utf8'))
const packageJson = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'))
const releaseProcess = readFileSync(path.resolve(process.cwd(), 'docs/RELEASE_PROCESS.md'), 'utf8')

describe('tagged release workflow', () => {
  it('documents and exposes a preflight before creating an immutable version tag', () => {
    expect(packageJson.scripts['release:preflight']).toBe('node scripts/preflight-release.mjs')
    expect(releaseProcess.indexOf('pnpm release:preflight')).toBeGreaterThanOrEqual(0)
    expect(releaseProcess.indexOf('pnpm release:preflight')).toBeLessThan(
      releaseProcess.indexOf('git tag -a v1.0.0'),
    )
    expect(releaseProcess).toContain('do not push a tag if preflight fails')
  })

  it('validates and packages the version tag before creating a release', () => {
    expect(workflow.on.push.tags).toEqual(['v*'])
    expect(workflow.jobs.package.needs).toBe('validate')
    expect(workflow.jobs.publish.needs).toBe('package')
    expect(workflow.jobs.publish.permissions.contents).toBe('write')
  })

  it('validates public GitHub App build settings before packaging a 1.0 release', () => {
    const validateStep = workflow.jobs.validate.steps.find(
      ({ name }) => name === 'Validate the version, annotated tag, and main ancestry',
    )

    expect(validateStep.env).toMatchObject({
      MAINTAINER_DESK_GITHUB_APP_CLIENT_ID: '${{ vars.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID }}',
      MAINTAINER_DESK_GITHUB_APP_SLUG: '${{ vars.MAINTAINER_DESK_GITHUB_APP_SLUG }}',
    })
  })

  it('creates a draft and marks prerelease tags before a human publishes them', () => {
    const createRelease = workflow.jobs.publish.steps.find(
      ({ name }) => name === 'Create draft release for maintainer review',
    )

    expect(createRelease).toBeDefined()
    expect(createRelease.run).toContain('flags=(--draft)')
    expect(createRelease.run).toContain('flags+=(--prerelease)')
    expect(createRelease.run).toContain('--verify-tag --generate-notes')
    expect(createRelease.run).toContain('${flags[@]}')
  })

  it('prepares release assets through the tested checksum helper', () => {
    const prepareAssets = workflow.jobs.publish.steps.find(
      ({ name }) => name === 'Prepare installer checksums',
    )

    expect(prepareAssets.run).toBe('node scripts/prepare-release-assets.mjs')
  })

  it('smoke-tests each packaged app before retaining release assets', () => {
    const steps = workflow.jobs.package.steps
    const buildIndex = steps.findIndex(({ name }) => name === 'Build installer')
    const windowsSmokeIndex = steps.findIndex(
      ({ name }) => name === 'Smoke-test the installed Windows package',
    )
    const macSmokeIndex = steps.findIndex(
      ({ name }) => name === 'Smoke-test the packaged macOS app',
    )
    const linuxSmokeIndex = steps.findIndex(({ name }) => name === 'Smoke-test the Linux AppImage')
    const retainIndex = steps.findIndex(({ name }) => name === 'Retain installer for publishing')

    expect(steps[windowsSmokeIndex]).toMatchObject({
      if: "matrix.platform == 'Windows'",
      run: 'node scripts/windows-installer-smoke.mjs',
    })
    expect(steps[macSmokeIndex]).toMatchObject({
      if: "matrix.platform == 'macOS'",
      run: 'node scripts/unix-package-smoke.mjs',
    })
    expect(steps[linuxSmokeIndex]).toMatchObject({
      if: "matrix.platform == 'Linux'",
      run: 'xvfb-run -a node scripts/unix-package-smoke.mjs',
    })
    expect(buildIndex).toBeLessThan(windowsSmokeIndex)
    expect(buildIndex).toBeLessThan(macSmokeIndex)
    expect(buildIndex).toBeLessThan(linuxSmokeIndex)
    expect(windowsSmokeIndex).toBeLessThan(retainIndex)
    expect(macSmokeIndex).toBeLessThan(retainIndex)
    expect(linuxSmokeIndex).toBeLessThan(retainIndex)
  })
})
