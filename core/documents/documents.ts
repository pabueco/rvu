/** A markdown file the user has opened in the reader. */
export interface DocumentEntry {
  id: string
  path: string
  /** Read from the file when first shown; null until then. */
  title: string | null
  addedAt: string
  openedAt: string
  /** The text the comments' offsets point into. Set when a comment is saved. */
  seenText: string | null
  /** The last time its comments were copied for an agent. */
  lastRound: { round: number; copiedAt: string } | null
  /** Whether its resolved comments show. */
  showResolved: boolean
  /** Changed since the last round, and the user hasn't looked at it since. */
  unread: boolean
  /** In the Documents list. A temporary one is only in History. */
  added: boolean
}

/** Where a document without comments stands. */
export const NO_COMMENTS = {
  seenText: null,
  lastRound: null,
  showResolved: false,
  unread: false,
} satisfies Partial<DocumentEntry>

export const isMarkdownPath = (path: string) => /\.(md|markdown)$/i.test(path)

export function shortPath(path: string, home: string): string {
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

/** A path as typed or pasted: trimmed, out of one pair of quotes, and with `~/` as the home folder when it's known. */
export function cleanTypedPath(typed: string, home: string | null): string {
  const trimmed = typed.trim()
  const quoted = /^(['"]).*\1$/s.test(trimmed)
  const path = quoted ? trimmed.slice(1, -1) : trimmed

  return home && path.startsWith('~/') ? `${home}${path.slice(1)}` : path
}

/** Opening adds a document to the list, or shows it only in History until it's added. */
export type Opening = 'add' | 'temporary'

export function withOpened(
  docs: DocumentEntry[],
  path: string,
  now: string,
  newId: () => string,
  opening: Opening,
): { documents: DocumentEntry[]; id: string } {
  const known = docs.find(doc => doc.path === path)
  const add = opening === 'add'

  if (!known) {
    const opened: DocumentEntry = {
      id: newId(),
      path,
      title: null,
      addedAt: now,
      openedAt: now,
      ...NO_COMMENTS,
      added: add,
    }
    return { documents: [...docs, opened], id: opened.id }
  }

  // Opening an added document temporarily never takes it out of the list.
  return {
    documents: docs.map(doc => (doc === known ? { ...doc, openedAt: now, added: doc.added || add } : doc)),
    id: known.id,
  }
}

export const byOpened = (docs: DocumentEntry[]) => [...docs].sort((a, b) => b.openedAt.localeCompare(a.openedAt))
