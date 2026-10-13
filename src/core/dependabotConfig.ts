export interface DependabotEcosystem {
  packageEcosystem: string
  filePath: string
}

const ROOT_MANIFESTS: Array<{ packageEcosystem: string; filenames: string[] }> = [
  {
    packageEcosystem: 'npm',
    filenames: [
      'package.json',
      'package-lock.json',
      'npm-shrinkwrap.json',
      'pnpm-lock.yaml',
      'yarn.lock',
    ],
  },
  { packageEcosystem: 'bundler', filenames: ['gemfile'] },
  { packageEcosystem: 'cargo', filenames: ['cargo.toml'] },
  { packageEcosystem: 'composer', filenames: ['composer.json'] },
  { packageEcosystem: 'docker', filenames: ['dockerfile'] },
  {
    packageEcosystem: 'docker-compose',
    filenames: ['compose.yml', 'compose.yaml', 'docker-compose.yml', 'docker-compose.yaml'],
  },
  { packageEcosystem: 'gradle', filenames: ['build.gradle', 'build.gradle.kts'] },
  { packageEcosystem: 'gomod', filenames: ['go.mod'] },
  { packageEcosystem: 'maven', filenames: ['pom.xml'] },
  { packageEcosystem: 'pub', filenames: ['pubspec.yaml'] },
]

const PYTHON_PIP_MANIFESTS = [
  'pipfile',
  'pipfile.lock',
  'poetry.lock',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
]

const DOTNET_PROJECT_EXTENSIONS = ['.csproj', '.fsproj', '.vbproj', '.vcxproj']

export function detectDependabotEcosystems(paths: string[]): DependabotEcosystem[] {
  const normalizedPaths = paths.map((path) => ({
    original: path.replace(/\\/g, '/').replace(/^\/+/, ''),
    normalized: path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase(),
  }))
  const rootFiles = normalizedPaths.filter(({ normalized }) => !normalized.includes('/'))
  const detected: DependabotEcosystem[] = []

  for (const ecosystem of ROOT_MANIFESTS) {
    const manifest = rootFiles.find(({ normalized }) => ecosystem.filenames.includes(normalized))
    if (manifest)
      detected.push({ packageEcosystem: ecosystem.packageEcosystem, filePath: manifest.original })
  }

  const pythonManifest = rootFiles.find(({ normalized }) =>
    PYTHON_PIP_MANIFESTS.includes(normalized),
  )
  if (rootFiles.some(({ normalized }) => normalized === 'uv.lock')) {
    detected.push({ packageEcosystem: 'uv', filePath: 'uv.lock' })
  } else if (pythonManifest) {
    detected.push({ packageEcosystem: 'pip', filePath: pythonManifest.original })
  }

  const dotnetProject = rootFiles.find(({ normalized }) =>
    DOTNET_PROJECT_EXTENSIONS.some((extension) => normalized.endsWith(extension)),
  )
  if (dotnetProject)
    detected.push({ packageEcosystem: 'dotnet-sdk', filePath: dotnetProject.original })

  const workflow = normalizedPaths.find(
    ({ normalized }) =>
      normalized.startsWith('.github/workflows/') && /\.(?:yml|yaml)$/.test(normalized),
  )
  if (workflow) detected.push({ packageEcosystem: 'github-actions', filePath: workflow.original })

  return detected
}

export function createDependabotConfig(ecosystems: DependabotEcosystem[]): string {
  if (ecosystems.length === 0) return ''

  const lines = [
    '# Review the package list and schedule before enabling updates.',
    'version: 2',
    'updates:',
  ]
  for (const { packageEcosystem } of ecosystems) {
    lines.push(
      `  - package-ecosystem: "${packageEcosystem}"`,
      '    directory: "/"',
      '    schedule:',
      '      interval: "weekly"',
    )
  }
  return lines.join('\n') + '\n'
}
