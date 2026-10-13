const STRICT_SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

function isStrictSemver(version) {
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

  return errors
}
