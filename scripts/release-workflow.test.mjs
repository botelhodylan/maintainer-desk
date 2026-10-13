import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const workflowPath = path.resolve(process.cwd(), '.github/workflows/release.yml')
const workflow = parse(readFileSync(workflowPath, 'utf8'))

describe('tagged release workflow', () => {
  it('validates and packages the version tag before creating a release', () => {
    expect(workflow.on.push.tags).toEqual(['v*'])
    expect(workflow.jobs.package.needs).toBe('validate')
    expect(workflow.jobs.publish.needs).toBe('package')
    expect(workflow.jobs.publish.permissions.contents).toBe('write')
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
})
