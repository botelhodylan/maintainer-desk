import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Finding } from '../../../core/types'
import FindingRow from './FindingRow'
import { demoFindings } from '../data/demoFindings'

function demoFindingById(id: string): Finding {
  const finding = demoFindings.find((item) => item.id === id)
  if (!finding) throw new Error(`Missing demo finding: ${id}`)
  return finding
}

const secretScanningAlert = demoFindingById('demo-secret-scanning-alert')
const dependabotAlert = demoFindingById('demo-security-alert')
const workflowFailure = demoFindingById('demo-workflow-failure')
const issueFollowUp = demoFindingById('demo-issue-thread')
const documentationGap = demoFindingById('demo-docs-gap')
const qualityCheck = demoFindingById('demo-quality-check')
// Keep relative-age labels stable in Chromatic even as the real clock moves.
const storyNow = Date.parse('2026-10-14T00:00:00.000Z')

const meta = {
  title: 'Queue/Finding row',
  component: FindingRow,
  args: { finding: secretScanningAlert, selected: false, onSelect: () => {}, now: storyNow },
  argTypes: { now: { control: false } },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FindingRow>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Selected: Story = { args: { selected: true } }
export const SecretScanningAlert: Story = {}
export const DependabotAlert: Story = { args: { finding: dependabotAlert } }
export const WorkflowFailure: Story = { args: { finding: workflowFailure } }
export const IssueFollowUp: Story = { args: { finding: issueFollowUp } }
export const DocumentationGap: Story = { args: { finding: documentationGap } }
export const QualityCheck: Story = { args: { finding: qualityCheck } }
