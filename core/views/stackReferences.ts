// A stack read as one PR, so the re-review picker can compare it as it compares a PR.
import type { SeenHeads } from '../domain/startingPoint'
import type { ConvEvent, PullSnapshot } from '../domain/types'

/** The key a stack's look is stored under, once per member PR. */
export const stackLookKey = (prKey: string) => `stack:${prKey}`

/**
 * The latest look among the members' `stack:` looks. Every member holds the look, so it's still
 * there once the bottom PR merged or a PR joined on top.
 */
export function stackLook(memberKeys: string[], seenHeads: Readonly<Record<string, SeenHeads>>): SeenHeads | null {
  let latest: SeenHeads | null = null

  for (const key of memberKeys) {
    const seen = seenHeads[stackLookKey(key)]
    if (seen && (!latest || seen.last.at > latest.last.at)) latest = seen
  }

  return latest
}

/** Pushes move the head, so only the top's count. Comments and reviews were written on any member. */
const isPush = (event: ConvEvent) => event.kind === 'push' || event.kind === 'force_push'
const isMessage = (event: ConvEvent) => event.kind === 'comment' || event.kind === 'review'

/**
 * The stack compared as one PR: the base from the main line's bottom, the head and pushes from its top,
 * and the threads, comments and reviews of every member, side branches included.
 * `members` are in `StackView.members`' order, which starts at the main line's top and ends at its
 * bottom, with side branches in between. Never selected or acted on, so it carries nothing else,
 * such as a pending review.
 */
export function stackComparison(members: PullSnapshot[]): PullSnapshot {
  const top = members[0]
  const bottom = members.at(-1)
  if (!top || !bottom) throw new Error('A stack has at least one PR.')

  const { baseOid, baseRef, createdAt } = bottom.pr
  return {
    // Its stats would be the top's alone.
    pr: { ...top.pr, baseOid, baseRef, createdAt, stats: null },
    threads: members.flatMap(member => member.threads),
    events: [...top.events.filter(isPush), ...members.flatMap(member => member.events.filter(isMessage))],
    detailUpdatedAt: top.detailUpdatedAt,
    pushActivity: top.pushActivity,
    pushActivityHead: top.pushActivityHead,
    baseChanges: bottom.baseChanges,
  }
}
