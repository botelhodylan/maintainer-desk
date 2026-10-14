import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const githubAppClientId = process.env.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID ?? ''
const githubAppSlug = process.env.MAINTAINER_DESK_GITHUB_APP_SLUG ?? ''

export default defineConfig({
  main: {
    define: {
      'process.env.MAINTAINER_DESK_GITHUB_APP_CLIENT_ID': JSON.stringify(githubAppClientId),
      'process.env.MAINTAINER_DESK_GITHUB_APP_SLUG': JSON.stringify(githubAppSlug),
    },
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    build: {
      externalizeDeps: false,
      lib: { formats: ['cjs'] },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: {
      alias: {
        '@': resolve('src/renderer/src'),
      },
    },
    plugins: [react()],
    build: {
      assetsInlineLimit: 0,
      minify: 'oxc',
      rollupOptions: {
        input: resolve('src/renderer/index.html'),
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor',
                test: /node_modules[\\/]/,
                minSize: 20_000,
                maxSize: 350_000,
              },
            ],
          },
        },
      },
    },
  },
})
