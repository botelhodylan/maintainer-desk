import { describe, expect, it, vi } from 'vitest'
import {
  createRemediationPullRequest,
  getAccount,
  isRateLimitFailure,
  scanRepository,
  verifyAuthenticatedAccount,
  type GitHubClient,
} from './github'
import { createDependabotConfig, detectDependabotEcosystems } from './dependabotConfig'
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
    users: {
      getAuthenticated: vi.fn().mockResolvedValue({
        data: { login: 'maintainer', avatar_url: 'https://avatars.githubusercontent.com/u/1' },
      }),
    },
    repos: {
      getContent: vi.fn().mockResolvedValue({ data: [{ name: 'README.md', type: 'file' }] }),
    },
    actions: {
      listWorkflowRunsForRepo: vi.fn().mockResolvedValue({ data: { workflow_runs: [] } }),
    },
    checks: { listForRef: vi.fn().mockResolvedValue({ data: { check_runs: [] } }) },
    dependabot: { listAlertsForRepo: vi.fn().mockResolvedValue({ data: [] }) },
    codeScanning: { listAlertsForRepo: vi.fn().mockResolvedValue({ data: [] }) },
    secretScanning: { listAlertsForRepo: vi.fn().mockResolvedValue({ data: [] }) },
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
  it('does not read npm lockfile contents or contact a registry while checks are off', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
    }
    repos.getContent.mockResolvedValue({
      data: [
        { name: 'package.json', type: 'file' },
        { name: 'pnpm-lock.yaml', type: 'file' },
      ],
    })
    const registryFetch = vi.fn()

    const findings = await scanRepository(client, repository, 'maintainer', new Date(), {
      registryFetch,
    })

    expect(repos.getContent).toHaveBeenCalledTimes(1)
    expect(repos.getContent).not.toHaveBeenCalledWith(
      expect.objectContaining({ path: 'pnpm-lock.yaml' }),
    )
    expect(registryFetch).not.toHaveBeenCalled()
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-dependency-registry-opt-in',
        title: 'Public registry checks are off',
      }),
    )
  })

  it('reads supported lockfiles from GitHub and uses the injected fixed-registry comparison', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
    }
    const lockfile = `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      sample-package:\n        specifier: ^1.0.0\n        version: 1.0.0\npackages:\n  sample-package@1.0.0:\n    resolution: {integrity: sha512-example}\n`
    repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      if (!path)
        return {
          data: [
            { name: 'package.json', type: 'file' },
            { name: 'pnpm-lock.yaml', type: 'file' },
          ],
        }
      if (path === 'pnpm-lock.yaml')
        return {
          data: {
            content: Buffer.from(lockfile, 'utf8').toString('base64'),
            encoding: 'base64',
          },
        }
      return { data: [] }
    })
    const registryFetch = vi.fn(async (input: string | URL) => {
      expect(String(input)).toBe('https://registry.npmjs.org/sample-package')
      return new Response(JSON.stringify({ 'dist-tags': { latest: '2.0.0' } }), { status: 200 })
    })

    const findings = await scanRepository(client, repository, 'maintainer', new Date(), {
      registryChecksEnabled: true,
      registryFetch,
    })

    expect(repos.getContent).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'sample',
      path: 'pnpm-lock.yaml',
      ref: 'main',
    })
    expect(registryFetch).toHaveBeenCalledOnce()
    expect(String(registryFetch.mock.calls[0][0])).toBe('https://registry.npmjs.org/sample-package')
    expect(findings).toContainEqual(
      expect.objectContaining({
        title: 'npm package sample-package has a newer version',
        summary: expect.stringContaining('1.0.0'),
      }),
    )
  })

  it('verifies remembered credentials without swallowing GitHub failures', async () => {
    const client = fakeClient()
    const users = client.rest.users as unknown as {
      getAuthenticated: ReturnType<typeof vi.fn>
    }
    await expect(verifyAuthenticatedAccount(client)).resolves.toEqual({
      login: 'maintainer',
      avatarUrl: 'https://avatars.githubusercontent.com/u/1',
    })

    const networkError = new Error('GitHub request failed')
    users.getAuthenticated.mockRejectedValueOnce(networkError)
    await expect(verifyAuthenticatedAccount(client)).rejects.toBe(networkError)
    users.getAuthenticated.mockRejectedValueOnce(networkError)
    await expect(getAccount(client)).resolves.toBeNull()
  })

  it('recognizes primary and secondary GitHub rate-limit responses', () => {
    expect(
      isRateLimitFailure({
        status: 403,
        response: { headers: { 'x-ratelimit-remaining': '0' } },
      }),
    ).toBe(true)
    expect(
      isRateLimitFailure({
        status: 403,
        message: 'You have exceeded a secondary rate limit.',
      }),
    ).toBe(true)
    expect(isRateLimitFailure({ status: 429, message: 'Too many requests' })).toBe(true)
    expect(
      isRateLimitFailure({ status: 403, message: 'Resource not accessible by integration' }),
    ).toBe(false)
  })

  it('paginates check runs and keeps later pages on the resolved commit', async () => {
    const client = fakeClient()
    const checks = client.rest.checks as unknown as { listForRef: ReturnType<typeof vi.fn> }
    const passingRuns = Array.from({ length: 100 }, (_, index) => ({
      name: `Passing check ${index + 1}`,
      conclusion: 'success',
      head_sha: 'resolved-head-sha',
      html_url: `https://github.com/owner/sample/runs/${index + 1}`,
    }))
    checks.listForRef.mockImplementation(async ({ page }: { page: number }) =>
      page === 1
        ? { data: { total_count: 101, check_runs: passingRuns } }
        : {
            data: {
              total_count: 101,
              check_runs: [
                {
                  name: 'Second-page failure',
                  conclusion: 'failure',
                  head_sha: 'resolved-head-sha',
                  html_url: 'https://github.com/owner/sample/runs/101',
                },
              ],
            },
          },
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const checkFinding = findings.find((finding) => finding.id === '456-checks-main')

    expect(checkFinding).toEqual(
      expect.objectContaining({
        title: '1 check failed on main',
        evidence: [
          expect.objectContaining({
            label: 'Second-page failure',
            sourceUrl: 'https://github.com/owner/sample/runs/101',
          }),
        ],
      }),
    )
    expect(checks.listForRef).toHaveBeenNthCalledWith(1, {
      owner: 'owner',
      repo: 'sample',
      ref: 'main',
      per_page: 100,
      page: 1,
    })
    expect(checks.listForRef).toHaveBeenNthCalledWith(2, {
      owner: 'owner',
      repo: 'sample',
      ref: 'resolved-head-sha',
      per_page: 100,
      page: 2,
    })
  })

  it('marks check-run coverage limited when more than the bounded scan window exists', async () => {
    const client = fakeClient()
    const checks = client.rest.checks as unknown as { listForRef: ReturnType<typeof vi.fn> }
    checks.listForRef.mockImplementation(async () => ({
      data: {
        total_count: 501,
        check_runs: Array.from({ length: 100 }, (_, index) => ({
          name: `Passing check ${index + 1}`,
          conclusion: 'success',
          head_sha: 'resolved-head-sha',
        })),
      },
    }))

    const findings = await scanRepository(client, repository, 'maintainer')
    const limitedFinding = findings.find((finding) => finding.id === '456-checks-limited')

    expect(checks.listForRef).toHaveBeenCalledTimes(5)
    expect(limitedFinding).toEqual(
      expect.objectContaining({
        category: 'quality',
        coverageIssue: 'limited',
        title: 'Check-run coverage is limited',
      }),
    )
  })

  it('keeps check failures found before a later page becomes unavailable', async () => {
    const client = fakeClient()
    const checks = client.rest.checks as unknown as { listForRef: ReturnType<typeof vi.fn> }
    checks.listForRef
      .mockResolvedValueOnce({
        data: {
          total_count: 101,
          check_runs: [
            {
              name: 'First-page failure',
              conclusion: 'failure',
              head_sha: 'resolved-head-sha',
              html_url: 'https://github.com/owner/sample/runs/1',
            },
            ...Array.from({ length: 99 }, (_, index) => ({
              name: `Passing check ${index + 1}`,
              conclusion: 'success',
              head_sha: 'resolved-head-sha',
            })),
          ],
        },
      })
      .mockRejectedValueOnce({ status: 403 })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-checks-main',
        evidence: [expect.objectContaining({ label: 'First-page failure' })],
      }),
    )
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-quality-unavailable',
        coverageIssue: 'unavailable',
      }),
    )
  })

  it('reports the latest unsuccessful completed run for each workflow independently', async () => {
    const client = fakeClient()
    const actions = client.rest.actions as unknown as {
      listWorkflowRunsForRepo: ReturnType<typeof vi.fn>
    }
    const makeRun = (run: {
      id: number
      workflowId: number
      name: string
      runNumber: number
      createdAt: string
      status?: string
      conclusion?: string | null
    }) => ({
      id: run.id,
      workflow_id: run.workflowId,
      name: run.name,
      run_number: run.runNumber,
      created_at: run.createdAt,
      updated_at: run.createdAt,
      status: run.status ?? 'completed',
      conclusion: run.conclusion ?? 'failure',
      event: 'push',
      head_branch: 'main',
      head_sha: `0123456789abcdef${run.id}`,
      html_url: `https://github.com/owner/sample/actions/runs/${run.id}`,
    })
    actions.listWorkflowRunsForRepo.mockResolvedValue({
      data: {
        workflow_runs: [
          makeRun({
            id: 11,
            workflowId: 101,
            name: 'Build',
            runNumber: 6,
            createdAt: '2026-10-12T12:00:00.000Z',
          }),
          makeRun({
            id: 10,
            workflowId: 101,
            name: 'Build',
            runNumber: 5,
            createdAt: '2026-10-11T12:00:00.000Z',
          }),
          makeRun({
            id: 9,
            workflowId: 101,
            name: 'Build',
            runNumber: 4,
            createdAt: '2026-10-10T12:00:00.000Z',
          }),
          makeRun({
            id: 21,
            workflowId: 202,
            name: 'Docs',
            runNumber: 3,
            createdAt: '2026-10-12T11:00:00.000Z',
          }),
          makeRun({
            id: 20,
            workflowId: 202,
            name: 'Docs',
            runNumber: 2,
            createdAt: '2026-10-11T11:00:00.000Z',
            conclusion: 'success',
          }),
          makeRun({
            id: 31,
            workflowId: 303,
            name: 'Release',
            runNumber: 2,
            createdAt: '2026-10-12T10:00:00.000Z',
            conclusion: 'success',
          }),
          makeRun({
            id: 30,
            workflowId: 303,
            name: 'Release',
            runNumber: 1,
            createdAt: '2026-10-11T10:00:00.000Z',
          }),
          makeRun({
            id: 41,
            workflowId: 404,
            name: 'Deploy',
            runNumber: 2,
            createdAt: '2026-10-12T09:00:00.000Z',
            status: 'in_progress',
            conclusion: null,
          }),
          makeRun({
            id: 40,
            workflowId: 404,
            name: 'Deploy',
            runNumber: 1,
            createdAt: '2026-10-11T09:00:00.000Z',
          }),
          makeRun({
            id: 51,
            workflowId: 505,
            name: 'Publish',
            runNumber: 1,
            createdAt: '2026-10-12T08:00:00.000Z',
            status: 'queued',
            conclusion: null,
          }),
        ],
      },
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const workflowFindings = findings.filter(
      (finding) => finding.category === 'workflows' && finding.id.startsWith('456-workflow-'),
    )

    expect(workflowFindings).toHaveLength(3)
    expect(workflowFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: '456-workflow-101',
          severity: 'high',
          title: 'Build has 3 consecutive unsuccessful runs',
        }),
        expect.objectContaining({
          id: '456-workflow-202',
          severity: 'medium',
          title: 'Docs has an unsuccessful latest completed run',
        }),
        expect.objectContaining({
          id: '456-workflow-404',
          severity: 'medium',
          title: 'Deploy has an unsuccessful latest completed run',
        }),
      ]),
    )
    expect(actions.listWorkflowRunsForRepo).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'sample',
      branch: 'main',
      per_page: 100,
    })
  })

  it('marks workflow history incomplete when the recent-run window fills', async () => {
    const client = fakeClient()
    const actions = client.rest.actions as unknown as {
      listWorkflowRunsForRepo: ReturnType<typeof vi.fn>
    }
    actions.listWorkflowRunsForRepo.mockResolvedValue({
      data: {
        workflow_runs: Array.from({ length: 100 }, (_, index) => ({
          id: index + 1,
          workflow_id: index + 1,
          name: `Workflow ${index + 1}`,
          run_number: 1,
          created_at: '2026-10-12T12:00:00.000Z',
          updated_at: '2026-10-12T12:00:00.000Z',
          status: 'completed',
          conclusion: 'success',
          event: 'push',
          head_branch: 'main',
          head_sha: '0123456789abcdef0123456789abcdef01234567',
          html_url: `https://github.com/owner/sample/actions/runs/${index + 1}`,
        })),
      },
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-workflow-history-limited',
        category: 'workflows',
        coverageIssue: 'limited',
        title: 'Workflow history is limited to recent runs',
      }),
    )
  })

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
          comments: 2,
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
    expect(issueFinding?.evidence[0].detail).toContain('2 comments')
    expect(JSON.stringify(issueFinding)).not.toContain('Sensitive comment')
    expect(JSON.stringify(issueFinding)).not.toContain('Never retain')
    expect(issues.listComments).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'created', direction: 'desc', per_page: 1 }),
    )
  })

  it('does not fetch comment bodies when an old issue has no comments', async () => {
    const client = fakeClient()
    const issues = client.rest.issues as unknown as {
      listForRepo: ReturnType<typeof vi.fn>
      listComments: ReturnType<typeof vi.fn>
    }
    issues.listForRepo.mockResolvedValue({
      data: [
        {
          number: 20,
          title: 'No comments yet',
          comments: 0,
          html_url: 'https://github.com/owner/sample/issues/20',
          updated_at: '2026-10-01T00:00:00.000Z',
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
    expect(issueFinding?.evidence[0].detail).toContain('0 comments')
    expect(issues.listComments).not.toHaveBeenCalled()
  })

  it('marks issue-thread limits incomplete after checking the bounded number of old threads', async () => {
    const client = fakeClient()
    const issues = client.rest.issues as unknown as {
      listForRepo: ReturnType<typeof vi.fn>
      listComments: ReturnType<typeof vi.fn>
    }
    issues.listForRepo.mockResolvedValue({
      data: Array.from({ length: 9 }, (_, index) => ({
        number: index + 30,
        title: `Synthetic issue ${index + 1}`,
        comments: 1,
        html_url: `https://github.com/owner/sample/issues/${index + 30}`,
        updated_at: '2026-10-01T00:00:00.000Z',
      })),
    })
    issues.listComments.mockResolvedValue({
      data: [
        {
          body: 'Synthetic comment body must stay out of findings',
          updated_at: '2026-10-01T00:00:00.000Z',
          user: { login: 'maintainer' },
        },
      ],
    })

    const findings = await scanRepository(
      client,
      repository,
      'maintainer',
      new Date('2026-10-12T00:00:00.000Z'),
    )
    const issueCoverage = findings.find((finding) => finding.id === '456-issues-limited')

    expect(issueCoverage).toMatchObject({
      category: 'issues',
      coverageIssue: 'limited',
      title: 'Issue follow-up coverage is limited',
    })
    expect(issues.listComments).toHaveBeenCalledTimes(8)
    expect(JSON.stringify(issueCoverage)).not.toContain('Synthetic issue')
    expect(JSON.stringify(issueCoverage)).not.toContain('Synthetic comment body')
  })

  it('marks unseen issue pages limited only when they could contain stale issues', async () => {
    const client = fakeClient()
    const issues = client.rest.issues as unknown as {
      listForRepo: ReturnType<typeof vi.fn>
      listComments: ReturnType<typeof vi.fn>
    }
    const page = (updatedAt: string) => ({
      data: Array.from({ length: 20 }, (_, index) => ({
        number: index + 1,
        title: `Synthetic pull request ${index + 1}`,
        comments: 0,
        html_url: `https://github.com/owner/sample/pull/${index + 1}`,
        updated_at: updatedAt,
        pull_request: { url: `https://api.github.com/repos/owner/sample/pulls/${index + 1}` },
      })),
      headers: {
        link: '<https://api.github.com/repos/owner/sample/issues?page=2>; rel="next", <https://api.github.com/repos/owner/sample/issues?page=4>; rel="last"',
      },
    })
    issues.listForRepo.mockResolvedValue(page('2026-10-01T00:00:00.000Z'))

    const stalePageFindings = await scanRepository(
      client,
      repository,
      'maintainer',
      new Date('2026-10-12T00:00:00.000Z'),
    )
    expect(stalePageFindings.some((finding) => finding.id === '456-issues-limited')).toBe(true)
    expect(issues.listComments).not.toHaveBeenCalled()

    const recentClient = fakeClient()
    const recentIssues = recentClient.rest.issues as unknown as {
      listForRepo: ReturnType<typeof vi.fn>
    }
    recentIssues.listForRepo.mockResolvedValue(page('2026-10-11T00:00:00.000Z'))

    const recentPageFindings = await scanRepository(
      recentClient,
      repository,
      'maintainer',
      new Date('2026-10-12T00:00:00.000Z'),
    )
    expect(recentPageFindings.some((finding) => finding.id === '456-issues-limited')).toBe(false)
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
    expect(workflowFinding?.coverageIssue).toBe('unavailable')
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

  it('prioritizes older dependency update pull requests before applying the display cap', async () => {
    const client = fakeClient()
    const pulls = client.rest.pulls as unknown as { list: ReturnType<typeof vi.fn> }
    pulls.list.mockResolvedValue({
      data: Array.from({ length: 11 }, (_, index) => {
        const number = index + 1
        return {
          number,
          title: `Bump package-${number}`,
          html_url: `https://github.com/owner/sample/pull/${number}`,
          updated_at: number === 11 ? '2026-09-01T12:00:00.000Z' : '2026-10-13T12:00:00.000Z',
          head: { ref: `dependabot/npm_and_yarn/package-${number}` },
        }
      }),
    })

    const findings = await scanRepository(
      client,
      repository,
      'maintainer',
      new Date('2026-10-14T12:00:00.000Z'),
    )
    const dependencyFindings = findings.filter((finding) =>
      /^456-dependency-pr-\d+$/.test(finding.id),
    )

    expect(dependencyFindings).toHaveLength(10)
    expect(dependencyFindings.some((finding) => finding.id === '456-dependency-pr-11')).toBe(true)
    expect(dependencyFindings.some((finding) => finding.id === '456-dependency-pr-10')).toBe(false)
    expect(findings.find((finding) => finding.id === '456-dependency-prs-limited')).toMatchObject({
      coverageIssue: 'limited',
      severity: 'info',
    })
  })

  it('marks later dependency update pull request pages as limited', async () => {
    const client = fakeClient()
    const pulls = client.rest.pulls as unknown as { list: ReturnType<typeof vi.fn> }
    pulls.list.mockResolvedValue({
      data: [
        {
          number: 7,
          title: 'Bump vite from 8.0 to 8.1',
          html_url: 'https://github.com/owner/sample/pull/7',
          updated_at: '2026-10-13T12:00:00.000Z',
          head: { ref: 'dependabot/npm_and_yarn/vite-8.1.0' },
        },
      ],
      headers: { link: '<https://api.github.com/next?page=2>; rel="next"' },
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.find((finding) => finding.id === '456-dependency-prs-limited')).toMatchObject({
      coverageIssue: 'limited',
      summary: expect.stringContaining('more pages'),
    })
  })

  it('prioritizes Dependabot alerts and marks display truncation as limited', async () => {
    const client = fakeClient()
    const dependabot = client.rest.dependabot as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    dependabot.listAlertsForRepo.mockResolvedValue({
      data: Array.from({ length: 12 }, (_, index) => {
        const number = index + 1
        return {
          number,
          dependency: {
            package: { name: `package-${number}` },
            manifest_path: 'package.json',
          },
          security_advisory: {
            severity: number === 1 ? 'low' : number === 12 ? 'critical' : 'medium',
            summary: `Advisory ${number}`,
          },
          html_url: `https://github.com/owner/sample/security/dependabot/${number}`,
          updated_at: '2026-10-13T12:00:00.000Z',
        }
      }),
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const alertFindings = findings.filter((finding) => /^456-dependabot-\d+$/.test(finding.id))
    const coverage = findings.find((finding) => finding.id === '456-dependabot-alerts-limited')

    expect(alertFindings).toHaveLength(10)
    expect(alertFindings.some((finding) => finding.id === '456-dependabot-12')).toBe(true)
    expect(alertFindings.some((finding) => finding.id === '456-dependabot-1')).toBe(false)
    expect(coverage).toMatchObject({ coverageIssue: 'limited', severity: 'info' })
    expect(coverage?.summary).toContain('12 open Dependabot alerts')
    expect(alertFindings.some((finding) => finding.severity === 'low')).toBe(false)
  })

  it('marks Dependabot alert pagination as limited even below the display cap', async () => {
    const client = fakeClient()
    const dependabot = client.rest.dependabot as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    dependabot.listAlertsForRepo.mockResolvedValue({
      data: [
        {
          number: 1,
          dependency: { package: { name: 'package-one' }, manifest_path: 'package.json' },
          security_advisory: { severity: 'low', summary: 'Low severity advisory' },
          html_url: 'https://github.com/owner/sample/security/dependabot/1',
          updated_at: '2026-10-13T12:00:00.000Z',
        },
      ],
      headers: { link: '<https://api.github.com/next?page=2>; rel="next"' },
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.find((finding) => finding.id === '456-dependabot-1')?.severity).toBe('low')
    expect(
      findings.find((finding) => finding.id === '456-dependabot-alerts-limited'),
    ).toMatchObject({
      coverageIssue: 'limited',
      summary: expect.stringContaining('more pages'),
    })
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
      if (path === '.github') return Promise.resolve({ data: [{ name: 'workflows', type: 'dir' }] })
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

  it('surfaces CodeQL security alerts without retaining alert message or source contents', async () => {
    const client = fakeClient()
    const codeScanning = client.rest.codeScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    codeScanning.listAlertsForRepo.mockResolvedValue({
      data: [
        {
          number: 4,
          html_url: 'https://github.com/owner/sample/security/code-scanning/4',
          updated_at: '2026-10-12T12:00:00.000Z',
          rule: {
            id: 'js/path-injection',
            name: 'Path injection',
            description: 'A path is built from untrusted input.',
            tags: ['security', 'external/cwe/cwe-022'],
            security_severity_level: 'high',
          },
          tool: { name: 'CodeQL' },
          most_recent_instance: {
            message: { text: 'Private variable marker should not be cached' },
            location: { path: 'src/private.ts', start_line: 31 },
          },
        },
        {
          number: 5,
          html_url: 'https://github.com/owner/sample/security/code-scanning/5',
          updated_at: '2026-10-12T12:00:00.000Z',
          rule: {
            id: 'js/unused-local-variable',
            name: 'Unused local variable',
            description: 'An unused variable was found.',
            tags: ['maintainability'],
            security_severity_level: null,
          },
          tool: { name: 'CodeQL' },
          most_recent_instance: null,
        },
      ],
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const codeFinding = findings.find((finding) => finding.id === '456-code-scanning-4')

    expect(codeFinding).toMatchObject({
      category: 'security',
      severity: 'high',
      title: 'CodeQL: Path injection',
      sourceUrl: 'https://github.com/owner/sample/security/code-scanning/4',
    })
    expect(codeFinding?.evidence[0]).toMatchObject({
      filePath: 'src/private.ts',
      detail: 'js/path-injection · high · src/private.ts:31',
    })
    expect(JSON.stringify(findings)).not.toContain('Private variable marker')
    expect(JSON.stringify(findings)).not.toContain('unused-local-variable')
  })

  it('marks later code-scanning pages as limited and prioritizes critical alerts', async () => {
    const client = fakeClient()
    const codeScanning = client.rest.codeScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    codeScanning.listAlertsForRepo.mockResolvedValue({
      data: [
        ...Array.from({ length: 10 }, (_, index) => ({
          number: index + 1,
          html_url: `https://github.com/owner/sample/security/code-scanning/${index + 1}`,
          updated_at: '2026-10-13T12:00:00.000Z',
          rule: {
            id: `js/low-${index + 1}`,
            name: `Low rule ${index + 1}`,
            description: 'A low severity security alert.',
            tags: ['security'],
            security_severity_level: 'low',
          },
          tool: { name: 'CodeQL' },
          most_recent_instance: null,
        })),
        {
          number: 11,
          html_url: 'https://github.com/owner/sample/security/code-scanning/11',
          updated_at: '2026-10-13T12:00:00.000Z',
          rule: {
            id: 'js/critical-rule',
            name: 'Critical rule',
            description: 'A critical severity security alert.',
            tags: ['security'],
            security_severity_level: 'critical',
          },
          tool: { name: 'CodeQL' },
          most_recent_instance: null,
        },
      ],
      headers: { link: '<https://api.github.com/next?page=2>; rel="next"' },
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const alertFindings = findings.filter((finding) => /^456-code-scanning-\d+$/.test(finding.id))

    expect(alertFindings).toHaveLength(10)
    expect(alertFindings.some((finding) => finding.id === '456-code-scanning-11')).toBe(true)
    expect(alertFindings.some((finding) => finding.id === '456-code-scanning-10')).toBe(false)
    expect(findings.find((finding) => finding.id === '456-code-scanning-limited')).toMatchObject({
      coverageIssue: 'limited',
      summary: expect.stringContaining('more pages'),
    })
  })

  it('marks code-scanning pagination limited below the display cap', async () => {
    const client = fakeClient()
    const codeScanning = client.rest.codeScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    codeScanning.listAlertsForRepo.mockResolvedValue({
      data: [
        {
          number: 4,
          html_url: 'https://github.com/owner/sample/security/code-scanning/4',
          updated_at: '2026-10-13T12:00:00.000Z',
          rule: {
            id: 'js/path-injection',
            name: 'Path injection',
            description: 'A path is built from untrusted input.',
            tags: ['security'],
            security_severity_level: 'high',
          },
          tool: { name: 'CodeQL' },
          most_recent_instance: null,
        },
      ],
      headers: { link: '<https://api.github.com/next?page=2>; rel="next"' },
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.find((finding) => finding.id === '456-code-scanning-limited')).toMatchObject({
      coverageIssue: 'limited',
      summary: expect.stringContaining('more pages'),
    })
  })

  it('marks code scanning as unavailable without treating an unconfigured repo as clean', async () => {
    const client = fakeClient()
    const codeScanning = client.rest.codeScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    codeScanning.listAlertsForRepo.mockRejectedValue(
      Object.assign(new Error('not found'), { status: 404 }),
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const unavailable = findings.find((finding) => finding.id === '456-code-scanning-unavailable')

    expect(unavailable?.severity).toBe('info')
    expect(unavailable?.summary).toContain('may be disabled')
    expect(unavailable?.title).toBe('Code scanning alerts could not be read')
    expect(unavailable?.coverageIssue).toBe('unavailable')
  })

  it('surfaces secret alert metadata without retaining the matched value', async () => {
    const client = fakeClient()
    const secretScanning = client.rest.secretScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    const apiResponse = {
      data: [
        {
          number: 12,
          state: 'open',
          secret_type: 'github_personal_access_token',
          secret_type_display_name: 'GitHub personal access token',
          secret: 'SENTINEL_SECRET_VALUE_DO_NOT_RETAIN',
          validity: 'active',
          html_url: 'https://github.com/owner/sample/security/secret-scanning/12',
          created_at: '2026-10-11T09:00:00.000Z',
          updated_at: '2026-10-12T09:00:00.000Z',
          first_location_detected: {
            path: 'config/example.ts',
            start_line: 17,
          },
        },
      ],
    }
    secretScanning.listAlertsForRepo.mockResolvedValue(apiResponse)

    const findings = await scanRepository(client, repository, 'maintainer')
    const secretFinding = findings.find((finding) => finding.id === '456-secret-scanning-12')

    expect(secretFinding).toMatchObject({
      category: 'security',
      severity: 'critical',
      title: 'GitHub personal access token may be exposed',
      sourceUrl: 'https://github.com/owner/sample/security/secret-scanning/12',
      evidence: [
        expect.objectContaining({
          filePath: 'config/example.ts',
          detail: 'active · config/example.ts:17',
        }),
      ],
    })
    expect(JSON.stringify(findings)).not.toContain('SENTINEL_SECRET_VALUE_DO_NOT_RETAIN')
    expect(apiResponse.data).toEqual([])
    expect(secretScanning.listAlertsForRepo).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'sample',
      state: 'open',
      per_page: 100,
    })
  })

  it('marks secret scanning unavailable when alert access is denied', async () => {
    const client = fakeClient()
    const secretScanning = client.rest.secretScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    secretScanning.listAlertsForRepo.mockRejectedValue(
      Object.assign(new Error('forbidden'), { status: 403 }),
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const unavailable = findings.find((finding) => finding.id === '456-secret-scanning-unavailable')

    expect(unavailable).toMatchObject({
      severity: 'info',
      coverageIssue: 'unavailable',
      summary: expect.stringContaining('repository administrator'),
    })
    expect(JSON.stringify(unavailable)).not.toContain('forbidden')
  })

  it('labels public or unconfigured secret scanning as unavailable', async () => {
    const client = fakeClient()
    const secretScanning = client.rest.secretScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    secretScanning.listAlertsForRepo.mockRejectedValue(
      Object.assign(new Error('not found'), { status: 404 }),
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const unavailable = findings.find((finding) => finding.id === '456-secret-scanning-unavailable')

    expect(unavailable).toMatchObject({
      title: 'Secret-scanning alerts could not be read',
      coverageIssue: 'unavailable',
      recommendedAction: expect.stringContaining('public repositories'),
    })
  })

  it('caps large secret-alert sets and marks the remaining coverage limited', async () => {
    const client = fakeClient()
    const secretScanning = client.rest.secretScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    secretScanning.listAlertsForRepo.mockResolvedValue({
      data: Array.from({ length: 21 }, (_, index) => ({
        number: index + 1,
        state: 'open',
        secret_type: 'generic_api_key',
        secret_type_display_name: 'Generic API key',
        validity: index === 20 ? 'active' : 'unknown',
        html_url: `https://github.com/owner/sample/security/secret-scanning/${index + 1}`,
        created_at: '2026-10-11T09:00:00.000Z',
        first_location_detected: null,
      })),
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    const secretFindings = findings.filter((finding) =>
      /^456-secret-scanning-\d+$/.test(finding.id),
    )
    expect(secretFindings).toHaveLength(20)
    expect(secretFindings.some((finding) => finding.id === '456-secret-scanning-21')).toBe(true)
    expect(secretFindings.some((finding) => finding.id === '456-secret-scanning-20')).toBe(false)
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-secret-scanning-limited',
        coverageIssue: 'limited',
        title: 'Secret-scanning results are limited',
      }),
    )
  })

  it('marks later secret-scanning pages limited and clears the raw response', async () => {
    const client = fakeClient()
    const secretScanning = client.rest.secretScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    const response = {
      data: [
        {
          number: 31,
          state: 'open',
          secret_type: 'generic_api_key',
          secret_type_display_name: 'Generic API key',
          secret: 'SENTINEL_SECRET_VALUE_DO_NOT_RETAIN',
          validity: 'active',
          html_url: 'https://github.com/owner/sample/security/secret-scanning/31',
          created_at: '2026-10-11T09:00:00.000Z',
          first_location_detected: null,
        },
      ],
      headers: { link: '<https://api.github.com/next?page=2>; rel="next"' },
    }
    secretScanning.listAlertsForRepo.mockResolvedValue(response)

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.find((finding) => finding.id === '456-secret-scanning-limited')).toMatchObject({
      coverageIssue: 'limited',
      summary: expect.stringContaining('more pages'),
    })
    expect(response.data).toEqual([])
    expect(JSON.stringify(findings)).not.toContain('SENTINEL_SECRET_VALUE_DO_NOT_RETAIN')
  })

  it('marks rate-limited data separately without retaining response headers', async () => {
    const client = fakeClient()
    const codeScanning = client.rest.codeScanning as unknown as {
      listAlertsForRepo: ReturnType<typeof vi.fn>
    }
    codeScanning.listAlertsForRepo.mockRejectedValue(
      Object.assign(new Error('You have exceeded a secondary rate limit.'), {
        status: 403,
        response: { headers: { 'retry-after': '60', 'x-ratelimit-remaining': '42' } },
      }),
    )

    const findings = await scanRepository(client, repository, 'maintainer')
    const limited = findings.find((finding) => finding.id === '456-code-scanning-unavailable')

    expect(limited).toMatchObject({
      title: 'GitHub rate-limited code scanning alerts',
      coverageIssue: 'rate-limited',
      recommendedAction: expect.stringContaining('cooldown'),
    })
    expect(JSON.stringify(limited)).not.toContain('retry-after')
    expect(JSON.stringify(limited)).not.toContain('x-ratelimit-remaining')
  })

  it('proposes weekly Dependabot updates for supported manifests and workflows', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    const workflow = Buffer.from('name: CI\non: push\n').toString('base64')
    repos.getContent.mockImplementation(({ path }: { path: string }) => {
      if (path === '')
        return Promise.resolve({
          data: [
            { name: 'README.md', type: 'file' },
            { name: 'package.json', type: 'file' },
            { name: 'Cargo.toml', type: 'file' },
            { name: '.github', type: 'dir' },
          ],
        })
      if (path === '.github/workflows')
        return Promise.resolve({ data: [{ name: 'ci.yml', type: 'file' }] })
      if (path === '.github/workflows/ci.yml')
        return Promise.resolve({
          data: { type: 'file', encoding: 'base64', content: workflow },
        })
      return Promise.reject(Object.assign(new Error('missing'), { status: 404 }))
    })

    const findings = await scanRepository(client, repository, 'maintainer')
    const finding = findings.find((candidate) => candidate.id === '456-dependabot-config')

    expect(finding).toMatchObject({
      category: 'dependencies',
      title: 'Enable automated dependency updates',
      fixPreview: { filePath: '.github/dependabot.yml', before: '' },
    })
    expect(finding?.fixPreview?.after).toContain('package-ecosystem: "npm"')
    expect(finding?.fixPreview?.after).toContain('package-ecosystem: "cargo"')
    expect(finding?.fixPreview?.after).toContain('package-ecosystem: "github-actions"')
    expect(finding?.evidence.map((item) => item.filePath)).toEqual([
      'package.json',
      'Cargo.toml',
      '.github/workflows/ci.yml',
    ])
  })

  it('does not suggest a second Dependabot file when a YAML config already exists', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    repos.getContent.mockImplementation(({ path }: { path: string }) => {
      if (path === '')
        return Promise.resolve({
          data: [
            { name: 'package.json', type: 'file' },
            { name: '.github', type: 'dir' },
          ],
        })
      if (path === '.github')
        return Promise.resolve({ data: [{ name: 'dependabot.yaml', type: 'file' }] })
      return Promise.reject(Object.assign(new Error('missing'), { status: 404 }))
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.some((finding) => finding.id === '456-dependabot-config')).toBe(false)
    expect(repos.getContent).not.toHaveBeenCalledWith(
      expect.objectContaining({ path: '.github/dependabot.yaml' }),
    )
  })

  it('marks Dependabot setup unknown when the GitHub directory cannot be read', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    repos.getContent.mockImplementation(({ path }: { path: string }) => {
      if (path === '')
        return Promise.resolve({
          data: [
            { name: 'package.json', type: 'file' },
            { name: '.github', type: 'dir' },
          ],
        })
      if (path === '.github')
        return Promise.reject(Object.assign(new Error('forbidden'), { status: 403 }))
      return Promise.reject(Object.assign(new Error('missing'), { status: 404 }))
    })

    const findings = await scanRepository(client, repository, 'maintainer')

    expect(findings.some((finding) => finding.id === '456-dependabot-config')).toBe(false)
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: '456-dependabot-config-unavailable',
        title: 'Dependabot setup could not be checked',
        severity: 'info',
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
  const dependabotPaths = ['package.json', '.github/workflows/ci.yml']
  const dependabotEcosystems = detectDependabotEcosystems(dependabotPaths)
  const dependabotFinding = {
    id: `${repository.id}-dependabot-config`,
    repositoryId: repository.id,
    repositoryName: 'owner/sample',
    category: 'dependencies' as const,
    severity: 'low' as const,
    title: 'Enable automated dependency updates',
    summary: 'No Dependabot config was found.',
    observedAt: '2026-10-12T00:00:00.000Z',
    rationale: 'Dependabot is not configured.',
    recommendedAction: 'Review the config.',
    confidence: 'high' as const,
    evidence: dependabotEcosystems.map(({ packageEcosystem, filePath }) => ({
      label: `${packageEcosystem} manifest`,
      detail: `Detected ${filePath}.`,
      filePath,
    })),
    fixPreview: {
      filePath: '.github/dependabot.yml',
      before: '',
      after: createDependabotConfig(dependabotEcosystems),
      explanation: 'Adds a weekly Dependabot schedule.',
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
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    repos.getContent.mockResolvedValueOnce({
      data: [{ name: 'CONTRIBUTING.md', type: 'file' }],
    })
    const result = await createRemediationPullRequest(client, repository, fixFinding)
    expect(result).toEqual({
      ok: false,
      error: 'CONTRIBUTING.md now exists. Scan again before creating a pull request.',
    })
    expect(
      (client.rest.git as unknown as { createRef: ReturnType<typeof vi.fn> }).createRef,
    ).not.toHaveBeenCalled()
  })

  it('creates a reviewed Dependabot configuration PR for the exact generated preview', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as {
      getContent: ReturnType<typeof vi.fn>
      createOrUpdateFileContents: ReturnType<typeof vi.fn>
    }
    repos.getContent.mockResolvedValueOnce({ data: [{ name: 'workflows', type: 'dir' }] })
    repos.createOrUpdateFileContents = vi.fn().mockResolvedValue({})

    const result = await createRemediationPullRequest(client, repository, dependabotFinding)

    expect(result).toMatchObject({
      ok: true,
      branch: expect.stringMatching(/^maintainer-desk\/configure-dependabot-/),
    })
    expect(repos.getContent).toHaveBeenCalledWith(
      expect.objectContaining({ path: '.github', ref: 'main' }),
    )
    expect(repos.createOrUpdateFileContents).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '.github/dependabot.yml',
        message: 'chore: configure weekly Dependabot updates',
        content: Buffer.from(dependabotFinding.fixPreview.after).toString('base64'),
      }),
    )
    expect(
      (client.rest.pulls as unknown as { create: ReturnType<typeof vi.fn> }).create,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'chore: enable weekly Dependabot updates',
        body: expect.stringContaining('npm, github-actions'),
      }),
    )
  })

  it('rejects a stale Dependabot preview if either supported config filename now exists', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    repos.getContent.mockResolvedValueOnce({
      data: [{ name: 'dependabot.yml', type: 'file' }],
    })

    const result = await createRemediationPullRequest(client, repository, dependabotFinding)

    expect(result).toEqual({
      ok: false,
      error: '.github/dependabot.yml now exists. Scan again before creating a pull request.',
    })
    expect(
      (client.rest.git as unknown as { createRef: ReturnType<typeof vi.fn> }).createRef,
    ).not.toHaveBeenCalled()
  })

  it('does not create a branch when it cannot confirm the Dependabot target is missing', async () => {
    const client = fakeClient()
    const repos = client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }
    repos.getContent.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }))

    const result = await createRemediationPullRequest(client, repository, dependabotFinding)

    expect(result).toEqual({
      ok: false,
      error: 'Could not confirm that the target file is still missing.',
    })
    expect(
      (client.rest.git as unknown as { createRef: ReturnType<typeof vi.fn> }).createRef,
    ).not.toHaveBeenCalled()
  })

  it('rejects a modified Dependabot preview before making any GitHub request', async () => {
    const client = fakeClient()
    const modifiedFinding = {
      ...dependabotFinding,
      fixPreview: {
        ...dependabotFinding.fixPreview,
        after: dependabotFinding.fixPreview.after + 'unsafe: true\n',
      },
    }

    const result = await createRemediationPullRequest(client, repository, modifiedFinding)

    expect(result.ok).toBe(false)
    expect(
      (client.rest.repos as unknown as { getContent: ReturnType<typeof vi.fn> }).getContent,
    ).not.toHaveBeenCalled()
  })
})
