import { setAppTheme } from '~/platform/tauri'
import { themePreference } from './usePreferences'
import { whenReady } from './workspace/services'

// Only the main window starts, so only it sets the theme, which applies to every window.
whenReady(async () => {
  await themePreference.load()
  watch(themePreference.value, value => void setAppTheme(value === 'system' ? null : value), { immediate: true })
})

/** Light, dark or whatever macOS uses. */
export function useTheme() {
  return { theme: themePreference.value, setTheme: themePreference.set }
}
