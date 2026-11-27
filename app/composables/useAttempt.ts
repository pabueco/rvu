import { errorText } from '~/lib/errorText'

/**
 * Runs an action and shows its failure as a toast. Resolves to whether it went through.
 * With `retry`, the toast offers to try again, for a failure whose screen may be gone by then.
 */
export function useAttempt() {
  const toast = useToast()

  return async (
    action: () => Promise<unknown>,
    title?: (message: string) => string,
    retry?: () => void,
  ): Promise<boolean> => {
    try {
      await action()
      return true
    } catch (e) {
      const message = errorText(e)
      const actions = retry ? [{ label: 'Retry', onClick: retry }] : undefined
      toast.add({ title: title?.(message) ?? message, color: 'error', actions })
      return false
    }
  }
}
