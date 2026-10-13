import type { MaintainerDeskApi } from '../../core/types'

declare global {
  interface Window {
    maintainerDesk: MaintainerDeskApi
  }
}

export {}
