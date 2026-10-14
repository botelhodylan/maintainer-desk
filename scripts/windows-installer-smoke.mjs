import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from '@playwright/test'
import {
  getUpgradeSmokeOutputDirectory,
  nextUpgradeVersion,
} from './build-upgrade-smoke-package.mjs'
import {
  assertUpgradeSmokeSnapshotRestored,
  persistEncryptedUpgradeSmokeSnapshot,
} from './package-upgrade-fixture.mjs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
const productName = packageJson.build.productName
const installerName = `${productName} Setup ${packageJson.version}.exe`
const upgradeVersion = nextUpgradeVersion(packageJson.version)
const upgradeInstallerName = `${productName} Setup ${upgradeVersion}.exe`
const configuredInstallerPath = process.env.MAINTAINER_DESK_WINDOWS_INSTALLER_PATH
const installerPath = configuredInstallerPath
  ? resolve(projectRoot, configuredInstallerPath)
  : join(projectRoot, 'release', installerName)
const upgradeInstallerPath = join(getUpgradeSmokeOutputDirectory(), upgradeInstallerName)
const uninstallRegistryPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'

function isWithin(parent, candidate) {
  const relativePath = relative(parent, candidate)
  return (
    relativePath === '' ||
    (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
  )
}

function run(command, args, timeout = 120_000) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  })

  if (result.error) throw result.error
  if (result.status === null) throw new Error(`${command} timed out or was terminated.`)
  if (result.status !== 0) {
    throw new Error(`${command} exited with ${result.status}: ${result.stderr || result.stdout}`)
  }

  return result
}

function installedProductCount() {
  const result = spawnSync(
    'reg.exe',
    ['query', uninstallRegistryPath, '/s', '/f', productName, '/d'],
    { encoding: 'utf8', timeout: 10_000, windowsHide: true },
  )

  if (result.error) throw result.error
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`Could not query the current-user uninstall registry: ${result.stderr}`)
  }

  const output = `${result.stdout}\n${result.stderr}`
  if (result.status === 1 && !/unable to find|end of search:/i.test(output)) {
    throw new Error(`The uninstall registry query failed: ${output}`)
  }

  return output.split(/\r?\n/).filter((line) => {
    const match = line.match(/^\s*DisplayName\s+REG_\w+\s+(.+)$/i)
    return match?.[1].toLowerCase().startsWith(productName.toLowerCase())
  }).length
}

async function waitForUninstallCleanup(directory) {
  const deadline = Date.now() + 15_000

  while (Date.now() < deadline) {
    const directoryEmpty = !existsSync(directory) || readdirSync(directory).length === 0
    if (directoryEmpty && installedProductCount() === 0) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  assert.equal(
    installedProductCount(),
    0,
    'Uninstaller left a current-user uninstall registration behind.',
  )
  if (existsSync(directory)) {
    assert.deepEqual(readdirSync(directory), [], 'Uninstaller left installed files behind.')
    rmdirSync(directory)
  }
}

assert.equal(process.platform, 'win32', 'This smoke test must run on Windows.')
assert.equal(
  basename(installerPath),
  installerName,
  `Windows installer must be named "${installerName}" to match package.json.`,
)
assert.ok(existsSync(installerPath), `Windows installer not found: ${installerPath}`)
assert.ok(
  existsSync(upgradeInstallerPath),
  `Windows upgrade smoke installer not found: ${upgradeInstallerPath}`,
)
assert.equal(
  installedProductCount(),
  0,
  'Refusing to overwrite an existing Maintainer Desk installation.',
)

const temporaryRoot = resolve(tmpdir())
const testRoot = mkdtempSync(join(temporaryRoot, 'maintainer-desk-installer-smoke-'))
assert.ok(
  testRoot.startsWith(`${temporaryRoot}${sep}`),
  'Test directory must stay under the OS temp directory.',
)

const installDirectory = join(testRoot, 'install')
const userDataDirectory = join(testRoot, 'user-data')
const roamingDirectory = join(testRoot, 'roaming')
const localDirectory = join(testRoot, 'local')
const applicationPath = join(installDirectory, `${productName}.exe`)
const uninstallerPath = join(installDirectory, `Uninstall ${productName}.exe`)
const appEnvironment = {
  ...process.env,
  APPDATA: roamingDirectory,
  LOCALAPPDATA: localDirectory,
}
for (const key of Object.keys(appEnvironment)) {
  if (/TOKEN|SECRET|CREDENTIAL|PRIVATE[_-]?KEY/i.test(key)) delete appEnvironment[key]
}
delete appEnvironment.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID
delete appEnvironment.MAINTAINER_DESK_GITHUB_APP_SLUG
delete appEnvironment.MAINTAINER_DESK_WINDOWS_INSTALLER_PATH
let cleanupSafe = false
let applicationUserDataPath
let smokePassed = false

async function launchAndVerifyInstalledVersion(
  expectedVersion,
  expectedSnapshot,
  seedSnapshot = false,
) {
  const app = await electron.launch({
    executablePath: applicationPath,
    args: [`--user-data-dir=${userDataDirectory}`],
    env: appEnvironment,
    timeout: 60_000,
  })

  try {
    const page = await app.firstWindow()
    await page
      .getByRole('button', { name: 'Help and privacy settings' })
      .waitFor({ state: 'visible', timeout: 30_000 })
    assert.equal(await page.title(), productName)

    const state = await page.evaluate('(async () => globalThis.maintainerDesk.getState())()')
    const appVersion = await app.evaluate(({ app: electronApp }) => electronApp.getVersion())
    assert.equal(appVersion, expectedVersion, 'Unexpected installed application version.')
    assert.equal(state.connected, false, 'The package smoke must remain disconnected from GitHub.')
    assertUpgradeSmokeSnapshotRestored(state, expectedSnapshot)

    applicationUserDataPath = await app.evaluate(({ app: electronApp }) =>
      electronApp.getPath('userData'),
    )
    assert.ok(
      applicationUserDataPath.startsWith(`${testRoot}${sep}`),
      `Application data escaped the isolated smoke directory: ${applicationUserDataPath}`,
    )
    return {
      userDataPath: applicationUserDataPath,
      snapshotPersisted: seedSnapshot
        ? await persistEncryptedUpgradeSmokeSnapshot(
            app,
            applicationUserDataPath,
            state.canRemember,
          )
        : false,
    }
  } finally {
    await app.close()
  }
}

try {
  mkdirSync(userDataDirectory)
  mkdirSync(roamingDirectory)
  mkdirSync(localDirectory)
  run(installerPath, ['/S', `/D=${installDirectory}`])
  assert.ok(existsSync(applicationPath), 'Installer did not create the application executable.')
  assert.equal(
    installedProductCount(),
    1,
    'Expected one current-user uninstall registration after install.',
  )
  const initialLaunch = await launchAndVerifyInstalledVersion(packageJson.version, false, true)
  applicationUserDataPath = initialLaunch.userDataPath
  const snapshotPersisted = initialLaunch.snapshotPersisted
  assert.equal(
    snapshotPersisted,
    true,
    'Windows upgrade smoke requires usable OS-backed secure storage for its synthetic snapshot.',
  )

  assert.ok(
    existsSync(userDataDirectory),
    'The isolated first-run profile should have been created.',
  )
  assert.equal(
    existsSync(join(applicationUserDataPath, 'github-token.enc')),
    false,
    'Fresh installation unexpectedly persisted a GitHub token.',
  )
  assert.ok(existsSync(uninstallerPath), 'Installer did not create its uninstaller.')

  console.log(`Installing version ${upgradeVersion} over ${packageJson.version}.`)
  run(upgradeInstallerPath, ['/S', `/D=${installDirectory}`])
  assert.ok(existsSync(applicationPath), 'Upgrade did not preserve the application executable.')
  assert.equal(
    installedProductCount(),
    1,
    'Upgrade must leave exactly one current-user uninstall registration.',
  )
  const upgradedLaunch = await launchAndVerifyInstalledVersion(upgradeVersion, true)
  assert.equal(
    upgradedLaunch.userDataPath,
    applicationUserDataPath,
    'The upgrade moved the application data directory.',
  )
  assert.equal(
    upgradedLaunch.snapshotPersisted,
    false,
    'Upgrade unexpectedly seeded a second snapshot.',
  )
  assert.equal(
    existsSync(join(applicationUserDataPath, 'github-token.enc')),
    false,
    'Disconnected upgrade unexpectedly persisted a GitHub token.',
  )

  run(uninstallerPath, ['/currentuser', '/S'])
  await waitForUninstallCleanup(installDirectory)
  assert.ok(
    existsSync(applicationUserDataPath),
    'Uninstall unexpectedly removed the app data directory.',
  )
  assert.ok(
    existsSync(join(applicationUserDataPath, 'snapshot.json')),
    'Uninstall unexpectedly removed the encrypted offline snapshot.',
  )

  smokePassed = true
  cleanupSafe = true
  console.log(
    `Windows installer smoke passed: ${packageJson.version} to ${upgradeVersion}; install, isolated launch, encrypted snapshot restore, upgrade, and uninstall verified; GitHub disconnected.`,
  )
} finally {
  if (!cleanupSafe) {
    try {
      if (existsSync(uninstallerPath)) run(uninstallerPath, ['/currentuser', '/S'])
      await waitForUninstallCleanup(installDirectory)
      cleanupSafe = !existsSync(installDirectory) && installedProductCount() === 0
    } catch (error) {
      console.error(`Automatic cleanup could not complete: ${error.message}`)
    }
  }

  if (cleanupSafe) {
    assert.ok(
      testRoot.startsWith(`${temporaryRoot}${sep}`),
      'Refusing cleanup outside the OS temp directory.',
    )
    rmSync(testRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    if (smokePassed) {
      const allowedTempRoot = resolve(process.env.RUNNER_TEMP ?? tmpdir())
      const outputDirectory = getUpgradeSmokeOutputDirectory()
      const resolvedOutputDirectory = realpathSync(outputDirectory)
      assert.ok(
        isWithin(allowedTempRoot, resolvedOutputDirectory) &&
          basename(resolvedOutputDirectory) === 'maintainer-desk-upgrade-smoke',
        `Refusing cleanup outside the upgrade smoke temp directory: ${resolvedOutputDirectory}`,
      )
      rmSync(resolvedOutputDirectory, { recursive: true, force: true })
    }
  } else {
    console.error(
      `Windows installer smoke left its isolated test files for inspection: ${testRoot}`,
    )
  }
}
