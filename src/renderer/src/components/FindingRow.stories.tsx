import type { Meta, StoryObj } from '@storybook/react-vite'
import FindingRow from './FindingRow'
import { demoFindings } from '../data/demoFindings'

const meta = {
  title: 'Queue/Finding row',
  component: FindingRow,
  args: { finding: demoFindings[0], selected: false, onSelect: () => {} },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FindingRow>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Selected: Story = { args: { selected: true } }
export const WorkflowFailure: Story = { args: { finding: demoFindings[1] } }
export const IssueFollowUp: Story = { args: { finding: demoFindings[2] } }
