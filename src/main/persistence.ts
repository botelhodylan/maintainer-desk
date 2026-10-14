import { app, safeStorage } from 'electron'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  findingSchema,
  repositorySchema,
  type LocalSnapshot,
  type SnapshotStorageStatus,
} from '../core/types'

const EMPTY_SNAPSHOT: LocalSnapshot = {
  repositories: [],
  selectedRepositoryIds: [],
  findings: [],
  lastScanAt: null,
  registryChecksEnabled: false,
}
const ENCRYPTED_SNAPSHOT_PREFIX = 'MAINTAINER_DESK_SNAPSHOT_V1:'
const SECURE_STORAGE_PROBE_TIMEOUT_MS = 2_000
let processSecureStorageProbeTimedOut = false

export type SnapshotReadResult = {
  snapshot: LocalSnapshot
  storageStatus: SnapshotStorageStatus
}

export type RememberedTokenReadResult = {
  token: string | null
  status: 'none' | 'ready' | 'locked' | 'unreadable'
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

function parseSnapshot(serialized: string): LocalSnapshot {
  const parsed = JSON.parse(serialized) as Record<string, unknown>
  const repositories = repositorySchema.array().safeParse(parsed.repositories)
  const findings = findingSchema.array().safeParse(parsed.findings)
  return {
    repositories: repositories.success ? repositories.data : [],
    findings: findings.success ? findings.data : [],
    selectedRepositoryIds: Array.isArray(parsed.selectedRepositoryIds)
      ? parsed.selectedRepositoryIds.filter((id): id is string => typeof id === 'string')
      : [],
    lastScanAt: typeof parsed.lastScanAt === 'string' ? parsed.lastScanAt : null,
    registryChecksEnabled: parsed.registryChecksEnabled === true,
  }
}

export async function readSnapshot(): Promise<SnapshotReadResult> {
  let serialized: string
  try {
    serialized = await readFile(dataPath('snapshot.json'), 'utf8')
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return {
        snapshot: { ...EMPTY_SNAPSHOT },
        storageStatus: (await getRememberMeAvailability()) ? 'secure' : 'session-only',
      }
    }
    return { snapshot: { ...EMPTY_SNAPSHOT }, storageStatus: 'unreadable' }
  }

  if (serialized.startsWith(ENCRYPTED_SNAPSHOT_PREFIX)) {
    if (!(await getRememberMeAvailability()))
      return { snapshot: { ...EMPTY_SNAPSHOT }, storageStatus: 'locked' }
    let decrypted: string
    let shouldReEncrypt: boolean
    try {
      const encoded = serialized.slice(ENCRYPTED_SNAPSHOT_PREFIX.length)
      const result = await safeStorage.decryptStringAsync(Buffer.from(encoded, 'base64'))
      decrypted = result.result
      shouldReEncrypt = result.shouldReEncrypt
    } catch {
      return { snapshot: { ...EMPTY_SNAPSHOT }, storageStatus: 'locked' }
    }

    let snapshot: LocalSnapshot
    try {
      snapshot = parseSnapshot(decrypted)
    } catch {
      return { snapshot: { ...EMPTY_SNAPSHOT }, storageStatus: 'unreadable' }
    }

    if (shouldReEncrypt) {
      try {
        await writeSnapshot(snapshot)
      } catch {
        // The current encrypted file remains usable; keep the recovered snapshot in memory.
      }
    }
    return { snapshot, storageStatus: 'secure' }
  }

  try {
    const snapshot = parseSnapshot(serialized)
    if (await getRememberMeAvailability()) {
      try {
        if (await writeSnapshot(snapshot)) return { snapshot, storageStatus: 'secure' }
      } catch {
        // Preserve and report the existing plaintext snapshot if migration cannot complete.
      }
    }
    return {
      snapshot,
      storageStatus: 'legacy-plaintext',
    }
  } catch {
    return { snapshot: { ...EMPTY_SNAPSHOT }, storageStatus: 'unreadable' }
  }
}

export async function writeSnapshot(snapshot: LocalSnapshot): Promise<boolean> {
  if (!(await getRememberMeAvailability())) return false
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(snapshot))
  await writeAtomically(
    dataPath('snapshot.json'),
    ENCRYPTED_SNAPSHOT_PREFIX + encrypted.toString('base64'),
  )
  return true
}

export async function clearSnapshot(): Promise<void> {
  await rm(dataPath('snapshot.json'), { force: true })
}

function canUseSecureStorage(platform: NodeJS.Platform): Promise<boolean> {
  return safeStorage.isAsyncEncryptionAvailable().then((available) => {
    if (!available) return false
    // Electron exposes getSelectedStorageBackend on Linux only.
    return platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
  })
}

export async function getRememberMeAvailability(
  platform: NodeJS.Platform = process.platform,
  timeoutMs = SECURE_STORAGE_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  if (platform === process.platform && processSecureStorageProbeTimedOut) return false

  let timeoutId: NodeJS.Timeout | undefined
  let timedOut = false
  try {
    const available = await Promise.race([
      canUseSecureStorage(platform),
      new Promise<boolean>((resolve) => {
        timeoutId = setTimeout(() => {
          timedOut = true
          resolve(false)
        }, timeoutMs)
      }),
    ])
    if (timedOut && platform === process.platform) processSecureStorageProbeTimedOut = true
    return available
  } catch {
    return false
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
}

export async function storeRememberedToken(token: string): Promise<void> {
  if (!(await getRememberMeAvailability())) {
    throw new Error('OS secure storage is unavailable. The token was not saved.')
  }
  const encrypted = await safeStorage.encryptStringAsync(token)
  await writeAtomically(dataPath('github-token.enc'), encrypted)
}

export async function loadRememberedToken(): Promise<RememberedTokenReadResult> {
  let encrypted: Buffer
  try {
    encrypted = await readFile(dataPath('github-token.enc'))
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return { token: null, status: 'none' }
    return { token: null, status: 'unreadable' }
  }

  if (!(await getRememberMeAvailability())) return { token: null, status: 'locked' }
  try {
    const decrypted = await safeStorage.decryptStringAsync(encrypted)
    if (!decrypted.result) return { token: null, status: 'unreadable' }
    if (decrypted.shouldReEncrypt) {
      try {
        const rotated = await safeStorage.encryptStringAsync(decrypted.result)
        await writeAtomically(dataPath('github-token.enc'), rotated)
      } catch {
        // Keep using the recovered token for this session if rotation cannot be saved.
      }
    }
    return { token: decrypted.result, status: 'ready' }
  } catch {
    return { token: null, status: 'unreadable' }
  }
}

export async function forgetRememberedToken(): Promise<void> {
  await rm(dataPath('github-token.enc'), { force: true })
}
