import { prState } from './prStatus'
import { owesVerdict, reviewers, type Reviewer } from './reviewers'
import { isAuthor } from './roles'
import { detectStacks } from './stacks'
import type { PullSnapshot, Viewer } from './types'

/** How far the author's approved PR is from merging. */
export type ApprovalStage = 'ready' | 'checks_running' | 'checks_waiting' | 'checks_failing' | 'conflicts'

const OBSTACLES: Record<Exclude<ApprovalStage, 'ready'>, string> = {
  checks_running: 'checks running',
  checks_waiting: 'checks waiting',
  checks_failing: 'checks failing',
  conflicts: 'conflicts',
}

/** Where an approved PR stands. */
export const approvalLabel = (stage: ApprovalStage) =>
  stage === 'ready' ? 'Ready to merge' : `Approved · ${OBSTACLES[stage]}`

/** That it was approved, as the news a card is about, with what's still in the way. */
export function approvalNewsLabel({ by, stage }: Pick<PrApproval, 'by' | 'stage'>): string {
  const approved = by ? `${by} approved` : 'Approved'
  return stage === 'ready' ? approved : `${approved} · ${OBSTACLES[stage]}`
}

export interface ApprovalRules {
  /** Bots whose reviews count like a person's. */
  reviewBots: string[]
  /** Everyone who reviewed or was asked has to approve, not just as many as the host wants. */
  requireAllApprovals: boolean
}

export const DEFAULT_APPROVAL_RULES: ApprovalRules = { reviewBots: [], requireAllApprovals: true }

/**
 * Whether a PR counts as approved, and if so, what still stands between it and
 * merging. Null unless approved. Without `requireAll`, the host's decision is
 * enough, or any approval where the host doesn't require one.
 */
export function approvalStage(
  s: Pick<PullSnapshot, 'pr'>,
  people: Reviewer[],
  requireAll: boolean,
): ApprovalStage | null {
  if (people.some(r => r.state === 'changes_requested')) return null
  const decision = s.pr.signals?.reviewDecision ?? null
  const approved = decision === 'approved' || (decision === null && people.some(r => r.state === 'approved'))
  if (!approved || (requireAll && people.some(owesVerdict))) return null

  if (s.pr.signals?.mergeable === 'conflicting') return 'conflicts'
  const checks = s.pr.signals?.checks?.state
  if (checks === 'failure' || checks === 'cancelled') return 'checks_failing'
  if (checks === 'pending') return 'checks_running'
  if (checks === 'waiting') return 'checks_waiting'
  return 'ready'
}

/** The viewer's own PR, approved. */
export interface PrApproval {
  stage: ApprovalStage
  /** The latest approval, or the PR's opening when none is listed, so it only moves when someone approves. */
  at: string
  /** Who gave that approval, if one is listed. */
  by: string | null
  /** Each stage is news once per commit, so checks failing again after a push is too. */
  headOid: string
}

/** The stages that are the author's move: merge, or clear the way. */
export type MergeStage = Exclude<ApprovalStage, 'checks_running'>

/** The viewer's approved PR, when doing something about it is their move. */
export interface MergeTurn extends PrApproval {
  stage: MergeStage
}

/** While checks run, there's nothing to do yet. */
const isMergeStage = (stage: ApprovalStage): stage is MergeStage => stage !== 'checks_running'

/** The viewer's own open PR, once it's approved. */
export function prApproval(
  s: PullSnapshot,
  viewer: Viewer,
  { reviewBots, requireAllApprovals }: ApprovalRules,
): PrApproval | null {
  if (!isAuthor(s.pr, viewer) || prState(s.pr) !== 'open') return null
  const stage = approvalStage(s, reviewers(s, reviewBots).people, requireAllApprovals)
  if (!stage) return null
  // Anyone's approval, as the host's decision can rest on one that isn't counted here.
  const latest = s.events
    .filter(e => e.kind === 'review' && e.reviewState === 'APPROVED')
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)
  return { stage, at: latest?.at ?? s.pr.createdAt, by: latest?.actor?.login ?? null, headOid: s.pr.headOid }
}

export interface ViewerApproval {
  approval: PrApproval
  /** Null while checks run, or while a ready PR waits for the PRs under it, as the Overview says. */
  mergeTurn: MergeTurn | null
}

/** The viewer's approved PRs by key, each with whether it's their move. */
export function viewerApprovals(
  snapshots: PullSnapshot[],
  viewer: Viewer,
  rules: ApprovalRules,
): Map<string, ViewerApproval> {
  const approvals = new Map<string, PrApproval>()
  for (const s of snapshots) {
    const approval = prApproval(s, viewer, rules)
    if (approval) approvals.set(s.pr.key, approval)
  }
  const parents = stackParents(snapshots.filter(s => s.pr.status === 'open'))

  // A ready PR can only merge once everything under it is ready too, which only the viewer's own PRs can be.
  const clearBelow = (key: string) => {
    for (let parent = parents.get(key); parent; parent = parents.get(parent)) {
      if (approvals.get(parent)?.stage !== 'ready') return false
    }
    return true
  }

  const result = new Map<string, ViewerApproval>()
  for (const [key, approval] of approvals) {
    const { stage } = approval
    const isTurn = isMergeStage(stage) && (stage !== 'ready' || clearBelow(key))
    result.set(key, { approval, mergeTurn: isTurn ? { ...approval, stage } : null })
  }
  return result
}

/** Each stacked PR's parent, by key. Stacks are found per repo. */
function stackParents(open: PullSnapshot[]): Map<string, string> {
  const byRepo = new Map<string, PullSnapshot[]>()
  for (const s of open) {
    const list = byRepo.get(s.pr.repo)
    if (list) list.push(s)
    else byRepo.set(s.pr.repo, [s])
  }

  const parents = new Map<string, string>()
  for (const repoSnapshots of byRepo.values()) {
    for (const { members } of detectStacks(repoSnapshots)) {
      for (const { prKey, parentKey } of members) {
        if (parentKey) parents.set(prKey, parentKey)
      }
    }
  }

  return parents
}
