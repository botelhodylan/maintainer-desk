import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AppState, MaintainerDeskApi } from '../../core/types'
import App from './App'

const demoState: AppState = {
  account: null,
  connected: false,
  rememberedToken: false,
  canRemember: true,
  snapshot: { repositories: [], selectedRepositoryIds: [], findings: [], lastScanAt: null },
}

const api: MaintainerDeskApi = {
  getState: vi.fn(async () => demoState),
  connect: vi.fn(async () => ({ ok: false as const, error: 'Invalid token' })),
  selectRepositories: vi.fn(async () => {}),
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
        /Contents, Actions, Checks, Issues, Pull requests, Dependabot alerts, and Code scanning alerts/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Remember me/ })).toBeEnabled()
  })
})
