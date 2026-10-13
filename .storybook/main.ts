import type { StorybookConfig } from '@storybook/react-vite'
import { mergeConfig } from 'vite'

const config: StorybookConfig = {
  stories: ['../src/renderer/src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-a11y'],
  framework: { name: '@storybook/react-vite', options: {} },
  async viteFinal(config) {
    return mergeConfig(config, {
      plugins: [
        {
          name: 'strip-lucide-client-markers-for-storybook',
          enforce: 'pre',
          transform(code, id) {
            const normalizedId = id.replaceAll('\\', '/')
            if (!normalizedId.includes('/node_modules/lucide-react/dist/esm/')) return null
            return code.replace(/^((?:['"]use strict['"];?\s*)?)['"]use client['"];?\s*/, '$1')
          },
        },
      ],
      build: {
        // Storybook's prebuilt preview runtime is a single 809 KB chunk (226 KB gzip).
        // axe-core is 659 KB raw (188 KB gzip); both are separate from the app renderer.
        chunkSizeWarningLimit: 850,
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: (id) => {
                    const normalizedId = id.replaceAll('\\', '/')
                    const packageMatches = [
                      ...normalizedId.matchAll(/\/node_modules\/(@[^/]+\/[^/]+|[^/]+)/g),
                    ]
                    const packageName = packageMatches.at(-1)?.[1]
                    if (!packageName) return null
                    if (packageName === 'axe-core') return 'axe-core'
                    if (packageName === 'lucide-react') return 'lucide-icons'
                    if (packageName === 'storybook') {
                      const packageRoot = normalizedId.lastIndexOf('/node_modules/storybook/')
                      const modulePath = normalizedId
                        .slice(packageRoot + '/node_modules/storybook/'.length)
                        .split('?')[0]
                      return (
                        'storybook-core-' +
                        modulePath.replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/gi, '-')
                      )
                    }
                    if (packageName.startsWith('@storybook/')) {
                      return `storybook-${packageName.replace(/[^a-z0-9]+/gi, '-')}`
                    }
                    return null
                  },
                  test: /node_modules[\\/]/,
                  debugName: 'Storybook and accessibility package chunks',
                  minSize: 24 * 1024,
                  maxSize: 350 * 1024,
                  priority: 1,
                },
              ],
            },
          },
        },
      },
    })
  },
}

export default config
