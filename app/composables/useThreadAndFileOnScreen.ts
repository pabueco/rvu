import { computed, type ComputedRef } from 'vue'
import type { FileChange } from '@core/domain/prFiles'
import type { ThreadView } from '@core/domain/threadView'
import { useCatchUp } from './useCatchUp'
import { usePrFiles } from './usePrFiles'
import { useWorkspace } from './useWorkspace'

const { selectedThread } = useWorkspace()

// Catch up never changes the open thread or the Files tab's pick, so while it's shown, those are behind it.
const thread = computed<ThreadView | null>(() => {
  const catchUp = useCatchUp()
  if (catchUp.shown.value) return catchUp.currentThread.value

  return usePrFiles().shown.value ? null : selectedThread.value
})

const file = computed<FileChange | null>(() => {
  const catchUp = useCatchUp()
  if (catchUp.shown.value) return catchUp.currentFile.value

  const files = usePrFiles()
  return files.shown.value ? files.selectedFile.value : null
})

/** What's in front of the viewer: Catch up's step, else the Files tab's file, else the open thread. */
export function useThreadAndFileOnScreen(): {
  thread: ComputedRef<ThreadView | null>
  file: ComputedRef<FileChange | null>
} {
  return { thread, file }
}
