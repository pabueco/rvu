import { setAppTheme } from '~/platform/tauri'
import { services, whenReady } from './workspace/services'

export type Theme = 'system' | 'light' | 'dark'

const THEME_SETTING = 'theme'

const theme = shallowRef<Theme>('system')

async function setTheme(next: Theme) {
  theme.value = next
  await services().store.setSetting(THEME_SETTING, next)
}

// Only the main window starts, so only it sets the theme, which applies to every window.
whenReady(async () => {
  theme.value = (await services().store.getSetting<Theme>(THEME_SETTING)) ?? 'system'
  watch(theme, value => void setAppTheme(value === 'system' ? null : value), { immediate: true })
})

/** Light, dark or whatever macOS uses. */
export function useTheme() {
  return { theme, setTheme }
}
