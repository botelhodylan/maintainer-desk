import type { Meta, StoryObj } from '@storybook/react-vite'
import DependencyRegistrySetting from './DependencyRegistrySetting'

const meta = {
  title: 'Settings/Dependency registry checks',
  component: DependencyRegistrySetting,
  args: { onToggle: () => undefined },
} satisfies Meta<typeof DependencyRegistrySetting>

export default meta
type Story = StoryObj<typeof meta>

export const OptedOut: Story = { args: { enabled: false } }

export const OptedIn: Story = { args: { enabled: true } }
