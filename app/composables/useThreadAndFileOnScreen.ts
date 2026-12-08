import { computed, type ComputedRef } from 'vue'
import type { FileChange } from '@core/domain/prFiles'
import type { ThreadView } from '@core/domain/threadView'
import { usePrFiles } from './usePrFiles'
import { useStacks } from './useStacks'
import { useWorkspace } from './useWorkspace'

const { selectedThread } = useWorkspace()

/** None behind a list that hides it: a PR's Files tab or a stack page's PRs. */
const thread = computed<ThreadView | null>(() =>
  usePrFiles().shown.value || useStacks().prsShown.value ? null : selectedThread.value,
)

const file = computed<FileChange | null>(() => {
  const files = usePrFiles()
  return files.shown.value ? files.selectedFile.value : null
})

/** What's in front of the viewer: the Files tab's file, else the open thread if it's showing. */
export function useThreadAndFileOnScreen(): {
  thread: ComputedRef<ThreadView | null>
  file: ComputedRef<FileChange | null>
} {
  return { thread, file }
}
