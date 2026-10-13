import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getReleaseValidationErrors } from './release-validation.mjs'

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url))
const { version: packageVersion } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)
const tagName = process.env.GITHUB_REF_NAME ?? ''
const tagRef = `refs/tags/${tagName}`

let tagObjectType = null
try {
  tagObjectType = execFileSync('git', ['cat-file', '-t', tagRef], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
} catch {
  // Validation below reports a lightweight or missing tag as an actionable error.
}

const ancestry = spawnSync(
  'git',
  ['merge-base', '--is-ancestor', tagRef, 'refs/remotes/origin/main'],
  { cwd: repositoryRoot, stdio: 'ignore' },
)
const reachableFromMain = ancestry.status === 0
const errors = getReleaseValidationErrors({
  tagName,
  packageVersion,
  tagObjectType,
  reachableFromMain,
})

if (errors.length > 0) {
  for (const error of errors) console.error(error)
  process.exitCode = 1
} else {
  console.log(`Validated ${tagName}: annotated release tag on main for version ${packageVersion}.`)
}
