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
      // One that offers to try again stays until it's used, as it may be all that's left of the work.
      const offer = retry ? { actions: [{ label: 'Retry', onClick: retry }], duration: 0 } : {}
      toast.add({ title: title?.(message) ?? message, color: 'error', ...offer })
      return false
    }
  }
}
