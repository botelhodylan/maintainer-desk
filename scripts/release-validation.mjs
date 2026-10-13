import semver from 'semver'

export function getReleaseValidationErrors({
  tagName,
  packageVersion,
  tagObjectType,
  reachableFromMain,
}) {
  const errors = []

  if (typeof packageVersion !== 'string' || semver.valid(packageVersion) !== packageVersion) {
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
