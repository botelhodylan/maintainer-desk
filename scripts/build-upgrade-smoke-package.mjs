import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inc, valid } from 'semver'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const builderCli = join(projectRoot, 'node_modules', 'electron-builder', 'cli.js')
const targetByPlatform = {
  Windows: ['--win', 'nsis'],
  macOS: ['--mac', 'dmg'],
  Linux: ['--linux', 'AppImage'],
}

export function nextUpgradeVersion(currentVersion) {
  if (!valid(currentVersion)) throw new Error(`Invalid package version: ${currentVersion}`)
  const version = inc(currentVersion, 'patch')
  if (!version || !valid(version))
    throw new Error(`Could not derive an upgrade version from ${currentVersion}`)
  return version
}

export function getUpgradeSmokeOutputDirectory(tempRoot = process.env.RUNNER_TEMP ?? tmpdir()) {
  return resolve(tempRoot, 'maintainer-desk-upgrade-smoke')
}

export function getBuilderArguments(platform, outputDirectory, upgradeVersion) {
  const target = Object.hasOwn(targetByPlatform, platform) ? targetByPlatform[platform] : null
  if (!target) throw new Error(`Unsupported platform: ${platform}`)
  if (!valid(upgradeVersion)) throw new Error(`Invalid upgrade version: ${upgradeVersion}`)

  return [
    ...target,
    '--publish',
    'never',
    `--config.directories.output=${resolve(outputDirectory)}`,
    `--config.extraMetadata.version=${upgradeVersion}`,
  ]
}

export async function buildUpgradeSmokePackage(platform) {
  const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
  const upgradeVersion = nextUpgradeVersion(packageJson.version)
  const outputDirectory = getUpgradeSmokeOutputDirectory()
  const builderArguments = getBuilderArguments(platform, outputDirectory, upgradeVersion)
  if (existsSync(outputDirectory) && readdirSync(outputDirectory).length > 0) {
    throw new Error(`Upgrade smoke output directory is not empty: ${outputDirectory}`)
  }
  mkdirSync(outputDirectory, { recursive: true })

  if (!existsSync(builderCli))
    throw new Error('electron-builder is not installed. Run pnpm install first.')
  console.log(
    `Building ${platform} upgrade smoke package ${upgradeVersion} in the OS temp directory.`,
  )
  const result = spawnSync(process.execPath, [builderCli, ...builderArguments], {
    cwd: projectRoot,
    timeout: 10 * 60 * 1000,
    windowsHide: true,
    stdio: 'inherit',
  })

  if (result.error) throw result.error
  if (result.status === null)
    throw new Error('electron-builder timed out while creating the upgrade smoke package.')
  if (result.status !== 0) {
    throw new Error(`electron-builder exited with ${result.status}.`)
  }
  console.log(`Upgrade smoke package ${upgradeVersion} built successfully.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const platform = process.argv[2]
  if (!platform) throw new Error('Provide Windows, macOS, or Linux.')
  await buildUpgradeSmokePackage(platform)
}
