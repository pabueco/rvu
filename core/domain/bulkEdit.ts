import { prStateChanges, type PrStateChange } from './prStatus'
import { openReviewRequests } from './reviewers'
import { isAuthor } from './roles'
import type { PullRequest, PullSnapshot, Viewer } from './types'

/** The states PRs can be moved to together. Closing is left to one PR at a time. */
export type BulkPrState = 'open' | 'draft'

export interface StatePlan {
  pr: PullRequest
  changes: PrStateChange[]
}

/**
 * The steps to move each PR to the state. Only its author changes a PR's state, as in
 * its header, so others' PRs are left out and counted. Nobody changes a merged PR's.
 */
export function bulkStateChanges(
  prs: PullRequest[],
  target: BulkPrState,
  viewer: Pick<Viewer, 'login'>,
): { plans: StatePlan[]; notYours: number } {
  const mine = prs.filter(pr => isAuthor(pr, viewer))
  const plans = mine
    .filter(pr => !pr.merged)
    .map(pr => ({ pr, changes: prStateChanges(pr, target) }))
    .filter(plan => plan.changes.length)
  return { plans, notYours: prs.length - mine.length }
}

export interface ReviewPlan {
  pr: PullRequest
  added: string[]
  removed: string[]
}

const lower = (s: string) => s.toLowerCase()

/**
 * Whom to ask and whose request to take back on each PR. The host refuses to ask a PR's
 * author, and asking someone whose request is still open would change nothing, so both
 * are left out. Only a request that's still open can be taken back.
 */
export function bulkReviewerChanges(snapshots: PullSnapshot[], added: string[], removed: string[]): ReviewPlan[] {
  return snapshots
    .map(snapshot => {
      const asked = new Set(openReviewRequests(snapshot).flatMap(r => (r.kind === 'user' ? [lower(r.login)] : [])))
      const author = snapshot.pr.author && lower(snapshot.pr.author.login)
      return {
        pr: snapshot.pr,
        added: added.filter(login => lower(login) !== author && !asked.has(lower(login))),
        removed: removed.filter(login => asked.has(lower(login))),
      }
    })
    .filter(plan => plan.added.length || plan.removed.length)
}

export interface LabelPlan {
  pr: PullRequest
  added: string[]
  removed: string[]
}

/** What to add to and take off each PR: only labels it lacks, and only ones it has. PRs with nothing to do are left out. */
export function bulkLabelChanges(prs: PullRequest[], added: string[], removed: string[]): LabelPlan[] {
  return prs
    .map(pr => {
      const has = (id: string) => pr.labels.some(label => label.id === id)
      return { pr, added: added.filter(id => !has(id)), removed: removed.filter(has) }
    })
    .filter(plan => plan.added.length || plan.removed.length)
}

/** What a set of PRs carries: each value on any of them, and how many have the ones not on all. */
export interface SelectionTally {
  /** In the order first seen. */
  any: string[]
  /** For each value on some PRs but not all, how many have it. */
  partly: Record<string, number>
  total: number
}

/** Tallies the values each PR has, such as its label ids. */
export function selectionTally(perPr: string[][]): SelectionTally {
  const counts = new Map<string, number>()
  for (const values of perPr) {
    for (const value of new Set(values)) counts.set(value, (counts.get(value) ?? 0) + 1)
  }

  const total = perPr.length
  const partly: Record<string, number> = {}
  for (const [value, count] of counts) {
    if (count < total) partly[value] = count
  }
  return { any: [...counts.keys()], partly, total }
}

/**
 * The keys from one to the other, both included, in the list's order either way. Without
 * `from` in the list, such as a row since hidden, it's only `to`.
 */
export function keysBetween(keys: string[], from: string, to: string): string[] {
  const start = keys.indexOf(from)
  const end = keys.indexOf(to)
  if (start < 0 || end < 0) return [to]
  return keys.slice(Math.min(start, end), Math.max(start, end) + 1)
}

/** Who to ask and whose request to take back, to go from the current reviewers to the chosen ones. */
export function reviewerChanges(current: string[], chosen: string[]): { added: string[]; removed: string[] } {
  const has = (list: string[], login: string) => list.some(other => lower(other) === lower(login))
  return {
    added: chosen.filter(login => !has(current, login)),
    removed: current.filter(login => !has(chosen, login)),
  }
}

/** What to add and take off to go from the labels set when the picker opened to the ones picked. By id. */
export function labelChanges(before: string[], after: string[]): { added: string[]; removed: string[] } {
  return {
    added: after.filter(id => !before.includes(id)),
    removed: before.filter(id => !after.includes(id)),
  }
}
