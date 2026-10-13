import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Finding } from '../../../core/types'
import { demoFindings, demoRepositories } from '../data/demoFindings'
import ScanStatusBanner from './ScanStatusBanner'

const workflowExample = demoFindings.find((finding) => finding.category === 'workflows')!
const repository = demoRepositories[0]
const rateLimitedFinding: Finding = {
  ...workflowExample,
  id: 'storybook-rate-limited-workflow',
  repositoryId: repository.id,
  repositoryName: `${repository.owner}/${repository.name}`,
  title: 'Some workflow files could not be reviewed',
  summary: 'GitHub applied a temporary rate limit while the scan was reading workflow files.',
  coverageIssue: 'rate-limited',
}

const meta = {
  title: 'Dashboard/Scan status',
  component: ScanStatusBanner,
  args: {
    connected: true,
    hasLocalRepositories: true,
    lastScanAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    findings: [],
    scanning: false,
    snapshotStorage: 'secure',
    rememberedTokenIssue: null,
    onReconnect: () => {},
    onScan: () => {},
    onReview: () => {},
    onOpenSettings: () => {},
  },
} satisfies Meta<typeof ScanStatusBanner>

export default meta
type Story = StoryObj<typeof meta>

export const StaleConnectedScan: Story = {}

export const OfflineLocalSnapshot: Story = {
  args: { connected: false },
}

export const RateLimitedPartialScan: Story = {
  args: { findings: [rateLimitedFinding] },
}

export const SessionOnlyStorage: Story = {
  args: { connected: false, hasLocalRepositories: false, snapshotStorage: 'session-only' },
}

export const LegacyUnencryptedSnapshot: Story = {
  args: { connected: false, snapshotStorage: 'legacy-plaintext' },
}

export const RememberedTokenNeedsReconnect: Story = {
  args: { connected: false, rememberedTokenIssue: 'needs-reconnect' },
}

export const RememberedTokenLocked: Story = {
  args: { connected: false, rememberedTokenIssue: 'secure-storage-unavailable' },
}
