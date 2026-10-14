import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GitHubAppDeviceFlow from './GitHubAppDeviceFlow'
import type { GitHubAppDeviceFlowProps } from './GitHubAppDeviceFlow'

function createProps(overrides: Partial<GitHubAppDeviceFlowProps> = {}): GitHubAppDeviceFlowProps {
  return {
    canRemember: true,
    installUrl: 'https://github.com/apps/maintainer-desk/installations/new',
    authorization: null,
    remainingSeconds: 0,
    busy: false,
    rememberMe: false,
    error: '',
    copied: false,
    onRememberMeChange: vi.fn(),
    onStart: vi.fn(),
    onCancel: vi.fn(),
    onOpenGitHub: vi.fn(),
    onOpenInstallation: vi.fn(),
    onCopyCode: vi.fn(),
    onUseToken: vi.fn(),
    ...overrides,
  }
}

describe('GitHub App device flow', () => {
  it('starts from explicit read-only permissions and keeps Remember me opt-in', async () => {
    const user = userEvent.setup()
    const props = createProps()
    render(<GitHubAppDeviceFlow {...props} />)

    expect(screen.getByText('Read-only access to installed repositories')).toBeVisible()
    expect(screen.getByText(/asks for no repository write access/i)).toBeVisible()
    expect(screen.getByRole('checkbox', { name: /remember me/i })).not.toBeChecked()

    await user.click(screen.getByRole('checkbox', { name: /remember me/i }))
    expect(props.onRememberMeChange).toHaveBeenCalledWith(true)
    await user.click(screen.getByRole('button', { name: 'Connect with GitHub' }))
    expect(props.onStart).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Review repository access' }))
    expect(props.onOpenInstallation).toHaveBeenCalledOnce()
  })

  it('shows the one-time code, expiry, copy, browser, and cancel actions while waiting', async () => {
    const user = userEvent.setup()
    const props = createProps({
      authorization: {
        flowId: 'flow-id',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://github.com/login/device',
        expiresAt: 900_000,
      },
      remainingSeconds: 14 * 60 + 43,
    })
    render(<GitHubAppDeviceFlow {...props} />)

    expect(screen.getByRole('status')).toHaveTextContent('Waiting for GitHub approval')
    expect(screen.getByLabelText('Device code ABCD-EFGH')).toHaveTextContent('ABCD-EFGH')
    expect(screen.getByLabelText('Time remaining')).toHaveTextContent('14:43')

    await user.click(screen.getByRole('button', { name: 'Copy device code' }))
    expect(props.onCopyCode).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Open GitHub device login' }))
    expect(props.onOpenGitHub).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Cancel authorization' }))
    expect(props.onCancel).toHaveBeenCalledOnce()
  })

  it('explains an authorization error without showing credential material', () => {
    render(
      <GitHubAppDeviceFlow {...createProps({ error: 'GitHub authorization was declined.' })} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('GitHub authorization was declined.')
    expect(screen.queryByText(/ghu_|ghr_|device-code-that-stays/i)).not.toBeInTheDocument()
  })

  it('shows safe operational errors while a device code is active', () => {
    render(
      <GitHubAppDeviceFlow
        {...createProps({
          authorization: {
            flowId: 'flow-id',
            userCode: 'ABCD-EFGH',
            verificationUri: 'https://github.com/login/device',
            expiresAt: 900_000,
          },
          remainingSeconds: 30,
          error: 'Could not copy the code. Select it and copy it manually.',
        })}
      />,
    )

    expect(
      screen.getByText('Could not copy the code. Select it and copy it manually.'),
    ).toHaveAttribute('role', 'alert')
  })
})
