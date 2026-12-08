import { onHost, seenState, type SeenState } from '@core/domain/fileSeen'
import { contentKey, type FileChange } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { seenProgress } from '@core/views/fileTree'
import { useWorkspace } from '../useWorkspace'
import { services } from '../workspace/services'
import { files, localVersion, seenContext, source, state, without, type PrFiles } from './load'

/**
 * The difference describes a change, not a version, so nothing in it is seen or not. A stack's files
 * are seen on their PRs' own Files tabs.
 */
export function seenOf(file: FileChange): SeenState | null {
  if (source.value === 'difference' || useWorkspace().currentSubject.value?.kind === 'stack') return null
  return seenState(file, seenContext.value)
}

/**
 * Of the version being reviewed: GitHub's, or the local one, which the difference is about too.
 * Files load only while the Files tab is open, so until then the files kept are another PR's.
 */
export const progress = computed(() => {
  const pr = useWorkspace().currentPr.value
  const current = state.value
  if (!pr || current?.prKey !== pr.key || current.headOid !== pr.headOid) return null

  const reviewed = source.value === 'remote' ? files.value : (localVersion.value?.files ?? [])
  return seenProgress(reviewed, file => seenState(file, seenContext.value))
})

/** Content the host doesn't have is marked here only. */
async function setLocalMark(pr: PullRequest, current: PrFiles, file: FileChange, seen: boolean) {
  state.value = {
    ...current,
    localMarks: seen
      ? { ...current.localMarks, [file.path]: contentKey(file) }
      : without(current.localMarks, file.path),
  }
  await services().store.setFileSeen(pr.key, file.path, seen ? contentKey(file) : null)
}

/** The host's answer is waited for in the background, and a failure puts it back. */
async function setHostViewed(pr: PullRequest, current: PrFiles, file: FileChange, seen: boolean) {
  const { host, store } = services()

  // A local mark on this same content, not handed over yet, would still say seen.
  const pendingMark = !seen && current.localMarks[file.path] === contentKey(file)
  const before = current.viewed[file.path] ?? 'unviewed'
  state.value = {
    ...current,
    viewed: { ...current.viewed, [file.path]: seen ? 'viewed' : 'unviewed' },
    localMarks: pendingMark ? without(current.localMarks, file.path) : current.localMarks,
  }

  try {
    if (pendingMark) await store.setFileSeen(pr.key, file.path, null)
    await host.setFileViewed(pr.nodeId, file.path, seen)
  } catch (e) {
    // The PR can have closed while this was waiting, which narrowing from before the await can't know.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (state.value?.prKey === pr.key)
      state.value = { ...state.value, viewed: { ...state.value.viewed, [file.path]: before } }
    throw e
  }
}

/** Marks the host's version on the host, as its Viewed checkbox, and other content here. */
export async function setSeen(file: FileChange, seen: boolean) {
  const current = state.value
  const pr = useWorkspace().currentPr.value
  if (!current || !pr || pr.key !== current.prKey) return

  if (onHost(file, seenContext.value.remote)) await setHostViewed(pr, current, file, seen)
  else await setLocalMark(pr, current, file, seen)
}
