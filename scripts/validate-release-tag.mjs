import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  getReleaseValidationErrors,
  verifyStableV1ActionRunEvidence,
} from './release-validation.mjs'

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url))
const { version: packageVersion } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)
const releaseChecklist = readOptionalFile(
  new URL('../docs/V1_RELEASE_CHECKLIST.md', import.meta.url),
)
const acceptanceTestPlan = readOptionalFile(
  new URL('../docs/V1_ACCEPTANCE_TEST_PLAN.md', import.meta.url),
)
const acceptanceTestPlanUrl = new URL('../docs/V1_ACCEPTANCE_TEST_PLAN.md', import.meta.url)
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
  githubAppClientId: process.env.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID,
  githubAppSlug: process.env.MAINTAINER_DESK_GITHUB_APP_SLUG,
  releaseChecklist,
  acceptanceTestPlan,
  evidencePathExists: (href) => existsSync(fileURLToPath(new URL(href, acceptanceTestPlanUrl))),
})

if (errors.length === 0) {
  const releaseCommitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  }).trim()
  errors.push(
    ...(await verifyStableV1ActionRunEvidence({
      packageVersion,
      acceptanceTestPlan,
      releaseCommitSha,
      isReleaseAncestor: (runSha, releaseSha) =>
        spawnSync('git', ['merge-base', '--is-ancestor', runSha, releaseSha], {
          cwd: repositoryRoot,
          stdio: 'ignore',
        }).status === 0,
      authorizationToken: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
    })),
  )
}

if (errors.length > 0) {
  for (const error of errors) console.error(error)
  process.exitCode = 1
} else {
  const signoff =
    packageVersion.startsWith('1.0.0') && !packageVersion.includes('-')
      ? ' Stable 1.0 release gates are signed off.'
      : ''
  console.log(
    `Validated ${tagName}: annotated release tag on main for version ${packageVersion}.${signoff}`,
  )
}

function readOptionalFile(url) {
  try {
    return readFileSync(url, 'utf8')
  } catch {
    return null
  }
}
