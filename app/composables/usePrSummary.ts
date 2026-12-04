import { computed, shallowReadonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { seenState } from '@core/domain/fileSeen'
import type { PrPush } from '@core/domain/prPushes'
import { sincePush, type SinceHead } from '@core/domain/startingPoint'
import type { PullSnapshot } from '@core/domain/types'
import { loadChangesSince, type ChangesSinceResult } from '@core/views/changesSince'
import { MENU_PUSHES, type ChangesState } from '@core/views/summaryCard'
import { branchHead } from '@core/views/threadChanges'
import { nowIso } from '~/lib/time'
import { seenContext } from './prFiles/load'
import { usePrFiles } from './usePrFiles'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'
import { compareOf } from './workspace/compares'
import { goneHeads } from './workspace/state'

/** What changed between two heads of a PR, through the session's compare cache. */
function changesBetween(snapshot: PullSnapshot, from: SinceHead, to: SinceHead, pushes: PrPush[]) {
  const { snapshots, threads } = useWorkspace()
  const { repo, key } = snapshot.pr

  return loadChangesSince({
    s: snapshot,
    threads: threads.value.filter(view => view.pr.key === key),
    from,
    to,
    pushes,
    compare: (base, head) => compareOf(repo, base, head),
    headOf: (ref, at) => branchHead(snapshots.value.values(), repo, ref, at),
  })
}

/** What changed since the starting point on the PR on screen. Reloads when the PR, its head or the point changes. Null on All changes. */
export function usePrSummary() {
  const { currentPr, currentSnapshot: snapshot, currentCountedThreads: counted } = useWorkspace()
  const { point, pushes } = useStartingPoint()
  const prFiles = usePrFiles()
  const changes = shallowRef<ChangesState | null>(null)

  /**
   * What's compared: a new PR, head or starting point shows the loading line until it's in.
   * Two starting points on one head can still differ in which pushes they cover.
   */
  const comparing = computed(() => {
    const s = snapshot.value
    const from = point.value
    if (!s || from.kind === 'all') return null

    return `${s.pr.key}@${s.pr.headOid}@${from.kind}:${from.head}@${from.at}`
  })

  // A reply moves its thread's side, and push activity arriving after the PR opens tells restacks
  // apart better. Both change the answer, not what's compared, so the last answer stays until the new one.
  const answerInputs = computed(() => {
    const messages = counted.value.map(view => `${view.thread.key}:${view.lastMessage?.id ?? ''}`)
    return `${snapshot.value?.pushActivityHead ?? ''}|${messages.join()}`
  })

  watch(
    [comparing, answerInputs],
    async ([key], [previousKey], onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const s = snapshot.value
      const from = point.value
      if (!key || !s || from.kind === 'all') {
        changes.value = null
        return
      }

      if (key !== previousKey) changes.value = { kind: 'loading' }
      const to = { head: s.pr.headOid, at: nowIso() }
      const loaded = await changesBetween(s, from, to, pushes.value)
      if (superseded.signal.aborted) return

      changes.value = loaded
      // The point then turns to All changes, which runs this again.
      if (loaded.kind === 'gone') goneHeads.value = new Set([...goneHeads.value, from.head])
    },
    { immediate: true },
  )

  // Seen marks come from the Files tab's own state, so marking a file seen there counts here at once.
  watch(
    () => currentPr.value && `${currentPr.value.key}@${currentPr.value.headOid}`,
    key => {
      if (key) prFiles.ensureRemoteLoaded()
    },
    { immediate: true },
  )

  const seenPaths = computed<ReadonlySet<string>>(() => {
    const pr = currentPr.value
    const files = prFiles.state.value
    if (!pr || files?.prKey !== pr.key || files.headOid !== pr.headOid) return new Set()
    if (files.remote.status !== 'ready') return new Set()

    const seen = files.remote.value.filter(file => seenState(file, seenContext.value) === 'seen')
    return new Set(seen.map(file => file.path))
  })

  return { changes: shallowReadonly(changes), seenPaths }
}

/** Each push's own changes, loaded once `enabled` turns on, for the newest MENU_PUSHES pushes. Keyed by push. */
export function usePushChanges(pushes: MaybeRefOrGetter<PrPush[]>, enabled: MaybeRefOrGetter<boolean>) {
  const { currentSnapshot: snapshot } = useWorkspace()
  const results = shallowRef(new Map<string, ChangesSinceResult>())
  const listed = computed(() =>
    toValue(pushes)
      .filter(push => push.before !== null)
      .slice(-MENU_PUSHES),
  )
  const listedKey = computed(() => snapshot.value && `${snapshot.value.pr.key}@${listed.value.map(p => p.key).join()}`)

  // Closing the menu keeps what loaded, so opening it again shows it at once. A compare
  // that failed may have only timed out, so opening it again asks for that push again.
  let loadedFor: string | null = null

  watch(
    () => toValue(enabled) && listedKey.value,
    key => {
      const s = snapshot.value
      if (!key || !s) return

      const again = key === loadedFor
      const toLoad = again ? listed.value.filter(push => results.value.get(push.key)?.kind === 'failed') : listed.value
      if (again && toLoad.length === 0) return

      loadedFor = key

      // A push asked for again shows as loading until it's in.
      const kept = again ? new Map(results.value) : new Map<string, ChangesSinceResult>()
      for (const push of toLoad) kept.delete(push.key)
      results.value = kept

      const all = toValue(pushes)

      for (const push of toLoad) {
        const from = sincePush(push.key, all)
        if (!from) continue

        void changesBetween(s, from, { head: push.after, at: push.at }, all).then(result => {
          if (loadedFor === key) results.value = new Map(results.value).set(push.key, result)
        })
      }
    },
    { immediate: true },
  )

  return shallowReadonly(results)
}
