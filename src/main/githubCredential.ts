import { GitHubAppAuthError, refreshUserToken, type GitHubAppUserToken } from './githubAppAuth'

const STORED_APP_CREDENTIAL_PREFIX = 'MAINTAINER_DESK_GITHUB_APP_V1:'
const REFRESH_EARLY_MS = 5 * 60 * 1000

export interface PersonalAccessTokenCredential {
  kind: 'personal-access-token'
  token: string
}

export interface GitHubAppCredential extends GitHubAppUserToken {
  kind: 'github-app'
  clientId: string
}

export type GitHubCredential = PersonalAccessTokenCredential | GitHubAppCredential

function isTokenLike(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 20 &&
    value.length <= 512 &&
    /^[A-Za-z0-9_]+$/.test(value)
  )
}

function isPositiveTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function encodeGitHubCredential(credential: GitHubCredential): string {
  if (credential.kind === 'personal-access-token') return credential.token
  return (
    STORED_APP_CREDENTIAL_PREFIX +
    JSON.stringify({
      version: 1,
      clientId: credential.clientId,
      accessToken: credential.accessToken,
      refreshToken: credential.refreshToken,
      expiresAt: credential.expiresAt,
      refreshTokenExpiresAt: credential.refreshTokenExpiresAt,
    })
  )
}

export function decodeGitHubCredential(serialized: string): GitHubCredential {
  if (!serialized.startsWith(STORED_APP_CREDENTIAL_PREFIX)) {
    if (!isTokenLike(serialized))
      throw new GitHubAppAuthError(
        'invalid-response',
        'The saved GitHub authorization is unreadable. Reconnect to continue.',
      )
    return { kind: 'personal-access-token', token: serialized }
  }

  let value: Record<string, unknown>
  try {
    const parsed = JSON.parse(serialized.slice(STORED_APP_CREDENTIAL_PREFIX.length)) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    value = parsed as Record<string, unknown>
  } catch {
    throw new GitHubAppAuthError(
      'invalid-response',
      'The saved GitHub authorization is unreadable. Reconnect to continue.',
    )
  }

  if (
    value.version !== 1 ||
    typeof value.clientId !== 'string' ||
    !/^[A-Za-z0-9_.-]{1,128}$/.test(value.clientId) ||
    !isTokenLike(value.accessToken) ||
    !isTokenLike(value.refreshToken) ||
    !isPositiveTimestamp(value.expiresAt) ||
    !isPositiveTimestamp(value.refreshTokenExpiresAt)
  ) {
    throw new GitHubAppAuthError(
      'invalid-response',
      'The saved GitHub authorization is invalid. Reconnect to continue.',
    )
  }

  return {
    kind: 'github-app',
    clientId: value.clientId,
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    expiresAt: value.expiresAt,
    refreshTokenExpiresAt: value.refreshTokenExpiresAt,
  }
}

export async function refreshCredentialIfNeeded(
  credential: GitHubCredential,
  options: { now?: number; refresh?: typeof refreshUserToken } = {},
): Promise<GitHubCredential> {
  if (
    credential.kind !== 'github-app' ||
    credential.expiresAt > (options.now ?? Date.now()) + REFRESH_EARLY_MS
  ) {
    return credential
  }
  if (credential.refreshTokenExpiresAt <= (options.now ?? Date.now())) {
    throw new GitHubAppAuthError(
      'refresh-token-expired',
      'The saved GitHub authorization expired. Reconnect to continue.',
    )
  }
  const refresh = options.refresh ?? refreshUserToken
  const tokens = await refresh(credential.clientId, credential.refreshToken, {
    ...(options.now === undefined ? {} : { now: () => options.now as number }),
  })
  return {
    kind: 'github-app',
    clientId: credential.clientId,
    ...tokens,
  }
}

export function accessTokenOf(credential: GitHubCredential): string {
  return credential.kind === 'personal-access-token' ? credential.token : credential.accessToken
}
