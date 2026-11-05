import { setWebviewZoom } from '~/platform/tauri'

/** Applies the chosen sizes to the main window. `--content-font-size` drives the content's text. */
export function useDisplaySize() {
  const { uiZoom, contentTextSize } = useWorkspace()

  watchEffect(() => void setWebviewZoom(uiZoom.value / 100))
  watchEffect(() => document.documentElement.style.setProperty('--content-font-size', `${contentTextSize.value}px`))
}
