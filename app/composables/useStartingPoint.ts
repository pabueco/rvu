import { prPushes } from '@core/domain/prPushes'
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
import { stackLook, stackLookKey } from '@core/views/stackReferences'
import type { PointWords } from '@core/views/startingPointMenu'
import { useAttempt } from './useAttempt'
import { useWorkspace } from './useWorkspace'
import { services } from './workspace/services'
import { goneHeads } from './workspace/state'
import type { Subject } from './workspace/views'

/** Where an option sits in the menu: All changes and Since you looked on top, then a review per reviewer. */
type OptionSection = { section: 'top' } | { section: 'reviews'; review: ConvEvent }

const TOP: OptionSection = { section: 'top' }

export type StartingPointOption = {
  choice: StartingPointChoice
  point: StartingPoint
  /** When the option starts: the PR's creation for All changes. */
  at: string
} & OptionSection

/** Where re-reviewing the subject on screen starts, the options to start elsewhere, and recording a look at it. */
export function useStartingPoint() {
  const { currentSubject: subject, viewer, seenHeads, arrivedAt, subjectVisit } = useWorkspace()
  const attempt = useAttempt()

  const pushes = computed(() => (subject.value ? prPushes(subject.value.snapshot) : []))

  /** A PR's look, or a stack's latest among its members' (spec §7). */
  function seenOf(current: Subject) {
    if (current.kind !== 'stack') return seenHeads.value[current.key] ?? null

    const memberKeys = current.stack.members.map(m => m.pr.key)
    return stackLook(memberKeys, seenHeads.value)
  }

  /** Where a look is stored: under the PR, or under every member of a stack, so it outlasts any one of them. */
  const lookKeys = (current: Subject) =>
    current.kind === 'stack' ? current.stack.members.map(m => stackLookKey(m.pr.key)) : [current.key]

  /** A review is of one PR, so a stack offers none (spec §7). */
  const offersReviews = computed(() => subject.value?.kind !== 'stack')

  const context = computed<StartingPointContext | null>(() => {
    const current = subject.value
    if (!current || !viewer.value) return null

    return { s: current.snapshot, viewer: viewer.value, seen: seenOf(current), pushes: pushes.value }
  })

  const words = computed<PointWords>(() => ({ pushes: pushes.value, viewer: viewer.value?.login ?? '' }))

  const visit = computed(() => (subjectVisit.value?.key === subject.value?.key ? subjectVisit.value : null))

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

    const suggested = suggestedChoice(ctx, newHead.value, { reviews: offersReviews.value })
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

      return [{ choice: candidate, point: candidatePoint, at: startOf(candidatePoint, ctx.s.pr), ...section }]
    }

    // latestReviews leaves out the author, so on your own PR there's no row for you.
    const reviewed = offersReviews.value ? latestReviews(ctx.s) : []
    const reviews = reviewed.flatMap(review =>
      review.actor ? option({ kind: 'review', login: review.actor.login }, { section: 'reviews', review }) : [],
    )

    return [...option({ kind: 'all' }, TOP), ...option({ kind: 'looked' }, TOP), ...reviews]
  })

  function pick(next: StartingPointChoice) {
    const key = subject.value?.key
    if (!key) return

    subjectVisit.value = { key, newHead: visit.value?.newHead ?? false, choice: next }
  }

  /** Records the head the viewer arrived at: a push synced in before the look stays new (spec §1). */
  function recordLook() {
    const current = subject.value
    const arrived = arrivedAt.value
    if (!current || arrived?.key !== current.key) return

    arrivedAt.value = null
    const seen = seenOf(current)
    const next = lookAt(seen, arrived.head ?? current.snapshot.pr.headOid, arrived.at)
    if (next === seen) return

    // Set at once, so the first render already starts from the shifted pair.
    const keys = lookKeys(current)
    seenHeads.value = { ...seenHeads.value, ...Object.fromEntries(keys.map(key => [key, next])) }
    if (subjectVisit.value?.key === current.key) subjectVisit.value = { ...subjectVisit.value, newHead: true }
    const { store } = services()
    void attempt(() => Promise.all(keys.map(key => store.setSeenHeads(key, next))))
  }

  return { pushes, words, choice, newHead, point, fellBack, suggestion, options, pick, recordLook }
}

/** When a starting point starts: the PR's creation for All changes. */
const startOf = (point: StartingPoint, pr: PullRequest) => (point.kind === 'all' ? pr.createdAt : point.at)
