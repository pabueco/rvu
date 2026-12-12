import { copyText } from '~/platform/tauri'
import { useAttempt } from './useAttempt'

/**
 * Copies text and says so, naming what was copied. Turn off `showText` for text too long for a toast.
 * Resolves to whether it copied: a failure is shown as a toast already.
 */
export function useCopy() {
  const toast = useToast()
  const attempt = useAttempt()
  return async (text: string | null | undefined, what: string, { showText = true } = {}): Promise<boolean> => {
    if (!text) return false
    if (!(await attempt(() => copyText(text)))) return false
    toast.add({
      title: `Copied ${what}`,
      description: showText ? text : undefined,
      icon: 'i-lucide-clipboard-check',
      duration: 2000,
    })
    return true
  }
}
