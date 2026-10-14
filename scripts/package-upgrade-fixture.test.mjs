import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  persistEncryptedUpgradeSmokeSnapshot,
  upgradeSmokeSnapshotJson,
} from './package-upgrade-fixture.mjs'

describe('package upgrade snapshot fixture', () => {
  let temporaryDirectory

  afterEach(async () => {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true })
    temporaryDirectory = undefined
  })

  it('does not touch Electron safeStorage when the bounded readiness probe is unavailable', async () => {
    const app = { evaluate: vi.fn() }

    await expect(persistEncryptedUpgradeSmokeSnapshot(app, 'unused', false)).resolves.toBe(false)
    expect(app.evaluate).not.toHaveBeenCalled()
  })

  it('writes the encrypted synthetic fixture using the app snapshot format', async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'maintainer-desk-upgrade-fixture-'))
    const userDataDirectory = join(temporaryDirectory, 'user-data')
    await mkdir(userDataDirectory)
    const encryptedBase64 = Buffer.from('synthetic-test-ciphertext').toString('base64')
    const app = {
      evaluate: vi.fn(async (_operation, plaintext) => {
        expect(plaintext).toBe(upgradeSmokeSnapshotJson())
        return encryptedBase64
      }),
    }

    await expect(persistEncryptedUpgradeSmokeSnapshot(app, userDataDirectory, true)).resolves.toBe(
      true,
    )

    const persisted = await readFile(join(userDataDirectory, 'snapshot.json'), 'utf8')
    expect(persisted).toBe(`MAINTAINER_DESK_SNAPSHOT_V1:${encryptedBase64}`)
    expect(persisted).not.toContain('upgrade-smoke-fixture')
    expect(app.evaluate).toHaveBeenCalledOnce()
  })
})
