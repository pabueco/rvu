import type { CodeLines } from '../agents/references'
import { awaitsYou, isSettled, type Item, type Report } from '../agents/reports'
import { pathWithLines } from '../domain/codeLocation'
import { previewOf } from '../domain/preview'
import { fileOf } from '../domain/threadActivity'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'

/**
 * A comment or an item an action was given to work on. Runs stored by older versions may hold `kind: 'finding'`,
 * which nothing reads any more.
 */
export interface ItemRef {
  kind: 'comment' | 'item'
  key: string
}

export type ItemSection = 'comments' | 'agreed' | 'undecided' | 'information'

export const ITEM_SECTIONS: Record<ItemSection, string> = {
  comments: 'Open comments',
  agreed: 'Agreed',
  undecided: 'Not decided yet',
  information: 'Information',
}

/** What the list of an action's items shows for one comment or item. */
export interface PickableItem {
  ref: ItemRef
  section: ItemSection
  ticked: boolean
  /** Who wrote a comment, or the labels of an item. */
  from: string | null
  /** "session.ts:24", "Main thread", "Review", or the title of the report an item has no place in. */
  place: string
  preview: string
}

export const itemId = (ref: ItemRef): string => `${ref.kind}:${ref.key}`

const SECTION_ORDER = Object.keys(ITEM_SECTIONS) as ItemSection[]

function placeOf(thread: ThreadRecord): string {
  if (thread.kind === 'code') return fileOf(thread) ?? 'a file'

  return thread.kind === 'review_summary' ? 'Review' : 'Main thread'
}

function commentItem(view: ThreadView): PickableItem | null {
  const { thread } = view
  if (thread.kind === 'description' || view.state === 'done' || view.state === 'resolved') return null

  // A code thread is about what was first asked, the others about what's new to the viewer. The PR's
  // description opens its main thread, but is no comment.
  const shown =
    thread.kind === 'code'
      ? view.messages[0]
      : [view.lastFromOthers, view.lastMessage].find(message => message && message.kind !== 'description')
  if (!shown) return null

  return {
    ref: { kind: 'comment', key: thread.key },
    section: 'comments',
    ticked: thread.kind === 'code' && view.state === 'needs_you',
    from: shown.actor?.login ?? null,
    place: placeOf(thread),
    preview: previewOf(shown.body),
  }
}

const fileName = (path: string) => path.split('/').pop() ?? path

/** "export.ts:20", as a comment has it, and "before this PR" for lines at base. */
function placeOfItemLines({ path, at, start, end }: CodeLines): string {
  const place = pathWithLines(fileName(path), { start, end })

  return at === 'base' ? `${place} before this PR` : place
}

/** The first lines or file an item points at, in plain text. An item may point at a comment only, or at nothing. */
function placeOfItem({ references }: Item, report: Report): string {
  const lines = references.find(reference => reference.kind === 'lines')
  if (lines) return placeOfItemLines(lines)

  const file = references.find(reference => reference.kind === 'file')
  return file ? fileName(file.path) : report.title
}

/** Settled items are left out. One the user agreed with is ticked, one that needs them is undecided. */
function sectionOfItem(item: Item): ItemSection | null {
  if (isSettled(item)) return null
  if (item.answer?.kind === 'agree') return 'agreed'

  return awaitsYou(item) ? 'undecided' : 'information'
}

function reportedItem(item: Item, report: Report): PickableItem | null {
  const section = sectionOfItem(item)
  if (!section) return null

  return {
    ref: { kind: 'item', key: item.key },
    section,
    ticked: section === 'agreed',
    from: item.labels.join(', ') || null,
    place: placeOfItem(item, report),
    preview: item.title,
  }
}

/** The newest report's items first, each report's in the order its agent reported them. */
function reportedItems(reports: readonly Report[], items: readonly Item[]): PickableItem[] {
  const newestFirst = [...reports].sort((a, b) => b.at.localeCompare(a.at))

  return newestFirst
    .flatMap(report => items.filter(item => item.reportKey === report.key).map(item => reportedItem(item, report)))
    .filter((item): item is PickableItem => item !== null)
}

/**
 * What an action can take along from a PR, in the list's order, and which of it starts ticked: the code
 * comments in state needs_you and the items the user agreed with. A thread whose code changed is in state
 * addressed, not needs_you, so the state alone keeps it unticked. Takes all of the PR's views, reports and
 * items, not a filtered list.
 */
export function pickableItems(
  views: readonly ThreadView[],
  reports: readonly Report[],
  items: readonly Item[],
): PickableItem[] {
  const listed = [...views.map(commentItem), ...reportedItems(reports, items)].filter(
    (item): item is PickableItem => item !== null,
  )

  const bySection = (a: PickableItem, b: PickableItem) =>
    SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)
  const tickedFirst = (a: PickableItem, b: PickableItem) => Number(b.ticked) - Number(a.ticked)

  return listed.sort((a, b) => bySection(a, b) || tickedFirst(a, b))
}
