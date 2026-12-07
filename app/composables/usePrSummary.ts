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
import { prPushes, type PrPush } from '@core/domain/prPushes'
import type { SinceHead, StartingPoint } from '@core/domain/startingPoint'
import type { PullSnapshot } from '@core/domain/types'
import { followedThreads, loadChangesSince, type ChangesSinceResult, type ChangesState } from '@core/views/changesSince'
import type { MenuCompare } from '@core/views/startingPointMenu'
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
    // Otherwise the picker, the status line and the diff would say "Comparing…" for good.
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
}

interface Shared {
  scope: EffectScope
  /** What the picked point compares, or null on All changes. */
  picked: ComputedRef<string | null>
  /** What the suggestion compares while the PR shows All changes, or null. */
  suggested: ComputedRef<string | null>
  seenPaths: ComputedRef<ReadonlySet<string>>
}

/** Started by the first `usePrSummary()`, and kept for the app's life, as the summary outlives whatever first showed it. */
const shared = shallowRef<Shared | null>(null)

/** An answer, and the inputs it was worked out from. */
interface Answer {
  inputs: string
  changes: ChangesState
}

/** The answers for the PR and head on screen, by what they compared. */
const answers = shallowRef(new Map<string, Answer>())

// One object, so a check that's still loading doesn't read as a new value.
const LOADING: ChangesState = { kind: 'loading' }

function forget(key: string) {
  const kept = new Map(answers.value)
  kept.delete(key)
  answers.value = kept
}

const answerFor = (key: string | null | undefined): ChangesState | null =>
  key ? (answers.value.get(key)?.changes ?? LOADING) : null

/** What changed since the picked starting point on the PR on screen. Null on All changes. One answer for every tab and the file tree. */
export const summaryChanges = computed(() => answerFor(shared.value?.picked.value))

/** The suggestion's comparison, while the PR shows All changes. Null without a suggestion. */
export const suggestionChanges = computed(() => answerFor(shared.value?.suggested.value))

const NONE_SEEN: ReadonlySet<string> = new Set()

/** The paths marked seen on the PR on screen, while something shows the summary. */
export const summarySeenPaths = computed(() => shared.value?.seenPaths.value ?? NONE_SEEN)

/**
 * For whatever shows the summary: the tab row and the Files tab. Showing it after arriving at
 * the PR is looking at it (spec §1), so this records the look first.
 */
export function usePrSummary() {
  const { currentPr, arrivedAt } = useWorkspace()
  const { recordLook } = useStartingPoint()

  // Only navigating to the PR counts as looking. A sync while it's shown leaves `arrivedAt` alone,
  // and `recordLook` clears it, so this runs once per arrival, whichever of the tab row and the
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
  answers.value = new Map()
}

function startShared(): Shared {
  const scope = effectScope(true)
  const started = scope.run(() => ({ ...compareOnScreen(), seenPaths: seenPathsOnScreen() }))
  if (!started) throw new Error('The summary’s scope stopped before it started.')

  return { scope, ...started }
}

/**
 * Compares the PR on screen from the picked point, or on All changes from the suggestion's, so
 * taking the pill shows its answer at once (spec §2). Keeps each answer until the PR or head changes.
 */
function compareOnScreen() {
  const { selection, currentSnapshot: snapshot, currentPrThreads: prThreads, viewer } = useWorkspace()
  const { point, suggestion, pushes } = useStartingPoint()

  const onScreen = computed(() => snapshot.value && `${snapshot.value.pr.key}@${snapshot.value.pr.headOid}`)

  /**
   * Two starting points on one head can still differ in which pushes they cover. Only a PR's own
   * page counts: the summary is worked out when a PR is opened, not for a thread read elsewhere.
   */
  const keyOf = (from: StartingPoint | undefined) =>
    selection.value.kind === 'pr' && onScreen.value && from && from.kind !== 'all'
      ? `${onScreen.value}@${from.kind}:${from.head}@${from.at}`
      : null

  const picked = computed(() => keyOf(point.value))
  const suggested = computed(() => (point.value.kind === 'all' ? keyOf(suggestion.value?.point) : null))

  // A reply moves its thread's side, and push activity arriving after the PR opens tells restacks
  // apart better. Both change the answer, not what's compared, so the last answer stays until the new one.
  const answerInputs = computed(() => {
    const messages = followedThreads(prThreads.value, viewer.value?.login ?? '').map(
      view => `${view.thread.key}:${view.lastMessage?.id ?? ''}`,
    )
    return `${snapshot.value?.pushActivityHead ?? ''}|${messages.join()}`
  })

  watch(onScreen, () => {
    answers.value = new Map()
  })

  // A failed compare may have only been offline, so picking it compares again, loading until then.
  watch(
    picked,
    key => {
      if (key && answers.value.get(key)?.changes.kind === 'failed') forget(key)
    },
    { flush: 'sync' },
  )

  /** What's being compared, so a compare superseded by another, or by leaving, is dropped when it's in. */
  let running: { key: string; inputs: string } | null = null

  // After rendering, so after the callers' arrival looks. Watches that run before rendering go in the
  // order of the components that set them up, and the Files tab can come after the tab row that started this.
  // Picking the suggestion keeps the key but runs this, so a failed answer is asked again.
  watch(
    [picked, suggested, answerInputs],
    async ([pickedKey, suggestedKey, inputs]) => {
      const key = pickedKey ?? suggestedKey
      if (running && (running.key !== key || running.inputs !== inputs)) running = null

      const s = snapshot.value
      const from = point.value.kind === 'all' ? suggestion.value?.point : point.value
      if (!key || !s || !from) return

      // Picking the suggestion, or going back to All changes, finds its answer here.
      const stored = answers.value.get(key)
      if (stored?.inputs === inputs && stored.changes.kind !== 'failed') return
      // Still comparing the same: picking the suggestion while it loads waits for that answer.
      if (running) return

      const run = { key, inputs }
      running = run
      const to = { head: s.pr.headOid, at: nowIso() }
      const loaded = await changesBetween(s, from, to, pushes.value)
      if (running !== run) return

      running = null
      answers.value = new Map(answers.value).set(key, { inputs, changes: loaded })
      // The point then turns to All changes, or the suggestion goes, which runs this again.
      if (loaded.kind === 'gone') goneHeads.value = new Set([...goneHeads.value, from.head])
    },
    { immediate: true, flush: 'post' },
  )

  return { picked, suggested }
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

/**
 * What changed for each of the menu's rows, loaded once `enabled` turns on: a push's own changes,
 * or what changed since a review. Keyed as the compares are.
 */
export function useMenuChanges(compares: MaybeRefOrGetter<MenuCompare[]>, enabled: MaybeRefOrGetter<boolean>) {
  const { currentSnapshot: snapshot } = useWorkspace()
  const results = shallowRef(new Map<string, ChangesSinceResult>())
  // Only what's compared, not when, so the time a compare ends at doesn't ask again.
  const comparesKey = computed(() => {
    const pr = snapshot.value?.pr
    if (!pr) return null

    const compared = toValue(compares).map(({ key, from, to }) => `${key}:${from.head}..${to.head}`)
    return `${pr.key}@${compared.join()}`
  })

  // Closing the menu keeps what loaded, so opening it again shows it at once. A compare
  // that failed may have only timed out, so opening it again asks for that row again.
  let loadedFor: string | null = null

  watch(
    () => toValue(enabled) && comparesKey.value,
    key => {
      const s = snapshot.value
      if (!key || !s) return

      const again = key === loadedFor
      const all = toValue(compares)
      const toLoad = again ? all.filter(compare => results.value.get(compare.key)?.kind === 'failed') : all
      if (again && toLoad.length === 0) return

      loadedFor = key

      // A row asked for again shows as loading until it's in.
      const kept = again ? new Map(results.value) : new Map<string, ChangesSinceResult>()
      for (const compare of toLoad) kept.delete(compare.key)
      results.value = kept

      const pushes = prPushes(s)

      for (const { key: compareKey, from, to } of toLoad) {
        void changesBetween(s, from, to, pushes).then(result => {
          if (loadedFor === key) results.value = new Map(results.value).set(compareKey, result)
        })
      }
    },
    { immediate: true },
  )

  return shallowReadonly(results)
}
