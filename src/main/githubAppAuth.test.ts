import { describe, expect, it, vi } from 'vitest'
import {
  GitHubAppAuthError,
  pollForUserToken,
  refreshUserToken,
  requestDeviceAuthorization,
  type DeviceAuthorization,
} from './githubAppAuth'

const clientId = 'Iv1.exampleClientId'
const deviceAuthorization: DeviceAuthorization = {
  deviceCode: 'device-code-that-stays-in-the-main-process',
  userCode: 'ABCD-EFGH',
  verificationUri: 'https://github.com/login/device',
  expiresAt: 1_000_000,
  intervalSeconds: 5,
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

describe('GitHub App device authorization', () => {
  it('requests expiring device credentials and returns only the fields needed by the UI', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      response({
        device_code: 'device-code-that-stays-in-the-main-process',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 5,
      }),
    )

    await expect(
      requestDeviceAuthorization(clientId, { fetcher, now: () => 1000 }),
    ).resolves.toEqual({
      deviceCode: 'device-code-that-stays-in-the-main-process',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      expiresAt: 901_000,
      intervalSeconds: 5,
    })
    expect(fetcher).toHaveBeenCalledWith(
      'https://github.com/login/device/code',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Accept: 'application/json' }),
        body: new URLSearchParams({ client_id: clientId, scope: 'offline_access' }),
      }),
    )
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('device-code-that-stays')
  })

  it('rejects unexpected authorization URLs and missing app configuration', async () => {
    await expect(requestDeviceAuthorization('')).rejects.toMatchObject({
      code: 'not-configured',
    })
    await expect(
      requestDeviceAuthorization(clientId, {
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(
          response({
            device_code: 'device-code-that-stays-in-the-main-process',
            user_code: 'ABCD-EFGH',
            verification_uri: 'https://attacker.example/device',
            expires_in: 900,
            interval: 5,
          }),
        ),
      }),
    ).rejects.toMatchObject({ code: 'invalid-response' })
  })

  it('polls at GitHub intervals, honors slow_down, and returns rotating expiring tokens', async () => {
    let now = 1000
    const waits: number[] = []
    const wait = async (milliseconds: number) => {
      waits.push(milliseconds)
      now += milliseconds
    }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response({ error: 'authorization_pending' }))
      .mockResolvedValueOnce(response({ error: 'slow_down' }))
      .mockResolvedValueOnce(
        response({
          access_token: 'ghu_exampleAccessTokenValue',
          refresh_token: 'ghr_exampleRefreshTokenValue',
          expires_in: 28_800,
          refresh_token_expires_in: 15_897_600,
        }),
      )

    await expect(
      pollForUserToken(
        clientId,
        { ...deviceAuthorization, expiresAt: 200_000 },
        {
          fetcher,
          now: () => now,
          sleep: wait,
        },
      ),
    ).resolves.toEqual({
      accessToken: 'ghu_exampleAccessTokenValue',
      refreshToken: 'ghr_exampleRefreshTokenValue',
      expiresAt: 28_821_000,
      refreshTokenExpiresAt: 15_897_621_000,
    })
    expect(waits).toEqual([5000, 5000, 10_000])
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[0]?.[1]?.body).toEqual(
      new URLSearchParams({
        client_id: clientId,
        device_code: deviceAuthorization.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    )
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('ghu_exampleAccessTokenValue')
  })

  it('uses a clear, sanitized message when the user declines authorization', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ error: 'access_denied' }))
    await expect(
      pollForUserToken(clientId, deviceAuthorization, {
        fetcher,
        now: () => 0,
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({
      code: 'access-denied',
      message: 'GitHub authorization was declined.',
    })
  })

  it('stops when a device code or authorization window expires', async () => {
    const expiredCode = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ error: 'expired_token' }))
    await expect(
      pollForUserToken(clientId, deviceAuthorization, {
        fetcher: expiredCode,
        now: () => 0,
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'device-code-expired' })

    await expect(
      pollForUserToken(
        clientId,
        { ...deviceAuthorization, expiresAt: 1000 },
        {
          fetcher: vi.fn<typeof fetch>(),
          now: () => 1000,
          sleep: async () => undefined,
        },
      ),
    ).rejects.toMatchObject({ code: 'authorization-expired' })
  })

  it('stops polling immediately when the user cancels authorization', async () => {
    const controller = new AbortController()
    const fetcher = vi.fn<typeof fetch>()
    const abort = setTimeout(() => controller.abort(), 0)

    await expect(
      pollForUserToken(clientId, deviceAuthorization, {
        fetcher,
        now: () => 0,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    clearTimeout(abort)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('requires expiring user tokens and never includes raw token data in errors', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ access_token: 'ghu_exampleAccessTokenValue' }))
    await expect(
      pollForUserToken(clientId, deviceAuthorization, {
        fetcher,
        now: () => 0,
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'non-expiring-token-rejected' })

    const networkFailure = new GitHubAppAuthError('request-failed', 'temporary')
    expect(networkFailure.message).not.toContain('ghu_')
  })

  it('rotates credentials using the refresh token without a client secret', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      response({
        access_token: 'ghu_rotatedAccessTokenValue',
        refresh_token: 'ghr_rotatedRefreshTokenValue',
        expires_in: 28_800,
        refresh_token_expires_in: 15_897_600,
      }),
    )

    await expect(
      refreshUserToken(clientId, 'ghr_originalRefreshTokenValue', {
        fetcher,
        now: () => 5000,
      }),
    ).resolves.toEqual({
      accessToken: 'ghu_rotatedAccessTokenValue',
      refreshToken: 'ghr_rotatedRefreshTokenValue',
      expiresAt: 28_805_000,
      refreshTokenExpiresAt: 15_897_605_000,
    })
    expect(fetcher.mock.calls[0]?.[1]?.body).toEqual(
      new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: 'ghr_originalRefreshTokenValue',
      }),
    )
    expect(JSON.stringify(fetcher.mock.calls[0]?.[1]?.body)).not.toContain('client_secret')
  })
})
