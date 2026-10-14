import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from '@playwright/test'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
const productName = packageJson.build.productName
const installerName = `${productName} Setup ${packageJson.version}.exe`
const configuredInstallerPath = process.env.MAINTAINER_DESK_WINDOWS_INSTALLER_PATH
const installerPath = configuredInstallerPath
  ? resolve(projectRoot, configuredInstallerPath)
  : join(projectRoot, 'release', installerName)
const uninstallRegistryPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'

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

  const app = await electron.launch({
    executablePath: applicationPath,
    args: [`--user-data-dir=${userDataDirectory}`],
    env: appEnvironment,
    timeout: 60_000,
  })

  try {
    const page = await app.firstWindow()
    await page.getByText('Sample workspace').waitFor({ state: 'visible', timeout: 30_000 })
    assert.equal(await page.title(), productName)

    const connected = await page.evaluate(
      '(async () => (await globalThis.maintainerDesk.getState()).connected)()',
    )
    assert.equal(connected, false, 'Fresh installation must not be connected to GitHub.')
  } finally {
    await app.close()
  }

  assert.ok(
    existsSync(userDataDirectory),
    'The isolated first-run profile should have been created.',
  )
  assert.equal(
    existsSync(join(userDataDirectory, 'github-token.enc')),
    false,
    'Fresh installation unexpectedly persisted a GitHub token.',
  )
  assert.ok(existsSync(uninstallerPath), 'Installer did not create its uninstaller.')

  run(uninstallerPath, ['/currentuser', '/S'])
  await waitForUninstallCleanup(installDirectory)
  assert.ok(
    existsSync(userDataDirectory),
    'Uninstall unexpectedly removed the isolated app profile.',
  )

  cleanupSafe = true
  console.log(
    `Windows installer smoke passed: ${packageJson.version}; install, isolated app launch, and uninstall verified; GitHub disconnected.`,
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
  } else {
    console.error(
      `Windows installer smoke left its isolated test files for inspection: ${testRoot}`,
    )
  }
}
