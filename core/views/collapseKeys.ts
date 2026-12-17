// The names that collapsed groups are remembered under. A key ends in what it belongs
// to: a PR key ("owner/name#12") for a PR or a stack, which is named after its root PR,
// or a repo for a repo's own sections. That ending is enough to forget a key once its
// PR or repo is gone, without storing anything beside it.
import type { FindingSection } from '../agents/findings'
import type { CheckKind } from '../domain/types'
import type { PrRole } from '../domain/roles'
import type { Turn } from '../domain/stackTurn'
import type { PartGroup } from './partList'

export const collapseKeys = {
  repo: (repo: string) => `repo:${repo}`,
  branches: (repo: string) => `branches:${repo}`,
  role: (repo: string, role: PrRole) => `group:${repo}:${role}`,
  sidebarStack: (role: PrRole, stackKey: string) => `stack:${role}:${stackKey}`,
  /** A stack, and a turn's group, on the Overview. A group's is the same for every repo. */
  overviewStack: (stackKey: string) => `stacks:${stackKey}`,
  overviewGroup: (turn: Turn) => `stacks:group:${turn}`,
  /** A state section in a PR's thread list. The same on every PR. */
  threadSection: (section: string) => `threads:${section}`,
  threadGroup: (kind: 'pr' | 'stack', key: string) => `threads:${kind}:${key}`,
  /** A folder in a PR's changed files. */
  fileFolder: (prKey: string, dir: string) => `files:${dir}:${prKey}`,
  /** The files unchanged since the starting point, folded by default. */
  unchangedFiles: (prKey: string) => `files-unchanged:${prKey}`,
  /** The threads quiet since the starting point, folded by default. */
  quietThreads: (prKey: string) => `threads-quiet:${prKey}`,
  /** A report on a PR's Agent tab. */
  report: (key: string, prKey: string) => `reports:${key}:${prKey}`,
  /** A section of a PR's findings on its Agent tab. */
  findingSection: (section: FindingSection, prKey: string) => `findings:${section}:${prKey}`,
  /** A group of the map on a PR's Agent tab. */
  partGroup: (group: PartGroup, prKey: string) => `parts:${group}:${prKey}`,
  /** A group of links, the same on every PR. */
  links: (sourceId: string) => `links:${sourceId}`,
  checks: (kind: CheckKind) => `checks:${kind}`,
}

export interface CollapseOwner {
  repo: string
  /** Null for a key that belongs to the repo itself. */
  prKey: string | null
}

const PR_KEY = /(?:^|:)([\w.-]+\/[\w.-]+)#(\d+)$/
const REPO = /(?:^|:)([\w.-]+\/[\w.-]+)(?::[\w-]+)?$/

/** Null for a key that belongs to nothing in particular, which is never forgotten. */
export function collapseOwner(key: string): CollapseOwner | null {
  const pr = PR_KEY.exec(key)
  if (pr) return { repo: pr[1]!, prKey: `${pr[1]}#${pr[2]}` }
  const repo = REPO.exec(key)
  return repo ? { repo: repo[1]!, prKey: null } : null
}

export interface PruneInput {
  /** Repos still added. Keys of any other repo go. */
  repos: string[]
  /** Open PRs of repos that just synced. A repo left out keeps its PR keys untouched. */
  openPrKeys: Map<string, Set<string>>
}

/** The same object when nothing is dropped, so callers can skip saving. */
export function pruneCollapsed(
  state: Record<string, boolean>,
  { repos, openPrKeys }: PruneInput,
): Record<string, boolean> {
  const added = new Set(repos)
  const kept = Object.entries(state).filter(([key]) => {
    const owner = collapseOwner(key)
    if (!owner) return true
    if (!added.has(owner.repo)) return false
    const open = openPrKeys.get(owner.repo)
    return !owner.prKey || !open || open.has(owner.prKey)
  })
  return kept.length === Object.keys(state).length ? state : Object.fromEntries(kept)
}
