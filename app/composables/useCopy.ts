import { errorText } from '~/errorText'
import { copyText } from '~/platform/tauri'

/** Copies text and says so, naming what was copied. Turn off `showText` for text too long for a toast. */
export function useCopy() {
  const toast = useToast()
  return async (text: string | null | undefined, what: string, { showText = true } = {}) => {
    if (!text) return
    try {
      await copyText(text)
      toast.add({
        title: `Copied ${what}`,
        description: showText ? text : undefined,
        icon: 'i-lucide-clipboard-check',
        duration: 2000,
      })
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
    }
  }
}
