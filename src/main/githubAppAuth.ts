const DEVICE_CODE_URL = 'https://github.com/login/device/code'
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const VERIFICATION_URI = 'https://github.com/login/device'
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const REQUEST_TIMEOUT_MS = 15_000

export interface DeviceAuthorization {
  deviceCode: string
  userCode: string
  verificationUri: typeof VERIFICATION_URI
  expiresAt: number
  intervalSeconds: number
}

export interface GitHubAppUserToken {
  accessToken: string
  refreshToken: string
  expiresAt: number
  refreshTokenExpiresAt: number
}

export type GitHubAppAuthErrorCode =
  | 'not-configured'
  | 'request-failed'
  | 'invalid-response'
  | 'device-flow-disabled'
  | 'access-denied'
  | 'device-code-expired'
  | 'authorization-expired'
  | 'invalid-device-code'
  | 'refresh-token-expired'
  | 'non-expiring-token-rejected'
  | 'cancelled'

export class GitHubAppAuthError extends Error {
  constructor(
    readonly code: GitHubAppAuthErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'GitHubAppAuthError'
  }
}

type Fetcher = typeof fetch
type Sleep = (milliseconds: number, signal?: AbortSignal) => Promise<void>

function abortError(): GitHubAppAuthError {
  return new GitHubAppAuthError('cancelled', 'GitHub authorization was cancelled.')
}

function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, milliseconds)
    const onAbort = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function assertClientId(clientId: string): void {
  if (!clientId || clientId.length > 128 || !/^[A-Za-z0-9_.-]+$/.test(clientId)) {
    throw new GitHubAppAuthError(
      'not-configured',
      'GitHub App authorization is not configured in this build.',
    )
  }
}

async function postOAuthRequest(
  url: string,
  parameters: URLSearchParams,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: parameters,
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
        : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'error',
    })
  } catch {
    if (signal?.aborted) throw abortError()
    throw new GitHubAppAuthError(
      'request-failed',
      'Could not reach GitHub authorization. Check your connection and try again.',
    )
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an unreadable authorization response.',
    )
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an invalid authorization response.',
    )
  }
  if (!response.ok && !('error' in body)) {
    throw new GitHubAppAuthError(
      'request-failed',
      'GitHub could not complete the authorization request.',
    )
  }
  return body as Record<string, unknown>
}

function oauthError(body: Record<string, unknown>): GitHubAppAuthError | null {
  switch (body.error) {
    case undefined:
      return null
    case 'authorization_pending':
      return null
    case 'slow_down':
      return null
    case 'access_denied':
      return new GitHubAppAuthError('access-denied', 'GitHub authorization was declined.')
    case 'expired_token':
      return new GitHubAppAuthError(
        'device-code-expired',
        'The GitHub device code expired. Start again to get a new code.',
      )
    case 'bad_verification_code':
    case 'incorrect_device_code':
      return new GitHubAppAuthError(
        'invalid-device-code',
        'GitHub could not verify that device code. Start again to get a new code.',
      )
    case 'device_flow_disabled':
      return new GitHubAppAuthError(
        'device-flow-disabled',
        'GitHub device authorization is not enabled for the Maintainer Desk app.',
      )
    case 'bad_refresh_token':
      return new GitHubAppAuthError(
        'refresh-token-expired',
        'The saved GitHub authorization expired. Reconnect to continue.',
      )
    default:
      return new GitHubAppAuthError(
        'request-failed',
        'GitHub could not complete the authorization request.',
      )
  }
}

function requiredString(body: Record<string, unknown>, key: string, minLength = 1): string {
  const value = body[key]
  if (typeof value !== 'string' || value.length < minLength || value.length > 512) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an invalid authorization response.',
    )
  }
  return value
}

function positiveInteger(body: Record<string, unknown>, key: string): number {
  const value = body[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new GitHubAppAuthError('invalid-response', 'GitHub returned an invalid token lifetime.')
  }
  return value
}

export async function requestDeviceAuthorization(
  clientId: string,
  options: { fetcher?: Fetcher; now?: () => number } = {},
): Promise<DeviceAuthorization> {
  assertClientId(clientId)
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? Date.now
  const parameters = new URLSearchParams({ client_id: clientId, scope: 'offline_access' })
  const body = await postOAuthRequest(DEVICE_CODE_URL, parameters, fetcher)
  const error = oauthError(body)
  if (error) throw error

  const deviceCode = requiredString(body, 'device_code', 20)
  const userCode = requiredString(body, 'user_code', 5)
  const verificationUri = requiredString(body, 'verification_uri')
  let parsedUri: URL
  try {
    parsedUri = new URL(verificationUri)
  } catch {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an invalid authorization URL.',
    )
  }
  if (parsedUri.href !== VERIFICATION_URI) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an unexpected authorization URL.',
    )
  }
  const expiresIn = positiveInteger(body, 'expires_in')
  const intervalSeconds = positiveInteger(body, 'interval')
  if (expiresIn > 30 * 60 || intervalSeconds > 60) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an unsupported device code lifetime.',
    )
  }

  return {
    deviceCode,
    userCode,
    verificationUri: VERIFICATION_URI,
    expiresAt: now() + expiresIn * 1000,
    intervalSeconds,
  }
}

function parseUserToken(body: Record<string, unknown>, now: number): GitHubAppUserToken {
  const error = oauthError(body)
  if (error) throw error
  if ('access_token' in body && !('expires_in' in body)) {
    throw new GitHubAppAuthError(
      'non-expiring-token-rejected',
      'Maintainer Desk requires expiring GitHub access tokens to protect your account. Reconnect after the GitHub App enables token expiration.',
    )
  }
  try {
    const accessToken = requiredString(body, 'access_token', 20)
    const refreshToken = requiredString(body, 'refresh_token', 20)
    const expiresIn = positiveInteger(body, 'expires_in')
    const refreshTokenExpiresIn = positiveInteger(body, 'refresh_token_expires_in')
    if (expiresIn > 24 * 60 * 60 || refreshTokenExpiresIn > 366 * 24 * 60 * 60) throw new Error()
    return {
      accessToken,
      refreshToken,
      expiresAt: now + expiresIn * 1000,
      refreshTokenExpiresAt: now + refreshTokenExpiresIn * 1000,
    }
  } catch (error) {
    if (error instanceof GitHubAppAuthError) throw error
    throw new GitHubAppAuthError(
      'invalid-response',
      'GitHub returned an incomplete expiring token response.',
    )
  }
}

export async function pollForUserToken(
  clientId: string,
  authorization: DeviceAuthorization,
  options: {
    fetcher?: Fetcher
    now?: () => number
    sleep?: Sleep
    signal?: AbortSignal
  } = {},
): Promise<GitHubAppUserToken> {
  assertClientId(clientId)
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? Date.now
  const wait = options.sleep ?? sleep
  let intervalSeconds = authorization.intervalSeconds

  while (now() < authorization.expiresAt) {
    if (options.signal?.aborted) throw abortError()
    await wait(intervalSeconds * 1000, options.signal)
    if (now() >= authorization.expiresAt) break

    const parameters = new URLSearchParams({
      client_id: clientId,
      device_code: authorization.deviceCode,
      grant_type: DEVICE_GRANT,
    })
    const body = await postOAuthRequest(ACCESS_TOKEN_URL, parameters, fetcher, options.signal)
    if (body.error === 'authorization_pending') continue
    if (body.error === 'slow_down') {
      intervalSeconds += 5
      continue
    }
    const error = oauthError(body)
    if (error) throw error
    return parseUserToken(body, now())
  }

  throw new GitHubAppAuthError(
    'authorization-expired',
    'GitHub authorization timed out. Start again to get a new code.',
  )
}

export async function refreshUserToken(
  clientId: string,
  refreshToken: string,
  options: { fetcher?: Fetcher; now?: () => number } = {},
): Promise<GitHubAppUserToken> {
  assertClientId(clientId)
  if (refreshToken.length < 20 || refreshToken.length > 512) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'The saved GitHub authorization is invalid. Reconnect to continue.',
    )
  }
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? Date.now
  const parameters = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  const body = await postOAuthRequest(ACCESS_TOKEN_URL, parameters, fetcher)
  return parseUserToken(body, now())
}
