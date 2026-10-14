import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const electronViteCli = fileURLToPath(
  new URL('../bin/electron-vite.js', import.meta.resolve('electron-vite')),
)
const result = spawnSync(process.execPath, [electronViteCli, 'build'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    // Public dummy values enable the configured App path without contacting GitHub.
    MAINTAINER_DESK_GITHUB_APP_CLIENT_ID: 'Iv1.exampleClientId',
    MAINTAINER_DESK_GITHUB_APP_SLUG: 'maintainer-desk-test',
  },
  stdio: 'inherit',
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
