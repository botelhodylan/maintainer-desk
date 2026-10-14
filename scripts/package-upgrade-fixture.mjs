import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const SNAPSHOT_PREFIX = 'MAINTAINER_DESK_SNAPSHOT_V1:'
export const UPGRADE_SMOKE_REPOSITORY_ID = 'maintainer-desk-upgrade-smoke'
export const UPGRADE_SMOKE_REPOSITORY_NAME = 'upgrade-smoke-fixture'

const upgradeSmokeSnapshot = {
  repositories: [
    {
      id: UPGRADE_SMOKE_REPOSITORY_ID,
      name: UPGRADE_SMOKE_REPOSITORY_NAME,
      owner: 'maintainer-desk-acceptance',
      description: 'Synthetic package-upgrade fixture; no GitHub access is used.',
      private: false,
      defaultBranch: 'main',
      htmlUrl: 'https://github.com/maintainer-desk-acceptance/upgrade-smoke-fixture',
      updatedAt: '2026-10-14T12:00:00.000Z',
    },
  ],
  selectedRepositoryIds: [UPGRADE_SMOKE_REPOSITORY_ID],
  findings: [],
  lastScanAt: '2026-10-14T12:00:00.000Z',
  registryChecksEnabled: false,
}

export function upgradeSmokeSnapshotJson() {
  return JSON.stringify(upgradeSmokeSnapshot)
}

export async function persistEncryptedUpgradeSmokeSnapshot(app, userDataDirectory) {
  const serialized = upgradeSmokeSnapshotJson()
  const encryptedBase64 = await app.evaluate(async ({ safeStorage }, plaintext) => {
    const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
    const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : null
    if (!encryptionAvailable || backend === 'basic_text') return null

    const ciphertext = await safeStorage.encryptStringAsync(plaintext)
    if (ciphertext.includes(Buffer.from(plaintext, 'utf8'))) {
      throw new Error('OS secure storage returned ciphertext containing the snapshot text.')
    }
    return ciphertext.toString('base64')
  }, serialized)

  if (!encryptedBase64) return false
  const snapshotPath = join(userDataDirectory, 'snapshot.json')
  await writeFile(snapshotPath, SNAPSHOT_PREFIX + encryptedBase64, { mode: 0o600 })
  const persisted = await readFile(snapshotPath, 'utf8')
  assert.ok(persisted.startsWith(SNAPSHOT_PREFIX), 'Encrypted snapshot prefix was not persisted.')
  assert.equal(
    Buffer.from(persisted, 'utf8').includes(Buffer.from(serialized, 'utf8')),
    false,
    'Snapshot fixture was persisted in plaintext.',
  )
  return true
}

export function assertUpgradeSmokeSnapshotRestored(state, expected) {
  if (!expected) {
    assert.deepEqual(
      state.snapshot.repositories,
      [],
      'An unsupported secure-storage backend unexpectedly retained an offline snapshot.',
    )
    return
  }

  assert.equal(state.snapshotStorage, 'secure', 'Upgrade did not restore the encrypted snapshot.')
  assert.deepEqual(
    state.snapshot.repositories.map((repository) => repository.id),
    [UPGRADE_SMOKE_REPOSITORY_ID],
    'Upgrade did not preserve the offline repository snapshot.',
  )
  assert.deepEqual(state.snapshot.selectedRepositoryIds, [UPGRADE_SMOKE_REPOSITORY_ID])
}
