import { setAppTheme } from '~/platform/tauri'
import { themePreference } from './preferences/settings'
import { whenReady } from './workspace/services'

let initialized = false

/** Applies the theme picked in Settings: light, dark or whatever macOS uses. Call once, from the app. */
export function useTheme() {
  if (initialized) return
  initialized = true
  // Only the main window starts, so only it sets the theme, which applies to every window.
  whenReady(async () => {
    await themePreference.load()
    watch(themePreference.ref, value => void setAppTheme(value === 'system' ? null : value), { immediate: true })
  })
}
