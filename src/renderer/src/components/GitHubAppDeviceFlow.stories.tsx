import type { Meta, StoryObj } from '@storybook/react-vite'
import GitHubAppDeviceFlow from './GitHubAppDeviceFlow'

const meta = {
  title: 'Connection/GitHub App device flow',
  component: GitHubAppDeviceFlow,
  args: {
    canRemember: true,
    installUrl: 'https://github.com/apps/maintainer-desk/installations/new',
    authorization: null,
    remainingSeconds: 0,
    busy: false,
    rememberMe: false,
    error: '',
    copied: false,
    onRememberMeChange: () => undefined,
    onStart: () => undefined,
    onCancel: () => undefined,
    onOpenGitHub: () => undefined,
    onOpenInstallation: () => undefined,
    onCopyCode: () => undefined,
    onUseToken: () => undefined,
  },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof GitHubAppDeviceFlow>

export default meta
type Story = StoryObj<typeof meta>

export const ReadyToConnect: Story = {}

export const RememberMeEnabled: Story = {
  args: { rememberMe: true },
}

export const WaitingForApproval: Story = {
  args: {
    authorization: {
      flowId: 'storybook-device-flow',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      expiresAt: 900_000,
    },
    remainingSeconds: 14 * 60 + 43,
    rememberMe: false,
  },
}

export const CodeCopied: Story = {
  args: {
    authorization: {
      flowId: 'storybook-device-flow',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      expiresAt: 900_000,
    },
    remainingSeconds: 4 * 60 + 16,
    copied: true,
  },
}

export const ConnectionError: Story = {
  args: { error: 'GitHub denied access to the selected repositories.' },
}
