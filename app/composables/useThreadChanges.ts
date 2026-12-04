import { computed, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { StepVerdict } from '@core/domain/changeUnderThread'
import { repoOfPrKey, type ThreadRecord } from '@core/domain/types'
import { loadThreadChanges } from '@core/views/threadChanges'
import type { CompareResult } from '@core/sync/interfaces'
import { services } from './workspace/services'

/** Compares read from GitHub. Two commits always compare the same, so they're kept for as long as the app runs. */
const compares = new Map<string, Promise<CompareResult>>()

function compareOf(repo: string, base: string, head: string): Promise<CompareResult> {
  const key = `${repo}:${base}...${head}`
  const known = compares.get(key)
  if (known) return known

  const result = services().host.fetchCompare(repo, base, head)
  compares.set(key, result)
  result.catch(() => compares.delete(key))
  return result
}

/** What each push did under the thread's lines, loaded when the thread is shown. Compares are cached per base and head for the session. */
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
      const loaded = await loadThreadChanges(current.snapshot, current.thread, (base, head) =>
        compareOf(repo, base, head),
      )
      if (!superseded.signal.aborted) verdicts.value = loaded
    },
    { immediate: true },
  )

  return { verdicts: readonly(verdicts) }
}
