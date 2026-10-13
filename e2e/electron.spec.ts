import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('desktop shell loads the sandboxed preload bridge and local demo state', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'maintainer-desk-e2e-'))
  const tempRoot = resolve(tmpdir())
  const resolvedUserDataDir = resolve(userDataDir)
  if (!resolvedUserDataDir.startsWith(`${tempRoot}${sep}`)) {
    throw new Error('Refusing to use an Electron test directory outside the system temp folder.')
  }

  try {
    const app = await electron.launch({
      args: [`--user-data-dir=${userDataDir}`, resolve('.')],
    })
    try {
      const page = await app.firstWindow()
      await expect(page.getByText('Sample workspace')).toBeVisible()
      const diagnostics = await page.evaluate(async () => ({
        bridgeAvailable: typeof window.maintainerDesk === 'object',
        nodeIntegration: typeof (window as Window & { require?: unknown }).require !== 'undefined',
        processExposure: typeof (window as Window & { process?: unknown }).process !== 'undefined',
        state: await window.maintainerDesk.getState(),
      }))

      expect(diagnostics.bridgeAvailable).toBe(true)
      expect(diagnostics.nodeIntegration).toBe(false)
      expect(diagnostics.processExposure).toBe(false)
      expect(diagnostics.state.connected).toBe(false)
      expect(diagnostics.state.snapshot.repositories).toEqual([])
    } finally {
      await app.close()
    }
  } finally {
    await rm(resolvedUserDataDir, { recursive: true, force: true })
  }
})

test('OS secure storage reports only protected backends and round-trips a dummy value', async () => {
  test.skip(
    process.env.MAINTAINER_DESK_VERIFY_SECURE_STORAGE !== '1',
    'Set MAINTAINER_DESK_VERIFY_SECURE_STORAGE=1 to probe the current OS credential provider.',
  )

  const userDataDir = await mkdtemp(join(tmpdir(), 'maintainer-desk-secure-storage-e2e-'))
  const tempRoot = resolve(tmpdir())
  const resolvedUserDataDir = resolve(userDataDir)
  if (!resolvedUserDataDir.startsWith(`${tempRoot}${sep}`)) {
    throw new Error('Refusing to use an Electron test directory outside the system temp folder.')
  }

  try {
    const app = await electron.launch({
      args: [`--user-data-dir=${userDataDir}`, resolve('.')],
    })
    try {
      const storage = await app.evaluate(async ({ safeStorage }) => {
        const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
        const backend =
          process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : null
        const usable = encryptionAvailable && backend !== 'basic_text'

        if (!usable) {
          return {
            platform: process.platform,
            usable,
            roundTrip: false,
            plaintextInCiphertext: false,
          }
        }

        const plaintext = `maintainer-desk-secure-storage-probe-${Date.now()}`
        const ciphertext = await safeStorage.encryptStringAsync(plaintext)
        const decrypted = await safeStorage.decryptStringAsync(ciphertext)
        return {
          platform: process.platform,
          usable,
          roundTrip: decrypted.result === plaintext,
          plaintextInCiphertext: ciphertext.includes(Buffer.from(plaintext, 'utf8')),
        }
      })
      const page = await app.firstWindow()
      const snapshotStorage = await page.evaluate(async () => {
        const state = await window.maintainerDesk.getState()
        return state.snapshotStorage
      })

      expect(snapshotStorage).toBe(storage.usable ? 'secure' : 'session-only')
      if (storage.platform === 'win32') expect(storage.usable).toBe(true)
      if (storage.usable) {
        expect(storage.roundTrip).toBe(true)
        expect(storage.plaintextInCiphertext).toBe(false)
      }
    } finally {
      await app.close()
    }
  } finally {
    await rm(resolvedUserDataDir, { recursive: true, force: true })
  }
})
