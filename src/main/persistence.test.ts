import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const storageMock = vi.hoisted(() => ({
  userDataPath: '',
  secureAvailable: true,
  availabilityNeverSettles: false,
  backend: 'gnome_libsecret',
  backendCalls: 0,
  reEncrypt: false,
  failEncryption: false,
}))

vi.mock('electron', () => ({
  app: { getPath: () => storageMock.userDataPath },
  safeStorage: {
    isAsyncEncryptionAvailable: () =>
      storageMock.availabilityNeverSettles
        ? new Promise<boolean>(() => {})
        : Promise.resolve(storageMock.secureAvailable),
    getSelectedStorageBackend: () => {
      storageMock.backendCalls++
      return storageMock.backend
    },
    encryptStringAsync: async (value: string) => {
      if (storageMock.failEncryption) throw new Error('mock encryption failure')
      return Buffer.from(`encrypted:${Buffer.from(value, 'utf8').toString('base64')}`)
    },
    decryptStringAsync: async (value: Buffer) => {
      const encoded = value.toString('utf8')
      return {
        result: encoded.startsWith('encrypted:')
          ? Buffer.from(encoded.replace(/^encrypted:/, ''), 'base64').toString('utf8')
          : '',
        shouldReEncrypt: storageMock.reEncrypt,
      }
    },
  },
}))

import {
  clearSnapshot,
  forgetRememberedToken,
  getRememberMeAvailability,
  loadRememberedToken,
  readSnapshot,
  storeRememberedToken,
  writeSnapshot,
} from './persistence'
import type { LocalSnapshot } from '../core/types'

const privateSnapshot: LocalSnapshot = {
  repositories: [
    {
      id: 'private-1',
      owner: 'example',
      name: 'private-project',
      description: 'Private repository metadata',
      private: true,
      defaultBranch: 'main',
      htmlUrl: 'https://github.com/example/private-project',
      updatedAt: '2026-10-12T12:00:00.000Z',
    },
  ],
  selectedRepositoryIds: ['private-1'],
  findings: [],
  lastScanAt: '2026-10-12T12:00:00.000Z',
  registryChecksEnabled: false,
}

let userDataPath: string

beforeEach(async () => {
  userDataPath = await mkdtemp(join(tmpdir(), 'maintainer-desk-persistence-'))
  storageMock.userDataPath = userDataPath
  storageMock.secureAvailable = true
  storageMock.availabilityNeverSettles = false
  storageMock.backend = 'gnome_libsecret'
  storageMock.backendCalls = 0
  storageMock.reEncrypt = false
  storageMock.failEncryption = false
})

afterEach(async () => {
  await rm(userDataPath, { recursive: true, force: true })
})

describe('encrypted local snapshot persistence', () => {
  it('checks Linux fallback storage only on Linux', async () => {
    storageMock.backend = 'basic_text'
    await expect(getRememberMeAvailability('linux')).resolves.toBe(false)
    storageMock.backend = 'gnome_libsecret'
    await expect(getRememberMeAvailability('linux')).resolves.toBe(true)
    await expect(getRememberMeAvailability('win32')).resolves.toBe(true)
    await expect(getRememberMeAvailability('darwin')).resolves.toBe(true)
    expect(storageMock.backendCalls).toBe(2)
  })

  it('persists, restores, and removes an opted-in remembered token through safeStorage', async () => {
    const token = 'mock-github-token-for-tests'
    await storeRememberedToken(token)

    const storedToken = await readFile(join(userDataPath, 'github-token.enc'), 'utf8')
    expect(storedToken).not.toContain(token)
    await expect(loadRememberedToken()).resolves.toEqual({ token, status: 'ready' })

    await forgetRememberedToken()
    await expect(readFile(join(userDataPath, 'github-token.enc'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('keeps a recovered remembered token available if key rotation cannot be saved', async () => {
    const token = 'mock-github-token-for-tests'
    await storeRememberedToken(token)
    const original = await readFile(join(userDataPath, 'github-token.enc'), 'utf8')
    storageMock.reEncrypt = true
    storageMock.failEncryption = true

    await expect(loadRememberedToken()).resolves.toEqual({ token, status: 'ready' })
    await expect(readFile(join(userDataPath, 'github-token.enc'), 'utf8')).resolves.toBe(original)
  })

  it('does not save or load a remembered token when secure storage is unavailable', async () => {
    storageMock.secureAvailable = false

    await expect(storeRememberedToken('mock-github-token-for-tests')).rejects.toThrow(
      'The token was not saved',
    )
    await expect(loadRememberedToken()).resolves.toEqual({ token: null, status: 'none' })
    await expect(readFile(join(userDataPath, 'github-token.enc'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('preserves a remembered token and reports it locked when OS secure storage is unavailable', async () => {
    await storeRememberedToken('mock-github-token-for-tests')
    storageMock.secureAvailable = false

    await expect(loadRememberedToken()).resolves.toEqual({ token: null, status: 'locked' })
    await expect(readFile(join(userDataPath, 'github-token.enc'))).resolves.toBeDefined()
  })

  it('reports an unreadable remembered token without deleting it', async () => {
    const encryptedTokenPath = join(userDataPath, 'github-token.enc')
    await writeFile(encryptedTokenPath, 'corrupt-token-data', 'utf8')

    await expect(loadRememberedToken()).resolves.toEqual({ token: null, status: 'unreadable' })
    await expect(readFile(encryptedTokenPath, 'utf8')).resolves.toBe('corrupt-token-data')
  })

  it('writes only an OS-encrypted snapshot and reads it back', async () => {
    expect(await writeSnapshot(privateSnapshot)).toBe(true)

    const file = await readFile(join(userDataPath, 'snapshot.json'), 'utf8')
    expect(file.startsWith('MAINTAINER_DESK_SNAPSHOT_V1:')).toBe(true)
    expect(file).not.toContain('private-project')
    expect(file).not.toContain('Private repository metadata')
    await expect(readSnapshot()).resolves.toEqual({
      snapshot: privateSnapshot,
      storageStatus: 'secure',
    })
  })

  it('persists the opt-in registry setting in the encrypted snapshot', async () => {
    const snapshot = { ...privateSnapshot, registryChecksEnabled: true }
    await expect(writeSnapshot(snapshot)).resolves.toBe(true)
    await expect(readSnapshot()).resolves.toEqual({ snapshot, storageStatus: 'secure' })
  })

  it('defaults older snapshots to public registry checks off', async () => {
    const legacySnapshot = JSON.parse(JSON.stringify(privateSnapshot)) as Record<string, unknown>
    delete legacySnapshot.registryChecksEnabled
    await writeFile(join(userDataPath, 'snapshot.json'), JSON.stringify(legacySnapshot), 'utf8')

    await expect(readSnapshot()).resolves.toMatchObject({
      snapshot: { registryChecksEnabled: false },
      storageStatus: 'secure',
    })
  })

  it('migrates a legacy plaintext snapshot only after encrypted replacement succeeds', async () => {
    await writeFile(join(userDataPath, 'snapshot.json'), JSON.stringify(privateSnapshot), 'utf8')

    await expect(readSnapshot()).resolves.toEqual({
      snapshot: privateSnapshot,
      storageStatus: 'secure',
    })
    const migrated = await readFile(join(userDataPath, 'snapshot.json'), 'utf8')
    expect(migrated.startsWith('MAINTAINER_DESK_SNAPSHOT_V1:')).toBe(true)
    expect(migrated).not.toContain('private-project')
  })

  it('keeps new snapshots in memory when OS-backed encryption is unavailable', async () => {
    storageMock.secureAvailable = false

    await expect(writeSnapshot(privateSnapshot)).resolves.toBe(false)
    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
    await expect(readSnapshot()).resolves.toMatchObject({ storageStatus: 'session-only' })
  })

  it('preserves and reports an existing plaintext snapshot when migration is unavailable', async () => {
    storageMock.secureAvailable = false
    const legacyContent = JSON.stringify(privateSnapshot)
    await writeFile(join(userDataPath, 'snapshot.json'), legacyContent, 'utf8')

    await expect(readSnapshot()).resolves.toEqual({
      snapshot: privateSnapshot,
      storageStatus: 'legacy-plaintext',
    })
    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).resolves.toBe(legacyContent)
  })

  it('preserves an encrypted snapshot if the OS secure store cannot unlock it', async () => {
    await writeSnapshot(privateSnapshot)
    storageMock.secureAvailable = false

    await expect(readSnapshot()).resolves.toMatchObject({
      snapshot: {
        repositories: [],
        findings: [],
        selectedRepositoryIds: [],
        lastScanAt: null,
        registryChecksEnabled: false,
      },
      storageStatus: 'locked',
    })
    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).resolves.toContain(
      'MAINTAINER_DESK_SNAPSHOT_V1:',
    )
  })

  it('reports a decrypted but malformed snapshot as unreadable and preserves the file', async () => {
    const malformed =
      'MAINTAINER_DESK_SNAPSHOT_V1:' +
      Buffer.from(`encrypted:${Buffer.from('not-json').toString('base64')}`).toString('base64')
    await writeFile(join(userDataPath, 'snapshot.json'), malformed, 'utf8')

    await expect(readSnapshot()).resolves.toMatchObject({ storageStatus: 'unreadable' })
    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).resolves.toBe(malformed)
  })

  it('keeps a recovered snapshot available if OS key rotation cannot rewrite it', async () => {
    await writeSnapshot(privateSnapshot)
    const original = await readFile(join(userDataPath, 'snapshot.json'), 'utf8')
    storageMock.reEncrypt = true
    storageMock.failEncryption = true

    await expect(readSnapshot()).resolves.toEqual({
      snapshot: privateSnapshot,
      storageStatus: 'secure',
    })
    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).resolves.toBe(original)
  })

  it('clears the saved snapshot on explicit deletion', async () => {
    await writeSnapshot(privateSnapshot)
    await clearSnapshot()

    await expect(readFile(join(userDataPath, 'snapshot.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('falls back to session-only storage when the OS availability probe stalls', async () => {
    storageMock.availabilityNeverSettles = true

    await expect(getRememberMeAvailability(process.platform, 5)).resolves.toBe(false)
    await expect(readSnapshot()).resolves.toMatchObject({ storageStatus: 'session-only' })
    await expect(readFile(join(userDataPath, 'snapshot.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })
})
