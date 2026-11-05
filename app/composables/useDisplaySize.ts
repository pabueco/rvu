import { setWebviewZoom } from '~/platform/tauri'

/** Applies the chosen zoom to the main window. */
export function useDisplaySize() {
  const { uiZoom } = useWorkspace()

  watchEffect(() => void setWebviewZoom(uiZoom.value / 100))
}
