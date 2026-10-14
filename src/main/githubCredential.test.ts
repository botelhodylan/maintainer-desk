import { describe, expect, it, vi } from 'vitest'
import {
  accessTokenOf,
  decodeGitHubCredential,
  encodeGitHubCredential,
  refreshCredentialIfNeeded,
  type GitHubAppCredential,
} from './githubCredential'

const personalToken = 'github_pat_0123456789abcdefghijklmnopqrstuvwxyz'
const appCredential: GitHubAppCredential = {
  kind: 'github-app',
  clientId: 'Iv1.exampleClientId',
  accessToken: 'ghu_exampleAccessTokenValue',
  refreshToken: 'ghr_exampleRefreshTokenValue',
  expiresAt: 1_000_000,
  refreshTokenExpiresAt: 20_000_000,
}

describe('GitHub credential persistence', () => {
  it('keeps existing PAT files backward-compatible', () => {
    expect(encodeGitHubCredential({ kind: 'personal-access-token', token: personalToken })).toBe(
      personalToken,
    )
    expect(decodeGitHubCredential(personalToken)).toEqual({
      kind: 'personal-access-token',
      token: personalToken,
    })
  })

  it('serializes app credentials as versioned data and round-trips rotated tokens', () => {
    const encoded = encodeGitHubCredential(appCredential)
    expect(encoded).toMatch(/^MAINTAINER_DESK_GITHUB_APP_V1:/)
    expect(decodeGitHubCredential(encoded)).toEqual(appCredential)
    expect(accessTokenOf(appCredential)).toBe(appCredential.accessToken)
    expect(JSON.parse(encoded.slice('MAINTAINER_DESK_GITHUB_APP_V1:'.length))).toMatchObject({
      version: 1,
      clientId: appCredential.clientId,
    })
  })

  it('rejects malformed stored app credentials without exposing token text', () => {
    expect(() =>
      decodeGitHubCredential(
        'MAINTAINER_DESK_GITHUB_APP_V1:' +
          JSON.stringify({
            version: 1,
            clientId: 'Iv1.exampleClientId',
            accessToken: appCredential.accessToken,
          }),
      ),
    ).toThrow('The saved GitHub authorization is invalid. Reconnect to continue.')
  })

  it('does not refresh an access token until it is within five minutes of expiry', async () => {
    const refresh = vi.fn()
    await expect(refreshCredentialIfNeeded(appCredential, { now: 699_999, refresh })).resolves.toBe(
      appCredential,
    )
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes and rotates the saved app credential near expiry', async () => {
    const rotated = {
      accessToken: 'ghu_rotatedAccessTokenValue',
      refreshToken: 'ghr_rotatedRefreshTokenValue',
      expiresAt: 40_000_000,
      refreshTokenExpiresAt: 50_000_000,
    }
    const refresh = vi.fn(async () => rotated)
    await expect(
      refreshCredentialIfNeeded(appCredential, { now: 700_000, refresh }),
    ).resolves.toEqual({ kind: 'github-app', clientId: appCredential.clientId, ...rotated })
    expect(refresh).toHaveBeenCalledWith(appCredential.clientId, appCredential.refreshToken, {
      now: expect.any(Function),
    })
  })

  it('requires reconnection after the refresh token expires', async () => {
    const refresh = vi.fn()
    await expect(
      refreshCredentialIfNeeded(
        { ...appCredential, refreshTokenExpiresAt: 10 },
        {
          now: 700_000,
          refresh,
        },
      ),
    ).rejects.toMatchObject({ code: 'refresh-token-expired' })
    expect(refresh).not.toHaveBeenCalled()
  })
})
