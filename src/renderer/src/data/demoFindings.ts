import type { Finding, Repository } from '../../../core/types'
import { createDependabotConfig, detectDependabotEcosystems } from '../../../core/dependabotConfig'

const demoDependabotEcosystems = detectDependabotEcosystems([
  'package.json',
  '.github/workflows/ci.yml',
])

export const demoRepositories: Repository[] = [
  {
    id: 'repo-101',
    name: 'streamforge',
    owner: 'northstar',
    description: 'A compact event streaming toolkit.',
    private: false,
    defaultBranch: 'main',
    htmlUrl: 'https://github.com/northstar/streamforge',
    updatedAt: '2026-10-11T17:20:00.000Z',
  },
  {
    id: 'repo-102',
    name: 'folio',
    owner: 'amber-labs',
    description: 'A personal publishing workspace.',
    private: true,
    defaultBranch: 'main',
    htmlUrl: 'https://github.com/amber-labs/folio',
    updatedAt: '2026-10-11T16:40:00.000Z',
  },
  {
    id: 'repo-103',
    name: 'first-patch',
    owner: 'learners',
    description: 'A friendly place to learn open-source contribution.',
    private: false,
    defaultBranch: 'main',
    htmlUrl: 'https://github.com/learners/first-patch',
    updatedAt: '2026-10-10T12:05:00.000Z',
  },
]

export const demoFindings: Finding[] = [
  {
    id: 'demo-secret-scanning-alert',
    repositoryId: 'repo-102',
    repositoryName: 'amber-labs/folio',
    category: 'security',
    severity: 'critical',
    title: 'An active GitHub token may be exposed',
    summary:
      'GitHub has an unresolved secret-scanning alert. The matched value is not shown or saved.',
    observedAt: '2026-10-12T11:06:00.000Z',
    sourceUrl: 'https://github.com/amber-labs/folio/security/secret-scanning/12',
    rationale:
      'GitHub identified a credential-like value that has not been resolved in secret scanning.',
    recommendedAction:
      'Open the alert in GitHub. If the credential is real, revoke or rotate it and remove it from affected history as appropriate.',
    confidence: 'high',
    evidence: [
      {
        label: 'Secret scanning alert #12',
        detail: 'active · config/settings.ts:28',
        filePath: 'config/settings.ts',
        sourceUrl: 'https://github.com/amber-labs/folio/security/secret-scanning/12',
      },
    ],
  },
  {
    id: 'demo-security-alert',
    repositoryId: 'repo-102',
    repositoryName: 'amber-labs/folio',
    category: 'security',
    severity: 'critical',
    title: 'A vulnerable dependency needs an update',
    summary: 'A Dependabot alert is open on the default branch.',
    observedAt: '2026-10-12T10:32:00.000Z',
    sourceUrl: 'https://github.com/amber-labs/folio/security/dependabot',
    rationale: 'GitHub reports an open security alert with a patched version available.',
    recommendedAction: 'Review the advisory and the available update before merging.',
    confidence: 'high',
    evidence: [
      {
        label: 'GitHub Dependabot alert',
        detail: 'The alert is open and lists a patched version.',
        sourceUrl: 'https://github.com/amber-labs/folio/security/dependabot',
      },
      {
        label: 'Affected dependency',
        detail: 'Production dependency · direct impact reported by GitHub',
      },
    ],
  },
  {
    id: 'demo-workflow-failure',
    repositoryId: 'repo-101',
    repositoryName: 'northstar/streamforge',
    category: 'workflows',
    severity: 'high',
    title: 'The main branch check is failing',
    summary: 'The test job failed on the three most recent pushes.',
    observedAt: '2026-10-12T09:14:00.000Z',
    sourceUrl: 'https://github.com/northstar/streamforge/actions',
    rationale: 'Repeated failures leave maintainers without a reliable signal for new changes.',
    recommendedAction: 'Open the latest run and inspect the failing test job.',
    confidence: 'high',
    evidence: [
      {
        label: 'Recent workflow runs',
        detail: '3 failed runs in a row · latest run 38 minutes ago.',
        sourceUrl: 'https://github.com/northstar/streamforge/actions',
      },
      {
        label: 'Workflow job',
        detail: 'CI / test (ubuntu-latest, Node.js 24)',
        filePath: '.github/workflows/ci.yml',
      },
    ],
  },
  {
    id: 'demo-dependabot-config',
    repositoryId: 'repo-101',
    repositoryName: 'northstar/streamforge',
    category: 'dependencies',
    severity: 'low',
    title: 'Enable automated dependency updates',
    summary: 'Dependabot is not configured for the npm package and GitHub Actions workflows.',
    observedAt: '2026-10-12T08:42:00.000Z',
    sourceUrl: 'https://github.com/northstar/streamforge/security/dependabot',
    rationale:
      'Dependabot can propose dependency updates when a repository has a configuration for its package manifests and GitHub Actions.',
    recommendedAction:
      'Review the generated ecosystem list and weekly schedule, then open a pull request if they fit this repository.',
    confidence: 'high',
    evidence: demoDependabotEcosystems.map(({ packageEcosystem, filePath }) => ({
      label: `${packageEcosystem} manifest`,
      detail: `Detected ${filePath} in the repository root or GitHub workflow directory.`,
      filePath,
    })),
    fixPreview: {
      filePath: '.github/dependabot.yml',
      before: '',
      after: createDependabotConfig(demoDependabotEcosystems),
      explanation:
        'Adds weekly update checks for the detected ecosystems. GitHub will propose dependency pull requests; this change does not update or merge dependencies.',
    },
  },
  {
    id: 'demo-issue-thread',
    repositoryId: 'repo-103',
    repositoryName: 'learners/first-patch',
    category: 'issues',
    severity: 'medium',
    title: 'A contributor is waiting for a reply',
    summary: 'Issue #184 has a new question and no maintainer response.',
    observedAt: '2026-10-11T15:10:00.000Z',
    lastActivityAt: '2026-10-09T08:45:00.000Z',
    sourceUrl: 'https://github.com/learners/first-patch/issues/184',
    rationale:
      'The latest comment is from the reporter, so the thread may be waiting on a maintainer.',
    recommendedAction: 'Read the full thread and reply if more information is needed.',
    confidence: 'medium',
    evidence: [
      {
        label: 'Issue #184 · Setup question',
        detail: '“I followed the guide but I am not sure which test command to run.”',
        sourceUrl: 'https://github.com/learners/first-patch/issues/184',
      },
      {
        label: 'Conversation activity',
        detail: 'Last reporter comment was 3 days ago.',
      },
    ],
  },
  {
    id: 'demo-docs-gap',
    repositoryId: 'repo-103',
    repositoryName: 'learners/first-patch',
    category: 'documentation',
    severity: 'low',
    title: 'New contributors have no setup guide',
    summary: 'The repository does not include CONTRIBUTING.md.',
    observedAt: '2026-10-12T10:18:00.000Z',
    sourceUrl: 'https://github.com/learners/first-patch',
    rationale: 'A short setup and test guide makes the first contribution easier to complete.',
    recommendedAction: 'Review a starter CONTRIBUTING.md and tailor it to this project.',
    confidence: 'high',
    evidence: [
      {
        label: 'Repository files',
        detail: 'README.md and LICENSE are present; CONTRIBUTING.md is missing.',
        filePath: 'CONTRIBUTING.md',
      },
      {
        label: 'Contribution setup',
        detail: 'No tested setup or test command is linked from the repository root.',
      },
    ],
    fixPreview: {
      filePath: 'CONTRIBUTING.md',
      before: '',
      after:
        '# Contributing\n\n## Set up the project\n\n1. Install the documented prerequisites.\n2. Install dependencies with the project package manager.\n3. Run the tests before opening a pull request.\n\n## Before submitting\n\n- Describe the change and how you verified it.\n- Link related issues when possible.\n',
      explanation:
        'A starter guide makes the first contribution path visible. Review and replace the generic steps before publishing.',
    },
  },
  {
    id: 'demo-quality-check',
    repositoryId: 'repo-101',
    repositoryName: 'northstar/streamforge',
    category: 'quality',
    severity: 'low',
    title: 'No passing test check protects pull requests',
    summary: 'The workflow does not report a successful test check on pull requests.',
    observedAt: '2026-10-11T18:00:00.000Z',
    sourceUrl: 'https://github.com/northstar/streamforge/actions',
    rationale:
      'A required test signal helps catch regressions before a change reaches the default branch.',
    recommendedAction:
      'Review the workflow and enable an appropriate test check for pull requests.',
    confidence: 'medium',
    evidence: [
      {
        label: 'Workflow configuration',
        detail: 'No pull_request test trigger was found in the detected workflow files.',
        filePath: '.github/workflows/ci.yml',
      },
    ],
  },
]
