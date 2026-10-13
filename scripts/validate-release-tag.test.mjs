import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

describe('release tag validation command', () => {
  let fixtureRoot

  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true })
    fixtureRoot = undefined
  })

  it('validates an annotated main tag without installing project dependencies', () => {
    fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'maintainer-desk-tag-validation-'))
    const scriptsDirectory = path.join(fixtureRoot, 'scripts')
    mkdirSync(scriptsDirectory)
    writeFileSync(
      path.join(fixtureRoot, 'package.json'),
      JSON.stringify({ name: 'release-fixture', type: 'module', version: '1.0.0' }),
    )
    copyFileSync(
      path.resolve(process.cwd(), 'scripts/validate-release-tag.mjs'),
      path.join(scriptsDirectory, 'validate-release-tag.mjs'),
    )
    copyFileSync(
      path.resolve(process.cwd(), 'scripts/release-validation.mjs'),
      path.join(scriptsDirectory, 'release-validation.mjs'),
    )

    runGit(['init'])
    runGit(['checkout', '-b', 'main'])
    runGit(['config', 'user.name', 'Maintainer Desk Test'])
    runGit(['config', 'user.email', 'maintainer-desk-test@example.invalid'])
    runGit(['add', 'package.json', 'scripts'])
    runGit(['commit', '-m', 'test: release validator fixture'])
    runGit(['tag', '-a', 'v1.0.0', '-m', 'Maintainer Desk v1.0.0'])
    runGit(['update-ref', 'refs/remotes/origin/main', 'HEAD'])

    const output = execFileSync(
      process.execPath,
      [path.join(scriptsDirectory, 'validate-release-tag.mjs')],
      {
        cwd: fixtureRoot,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_REF_NAME: 'v1.0.0' },
      },
    )

    expect(output).toContain('Validated v1.0.0: annotated release tag on main for version 1.0.0.')
  })

  function runGit(args) {
    execFileSync('git', args, { cwd: fixtureRoot, stdio: 'pipe' })
  }
})
