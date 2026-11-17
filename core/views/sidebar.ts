import { deriveRole, ROLE_ORDER, type PrRole } from '../domain/roles'
import { prProgress, weakestTone, type PrProgress, type ProgressTone } from '../domain/prProgress'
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
  branchDepth: number
}

export type SidebarItem =
  | { kind: 'pr', key: string, item: SidebarPr }
  | {
    kind: 'stack'
    key: string
    title: string
    stack: Stack
    /** The stack's PRs in this item's role. */
    members: SidebarPr[]
    /** Every PR in the stack, whatever its role. */
    allMembers: SidebarPr[]
    needsYou: number
    /** Its least-advanced PR's tone, in this item's role. */
    tone: ProgressTone | null
    /** Its PRs' scopes, said once on its header rather than on each PR. Empty past two. */
    scopes: string[]
  }

export interface SidebarGroup {
  role: PrRole
  /** PRs in this group, counting each stack member. */
  count: number
  items: SidebarItem[]
}

export interface SidebarRepo {
  repo: string
  groups: SidebarGroup[]
  /** Branches `gt` knows about locally that have no open PR. */
  localBranches: LocalBranch[]
}

export interface SidebarInput {
  repo: string
  snapshots: PullSnapshot[]
  viewer: Viewer
  /** Needs you count per PR. */
  needsYou?: (prKey: string) => number
  /** From `gt`, when it's available. */
  localBranches?: LocalBranch[]
  titleParser?: TitleParser
  /** A better name than the placeholder, when there is one. */
  stackName?: (prKeys: string[]) => string | null
  /** Bots whose reviews count like a person's. */
  reviewBots?: string[]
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
function stackScopes(members: SidebarPr[]): string[] {
  const scopes = [...new Set(members.flatMap(m => m.title.scope ?? []))]
  return scopes.length <= 2 ? scopes : []
}

const newestNumber = (item: SidebarItem) =>
  item.kind === 'pr' ? item.item.pr.number : Math.max(...item.members.map(m => m.pr.number))

/** One repo's left-pane section. Plain data, so layout changes don't touch sync. */
export function buildSidebarRepo({
  repo,
  snapshots,
  viewer,
  needsYou = () => 0,
  localBranches = [],
  titleParser = defaultTitleParser,
  stackName = () => null,
  reviewBots = [],
}: SidebarInput): SidebarRepo {
  const open = snapshots.filter(s => s.pr.status === 'open')
  const byKey = new Map(open.map(s => [s.pr.key, s]))
  const roles = new Map(open.map(s => [s.pr.key, deriveRole(s, viewer)]))
  const stacks = detectStacks(open.map(s => s.pr))

  const grouped = new Map<PrRole, SidebarItem[]>(ROLE_ORDER.map(r => [r, []]))
  const inStack = new Set<string>()

  const sidebarPr = (s: PullSnapshot, branchDepth: number): SidebarPr => {
    const role = roles.get(s.pr.key)!
    const count = needsYou(s.pr.key)
    return {
      pr: s.pr,
      title: titleParser(s.pr.title),
      role,
      needsYou: count,
      progress: prProgress(s, { viewer, role, needsYou: count, reviewBots }),
      conflicts: role === 'mine' && s.pr.signals?.mergeable === 'conflicting',
      threads: threadProgress(s),
      branchDepth,
    }
  }

  for (const stack of stacks) {
    const allMembers: SidebarPr[] = stack.members.map((m) => {
      inStack.add(m.prKey)
      return sidebarPr(byKey.get(m.prKey)!, m.branchDepth)
    })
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
        tone: weakestTone(members.map(m => m.progress?.tone ?? null)),
        scopes: stackScopes(members),
      })
    }
  }

  for (const s of open) {
    if (inStack.has(s.pr.key)) continue
    const role = roles.get(s.pr.key)!
    grouped.get(role)!.push({
      kind: 'pr',
      key: s.pr.key,
      item: sidebarPr(s, 0),
    })
  }

  const openHeads = openHeadRefs(open)

  return {
    repo,
    localBranches: localBranches.filter(branch => !openHeads.has(branch.name)),
    groups: ROLE_ORDER.map((role) => {
      const items = grouped.get(role)!.sort((a, b) => newestNumber(b) - newestNumber(a))
      return {
        role,
        items,
        count: items.reduce((n, i) => n + (i.kind === 'pr' ? 1 : i.members.length), 0),
      }
    }),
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
