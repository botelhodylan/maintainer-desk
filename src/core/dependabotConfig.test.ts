import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { createDependabotConfig, detectDependabotEcosystems } from './dependabotConfig'

describe('Dependabot configuration suggestions', () => {
  it('detects supported root manifests and GitHub Actions workflows', () => {
    const ecosystems = detectDependabotEcosystems([
      'package.json',
      'Cargo.toml',
      'Nested/go.mod',
      '.github/workflows/ci.YML',
      'scripts/build.js',
    ])

    expect(ecosystems).toEqual([
      { packageEcosystem: 'npm', filePath: 'package.json' },
      { packageEcosystem: 'cargo', filePath: 'Cargo.toml' },
      { packageEcosystem: 'github-actions', filePath: '.github/workflows/ci.YML' },
    ])
  })

  it('recognizes .NET projects and emits one update entry per ecosystem', () => {
    const ecosystems = detectDependabotEcosystems(['App.csproj', 'Tools.fsproj', 'go.mod'])

    expect(ecosystems).toEqual([
      { packageEcosystem: 'gomod', filePath: 'go.mod' },
      { packageEcosystem: 'dotnet-sdk', filePath: 'App.csproj' },
    ])
  })

  it('recognizes common Python and Docker Compose manifests', () => {
    expect(
      detectDependabotEcosystems([
        'pyproject.toml',
        'uv.lock',
        'docker-compose.yaml',
        'Cargo.toml',
      ]),
    ).toEqual([
      { packageEcosystem: 'cargo', filePath: 'Cargo.toml' },
      { packageEcosystem: 'docker-compose', filePath: 'docker-compose.yaml' },
      { packageEcosystem: 'uv', filePath: 'uv.lock' },
    ])

    expect(detectDependabotEcosystems(['Pipfile.lock'])).toEqual([
      { packageEcosystem: 'pip', filePath: 'Pipfile.lock' },
    ])
  })

  it('builds a valid, deterministic weekly update configuration', () => {
    const config = createDependabotConfig(
      detectDependabotEcosystems(['package.json', '.github/workflows/ci.yml']),
    )

    expect(parse(config)).toEqual({
      version: 2,
      updates: [
        {
          'package-ecosystem': 'npm',
          directory: '/',
          schedule: { interval: 'weekly' },
        },
        {
          'package-ecosystem': 'github-actions',
          directory: '/',
          schedule: { interval: 'weekly' },
        },
      ],
    })
    expect(createDependabotConfig([])).toBe('')
  })
})
