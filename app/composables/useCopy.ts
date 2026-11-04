import { copyText } from '~/platform/tauri'

/** Copies text and says so, naming what was copied. */
export function useCopy() {
  const toast = useToast()
  return async (text: string | null | undefined, what: string) => {
    if (!text) return
    try {
      await copyText(text)
      toast.add({ title: `Copied ${what}`, description: text, icon: 'i-lucide-clipboard-check', duration: 2000 })
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
    }
  }
}
