import { usePreferences } from './usePreferences'
import { setWebviewZoom } from '~/platform/tauri'

/**
 * Applies the chosen sizes and code font to the main window. `--content-font-size` drives
 * the content's text, and `--content-image-max-width` caps its images. Everything that shows
 * code reads `--font-mono` and its feature settings, so the font only has to be set here.
 */
export function useDisplaySize() {
  const { uiZoom, contentTextSize, imageMaxWidth } = usePreferences()
  const { codeDisplay } = useCodeDisplay()
  const root = document.documentElement.style

  watchEffect(() => void setWebviewZoom(uiZoom.value / 100))
  watchEffect(() => root.setProperty('--content-font-size', `${contentTextSize.value}px`))
  watchEffect(() => root.setProperty('--content-image-max-width', `${imageMaxWidth.value}px`))
  // Removing the override brings back the stylesheet's default.
  watchEffect(() => setOrRemove('--font-mono', codeDisplay.value.font.trim()))
  watchEffect(() => setOrRemove('--font-mono--font-feature-settings', codeDisplay.value.fontFeatures.trim()))

  function setOrRemove(name: string, value: string) {
    if (value) root.setProperty(name, value)
    else root.removeProperty(name)
  }
}
