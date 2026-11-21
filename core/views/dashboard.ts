import { memberTurns, TURN_ORDER, type Turn } from '../domain/stackTurn'
import type { SidebarInput } from './sidebar'
import { toStackViewPr, type StackPr, type StackView } from './stacks'

/** What the Dashboard lists: a stack, or a PR that isn't in one. */
export type DashboardItem =
  | { kind: 'stack', key: string, stack: StackView }
  | { kind: 'pr', key: string, pr: StackPr }

/**
 * One repo's open work the viewer has a part in: its stacks, and its PRs outside them.
 * `stacks` are the repo's stack views, so a PR in one isn't listed again.
 */
export function buildDashboardItems(input: SidebarInput, stacks: StackView[]): DashboardItem[] {
  const stacked = new Set(stacks.flatMap(stack => stack.members.map(m => m.pr.key)))
  const prs = input.snapshots
    .filter(s => s.pr.status === 'open' && !stacked.has(s.pr.key))
    .map(s => toStackViewPr(s, input))
    .filter(pr => pr.role !== 'other')
  return [
    ...stacks.filter(stack => stack.involved).map(stack => ({ kind: 'stack' as const, key: stack.key, stack })),
    ...prs.map(pr => ({ kind: 'pr' as const, key: pr.pr.key, pr: { ...pr, turn: memberTurns([pr]).get(pr.pr.key) ?? null } })),
  ]
}

/** A stack goes by its most relevant turn. One not loaded yet waits until it is. */
const turnOf = (item: DashboardItem): Turn =>
  (item.kind === 'stack' ? item.stack.buckets[0]?.turn : item.pr.turn) ?? 'waiting'

const updatedAt = (item: DashboardItem) => (item.kind === 'stack' ? item.stack.updatedAt : item.pr.pr.updatedAt)

export interface TurnGroup {
  turn: Turn
  items: DashboardItem[]
}

/** Items by their turn, most relevant first, newest activity first within each. */
export function groupByTurn(items: DashboardItem[]): TurnGroup[] {
  const newestFirst = [...items].sort((a, b) => updatedAt(b).localeCompare(updatedAt(a)))
  return TURN_ORDER
    .map(turn => ({ turn, items: newestFirst.filter(item => turnOf(item) === turn) }))
    .filter(group => group.items.length)
}
