import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const platformArtifacts = [
  { directory: 'windows', platform: 'Windows', extension: '.exe' },
  { directory: 'macos', platform: 'macOS', extension: '.dmg' },
  { directory: 'linux', platform: 'Linux', extension: '.AppImage' },
]

export function prepareReleaseAssets({
  stagingDir = path.resolve('release-staging'),
  outputDir = path.resolve('release-assets'),
} = {}) {
  const installers = platformArtifacts.map(({ directory, platform, extension }) => {
    const platformDirectory = path.join(stagingDir, directory)
    if (!existsSync(platformDirectory) || !lstatSync(platformDirectory).isDirectory()) {
      throw new Error(`Missing ${platform} installer artifact directory: ${platformDirectory}`)
    }

    const matches = readdirSync(platformDirectory, { withFileTypes: true }).filter(
      (entry) =>
        entry.isFile() && path.extname(entry.name).toLowerCase() === extension.toLowerCase(),
    )
    if (matches.length !== 1) {
      throw new Error(
        `Expected exactly one ${platform} ${extension} installer, found ${matches.length}.`,
      )
    }

    return {
      source: path.join(platformDirectory, matches[0].name),
      name: matches[0].name,
    }
  })

  if (existsSync(outputDir)) {
    if (!lstatSync(outputDir).isDirectory() || readdirSync(outputDir).length > 0) {
      throw new Error(`Release asset directory must be empty: ${outputDir}`)
    }
  } else {
    mkdirSync(outputDir, { recursive: true })
  }

  const checksums = installers.map(({ source, name }) => {
    const destination = path.join(outputDir, name)
    copyFileSync(source, destination)
    const digest = createHash('sha256').update(readFileSync(destination)).digest('hex')
    return `${digest}  ${name}`
  })

  writeFileSync(path.join(outputDir, 'SHA256SUMS.txt'), `${checksums.join('\n')}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  })

  return checksums
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    prepareReleaseAssets()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
