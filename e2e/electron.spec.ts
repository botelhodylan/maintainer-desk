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
