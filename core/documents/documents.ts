import { nameOf } from '../views/fileTree'

/** A markdown file the user has opened in the reader. */
export interface DocumentEntry {
  id: string
  path: string
  /** Read from the file when first shown; null until then. */
  title: string | null
  addedAt: string
  openedAt: string
}

export const isMarkdownPath = (path: string) => /\.(md|markdown)$/i.test(path)

/** The first top-level heading outside code fences, else the file name. */
export function documentTitle(text: string, path: string): string {
  let inFence = false

  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      inFence = !inFence
      continue
    }

    if (!inFence && line.startsWith('# ')) return line.slice(2).trim()
  }

  return nameOf(path)
}

export function shortPath(path: string, home: string): string {
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

export function withOpened(
  docs: DocumentEntry[],
  path: string,
  now: string,
  newId: () => string,
): { documents: DocumentEntry[]; id: string } {
  const known = docs.find(doc => doc.path === path)

  if (!known) {
    const added: DocumentEntry = { id: newId(), path, title: null, addedAt: now, openedAt: now }
    return { documents: [...docs, added], id: added.id }
  }

  return {
    documents: docs.map(doc => (doc === known ? { ...doc, openedAt: now } : doc)),
    id: known.id,
  }
}

export const byOpened = (docs: DocumentEntry[]) =>
  [...docs].sort((a, b) => b.openedAt.localeCompare(a.openedAt))
