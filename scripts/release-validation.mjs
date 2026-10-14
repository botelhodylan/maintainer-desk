const STRICT_SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const GITHUB_REPOSITORY = 'botelhodylan/maintainer-desk'
const ACTION_RUN_EVIDENCE_PATTERN =
  /^https:\/\/github\.com\/botelhodylan\/maintainer-desk\/actions\/runs\/(\d+)(?:\/job\/\d+)?$/
const GITHUB_API_VERSION = '2022-11-28'

export const REQUIRED_STABLE_V1_GATE_IDS = Object.freeze([
  'CHROMATIC',
  'GITHUB_APP_AUTH',
  'PRIVATE_SCAN',
  'PARTIAL_PERMISSIONS',
  'PR_CREATION',
  'REMEMBER_ME',
  'WINDOWS_INSTALL',
  'MACOS_INSTALL',
  'LINUX_INSTALL',
  'BETA_FEEDBACK',
])

export function isStrictSemver(version) {
  if (typeof version !== 'string') return false

  const match = STRICT_SEMVER_PATTERN.exec(version)
  if (!match) return false

  const prerelease = match[1]
  return (
    !prerelease ||
    prerelease.split('.').every((identifier) => {
      const isNumeric = /^\d+$/.test(identifier)
      return !isNumeric || identifier === '0' || !identifier.startsWith('0')
    })
  )
}

export function getReleaseValidationErrors({
  tagName,
  packageVersion,
  tagObjectType,
  reachableFromMain,
  githubAppClientId,
  githubAppSlug,
  releaseChecklist,
  acceptanceTestPlan,
  evidencePathExists,
}) {
  const errors = []

  if (!isStrictSemver(packageVersion)) {
    errors.push(`package.json version ${JSON.stringify(packageVersion)} must be valid SemVer.`)
  }
  if (tagName !== `v${packageVersion}`) {
    errors.push(`Tag ${tagName} does not match package.json version v${packageVersion}.`)
  }
  if (tagObjectType !== 'tag') {
    errors.push(`Tag ${tagName} must be annotated; lightweight tags are not accepted.`)
  }
  if (!reachableFromMain) {
    errors.push(`Tag ${tagName} must point to a commit reachable from main.`)
  }
  errors.push(...getV1GitHubAppConfigErrors({ packageVersion, githubAppClientId, githubAppSlug }))

  errors.push(
    ...getStableV1SignoffErrors({
      packageVersion,
      releaseChecklist,
      acceptanceTestPlan,
      evidencePathExists,
    }),
  )

  return errors
}

export function getReleasePreflightErrors({
  packageVersion,
  currentBranch,
  currentHead,
  originMainHead,
  worktreeClean,
  localTagExists,
  remoteTagExists,
  remoteTagCheckAvailable,
  githubAppClientId,
  githubAppSlug,
  releaseChecklist,
  acceptanceTestPlan,
  evidencePathExists,
}) {
  const errors = []
  const tagName = `v${packageVersion}`

  if (!isStrictSemver(packageVersion)) {
    errors.push(`package.json version ${JSON.stringify(packageVersion)} must be valid SemVer.`)
  }
  if (currentBranch !== 'main') {
    errors.push(
      `Release preflight must run on main (current branch: ${currentBranch || 'detached'}).`,
    )
  }
  if (worktreeClean !== true) {
    errors.push('Release preflight requires a clean working tree.')
  }
  if (!currentHead || !originMainHead) {
    errors.push('Release preflight could not verify the current main commit against origin/main.')
  } else if (currentHead !== originMainHead) {
    errors.push('Release preflight requires HEAD to equal the freshly fetched origin/main commit.')
  }
  if (localTagExists) {
    errors.push(`Tag ${tagName} already exists locally; version tags cannot be reused.`)
  }
  if (remoteTagCheckAvailable !== true) {
    errors.push(`Could not verify whether tag ${tagName} already exists on origin.`)
  } else if (remoteTagExists) {
    errors.push(`Tag ${tagName} already exists on origin; version tags cannot be reused.`)
  }
  errors.push(...getV1GitHubAppConfigErrors({ packageVersion, githubAppClientId, githubAppSlug }))

  errors.push(
    ...getStableV1SignoffErrors({
      packageVersion,
      releaseChecklist,
      acceptanceTestPlan,
      evidencePathExists,
    }),
  )

  return errors
}

function getV1GitHubAppConfigErrors({ packageVersion, githubAppClientId, githubAppSlug }) {
  const versionWithoutBuild =
    typeof packageVersion === 'string' ? packageVersion.split('+', 1)[0] : ''
  if (versionWithoutBuild !== '1.0.0' && !versionWithoutBuild.startsWith('1.0.0-')) return []

  const errors = []
  if (
    typeof githubAppClientId !== 'string' ||
    !githubAppClientId.trim() ||
    /\s/.test(githubAppClientId)
  ) {
    errors.push(
      'A 1.0.0 RC or stable release requires a non-empty MAINTAINER_DESK_GITHUB_APP_CLIENT_ID.',
    )
  }
  if (typeof githubAppSlug !== 'string' || !/^[A-Za-z0-9-]{1,100}$/.test(githubAppSlug)) {
    errors.push(
      'A 1.0.0 RC or stable release requires MAINTAINER_DESK_GITHUB_APP_SLUG with 1-100 letters, digits, or hyphens.',
    )
  }
  return errors
}

export function getStableV1SignoffErrors({
  packageVersion,
  releaseChecklist,
  acceptanceTestPlan,
  evidencePathExists,
}) {
  const stableVersion = typeof packageVersion === 'string' ? packageVersion.split('+', 1)[0] : ''
  if (stableVersion !== '1.0.0') return []

  const errors = []
  const checklistItems =
    typeof releaseChecklist === 'string'
      ? [...releaseChecklist.matchAll(/^\s*-\s+\[([ xX])\]\s+(.+)$/gm)]
      : []

  if (checklistItems.length === 0) {
    errors.push('Stable 1.0 releases require checklist items in docs/V1_RELEASE_CHECKLIST.md.')
  }
  for (const [, state, item] of checklistItems) {
    if (state.toLowerCase() !== 'x') {
      errors.push(`Stable 1.0 release checklist item is incomplete: ${item.trim()}`)
    }
  }

  const signoffHeading =
    typeof acceptanceTestPlan === 'string' ? /^##\s+Sign-off\s*$/im.exec(acceptanceTestPlan) : null
  if (!signoffHeading) {
    errors.push(
      'Stable 1.0 releases require the Sign-off table in docs/V1_ACCEPTANCE_TEST_PLAN.md.',
    )
    return errors
  }

  const signoffContent = acceptanceTestPlan.slice(signoffHeading.index + signoffHeading[0].length)
  const tableLines = signoffContent.split(/\r?\n/).filter((line) => /^\s*\|/.test(line))
  const rows = tableLines
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => cells.length > 0 && !cells.every((cell) => /^:?-{3,}:?$/.test(cell)))

  const header = rows.shift()
  if (
    !header ||
    header.length !== 4 ||
    header[0].toLowerCase() !== 'gate id' ||
    header[1].toLowerCase() !== 'gate' ||
    header[2].toLowerCase() !== 'result' ||
    header[3].toLowerCase() !== 'evidence'
  ) {
    errors.push('Stable 1.0 sign-off table must have Gate ID, Gate, Result, and Evidence columns.')
    return errors
  }

  const gates = new Map()
  for (const row of rows) {
    if (row.length !== 4 || !row[0]) {
      errors.push('Stable 1.0 sign-off table contains a malformed gate row.')
      continue
    }
    const [id, , result, evidence] = row
    gates.set(id, [...(gates.get(id) ?? []), { result, evidence }])
  }

  for (const id of REQUIRED_STABLE_V1_GATE_IDS) {
    const records = gates.get(id) ?? []
    if (records.length === 0) {
      errors.push(`Stable 1.0 sign-off is missing required gate ${id}.`)
      continue
    }
    if (records.length > 1) {
      errors.push(`Stable 1.0 sign-off lists gate ${id} more than once.`)
      continue
    }
    const [{ result, evidence }] = records
    if (result.toLowerCase() !== 'pass') {
      errors.push(`Stable 1.0 sign-off gate ${id} must have Result "Pass".`)
    }
    const evidenceHref = getEvidenceHref(evidence)
    if (!evidenceHref) {
      errors.push(`Stable 1.0 sign-off gate ${id} needs a linked evidence record.`)
    } else if (
      evidenceHref.startsWith('./acceptance-evidence/') &&
      (typeof evidencePathExists !== 'function' || !evidencePathExists(evidenceHref))
    ) {
      errors.push(`Stable 1.0 sign-off gate ${id} links to missing evidence: ${evidenceHref}.`)
    }
  }

  for (const id of gates.keys()) {
    if (!REQUIRED_STABLE_V1_GATE_IDS.includes(id)) {
      errors.push(`Stable 1.0 sign-off contains unknown gate ${id}; update the release validator.`)
    }
  }

  return errors
}

export function getStableV1ActionRunEvidenceLinks({ packageVersion, acceptanceTestPlan }) {
  const stableVersion = typeof packageVersion === 'string' ? packageVersion.split('+', 1)[0] : ''
  if (stableVersion !== '1.0.0' || typeof acceptanceTestPlan !== 'string') return []

  const signoffHeading = /^##\s+Sign-off\s*$/im.exec(acceptanceTestPlan)
  if (!signoffHeading) return []

  const signoffContent = acceptanceTestPlan.slice(signoffHeading.index + signoffHeading[0].length)
  const rows = signoffContent
    .split(/\r?\n/)
    .filter((line) => /^\s*\|/.test(line))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => cells.length > 0 && !cells.every((cell) => /^:?-{3,}:?$/.test(cell)))

  const header = rows.shift()
  if (
    !header ||
    header.length !== 4 ||
    header[0].toLowerCase() !== 'gate id' ||
    header[1].toLowerCase() !== 'gate' ||
    header[2].toLowerCase() !== 'result' ||
    header[3].toLowerCase() !== 'evidence'
  ) {
    return []
  }

  const linksByRunId = new Map()
  for (const row of rows) {
    if (row.length !== 4) continue
    const [gateId, , , evidence] = row
    const href = getEvidenceHref(evidence)
    const match = href && ACTION_RUN_EVIDENCE_PATTERN.exec(href)
    if (!match) continue

    const runId = match[1]
    const link = linksByRunId.get(runId) ?? { runId, url: href, gateIds: [] }
    link.gateIds.push(gateId)
    linksByRunId.set(runId, link)
  }
  return [...linksByRunId.values()]
}

export async function verifyStableV1ActionRunEvidence({
  packageVersion,
  acceptanceTestPlan,
  releaseCommitSha,
  isReleaseAncestor = (runSha, releaseSha) => runSha === releaseSha,
  authorizationToken,
  fetcher = fetch,
}) {
  const evidenceLinks = getStableV1ActionRunEvidenceLinks({ packageVersion, acceptanceTestPlan })
  const errors = []
  if (evidenceLinks.length === 0) return errors
  if (typeof releaseCommitSha !== 'string' || releaseCommitSha.length === 0) {
    return evidenceLinks.flatMap((evidence) =>
      evidence.gateIds.map(
        (gateId) =>
          `Stable 1.0 sign-off evidence for gate ${gateId} could not be matched to the release commit.`,
      ),
    )
  }

  for (const evidence of evidenceLinks) {
    let response
    try {
      const headers = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      }
      if (authorizationToken) headers.Authorization = `Bearer ${authorizationToken}`
      response = await fetcher(
        `https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/runs/${evidence.runId}`,
        {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        },
      )
    } catch {
      errors.push(
        ...evidence.gateIds.map(
          (gateId) =>
            `Stable 1.0 sign-off evidence for gate ${gateId} could not be verified through the GitHub Actions API.`,
        ),
      )
      continue
    }

    if (!response.ok) {
      errors.push(
        ...evidence.gateIds.map(
          (gateId) =>
            `Stable 1.0 sign-off evidence for gate ${gateId} could not be verified through the GitHub Actions API.`,
        ),
      )
      continue
    }

    let run
    try {
      run = await response.json()
    } catch {
      run = null
    }
    if (!run || run.status !== 'completed' || run.conclusion !== 'success') {
      errors.push(
        ...evidence.gateIds.map(
          (gateId) =>
            `Stable 1.0 sign-off evidence for gate ${gateId} must point to a completed successful Actions run.`,
        ),
      )
      continue
    }
    const runIsOnReleaseHistory = await Promise.resolve()
      .then(
        () => typeof run.head_sha === 'string' && isReleaseAncestor(run.head_sha, releaseCommitSha),
      )
      .then(Boolean)
      .catch(() => false)
    if (run.head_branch !== 'main' || !runIsOnReleaseHistory) {
      errors.push(
        ...evidence.gateIds.map(
          (gateId) =>
            `Stable 1.0 sign-off evidence for gate ${gateId} must come from a successful main-branch run at the release commit or an ancestor.`,
        ),
      )
    }
  }

  return errors
}

function getEvidenceHref(evidence) {
  const match = /^\[[^\]]+\]\(([^)]+)\)$/.exec(evidence)
  if (!match) return null
  if (ACTION_RUN_EVIDENCE_PATTERN.test(match[1])) return match[1]
  if (/^\.\/acceptance-evidence\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(match[1])) return match[1]
  return null
}
