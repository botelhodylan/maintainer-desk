import { parseDocument } from 'yaml'
import type { Finding, Repository } from './types'

const MAX_YAML_ALIASES = 20
const UNTRUSTED_RUN_EXPRESSION =
  /\$\{\{\s*github\.(?:head_ref|event\.(?:pull_request\.(?:title|body|head\.(?:ref|label))|issue\.(?:title|body)|comment\.body|review\.body|review_comment\.body))/i
const PULL_REQUEST_HEAD_EXPRESSION =
  /\$\{\{\s*github\.(?:head_ref|event\.pull_request(?:\.head\.(?:sha|ref)|\.number)?)/i

type WorkflowObject = Record<string, unknown>

function isObject(value: unknown): value is WorkflowObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function visitObjects(value: unknown, visit: (object: WorkflowObject) => void): void {
  const visited = new Set<object>()
  const visitValue = (current: unknown): void => {
    if (Array.isArray(current)) {
      for (const item of current) visitValue(item)
      return
    }
    if (!isObject(current) || visited.has(current)) return
    visited.add(current)
    visit(current)
    for (const child of Object.values(current)) visitValue(child)
  }
  visitValue(value)
}

function hasPullRequestTarget(value: unknown): boolean {
  if (typeof value === 'string') return value === 'pull_request_target'
  if (Array.isArray(value)) return value.includes('pull_request_target')
  return isObject(value) && Object.hasOwn(value, 'pull_request_target')
}

function isImmutableActionReference(reference: string): boolean {
  if (reference.startsWith('./')) return true
  if (reference.startsWith('docker://')) return /@sha256:[a-f0-9]{64}$/i.test(reference)
  return /@[a-f0-9]{40}$/i.test(reference)
}

function workflowUrl(repo: Repository, filePath: string): string {
  const encodedBranch = encodeURIComponent(repo.defaultBranch)
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/')
  return repo.htmlUrl + '/blob/' + encodedBranch + '/' + encodedPath
}

function finding(
  repo: Repository,
  filePath: string,
  rule: string,
  title: string,
  summary: string,
  severity: Finding['severity'],
  recommendedAction: string,
  observedAt: string,
  coverageIssue?: NonNullable<Finding['coverageIssue']>,
): Finding {
  const fileId = filePath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return {
    id: repo.id + '-workflow-' + fileId + '-' + rule,
    repositoryId: repo.id,
    repositoryName: repo.owner + '/' + repo.name,
    category: 'security',
    severity,
    title,
    summary,
    observedAt,
    sourceUrl: workflowUrl(repo, filePath),
    rationale:
      'This finding comes from a local static review of a GitHub Actions workflow definition.',
    recommendedAction,
    confidence: 'medium',
    ...(coverageIssue ? { coverageIssue } : {}),
    evidence: [
      {
        label: 'Workflow definition',
        detail: 'Rule: ' + rule + '. Repository file contents are not included in this finding.',
        filePath,
        sourceUrl: workflowUrl(repo, filePath),
      },
    ],
  }
}

export function auditWorkflowYaml(
  repo: Repository,
  filePath: string,
  source: string,
  observedAt: string,
): Finding[] {
  let workflow: unknown
  try {
    const document = parseDocument(source, { uniqueKeys: true, version: '1.2' })
    if (document.errors.length > 0) throw new Error('Invalid workflow YAML')
    workflow = document.toJS({ maxAliasCount: MAX_YAML_ALIASES })
  } catch {
    return [
      finding(
        repo,
        filePath,
        'yaml-unavailable',
        'A workflow file could not be analyzed',
        'The local YAML parser could not safely analyze this workflow. Review its configuration manually.',
        'low',
        'Check the workflow syntax and scan again.',
        observedAt,
        'limited',
      ),
    ]
  }
  if (!isObject(workflow)) return []

  const findings: Finding[] = []
  const permissions = [workflow.permissions]
  if (isObject(workflow.jobs)) {
    permissions.push(
      ...Object.values(workflow.jobs).flatMap((job) => (isObject(job) ? [job.permissions] : [])),
    )
  }
  if (
    permissions.some((value) => typeof value === 'string' && value.toLowerCase() === 'write-all')
  ) {
    findings.push(
      finding(
        repo,
        filePath,
        'write-all-permissions',
        'Workflow grants write access to every permission',
        'This workflow uses write-all instead of limiting the token to permissions it needs.',
        'high',
        'Replace write-all with the smallest explicit set of read and write permissions required by each job.',
        observedAt,
      ),
    )
  }

  let mutableReferenceCount = 0
  let untrustedCheckout = false
  let untrustedRunInterpolation = false
  visitObjects(workflow, (object) => {
    if (typeof object.uses === 'string' && !isImmutableActionReference(object.uses)) {
      mutableReferenceCount += 1
    }
    if (
      typeof object.uses === 'string' &&
      /^actions\/checkout(?:\/|@)/i.test(object.uses) &&
      isObject(object.with) &&
      typeof object.with.ref === 'string' &&
      PULL_REQUEST_HEAD_EXPRESSION.test(object.with.ref)
    ) {
      untrustedCheckout = true
    }
    if (typeof object.run === 'string' && UNTRUSTED_RUN_EXPRESSION.test(object.run)) {
      untrustedRunInterpolation = true
    }
  })
  if (mutableReferenceCount > 0) {
    findings.push(
      finding(
        repo,
        filePath,
        'actions-not-sha-pinned',
        'Pin GitHub Actions to full commit SHAs',
        mutableReferenceCount +
          ' action or reusable workflow reference' +
          (mutableReferenceCount === 1 ? ' uses' : 's use') +
          ' a mutable version reference.',
        'medium',
        'Review each action and reusable workflow, then pin trusted sources to a verified full-length commit SHA.',
        observedAt,
      ),
    )
  }

  const targetEvent = hasPullRequestTarget(workflow.on)
  if (untrustedCheckout) {
    findings.push(
      finding(
        repo,
        filePath,
        'pull-request-target-checkout',
        'Privileged workflow checks out pull request code',
        'A pull_request_target workflow checks out a contributor-controlled pull request head.',
        'high',
        'Keep privileged workflows on the base revision. Run untrusted pull request code in a separate pull_request workflow without secrets or write permissions.',
        observedAt,
      ),
    )
  }
  if (untrustedRunInterpolation) {
    findings.push(
      finding(
        repo,
        filePath,
        'pull-request-target-interpolation',
        'Untrusted event text is interpolated into a shell command',
        'A workflow run command directly interpolates text controlled by an issue or pull request author.',
        'high',
        'Pass untrusted values through environment variables and validate them before use; avoid shell interpolation of event text.',
        observedAt,
      ),
    )
  }
  if (targetEvent && !untrustedCheckout && !untrustedRunInterpolation) {
    findings.push(
      finding(
        repo,
        filePath,
        'pull-request-target-review',
        'Review the permissions of this pull_request_target workflow',
        'This event runs with access to the base repository context, so its jobs and permissions need careful review.',
        'medium',
        'Grant only the permissions needed, avoid executing contributor-controlled code, and keep untrusted values out of shell commands.',
        observedAt,
      ),
    )
  }
  return findings
}
