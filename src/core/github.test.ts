import { describe, expect, it, vi } from 'vitest'
import { createRemediationPullRequest, scanRepository, type GitHubClient } from './github'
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

function fakeClient(overrides: Record<string, unknown> = {}): GitHubClient {
  const methods = {
    repos: {
      getContent: vi.fn().mockResolvedValue({ data: [{ name: 'README.md', type: 'file' }] }),
    },
    actions: {
      listWorkflowRunsForRepo: vi.fn().mockResolvedValue({ data: { workflow_runs: [] } }),
    },
    checks: { listForRef: vi.fn().mockResolvedValue({ data: { check_runs: [] } }) },
    dependabot: { listAlertsForRepo: vi.fn().mockResolvedValue({ data: [] }) },
    issues: {
      listForRepo: vi.fn().mockResolvedValue({ data: [] }),
      listComments: vi.fn().mockResolvedValue({ data: [] }),
    },
    git: {
      getRef: vi.fn().mockResolvedValue({ data: { object: { sha: 'base-sha' } } }),
      createRef: vi.fn().mockResolvedValue({}),
    },
    pulls: {
      list: vi.fn().mockResolvedValue({ data: [] }),
      create: vi
        .fn()
        .mockResolvedValue({ data: { html_url: 'https://github.com/owner/sample/pull/7' } }),
    },
  }
  return { rest: { ...methods, ...overrides } } as unknown as GitHubClient
}

describe('read-only repository scan', () => {
  it('surfaces an old issue thread without retaining comment text', async () => {
    const client = fakeClient()
    const issues = client.rest.issues as unknown as {
      listForRepo: ReturnType<typeof vi.fn>
      listComments: ReturnType<typeof vi.fn>
    }
    issues.listForRepo.mockResolvedValue({
      data: [
        {
          number: 19,
          title: 'Private project question',
          body: 'Never retain this issue body',
          html_url: 'https://github.com/owner/sample/issues/19',
          updated_at: '2026-10-01T00:00:00.000Z',
          user: { login: 'contributor' },
        },
      ],
    })
    issues.listComments.mockResolvedValue({
      data: [
        {
          body: 'Sensitive comment that must not be copied into findings',
          updated_at: '2026-10-01T00:00:00.000Z',
          user: { login: 'contributor' },
        },
      ],
    })

    const findings = await scanRepository(
      client,
      repository,
      'maintainer',
      new Date('2026-10-12T00:00:00.000Z'),
    )
    const issueFinding = findings.find((finding) => finding.category === 'issues')
    expect(issueFinding?.title).toContain('#19')
    expect(JSON.stringify(issueFinding)).not.toContain('Sensitive comment')
    expect(JSON.stringify(issueFinding)).not.toContain('Never retain')
  })

  it('marks a permission-limited scan area unavailable instead of healthy', async () => {
    const client = fakeClient()
    const actions = client.rest.actions as unknown as {
      listWorkflowRunsForRepo: ReturnType<typeof vi.fn>
    }
    actions.listWorkflowRunsForRepo.mockRejectedValue(
      Object.assign(new Error('forbidden'), { status: 403 }),
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const workflowFinding = findings.find((finding) => finding.category === 'workflows')
    expect(workflowFinding?.severity).toBe('info')
    expect(workflowFinding?.title).toContain('could not be read')
    expect(workflowFinding?.summary).toContain('Actions read access')
  })

  it('surfaces open Dependabot and Renovate update pull requests', async () => {
    const client = fakeClient()
    const pulls = client.rest.pulls as unknown as { list: ReturnType<typeof vi.fn> }
    pulls.list.mockResolvedValue({
      data: [
        {
          number: 7,
          title: 'Bump vite from 8.0 to 8.1',
          html_url: 'https://github.com/owner/sample/pull/7',
          updated_at: '2026-10-11T12:00:00.000Z',
          head: { ref: 'dependabot/npm_and_yarn/vite-8.1.0' },
        },
        {
          number: 8,
          title: 'Fix a feature',
          html_url: 'https://github.com/owner/sample/pull/8',
          updated_at: '2026-10-11T12:00:00.000Z',
          head: { ref: 'feature/my-change' },
        },
      ],
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const dependencyFinding = findings.find((finding) => finding.category === 'dependencies')
    expect(dependencyFinding?.sourceUrl).toBe('https://github.com/owner/sample/pull/7')
    expect(
      findings.some((finding) => finding.sourceUrl === 'https://github.com/owner/sample/pull/8'),
    ).toBe(false)
  })

  it('audits workflow YAML locally and stores only derived security findings', async () => {
    const client = fakeClient()
    const source = [
      'name: private-workflow-marker',
      'on: pull_request_target',
      'permissions: write-all',
    ].join('\n')
    const encodedContent = Buffer.from(source, 'utf8').toString('base64')
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
    }
    repos.getContent.mockImplementation(({ path }: { path: string }) => {
      if (path === '')
        return Promise.resolve({
          data: [
            { name: 'README.md', type: 'file' },
            { name: '.github', type: 'dir' },
          ],
        })
      if (path === '.github/workflows')
        return Promise.resolve({ data: [{ name: 'ci.yml', type: 'file' }] })
      return Promise.resolve({
        data: { type: 'file', encoding: 'base64', content: encodedContent },
      })
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const workflowFinding = findings.find(
      (finding) => finding.title === 'Workflow grants write access to every permission',
    )

    expect(workflowFinding?.category).toBe('security')
    expect(workflowFinding?.sourceUrl).toBe(
      'https://github.com/owner/sample/blob/main/.github/workflows/ci.yml',
    )
    expect(JSON.stringify(findings)).not.toContain('private-workflow-marker')
    expect(repos.getContent).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'owner',
        repo: 'sample',
        path: '.github/workflows/ci.yml',
        ref: 'main',
      }),
    )
  })

  it('marks workflow analysis unavailable when Contents access is denied', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
    }
    repos.getContent.mockImplementation(({ path }: { path: string }) => {
      if (path === '') return Promise.resolve({ data: [{ name: '.github', type: 'dir' }] })
      return Promise.reject(Object.assign(new Error('forbidden'), { status: 403 }))
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const workflowFinding = findings.find(
      (finding) => finding.title === 'Workflow definitions could not be reviewed',
    )

    expect(workflowFinding?.severity).toBe('info')
    expect(workflowFinding?.summary).toContain('could not be read')
  })
})

describe('reviewed pull request creation', () => {
  const fixFinding = {
    id: 'fix',
    repositoryId: repository.id,
    repositoryName: 'owner/sample',
    category: 'documentation' as const,
    severity: 'low' as const,
    title: 'Add CONTRIBUTING.md',
    summary: 'Missing guide',
    observedAt: '2026-10-12T00:00:00.000Z',
    rationale: 'No guide found',
    recommendedAction: 'Review a guide',
    confidence: 'high' as const,
    evidence: [],
    fixPreview: {
      filePath: 'CONTRIBUTING.md',
      before: '',
      after:
        '# Contributing\n\n## Set up the project\n\n1. Install the documented prerequisites.\n2. Install dependencies with the project package manager.\n3. Run the documented checks before opening a pull request.\n\n## Before submitting\n\n- Describe the change and how you verified it.\n- Link related issues when possible.\n',
      explanation: 'Starter',
    },
  }

  it('creates a new branch and opens a PR for the exact preview file', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
      createOrUpdateFileContents: ReturnType<typeof vi.fn>
    }
    repos.getContent.mockRejectedValueOnce(Object.assign(new Error('missing'), { status: 404 }))
    repos.createOrUpdateFileContents = vi.fn().mockResolvedValue({})
    const result = await createRemediationPullRequest(client, repository, fixFinding)
    expect(result.ok).toBe(true)
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'CONTRIBUTING.md',
        branch: expect.stringMatching(/^maintainer-desk\//),
      }),
    )
    expect(
      (client.rest.pulls as unknown as { create: ReturnType<typeof vi.fn> }).create,
    ).toHaveBeenCalledWith(expect.objectContaining({ base: 'main' }))
  })

  it('refuses to overwrite a file that appeared since the preview', async () => {
    const client = fakeClient()
    const result = await createRemediationPullRequest(client, repository, fixFinding)
    expect(result).toEqual({
      ok: false,
      error: 'CONTRIBUTING.md now exists. Scan again before creating a pull request.',
    })
    expect(
      (client.rest.git as unknown as { createRef: ReturnType<typeof vi.fn> }).createRef,
    ).not.toHaveBeenCalled()
  })
})
