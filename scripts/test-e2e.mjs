import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const electronViteCli = fileURLToPath(
  new URL('../bin/electron-vite.js', import.meta.resolve('electron-vite')),
)
const playwrightCli = fileURLToPath(new URL('cli.js', import.meta.resolve('@playwright/test')))
const appConfiguration = {
  MAINTAINER_DESK_GITHUB_APP_CLIENT_ID: 'Iv1.exampleClientId',
  MAINTAINER_DESK_GITHUB_APP_SLUG: 'maintainer-desk-test',
}
const build = spawnSync(process.execPath, [electronViteCli, 'build'], {
  cwd: process.cwd(),
  env: { ...process.env, ...appConfiguration },
  stdio: 'inherit',
})

if (build.error) throw build.error
if (build.status !== 0) {
  process.exitCode = build.status ?? 1
} else {
  const tests = spawnSync(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
    cwd: process.cwd(),
    env: { ...process.env, MAINTAINER_DESK_TEST_CONFIGURED_APP: '1' },
    stdio: 'inherit',
  })
  if (tests.error) throw tests.error
  process.exitCode = tests.status ?? 1
}
