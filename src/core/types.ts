import { z } from 'zod'

export const findingCategorySchema = z.enum([
  'security',
  'dependencies',
  'workflows',
  'documentation',
  'issues',
  'quality',
])

export const severitySchema = z.enum(['critical', 'high', 'medium', 'low', 'info'])
export const findingCoverageIssueSchema = z.enum(['unavailable', 'rate-limited', 'limited'])

export const evidenceSchema = z.object({
  label: z.string(),
  detail: z.string(),
  sourceUrl: z.string().url().optional(),
  filePath: z.string().optional(),
})

export const findingSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  repositoryName: z.string(),
  category: findingCategorySchema,
  severity: severitySchema,
  title: z.string(),
  summary: z.string(),
  observedAt: z.string().datetime(),
  lastActivityAt: z.string().datetime().optional(),
  sourceUrl: z.string().url().optional(),
  rationale: z.string(),
  recommendedAction: z.string(),
  confidence: z.enum(['high', 'medium', 'low']),
  evidence: z.array(evidenceSchema),
  coverageIssue: findingCoverageIssueSchema.optional(),
  status: z.enum(['open', 'resolved', 'dismissed']).default('open'),
  fixPreview: z
    .object({
      filePath: z.string(),
      before: z.string(),
      after: z.string(),
      explanation: z.string(),
    })
    .optional(),
})

export const repositorySchema = z.object({
  id: z.string(),
  name: z.string(),
  owner: z.string(),
  description: z.string().nullable(),
  private: z.boolean(),
  defaultBranch: z.string(),
  htmlUrl: z.string().url(),
  updatedAt: z.string().datetime(),
})

export type FindingCategory = z.infer<typeof findingCategorySchema>
export type Severity = z.infer<typeof severitySchema>
export type Evidence = z.infer<typeof evidenceSchema>
export type Finding = z.input<typeof findingSchema>
export type Repository = z.infer<typeof repositorySchema>
export const snapshotStorageStatusSchema = z.enum([
  'secure',
  'session-only',
  'legacy-plaintext',
  'locked',
  'unreadable',
])
export type SnapshotStorageStatus = z.infer<typeof snapshotStorageStatusSchema>
export const rememberedTokenIssueSchema = z.enum([
  'secure-storage-unavailable',
  'unreadable',
  'needs-reconnect',
])
export type RememberedTokenIssue = z.infer<typeof rememberedTokenIssueSchema>

export type FindingFilter = 'all' | FindingCategory

export { categoryLabels, severityLabels } from './labels'

export interface GitHubAccount {
  login: string
  avatarUrl: string
}

export interface LocalSnapshot {
  repositories: Repository[]
  selectedRepositoryIds: string[]
  findings: Finding[]
  lastScanAt: string | null
  registryChecksEnabled: boolean
}

export interface AppState {
  account: GitHubAccount | null
  connected: boolean
  githubAppAuthAvailable: boolean
  githubAppInstallUrl: string | null
  rememberedToken: boolean
  rememberedTokenIssue: RememberedTokenIssue | null
  canRemember: boolean
  snapshotStorage: SnapshotStorageStatus
  snapshot: LocalSnapshot
}

export type ConnectResult =
  | { ok: true; account: GitHubAccount | null; repositories: Repository[] }
  | { ok: false; error: string }

export interface GitHubAppDevicePrompt {
  flowId: string
  userCode: string
  verificationUri: string
  expiresAt: number
}

export type GitHubAppDeviceFlowStartResult =
  { ok: true; authorization: GitHubAppDevicePrompt } | { ok: false; error: string }

export interface ScanResult {
  ok: boolean
  findings: Finding[]
  scannedRepositoryIds: string[]
  scannedAt: string
  error?: string
}

export type PullRequestResult =
  { ok: true; url: string; branch: string } | { ok: false; error: string }

export interface MaintainerDeskApi {
  getState(): Promise<AppState>
  connect(input: { token: string; rememberMe: boolean }): Promise<ConnectResult>
  startGitHubAppDeviceFlow(): Promise<GitHubAppDeviceFlowStartResult>
  completeGitHubAppDeviceFlow(input: {
    flowId: string
    rememberMe: boolean
  }): Promise<ConnectResult>
  cancelGitHubAppDeviceFlow(flowId: string): Promise<void>
  selectRepositories(repositoryIds: string[]): Promise<void>
  setRegistryChecksEnabled(input: { enabled: boolean; confirmed: boolean }): Promise<boolean>
  scan(): Promise<ScanResult>
  createPullRequest(input: {
    findingId: string
    token: string
    confirmed: boolean
  }): Promise<PullRequestResult>
  disconnect(): Promise<void>
  clearLocalData(): Promise<void>
  openExternal(url: string): Promise<boolean>
}
