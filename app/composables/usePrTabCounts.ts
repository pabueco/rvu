import { allThreadsCount } from '@core/views/conversationSince'
import { changedFiles } from '@core/views/fileTree'
import { changedSince } from '@core/views/filesSince'
import { useAgentQuestions } from './useAgentQuestions'
import { useConversationSince } from './useConversationSince'
import { useFiles } from './useFiles'
import { summaryChanges } from './usePrSummary'
import { useWorkspace } from './useWorkspace'

/** The counts beside the tabs of a PR or a stack. Undefined shows none. */
export function usePrTabCounts() {
  const { currentPr, currentSubject, subjectThreads } = useWorkspace()
  const files = useFiles()
  const { listedCount, comparing } = useConversationSince()
  const { unreadCount } = useAgentQuestions()

  // While comparing since a starting point, a count would jump once the answer is in.
  const conversation = computed(() => {
    if (comparing.value) return undefined

    return listedCount.value ?? allThreadsCount(subjectThreads.value)
  })

  /** A stack's files have no seen marks, so it counts them: since a starting point, those changed since then. */
  const stackFileCount = computed(() => {
    const combined = files.remoteFiles.value
    if (!combined) return undefined

    const changed = changedSince(summaryChanges.value)
    return String(changed ? changedFiles(combined, changed).length : combined.length)
  })

  /** How many files were seen: since a starting point, of those changed since then. */
  const filesSeen = computed(() => {
    if (comparing.value) return undefined
    if (currentSubject.value?.kind === 'stack') return stackFileCount.value

    const changed = files.changedProgress.value
    if (changed) return `${changed.seen}/${changed.total}`

    const progress = files.progress.value
    if (progress?.total) return `${progress.seen}/${progress.total}`

    // Until the files are in, how many were seen isn't known, but the total already is.
    const changedFiles = currentPr.value?.stats?.changedFiles
    return changedFiles ? `?/${changedFiles}` : undefined
  })

  /** Questions with an answer the viewer hasn't seen. */
  const agent = computed(() => (currentPr.value ? unreadCount(currentPr.value.key) : undefined))

  return { conversation, files: filesSeen, agent }
}
