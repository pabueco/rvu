import { codeDisplayPreference } from './preferences/settings'
import { whenReady } from './workspace/services'

let initialized = false

/** Loads how code looks: the diff settings and the code font. Call once, from the app; `usePreferences` has the value. */
export function useCodeDisplay() {
  if (initialized) return
  initialized = true
  whenReady(codeDisplayPreference.load)
}
