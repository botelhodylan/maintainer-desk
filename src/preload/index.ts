import { contextBridge, ipcRenderer } from 'electron'
import type { MaintainerDeskApi } from '../core/types'

const api: MaintainerDeskApi = {
  getState: () => ipcRenderer.invoke('maintainer-desk:get-state'),
  connect: (input) => ipcRenderer.invoke('maintainer-desk:connect', input),
  selectRepositories: (repositoryIds) =>
    ipcRenderer.invoke('maintainer-desk:select-repositories', repositoryIds),
  setRegistryChecksEnabled: (input) =>
    ipcRenderer.invoke('maintainer-desk:set-registry-checks-enabled', input),
  scan: () => ipcRenderer.invoke('maintainer-desk:scan'),
  createPullRequest: (input) => ipcRenderer.invoke('maintainer-desk:create-pr', input),
  disconnect: () => ipcRenderer.invoke('maintainer-desk:disconnect'),
  clearLocalData: () => ipcRenderer.invoke('maintainer-desk:clear-local-data'),
  openExternal: (url) => ipcRenderer.invoke('maintainer-desk:open-external', url),
}

contextBridge.exposeInMainWorld('maintainerDesk', Object.freeze(api))
