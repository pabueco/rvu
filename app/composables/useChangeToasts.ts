import { changeFailures } from './workspace/unconfirmed'

/**
 * Shows each change GitHub turned down as a toast that stays until it's used, as it may be
 * all that's left of the work. Call it from a component's setup, where `useToast` works.
 */
export function useChangeToasts() {
  const toast = useToast()

  watch(changeFailures, () => {
    // The current list, not the one that triggered this, so a second caller finds it emptied.
    const failures = changeFailures.value
    if (!failures.length) return

    changeFailures.value = []
    for (const { title, retry, open } of failures) {
      toast.add({
        title,
        color: 'error',
        duration: 0,
        actions: [{ label: 'Retry', onClick: retry }, ...(open ? [open] : [])],
      })
    }
  })
}
