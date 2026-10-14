import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AppState, Finding, MaintainerDeskApi, Repository } from '../../core/types'
import App from './App'

const demoState: AppState = {
  account: null,
  connected: false,
  githubAppAuthAvailable: false,
  githubAppInstallUrl: null,
  rememberedToken: false,
  rememberedTokenIssue: null,
  canRemember: true,
  snapshotStorage: 'secure',
  snapshot: {
    repositories: [],
    selectedRepositoryIds: [],
    findings: [],
    lastScanAt: null,
    registryChecksEnabled: false,
  },
}

const api: MaintainerDeskApi = {
  getState: vi.fn(async () => demoState),
  connect: vi.fn(async () => ({ ok: false as const, error: 'Invalid token' })),
  startGitHubAppDeviceFlow: vi.fn(async () => ({
    ok: false as const,
    error: 'Unavailable in test',
  })),
  completeGitHubAppDeviceFlow: vi.fn(async () => ({
    ok: false as const,
    error: 'Unavailable in test',
  })),
  cancelGitHubAppDeviceFlow: vi.fn(async () => {}),
  selectRepositories: vi.fn(async () => {}),
  setRegistryChecksEnabled: vi.fn(async ({ enabled }) => enabled),
  scan: vi.fn(async () => ({
    ok: true,
    findings: [],
    scannedRepositoryIds: [],
    scannedAt: new Date().toISOString(),
  })),
  createPullRequest: vi.fn(async () => ({ ok: false as const, error: 'Unavailable in test' })),
  disconnect: vi.fn(async () => {}),
  clearLocalData: vi.fn(async () => {}),
  openExternal: vi.fn(async () => true),
}

const privateRepository: Repository = {
  id: 'private-42',
  owner: 'maintainer',
  name: 'private-project',
  description: null,
  private: true,
  defaultBranch: 'main',
  htmlUrl: 'https://github.com/maintainer/private-project',
  updatedAt: '2026-10-12T12:00:00.000Z',
}

const rateLimitedFinding: Finding = {
  id: 'private-42-workflow-audit-files-unavailable',
  repositoryId: privateRepository.id,
  repositoryName: 'maintainer/private-project',
  category: 'workflows',
  severity: 'info',
  title: 'GitHub rate-limited some workflow files',
  summary: 'Some workflow files could not be reviewed before GitHub applied a rate limit.',
  observedAt: '2026-10-12T12:00:00.000Z',
  rationale: 'Workflow evidence is incomplete.',
  recommendedAction: 'Wait for the GitHub rate-limit cooldown, then scan again.',
  confidence: 'high',
  coverageIssue: 'rate-limited',
  evidence: [{ label: 'Workflow files', detail: 'Some workflow files could not be read.' }],
}

const limitedIssueFinding: Finding = {
  id: `${privateRepository.id}-issues-limited`,
  repositoryId: privateRepository.id,
  repositoryName: 'maintainer/private-project',
  category: 'issues',
  severity: 'info',
  title: 'Issue follow-up coverage is limited',
  summary: 'Some older issue threads may be missing from this queue.',
  observedAt: '2026-10-12T12:00:00.000Z',
  sourceUrl: `${privateRepository.htmlUrl}/issues`,
  rationale: 'Issue thread reads are capped to keep scans bounded.',
  recommendedAction: 'Review older open issues on GitHub.',
  confidence: 'high',
  coverageIssue: 'limited',
  evidence: [
    {
      label: 'Issue follow-up coverage',
      detail: 'The scan checks up to 20 open items and up to 8 older issue threads per repository.',
      sourceUrl: `${privateRepository.htmlUrl}/issues`,
    },
  ],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as Partial<Window>).maintainerDesk
})

describe('Maintainer Desk workspace', () => {
  it('labels demo data and filters the queue by category', async () => {
    const user = userEvent.setup()
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: api })
    render(<App />)
    expect(await screen.findByText('Sample workspace')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Workflows' }))
    expect(
      screen.getByRole('heading', { name: 'The main branch check is failing' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'A vulnerable dependency needs an update' }),
    ).not.toBeInTheDocument()
  })

  it('explains and persists the opt-in public registry setting', async () => {
    const user = userEvent.setup()
    let registryChecksEnabled = false
    const registryApi: MaintainerDeskApi = {
      ...api,
      getState: vi.fn(async () => ({
        ...demoState,
        snapshot: { ...demoState.snapshot, registryChecksEnabled },
      })),
      setRegistryChecksEnabled: vi.fn(async ({ enabled }) => {
        registryChecksEnabled = enabled
        return enabled
      }),
    }
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: registryApi })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))
    expect(screen.getByText(/Package names can be confidential/)).toBeInTheDocument()
    expect(screen.getByText('OFF · no registry requests')).toBeInTheDocument()
    const setting = screen.getByRole('switch', { name: 'Public npm registry checks' })
    await user.click(setting)

    expect(registryApi.setRegistryChecksEnabled).toHaveBeenCalledWith({
      enabled: true,
      confirmed: true,
    })
    expect(
      await screen.findByRole('switch', { name: 'Public npm registry checks' }),
    ).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('switch', { name: 'Public npm registry checks' }))
    expect(registryApi.setRegistryChecksEnabled).toHaveBeenLastCalledWith({
      enabled: false,
      confirmed: false,
    })
    expect(await screen.findByText('OFF · no registry requests')).toBeInTheDocument()
  })

  it('explains the weekly Dependabot preview without implying an automatic dependency change', async () => {
    const user = userEvent.setup()
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: api })
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Dependencies' }))
    await user.click(screen.getByRole('button', { name: /Enable automated dependency updates/ }))
    await user.click(screen.getByRole('button', { name: 'Review local fix' }))

    expect(
      screen.getByText(/GitHub to open weekly update pull requests for the listed ecosystems/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/does not change dependency files or merge updates/),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Continue to pull request/ }),
    ).not.toBeInTheDocument()
  })

  it('explains read-only permissions before accepting a GitHub token', async () => {
    const user = userEvent.setup()
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: api })
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Connect GitHub$/ }))
    expect(
      screen.getByRole('dialog', { name: 'Connect with read-only access' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /Contents, Actions, Issues, Pull requests, Dependabot alerts, and Code scanning alerts/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/If GitHub’s token form offers Checks: read/)).toBeInTheDocument()
    expect(screen.getByText(/label check-run coverage unavailable/)).toBeInTheDocument()
    expect(screen.getByText(/Optional: Secret scanning alerts: read/)).toBeInTheDocument()
    expect(screen.getByText(/response can contain matched secret values/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Remember me/ })).toBeEnabled()
  })

  it.each([false, true])(
    'remembers a GitHub token only when explicitly selected (%s)',
    async (rememberMe) => {
      const user = userEvent.setup()
      const connect = vi.fn(async () => ({
        ok: true as const,
        account: { login: 'maintainer', avatarUrl: '' },
        repositories: [privateRepository],
      }))
      const connectionApi: MaintainerDeskApi = { ...api, connect }
      Object.defineProperty(window, 'maintainerDesk', {
        configurable: true,
        value: connectionApi,
      })
      render(<App />)

      await user.click(await screen.findByRole('button', { name: /^Connect GitHub$/ }))
      const rememberCheckbox = screen.getByRole('checkbox', { name: /Remember me/ })
      expect(rememberCheckbox).not.toBeChecked()
      if (rememberMe) await user.click(rememberCheckbox)
      const token = `github_pat_${'x'.repeat(35)}`
      await user.type(screen.getByLabelText('Personal access token'), token)
      await user.click(screen.getByRole('button', { name: 'Connect and list repositories' }))

      expect(connect).toHaveBeenCalledWith({ token, rememberMe })
      expect(await screen.findByRole('dialog', { name: 'Choose repositories' })).toBeInTheDocument()
    },
  )

  it('falls back to session-only connection when secure token storage fails', async () => {
    const user = userEvent.setup()
    const token = `github_pat_${'x'.repeat(35)}`
    const connect = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false as const,
        error:
          'GitHub verified the token, but secure storage became unavailable. Turn off Remember me and try again; the token was not saved.',
      })
      .mockResolvedValueOnce({
        ok: true as const,
        account: { login: 'maintainer', avatarUrl: '' },
        repositories: [privateRepository],
      })
    const connectionApi: MaintainerDeskApi = { ...api, connect }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: connectionApi,
    })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /^Connect GitHub$/ }))
    const rememberCheckbox = screen.getByRole('checkbox', { name: /Remember me/ })
    await user.click(rememberCheckbox)
    await user.type(screen.getByLabelText('Personal access token'), token)
    await user.click(screen.getByRole('button', { name: 'Connect and list repositories' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/the token was not saved/i)

    await user.click(rememberCheckbox)
    await user.type(screen.getByLabelText('Personal access token'), token)
    await user.click(screen.getByRole('button', { name: 'Connect and list repositories' }))

    expect(connect).toHaveBeenNthCalledWith(2, { token, rememberMe: false })
    expect(await screen.findByRole('dialog', { name: 'Choose repositories' })).toBeInTheDocument()
  })

  it('disables Remember me when secure storage is not confirmed available', async () => {
    const user = userEvent.setup()
    const unavailableStorageApi: MaintainerDeskApi = {
      ...api,
      getState: vi.fn(async () => ({ ...demoState, canRemember: false })),
    }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: unavailableStorageApi,
    })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /^Connect GitHub$/ }))
    expect(screen.getByRole('checkbox', { name: /Remember me/ })).toBeDisabled()
    expect(
      screen.getByText(/Unavailable because secure credential storage could not be confirmed/i),
    ).toBeInTheDocument()
  })

  it('disconnects from GitHub without deleting the local repository snapshot', async () => {
    const user = userEvent.setup()
    let state: AppState = {
      ...demoState,
      account: { login: 'maintainer', avatarUrl: '' },
      connected: true,
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [rateLimitedFinding],
        lastScanAt: '2026-10-12T12:00:00.000Z',
        registryChecksEnabled: false,
      },
    }
    const liveApi: MaintainerDeskApi = {
      ...api,
      getState: vi.fn(async () => state),
      disconnect: vi.fn(async () => {
        state = { ...state, account: null, connected: false }
      }),
    }
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: liveApi })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(liveApi.disconnect).toHaveBeenCalledOnce()
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
    expect(state.snapshot.repositories).toEqual([privateRepository])
    expect(state.snapshot.findings).toEqual([rateLimitedFinding])

    await user.click(screen.getByRole('button', { name: 'Action queue' }))
    expect(await screen.findByText('Offline snapshot')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'GitHub rate-limited some workflow files' }),
    ).toBeInTheDocument()
  })

  it('clears the snapshot and remembered token only after confirming deletion', async () => {
    const user = userEvent.setup()
    let state: AppState = {
      ...demoState,
      account: { login: 'maintainer', avatarUrl: '' },
      connected: true,
      rememberedToken: true,
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [rateLimitedFinding],
        lastScanAt: '2026-10-12T12:00:00.000Z',
        registryChecksEnabled: false,
      },
    }
    const clearLocalData = vi.fn(async () => {
      state = { ...demoState }
    })
    const liveApi: MaintainerDeskApi = {
      ...api,
      getState: vi.fn(async () => state),
      clearLocalData,
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: liveApi })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Settings' }))
    const clearButton = screen.getByRole('button', { name: 'Clear local data' })
    await user.click(clearButton)
    expect(confirm).toHaveBeenCalledOnce()
    expect(clearLocalData).not.toHaveBeenCalled()
    expect(state.snapshot.repositories).toEqual([privateRepository])

    confirm.mockReturnValue(true)
    await user.click(clearButton)
    expect(clearLocalData).toHaveBeenCalledOnce()
    expect(state.snapshot.repositories).toEqual([])
    expect(state.snapshot.findings).toEqual([])
    expect(await screen.findByText('Sample workspace')).toBeInTheDocument()
  })

  it('keeps stale and rate-limited scan coverage visible and opens the affected finding', async () => {
    const user = userEvent.setup()
    const state: AppState = {
      ...demoState,
      account: { login: 'maintainer', avatarUrl: '' },
      connected: true,
      snapshotStorage: 'secure',
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [rateLimitedFinding],
        lastScanAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
        registryChecksEnabled: false,
      },
    }
    const liveApi: MaintainerDeskApi = {
      ...api,
      getState: vi.fn(async () => state),
      scan: vi.fn(async () => ({
        ok: true as const,
        findings: [rateLimitedFinding],
        scannedRepositoryIds: [privateRepository.id],
        scannedAt: new Date().toISOString(),
      })),
    }
    Object.defineProperty(window, 'maintainerDesk', { configurable: true, value: liveApi })
    render(<App />)

    expect(await screen.findByText('Last scan was 2 days ago')).toBeInTheDocument()
    expect(screen.getByText('Some results are incomplete')).toBeInTheDocument()
    expect(screen.getByText(/GitHub rate-limited some requests/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Review workflows' }))
    expect(
      screen.getByRole('heading', { name: 'GitHub rate-limited some workflow files' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Scan coverage is incomplete/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(liveApi.scan).toHaveBeenCalledOnce()
  })

  it('explains limited issue coverage and opens the relevant issue finding', async () => {
    const user = userEvent.setup()
    const state: AppState = {
      ...demoState,
      account: { login: 'maintainer', avatarUrl: '' },
      connected: true,
      snapshotStorage: 'secure',
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [limitedIssueFinding],
        lastScanAt: new Date().toISOString(),
        registryChecksEnabled: false,
      },
    }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: { ...api, getState: vi.fn(async () => state) },
    })
    render(<App />)

    const coverageStatus = await screen.findByRole('status', { name: 'Scan coverage status' })
    expect(coverageStatus).toHaveTextContent('The scan reached a data limit')
    await user.click(screen.getByRole('button', { name: 'Review issues' }))
    expect(
      screen.getByRole('heading', { name: 'Issue follow-up coverage is limited' }),
    ).toBeInTheDocument()
  })

  it('labels a disconnected local snapshot as potentially out of date', async () => {
    const user = userEvent.setup()
    const state: AppState = {
      ...demoState,
      snapshotStorage: 'legacy-plaintext',
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [rateLimitedFinding],
        lastScanAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        registryChecksEnabled: false,
      },
    }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: { ...api, getState: vi.fn(async () => state) },
    })
    render(<App />)

    expect(await screen.findByText('Offline snapshot')).toBeInTheDocument()
    expect(screen.getByText(/may be out of date/)).toBeInTheDocument()
    expect(screen.getByText('An existing local snapshot is not encrypted')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(
      screen.getByRole('dialog', { name: 'Connect with read-only access' }),
    ).toBeInTheDocument()
  })

  it('explains when secure snapshot storage is unavailable', async () => {
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: {
        ...api,
        getState: vi.fn(async () => ({ ...demoState, snapshotStorage: 'session-only' })),
      },
    })
    render(<App />)

    expect(await screen.findByText('New snapshot updates are session-only')).toBeInTheDocument()
    expect(screen.getByText(/Current changes stay in memory for this session/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument()
  })

  it('keeps offline data available and offers reconnection when GitHub cannot verify a saved token', async () => {
    const user = userEvent.setup()
    const state: AppState = {
      ...demoState,
      rememberedToken: true,
      rememberedTokenIssue: 'needs-reconnect',
      snapshot: {
        repositories: [privateRepository],
        selectedRepositoryIds: [privateRepository.id],
        findings: [rateLimitedFinding],
        lastScanAt: '2026-10-12T12:00:00.000Z',
        registryChecksEnabled: false,
      },
    }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: { ...api, getState: vi.fn(async () => state) },
    })
    render(<App />)

    expect(await screen.findByText('Reconnect to GitHub')).toBeInTheDocument()
    expect(screen.getByText('Offline snapshot')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reconnect GitHub' }))
    expect(
      screen.getByRole('dialog', { name: 'Connect with read-only access' }),
    ).toBeInTheDocument()
  })

  it('opens Settings when the remembered token is locked by unavailable secure storage', async () => {
    const user = userEvent.setup()
    const state: AppState = {
      ...demoState,
      rememberedToken: true,
      rememberedTokenIssue: 'secure-storage-unavailable',
    }
    Object.defineProperty(window, 'maintainerDesk', {
      configurable: true,
      value: { ...api, getState: vi.fn(async () => state) },
    })
    render(<App />)

    expect(await screen.findByText('Your remembered GitHub token is locked')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(screen.getByRole('heading', { name: 'Settings & privacy' })).toBeInTheDocument()
  })
})
