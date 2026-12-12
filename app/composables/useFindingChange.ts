import { computed, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { Finding } from '@core/agents/findings'
import { prPushes } from '@core/domain/prPushes'
import { repoOfPrKey, type PullSnapshot } from '@core/domain/types'
import { loadRegionChange, savedParentHeads } from '@core/views/threadChanges'
import { historyOf } from './workspace/history'

interface RegionChange {
  /** Who pushed the head that changed the lines. */
  by: string | null
  head: string
  at: string
}

/**
 * When a push since the review changed the finding's first region, who pushed it. Only for a region at the
 * head and a review that isn't the user's own, since the user's own changes after it are expected.
 */
export function useFindingChange(finding: MaybeRefOrGetter<Finding | null>) {
  const changed = shallowRef<RegionChange | null>(null)
  const { snapshots } = useWorkspace()

  const source = computed(() => {
    const current = toValue(finding)
    const snapshot = current && snapshots.value.get(current.prKey)
    const region = current?.regions[0]
    if (!current || !snapshot || region?.at !== 'head' || current.found.own) return null

    return { finding: current, snapshot, region }
  })

  // The head is in the key because a push can change the region again.
  watch(
    () =>
      source.value && `${source.value.finding.prKey}/${source.value.finding.key}@${source.value.snapshot.pr.headOid}`,
    async (_, __, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const current = source.value
      changed.value = null
      if (!current) return

      const { found } = current.finding
      const repo = repoOfPrKey(current.finding.prKey)
      const verdict = await loadRegionChange(
        current.snapshot,
        current.region.path,
        current.region,
        { head: found.head, at: found.at },
        historyOf(repo),
        ref => savedParentHeads(snapshots.value.values(), repo, ref),
      )
      if (superseded.signal.aborted || verdict?.kind !== 'changed') return

      changed.value = headPush(current.snapshot)
    },
    { immediate: true },
  )

  return { changed: readonly(changed) }
}

/**
 * The push that made the current head. Not the pushes after the finding: a push can land while the review
 * runs, before the agent reports. Without push data, who pushed is unknown.
 */
function headPush(snapshot: PullSnapshot): RegionChange {
  const { headOid, updatedAt } = snapshot.pr
  const push = prPushes(snapshot).findLast(push => push.after === headOid)
  return push ? { by: push.actor, head: push.after, at: push.at } : { by: null, head: headOid, at: updatedAt }
}
