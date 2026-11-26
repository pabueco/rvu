import { codeDisplayPreference, usePreferences } from './usePreferences'
import { whenReady } from './workspace/services'

const { codeDisplay } = usePreferences()

whenReady(codeDisplayPreference.load)

/** How code looks: the diff settings and the code font. */
export function useCodeDisplay() {
  return { codeDisplay }
}
