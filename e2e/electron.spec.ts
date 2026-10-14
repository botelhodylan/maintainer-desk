import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('desktop shell loads the sandboxed preload bridge and runs the opt-in OS secure storage probe', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'maintainer-desk-e2e-'))
  const tempRoot = resolve(tmpdir())
  const resolvedUserDataDir = resolve(userDataDir)
  if (!resolvedUserDataDir.startsWith(`${tempRoot}${sep}`)) {
    throw new Error('Refusing to use an Electron test directory outside the system temp folder.')
  }

  let persistedCiphertextBase64: string | null = null
  let probePlaintext: string | null = null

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

      if (process.env.MAINTAINER_DESK_VERIFY_SECURE_STORAGE === '1') {
        probePlaintext = `maintainer-desk-secure-storage-probe-${Date.now()}`
        const storage = await app.evaluate(async ({ safeStorage }, plaintext) => {
          const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
          const backend =
            process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : null
          const usable = encryptionAvailable && backend !== 'basic_text'

          if (!usable) {
            return {
              platform: process.platform,
              backend,
              usable,
              roundTrip: false,
              plaintextInCiphertext: false,
              ciphertextBase64: null,
            }
          }

          const ciphertext = await safeStorage.encryptStringAsync(plaintext)
          const decrypted = await safeStorage.decryptStringAsync(ciphertext)
          return {
            platform: process.platform,
            backend,
            usable,
            roundTrip: decrypted.result === plaintext,
            plaintextInCiphertext: ciphertext.includes(Buffer.from(plaintext, 'utf8')),
            ciphertextBase64: ciphertext.toString('base64'),
          }
        }, probePlaintext)

        expect(storage.platform).toBe(process.platform)
        console.log(
          `Secure-storage provider probe: ${storage.platform}; ${storage.usable ? 'available' : 'session-only'}; backend=${storage.backend ?? 'platform-default'}`,
        )
        expect(diagnostics.state.snapshotStorage).toBe(storage.usable ? 'secure' : 'session-only')
        if (storage.platform === 'win32') expect(storage.usable).toBe(true)
        if (storage.usable) {
          expect(storage.roundTrip).toBe(true)
          expect(storage.plaintextInCiphertext).toBe(false)
          expect(storage.ciphertextBase64).toBeTruthy()
          persistedCiphertextBase64 = storage.ciphertextBase64
        }
      }
    } finally {
      await app.close()
    }

    if (persistedCiphertextBase64 && probePlaintext) {
      const ciphertextPath = join(resolvedUserDataDir, 'secure-storage-restart-probe.enc')
      await writeFile(ciphertextPath, Buffer.from(persistedCiphertextBase64, 'base64'), {
        mode: 0o600,
      })
      const persistedCiphertext = await readFile(ciphertextPath)
      expect(persistedCiphertext.includes(Buffer.from(probePlaintext, 'utf8'))).toBe(false)

      const restartedApp = await electron.launch({
        args: [`--user-data-dir=${userDataDir}`, resolve('.')],
      })
      try {
        const page = await restartedApp.firstWindow()
        await expect(page.getByText('Sample workspace')).toBeVisible()
        const restored = await restartedApp.evaluate(
          async ({ safeStorage }, { ciphertextBase64, plaintext }) => {
            const decrypted = await safeStorage.decryptStringAsync(
              Buffer.from(ciphertextBase64, 'base64'),
            )
            return decrypted.result === plaintext
          },
          { ciphertextBase64: persistedCiphertext.toString('base64'), plaintext: probePlaintext },
        )
        expect(restored).toBe(true)
      } finally {
        await restartedApp.close()
        await rm(ciphertextPath, { force: true })
      }
      await expect(readFile(ciphertextPath)).rejects.toMatchObject({ code: 'ENOENT' })
    }
  } finally {
    await rm(resolvedUserDataDir, { recursive: true, force: true })
  }
})

test('shows the GitHub App authorization path when public build configuration is present', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'maintainer-desk-app-config-e2e-'))
  const tempRoot = resolve(tmpdir())
  const resolvedUserDataDir = resolve(userDataDir)
  if (!resolvedUserDataDir.startsWith(`${tempRoot}${sep}`)) {
    throw new Error('Refusing to use an Electron test directory outside the system temp folder.')
  }

  const app = await electron.launch({
    args: [`--user-data-dir=${userDataDir}`, resolve('.')],
  })

  try {
    const page = await app.firstWindow()
    await expect(page.getByText('Sample workspace')).toBeVisible()

    const appState = await page.evaluate(() => window.maintainerDesk.getState())
    expect(appState.githubAppAuthAvailable).toBe(true)
    expect(appState.githubAppInstallUrl).toBe(
      'https://github.com/apps/maintainer-desk-test/installations/new',
    )

    await page.getByRole('button', { name: 'Connect GitHub', exact: true }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Connect with read-only access' })
    await expect(dialog.getByText('Read-only access to installed repositories')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Review repository access' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Connect with GitHub' })).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: 'Use a fine-grained token instead' }),
    ).toBeVisible()
  } finally {
    await app.close()
    await rm(resolvedUserDataDir, { recursive: true, force: true })
  }
})
