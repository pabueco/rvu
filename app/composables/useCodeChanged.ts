import { computed, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { markedFirst, type CodeLines, type Reference } from '@core/agents/references'
import type { Item } from '@core/agents/reports'
import { useWorkspace } from './useWorkspace'
import { followLines } from './workspace/history'

const isAtHead = (reference: Reference): reference is CodeLines & { kind: 'lines' } =>
  reference.kind === 'lines' && reference.at === 'head'

/**
 * Whether the item's lines changed in the PR since its agent read them: the first it points at in the head, the marked
 * ones first. False while that isn't known, and for a snapshot of the user's folder, where their own changes after it
 * are expected.
 */
export function useCodeChanged(item: MaybeRefOrGetter<Pick<Item, 'prKey' | 'code' | 'references'> | null>) {
  const changed = shallowRef(false)
  const { snapshots } = useWorkspace()

  const compared = computed(() => {
    const current = toValue(item)
    const pr = current && snapshots.value.get(current.prKey)?.pr
    if (!pr || !current.code || current.code.snapshot) return null

    const lines = markedFirst(current.references, references => references.find(isAtHead) ?? null)
    if (!lines) return null

    // The lines are in the head, so it doesn't matter where the PR parts from its base by now.
    return { repo: pr.repo, lines, then: current.code, now: { base: current.code.base, head: pr.headOid } }
  })

  watch(
    () => JSON.stringify(compared.value),
    async (_, __, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const current = compared.value
      changed.value = false
      if (!current) return

      const { repo, lines, then, now } = current
      const linesNow = await followLines(repo, lines, then, () => Promise.resolve(now))
      if (!superseded.signal.aborted) changed.value = linesNow.kind === 'changed'
    },
    { immediate: true },
  )

  return { changed: readonly(changed) }
}
