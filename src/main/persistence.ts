import { app, safeStorage } from 'electron'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { findingSchema, repositorySchema, type LocalSnapshot } from '../core/types'

const EMPTY_SNAPSHOT: LocalSnapshot = {
  repositories: [],
  selectedRepositoryIds: [],
  findings: [],
  lastScanAt: null,
}

function dataPath(name: string): string {
  return join(app.getPath('userData'), name)
}

async function writeAtomically(path: string, data: string | Buffer): Promise<void> {
  await mkdir(app.getPath('userData'), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, data, { mode: 0o600 })
  await rename(temporaryPath, path)
}

export async function readSnapshot(): Promise<LocalSnapshot> {
  try {
    const parsed = JSON.parse(await readFile(dataPath('snapshot.json'), 'utf8')) as Record<
      string,
      unknown
    >
    const repositories = repositorySchema.array().safeParse(parsed.repositories)
    const findings = findingSchema.array().safeParse(parsed.findings)
    return {
      repositories: repositories.success ? repositories.data : [],
      findings: findings.success ? findings.data : [],
      selectedRepositoryIds: Array.isArray(parsed.selectedRepositoryIds)
        ? parsed.selectedRepositoryIds.filter((id): id is string => typeof id === 'string')
        : [],
      lastScanAt: typeof parsed.lastScanAt === 'string' ? parsed.lastScanAt : null,
    }
  } catch {
    return { ...EMPTY_SNAPSHOT }
  }
}

export async function writeSnapshot(snapshot: LocalSnapshot): Promise<void> {
  await writeAtomically(dataPath('snapshot.json'), JSON.stringify(snapshot))
}

export async function clearSnapshot(): Promise<void> {
  await rm(dataPath('snapshot.json'), { force: true })
}

function canUseSecureStorage(): Promise<boolean> {
  return safeStorage.isAsyncEncryptionAvailable().then((available) => {
    if (!available) return false
    return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
  })
}

export async function getRememberMeAvailability(): Promise<boolean> {
  try {
    return await canUseSecureStorage()
  } catch {
    return false
  }
}

export async function storeRememberedToken(token: string): Promise<void> {
  if (!(await canUseSecureStorage())) {
    throw new Error('OS secure storage is unavailable. The token was not saved.')
  }
  const encrypted = await safeStorage.encryptStringAsync(token)
  await writeAtomically(dataPath('github-token.enc'), encrypted)
}

export async function loadRememberedToken(): Promise<string | null> {
  if (!(await canUseSecureStorage())) return null
  try {
    const encrypted = await readFile(dataPath('github-token.enc'))
    const decrypted = await safeStorage.decryptStringAsync(encrypted)
    return decrypted.result || null
  } catch {
    return null
  }
}

export async function forgetRememberedToken(): Promise<void> {
  await rm(dataPath('github-token.enc'), { force: true })
}
