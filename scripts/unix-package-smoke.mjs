import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect } from '@playwright/test'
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
const upgradeVersion = nextUpgradeVersion(packageJson.version)
const releaseDirectory = join(projectRoot, 'release')
const upgradeOutputDirectory = getUpgradeSmokeOutputDirectory()

function run(command, args, timeout = 120_000) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 1024 * 1024,
  })

  if (result.error) throw result.error
  if (result.status === null) throw new Error(`${command} timed out or was terminated.`)
  if (result.status !== 0) {
    throw new Error(`${command} exited with ${result.status}: ${result.stderr || result.stdout}`)
  }

  return result
}

function isWithin(parent, candidate) {
  const relativePath = relative(parent, candidate)
  return (
    relativePath === '' ||
    (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
  )
}

function withTimeout(promise, timeoutMs, operation) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${operation} timed out after ${timeoutMs / 1000} seconds.`)),
      timeoutMs,
    )
  })

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function closeApp(app, shutdownDiagnostics) {
  const childProcess = app.process()
  const closePromise = app.close()
  try {
    await withTimeout(
      closePromise,
      process.platform === 'darwin' ? 3_000 : 15_000,
      'Closing the packaged app',
    )
  } catch (error) {
    const completedMacQuit =
      process.platform === 'darwin' &&
      shutdownDiagnostics.quitEventObserved &&
      shutdownDiagnostics.nodeExitObserved
    if (completedMacQuit) {
      console.warn(
        '[package smoke] Electron completed its quit and Node exit events, but macOS kept the native process alive; stopping the isolated smoke process.',
      )
      if (childProcess.exitCode === null && childProcess.signalCode === null) {
        childProcess.kill('SIGKILL')
      }
      await withTimeout(closePromise, 5_000, 'Stopping the packaged app after macOS teardown')
      return
    }
    if (childProcess.exitCode === null && childProcess.signalCode === null) {
      childProcess.kill('SIGKILL')
    }
    throw error
  }
}

async function launchAndVerify(
  executablePath,
  environment,
  profileDirectory,
  { expectedVersion, expectedSnapshot, seedSnapshot = false },
) {
  console.log(`Launching ${productName} in an isolated profile.`)
  const app = await electron.launch({
    executablePath,
    args: [`--user-data-dir=${profileDirectory}`, '--no-sandbox'],
    env: environment,
    timeout: 60_000,
  })
  const childProcess = app.process()
  const shutdownDiagnostics = {
    quitEventObserved: false,
    nodeExitObserved: false,
  }
  childProcess.stdout?.on('data', (output) => {
    const text = String(output)
    if (text.includes('[package-smoke] Application quit event received (0);')) {
      shutdownDiagnostics.quitEventObserved = true
    }
    if (text.includes('[package-smoke] Node process exit event received (0).')) {
      shutdownDiagnostics.nodeExitObserved = true
    }
    console.log(`[packaged app stdout] ${text.trimEnd()}`)
  })
  childProcess.stderr?.on('data', (output) => {
    console.error(`[packaged app stderr] ${String(output).trimEnd()}`)
  })
  childProcess.once('exit', (code, signal) => {
    console.log(`[packaged app exit] code=${code ?? 'null'} signal=${signal ?? 'none'}`)
  })

  let verificationError = null
  let userDataPath
  let snapshotPersisted = false
  try {
    console.log('Inspecting the packaged app main process.')
    const mainProcessState = await withTimeout(
      app.evaluate(({ app: electronApp }) => ({
        ready: electronApp.isReady(),
        packaged: electronApp.isPackaged,
        smokeDiagnosticsEnabled: process.env.MAINTAINER_DESK_PACKAGE_SMOKE === '1',
        startupPhase: globalThis.__maintainerDeskPackageSmokePhase ?? null,
      })),
      10_000,
      'Inspecting the packaged app main process',
    )
    console.log(`[package smoke] Main process: ${JSON.stringify(mainProcessState)}`)
    console.log('Waiting for the packaged app window.')
    const page = await app.firstWindow({ timeout: 45_000 })
    console.log('Verifying the app screen and disconnected state.')
    await expect(page.getByRole('button', { name: 'Help and privacy settings' })).toBeVisible({
      timeout: 30_000,
    })
    assert.equal(await page.title(), productName)

    const state = await page.evaluate('(async () => globalThis.maintainerDesk.getState())()')
    const appVersion = await app.evaluate(({ app: electronApp }) => electronApp.getVersion())
    assert.equal(appVersion, expectedVersion, 'Unexpected installed application version.')
    assert.equal(state.connected, false, 'The package smoke must remain disconnected from GitHub.')
    assertUpgradeSmokeSnapshotRestored(state, expectedSnapshot)

    userDataPath = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    if (seedSnapshot) {
      snapshotPersisted = await persistEncryptedUpgradeSmokeSnapshot(app, userDataPath)
    }
  } catch (error) {
    verificationError = error
  } finally {
    console.log('Closing the packaged app.')
    try {
      await closeApp(app, shutdownDiagnostics)
    } catch (error) {
      const cleanupMessage = error instanceof Error ? error.message : String(error)
      console.error(`Packaged app cleanup failed: ${cleanupMessage}`)
      verificationError ??= error
    }
  }

  if (verificationError) throw verificationError
  return { userDataPath, snapshotPersisted }
}

assert.ok(['darwin', 'linux'].includes(process.platform), 'Run this smoke test on macOS or Linux.')
assert.ok(existsSync(releaseDirectory), `Package output directory not found: ${releaseDirectory}`)

const expectedExtension = process.platform === 'darwin' ? '.dmg' : '.AppImage'
function packageFilesIn(directory, version) {
  return readdirSync(directory)
    .filter(
      (file) =>
        file.toLowerCase().endsWith(expectedExtension.toLowerCase()) && file.includes(version),
    )
    .map((file) => join(directory, file))
}

const packageFiles = packageFilesIn(releaseDirectory, packageJson.version)
assert.equal(
  packageFiles.length,
  1,
  `Expected one ${expectedExtension} package for ${packageJson.version} in ${releaseDirectory}.`,
)
assert.ok(
  existsSync(upgradeOutputDirectory),
  `Upgrade package output directory not found: ${upgradeOutputDirectory}`,
)
const upgradePackageFiles = packageFilesIn(upgradeOutputDirectory, upgradeVersion)
assert.equal(
  upgradePackageFiles.length,
  1,
  `Expected one ${expectedExtension} upgrade package for ${upgradeVersion} in ${upgradeOutputDirectory}.`,
)

const temporaryDirectory = resolve(tmpdir())
const testRoot = mkdtempSync(join(temporaryDirectory, 'maintainer-desk-package-smoke-'))
assert.ok(
  isWithin(temporaryDirectory, testRoot),
  'Smoke test files must stay under the OS temp folder.',
)

const homeDirectory = join(testRoot, 'home')
const profileDirectory = join(testRoot, 'electron-profile')
const installDirectory = join(testRoot, 'installed-app')
const configurationDirectory = join(testRoot, 'config')
mkdirSync(homeDirectory)
mkdirSync(profileDirectory)
mkdirSync(installDirectory)

const appEnvironment = {
  ...process.env,
  HOME: homeDirectory,
  XDG_CONFIG_HOME: configurationDirectory,
  XDG_CACHE_HOME: join(testRoot, 'cache'),
  XDG_DATA_HOME: join(testRoot, 'data'),
  APPIMAGE_EXTRACT_AND_RUN: '1',
}
for (const key of Object.keys(appEnvironment)) {
  if (/TOKEN|SECRET|CREDENTIAL|PRIVATE[_-]?KEY/i.test(key)) delete appEnvironment[key]
}
delete appEnvironment.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID
delete appEnvironment.MAINTAINER_DESK_GITHUB_APP_SLUG
delete appEnvironment.MAINTAINER_DESK_VERIFY_SECURE_STORAGE
delete appEnvironment.NODE_OPTIONS
delete appEnvironment.ELECTRON_RUN_AS_NODE
appEnvironment.MAINTAINER_DESK_PACKAGE_SMOKE = '1'

const mountedDmgPoints = new Set()
let installedExecutable
let installedBundle
let installedImage
let smokePassed = false

try {
  if (process.platform === 'darwin') {
    const mountPoint = join(testRoot, 'mounted-dmg')
    mkdirSync(mountPoint)
    console.log('Mounting the macOS disk image read-only.')
    run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mountPoint, packageFiles[0]])
    mountedDmgPoints.add(mountPoint)

    const sourceBundle = join(mountPoint, `${productName}.app`)
    installedBundle = join(installDirectory, `${productName}.app`)
    assert.ok(existsSync(sourceBundle), `Disk image does not contain ${productName}.app.`)
    console.log('Copying the app bundle from the disk image.')
    run('ditto', [sourceBundle, installedBundle], 180_000)

    const infoPlist = join(installedBundle, 'Contents', 'Info.plist')
    const executableName = run('plutil', [
      '-extract',
      'CFBundleExecutable',
      'raw',
      infoPlist,
    ]).stdout.trim()
    installedExecutable = join(installedBundle, 'Contents', 'MacOS', executableName)
    assert.ok(existsSync(installedExecutable), 'Copied app bundle is missing its executable.')
    run('hdiutil', ['detach', mountPoint, '-quiet'])
    mountedDmgPoints.delete(mountPoint)
  } else {
    installedImage = join(installDirectory, packageFiles[0].split(/[\\/]/).at(-1))
    console.log('Copying the AppImage into a temporary install directory.')
    copyFileSync(packageFiles[0], installedImage)
    chmodSync(installedImage, statSync(installedImage).mode | 0o111)
    installedExecutable = installedImage
  }

  const initialLaunch = await launchAndVerify(
    installedExecutable,
    appEnvironment,
    profileDirectory,
    {
      expectedVersion: packageJson.version,
      expectedSnapshot: false,
      seedSnapshot: true,
    },
  )
  const userDataPath = initialLaunch.userDataPath
  const snapshotPersisted = initialLaunch.snapshotPersisted
  if (process.platform === 'darwin') {
    assert.equal(
      snapshotPersisted,
      true,
      'macOS replacement smoke requires usable OS-backed secure storage for its synthetic snapshot.',
    )
  }

  const canonicalTestRoot = realpathSync(testRoot)
  const canonicalUserDataPath = realpathSync(userDataPath)
  assert.ok(
    isWithin(canonicalTestRoot, canonicalUserDataPath),
    `Packaged app wrote outside its isolated profile: ${userDataPath}`,
  )
  assert.equal(
    existsSync(join(userDataPath, 'github-token.enc')),
    false,
    'Fresh installation unexpectedly persisted a GitHub token.',
  )

  console.log(`Replacing version ${packageJson.version} with ${upgradeVersion}.`)
  if (process.platform === 'darwin') {
    const mountPoint = join(testRoot, 'mounted-upgrade-dmg')
    mkdirSync(mountPoint)
    run('hdiutil', [
      'attach',
      '-readonly',
      '-nobrowse',
      '-mountpoint',
      mountPoint,
      upgradePackageFiles[0],
    ])
    mountedDmgPoints.add(mountPoint)

    const sourceBundle = join(mountPoint, `${productName}.app`)
    const stagedBundle = join(installDirectory, `${productName}.upgrade.app`)
    assert.ok(existsSync(sourceBundle), `Upgrade disk image does not contain ${productName}.app.`)
    run('ditto', [sourceBundle, stagedBundle], 180_000)
    assert.ok(
      isWithin(canonicalTestRoot, resolve(installedBundle)),
      'Refusing to replace an app bundle outside the isolated smoke directory.',
    )
    rmSync(installedBundle, { recursive: true, force: true })
    renameSync(stagedBundle, installedBundle)

    const infoPlist = join(installedBundle, 'Contents', 'Info.plist')
    const executableName = run('plutil', [
      '-extract',
      'CFBundleExecutable',
      'raw',
      infoPlist,
    ]).stdout.trim()
    installedExecutable = join(installedBundle, 'Contents', 'MacOS', executableName)
    assert.ok(existsSync(installedExecutable), 'Replaced app bundle is missing its executable.')
    run('hdiutil', ['detach', mountPoint, '-quiet'])
    mountedDmgPoints.delete(mountPoint)
  } else {
    const stagedImage = join(installDirectory, `${productName}-upgrade.AppImage`)
    copyFileSync(upgradePackageFiles[0], stagedImage)
    chmodSync(stagedImage, statSync(stagedImage).mode | 0o111)
    renameSync(stagedImage, installedImage)
    assert.ok(
      existsSync(installedImage),
      'AppImage replacement did not create the installed image.',
    )
  }

  await launchAndVerify(installedExecutable, appEnvironment, profileDirectory, {
    expectedVersion: upgradeVersion,
    expectedSnapshot: snapshotPersisted,
  })
  assert.equal(
    existsSync(join(userDataPath, 'github-token.enc')),
    false,
    'Disconnected upgrade unexpectedly persisted a GitHub token.',
  )
  if (snapshotPersisted) {
    assert.ok(
      existsSync(join(userDataPath, 'snapshot.json')),
      'Replacement unexpectedly removed the encrypted offline snapshot.',
    )
  }

  console.log('Removing the temporary installed app copy and checking profile retention.')
  rmSync(installDirectory, { recursive: true, force: true })
  assert.equal(existsSync(installDirectory), false, 'Could not remove the installed app copy.')
  assert.ok(existsSync(userDataPath), 'Removing the app unexpectedly removed its user data.')
  if (snapshotPersisted) {
    assert.ok(
      existsSync(join(userDataPath, 'snapshot.json')),
      'Removal unexpectedly deleted the encrypted offline snapshot.',
    )
  }

  smokePassed = true
  console.log(
    `${process.platform} package replacement smoke passed: ${packageJson.version} to ${upgradeVersion}; encrypted snapshot ${snapshotPersisted ? 'preserved' : 'unavailable in this isolated Linux environment'}; GitHub disconnected.`,
  )
} finally {
  for (const mountPoint of mountedDmgPoints) {
    console.log('Detaching the macOS disk image.')
    run('hdiutil', ['detach', mountPoint, '-quiet'])
  }

  assert.ok(isWithin(temporaryDirectory, testRoot), 'Refusing cleanup outside the OS temp folder.')
  rmSync(testRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  if (smokePassed) {
    const allowedTempRoot = resolve(process.env.RUNNER_TEMP ?? tmpdir())
    const resolvedUpgradeOutput = realpathSync(upgradeOutputDirectory)
    assert.ok(
      isWithin(allowedTempRoot, resolvedUpgradeOutput) &&
        basename(resolvedUpgradeOutput) === 'maintainer-desk-upgrade-smoke',
      `Refusing cleanup outside the upgrade smoke temp directory: ${resolvedUpgradeOutput}`,
    )
    rmSync(resolvedUpgradeOutput, { recursive: true, force: true })
  }
}
