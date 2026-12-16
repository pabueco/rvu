import type { FolderId } from './folders'

/** What Activity narrows to. A stack goes by its top PR, as stack view's selection does. */
export type ActivityFollow = { kind: 'pr' | 'stack'; prKey: string }

/** What the sidebar has picked. */
export type Selection =
  | { kind: 'folder'; id: FolderId }
  | { kind: 'pr'; prKey: string }
  /** A stack's page, named by its top PR when opened. */
  | { kind: 'stack'; prKey: string }
  /** The stacks and PRs the viewer has a part in, of the repo `overviewRepo` picks. */
  | { kind: 'overview' }
  /** Every folder the repos are checked out in. */
  | { kind: 'worktrees' }
  /** What happened on the viewer's PRs, by day. */
  | { kind: 'activity'; follow?: ActivityFollow }
  /** A markdown file from the Documents folder, by its entry's id. */
  | { kind: 'document'; id: string }

/** What PR view shows. It stays as PRs change, so a stack can be read file by file. */
export type PrTab = 'conversation' | 'files' | 'agent'

/** For a saved place, which may name a tab this version no longer has. */
export const isPrTab = (value: unknown): value is PrTab =>
  value === 'conversation' || value === 'files' || value === 'agent'

/** What the PR's Agent tab lists. */
export type AgentSegment = 'breakdown' | 'findings' | 'questions'

/** What a stack's page shows. */
export type StackTab = 'prs' | 'conversation' | 'files'

export const isStackTab = (value: unknown): value is StackTab =>
  value === 'prs' || value === 'conversation' || value === 'files'

/** Where the viewer is, for going back there, and for a restart to open there again. */
export interface Place {
  selection: Selection
  threadKey: string | null
  /** Missing from places saved before there were tabs. */
  prTab?: PrTab
  /** Missing from places saved before there were stack pages. */
  stackTab?: StackTab
}

/** A page of its own across both panes, with no threads to open. */
export const isPage = (place: Selection) =>
  place.kind === 'overview' || place.kind === 'worktrees' || place.kind === 'activity' || place.kind === 'document'

export function sameSelection(a: Selection, b: Selection): boolean {
  switch (a.kind) {
    case 'folder':
      return b.kind === 'folder' && a.id === b.id
    case 'pr':
      return b.kind === 'pr' && a.prKey === b.prKey
    case 'stack':
      return b.kind === 'stack' && a.prKey === b.prKey
    case 'overview':
      return b.kind === 'overview'
    case 'worktrees':
      return b.kind === 'worktrees'
    case 'activity':
      return b.kind === 'activity' && a.follow?.kind === b.follow?.kind && a.follow?.prKey === b.follow?.prKey
    case 'document':
      return b.kind === 'document' && a.id === b.id
  }
}

/** The tab on screen. Both kinds stay picked while elsewhere, where changing one shows nothing. */
function shownTab({ selection, prTab = 'conversation', stackTab = 'prs' }: Place): PrTab | StackTab | null {
  if (selection.kind === 'pr') return prTab
  if (selection.kind === 'stack') return stackTab
  return null
}

/**
 * How going from `current` to `next` goes into the history: not at all while the viewer
 * is still where they were, as a new step, or in place of the current one.
 */
export function visitKind(
  current: Place,
  next: Place,
  passing: { autoOpened: string | null; steppedTo: string | null },
): 'none' | 'push' | 'replace' {
  const samePlace = sameSelection(current.selection, next.selection) && shownTab(current) === shownTab(next)
  // Going back or forward lands exactly on the entry it went to.
  if (samePlace && current.threadKey === next.threadKey) return 'none'
  // A PR's default thread is part of selecting it, and J/K skim within one place.
  const passingThrough =
    next.threadKey !== null && (next.threadKey === passing.autoOpened || next.threadKey === passing.steppedTo)
  if (samePlace && passingThrough) return 'replace'

  // J/K skim between documents in full view too.
  const steppedToDocument =
    current.selection.kind === 'document' &&
    next.selection.kind === 'document' &&
    next.selection.id === passing.steppedTo
  return steppedToDocument ? 'replace' : 'push'
}
