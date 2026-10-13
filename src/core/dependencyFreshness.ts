import { compare, diff, valid } from 'semver'
import { parse as parseYaml } from 'yaml'
import type { Finding, Repository } from './types'

const NPM_REGISTRY = 'https://registry.npmjs.org/'
const MAX_LOCKFILE_BYTES = 512 * 1024
const MAX_REGISTRY_RESPONSE_BYTES = 1024 * 1024
const MAX_DEPENDENCIES_PER_REPOSITORY = 40
const MAX_CONCURRENT_REQUESTS = 4
const REQUEST_TIMEOUT_MS = 8_000

export interface LockfileContent {
  path: string
  content: string
}

interface LockedDependency {
  name: string
  version: string
  filePath: string
}

export interface ParsedLockfile {
  dependencies: LockedDependency[]
  unsupported: boolean
}

export type DependencyRegistryFetch = (input: string | URL, init?: RequestInit) => Promise<Response>

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function npmPackageName(name: string): boolean {
  return /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)
}

function cleanVersion(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const withoutPeerSuffix = value.split('(')[0]
  return valid(withoutPeerSuffix) ?? undefined
}

function packageUrl(version: unknown): string | undefined {
  if (typeof version !== 'string') return undefined
  try {
    const url = new URL(version)
    return url.protocol === 'https:' && url.hostname === 'registry.npmjs.org'
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}

function readPnpmLockfile(path: string, content: string): ParsedLockfile {
  const dependencies: LockedDependency[] = []
  let unsupported = false
  let parsed: unknown
  try {
    parsed = parseYaml(content)
  } catch {
    return { dependencies, unsupported: true }
  }
  if (!plainObject(parsed) || !plainObject(parsed.importers) || !plainObject(parsed.importers['.']))
    return { dependencies, unsupported: true }

  if (Object.keys(parsed.importers).some((importer) => importer !== '.')) unsupported = true
  const root = parsed.importers['.']
  const packages = plainObject(parsed.packages) ? parsed.packages : {}
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const entries = root[section]
    if (entries === undefined) continue
    if (!plainObject(entries)) {
      unsupported = true
      continue
    }
    for (const [name, descriptor] of Object.entries(entries)) {
      if (!plainObject(descriptor)) {
        unsupported = true
        continue
      }
      if (!npmPackageName(name)) {
        unsupported = true
        continue
      }
      const version = cleanVersion(descriptor.version)
      if (!version) {
        unsupported = true
        continue
      }
      const packagePrefix = `${name}@${version}`
      const packageEntry = Object.entries(packages).find(
        ([key]) =>
          key.replace(/^\//, '') === packagePrefix ||
          key.replace(/^\//, '').startsWith(`${packagePrefix}(`),
      )?.[1]
      if (!plainObject(packageEntry)) {
        unsupported = true
        continue
      }
      const resolution = packageEntry.resolution
      if (!plainObject(resolution)) {
        unsupported = true
        continue
      }
      const tarball = resolution.tarball
      if (tarball !== undefined && !packageUrl(tarball)) {
        unsupported = true
        continue
      }
      if (tarball === undefined && typeof resolution.integrity !== 'string') {
        unsupported = true
        continue
      }
      dependencies.push({ name, version, filePath: path })
    }
  }
  return { dependencies, unsupported }
}

function readPackageLock(path: string, content: string): ParsedLockfile {
  const dependencies: LockedDependency[] = []
  let unsupported = false
  let parsed: unknown
  try {
    parsed = JSON.parse(content) as unknown
  } catch {
    return { dependencies, unsupported: true }
  }
  if (!plainObject(parsed) || !plainObject(parsed.packages) || !plainObject(parsed.packages['']))
    return { dependencies, unsupported: true }

  const root = parsed.packages['']
  const packages = parsed.packages
  if (
    Object.entries(packages).some(
      ([path, item]) =>
        path !== '' &&
        !path.includes('node_modules/') &&
        plainObject(item) &&
        ['dependencies', 'devDependencies', 'optionalDependencies'].some((section) =>
          Object.hasOwn(item, section),
        ),
    )
  )
    unsupported = true
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const entries = root[section]
    if (entries === undefined) continue
    if (!plainObject(entries)) {
      unsupported = true
      continue
    }
    for (const name of Object.keys(entries)) {
      if (!npmPackageName(name)) {
        unsupported = true
        continue
      }
      const installed = packages[`node_modules/${name}`]
      if (!plainObject(installed)) {
        unsupported = true
        continue
      }
      const version = cleanVersion(installed.version)
      if (!version) {
        unsupported = true
        continue
      }
      if (installed.name !== undefined && installed.name !== name) {
        // npm aliases can point at a differently named package; avoid disclosing the alias as
        // though it were a real package name.
        unsupported = true
        continue
      }
      if (!packageUrl(installed.resolved)) {
        unsupported = true
        continue
      }
      dependencies.push({ name, version, filePath: path })
    }
  }
  return { dependencies, unsupported }
}

export function parseNpmLockfile(path: string, content: string): ParsedLockfile {
  if (Buffer.byteLength(content, 'utf8') > MAX_LOCKFILE_BYTES)
    return { dependencies: [], unsupported: true }
  const normalizedPath = path.toLowerCase()
  if (normalizedPath === 'pnpm-lock.yaml') return readPnpmLockfile(path, content)
  if (normalizedPath === 'package-lock.json' || normalizedPath === 'npm-shrinkwrap.json')
    return readPackageLock(path, content)
  return { dependencies: [], unsupported: true }
}

function findingBase(
  repo: Repository,
  observedAt: string,
): Pick<Finding, 'repositoryId' | 'repositoryName' | 'category' | 'observedAt' | 'confidence'> {
  return {
    repositoryId: repo.id,
    repositoryName: `${repo.owner}/${repo.name}`,
    category: 'dependencies',
    observedAt,
    confidence: 'high',
  }
}

function coverageFinding(
  repo: Repository,
  observedAt: string,
  suffix: string,
  title: string,
  summary: string,
  recommendedAction: string,
): Finding {
  return {
    id: `${repo.id}-dependency-registry-${suffix}`,
    ...findingBase(repo, observedAt),
    severity: 'info',
    title,
    summary,
    rationale:
      'Dependency registry comparison coverage is incomplete, so unknown dependencies are not described as current.',
    recommendedAction,
    coverageIssue: 'limited',
    evidence: [
      {
        label: 'Dependency version coverage',
        detail:
          'Registry requests are optional and direct package comparison currently supports npm lockfiles.',
      },
    ],
  }
}

export function registryChecksDisabledFinding(repo: Repository, observedAt: string): Finding {
  return coverageFinding(
    repo,
    observedAt,
    'opt-in',
    'Public registry checks are off',
    'Direct npm version comparisons are disabled. Dependabot and Renovate alerts and update pull requests are still reviewed.',
    'Open Settings and opt in to public npm registry checks if you want direct version comparisons.',
  )
}

export function registryChecksUnavailableFinding(
  repo: Repository,
  observedAt: string,
  message: string,
  issue: NonNullable<Finding['coverageIssue']> = 'unavailable',
  recommendedAction?: string,
  suffix = 'unavailable',
): Finding {
  const action =
    recommendedAction ??
    (issue === 'rate-limited'
      ? 'Wait for the npm or GitHub rate-limit cooldown to pass, then scan again.'
      : issue === 'limited'
        ? 'Review this dependency evidence manually and confirm the lockfile format or registry source is supported.'
        : 'Check repository Contents read access and your network connection, then scan again.')
  return {
    ...coverageFinding(
      repo,
      observedAt,
      suffix,
      'Dependency versions could not be checked',
      message,
      action,
    ),
    coverageIssue: issue,
  }
}

function repositoryFileUrl(repo: Repository, branch: string, path: string): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/')
  return `${repo.htmlUrl}/blob/${encodeURIComponent(branch)}/${encodedPath}`
}

function makeOutdatedFinding(
  repo: Repository,
  branch: string,
  dependency: LockedDependency,
  latest: string,
  observedAt: string,
): Finding {
  const versionChange = diff(dependency.version, latest)
  const severity = versionChange?.startsWith('major')
    ? 'high'
    : versionChange?.startsWith('minor')
      ? 'medium'
      : 'low'
  return {
    id: `${repo.id}-dependency-registry-${encodeURIComponent(dependency.name)}`,
    ...findingBase(repo, observedAt),
    severity,
    title: `npm package ${dependency.name} has a newer version`,
    summary: `The lockfile resolves ${dependency.version}; npm's latest tag is ${latest}.`,
    rationale: `The public npm registry reports a newer latest version than the version recorded in ${dependency.filePath}.`,
    recommendedAction:
      'Review the package changelog and update the dependency in a normal pull request before changing the lockfile.',
    sourceUrl: repositoryFileUrl(repo, branch, dependency.filePath),
    evidence: [
      {
        label: 'Locked npm dependency',
        detail: `${dependency.name}: ${dependency.version} installed; ${latest} currently tagged latest.`,
        filePath: dependency.filePath,
      },
    ],
  }
}

async function responseJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_REGISTRY_RESPONSE_BYTES)
      throw new Error('Registry response exceeded the size limit')
    return JSON.parse(text) as unknown
  }
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > MAX_REGISTRY_RESPONSE_BYTES) {
        await reader.cancel()
        throw new Error('Registry response exceeded the size limit')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown
}

async function latestNpmVersion(
  name: string,
  fetcher: DependencyRegistryFetch,
): Promise<string | undefined> {
  const encodedName = encodeURIComponent(name)
  const response = await fetcher(`${NPM_REGISTRY}${encodedName}`, {
    method: 'GET',
    headers: { Accept: 'application/vnd.npm.install-v1+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) return undefined
  const metadata = await responseJson(response)
  if (!plainObject(metadata) || !plainObject(metadata['dist-tags'])) return undefined
  return cleanVersion(metadata['dist-tags'].latest)
}

export async function auditNpmDependencies(
  repo: Repository,
  branch: string,
  lockfiles: LockfileContent[],
  observedAt: string,
  fetcher: DependencyRegistryFetch = fetch,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const parsedLockfiles = lockfiles.map(({ path, content }) => parseNpmLockfile(path, content))
  const dependencies = new Map<string, LockedDependency>()
  if (parsedLockfiles.some((parsed) => parsed.unsupported))
    findings.push(
      coverageFinding(
        repo,
        observedAt,
        'partial-lockfile',
        'Some npm lockfile entries could not be checked',
        'A lockfile was malformed, exceeded the local size limit, used an identified custom source, or included an unsupported package form.',
        'Review the npm lockfile and custom registry settings; no package names from skipped entries were sent.',
      ),
    )
  for (const parsed of parsedLockfiles) {
    for (const dependency of parsed.dependencies) {
      if (!dependencies.has(dependency.name)) dependencies.set(dependency.name, dependency)
    }
  }

  const entries = [...dependencies.values()].sort((left, right) =>
    left.name.localeCompare(right.name),
  )
  if (entries.length > MAX_DEPENDENCIES_PER_REPOSITORY) {
    findings.push(
      coverageFinding(
        repo,
        observedAt,
        'dependency-limit',
        'npm registry scan reached its dependency limit',
        `Only the first ${MAX_DEPENDENCIES_PER_REPOSITORY} direct dependencies were checked; additional dependencies are unknown.`,
        'Review remaining direct dependencies manually or narrow the selected repositories.',
      ),
    )
  }
  const toCheck = entries.slice(0, MAX_DEPENDENCIES_PER_REPOSITORY)
  if (toCheck.length === 0 && lockfiles.length === 0) {
    findings.push(
      coverageFinding(
        repo,
        observedAt,
        'lockfile-missing',
        'No supported npm lockfile was found',
        'Direct version checks need a package-lock.json, npm-shrinkwrap.json, or pnpm-lock.yaml file at the repository root.',
        'Commit a supported npm lockfile to enable direct npm version comparisons.',
      ),
    )
  }

  let nextIndex = 0
  let failedCount = 0
  const worker = async () => {
    while (nextIndex < toCheck.length) {
      const dependency = toCheck[nextIndex++]
      try {
        const latest = await latestNpmVersion(dependency.name, fetcher)
        if (!latest) {
          failedCount += 1
          continue
        }
        if (compare(latest, dependency.version) > 0)
          findings.push(makeOutdatedFinding(repo, branch, dependency, latest, observedAt))
      } catch {
        failedCount += 1
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENT_REQUESTS, toCheck.length) }, () => worker()),
  )
  if (failedCount > 0) {
    findings.push(
      coverageFinding(
        repo,
        observedAt,
        'requests-incomplete',
        'Some npm registry lookups did not finish',
        `${failedCount} package name${failedCount === 1 ? '' : 's'} could not be compared. No result is assumed current.`,
        'Check your network and the public npm registry, then scan again.',
      ),
    )
  }
  return findings
}

const NPM_DEPENDENCY_FILES = [
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
]
const OTHER_DEPENDENCY_FILES = [
  'cargo.toml',
  'cargo.lock',
  'go.mod',
  'go.sum',
  'requirements.txt',
  'pyproject.toml',
  'poetry.lock',
  'pipfile',
  'pipfile.lock',
  'uv.lock',
  'composer.json',
  'composer.lock',
  'gemfile',
  'gemfile.lock',
  'build.gradle',
  'build.gradle.kts',
  'pom.xml',
  'pubspec.yaml',
  'dockerfile',
  'compose.yml',
  'compose.yaml',
  'docker-compose.yml',
  'docker-compose.yaml',
]
const DOTNET_PROJECT_SUFFIXES = ['.csproj', '.fsproj', '.vbproj', '.vcxproj']

function rootFiles(rootFilePaths: string[]): Set<string> {
  return new Set(rootFilePaths.map((path) => path.toLowerCase()))
}

export function npmDependencyManifestExists(rootFilePaths: string[]): boolean {
  const files = rootFiles(rootFilePaths)
  return NPM_DEPENDENCY_FILES.some((file) => files.has(file))
}

export function otherEcosystemDependencyManifestExists(rootFilePaths: string[]): boolean {
  const files = rootFiles(rootFilePaths)
  return (
    OTHER_DEPENDENCY_FILES.some((file) => files.has(file)) ||
    rootFilePaths.some((path) =>
      DOTNET_PROJECT_SUFFIXES.some((extension) => path.toLowerCase().endsWith(extension)),
    )
  )
}

export function dependencyManifestExists(rootFilePaths: string[]): boolean {
  return (
    npmDependencyManifestExists(rootFilePaths) ||
    otherEcosystemDependencyManifestExists(rootFilePaths)
  )
}

export function otherEcosystemCoverageFinding(repo: Repository, observedAt: string): Finding {
  return registryChecksUnavailableFinding(
    repo,
    observedAt,
    'Direct registry freshness currently compares npm lockfiles only. Other detected package ecosystems continue to use Dependabot or Renovate signals.',
    'limited',
    'Use Dependabot or Renovate for these ecosystems; direct registry comparisons currently support npm only.',
    'other-ecosystem',
  )
}

export function removeRegistryDerivedFindings(findings: Finding[]): Finding[] {
  return findings.filter((finding) => !finding.id.includes('-dependency-registry-'))
}

export function registryLockfilePaths(rootFilePaths: string[]): string[] {
  const supported = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml'])
  return rootFilePaths.filter((path) => supported.has(path.toLowerCase())).slice(0, 3)
}

export const dependencyRegistryLimits = {
  maxLockfileBytes: MAX_LOCKFILE_BYTES,
  maxDependenciesPerRepository: MAX_DEPENDENCIES_PER_REPOSITORY,
  requestTimeoutMs: REQUEST_TIMEOUT_MS,
}
