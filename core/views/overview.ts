import { leadingTone, memberTurns, turnBuckets, TURN_ORDER, type Turn, type Turns } from '../domain/stackTurn'
import type { RoleCounts, RoleFilter } from './roleFilter'
import type { SidebarInput } from './sidebar'
import { toStackViewPr, type StackPr, type StackView } from './stacks'

/** What the Overview lists: a stack, or a PR that isn't in one. */
export type OverviewItem = { kind: 'stack'; key: string; stack: StackView } | { kind: 'pr'; key: string; pr: StackPr }

/**
 * One repo's open work the viewer has a part in: its stacks, and its PRs outside them.
 * `stacks` are the repo's stack views, so a PR in one isn't listed again.
 */
export function buildOverviewItems(input: SidebarInput, stacks: StackView[]): OverviewItem[] {
  const stacked = new Set(stacks.flatMap(stack => stack.members.map(m => m.pr.key)))
  const prs = input.snapshots
    .filter(s => s.pr.status === 'open' && !stacked.has(s.pr.key))
    .map(s => toStackViewPr(s, input))
    .filter(pr => pr.role !== 'other')
  return [
    ...stacks.filter(stack => stack.involved).map(stack => ({ kind: 'stack' as const, key: stack.key, stack })),
    ...prs.map(pr => ({
      kind: 'pr' as const,
      key: pr.pr.key,
      pr: { ...pr, turn: memberTurns([pr]).get(pr.pr.key) ?? null, blockedBelow: 0, snagBelow: null },
    })),
  ]
}

/**
 * The items with a PR of the viewer's in that role. A stack then goes by those PRs'
 * turns alone, so filtering to Reviewing doesn't show it by the viewer's own PRs in it.
 */
export function filterOverview(items: OverviewItem[], filter: RoleFilter): OverviewItem[] {
  if (filter === 'all') return items
  return items.flatMap((item): OverviewItem[] => {
    if (item.kind === 'pr') return item.pr.role === filter ? [item] : []
    const members = item.stack.members.filter(m => m.role === filter)
    if (!members.length) return []
    const turns: Turns = new Map(members.map(m => [m.pr.key, m.turn]))
    return [
      { ...item, stack: { ...item.stack, buckets: turnBuckets(members, turns), tone: leadingTone(members, turns) } },
    ]
  })
}

/** How many items each filter would show. */
export function overviewRoleCounts(items: OverviewItem[]): RoleCounts {
  return {
    all: items.length,
    mine: filterOverview(items, 'mine').length,
    reviewing: filterOverview(items, 'reviewing').length,
  }
}

export type OverviewSort = 'waiting' | 'activity'

export const OVERVIEW_SORTS: { value: OverviewSort; label: string }[] = [
  { value: 'waiting', label: 'Longest waiting' },
  { value: 'activity', label: 'Newest activity' },
]

/** Since when it's been where it stands, or its last change where its status can't say. */
export const prWaitingSince = (pr: StackPr) => pr.progress?.since ?? pr.pr.updatedAt
/** A stack goes by its longest-waiting PR in its most relevant turn. */
export const stackWaitingSince = (stack: StackView) => stack.buckets[0]?.since ?? stack.updatedAt

const LONG_WAIT_MS = 2 * 24 * 60 * 60 * 1000

/** Long enough that someone is probably held up by it. */
export const isLongWait = (since: string, now: number) => now - new Date(since).getTime() >= LONG_WAIT_MS

/** A stack goes by its most relevant turn. One not loaded yet waits until it is. */
const turnOf = (item: OverviewItem): Turn =>
  (item.kind === 'stack' ? item.stack.buckets[0]?.turn : item.pr.turn) ?? 'waiting'

const updatedAt = (item: OverviewItem) => (item.kind === 'stack' ? item.stack.updatedAt : item.pr.pr.updatedAt)
const waitingSince = (item: OverviewItem) =>
  item.kind === 'stack' ? stackWaitingSince(item.stack) : prWaitingSince(item.pr)

const COMPARE: Record<OverviewSort, (a: OverviewItem, b: OverviewItem) => number> = {
  waiting: (a, b) => waitingSince(a).localeCompare(waitingSince(b)),
  activity: (a, b) => updatedAt(b).localeCompare(updatedAt(a)),
}

export interface TurnGroup {
  turn: Turn
  items: OverviewItem[]
}

/** Items by their turn, most relevant first, and in the given order within each. */
export function groupByTurn(items: OverviewItem[], sort: OverviewSort): TurnGroup[] {
  const sorted = [...items].sort(COMPARE[sort])
  return TURN_ORDER.map(turn => ({ turn, items: sorted.filter(item => turnOf(item) === turn) })).filter(
    group => group.items.length,
  )
}

/** A row on the Overview: a stack's own row, or a PR's, in a stack or not. */
export type OverviewRow =
  | { kind: 'stack'; key: string; stack: StackView; turn: Turn }
  | { kind: 'pr'; key: string; pr: StackPr; turn: Turn | null }

/** A stack is keyed by its bottom PR, so its own row needs a key of its own. */
export const stackRowKey = (stack: StackView) => `stack:${stack.key}`

/** The rows on screen, in order: none in a collapsed group, and a stack's PRs only while it's open. */
export function overviewRows(
  groups: TurnGroup[],
  isGroupCollapsed: (turn: Turn) => boolean,
  isStackOpen: (stack: StackView) => boolean,
): OverviewRow[] {
  const prRow = (pr: StackPr): OverviewRow => ({ kind: 'pr', key: pr.pr.key, pr, turn: pr.turn })
  return groups
    .filter(group => !isGroupCollapsed(group.turn))
    .flatMap(group =>
      group.items.flatMap(item => {
        if (item.kind === 'pr') return [prRow(item.pr)]
        const stackRow: OverviewRow = {
          kind: 'stack',
          key: stackRowKey(item.stack),
          stack: item.stack,
          turn: group.turn,
        }
        return [stackRow, ...(isStackOpen(item.stack) ? item.stack.members.map(prRow) : [])]
      }),
    )
}
