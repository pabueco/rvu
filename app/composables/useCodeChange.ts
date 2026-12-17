import { computed, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { markedFirst, type CodeLines, type Reference } from '@core/agents/references'
import type { Item } from '@core/agents/reports'
import { prPushes } from '@core/domain/prPushes'
import { repoOfPrKey, type PullSnapshot } from '@core/domain/types'
import { loadRegionChange, savedParentHeads } from '@core/views/threadChanges'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'

interface CodeChange {
  /** Who pushed the head that changed the lines. */
  by: string | null
  head: string
  at: string
}

const isAtHead = (reference: Reference): reference is CodeLines & { kind: 'lines' } =>
  reference.kind === 'lines' && reference.at === 'head'

/**
 * When a push changed an item's code since it was reported, who pushed it: the first lines at the head it points at, the marked ones first.
 * Never for a snapshot of the viewer's folder, where their own changes after it are expected.
 */
export function useCodeChange(item: MaybeRefOrGetter<Item | null>) {
  const changed = shallowRef<CodeChange | null>(null)
  const { snapshots } = useWorkspace()

  const source = computed(() => {
    const current = toValue(item)
    const snapshot = current && snapshots.value.get(current.prKey)
    if (!snapshot || !current.code || current.code.snapshot) return null

    const lines = markedFirst(current.references, references => references.find(isAtHead) ?? null)
    return lines ? { snapshot, lines, from: { head: current.code.head, at: current.at } } : null
  })

  /** Changes with what is compared. The PR's head is in it because a push can change the lines again. */
  const sourceKey = computed(() => {
    if (!source.value) return null
    const { snapshot, lines, from } = source.value
    return JSON.stringify([snapshot.pr.key, snapshot.pr.headOid, lines, from])
  })

  watch(
    sourceKey,
    async (_, __, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const current = source.value
      changed.value = null
      if (!current) return

      const { snapshot, lines, from } = current
      const repo = repoOfPrKey(snapshot.pr.key)
      const verdict = await loadRegionChange(snapshot, lines.path, lines, from, historyOf(repo), ref =>
        savedParentHeads(snapshots.value.values(), repo, ref),
      )
      if (superseded.signal.aborted || verdict?.kind !== 'changed') return

      changed.value = headPush(snapshot)
    },
    { immediate: true },
  )

  return { changed: readonly(changed) }
}

/**
 * The push that made the current head. Not the pushes after the item: a push can land while the run goes on, before
 * the agent reports. Without push data, who pushed is unknown.
 */
function headPush(snapshot: PullSnapshot): CodeChange {
  const { headOid, updatedAt } = snapshot.pr
  const push = prPushes(snapshot).findLast(push => push.after === headOid)
  return push ? { by: push.actor, head: push.after, at: push.at } : { by: null, head: headOid, at: updatedAt }
}
