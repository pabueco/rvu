import { invoke, isTauri } from '@tauri-apps/api/core'

export interface GhStatus {
  installed: boolean
  version: string | null
  path: string | null
  loggedIn: boolean
  message: string | null
}

export const insideTauri = () => isTauri()

export function ghStatus(): Promise<GhStatus> {
  return invoke<GhStatus>('gh_status')
}
