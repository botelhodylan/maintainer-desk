import { describe, expect, it, vi } from 'vitest'
import type { GitHubAccount } from '../core/types'
import { restoreRememberedSession } from './restoreSession'

const account: GitHubAccount = { login: 'maintainer', avatarUrl: '' }

describe('remembered GitHub session restoration', () => {
  it('starts in local mode when no token was saved', async () => {
    const resolveAccount = vi.fn()

    await expect(
      restoreRememberedSession({ token: null, status: 'none' }, resolveAccount),
    ).resolves.toEqual({
      activeToken: null,
      activeAccount: null,
      rememberedToken: false,
      rememberedTokenIssue: null,
    })
    expect(resolveAccount).not.toHaveBeenCalled()
  })

  it('keeps the saved token and offline workspace when OS secure storage is unavailable', async () => {
    const resolveAccount = vi.fn()

    await expect(
      restoreRememberedSession({ token: null, status: 'locked' }, resolveAccount),
    ).resolves.toMatchObject({
      activeToken: null,
      rememberedToken: true,
      rememberedTokenIssue: 'secure-storage-unavailable',
    })
    expect(resolveAccount).not.toHaveBeenCalled()
  })

  it('reports an unreadable saved token without deleting or validating it', async () => {
    const resolveAccount = vi.fn()

    await expect(
      restoreRememberedSession({ token: null, status: 'unreadable' }, resolveAccount),
    ).resolves.toMatchObject({
      activeToken: null,
      rememberedToken: true,
      rememberedTokenIssue: 'unreadable',
    })
    expect(resolveAccount).not.toHaveBeenCalled()
  })

  it('restores a saved token after GitHub verifies it', async () => {
    const resolveAccount = vi.fn(async () => account)

    await expect(
      restoreRememberedSession({ token: 'saved-token', status: 'ready' }, resolveAccount),
    ).resolves.toEqual({
      activeToken: 'saved-token',
      activeAccount: account,
      rememberedToken: true,
      rememberedTokenIssue: null,
    })
    expect(resolveAccount).toHaveBeenCalledWith('saved-token')
  })

  it('opens offline when GitHub cannot verify a saved token and offers reconnection', async () => {
    const resolveAccount = vi.fn(async () => {
      throw new Error('GitHub request failed')
    })

    await expect(
      restoreRememberedSession({ token: 'saved-token', status: 'ready' }, resolveAccount),
    ).resolves.toEqual({
      activeToken: null,
      activeAccount: null,
      rememberedToken: true,
      rememberedTokenIssue: 'needs-reconnect',
    })
    expect(resolveAccount).toHaveBeenCalledWith('saved-token')
  })
})
