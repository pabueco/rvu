import { allThreadsCount } from '@core/views/conversationSince'
import { useConversationSince } from './useConversationSince'
import { usePrFiles } from './usePrFiles'
import { useWorkspace } from './useWorkspace'

/** The counts beside the PR's Conversation and Files tabs. Undefined shows none. */
export function usePrTabCounts() {
  const { currentPr, currentPrThreads } = useWorkspace()
  const files = usePrFiles()
  const { listedCount, comparing } = useConversationSince()

  // While comparing since a starting point, a count would jump once the answer is in.
  const conversation = computed(() => {
    if (comparing.value) return undefined

    return listedCount.value ?? allThreadsCount(currentPrThreads.value)
  })

  /** How many files were seen: since a starting point, of those changed since then. */
  const filesSeen = computed(() => {
    if (comparing.value) return undefined

    const changed = files.changedProgress.value
    if (changed) return `${changed.seen}/${changed.total}`

    const progress = files.progress.value
    if (progress?.total) return `${progress.seen}/${progress.total}`

    // Until the files are in, how many were seen isn't known, but the total already is.
    const changedFiles = currentPr.value?.stats?.changedFiles
    return changedFiles ? `?/${changedFiles}` : undefined
  })

  return { conversation, files: filesSeen }
}
