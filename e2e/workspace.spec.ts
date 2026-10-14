import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { AppState, ConnectResult, Finding, Repository } from '../src/core/types'

declare global {
  interface Window {
    __completeGitHubAppAuthorization?: () => void
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const repository: Repository = {
      id: 'live-1',
      owner: 'example-org',
      name: 'docs-site',
      description: 'A local test project',
      private: true,
      defaultBranch: 'main',
      htmlUrl: 'https://github.com/example-org/docs-site',
      updatedAt: '2026-10-10T12:00:00.000Z',
    }
    const finding: Finding = {
      id: 'live-docs',
      repositoryId: repository.id,
      repositoryName: 'example-org/docs-site',
      category: 'documentation',
      severity: 'low',
      title: 'Add a CONTRIBUTING.md',
      summary: 'A contribution guide lowers the effort needed to send a first change.',
      observedAt: '2026-10-12T12:00:00.000Z',
      rationale: 'No CONTRIBUTING.md was found at the repository root.',
      recommendedAction: 'Review a starter CONTRIBUTING.md and adapt it to this project.',
      confidence: 'high',
      evidence: [
        {
          label: 'Repository root',
          detail: 'CONTRIBUTING.md was not found in the default branch.',
          filePath: 'CONTRIBUTING.md',
        },
      ],
      fixPreview: {
        filePath: 'CONTRIBUTING.md',
        before: '',
        after: '# Contributing\n',
        explanation: 'Review this sample guide.',
      },
    }
    const coverageFinding: Finding = {
      id: 'live-workflow-coverage',
      repositoryId: repository.id,
      repositoryName: 'example-org/docs-site',
      category: 'workflows',
      severity: 'info',
      title: 'GitHub rate-limited some workflow files',
      summary: 'Workflow evidence is incomplete because GitHub temporarily rate-limited the scan.',
      observedAt: '2026-10-12T12:00:00.000Z',
      rationale: 'Incomplete evidence is not a healthy check result.',
      recommendedAction: 'Wait for the cooldown, then scan again.',
      confidence: 'high',
      coverageIssue: 'rate-limited',
      evidence: [{ label: 'Workflow files', detail: 'Some workflow files could not be read.' }],
    }
    const state: AppState = {
      account: { login: 'maintainer', avatarUrl: '' },
      connected: false,
      githubAppAuthAvailable: true,
      githubAppInstallUrl: 'https://github.com/apps/maintainer-desk/installations/new',
      rememberedToken: false,
      rememberedTokenIssue: null,
      canRemember: true,
      snapshotStorage: 'secure',
      snapshot: {
        repositories: [],
        selectedRepositoryIds: [],
        findings: [],
        lastScanAt: null as string | null,
        registryChecksEnabled: false,
      },
    }
    let completeDeviceAuthorization: ((result: ConnectResult) => void) | null = null
    Object.assign(window, {
      __completeGitHubAppAuthorization: () => {
        state.connected = true
        state.snapshot.repositories = [repository]
        completeDeviceAuthorization?.({
          ok: true,
          account: state.account,
          repositories: [repository],
        })
        completeDeviceAuthorization = null
      },
    })
    window.maintainerDesk = {
      getState: async () => structuredClone(state),
      connect: async () => {
        state.connected = true
        state.snapshot.repositories = [repository]
        return { ok: true, account: state.account, repositories: [repository] }
      },
      startGitHubAppDeviceFlow: async () => ({
        ok: true,
        authorization: {
          flowId: 'e2e-device-flow',
          userCode: 'ABCD-EFGH',
          verificationUri: 'https://github.com/login/device',
          expiresAt: Date.now() + 15 * 60 * 1000,
        },
      }),
      completeGitHubAppDeviceFlow: async () =>
        new Promise((resolve) => {
          completeDeviceAuthorization = resolve
        }),
      cancelGitHubAppDeviceFlow: async () => {},
      selectRepositories: async (ids: string[]) => {
        state.snapshot.selectedRepositoryIds = ids
      },
      setRegistryChecksEnabled: async ({ enabled }) => {
        state.snapshot.registryChecksEnabled = enabled
        return enabled
      },
      scan: async () => {
        const scannedAt = new Date().toISOString()
        state.snapshot.findings = [finding, coverageFinding]
        state.snapshot.lastScanAt = scannedAt
        return {
          ok: true,
          findings: [finding, coverageFinding],
          scannedRepositoryIds: [repository.id],
          scannedAt,
        }
      },
      createPullRequest: async () => ({
        ok: true,
        url: 'https://github.com/example-org/docs-site/pull/1',
        branch: 'maintainer-desk/add-contributing-test',
      }),
      disconnect: async () => {
        state.connected = false
      },
      clearLocalData: async () => {
        state.snapshot = {
          repositories: [],
          selectedRepositoryIds: [],
          findings: [],
          lastScanAt: null,
          registryChecksEnabled: false,
        }
      },
      openExternal: async () => true,
    }
  })
})

test('connects, selects one repository, scans, and inspects an evidence-backed fix', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('Sample workspace')).toBeVisible()
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).first().click()
  await page.getByRole('button', { name: 'Use a fine-grained token instead' }).click()
  await page.getByLabel('Personal access token').fill(`github_pat_${'x'.repeat(35)}`)
  await page.getByRole('button', { name: 'Connect and list repositories' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose repositories' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'example-org/docs-site' }).check()
  await page.getByRole('button', { name: 'Save selection' }).click()
  await expect(page.getByRole('button', { name: 'Scan selected' })).toBeEnabled()
  await page.getByRole('button', { name: 'Scan selected' }).click()
  await expect(page.getByRole('heading', { name: 'Add a CONTRIBUTING.md' })).toBeVisible()
  const coverageStatus = page.getByRole('status', { name: 'Scan coverage status' })
  await expect(coverageStatus).toContainText('Some results are incomplete')
  await expect(coverageStatus).toContainText('GitHub rate-limited some requests')
  await expect(coverageStatus).toContainText('Wait for the cooldown')
  const partialScanAudit = await new AxeBuilder({ page }).analyze()
  expect(partialScanAudit.violations).toEqual([])
  await coverageStatus.getByRole('button', { name: 'Review workflows' }).click()
  await expect(
    page.getByRole('heading', { name: 'GitHub rate-limited some workflow files' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'All signals' }).click()
  await page.getByRole('button', { name: /Add a CONTRIBUTING\.md/ }).click()
  await expect(page.getByRole('heading', { name: 'Add a CONTRIBUTING.md' })).toBeVisible()
  await page.getByRole('button', { name: 'Review local fix' }).click()
  await expect(page.getByRole('dialog', { name: 'Review the suggested change' })).toBeVisible()
  await expect(page.getByText('Review this sample guide.')).toBeVisible()
  await page.getByRole('button', { name: /Continue to pull request/ }).click()
  await expect(page.getByRole('dialog', { name: 'Open a pull request' })).toBeVisible()
  await expect(page.getByText(/separate one-time token/)).toBeVisible()
})

test('connects through the GitHub App device code without sending the token to the renderer', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).first().click()

  const dialog = page.getByRole('dialog', { name: 'Connect with read-only access' })
  await expect(dialog.getByText('Read-only access to installed repositories')).toBeVisible()
  await dialog.getByRole('button', { name: 'Connect with GitHub' }).click()
  await expect(dialog.getByLabel('Device code ABCD-EFGH')).toBeVisible()
  await expect(dialog.getByRole('status')).toContainText('Waiting for GitHub approval')
  await expect(dialog.getByRole('button', { name: 'Open GitHub device login' })).toBeVisible()

  await page.evaluate(() => window.__completeGitHubAppAuthorization?.())
  await expect(page.getByRole('dialog', { name: 'Choose repositories' })).toBeVisible()
  await expect(page.getByText('ghu_', { exact: false })).toHaveCount(0)
  await expect(page.getByText('ghr_', { exact: false })).toHaveCount(0)
})

test('keeps public npm registry requests off until the setting is enabled', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()

  const setting = page.getByRole('switch', { name: 'Public npm registry checks' })
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText('OFF · no registry requests')).toBeVisible()
  await setting.click()
  await expect(setting).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('ON · npm requests enabled')).toBeVisible()
  await setting.click()
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await page.setViewportSize({ width: 820, height: 760 })
  await expect(setting).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
})

test('explains secret-scanning alerts without showing a matched secret value', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Sample workspace')).toBeVisible()
  await page.getByRole('button', { name: 'Security', exact: true }).click()
  await page.getByRole('button', { name: /An active GitHub token may be exposed/ }).click()

  await expect(
    page.getByRole('heading', { name: 'An active GitHub token may be exposed' }),
  ).toBeVisible()
  await expect(page.getByText('active · config/settings.ts:28')).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Finding details' })
      .getByText(/matched value is not shown or saved/),
  ).toBeVisible()
  const securityFindingAudit = await new AxeBuilder({ page }).analyze()
  expect(securityFindingAudit.violations).toEqual([])
})

test('lets maintainers review a failed workflow from the workflow filter', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Sample workspace')).toBeVisible()
  await page.getByRole('button', { name: 'Workflows', exact: true }).click()
  await page.getByRole('button', { name: /The main branch check is failing/ }).click()

  await expect(
    page.getByRole('heading', { name: 'The main branch check is failing' }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Finding details' }).getByText(/3 failed runs in a row/),
  ).toBeVisible()
})

test('keeps the dashboard and connection dialog keyboard and contrast accessible', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('Sample workspace')).toBeVisible()
  const dashboardAudit = await new AxeBuilder({ page }).analyze()
  expect(dashboardAudit.violations).toEqual([])

  const connectButton = page.getByRole('button', { name: 'Connect GitHub', exact: true }).first()
  await connectButton.click()
  const connectionDialog = page.getByRole('dialog', { name: 'Connect with read-only access' })
  await expect(connectionDialog).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close connection dialog' })).toBeFocused()
  const dialogAudit = await new AxeBuilder({ page }).analyze()
  expect(dialogAudit.violations).toEqual([])

  await page.keyboard.press('Escape')
  await expect(connectionDialog).toBeHidden()
  await expect(connectButton).toBeFocused()
})

test('keeps narrow dashboard filters visible without horizontal page overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByText('Sample workspace')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Documentation', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dependencies', exact: true })).toBeVisible()

  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(pageWidth).toBeLessThanOrEqual(390)

  const mobileAudit = await new AxeBuilder({ page }).analyze()
  expect(mobileAudit.violations).toEqual([])
})
