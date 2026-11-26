import { errorText } from '~/lib/errorText'

/** Runs an action and shows its failure as a toast. Resolves to whether it went through. */
export function useAttempt() {
  const toast = useToast()

  return async (action: () => Promise<unknown>, title?: (message: string) => string): Promise<boolean> => {
    try {
      await action()
      return true
    } catch (e) {
      const message = errorText(e)
      toast.add({ title: title?.(message) ?? message, color: 'error' })
      return false
    }
  }
}
