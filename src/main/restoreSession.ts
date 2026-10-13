import type { AppState, GitHubAccount } from '../core/types'
import type { RememberedTokenReadResult } from './persistence'

export interface RestoredSession {
  activeToken: string | null
  activeAccount: GitHubAccount | null
  rememberedToken: boolean
  rememberedTokenIssue: AppState['rememberedTokenIssue']
}

const EMPTY_SESSION: RestoredSession = {
  activeToken: null,
  activeAccount: null,
  rememberedToken: false,
  rememberedTokenIssue: null,
}

export async function restoreRememberedSession(
  saved: RememberedTokenReadResult,
  resolveAccount: (token: string) => Promise<GitHubAccount | null>,
): Promise<RestoredSession> {
  if (saved.status === 'none') return EMPTY_SESSION

  if (saved.status === 'locked') {
    return {
      ...EMPTY_SESSION,
      rememberedToken: true,
      rememberedTokenIssue: 'secure-storage-unavailable',
    }
  }

  if (saved.status === 'unreadable' || !saved.token) {
    return { ...EMPTY_SESSION, rememberedToken: true, rememberedTokenIssue: 'unreadable' }
  }

  try {
    const account = await resolveAccount(saved.token)
    return {
      activeToken: saved.token,
      activeAccount: account,
      rememberedToken: true,
      rememberedTokenIssue: null,
    }
  } catch {
    return { ...EMPTY_SESSION, rememberedToken: true, rememberedTokenIssue: 'needs-reconnect' }
  }
}
