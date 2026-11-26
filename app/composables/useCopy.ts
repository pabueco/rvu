import { copyText } from '~/platform/tauri'
import { useAttempt } from './useAttempt'

/** Copies text and says so, naming what was copied. Turn off `showText` for text too long for a toast. */
export function useCopy() {
  const toast = useToast()
  const attempt = useAttempt()
  return async (text: string | null | undefined, what: string, { showText = true } = {}) => {
    if (!text) return
    if (!(await attempt(() => copyText(text)))) return
    toast.add({
      title: `Copied ${what}`,
      description: showText ? text : undefined,
      icon: 'i-lucide-clipboard-check',
      duration: 2000,
    })
  }
}
