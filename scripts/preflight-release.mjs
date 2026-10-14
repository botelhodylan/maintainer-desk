import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  getReleasePreflightErrors,
  isStrictSemver,
  verifyStableV1ActionRunEvidence,
} from './release-validation.mjs'

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url))
const { version: packageVersion } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)
const releaseChecklist = readOptionalFile(
  new URL('../docs/V1_RELEASE_CHECKLIST.md', import.meta.url),
)
const acceptanceTestPlanUrl = new URL('../docs/V1_ACCEPTANCE_TEST_PLAN.md', import.meta.url)
const acceptanceTestPlan = readOptionalFile(acceptanceTestPlanUrl)

try {
  const currentBranch = readGitOutput(['branch', '--show-current'])
  const currentHead = readGitOutput(['rev-parse', '--verify', 'HEAD'])
  const worktreeClean = readGitOutput(['status', '--porcelain', '--untracked-files=all']) === ''
  const fetchMain = runGit([
    'fetch',
    '--no-tags',
    'origin',
    '+refs/heads/main:refs/remotes/origin/main',
  ])
  const originMainHead =
    fetchMain.status === 0
      ? readGitOutput(['rev-parse', '--verify', 'refs/remotes/origin/main'])
      : ''
  const tagName = `v${packageVersion}`
  const localTagCheck = isStrictSemver(packageVersion)
    ? runGit(['show-ref', '--verify', '--quiet', `refs/tags/${tagName}`])
    : { status: 1 }
  const localTagExists = localTagCheck.status === 0
  const remoteTagCheck = isStrictSemver(packageVersion)
    ? runGit(['ls-remote', '--exit-code', '--refs', 'origin', `refs/tags/${tagName}`])
    : { status: 2 }
  const remoteTagCheckAvailable = remoteTagCheck.status === 0 || remoteTagCheck.status === 2
  const remoteTagExists = remoteTagCheck.status === 0
  const errors = getReleasePreflightErrors({
    packageVersion,
    currentBranch,
    currentHead,
    originMainHead,
    worktreeClean,
    localTagExists,
    remoteTagExists,
    remoteTagCheckAvailable,
    githubAppClientId: process.env.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID,
    githubAppSlug: process.env.MAINTAINER_DESK_GITHUB_APP_SLUG,
    releaseChecklist,
    acceptanceTestPlan,
    evidencePathExists: (href) => existsSync(fileURLToPath(new URL(href, acceptanceTestPlanUrl))),
  })

  if (errors.length === 0) {
    errors.push(
      ...(await verifyStableV1ActionRunEvidence({
        packageVersion,
        acceptanceTestPlan,
        releaseCommitSha: currentHead,
        isReleaseAncestor: (runSha, releaseSha) =>
          runGit(['merge-base', '--is-ancestor', runSha, releaseSha]).status === 0,
        authorizationToken: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
      })),
    )
  }

  if (fetchMain.status !== 0) {
    errors.push(`Could not fetch the latest origin/main: ${commandError(fetchMain)}`)
  }
  if (localTagCheck.status !== 0 && localTagCheck.status !== 1) {
    errors.push(`Could not check local tag ${tagName}: ${commandError(localTagCheck)}`)
  }
  if (errors.length > 0) {
    console.error(`Release preflight failed for ${tagName}:`)
    for (const error of errors) console.error(`- ${error}`)
    process.exitCode = 1
  } else {
    console.log(
      `Release preflight passed for ${tagName} at ${currentHead}. No tag or release was created.`,
    )
  }
} catch (error) {
  console.error(`Release preflight could not complete: ${error.message}`)
  process.exitCode = 1
}

function runGit(args) {
  return spawnSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 5 * 1024 * 1024,
  })
}

function readGitOutput(args) {
  const result = runGit(args)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(commandError(result))
  return result.stdout.trim()
}

function commandError(result) {
  return result.error?.message || result.stderr?.trim() || `git exited with ${result.status}`
}

function readOptionalFile(url) {
  try {
    return readFileSync(url, 'utf8')
  } catch {
    return null
  }
}
