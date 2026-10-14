import { Octokit } from '@octokit/rest'
import { randomUUID } from 'node:crypto'
import type { Finding, GitHubAccount, PullRequestResult, Repository } from './types'
import { createDependabotConfig, detectDependabotEcosystems } from './dependabotConfig'
import {
  auditNpmDependencies,
  dependencyManifestExists,
  npmDependencyManifestExists,
  otherEcosystemCoverageFinding,
  otherEcosystemDependencyManifestExists,
  registryChecksDisabledFinding,
  registryChecksUnavailableFinding,
  registryLockfilePaths,
  type DependencyRegistryFetch,
} from './dependencyFreshness'
import { auditWorkflowYaml } from './workflowAudit'

const API_VERSION = '2022-11-28'
const MAX_REPOSITORIES = 500
const MAX_OPEN_ISSUES = 20
const MAX_ISSUE_THREADS_TO_READ = 8
const MAX_DEPENDABOT_ALERTS = 10
const MAX_CODE_SCANNING_ALERTS = 10
const MAX_SECRET_SCANNING_ALERTS = 20
const MAX_DEPENDENCY_UPDATE_PRS = 10
const MAX_WORKFLOW_RUNS = 100
const CHECK_RUNS_PER_PAGE = 100
const MAX_CHECK_RUN_PAGES = 5
const MAX_WORKFLOW_FILES = 20
const MAX_WORKFLOW_FILE_BYTES = 256 * 1024
const THREE_DAYS = 3 * 24 * 60 * 60 * 1000
const CONTRIBUTING_STARTER =
  '# Contributing\n\n## Set up the project\n\n1. Install the documented prerequisites.\n2. Install dependencies with the project package manager.\n3. Run the documented checks before opening a pull request.\n\n## Before submitting\n\n- Describe the change and how you verified it.\n- Link related issues when possible.\n'

export interface GitHubClient {
  rest: Octokit['rest']
  paginate: Octokit['paginate']
}

export function createGitHubClient(token: string): GitHubClient {
  return new Octokit({
    auth: token,
    userAgent: 'Maintainer-Desk/0.1.0',
    request: { headers: { 'X-GitHub-Api-Version': API_VERSION } },
  })
}

export async function verifyAuthenticatedAccount(client: GitHubClient): Promise<GitHubAccount> {
  const { data } = await client.rest.users.getAuthenticated()
  return { login: data.login, avatarUrl: data.avatar_url }
}

export async function getAccount(client: GitHubClient): Promise<GitHubAccount | null> {
  try {
    return await verifyAuthenticatedAccount(client)
  } catch {
    // Account metadata is helpful for the UI, but repository access does not depend on it.
    return null
  }
}

export async function listRepositories(client: GitHubClient): Promise<Repository[]> {
  const repositories: Repository[] = []
  for (let page = 1; page <= MAX_REPOSITORIES / 100; page += 1) {
    const { data } = await client.rest.repos.listForAuthenticatedUser({
      per_page: 100,
      page,
      sort: 'updated',
      direction: 'desc',
      affiliation: 'owner,collaborator,organization_member',
    })
    repositories.push(
      ...data.map((repo) => ({
        id: String(repo.id),
        name: repo.name,
        owner: repo.owner.login,
        description: repo.description,
        private: repo.private,
        defaultBranch: repo.default_branch,
        htmlUrl: repo.html_url,
        updatedAt: repo.updated_at ?? repo.created_at ?? new Date(0).toISOString(),
      })),
    )
    if (data.length < 100) break
  }
  return repositories.slice(0, MAX_REPOSITORIES)
}

function isPermissionFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    ((error as { status?: number }).status === 403 || (error as { status?: number }).status === 404)
  )
}

export function isRateLimitFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false
  const status = Number((error as { status?: number }).status)
  if (status !== 403 && status !== 429) return false

  const response = 'response' in error ? (error as { response?: unknown }).response : undefined
  const responseHeaders =
    typeof response === 'object' && response !== null && 'headers' in response
      ? (response as { headers?: unknown }).headers
      : undefined
  const directHeaders = 'headers' in error ? (error as { headers?: unknown }).headers : undefined
  const headerSource = responseHeaders ?? directHeaders
  const headers =
    typeof headerSource === 'object' && headerSource !== null
      ? (headerSource as Record<string, unknown>)
      : {}
  const message =
    'message' in error && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : ''

  const remaining = headers['x-ratelimit-remaining'] ?? headers['X-RateLimit-Remaining']
  const retryAfter = headers['retry-after'] ?? headers['Retry-After']
  return (
    status === 429 ||
    String(remaining) === '0' ||
    retryAfter !== undefined ||
    /rate limit exceeded|secondary rate limit/i.test(message)
  )
}

function unavailableFinding(
  repo: Repository,
  category: Finding['category'],
  message: string,
  coverageIssue: NonNullable<Finding['coverageIssue']> = 'unavailable',
): Finding {
  const now = new Date().toISOString()
  const sectionName = {
    security: 'Security alerts',
    dependencies: 'Dependency updates',
    workflows: 'Workflow runs',
    documentation: 'Repository files',
    issues: 'Issue threads',
    quality: 'Repository checks',
  }[category]
  return {
    id: `${repo.id}-${category}-unavailable`,
    repositoryId: repo.id,
    repositoryName: `${repo.owner}/${repo.name}`,
    category,
    severity: 'info',
    title:
      coverageIssue === 'rate-limited'
        ? `${sectionName} were rate-limited`
        : coverageIssue === 'limited'
          ? `${sectionName} were only partially checked`
          : `${sectionName} could not be read`,
    summary: message,
    observedAt: now,
    sourceUrl: repo.htmlUrl,
    rationale:
      coverageIssue === 'rate-limited'
        ? 'GitHub temporarily limited these requests, so this area is marked incomplete rather than healthy.'
        : coverageIssue === 'limited'
          ? 'The scan stopped at a configured limit, so this area may omit additional findings.'
          : 'The available GitHub evidence is incomplete, so this area is marked unavailable rather than healthy.',
    recommendedAction:
      coverageIssue === 'rate-limited'
        ? 'Wait for GitHub’s rate-limit cooldown to pass, then scan again.'
        : coverageIssue === 'limited'
          ? `Review ${sectionName.toLowerCase()} directly on GitHub for items beyond the scan limit.`
          : 'Check this token’s selected-repository access and read permissions, then scan again.',
    confidence: 'high',
    coverageIssue,
    evidence: [
      {
        label:
          coverageIssue === 'rate-limited'
            ? 'Rate-limit status'
            : coverageIssue === 'limited'
              ? 'Scan limit'
              : 'Access status',
        detail:
          coverageIssue === 'rate-limited'
            ? 'GitHub temporarily limited API requests. Raw response details are not retained.'
            : coverageIssue === 'limited'
              ? 'The scan stopped at a configured limit. Additional data may not appear in this queue.'
              : 'GitHub did not provide this data to the current read-only connection.',
      },
    ],
  }
}

function hasNextPage(response: unknown): boolean {
  if (typeof response !== 'object' || response === null || !('headers' in response)) return false
  const headers = (response as { headers?: unknown }).headers
  if (typeof headers !== 'object' || headers === null || !('link' in headers)) return false
  const linkHeader = (headers as { link?: unknown }).link
  if (typeof linkHeader !== 'string') return false
  return linkHeader
    .split(',')
    .some((link) => /;\s*rel=(?:"next"|'next'|next)(?:\s*;|$)/i.test(link))
}

function issueCoverageLimitFinding(repo: Repository, observedAt: string): Finding {
  return {
    id: `${repo.id}-issues-limited`,
    repositoryId: repo.id,
    repositoryName: `${repo.owner}/${repo.name}`,
    category: 'issues',
    severity: 'info',
    title: 'Issue follow-up coverage is limited',
    summary: `This scan checks at most ${MAX_OPEN_ISSUES} open items and reads comments for up to ${MAX_ISSUE_THREADS_TO_READ} older issue threads. Other issues may also need a reply.`,
    observedAt,
    sourceUrl: `${repo.htmlUrl}/issues`,
    rationale:
      'Issue thread reads are capped to keep scans bounded, so this area is marked incomplete.',
    recommendedAction:
      'Review older open issues on GitHub for conversations that may be missing from this queue.',
    confidence: 'high',
    coverageIssue: 'limited',
    evidence: [
      {
        label: 'Issue follow-up coverage',
        detail: `The scan checks up to ${MAX_OPEN_ISSUES} open items and up to ${MAX_ISSUE_THREADS_TO_READ} older issue threads per repository.`,
        sourceUrl: `${repo.htmlUrl}/issues`,
      },
    ],
  }
}

function boundedListCoverageFinding(
  repo: Repository,
  observedAt: string,
  options: {
    suffix: string
    category: Finding['category']
    title: string
    listName: string
    returnedCount: number
    displayLimit: number
    hasMorePages: boolean
    sourceUrl: string
    recommendedAction: string
  },
): Finding {
  const pluralSuffix = options.returnedCount === 1 ? '' : 's'
  const returnedLabel = `GitHub returned ${options.returnedCount} ${options.listName}${pluralSuffix} on the fetched page.`
  const displayLabel =
    options.returnedCount > options.displayLimit
      ? ` The queue shows only ${options.displayLimit}.`
      : ''
  const nextPageLabel = options.hasMorePages
    ? ' GitHub reported more pages, which may contain additional matching results.'
    : options.returnedCount > options.displayLimit
      ? ' Other matching results from this page are not shown.'
      : ''

  return {
    id: `${repo.id}-${options.suffix}`,
    repositoryId: repo.id,
    repositoryName: `${repo.owner}/${repo.name}`,
    category: options.category,
    severity: 'info',
    title: options.title,
    summary: returnedLabel + displayLabel + nextPageLabel,
    observedAt,
    sourceUrl: options.sourceUrl,
    rationale:
      'The scan bounds result lists to keep the queue reviewable, so omitted or unvisited results may still need attention.',
    recommendedAction: options.recommendedAction,
    confidence: 'high',
    coverageIssue: 'limited',
    evidence: [
      {
        label: `${options.listName} coverage`,
        detail: `${options.returnedCount} matching results on the fetched page; at most ${options.displayLimit} shown${options.hasMorePages ? '; additional pages were not read' : ''}.`,
        sourceUrl: options.sourceUrl,
      },
    ],
  }
}

async function safely<T>(request: () => Promise<T>): Promise<{
  value?: T
  failed: boolean
  forbidden: boolean
  rateLimited: boolean
  status?: number
}> {
  try {
    return { value: await request(), failed: false, forbidden: false, rateLimited: false }
  } catch (error) {
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? Number((error as { status: number }).status)
        : undefined
    const rateLimited = isRateLimitFailure(error)
    return {
      failed: true,
      forbidden: !rateLimited && isPermissionFailure(error),
      rateLimited,
      status,
    }
  }
}

type CheckRun = Awaited<
  ReturnType<GitHubClient['rest']['checks']['listForRef']>
>['data']['check_runs'][number]

interface CheckRunReadResult {
  checkRuns: CheckRun[]
  limited: boolean
  failure?: { forbidden: boolean; rateLimited: boolean }
}

async function readCheckRuns(
  client: GitHubClient,
  owner: string,
  repo: string,
  ref: string,
): Promise<CheckRunReadResult> {
  const checkRuns: CheckRun[] = []
  let pageRef = ref
  let totalCount: number | undefined
  let lastPageSize = 0

  for (let page = 1; page <= MAX_CHECK_RUN_PAGES; page += 1) {
    const result = await safely(() =>
      client.rest.checks.listForRef({
        owner,
        repo,
        ref: pageRef,
        per_page: CHECK_RUNS_PER_PAGE,
        page,
      }),
    )
    if (!result.value) {
      return {
        checkRuns,
        limited: false,
        failure: { forbidden: result.forbidden, rateLimited: result.rateLimited },
      }
    }

    const data = result.value.data
    checkRuns.push(...data.check_runs)
    lastPageSize = data.check_runs.length
    if (!Number.isSafeInteger(data.total_count) || data.total_count < 0) {
      return { checkRuns, limited: true }
    }
    totalCount = Math.max(totalCount ?? 0, data.total_count)

    if (page === 1 && data.check_runs[0]) pageRef = data.check_runs[0].head_sha
    if (checkRuns.length >= totalCount || lastPageSize < CHECK_RUNS_PER_PAGE) {
      return { checkRuns, limited: checkRuns.length < totalCount }
    }
  }

  return {
    checkRuns,
    limited:
      totalCount === undefined ||
      checkRuns.length < totalCount ||
      lastPageSize === CHECK_RUNS_PER_PAGE,
  }
}

function coverageIssueForRequest(result: {
  rateLimited: boolean
}): NonNullable<Finding['coverageIssue']> {
  return result.rateLimited ? 'rate-limited' : 'unavailable'
}

function requestFailureMessage(
  result: { forbidden: boolean; rateLimited: boolean },
  permissionMessage: string,
  genericMessage: string,
): string {
  if (result.rateLimited)
    return 'GitHub rate-limited this request. Wait for the cooldown to pass, then scan again.'
  return result.forbidden ? permissionMessage : genericMessage
}

function isWorkflowFileContent(value: unknown): value is { content: string; encoding: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'content' in value &&
    typeof value.content === 'string' &&
    'encoding' in value &&
    typeof value.encoding === 'string'
  )
}

function decodeGithubFileContent(value: unknown, maxBytes: number): string | undefined {
  if (!isWorkflowFileContent(value) || value.encoding !== 'base64') return undefined
  const encoded = value.content.replace(/\s/g, '')
  if (
    encoded.length > Math.ceil((maxBytes * 4) / 3) ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
  )
    return undefined
  const decoded = Buffer.from(encoded, 'base64')
  if (decoded.byteLength > maxBytes) return undefined
  return decoded.toString('utf8')
}

function secretAlertFileLocation(
  location: unknown,
): { path: string; startLine?: number } | undefined {
  if (
    typeof location !== 'object' ||
    location === null ||
    !('path' in location) ||
    typeof location.path !== 'string'
  ) {
    return undefined
  }
  return {
    path: location.path,
    ...('start_line' in location && typeof location.start_line === 'number'
      ? { startLine: location.start_line }
      : {}),
  }
}

function isFailedWorkflowConclusion(conclusion: string | null): boolean {
  return conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'action_required'
}

function securityAlertSeverity(value: string | null | undefined): Finding['severity'] {
  switch (value?.toLowerCase()) {
    case 'critical':
      return 'critical'
    case 'high':
      return 'high'
    case 'low':
      return 'low'
    case 'medium':
    case 'moderate':
    default:
      return 'medium'
  }
}

function severityRank(severity: Finding['severity']): number {
  return { critical: 5, high: 4, medium: 3, low: 2, info: 1 }[severity]
}

function secretAlertSeverity(validity: string | null | undefined): Finding['severity'] {
  return validity === 'active' ? 'critical' : validity === 'inactive' ? 'medium' : 'high'
}

function workflowAuditUnavailableFinding(
  repo: Repository,
  rule: string,
  title: string,
  summary: string,
  recommendedAction: string,
  observedAt: string,
  coverageIssue: NonNullable<Finding['coverageIssue']> = 'unavailable',
): Finding {
  return {
    id: repo.id + '-workflow-audit-' + rule,
    repositoryId: repo.id,
    repositoryName: repo.owner + '/' + repo.name,
    category: 'security',
    severity: 'info',
    title,
    summary,
    observedAt,
    sourceUrl:
      repo.htmlUrl + '/tree/' + encodeURIComponent(repo.defaultBranch) + '/.github/workflows',
    rationale:
      'The workflow security review is incomplete, so these checks are marked unavailable.',
    recommendedAction,
    confidence: 'high',
    coverageIssue,
    evidence: [
      {
        label: 'Workflow access',
        detail: 'Workflow file contents are read in memory and are not included in local findings.',
        filePath: '.github/workflows',
      },
    ],
  }
}

function workflowFileTooLargeFinding(
  repo: Repository,
  filePath: string,
  observedAt: string,
): Finding {
  const sourceUrl =
    repo.htmlUrl +
    '/blob/' +
    encodeURIComponent(repo.defaultBranch) +
    '/' +
    filePath.split('/').map(encodeURIComponent).join('/')
  return {
    id: repo.id + '-workflow-' + filePath.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-size-limit',
    repositoryId: repo.id,
    repositoryName: repo.owner + '/' + repo.name,
    category: 'security',
    severity: 'info',
    title: 'A workflow file exceeded the local analysis limit',
    summary: 'This workflow was larger than 256 KB and was not parsed.',
    observedAt,
    sourceUrl,
    rationale: 'Large files are skipped to keep local workflow analysis bounded.',
    recommendedAction: 'Review this workflow manually or reduce the file size, then scan again.',
    confidence: 'high',
    coverageIssue: 'limited',
    evidence: [
      {
        label: 'Workflow definition',
        detail: 'The file size exceeded the 256 KB local analysis limit.',
        filePath,
        sourceUrl,
      },
    ],
  }
}

export async function scanRepository(
  client: GitHubClient,
  repo: Repository,
  accountLogin: string | null,
  now = new Date(),
  options: {
    registryChecksEnabled?: boolean
    registryFetch?: DependencyRegistryFetch
  } = {},
): Promise<Finding[]> {
  const { owner, name, id, defaultBranch, htmlUrl } = repo
  const [
    contentsResult,
    workflowResult,
    checksResult,
    alertsResult,
    codeScanningResult,
    secretScanningResult,
    dependencyPrsResult,
    issuesResult,
  ] = await Promise.all([
    safely(() => client.rest.repos.getContent({ owner, repo: name, path: '' })),
    safely(() =>
      client.rest.actions.listWorkflowRunsForRepo({
        owner,
        repo: name,
        branch: defaultBranch,
        per_page: MAX_WORKFLOW_RUNS,
      }),
    ),
    readCheckRuns(client, owner, name, defaultBranch),
    safely(() =>
      client.rest.dependabot.listAlertsForRepo({
        owner,
        repo: name,
        state: 'open',
        per_page: 100,
      }),
    ),
    safely(() =>
      client.rest.codeScanning.listAlertsForRepo({
        owner,
        repo: name,
        state: 'open',
        per_page: 100,
      }),
    ),
    safely(() =>
      client.rest.secretScanning.listAlertsForRepo({
        owner,
        repo: name,
        state: 'open',
        per_page: 100,
      }),
    ),
    safely(() =>
      client.rest.pulls.list({
        owner,
        repo: name,
        state: 'open',
        sort: 'updated',
        direction: 'desc',
        per_page: 100,
      }),
    ),
    safely(() =>
      client.rest.issues.listForRepo({
        owner,
        repo: name,
        state: 'open',
        sort: 'updated',
        direction: 'asc',
        per_page: MAX_OPEN_ISSUES,
      }),
    ),
  ])
  const findings: Finding[] = []
  const observedAt = now.toISOString()
  const rootFilePaths =
    contentsResult.value && Array.isArray(contentsResult.value.data)
      ? contentsResult.value.data.filter((item) => item.type === 'file').map((item) => item.name)
      : []

  if (contentsResult.value && Array.isArray(contentsResult.value.data)) {
    const files = new Set(rootFilePaths.map((filePath) => filePath.toLowerCase()))
    const documentationChecks: Array<{ filenames: string[]; title: string; description: string }> =
      [
        {
          filenames: [
            'readme',
            'readme.md',
            'readme.markdown',
            'readme.mdx',
            'readme.rst',
            'readme.txt',
            'readme.adoc',
          ],
          title: 'README.md',
          description: 'A README helps people understand the project and get started.',
        },
        {
          filenames: [
            'contributing.md',
            'contributing.markdown',
            'contributing.rst',
            'contributing.txt',
            'contributing.adoc',
          ],
          title: 'CONTRIBUTING.md',
          description: 'A contribution guide lowers the effort needed to send a first change.',
        },
        {
          filenames: [
            'license',
            'license.md',
            'license.txt',
            'license.rst',
            'license.adoc',
            'license-mit',
            'license-apache',
            'licence',
            'copying',
            'copying.lesser',
          ],
          title: 'LICENSE',
          description: 'A license tells people how they may use and distribute this project.',
        },
      ]
    const missing = documentationChecks.filter(
      (item) => !item.filenames.some((filename) => files.has(filename)),
    )
    for (const item of missing) {
      const findingKey = item.title.toLowerCase()
      findings.push({
        id: `${id}-docs-${findingKey}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'documentation',
        severity: item.title === 'LICENSE' ? 'medium' : 'low',
        title: `Add a ${item.title}`,
        summary: item.description,
        observedAt,
        sourceUrl: htmlUrl,
        rationale: `No ${item.title} was found at the repository root.`,
        recommendedAction: `Review a starter ${item.title} and adapt it to this project.`,
        confidence: 'high',
        evidence: [
          {
            label: 'Repository root',
            detail: `${item.title} was not found in the default branch.`,
            filePath: item.title,
          },
        ],
        ...(item.title === 'CONTRIBUTING.md'
          ? {
              fixPreview: {
                filePath: 'CONTRIBUTING.md',
                before: '',
                after: CONTRIBUTING_STARTER,
                explanation:
                  'This starter is intentionally generic. Review every step and replace it with commands that are correct for this repository.',
              },
            }
          : {}),
      })
    }
  } else if (contentsResult.failed) {
    findings.push(
      unavailableFinding(
        repo,
        'documentation',
        requestFailureMessage(
          contentsResult,
          'The token does not have Contents read access for this repository.',
          'Repository files could not be read from GitHub.',
        ),
        coverageIssueForRequest(contentsResult),
      ),
    )
  }

  if (contentsResult.failed && options.registryChecksEnabled) {
    findings.push(
      registryChecksUnavailableFinding(
        repo,
        observedAt,
        'The repository root could not be listed, so dependency lockfiles could not be discovered.',
        coverageIssueForRequest(contentsResult),
        undefined,
        'root-list',
      ),
    )
  } else if (dependencyManifestExists(rootFilePaths)) {
    const hasNpmManifest = npmDependencyManifestExists(rootFilePaths)
    const hasOtherEcosystemManifest = otherEcosystemDependencyManifestExists(rootFilePaths)
    if (!options.registryChecksEnabled) {
      if (hasNpmManifest) findings.push(registryChecksDisabledFinding(repo, observedAt))
      else if (hasOtherEcosystemManifest)
        findings.push(otherEcosystemCoverageFinding(repo, observedAt))
    } else {
      const lockfilePaths = registryLockfilePaths(rootFilePaths)
      const lockfileResults = await Promise.all(
        lockfilePaths.map(async (path) => ({
          path,
          result: await safely(() =>
            client.rest.repos.getContent({ owner, repo: name, path, ref: defaultBranch }),
          ),
        })),
      )
      const lockfiles: Array<{ path: string; content: string }> = []
      for (const { path, result } of lockfileResults) {
        const content = result.value
          ? decodeGithubFileContent(result.value.data, 512 * 1024)
          : undefined
        if (content === undefined) {
          findings.push(
            registryChecksUnavailableFinding(
              repo,
              observedAt,
              result.failed
                ? 'A supported npm lockfile could not be read from GitHub.'
                : 'A supported npm lockfile was too large or was not available as base64 text.',
              result.failed ? coverageIssueForRequest(result) : 'limited',
              result.failed
                ? undefined
                : 'Review this lockfile manually or make a supported npm lockfile available in the repository.',
              `lockfile-${encodeURIComponent(path)}`,
            ),
          )
        } else {
          lockfiles.push({ path, content })
        }
      }
      if (
        (lockfiles.length > 0 || lockfilePaths.length === 0) &&
        (hasNpmManifest || lockfilePaths.length > 0)
      ) {
        findings.push(
          ...(await auditNpmDependencies(
            repo,
            defaultBranch,
            lockfiles,
            observedAt,
            options.registryFetch,
          )),
        )
      }
      if (hasOtherEcosystemManifest) findings.push(otherEcosystemCoverageFinding(repo, observedAt))
    }
  }

  const hasGithubDirectory =
    contentsResult.value &&
    Array.isArray(contentsResult.value.data) &&
    contentsResult.value.data.some(
      (item) => item.type === 'dir' && item.name.toLowerCase() === '.github',
    )
  const [githubDirectory, workflowDirectory] = hasGithubDirectory
    ? await Promise.all([
        safely(() =>
          client.rest.repos.getContent({ owner, repo: name, path: '.github', ref: defaultBranch }),
        ),
        safely(() =>
          client.rest.repos.getContent({
            owner,
            repo: name,
            path: '.github/workflows',
            ref: defaultBranch,
          }),
        ),
      ])
    : [undefined, undefined]
  let workflowFilePaths: string[] = []
  if (hasGithubDirectory) {
    if (workflowDirectory?.value && Array.isArray(workflowDirectory.value.data)) {
      const workflowFiles = workflowDirectory.value.data
        .filter(
          (item) =>
            item.type === 'file' &&
            !item.name.includes('/') &&
            !item.name.includes('\\') &&
            /\.(?:yml|yaml)$/i.test(item.name),
        )
        .sort((left, right) => left.name.localeCompare(right.name))
      workflowFilePaths = workflowFiles.map((file) => '.github/workflows/' + file.name)
      const filesToScan = workflowFiles.slice(0, MAX_WORKFLOW_FILES)
      const fileResults = await Promise.all(
        filesToScan.map(async (file) => {
          const filePath = '.github/workflows/' + file.name
          const result = await safely(() =>
            client.rest.repos.getContent({ owner, repo: name, path: filePath, ref: defaultBranch }),
          )
          if (!result.value || !isWorkflowFileContent(result.value.data)) {
            return {
              filePath,
              findings: [] as Finding[],
              coverageIssue: result.rateLimited
                ? ('rate-limited' as const)
                : result.failed
                  ? ('unavailable' as const)
                  : ('limited' as const),
              oversized: false,
            }
          }
          const encodedContent = result.value.data.content
          const compactContent = encodedContent.replace(/\s/g, '')
          if (
            result.value.data.encoding !== 'base64' ||
            compactContent.length > Math.ceil((MAX_WORKFLOW_FILE_BYTES * 4) / 3)
          ) {
            return {
              filePath,
              findings: [] as Finding[],
              coverageIssue: 'limited' as const,
              oversized: true,
            }
          }
          const source = Buffer.from(compactContent, 'base64').toString('utf8')
          if (Buffer.byteLength(source, 'utf8') > MAX_WORKFLOW_FILE_BYTES) {
            return {
              filePath,
              findings: [] as Finding[],
              coverageIssue: 'limited' as const,
              oversized: true,
            }
          }
          return {
            filePath,
            findings: auditWorkflowYaml(repo, filePath, source, observedAt),
            coverageIssue: undefined,
            oversized: false,
          }
        }),
      )
      for (const result of fileResults) {
        findings.push(...result.findings)
        if (result.oversized)
          findings.push(workflowFileTooLargeFinding(repo, result.filePath, observedAt))
      }
      const incompleteFiles = fileResults.filter(
        (result) => result.coverageIssue && !result.oversized,
      )
      if (incompleteFiles.length > 0) {
        const coverageIssue = incompleteFiles.some(
          (result) => result.coverageIssue === 'rate-limited',
        )
          ? 'rate-limited'
          : incompleteFiles.some((result) => result.coverageIssue === 'unavailable')
            ? 'unavailable'
            : 'limited'
        const title =
          coverageIssue === 'rate-limited'
            ? 'GitHub rate-limited some workflow files'
            : coverageIssue === 'limited'
              ? 'Some workflow files could not be analyzed'
              : 'Some workflow files could not be reviewed'
        findings.push(
          workflowAuditUnavailableFinding(
            repo,
            'files-unavailable',
            title,
            incompleteFiles.length +
              ' workflow file' +
              (incompleteFiles.length === 1 ? ' could' : 's could') +
              (coverageIssue === 'rate-limited'
                ? ' not be read before GitHub applied a rate limit.'
                : coverageIssue === 'limited'
                  ? ' not be analyzed. Results for those files are unknown.'
                  : ' not be read. Results for those files are unknown.'),
            coverageIssue === 'rate-limited'
              ? 'Wait for GitHub’s rate-limit cooldown to pass, then scan again.'
              : coverageIssue === 'limited'
                ? 'Review these workflow files manually or reduce their size, then scan again.'
                : 'Check Contents read access for this repository, then scan again.',
            observedAt,
            coverageIssue,
          ),
        )
      }
      if (workflowFiles.length > MAX_WORKFLOW_FILES) {
        findings.push(
          workflowAuditUnavailableFinding(
            repo,
            'file-limit',
            'Workflow scan reached its file limit',
            'Only the first ' +
              MAX_WORKFLOW_FILES +
              ' workflow files were reviewed; additional workflow files are unknown.',
            'Review the remaining workflow files manually.',
            observedAt,
            'limited',
          ),
        )
      }
    } else if (
      workflowDirectory?.value ||
      (workflowDirectory?.failed && workflowDirectory.status !== 404)
    ) {
      findings.push(
        workflowAuditUnavailableFinding(
          repo,
          'directory-unavailable',
          'Workflow definitions could not be reviewed',
          'The workflow directory could not be read. Results are unknown.',
          workflowDirectory?.rateLimited
            ? 'Wait for GitHub’s rate-limit cooldown to pass, then scan again.'
            : 'Check repository Contents access and connectivity, then scan again.',
          observedAt,
          workflowDirectory?.rateLimited ? 'rate-limited' : 'unavailable',
        ),
      )
    }
  }

  if (contentsResult.value && Array.isArray(contentsResult.value.data)) {
    const dependencyEcosystems = detectDependabotEcosystems([
      ...contentsResult.value.data.filter((item) => item.type === 'file').map((item) => item.name),
      ...workflowFilePaths,
    ])
    if (dependencyEcosystems.length > 0) {
      const dependabotConfigExists =
        githubDirectory?.value &&
        Array.isArray(githubDirectory.value.data) &&
        githubDirectory.value.data.some((item) =>
          ['dependabot.yml', 'dependabot.yaml'].includes(item.name.toLowerCase()),
        )
      const dependabotConfigIsMissing =
        !hasGithubDirectory ||
        (githubDirectory?.value &&
          Array.isArray(githubDirectory.value.data) &&
          !dependabotConfigExists) ||
        (githubDirectory?.failed && githubDirectory.status === 404)

      if (dependabotConfigIsMissing) {
        const after = createDependabotConfig(dependencyEcosystems)
        findings.push({
          id: `${id}-dependabot-config`,
          repositoryId: id,
          repositoryName: `${owner}/${name}`,
          category: 'dependencies',
          severity: 'low',
          title: 'Enable automated dependency updates',
          summary: `No Dependabot config was found for ${dependencyEcosystems.length} detected package ecosystem${dependencyEcosystems.length === 1 ? '' : 's'}.`,
          observedAt,
          sourceUrl: `${htmlUrl}/security/dependabot`,
          rationale:
            'Dependabot can propose dependency updates when a repository has a configuration for its package manifests and GitHub Actions.',
          recommendedAction:
            'Review the generated ecosystem list and weekly schedule, then open a pull request if they fit this repository.',
          confidence: 'high',
          evidence: dependencyEcosystems.map(({ packageEcosystem, filePath }) => ({
            label: `${packageEcosystem} manifest`,
            detail: `Detected ${filePath} in the repository root or GitHub workflow directory.`,
            filePath,
          })),
          fixPreview: {
            filePath: '.github/dependabot.yml',
            before: '',
            after,
            explanation:
              'Adds weekly update checks for the detected ecosystems. GitHub will propose dependency pull requests; this change does not update or merge dependencies.',
          },
        })
      } else if (!dependabotConfigExists) {
        const unavailable = unavailableFinding(
          repo,
          'dependencies',
          requestFailureMessage(
            githubDirectory ?? { forbidden: false, rateLimited: false },
            'Dependabot configuration could not be checked because .github is not readable.',
            'Dependabot configuration could not be checked, so setup status is unknown.',
          ),
          githubDirectory?.rateLimited ? 'rate-limited' : 'unavailable',
        )
        findings.push({
          ...unavailable,
          id: `${id}-dependabot-config-unavailable`,
          title: 'Dependabot setup could not be checked',
          sourceUrl: `${htmlUrl}/tree/${encodeURIComponent(defaultBranch)}/.github`,
          recommendedAction:
            'Check Contents read access and connectivity for this repository, then scan again.',
        })
      }
    }
  }

  if (workflowResult.value) {
    const runs = workflowResult.value.data.workflow_runs
    const runsByWorkflow = new Map<number, typeof runs>()
    for (const run of runs) {
      const workflowRuns = runsByWorkflow.get(run.workflow_id) ?? []
      workflowRuns.push(run)
      runsByWorkflow.set(run.workflow_id, workflowRuns)
    }

    for (const [workflowId, workflowRuns] of runsByWorkflow) {
      workflowRuns.sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
      const completedRuns = workflowRuns.filter((run) => run.status === 'completed')
      const latest = completedRuns[0]
      if (!latest || !isFailedWorkflowConclusion(latest.conclusion)) continue

      let consecutiveFailures = 0
      for (const run of completedRuns) {
        if (!isFailedWorkflowConclusion(run.conclusion)) break
        consecutiveFailures += 1
      }

      findings.push({
        id: `${id}-workflow-${workflowId}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'workflows',
        severity: consecutiveFailures >= 3 ? 'high' : 'medium',
        title:
          consecutiveFailures >= 3
            ? `${latest.name} has ${consecutiveFailures} consecutive unsuccessful runs`
            : `${latest.name} has an unsuccessful latest completed run`,
        summary: `The latest completed run ended with ${latest.conclusion} on ${latest.head_branch}.`,
        observedAt: latest.updated_at,
        sourceUrl: latest.html_url,
        rationale:
          'The latest completed run for this workflow did not pass, so its automated check needs attention.',
        recommendedAction: 'Open the run and inspect its job logs.',
        confidence: 'high',
        evidence: [
          {
            label: `Latest run #${latest.run_number}`,
            detail: `${latest.name} · ${latest.event} · ${latest.conclusion} · ${latest.head_sha.slice(0, 7)}`,
            sourceUrl: latest.html_url,
          },
        ],
      })
    }

    if (runs.length === MAX_WORKFLOW_RUNS) {
      const historyLimit = unavailableFinding(
        repo,
        'workflows',
        `Only the ${MAX_WORKFLOW_RUNS} most recent default-branch workflow runs were reviewed. Older workflows may be outside this scan window.`,
        'limited',
      )
      findings.push({
        ...historyLimit,
        id: `${id}-workflow-history-limited`,
        title: 'Workflow history is limited to recent runs',
        sourceUrl: `${htmlUrl}/actions`,
        recommendedAction:
          'Open Actions in GitHub and review workflows whose latest runs may be older than the recent scan window.',
      })
    }
  } else if (workflowResult.failed) {
    findings.push(
      unavailableFinding(
        repo,
        'workflows',
        requestFailureMessage(
          workflowResult,
          'The token does not have Actions read access for this repository.',
          'Workflow runs could not be read from GitHub.',
        ),
        coverageIssueForRequest(workflowResult),
      ),
    )
  }

  const failedChecks = checksResult.checkRuns.filter((check) => check.conclusion === 'failure')
  if (failedChecks.length > 0) {
    findings.push({
      id: `${id}-checks-${defaultBranch}`,
      repositoryId: id,
      repositoryName: `${owner}/${name}`,
      category: 'quality',
      severity: 'medium',
      title: `${failedChecks.length} check${failedChecks.length === 1 ? '' : 's'} failed on ${defaultBranch}`,
      summary: failedChecks
        .slice(0, 3)
        .map((check) => check.name)
        .join(', '),
      observedAt,
      sourceUrl: `${htmlUrl}/tree/${encodeURIComponent(defaultBranch)}`,
      rationale: 'GitHub reports completed checks with a failing conclusion on the default branch.',
      recommendedAction:
        'Review the failed check details and decide whether the default branch needs a fix.',
      confidence: 'high',
      evidence: failedChecks.slice(0, 5).map((check) => ({
        label: check.name,
        detail: `Conclusion: ${check.conclusion}`,
        ...(check.html_url ? { sourceUrl: check.html_url } : {}),
      })),
    })
  }
  if (checksResult.limited) {
    const limited = unavailableFinding(
      repo,
      'quality',
      `Only the first ${MAX_CHECK_RUN_PAGES * CHECK_RUNS_PER_PAGE} check runs were reviewed. Some failed checks may be outside this scan limit.`,
      'limited',
    )
    findings.push({
      ...limited,
      id: `${id}-checks-limited`,
      title: 'Check-run coverage is limited',
      sourceUrl: `${htmlUrl}/tree/${encodeURIComponent(defaultBranch)}`,
      recommendedAction:
        'Open the default branch checks in GitHub and review the remaining results.',
    })
  }
  if (checksResult.failure) {
    findings.push(
      unavailableFinding(
        repo,
        'quality',
        requestFailureMessage(
          checksResult.failure,
          'The token does not have Checks read access for this repository.',
          'Repository checks could not be read from GitHub.',
        ),
        coverageIssueForRequest(checksResult.failure),
      ),
    )
  }

  if (alertsResult.value) {
    const dependabotAlerts = alertsResult.value.data
    const dependabotHasMorePages = hasNextPage(alertsResult.value)
    const prioritizedDependabotAlerts = [...dependabotAlerts].sort(
      (left, right) =>
        severityRank(securityAlertSeverity(right.security_advisory?.severity)) -
        severityRank(securityAlertSeverity(left.security_advisory?.severity)),
    )
    for (const alert of prioritizedDependabotAlerts.slice(0, MAX_DEPENDABOT_ALERTS)) {
      const packageName = alert.dependency.package?.name ?? 'A dependency'
      const advisory = alert.security_advisory
      const severity = securityAlertSeverity(advisory?.severity)
      findings.push({
        id: `${id}-dependabot-${alert.number}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'security',
        severity,
        title: `${packageName} has an open security alert`,
        summary:
          advisory?.summary ?? 'GitHub has reported a security vulnerability in this dependency.',
        observedAt: alert.updated_at,
        sourceUrl: alert.html_url,
        rationale:
          'This alert is open in GitHub Dependabot. The severity comes from the published advisory.',
        recommendedAction:
          'Review the advisory and patched version in GitHub before updating the dependency.',
        confidence: 'high',
        evidence: [
          {
            label: 'Dependabot alert',
            detail: `${advisory?.severity ?? 'Unrated'} · ${alert.dependency.manifest_path}`,
            sourceUrl: alert.html_url,
          },
        ],
      })
    }
    if (dependabotAlerts.length > MAX_DEPENDABOT_ALERTS || dependabotHasMorePages) {
      findings.push(
        boundedListCoverageFinding(repo, observedAt, {
          suffix: 'dependabot-alerts-limited',
          category: 'security',
          title: 'Dependabot alert coverage is limited',
          listName: 'open Dependabot alert',
          returnedCount: dependabotAlerts.length,
          displayLimit: MAX_DEPENDABOT_ALERTS,
          hasMorePages: dependabotHasMorePages,
          sourceUrl: `${htmlUrl}/security/dependabot`,
          recommendedAction:
            'Open the complete Dependabot alert list in GitHub and review results beyond the queue limit.',
        }),
      )
    }
  } else if (alertsResult.failed) {
    findings.push(
      unavailableFinding(
        repo,
        'security',
        requestFailureMessage(
          alertsResult,
          'Dependabot alerts are unavailable to this token for this repository.',
          'Dependabot alerts could not be read from GitHub.',
        ),
        coverageIssueForRequest(alertsResult),
      ),
    )
  }

  if (codeScanningResult.value) {
    const securityCodeScanningAlerts = codeScanningResult.value.data.filter(
      (alert) =>
        alert.rule.security_severity_level != null || alert.rule.tags?.includes('security'),
    )
    const codeScanningHasMorePages = hasNextPage(codeScanningResult.value)
    const prioritizedCodeScanningAlerts = [...securityCodeScanningAlerts].sort(
      (left, right) =>
        severityRank(securityAlertSeverity(right.rule.security_severity_level)) -
        severityRank(securityAlertSeverity(left.rule.security_severity_level)),
    )

    for (const alert of prioritizedCodeScanningAlerts.slice(0, MAX_CODE_SCANNING_ALERTS)) {
      const instance = alert.most_recent_instance
      const location = instance?.location
      const severityLevel = alert.rule.security_severity_level
      const severity = securityAlertSeverity(severityLevel)
      const ruleName = alert.rule.name || alert.rule.id || 'Security finding'
      const locationDetail = location
        ? `${location.path}${location.start_line ? `:${location.start_line}` : ''}`
        : 'Location unavailable'

      findings.push({
        id: `${id}-code-scanning-${alert.number}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'security',
        severity,
        title: `${alert.tool.name}: ${ruleName}`,
        summary: alert.rule.description || 'GitHub reports an open code scanning alert.',
        observedAt: alert.updated_at ?? observedAt,
        sourceUrl: alert.html_url,
        rationale:
          'GitHub code scanning reports this security rule at the current default-branch location.',
        recommendedAction:
          'Review the alert and affected code in GitHub, then decide whether to fix or dismiss it there.',
        confidence: 'high',
        evidence: [
          {
            label: `${alert.tool.name} alert #${alert.number}`,
            detail: `${alert.rule.id} · ${severityLevel ?? 'severity not provided'} · ${locationDetail}`,
            sourceUrl: alert.html_url,
            ...(location ? { filePath: location.path } : {}),
          },
        ],
      })
    }
    if (securityCodeScanningAlerts.length > MAX_CODE_SCANNING_ALERTS || codeScanningHasMorePages) {
      findings.push(
        boundedListCoverageFinding(repo, observedAt, {
          suffix: 'code-scanning-limited',
          category: 'security',
          title: 'Code-scanning alert coverage is limited',
          listName: 'open code-scanning security alert',
          returnedCount: securityCodeScanningAlerts.length,
          displayLimit: MAX_CODE_SCANNING_ALERTS,
          hasMorePages: codeScanningHasMorePages,
          sourceUrl: `${htmlUrl}/security/code-scanning`,
          recommendedAction:
            'Open the complete code-scanning alert list in GitHub and review results beyond the queue limit.',
        }),
      )
    }
  } else if (codeScanningResult.failed) {
    const codeScanningFinding = unavailableFinding(
      repo,
      'security',
      codeScanningResult.rateLimited
        ? 'GitHub rate-limited code-scanning alert reads for this repository.'
        : codeScanningResult.status === 403
          ? 'Grant this token Code scanning alerts: read access to include GitHub code scanning results.'
          : 'GitHub code scanning may be disabled for this repository, or its alerts are unavailable to this token.',
      coverageIssueForRequest(codeScanningResult),
    )
    findings.push({
      ...codeScanningFinding,
      id: `${id}-code-scanning-unavailable`,
      title: codeScanningResult.rateLimited
        ? 'GitHub rate-limited code scanning alerts'
        : 'Code scanning alerts could not be read',
      sourceUrl: `${htmlUrl}/security/code-scanning`,
      recommendedAction: codeScanningResult.rateLimited
        ? 'Wait for GitHub’s rate-limit cooldown to pass, then scan again.'
        : 'Check whether code scanning is enabled and, if it is, grant the token Code scanning alerts: read access.',
    })
  }

  if (secretScanningResult.value) {
    const secretResponse = secretScanningResult.value
    const returnedAlertCount = secretResponse.data.length
    const secretScanningHasMorePages = hasNextPage(secretResponse)
    const secretAlerts = secretResponse.data.map((alert) => ({
      number: alert.number,
      secretType: alert.secret_type_display_name || alert.secret_type || 'Secret',
      validity: alert.validity,
      htmlUrl: alert.html_url,
      observedAt: alert.updated_at ?? alert.created_at ?? observedAt,
      location: secretAlertFileLocation(alert.first_location_detected),
    }))
    secretResponse.data.length = 0
    secretScanningResult.value = undefined

    const prioritizedSecretAlerts = [...secretAlerts].sort(
      (left, right) =>
        severityRank(secretAlertSeverity(right.validity)) -
        severityRank(secretAlertSeverity(left.validity)),
    )
    for (const alert of prioritizedSecretAlerts.slice(0, MAX_SECRET_SCANNING_ALERTS)) {
      const locationDetail = alert.location
        ? `${alert.location.path}${alert.location.startLine ? `:${alert.location.startLine}` : ''}`
        : 'Location unavailable'
      const severity = secretAlertSeverity(alert.validity)

      findings.push({
        id: `${id}-secret-scanning-${alert.number}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'security',
        severity,
        title: `${alert.secretType} may be exposed`,
        summary:
          'GitHub has an unresolved secret-scanning alert. The matched value is not shown or saved.',
        observedAt: alert.observedAt,
        sourceUrl: alert.htmlUrl,
        rationale:
          'GitHub identified a credential-like value that has not been resolved in secret scanning.',
        recommendedAction:
          'Open the alert in GitHub. If the credential is real, revoke or rotate it and remove it from affected history as appropriate.',
        confidence: 'high',
        evidence: [
          {
            label: `Secret scanning alert #${alert.number}`,
            detail: `${alert.validity ?? 'Validity unknown'} · ${locationDetail}`,
            sourceUrl: alert.htmlUrl,
            ...(alert.location ? { filePath: alert.location.path } : {}),
          },
        ],
      })
    }

    if (returnedAlertCount > MAX_SECRET_SCANNING_ALERTS || secretScanningHasMorePages) {
      findings.push(
        boundedListCoverageFinding(repo, observedAt, {
          suffix: 'secret-scanning-limited',
          category: 'security',
          title: 'Secret-scanning results are limited',
          listName: 'open secret-scanning alert',
          returnedCount: returnedAlertCount,
          displayLimit: MAX_SECRET_SCANNING_ALERTS,
          hasMorePages: secretScanningHasMorePages,
          sourceUrl: `${htmlUrl}/security/secret-scanning`,
          recommendedAction:
            'Open the complete secret-scanning alert list in GitHub and review results beyond the queue limit.',
        }),
      )
    }
  } else if (secretScanningResult.failed) {
    const secretScanningUnavailable = unavailableFinding(
      repo,
      'security',
      requestFailureMessage(
        secretScanningResult,
        'Secret scanning alerts need Secret scanning alerts: read access and a repository administrator account.',
        'GitHub did not provide secret-scanning alert data for this repository.',
      ),
      coverageIssueForRequest(secretScanningResult),
    )
    findings.push({
      ...secretScanningUnavailable,
      id: `${id}-secret-scanning-unavailable`,
      title: secretScanningResult.rateLimited
        ? 'GitHub rate-limited secret-scanning alerts'
        : 'Secret-scanning alerts could not be read',
      sourceUrl: `${htmlUrl}/security/secret-scanning`,
      recommendedAction: secretScanningResult.rateLimited
        ? 'Wait for GitHub’s rate-limit cooldown to pass, then scan again.'
        : secretScanningResult.status === 403
          ? 'Grant Secret scanning alerts: read access and connect with a repository administrator account, then scan again.'
          : secretScanningResult.status === 404
            ? 'GitHub does not provide this alert endpoint for public repositories or repositories where secret scanning is disabled. Confirm whether the repository is eligible, then scan again.'
            : 'Confirm secret scanning is enabled and that GitHub supports alert access for this repository, then scan again.',
    })
  }

  if (dependencyPrsResult.value) {
    const updatePullRequests = dependencyPrsResult.value.data.filter((pullRequest) =>
      /^(dependabot|renovate)\//i.test(pullRequest.head.ref),
    )
    const dependencyPrsHaveMorePages = hasNextPage(dependencyPrsResult.value)
    const stalePullRequestCutoff = now.getTime() - 14 * 24 * 60 * 60 * 1000
    const prioritizedUpdatePullRequests = [...updatePullRequests].sort((left, right) => {
      const leftUpdatedAt = Date.parse(left.updated_at)
      const rightUpdatedAt = Date.parse(right.updated_at)
      const leftIsStale = leftUpdatedAt < stalePullRequestCutoff
      const rightIsStale = rightUpdatedAt < stalePullRequestCutoff
      return (
        Number(rightIsStale) - Number(leftIsStale) ||
        (Number.isFinite(leftUpdatedAt) && Number.isFinite(rightUpdatedAt)
          ? leftUpdatedAt - rightUpdatedAt
          : 0)
      )
    })
    for (const pullRequest of prioritizedUpdatePullRequests.slice(0, MAX_DEPENDENCY_UPDATE_PRS)) {
      findings.push({
        id: `${id}-dependency-pr-${pullRequest.number}`,
        repositoryId: id,
        repositoryName: `${owner}/${name}`,
        category: 'dependencies',
        severity:
          now.getTime() - Date.parse(pullRequest.updated_at) > 14 * 24 * 60 * 60 * 1000
            ? 'medium'
            : 'low',
        title: 'A dependency update is waiting for review',
        summary: pullRequest.title,
        observedAt: pullRequest.updated_at,
        sourceUrl: pullRequest.html_url,
        rationale:
          'An open Dependabot or Renovate pull request contains an available dependency update.',
        recommendedAction: 'Review the changelog and checks before merging or closing the update.',
        confidence: 'high',
        evidence: [
          {
            label: `Update pull request #${pullRequest.number}`,
            detail: `${pullRequest.head.ref} · updated ${new Date(pullRequest.updated_at).toLocaleDateString('en-US')}`,
            sourceUrl: pullRequest.html_url,
          },
        ],
      })
    }
    if (updatePullRequests.length > MAX_DEPENDENCY_UPDATE_PRS || dependencyPrsHaveMorePages) {
      findings.push(
        boundedListCoverageFinding(repo, observedAt, {
          suffix: 'dependency-prs-limited',
          category: 'dependencies',
          title: 'Dependency update pull request coverage is limited',
          listName: 'open dependency update pull request',
          returnedCount: updatePullRequests.length,
          displayLimit: MAX_DEPENDENCY_UPDATE_PRS,
          hasMorePages: dependencyPrsHaveMorePages,
          sourceUrl: `${htmlUrl}/pulls`,
          recommendedAction:
            'Open the pull request list in GitHub and review Dependabot or Renovate updates beyond the queue limit.',
        }),
      )
    }
  } else if (dependencyPrsResult.failed) {
    findings.push(
      unavailableFinding(
        repo,
        'dependencies',
        requestFailureMessage(
          dependencyPrsResult,
          'The token does not have Pull requests read access for this repository.',
          'Open dependency update pull requests could not be read from GitHub.',
        ),
        coverageIssueForRequest(dependencyPrsResult),
      ),
    )
  }

  const issueRecords = issuesResult.value?.data ?? []
  const issues = issueRecords.filter((issue) => !('pull_request' in issue))
  const staleIssues = issues.filter(
    (issue) => now.getTime() - Date.parse(issue.updated_at) >= THREE_DAYS,
  )
  const oldIssues = staleIssues.slice(0, MAX_ISSUE_THREADS_TO_READ)
  const latestListedIssue = issueRecords[issueRecords.length - 1]
  const latestListedIssueAt = latestListedIssue
    ? Date.parse(latestListedIssue.updated_at)
    : Number.NaN
  const hasMorePotentiallyStaleIssues =
    hasNextPage(issuesResult.value) &&
    (!Number.isFinite(latestListedIssueAt) || now.getTime() - latestListedIssueAt >= THREE_DAYS)
  const issueCoverageIsLimited =
    staleIssues.length > MAX_ISSUE_THREADS_TO_READ || hasMorePotentiallyStaleIssues
  const threads = await Promise.all(
    oldIssues.map(async (issue) => {
      if (issue.comments === 0) {
        return {
          issue,
          latestComment: undefined,
          commentCount: 0,
          needsReply: true,
          commentsUnavailable: false,
          commentsRateLimited: false,
        }
      }
      const result = await safely(() =>
        client.rest.issues.listComments({
          owner,
          repo: name,
          issue_number: issue.number,
          sort: 'created',
          direction: 'desc',
          per_page: 1,
        }),
      )
      const comments = result.value?.data ?? []
      const latestComment = comments[0]
      const commentCount = issue.comments ?? comments.length
      const latestAuthor = latestComment?.user?.login
      const maintainerReplied = Boolean(
        latestAuthor && (latestAuthor === owner || latestAuthor === accountLogin),
      )
      const needsReply = !maintainerReplied
      return {
        issue,
        latestComment,
        commentCount,
        needsReply,
        commentsUnavailable: result.failed || (commentCount > 0 && !latestComment),
        commentsRateLimited: result.rateLimited,
      }
    }),
  )
  for (const {
    issue,
    latestComment,
    commentCount,
    needsReply,
    commentsUnavailable,
    commentsRateLimited,
  } of threads) {
    if (commentsUnavailable) {
      findings.push(
        unavailableFinding(
          repo,
          'issues',
          commentsRateLimited
            ? 'GitHub rate-limited issue comment reads, so unanswered threads are not inferred.'
            : 'Issue comments could not be read, so unanswered threads are not inferred.',
          commentsRateLimited ? 'rate-limited' : 'unavailable',
        ),
      )
      break
    }
    if (!needsReply) continue
    const lastActivityAt = latestComment?.updated_at ?? issue.updated_at
    findings.push({
      id: `${id}-issue-${issue.number}`,
      repositoryId: id,
      repositoryName: `${owner}/${name}`,
      category: 'issues',
      severity:
        now.getTime() - Date.parse(lastActivityAt) > 14 * 24 * 60 * 60 * 1000 ? 'medium' : 'low',
      title: `Issue #${issue.number} may need a maintainer reply`,
      summary: issue.title,
      observedAt,
      lastActivityAt,
      sourceUrl: issue.html_url,
      rationale:
        'The issue has been inactive for at least three days, and its latest visible comment is not from the repository owner or connected account.',
      recommendedAction: 'Read the full issue and comment thread in GitHub before replying.',
      confidence: accountLogin ? 'medium' : 'low',
      evidence: [
        {
          label: `Issue #${issue.number}`,
          detail: `${commentCount} comment${commentCount === 1 ? '' : 's'} · last activity ${new Date(lastActivityAt).toLocaleDateString('en-US')}`,
          sourceUrl: issue.html_url,
        },
      ],
    })
  }

  if (issuesResult.failed)
    findings.push(
      unavailableFinding(
        repo,
        'issues',
        requestFailureMessage(
          issuesResult,
          'The token does not have Issues read access for this repository.',
          'Open issues could not be read from GitHub.',
        ),
        coverageIssueForRequest(issuesResult),
      ),
    )
  if (issueCoverageIsLimited) findings.push(issueCoverageLimitFinding(repo, observedAt))
  return findings
}

export async function createRemediationPullRequest(
  client: GitHubClient,
  repo: Repository,
  finding: Finding,
): Promise<PullRequestResult> {
  const preview = finding.fixPreview
  const ecosystems = detectDependabotEcosystems(
    finding.evidence.flatMap((evidence) => (evidence.filePath ? [evidence.filePath] : [])),
  )
  const isContributingFix =
    finding.category === 'documentation' &&
    preview?.filePath === 'CONTRIBUTING.md' &&
    preview.before === '' &&
    preview.after === CONTRIBUTING_STARTER
  const isDependabotFix =
    finding.id === `${repo.id}-dependabot-config` &&
    finding.category === 'dependencies' &&
    finding.title === 'Enable automated dependency updates' &&
    preview?.filePath === '.github/dependabot.yml' &&
    preview.before === '' &&
    ecosystems.length > 0 &&
    preview.after === createDependabotConfig(ecosystems)

  if (!preview || (!isContributingFix && !isDependabotFix)) {
    return { ok: false, error: 'This finding does not contain a supported safe starter fix.' }
  }

  const plan = isContributingFix
    ? {
        branchPrefix: 'add-contributing',
        commitMessage: 'docs: add a starter contribution guide',
        pullRequestTitle: 'docs: add a starter CONTRIBUTING.md',
        conflictDirectory: '',
        conflictFileNames: ['CONTRIBUTING.md'],
        pullRequestBody: [
          '## Summary',
          '',
          'Adds a starter CONTRIBUTING.md suggested by Maintainer Desk.',
          '',
          '## Before merging',
          '',
          '- Review the setup and test instructions against this repository.',
          '- Replace generic steps with verified project-specific commands.',
          '- Edit or close this pull request if the guide does not fit.',
          '',
          'Created only after a maintainer reviewed the local preview and confirmed this action.',
        ],
      }
    : {
        branchPrefix: 'configure-dependabot',
        commitMessage: 'chore: configure weekly Dependabot updates',
        pullRequestTitle: 'chore: enable weekly Dependabot updates',
        conflictDirectory: '.github',
        conflictFileNames: ['dependabot.yaml', 'dependabot.yml'],
        pullRequestBody: [
          '## Summary',
          '',
          `Adds a reviewed weekly Dependabot configuration for: ${ecosystems.map(({ packageEcosystem }) => packageEcosystem).join(', ')}.`,
          '',
          '## Before merging',
          '',
          '- Review the detected package ecosystems and weekly schedule.',
          '- GitHub may open dependency update pull requests after this configuration is merged.',
          '- Maintainer Desk does not update dependencies or merge those pull requests.',
          '',
          'Created only after a maintainer reviewed the local preview and confirmed this action.',
        ],
      }
  const { owner, name } = repo
  let branch: string | null = null

  try {
    const directoryContents = await client.rest.repos.getContent({
      owner,
      repo: name,
      path: plan.conflictDirectory,
      ref: repo.defaultBranch,
    })
    const directoryData: unknown = directoryContents.data
    if (!Array.isArray(directoryData))
      return { ok: false, error: 'Could not confirm that the target file is still missing.' }
    const directoryEntries = directoryData as Array<{ name: string }>
    const existingName = plan.conflictFileNames.find((fileName) =>
      directoryEntries.some((item) => item.name.toLowerCase() === fileName.toLowerCase()),
    )
    if (existingName)
      return {
        ok: false,
        error: `${plan.conflictDirectory ? `${plan.conflictDirectory}/` : ''}${existingName} now exists. Scan again before creating a pull request.`,
      }
  } catch (error) {
    if (!(
      typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      (error as { status?: number }).status === 404
    )) {
      return { ok: false, error: 'Could not confirm that the target file is still missing.' }
    }
  }

  try {
    const base = await client.rest.git.getRef({
      owner,
      repo: name,
      ref: `heads/${repo.defaultBranch}`,
    })
    branch = `maintainer-desk/${plan.branchPrefix}-${randomUUID().slice(0, 8)}`
    await client.rest.git.createRef({
      owner,
      repo: name,
      ref: `refs/heads/${branch}`,
      sha: base.data.object.sha,
    })
    await client.rest.repos.createOrUpdateFileContents({
      owner,
      repo: name,
      path: preview.filePath,
      branch,
      message: plan.commitMessage,
      content: Buffer.from(preview.after, 'utf8').toString('base64'),
    })
    const pullRequest = await client.rest.pulls.create({
      owner,
      repo: name,
      title: plan.pullRequestTitle,
      head: branch,
      base: repo.defaultBranch,
      body: plan.pullRequestBody.join('\n'),
    })
    return { ok: true, url: pullRequest.data.html_url, branch }
  } catch (error) {
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? Number((error as { status: number }).status)
        : 0
    if (status === 401 || status === 403)
      return {
        ok: false,
        error:
          'GitHub denied this write. The one-time token needs Contents and Pull requests write permission for this selected repository.',
      }
    if (status === 422)
      return {
        ok: false,
        error:
          'GitHub rejected the change. The default branch may have changed; scan again and review the current file.',
      }
    return {
      ok: false,
      error: branch
        ? `The branch ${branch} may have been created, but the pull request could not be completed. Check GitHub before retrying.`
        : 'Could not create the pull request. Check GitHub access and try again.',
    }
  }
}
