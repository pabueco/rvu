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
  logins: string[]
}

const lower = (s: string) => s.toLowerCase()

/**
 * Whom to ask on each PR. The host refuses to ask a PR's author, and asking someone
 * whose request is still open would change nothing, so both are left out.
 */
export function bulkReviewRequests(snapshots: PullSnapshot[], logins: string[]): ReviewPlan[] {
  return snapshots
    .map(snapshot => {
      const asked = new Set(openReviewRequests(snapshot).flatMap(r => (r.kind === 'user' ? [lower(r.login)] : [])))
      const author = snapshot.pr.author && lower(snapshot.pr.author.login)
      return { pr: snapshot.pr, logins: logins.filter(login => lower(login) !== author && !asked.has(lower(login))) }
    })
    .filter(plan => plan.logins.length)
}

export interface LabelPlan {
  pr: PullRequest
  labelIds: string[]
}

/** Which labels to add to each PR: only those it lacks, so a PR that has them all is left out. */
export function bulkLabelAdds(prs: PullRequest[], labelIds: string[]): LabelPlan[] {
  return prs
    .map(pr => ({ pr, labelIds: labelIds.filter(id => !pr.labels.some(label => label.id === id)) }))
    .filter(plan => plan.labelIds.length)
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
