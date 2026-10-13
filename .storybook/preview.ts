import type { Preview } from '@storybook/react-vite'
import { createElement } from 'react'
import '../src/renderer/src/styles.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'

const preview: Preview = {
  parameters: {
    backgrounds: { default: 'workspace', values: [{ name: 'workspace', value: '#0b0f19' }] },
    controls: { expanded: true },
    a11y: { test: 'error' },
  },
  decorators: [
    (Story) =>
      createElement(
        'div',
        { style: { minHeight: '340px', padding: '20px', background: '#0b0f19' } },
        createElement(Story),
      ),
  ],
}

export default preview
