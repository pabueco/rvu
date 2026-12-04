import { prPushes, pushesAfter } from '@core/domain/prPushes'
import { isAuthor } from '@core/domain/roles'
import {
  defaultChoice,
  latestReview,
  lookAt,
  startingPointOf,
  type StartingPoint,
  type StartingPointChoice,
  type StartingPointContext,
} from '@core/domain/startingPoint'
import type { PullRequest } from '@core/domain/types'
import { useAttempt } from './useAttempt'
import { useWorkspace } from './useWorkspace'
import { services } from './workspace/services'
import { goneHeads, startingPointPicks } from './workspace/state'

export interface StartingPointOption {
  choice: StartingPointChoice
  point: StartingPoint
  /** When the option starts: the PR's creation for All changes. */
  at: string
  /** How many pushes came after `at`. */
  pushes: number
}

/** Where re-reviewing the PR on screen starts, the options to start elsewhere, and recording a look at it. */
export function useStartingPoint() {
  const { currentPr, snapshots, viewer, seenHeads, arrivedAt } = useWorkspace()
  const attempt = useAttempt()

  const snapshot = computed(() => (currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null))
  const pushes = computed(() => (snapshot.value ? prPushes(snapshot.value) : []))

  const context = computed<StartingPointContext | null>(() => {
    const s = snapshot.value
    if (!s || !viewer.value) return null

    return { s, viewer: viewer.value, seen: seenHeads.value[s.pr.key] ?? null, pushes: pushes.value }
  })

  // A comment on your own PR isn't a review of it.
  const review = computed(() => {
    const ctx = context.value
    if (!ctx || isAuthor(ctx.s.pr, ctx.viewer)) return null

    return latestReview(ctx.s, ctx.viewer)
  })

  const choice = computed<StartingPointChoice>(() => {
    const ctx = context.value
    if (!ctx) return { kind: 'all' }

    const picked = startingPointPicks.value[ctx.s.pr.key]
    if (picked?.head === ctx.s.pr.headOid) return picked.choice

    return defaultChoice(ctx)
  })

  const chosen = computed<StartingPoint>(
    () => (context.value && startingPointOf(choice.value, context.value)) ?? { kind: 'all' },
  )

  /** GitHub no longer has the chosen head, so there's nothing to compare from (spec §2). */
  const fellBack = computed(() => chosen.value.kind !== 'all' && goneHeads.value.has(chosen.value.head))

  const point = computed<StartingPoint>(() => (fellBack.value ? { kind: 'all' } : chosen.value))

  const options = computed<StartingPointOption[]>(() => {
    const ctx = context.value
    if (!ctx) return []

    const candidates: StartingPointChoice[] = [{ kind: 'all' }]
    if (review.value) candidates.push({ kind: 'review' })
    candidates.push({ kind: 'looked' })

    return candidates.flatMap(candidate => {
      const candidatePoint = startingPointOf(candidate, ctx)
      if (!candidatePoint) return []

      const at = startOf(candidatePoint, ctx.s.pr)
      return [{ choice: candidate, point: candidatePoint, at, pushes: pushesAfter(pushes.value, at).length }]
    })
  })

  /** How many pushes the current point covers, counted as each option counts its own. */
  const pointPushes = computed(() => {
    const pr = snapshot.value?.pr
    return pr ? pushesAfter(pushes.value, startOf(point.value, pr)).length : 0
  })

  function pick(next: StartingPointChoice) {
    const pr = snapshot.value?.pr
    if (!pr) return

    startingPointPicks.value = { ...startingPointPicks.value, [pr.key]: { choice: next, head: pr.headOid } }
  }

  /** Records the head the viewer arrived at: a push synced in before the look stays new (spec §1). */
  function recordLook() {
    const pr = snapshot.value?.pr
    const arrived = arrivedAt.value
    if (!pr || arrived?.prKey !== pr.key) return

    arrivedAt.value = null
    const seen = seenHeads.value[pr.key] ?? null
    const next = lookAt(seen, arrived.head ?? pr.headOid, arrived.at)
    if (next === seen) return

    // Set at once, so the first render already starts from the shifted pair.
    seenHeads.value = { ...seenHeads.value, [pr.key]: next }
    void attempt(() => services().store.setSeenHeads(pr.key, next))
  }

  return { pushes, review, choice, point, pointPushes, fellBack, options, pick, recordLook }
}

/** When a starting point starts: the PR's creation for All changes. */
const startOf = (point: StartingPoint, pr: PullRequest) => (point.kind === 'all' ? pr.createdAt : point.at)
