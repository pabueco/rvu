import { setWebviewZoom } from '~/platform/tauri'

/**
 * Applies the chosen sizes to the main window. `--content-font-size` drives the content's text,
 * and `--content-image-max-width` caps its images.
 */
export function useDisplaySize() {
  const { uiZoom, contentTextSize, imageMaxWidth } = useWorkspace()

  watchEffect(() => void setWebviewZoom(uiZoom.value / 100))
  watchEffect(() => document.documentElement.style.setProperty('--content-font-size', `${contentTextSize.value}px`))
  watchEffect(() => document.documentElement.style.setProperty('--content-image-max-width', `${imageMaxWidth.value}px`))
}
