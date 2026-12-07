import {
  computed,
  effectScope,
  shallowReadonly,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type EffectScope,
  type MaybeRefOrGetter,
} from 'vue'
import { seenState } from '@core/domain/fileSeen'
import type { PrPush } from '@core/domain/prPushes'
import { sincePush, type SinceHead } from '@core/domain/startingPoint'
import type { PullSnapshot } from '@core/domain/types'
import { followedThreads, loadChangesSince, type ChangesSinceResult, type ChangesState } from '@core/views/changesSince'
import { MENU_PUSHES } from '@core/views/startingPointMenu'
import { savedParentHeads } from '@core/views/threadChanges'
import { nowIso } from '~/lib/time'
import { seenContext } from './prFiles/load'
import { usePrFiles } from './usePrFiles'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { goneHeads } from './workspace/state'

/** What changed between two heads of a PR, read from the repo's checkout. A compare that throws failed, with its message. */
async function changesBetween(
  snapshot: PullSnapshot,
  from: SinceHead,
  to: SinceHead,
  pushes: PrPush[],
): Promise<ChangesSinceResult> {
  const { snapshots, threads, viewer } = useWorkspace()
  const { repo, key } = snapshot.pr

  try {
    return await loadChangesSince({
      s: snapshot,
      threads: threads.value.filter(view => view.pr.key === key),
      viewer: viewer.value?.login ?? '',
      from,
      to,
      pushes,
      history: historyOf(repo),
      parentHeads: ref => savedParentHeads(snapshots.value.values(), repo, ref),
    })
  } catch (error) {
    // Otherwise the card, the status line and the diff would say "Comparing…" for good.
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
}

interface Shared {
  scope: EffectScope
  /** What's compared, or null when nothing is. */
  comparing: ComputedRef<string | null>
  seenPaths: ComputedRef<ReadonlySet<string>>
}

/** Started by the first `usePrSummary()`, and kept for the app's life, as the summary outlives whatever first showed it. */
const shared = shallowRef<Shared | null>(null)
/** The last answer, and what it answered. */
const answer = shallowRef<{ key: string; changes: ChangesState } | null>(null)

// One object, so a check that's still loading doesn't read as a new value.
const LOADING: ChangesState = { kind: 'loading' }

/** What changed since the starting point on the PR on screen. One answer for the card, the Files tab and the file tree. */
export const summaryChanges = computed<ChangesState | null>(() => {
  const key = shared.value?.comparing.value
  if (!key) return null

  const last = answer.value
  return last?.key === key ? last.changes : LOADING
})

const NONE_SEEN: ReadonlySet<string> = new Set()

/** The paths marked seen on the PR on screen, while something shows the summary. */
export const summarySeenPaths = computed(() => shared.value?.seenPaths.value ?? NONE_SEEN)

/**
 * For whatever shows the summary: the card and the Files tab. Showing it after arriving at
 * the PR is looking at it (spec §1), so this records the look first.
 */
export function usePrSummary() {
  const { currentPr, arrivedAt } = useWorkspace()
  const { recordLook } = useStartingPoint()

  // Only navigating to the PR counts as looking. A sync while it's shown leaves `arrivedAt` alone,
  // and `recordLook` clears it, so this runs once per arrival, whichever of the card and the
  // Files tab shows first. The shared compare runs after it, so it starts from the shifted pair.
  watch(
    () => Boolean(currentPr.value && arrivedAt.value?.prKey === currentPr.value.key),
    arrived => {
      if (arrived) recordLook()
    },
    { immediate: true },
  )

  shared.value ??= startShared()
  return { changes: summaryChanges }
}

/** Forgets the answer and stops comparing, so the next `usePrSummary()` starts over. For stories. */
export function resetPrSummary() {
  shared.value?.scope.stop()
  shared.value = null
  answer.value = null
}

function startShared(): Shared {
  const scope = effectScope(true)
  const started = scope.run(() => ({ comparing: compareOnScreen(), seenPaths: seenPathsOnScreen() }))
  if (!started) throw new Error('The summary’s scope stopped before it started.')

  return { scope, ...started }
}

/** Compares the PR on screen whenever it, its head or the point changes, and keeps the answer. */
function compareOnScreen() {
  const { selection, currentSnapshot: snapshot, currentPrThreads: prThreads, viewer } = useWorkspace()
  const { point, pushes } = useStartingPoint()

  /**
   * What's compared: a new PR, head or starting point shows the loading line until it's in.
   * Two starting points on one head can still differ in which pushes they cover. Only a PR's
   * own page counts: the summary is worked out when a PR is opened, not for a thread read elsewhere.
   */
  const comparing = computed(() => {
    const s = snapshot.value
    const from = point.value
    if (selection.value.kind !== 'pr' || !s || from.kind === 'all') return null

    return `${s.pr.key}@${s.pr.headOid}@${from.kind}:${from.head}@${from.at}`
  })

  // A reply moves its thread's side, and push activity arriving after the PR opens tells restacks
  // apart better. Both change the answer, not what's compared, so the last answer stays until the new one.
  const answerInputs = computed(() => {
    const messages = followedThreads(prThreads.value, viewer.value?.login ?? '').map(
      view => `${view.thread.key}:${view.lastMessage?.id ?? ''}`,
    )
    return `${snapshot.value?.pushActivityHead ?? ''}|${messages.join()}`
  })

  // After rendering, so after the callers' arrival looks. Watches that run before rendering go in the
  // order of the components that set them up, and the Files tab can come after the card that started this.
  watch(
    [comparing, answerInputs],
    async ([key], _previous, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const s = snapshot.value
      const from = point.value
      if (!key || !s || from.kind === 'all') return

      const to = { head: s.pr.headOid, at: nowIso() }
      const loaded = await changesBetween(s, from, to, pushes.value)
      if (superseded.signal.aborted) return

      answer.value = { key, changes: loaded }
      // The point then turns to All changes, which runs this again.
      if (loaded.kind === 'gone') goneHeads.value = new Set([...goneHeads.value, from.head])
    },
    { immediate: true, flush: 'post' },
  )

  return comparing
}

/** The paths marked seen on the PR on screen, read from the Files tab's own state, so marking a file seen there counts here at once. */
function seenPathsOnScreen() {
  const { selection, currentPr } = useWorkspace()
  const prFiles = usePrFiles()

  watch(
    () => selection.value.kind === 'pr' && currentPr.value && `${currentPr.value.key}@${currentPr.value.headOid}`,
    key => {
      if (key) prFiles.ensureRemoteLoaded()
    },
    { immediate: true },
  )

  return computed<ReadonlySet<string>>(() => {
    const pr = currentPr.value
    const files = prFiles.state.value
    if (!pr || files?.prKey !== pr.key || files.headOid !== pr.headOid) return new Set()
    if (files.remote.status !== 'ready') return new Set()

    const seen = files.remote.value.filter(file => seenState(file, seenContext.value) === 'seen')
    return new Set(seen.map(file => file.path))
  })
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
