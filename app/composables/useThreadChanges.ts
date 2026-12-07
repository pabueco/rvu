import { computed, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { StepVerdict } from '@core/domain/changeUnderThread'
import { repoOfPrKey, type ThreadRecord } from '@core/domain/types'
import { loadThreadChanges, savedParentHeads } from '@core/views/threadChanges'
import { historyOf } from './workspace/history'

/** What each push did under the thread's lines, loaded when the thread is shown. Git's reads are kept for the session. */
export function useThreadChanges(thread: MaybeRefOrGetter<ThreadRecord | null>) {
  const verdicts = shallowRef<Map<string, StepVerdict>>(new Map())
  const { snapshots } = useWorkspace()

  const source = computed(() => {
    const current = toValue(thread)
    const snapshot = current && snapshots.value.get(current.prKey)
    return current && snapshot ? { thread: current, snapshot } : null
  })

  // The head is in the key because a push adds a marker to the thread.
  watch(
    () => source.value && `${source.value.thread.key}@${source.value.snapshot.pr.headOid}`,
    async (_, __, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const current = source.value
      verdicts.value = new Map()
      if (!current) return

      const repo = repoOfPrKey(current.thread.prKey)
      const loaded = await loadThreadChanges(current.snapshot, current.thread, historyOf(repo), ref =>
        savedParentHeads(snapshots.value.values(), repo, ref),
      )
      if (!superseded.signal.aborted) verdicts.value = loaded
    },
    { immediate: true },
  )

  return { verdicts: readonly(verdicts) }
}
