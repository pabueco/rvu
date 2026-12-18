import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import type { FileChange } from '@core/domain/prFiles'
import type { ThreadView } from '@core/domain/threadView'
import { useFiles } from './useFiles'
import { useStacks } from './useStacks'
import { useWorkspace } from './useWorkspace'

const { selectedThread, selection, prTab } = useWorkspace()

const agentTabShown = computed(() => selection.value.kind === 'pr' && prTab.value === 'agent')

/** None behind a pane that hides it: a PR's Files or Agent tab, or a stack page's PRs. */
const thread = computed<ThreadView | null>(() =>
  useFiles().shown.value || useStacks().prsShown.value || agentTabShown.value ? null : selectedThread.value,
)

const file = computed<FileChange | null>(() => {
  const files = useFiles()
  return files.shown.value ? files.selectedFile.value : null
})

/** Reads the new file's line in the middle of the Files tab's pane, while it's shown. */
const fileLineInView = shallowRef<(() => number | null) | null>(null)

/** What's in front of the viewer: the Files tab's file, else the open thread if it's showing. */
export function useThreadAndFileOnScreen(): {
  thread: ComputedRef<ThreadView | null>
  file: ComputedRef<FileChange | null>
  fileLineInView: ShallowRef<(() => number | null) | null>
} {
  return { thread, file, fileLineInView }
}
