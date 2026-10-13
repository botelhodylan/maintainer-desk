import type { Meta, StoryObj } from '@storybook/react-vite'
import FindingDetail from './FindingDetail'
import { demoFindings } from '../data/demoFindings'

const meta = {
  title: 'Queue/Finding details',
  component: FindingDetail,
  args: {
    finding: demoFindings[0],
    demo: false,
    onOpenSource: () => {},
    onPreviewFix: () => {},
    onCreatePullRequest: () => {},
  },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FindingDetail>

export default meta
type Story = StoryObj<typeof meta>

export const SecurityAlert: Story = {}
export const MissingContributionGuide: Story = { args: { finding: demoFindings[3] } }
export const Empty: Story = { args: { finding: null } }
