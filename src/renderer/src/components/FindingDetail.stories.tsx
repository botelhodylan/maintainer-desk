import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Finding } from '../../../core/types'
import FindingDetail from './FindingDetail'
import { demoFindings } from '../data/demoFindings'

function demoFindingById(id: string): Finding {
  const finding = demoFindings.find((item) => item.id === id)
  if (!finding) throw new Error(`Missing demo finding: ${id}`)
  return finding
}

const secretScanningAlert = demoFindingById('demo-secret-scanning-alert')
const dependabotAlert = demoFindingById('demo-security-alert')
const issueFollowUp = demoFindingById('demo-issue-thread')
const documentationGap = demoFindingById('demo-docs-gap')

const meta = {
  title: 'Queue/Finding details',
  component: FindingDetail,
  args: {
    finding: secretScanningAlert,
    demo: false,
    onOpenSource: () => {},
    onPreviewFix: () => {},
    onCreatePullRequest: () => {},
  },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FindingDetail>

export default meta
type Story = StoryObj<typeof meta>

export const SecretScanningAlert: Story = {}
export const DependabotAlert: Story = { args: { finding: dependabotAlert } }
export const IssueFollowUp: Story = { args: { finding: issueFollowUp } }
export const MissingContributionGuide: Story = { args: { finding: documentationGap } }
export const Empty: Story = { args: { finding: null } }
