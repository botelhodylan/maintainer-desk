import { describe, expect, it } from 'vitest'
import { auditWorkflowYaml } from './workflowAudit'
import type { Repository } from './types'

const repository: Repository = {
  id: '456',
  name: 'sample',
  owner: 'owner',
  description: null,
  private: true,
  defaultBranch: 'main',
  htmlUrl: 'https://github.com/owner/sample',
  updatedAt: '2026-10-10T12:00:00.000Z',
}

describe('GitHub Actions workflow audit', () => {
  it('finds risky permissions, mutable actions, untrusted checkout, and shell interpolation', () => {
    const headSha = '$' + '{{ github.event.pull_request.head.sha }}'
    const pullTitle = '$' + '{{ github.event.pull_request.title }}'
    const source = [
      'name: private-workflow-marker',
      'on:',
      '  pull_request_target:',
      'permissions: write-all',
      'jobs:',
      '  audit:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '        with:',
      '          ref: ' + headSha,
      '      - run: echo "' + pullTitle + '"',
      '      - run: echo private-comment-marker',
    ].join('\n')

    const findings = auditWorkflowYaml(
      repository,
      '.github/workflows/check.yml',
      source,
      '2026-10-12T00:00:00.000Z',
    )
    const titles = findings.map((item) => item.title)
    expect(titles).toContain('Workflow grants write access to every permission')
    expect(titles).toContain('Pin GitHub Actions to full commit SHAs')
    expect(titles).toContain('Privileged workflow checks out pull request code')
    expect(titles).toContain('Untrusted event text is interpolated into a shell command')
    expect(titles).not.toContain('Review the permissions of this pull_request_target workflow')
    expect(JSON.stringify(findings)).not.toContain('private-workflow-marker')
    expect(JSON.stringify(findings)).not.toContain('private-comment-marker')
    expect(JSON.stringify(findings)).not.toContain('github.event.pull_request')
    expect(findings.every((item) => item.sourceUrl?.endsWith('/.github/workflows/check.yml'))).toBe(
      true,
    )
  })

  it('accepts full commit pins and local actions in a regular pull_request workflow', () => {
    const sha = '0123456789abcdef0123456789abcdef01234567'
    const source = [
      'on: pull_request',
      'jobs:',
      '  test:',
      '    steps:',
      '      - uses: actions/checkout@' + sha,
      '      - uses: ./actions/local-check',
      '      - run: npm test',
    ].join('\n')

    expect(
      auditWorkflowYaml(
        repository,
        '.github/workflows/test.yaml',
        source,
        '2026-10-12T00:00:00.000Z',
      ),
    ).toEqual([])
  })

  it('reports invalid YAML without retaining parser details or source text', () => {
    const source = 'jobs: [private-parser-marker'
    const findings = auditWorkflowYaml(
      repository,
      '.github/workflows/broken.yml',
      source,
      '2026-10-12T00:00:00.000Z',
    )

    expect(findings).toHaveLength(1)
    expect(findings[0].title).toBe('A workflow file could not be analyzed')
    expect(findings[0].coverageIssue).toBe('limited')
    expect(JSON.stringify(findings)).not.toContain('private-parser-marker')
  })
})
