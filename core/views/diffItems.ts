// Where the items agents reported show in a diff: at the lines and files their references are marked to show at.
import { commentPlace, fileOfTarget } from '../agents/codeLines'
import type { CodeLines, LinesOrFile } from '../agents/references'
import type { Item } from '../agents/reports'
import type { FileChange } from '../domain/prFiles'
import type { CommentPlace } from '../domain/types'

/** A marked reference to lines or a file. Its key is `item:<prKey>:<itemKey>:<index of the reference>`. */
export interface ShownReference {
  key: string
  item: Item
  reference: LinesOrFile
}

export function shownReferences(items: readonly Item[]): ShownReference[] {
  return items.flatMap(item =>
    item.references.flatMap((reference, index) => {
      const isInCode = reference.kind === 'lines' || reference.kind === 'file'
      return reference.showHere && isInCode ? [{ key: `item:${item.prKey}:${item.key}:${index}`, item, reference }] : []
    }),
  )
}

/** An item at one of its places in a diff. */
export interface DiffItem {
  key: string
  item: Item
  path: string
  place: CommentPlace
}

/**
 * The references the files' diffs have a place for. `linesNow` has, by key, where lines are at the commits on screen.
 * Lines changed since aren't in it.
 */
export function placedItems(
  shown: readonly ShownReference[],
  linesNow: ReadonlyMap<string, CodeLines>,
  files: readonly FileChange[],
): DiffItem[] {
  return shown.flatMap(({ key, item, reference }) => {
    const lines = linesNow.get(key)
    const target = reference.kind === 'file' ? reference : lines && { ...lines, kind: 'lines' as const }
    const placed = target && placeOfTarget(target, files)
    return placed ? [{ key, item, ...placed }] : []
  })
}

/**
 * The file's items that a narrower diff of it has lines for, clipped to them: `since` is the file with only what changed
 * since a starting point. Its old side isn't the PR's base, so it has none of the items on removed lines.
 */
export function itemsSince(items: readonly DiffItem[], since: FileChange): DiffItem[] {
  return items.flatMap(placed => {
    const { path, place } = placed
    if (place.subject === 'file') return [placed]
    if (place.side === 'old') return []

    const { start, end } = place
    const clipped = placeOfTarget({ kind: 'lines', at: 'head', path, start, end }, [since])
    return clipped ? [{ ...placed, ...clipped }] : []
  })
}

function placeOfTarget(target: LinesOrFile, files: readonly FileChange[]): Pick<DiffItem, 'path' | 'place'> | null {
  const file = fileOfTarget(target, files)
  if (!file) return null
  if (target.kind === 'file') return { path: file.path, place: { subject: 'file' } }

  // A comment on lines that aren't in the diff goes on the whole file, but the item isn't about all of it.
  const place = commentPlace(target, file.patch)
  return place.subject === 'lines' ? { path: file.path, place } : null
}
