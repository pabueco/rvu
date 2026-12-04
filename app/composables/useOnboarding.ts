import { useWorkspace } from './useWorkspace'
import { onboarding } from './workspace/state'

/** First-run setup: whether it shows, when its repos are ready, and leaving it for a ready inbox. */
export function useOnboarding() {
  const { select, inboxThreads, openThread, syncStates } = useWorkspace()
  const { checkouts } = usePreferences()

  function isSynced(repos: string[]) {
    return repos.length > 0 && repos.every(repo => syncStates.value[repo]?.progress?.stage === 'done')
  }

  /** Comparing pushes runs in a repo's clone, so a repo isn't done until it's synced and has one. */
  function isReady(repos: string[]) {
    return isSynced(repos) && repos.every(repo => Boolean(checkouts.value[repo]))
  }

  async function finish() {
    onboarding.value = false
    select({ kind: 'folder', id: 'inbox' })
    const newest = inboxThreads.value[0]
    if (newest) await openThread(newest)
  }

  return { active: readonly(onboarding), isSynced, isReady, finish }
}
