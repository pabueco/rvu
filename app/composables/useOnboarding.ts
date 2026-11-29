import { useWorkspace } from './useWorkspace'
import { onboarding } from './workspace/state'

/** First-run setup: whether it shows, and leaving it for a ready inbox. */
export function useOnboarding() {
  const { select, inboxThreads, openThread } = useWorkspace()

  async function finish() {
    onboarding.value = false
    select({ kind: 'folder', id: 'inbox' })
    const newest = inboxThreads.value[0]
    if (newest) await openThread(newest)
  }

  return { active: readonly(onboarding), finish }
}
