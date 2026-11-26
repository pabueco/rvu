import { codeDisplayPreference, usePreferences } from './usePreferences'
import { whenReady } from './workspace/services'

const { codeDisplay } = usePreferences()
let initialized = false

/** How code looks: the diff settings and the code font. */
export function useCodeDisplay() {
  if (!initialized) {
    initialized = true
    whenReady(codeDisplayPreference.load)
  }
  return { codeDisplay }
}
