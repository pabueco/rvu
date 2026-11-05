import { ROLE_LABELS, type PrRole } from '../domain/roles'

export type RoleFilter = 'all' | 'mine' | 'reviewing'
/** The lists that can be filtered. A PR's own list is one role already, and drafts are few. */
export type FilterableFolder = 'inbox' | 'waiting'
export type RoleCounts = Record<RoleFilter, number>

export const ROLE_FILTERS: { value: RoleFilter, label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'mine', label: ROLE_LABELS.mine },
  { value: 'reviewing', label: ROLE_LABELS.reviewing },
]

/** A thread where the viewer is only involved shows under All, so nothing can be filtered away for good. */
export const matchesRole = (filter: RoleFilter, role: PrRole) => filter === 'all' || filter === role

export function filterByRole<T extends { pr: { key: string } }>(threads: T[], filter: RoleFilter, roleOf: (prKey: string) => PrRole): T[] {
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

const EMPTY_MESSAGES: Record<FilterableFolder, Record<RoleFilter, string>> = {
  inbox: {
    all: 'Nothing needs you right now.',
    mine: 'Nothing on your PRs needs you right now.',
    reviewing: 'Nothing you’re reviewing needs you right now.',
  },
  waiting: {
    all: 'You aren’t waiting on anyone.',
    mine: 'You aren’t waiting on anyone on your PRs.',
    reviewing: 'You aren’t waiting on anyone on PRs you’re reviewing.',
  },
}

export const folderEmptyMessage = (folder: FilterableFolder, filter: RoleFilter) => EMPTY_MESSAGES[folder][filter]
