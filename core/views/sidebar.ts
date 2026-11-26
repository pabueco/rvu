import { DEFAULT_APPROVAL_RULES } from '../domain/approval'
import { deriveRole, ROLE_ORDER, type PrRole } from '../domain/roles'
import { prProgress, type PrProgress, type ProgressTone } from '../domain/prProgress'
import { isYourMove, leadingTone, memberTurns, turnBuckets, type Turn, type TurnBucket } from '../domain/stackTurn'
import { threadProgress, type ThreadProgress } from '../domain/prStatus'
import { defaultTitleParser, type ParsedTitle, type TitleParser } from '../domain/prTitle'
import { detectStacks, stackTitle, type Stack } from '../domain/stacks'
import type { LocalBranch, PullRequest, PullSnapshot, Viewer } from '../domain/types'
import type { StackRef } from './threadGroups'

export interface SidebarPr {
  pr: PullRequest
  title: ParsedTitle
  role: PrRole
  needsYou: number
  /** Where it stands, from the viewer's side. */
  progress: PrProgress | null
  /** Only flagged on the viewer's own PRs, as only they can fix it. */
  conflicts: boolean
  threads: ThreadProgress | null
  /** Its details were fetched at least once. */
  loaded: boolean
  /** The PR it's stacked on, if any. */
  parentKey: string | null
  branchDepth: number
}

/** What still needs doing across a stack's PRs, added up. */
export interface StackSignals {
  /** PRs with failing checks. */
  failing: number
  /** The viewer's PRs with conflicts. */
  conflicts: number
  openThreads: number
}

export interface SidebarStack extends StackSignals {
  kind: 'stack'
  key: string
  title: string
  stack: Stack
  /** The stack's PRs in this item's role. */
  members: SidebarPr[]
  /** Every PR in the stack, whatever its role. */
  allMembers: SidebarPr[]
  needsYou: number
  /** The tone that sums up this item's PRs, see `leadingTone`. */
  tone: ProgressTone | null
  /** Its PRs' scopes, said once on its header rather than on each PR. Empty past two. */
  scopes: string[]
  /** The turns of this item's PRs, most relevant first, as a stack's on the Overview. */
  buckets: TurnBucket[]
}

export type SidebarItem = { kind: 'pr'; key: string; item: SidebarPr; turn: Turn | null } | SidebarStack

/** What a collapsed section still says, so collapsing it never hides the viewer's move. */
export interface Rollup {
  needsYou: number
  /** Something in it is the viewer's move. */
  yourMove: boolean
}

export interface SidebarGroup extends Rollup {
  role: PrRole
  /** PRs in this group, counting each stack member. */
  count: number
  items: SidebarItem[]
}

export interface SidebarRepo extends Rollup {
  repo: string
  groups: SidebarGroup[]
  /** Branches `gt` knows about locally that have no open PR. */
  localBranches: LocalBranch[]
}

export interface SidebarInput {
  repo: string
  snapshots: PullSnapshot[]
  viewer: Viewer
  needsYou?: (prKey: string) => number
  /** When a PR's longest-waiting needs-you thread started waiting. */
  needsYouSince?: (prKey: string) => string | null
  /** From `gt`, when it's available. */
  localBranches?: LocalBranch[]
  titleParser?: TitleParser
  /** A better name than the placeholder, when there is one. */
  stackName?: (prKeys: string[]) => string | null
  /** Bots whose reviews count like a person's. */
  reviewBots?: string[]
  /** The viewer's PR only counts as approved once everyone who reviewed or was asked has approved. */
  requireAllApprovals?: boolean
}

/** The branches that have an open PR, and so aren't listed as local. */
export function openHeadRefs(snapshots: Iterable<PullSnapshot>): Set<string> {
  const heads = new Set<string>()
  for (const { pr } of snapshots) {
    if (pr.status === 'open' && !pr.isCrossRepository) heads.add(pr.headRef)
  }
  return heads
}

/** More than two scopes don't fit on a header, and say little about the stack anyway. */
export function stackScopes(members: SidebarPr[]): string[] {
  const scopes = [...new Set(members.flatMap(m => m.title.scope ?? []))]
  return scopes.length <= 2 ? scopes : []
}

export function stackSignals(members: SidebarPr[]): StackSignals {
  return {
    failing: members.filter(m => m.pr.signals?.checks?.state === 'failure').length,
    conflicts: members.filter(m => m.conflicts).length,
    openThreads: members.reduce((n, m) => n + (m.threads ? m.threads.total - m.threads.resolved : 0), 0),
  }
}

const newestNumber = (item: SidebarItem) =>
  item.kind === 'pr' ? item.item.pr.number : Math.max(...item.members.map(m => m.pr.number))

const turnOf = (item: SidebarItem) => (item.kind === 'pr' ? item.turn : (item.buckets[0]?.turn ?? null))

/** Drafts are parked, so they go after the rest. Otherwise newest first, so nothing moves around. */
const sidebarOrder = (a: SidebarItem, b: SidebarItem) =>
  Number(turnOf(a) === 'draft') - Number(turnOf(b) === 'draft') || newestNumber(b) - newestNumber(a)

function rollup(items: SidebarItem[]): Rollup {
  return {
    needsYou: items.reduce((n, item) => n + (item.kind === 'pr' ? item.item.needsYou : item.needsYou), 0),
    yourMove: items.some(item => isYourMove(turnOf(item))),
  }
}

export interface SidebarPrContext {
  viewer: Viewer
  role: PrRole
  needsYou: number
  needsYouSince?: string | null
  titleParser: TitleParser
  reviewBots: string[]
  requireAllApprovals: boolean
  namesWaiting?: boolean
}

/** A PR as lists of PRs show it. `parentKey` and `branchDepth` place it in its stack. */
export function toSidebarPr(
  s: PullSnapshot,
  {
    viewer,
    role,
    needsYou,
    needsYouSince,
    titleParser,
    reviewBots,
    requireAllApprovals,
    namesWaiting,
  }: SidebarPrContext,
  place: { parentKey: string | null; branchDepth: number } = { parentKey: null, branchDepth: 0 },
): SidebarPr {
  return {
    pr: s.pr,
    title: titleParser(s.pr.title),
    role,
    needsYou,
    progress: prProgress(s, { viewer, role, needsYou, needsYouSince, reviewBots, requireAllApprovals, namesWaiting }),
    conflicts: role === 'mine' && s.pr.signals?.mergeable === 'conflicting',
    threads: threadProgress(s),
    loaded: s.detailUpdatedAt !== null,
    ...place,
  }
}

/** One repo's left-pane section. Plain data, so layout changes don't touch sync. */
export function buildSidebarRepo({
  repo,
  snapshots,
  viewer,
  needsYou = () => 0,
  needsYouSince = () => null,
  localBranches = [],
  titleParser = defaultTitleParser,
  stackName = () => null,
  reviewBots = [],
  requireAllApprovals = DEFAULT_APPROVAL_RULES.requireAllApprovals,
}: SidebarInput): SidebarRepo {
  const open = snapshots.filter(s => s.pr.status === 'open')
  const byKey = new Map(open.map(s => [s.pr.key, s]))
  const roles = new Map(open.map(s => [s.pr.key, deriveRole(s, viewer)]))
  const stacks = detectStacks(open)

  const grouped = new Map<PrRole, SidebarItem[]>(ROLE_ORDER.map(r => [r, []]))
  const inStack = new Set<string>()

  const sidebarPr = (s: PullSnapshot, place?: { parentKey: string | null; branchDepth: number }) =>
    toSidebarPr(
      s,
      {
        viewer,
        role: roles.get(s.pr.key)!,
        needsYou: needsYou(s.pr.key),
        needsYouSince: needsYouSince(s.pr.key),
        titleParser,
        reviewBots,
        requireAllApprovals,
      },
      place,
    )

  for (const stack of stacks) {
    const allMembers: SidebarPr[] = stack.members.map(m => {
      inStack.add(m.prKey)
      return sidebarPr(byKey.get(m.prKey)!, { parentKey: m.parentKey, branchDepth: m.branchDepth })
    })
    const turns = memberTurns(allMembers)
    const title = stackName(stack.members.map(m => m.prKey)) ?? stackTitle(stack)
    for (const role of new Set(allMembers.map(m => m.role))) {
      const members = allMembers.filter(m => m.role === role)
      grouped.get(role)!.push({
        kind: 'stack',
        key: stack.key,
        title,
        stack,
        members,
        allMembers,
        needsYou: members.reduce((n, m) => n + m.needsYou, 0),
        tone: leadingTone(members, turns),
        scopes: stackScopes(members),
        buckets: turnBuckets(members, turns),
        ...stackSignals(members),
      })
    }
  }

  for (const s of open) {
    if (inStack.has(s.pr.key)) continue
    const item = sidebarPr(s)
    grouped.get(item.role)!.push({ kind: 'pr', key: s.pr.key, item, turn: memberTurns([item]).get(s.pr.key) ?? null })
  }

  const openHeads = openHeadRefs(open)

  const groups = ROLE_ORDER.map((role): SidebarGroup => {
    const items = grouped.get(role)!.sort(sidebarOrder)
    return {
      role,
      items,
      count: items.reduce((n, i) => n + (i.kind === 'pr' ? 1 : i.members.length), 0),
      ...rollup(items),
    }
  })

  return {
    repo,
    localBranches: localBranches.filter(branch => !openHeads.has(branch.name)),
    groups,
    needsYou: groups.reduce((n, g) => n + g.needsYou, 0),
    yourMove: groups.some(g => g.yourMove),
  }
}

/** Which stack each PR is in, from the sidebar's own stacks, so names and order match it. */
export function stackMembership(repos: SidebarRepo[]): Map<string, StackRef> {
  const membership = new Map<string, StackRef>()
  for (const { groups } of repos) {
    for (const { items } of groups) {
      for (const item of items) {
        if (item.kind !== 'stack') continue
        item.allMembers.forEach((member, position) => {
          membership.set(member.pr.key, { key: item.key, title: item.title, position })
        })
      }
    }
  }
  return membership
}

/** A PR whose first fetch of details is still on its way, so it has no status to show yet. */
export function isStatusLoading(
  pr: { loaded: boolean; progress: unknown; pr: { key: string } },
  prLoad: Record<string, 'loading' | 'done' | 'failed'>,
): boolean {
  return !pr.loaded && !pr.progress && prLoad[pr.pr.key] === 'loading'
}
