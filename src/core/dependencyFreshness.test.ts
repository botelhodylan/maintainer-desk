import { describe, expect, it, vi } from 'vitest'
import type { Repository } from './types'
import {
  auditNpmDependencies,
  dependencyManifestExists,
  parseNpmLockfile,
  registryChecksDisabledFinding,
  registryLockfilePaths,
  removeRegistryDerivedFindings,
} from './dependencyFreshness'

const repository: Repository = {
  id: 'repo-17',
  owner: 'private-owner',
  name: 'secret-project',
  description: null,
  private: true,
  defaultBranch: 'main',
  htmlUrl: 'https://github.com/private-owner/secret-project',
  updatedAt: '2026-10-12T12:00:00.000Z',
}

const observedAt = '2026-10-13T12:00:00.000Z'

const pnpmLock = `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      fresh-package:
        specifier: ^1.0.0
        version: 1.0.0
    devDependencies:
      '@scope/old-package':
        specifier: ^1.2.0
        version: 1.2.0(peer@2.0.0)
packages:
  fresh-package@1.0.0:
    resolution: {integrity: sha512-example}
  '@scope/old-package@1.2.0':
    resolution: {integrity: sha512-example}
`

describe('npm dependency freshness', () => {
  it('parses direct pnpm v9 dependencies and ignores transitive packages', () => {
    expect(parseNpmLockfile('pnpm-lock.yaml', pnpmLock)).toEqual({
      dependencies: [
        { name: 'fresh-package', version: '1.0.0', filePath: 'pnpm-lock.yaml' },
        { name: '@scope/old-package', version: '1.2.0', filePath: 'pnpm-lock.yaml' },
      ],
      unsupported: false,
    })
  })

  it('marks pnpm workspaces as incomplete while only checking the root importer', () => {
    const lockWithWorkspace = pnpmLock.replace(
      '\npackages:\n',
      '\n  packages/app:\n    dependencies:\n      workspace-package:\n        specifier: workspace:*\n        version: link:../workspace-package\npackages:\n',
    )

    const result = parseNpmLockfile('pnpm-lock.yaml', lockWithWorkspace)
    expect(result.dependencies.map(({ name }) => name)).toContain('fresh-package')
    expect(result.unsupported).toBe(true)
  })

  it('checks only direct package-lock entries resolved from the public npm registry', () => {
    const content = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { public: '^1.0.0', private: '^2.0.0' } },
        'node_modules/public': {
          version: '1.1.0',
          resolved: 'https://registry.npmjs.org/public/-/public-1.1.0.tgz',
        },
        'node_modules/private': {
          version: '2.0.0',
          resolved: 'https://packages.example.test/private-2.0.0.tgz',
        },
        'node_modules/public/node_modules/transitive': {
          version: '4.0.0',
          resolved: 'https://registry.npmjs.org/transitive/-/transitive-4.0.0.tgz',
        },
      },
    })

    expect(parseNpmLockfile('package-lock.json', content)).toEqual({
      dependencies: [{ name: 'public', version: '1.1.0', filePath: 'package-lock.json' }],
      unsupported: true,
    })
  })

  it('sends package names only to the fixed registry and compares versions locally', async () => {
    const fetcher = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.origin).toBe('https://registry.npmjs.org')
      expect(url.pathname).not.toContain('1.2.0')
      expect(url.pathname).not.toContain('private-owner')
      expect(url.pathname).not.toContain('secret-project')
      expect(init?.method).toBe('GET')
      expect(init?.redirect).toBe('error')
      expect(init?.body).toBeUndefined()
      const latest = url.pathname.includes('old-package') ? '2.0.0' : '1.0.0'
      return new Response(JSON.stringify({ 'dist-tags': { latest } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const findings = await auditNpmDependencies(
      repository,
      'main',
      [{ path: 'pnpm-lock.yaml', content: pnpmLock }],
      observedAt,
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(findings).toEqual([
      expect.objectContaining({
        id: 'repo-17-dependency-registry-%40scope%2Fold-package',
        category: 'dependencies',
        severity: 'high',
        title: 'npm package @scope/old-package has a newer version',
        summary: expect.stringContaining('1.2.0'),
        sourceUrl: 'https://github.com/private-owner/secret-project/blob/main/pnpm-lock.yaml',
      }),
    ])
    expect(JSON.stringify(findings)).toContain('private-owner/secret-project')
    expect(fetcher.mock.calls.map(([url]) => String(url)).join('\n')).not.toContain(
      'private-owner/secret-project',
    )
  })

  it('marks registry failures incomplete rather than current', async () => {
    const fetcher = vi.fn(async () => new Response('unavailable', { status: 503 }))
    const findings = await auditNpmDependencies(
      repository,
      'main',
      [{ path: 'pnpm-lock.yaml', content: pnpmLock }],
      observedAt,
      fetcher,
    )

    expect(findings).toContainEqual(
      expect.objectContaining({
        id: 'repo-17-dependency-registry-requests-incomplete',
        coverageIssue: 'limited',
        title: 'Some npm registry lookups did not finish',
      }),
    )
    expect(findings.some((finding) => finding.title.includes('has a newer version'))).toBe(false)
  })

  it('does not request custom registry package names', async () => {
    const fetcher = vi.fn()
    const findings = await auditNpmDependencies(
      repository,
      'main',
      [
        {
          path: 'package-lock.json',
          content: JSON.stringify({
            lockfileVersion: 3,
            packages: {
              '': { dependencies: { internal: '^1.0.0' } },
              'node_modules/internal': {
                version: '1.0.0',
                resolved: 'https://packages.example.test/internal-1.0.0.tgz',
              },
            },
          }),
        },
      ],
      observedAt,
      fetcher,
    )

    expect(fetcher).not.toHaveBeenCalled()
    expect(findings).toContainEqual(
      expect.objectContaining({
        id: 'repo-17-dependency-registry-partial-lockfile',
        coverageIssue: 'limited',
      }),
    )
    expect(JSON.stringify(findings)).not.toContain('internal')
  })

  it('shows opt-in coverage without retaining package names', () => {
    const finding = registryChecksDisabledFinding(repository, observedAt)
    expect(finding.coverageIssue).toBe('limited')
    expect(finding.summary).toContain('Dependabot and Renovate')
    expect(JSON.stringify(finding)).not.toContain('@scope/old-package')
  })

  it('removes registry-derived findings without clearing GitHub dependency signals', () => {
    const registryFinding = registryChecksDisabledFinding(repository, observedAt)
    const githubFinding = {
      ...registryFinding,
      id: 'repo-17-dependabot-alert-12',
      title: 'A dependency has a security advisory',
    }

    expect(removeRegistryDerivedFindings([registryFinding, githubFinding])).toEqual([githubFinding])
  })

  it('detects root package manifests and supported lockfiles case-insensitively', () => {
    expect(dependencyManifestExists(['README.md', 'Cargo.TOML'])).toBe(true)
    expect(dependencyManifestExists(['README.md'])).toBe(false)
    expect(
      registryLockfilePaths(['PNPM-LOCK.YAML', 'nested/pnpm-lock.yaml', 'package-lock.json']),
    ).toEqual(['PNPM-LOCK.YAML', 'package-lock.json'])
  })
})
