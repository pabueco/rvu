import { prPushes, pushesAfter } from '@core/domain/prPushes'
import {
  latestReviews,
  lookAt,
  startingPointOf,
  suggestedChoice,
  type StartingPoint,
  type StartingPointChoice,
  type StartingPointContext,
} from '@core/domain/startingPoint'
import type { ConvEvent, PullRequest } from '@core/domain/types'
import type { PointWords } from '@core/views/startingPointMenu'
import { useAttempt } from './useAttempt'
import { useWorkspace } from './useWorkspace'
import { services } from './workspace/services'
import { goneHeads } from './workspace/state'

/** Where an option sits in the menu: All changes and Since you looked on top, then a review per reviewer. */
type OptionSection = { section: 'top' } | { section: 'reviews'; review: ConvEvent }

const TOP: OptionSection = { section: 'top' }

export type StartingPointOption = {
  choice: StartingPointChoice
  point: StartingPoint
  /** When the option starts: the PR's creation for All changes. */
  at: string
  /** How many pushes came after `at`. */
  pushes: number
} & OptionSection

/** Where re-reviewing the PR on screen starts, the options to start elsewhere, and recording a look at it. */
export function useStartingPoint() {
  const { currentSnapshot: snapshot, viewer, seenHeads, arrivedAt, prVisit } = useWorkspace()
  const attempt = useAttempt()

  const pushes = computed(() => (snapshot.value ? prPushes(snapshot.value) : []))

  const context = computed<StartingPointContext | null>(() => {
    const s = snapshot.value
    if (!s || !viewer.value) return null

    return { s, viewer: viewer.value, seen: seenHeads.value[s.pr.key] ?? null, pushes: pushes.value }
  })

  const words = computed<PointWords>(() => ({ pushes: pushes.value, viewer: viewer.value?.login ?? '' }))

  const visit = computed(() => (prVisit.value?.prKey === snapshot.value?.pr.key ? prVisit.value : null))

  const choice = computed<StartingPointChoice>(() => visit.value?.choice ?? { kind: 'all' })

  /** Arriving moved the seen heads: the head is new since the viewer last looked, or they never had. */
  const newHead = computed(() => visit.value?.newHead ?? false)

  const chosen = computed<StartingPoint>(
    () => (context.value && startingPointOf(choice.value, context.value)) ?? { kind: 'all' },
  )

  /** GitHub no longer has the chosen head, so there's nothing to compare from (spec §2). */
  const fellBack = computed(() => chosen.value.kind !== 'all' && goneHeads.value.has(chosen.value.head))

  const point = computed<StartingPoint>(() => (fellBack.value ? { kind: 'all' } : chosen.value))

  /** The reference the pill offers, unless its head is gone. */
  const suggestion = computed(() => {
    const ctx = context.value
    if (!ctx) return null

    const suggested = suggestedChoice(ctx, newHead.value)
    if (!suggested) return null

    const suggestedPoint = startingPointOf(suggested, ctx)
    if (!suggestedPoint || suggestedPoint.kind === 'all' || goneHeads.value.has(suggestedPoint.head)) return null

    return { choice: suggested, point: suggestedPoint }
  })

  const options = computed<StartingPointOption[]>(() => {
    const ctx = context.value
    if (!ctx) return []

    const option = (candidate: StartingPointChoice, section: OptionSection): StartingPointOption[] => {
      const candidatePoint = startingPointOf(candidate, ctx)
      if (!candidatePoint) return []

      const at = startOf(candidatePoint, ctx.s.pr)
      return [
        { choice: candidate, point: candidatePoint, at, pushes: pushesAfter(pushes.value, at).length, ...section },
      ]
    }

    // latestReviews leaves out the author, so on your own PR there's no row for you.
    const reviews = latestReviews(ctx.s).flatMap(review =>
      review.actor ? option({ kind: 'review', login: review.actor.login }, { section: 'reviews', review }) : [],
    )

    return [...option({ kind: 'all' }, TOP), ...option({ kind: 'looked' }, TOP), ...reviews]
  })

  function pick(next: StartingPointChoice) {
    const pr = snapshot.value?.pr
    if (!pr) return

    prVisit.value = { prKey: pr.key, newHead: visit.value?.newHead ?? false, choice: next }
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
    if (prVisit.value?.prKey === pr.key) prVisit.value = { ...prVisit.value, newHead: true }
    void attempt(() => services().store.setSeenHeads(pr.key, next))
  }

  return { pushes, words, choice, newHead, point, fellBack, suggestion, options, pick, recordLook }
}

/** When a starting point starts: the PR's creation for All changes. */
const startOf = (point: StartingPoint, pr: PullRequest) => (point.kind === 'all' ? pr.createdAt : point.at)
