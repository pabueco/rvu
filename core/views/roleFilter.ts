import { ROLE_LABELS, type PrRole } from '../domain/roles'

export type RoleFilter = 'all' | 'mine' | 'reviewing'
export type RoleCounts = Record<RoleFilter, number>

export const ROLE_FILTERS: { value: RoleFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'mine', label: ROLE_LABELS.mine },
  { value: 'reviewing', label: ROLE_LABELS.reviewing },
]

/** A thread where the viewer is only involved shows under All, so nothing can be filtered away for good. */
export const matchesRole = (filter: RoleFilter, role: PrRole) => filter === 'all' || filter === role

export function filterByRole<T extends { pr: { key: string } }>(
  threads: T[],
  filter: RoleFilter,
  roleOf: (prKey: string) => PrRole,
): T[] {
  return filter === 'all' ? threads : threads.filter(t => roleOf(t.pr.key) === filter)
}

export function roleCounts(threads: { pr: { key: string } }[], roleOf: (prKey: string) => PrRole): RoleCounts {
  const counts: RoleCounts = { all: threads.length, mine: 0, reviewing: 0 }
  for (const thread of threads) {
    const role = roleOf(thread.pr.key)
    if (role === 'mine' || role === 'reviewing') counts[role]++
  }
  return counts
}
