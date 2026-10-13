import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import {
  createGitHubClient,
  createRemediationPullRequest,
  getAccount,
  isRateLimitFailure,
  listRepositories,
  scanRepository,
  verifyAuthenticatedAccount,
} from '../core/github'
import {
  findingSchema,
  type AppState,
  type Finding,
  type LocalSnapshot,
  type Repository,
  type ScanResult,
} from '../core/types'
import {
  removeRegistryDerivedFindings,
  type DependencyRegistryFetch,
} from '../core/dependencyFreshness'
import {
  clearSnapshot,
  forgetRememberedToken,
  getRememberMeAvailability,
  loadRememberedToken,
  readSnapshot,
  storeRememberedToken,
  writeSnapshot,
} from './persistence'
import { restoreRememberedSession } from './restoreSession'

const MAX_SELECTED_REPOSITORIES = 25
let mainWindow: BrowserWindow | null = null
let activeToken: string | null = null
let activeAccount: AppState['account'] = null
let rememberedToken = false
let rememberedTokenIssue: AppState['rememberedTokenIssue'] = null
let snapshotStorage: AppState['snapshotStorage'] = 'session-only'
let activeRegistryLookup: AbortController | null = null
let snapshotWriteQueue: Promise<void> = Promise.resolve()
let snapshot: LocalSnapshot = {
  repositories: [],
  selectedRepositoryIds: [],
  findings: [],
  lastScanAt: null,
  registryChecksEnabled: false,
}

const rendererUrl = process.env.ELECTRON_RENDERER_URL

function trustedSender(event: Electron.IpcMainInvokeEvent): boolean {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false
  const frameUrl = event.senderFrame?.url
  if (!frameUrl) return false
  if (rendererUrl) {
    try {
      return new URL(frameUrl).origin === new URL(rendererUrl).origin
    } catch {
      return false
    }
  }
  return frameUrl.startsWith('file://')
}

function register<T extends unknown[], R>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: T) => R | Promise<R>,
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!trustedSender(event)) throw new Error('Untrusted application frame.')
    return handler(event, ...(args as T))
  })
}

function safeGitHubError(error: unknown): string {
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status: number }).status)
      : 0
  if (isRateLimitFailure(error))
    return 'GitHub rate-limited this request. Wait for its cooldown to pass, then try again.'
  if (status === 401) return 'GitHub rejected this token. Check that it is current, then try again.'
  if (status === 403)
    return 'GitHub denied access. Confirm the token’s selected repositories and read permissions.'
  if (status === 404) return 'GitHub could not find a repository available to this token.'
  if (
    error instanceof Error &&
    error.message === 'OS secure storage is unavailable. The token was not saved.'
  )
    return 'GitHub verified the token, but secure storage became unavailable. Turn off Remember me and try again; the token was not saved.'
  return 'Could not connect to GitHub. Check the network and token, then try again.'
}

function makeWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 820,
    minHeight: 600,
    backgroundColor: '#0b0f19',
    title: 'Maintainer Desk',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void openGitHubUrl(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const sameRenderer = rendererUrl
      ? new URL(url).origin === new URL(rendererUrl).origin
      : url.startsWith('file://')
    if (!sameRenderer) event.preventDefault()
  })

  if (rendererUrl) void mainWindow.loadURL(rendererUrl)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

async function openGitHubUrl(url: string): Promise<boolean> {
  try {
    const parsed = new URL(url)
    if (
      parsed.protocol !== 'https:' ||
      !['github.com', 'docs.github.com'].includes(parsed.hostname)
    )
      return false
    await shell.openExternal(parsed.toString())
    return true
  } catch {
    return false
  }
}

function persistSnapshot(): Promise<void> {
  const candidate = snapshot
  const write = async () => {
    try {
      const persisted = await writeSnapshot(candidate)
      if (persisted) snapshotStorage = 'secure'
      else if (snapshotStorage !== 'legacy-plaintext') snapshotStorage = 'session-only'
    } catch {
      if (snapshotStorage !== 'legacy-plaintext') snapshotStorage = 'session-only'
    }
  }
  snapshotWriteQueue = snapshotWriteQueue.then(write, write)
  return snapshotWriteQueue
}

function sortRepositories(repositories: Repository[]): Repository[] {
  return [...repositories].sort(
    (a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name),
  )
}

function registerIpc(): void {
  register('maintainer-desk:get-state', async () => {
    const canRemember = await getRememberMeAvailability()
    return {
      account: activeAccount,
      connected: Boolean(activeToken),
      rememberedToken,
      rememberedTokenIssue,
      canRemember,
      snapshotStorage,
      snapshot,
    } satisfies AppState
  })

  register(
    'maintainer-desk:connect',
    async (_event, input: { token: string; rememberMe: boolean }) => {
      const token = typeof input?.token === 'string' ? input.token.trim() : ''
      if (token.length < 20 || token.length > 512 || !/^[A-Za-z0-9_]+$/.test(token)) {
        return { ok: false as const, error: 'Paste a GitHub personal access token.' }
      }

      try {
        const client = createGitHubClient(token)
        const [account, repositories] = await Promise.all([
          getAccount(client),
          listRepositories(client),
        ])
        if (input.rememberMe) await storeRememberedToken(token)
        else await forgetRememberedToken()

        activeToken = token
        activeAccount = account
        rememberedToken = input.rememberMe
        rememberedTokenIssue = null
        const availableIds = new Set(repositories.map((repository) => repository.id))
        const selectedRepositoryIds = snapshot.selectedRepositoryIds.filter((id) =>
          availableIds.has(id),
        )
        snapshot = {
          ...snapshot,
          repositories: sortRepositories(repositories),
          selectedRepositoryIds,
        }
        await persistSnapshot()
        return { ok: true as const, account, repositories: snapshot.repositories }
      } catch (error) {
        return { ok: false as const, error: safeGitHubError(error) }
      }
    },
  )

  register('maintainer-desk:select-repositories', async (_event, repositoryIds: string[]) => {
    const requested = Array.isArray(repositoryIds)
      ? repositoryIds.filter((id): id is string => typeof id === 'string')
      : []
    const allowed = new Set(snapshot.repositories.map((repository) => repository.id))
    const selectedRepositoryIds = [...new Set(requested)]
      .filter((id) => allowed.has(id))
      .slice(0, MAX_SELECTED_REPOSITORIES)
    snapshot = { ...snapshot, selectedRepositoryIds }
    await persistSnapshot()
  })

  register(
    'maintainer-desk:set-registry-checks-enabled',
    async (_event, input: { enabled: boolean; confirmed: boolean }) => {
      const enabled = input?.enabled === true
      if (enabled && !snapshot.registryChecksEnabled) {
        if (input?.confirmed !== true || !mainWindow) return false
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: 'Enable public npm registry checks?',
          message:
            'Direct dependency names from supported npm lockfiles will be sent to registry.npmjs.org.',
          detail:
            'Maintainer Desk compares checked-in npm lockfile versions locally. It sends package names only; it does not send package versions, repository names, source files, or your GitHub token. npm can see your network address and request times. Internal package names can be confidential. Turn this setting off at any time; existing registry findings will be removed.',
          buttons: ['Enable checks', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        })
        if (result.response !== 0) return false
      }
      if (!enabled) {
        activeRegistryLookup?.abort()
        activeRegistryLookup = null
      }
      snapshot = {
        ...snapshot,
        registryChecksEnabled: enabled,
        ...(enabled
          ? {}
          : {
              findings: removeRegistryDerivedFindings(snapshot.findings),
            }),
      }
      await persistSnapshot()
      return snapshot.registryChecksEnabled
    },
  )

  register('maintainer-desk:scan', async (): Promise<ScanResult> => {
    if (!activeToken)
      return {
        ok: false,
        findings: [],
        scannedRepositoryIds: [],
        scannedAt: new Date().toISOString(),
        error: 'Connect to GitHub before scanning.',
      }
    const selectedIds = new Set(snapshot.selectedRepositoryIds)
    const repositories = snapshot.repositories.filter((repository) =>
      selectedIds.has(repository.id),
    )
    if (!repositories.length)
      return {
        ok: false,
        findings: [],
        scannedRepositoryIds: [],
        scannedAt: new Date().toISOString(),
        error: 'Select at least one repository to scan.',
      }

    const client = createGitHubClient(activeToken)
    const accountLogin = activeAccount?.login ?? null
    const registryChecksEnabledAtStart = snapshot.registryChecksEnabled
    if (activeRegistryLookup) activeRegistryLookup.abort()
    const registryController = registryChecksEnabledAtStart ? new AbortController() : null
    activeRegistryLookup = registryController
    const registryFetch: DependencyRegistryFetch | undefined = registryController
      ? (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([registryController.signal, init.signal])
              : registryController.signal,
          })
      : undefined
    const collected: Finding[] = []
    let nextIndex = 0
    const worker = async () => {
      while (nextIndex < repositories.length) {
        const repository = repositories[nextIndex++]
        collected.push(
          ...(await scanRepository(client, repository, accountLogin, new Date(), {
            registryChecksEnabled: registryChecksEnabledAtStart,
            registryFetch,
          })),
        )
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(3, repositories.length) }, () => worker()))
      const scannedAt = new Date().toISOString()
      const parsedFindings = findingSchema.array().parse(collected)
      const validFindings =
        snapshot.registryChecksEnabled === registryChecksEnabledAtStart
          ? parsedFindings
          : removeRegistryDerivedFindings(parsedFindings)
      snapshot = {
        ...snapshot,
        findings: [
          ...snapshot.findings.filter((finding) => !selectedIds.has(finding.repositoryId)),
          ...validFindings,
        ],
        lastScanAt: scannedAt,
      }
      await persistSnapshot()
      return {
        ok: true,
        findings: validFindings,
        scannedRepositoryIds: repositories.map((repository) => repository.id),
        scannedAt,
      }
    } catch {
      return {
        ok: false,
        findings: [],
        scannedRepositoryIds: [],
        scannedAt: new Date().toISOString(),
        error: 'The scan stopped unexpectedly. Check your connection and try again.',
      }
    } finally {
      if (activeRegistryLookup === registryController) activeRegistryLookup = null
    }
  })

  register(
    'maintainer-desk:create-pr',
    async (_event, input: { findingId: string; token: string; confirmed: boolean }) => {
      const token = typeof input?.token === 'string' ? input.token.trim() : ''
      if (input?.confirmed !== true)
        return {
          ok: false as const,
          error: 'Review the preview and confirm the pull request first.',
        }
      if (token.length < 20 || token.length > 512 || !/^[A-Za-z0-9_]+$/.test(token)) {
        return {
          ok: false as const,
          error: 'Paste a one-time GitHub token with the required write access.',
        }
      }
      const finding = snapshot.findings.find(
        (item) => item.id === input.findingId && item.fixPreview,
      )
      if (!finding)
        return {
          ok: false as const,
          error: 'This fix preview is no longer available. Scan again to refresh it.',
        }
      const repository = snapshot.repositories.find((item) => item.id === finding.repositoryId)
      if (!repository || !snapshot.selectedRepositoryIds.includes(repository.id)) {
        return {
          ok: false as const,
          error: 'Select this repository before requesting a pull request.',
        }
      }
      return createRemediationPullRequest(createGitHubClient(token), repository, finding)
    },
  )

  register('maintainer-desk:disconnect', async () => {
    activeRegistryLookup?.abort()
    activeRegistryLookup = null
    activeToken = null
    activeAccount = null
    rememberedToken = false
    rememberedTokenIssue = null
    await forgetRememberedToken()
  })

  register('maintainer-desk:clear-local-data', async () => {
    activeRegistryLookup?.abort()
    activeRegistryLookup = null
    snapshot = {
      repositories: [],
      selectedRepositoryIds: [],
      findings: [],
      lastScanAt: null,
      registryChecksEnabled: false,
    }
    await clearSnapshot()
    await forgetRememberedToken()
    activeToken = null
    activeAccount = null
    rememberedToken = false
    rememberedTokenIssue = null
    snapshotStorage = (await getRememberMeAvailability()) ? 'secure' : 'session-only'
  })

  register('maintainer-desk:open-external', async (_event, url: string) => openGitHubUrl(url))
}

app.whenReady().then(async () => {
  const storedSnapshot = await readSnapshot()
  snapshot = storedSnapshot.snapshot
  snapshotStorage = storedSnapshot.storageStatus
  const restoredSession = await restoreRememberedSession(await loadRememberedToken(), (token) =>
    verifyAuthenticatedAccount(createGitHubClient(token)),
  )
  activeToken = restoredSession.activeToken
  activeAccount = restoredSession.activeAccount
  rememberedToken = restoredSession.rememberedToken
  rememberedTokenIssue = restoredSession.rememberedTokenIssue
  registerIpc()
  makeWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) makeWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  activeRegistryLookup?.abort()
  activeRegistryLookup = null
  activeToken = null
})
