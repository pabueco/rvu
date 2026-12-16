import { commentText, findingPlace } from '../agents/findingText'
import { sectionOf, sortFindings, type Finding } from '../agents/findings'
import { previewOf } from '../domain/preview'
import { fileOf } from '../domain/threadActivity'
import type { ThreadView } from '../domain/threadView'

/** A comment or finding an action was given to work on. */
export interface ItemRef {
  kind: 'comment' | 'finding'
  key: string
}

export type ItemSection = 'comments' | 'agreed' | 'undecided'

export const ITEM_SECTIONS: Record<ItemSection, string> = {
  comments: 'Open comments',
  agreed: 'Agreed',
  undecided: 'Not decided yet',
}

/** What the list of an action's items shows for one comment or finding. */
export interface PickableItem {
  ref: ItemRef
  section: ItemSection
  ticked: boolean
  author: string | null
  /** "session.ts:24", "Main thread", "Review". */
  place: string
  preview: string
}

export const itemId = (ref: ItemRef): string => `${ref.kind}:${ref.key}`

const SECTION_ORDER = Object.keys(ITEM_SECTIONS) as ItemSection[]

function commentItem(view: ThreadView): PickableItem | null {
  const { thread } = view
  if (thread.kind === 'description' || view.state === 'done' || view.state === 'resolved') return null

  // A code thread is about what was first asked, the others about what's new to the viewer.
  const shown = thread.kind === 'code' ? view.messages[0] : (view.lastFromOthers ?? view.lastMessage)
  if (!shown) return null

  return {
    ref: { kind: 'comment', key: thread.key },
    section: 'comments',
    ticked: thread.kind === 'code' && view.state === 'needs_you',
    author: shown.actor?.login ?? null,
    place: fileOf(thread) ?? (thread.kind === 'review_summary' ? 'Review' : 'Main thread'),
    preview: previewOf(shown.body),
  }
}

function findingItem(finding: Finding): PickableItem | null {
  const section = sectionOf(finding)
  if (section !== 'agreed' && section !== 'to-check') return null

  return {
    ref: { kind: 'finding', key: finding.key },
    section: section === 'agreed' ? 'agreed' : 'undecided',
    ticked: section === 'agreed',
    author: null,
    place: findingPlace(finding),
    preview: commentText(finding),
  }
}

/**
 * What an action can take along from one PR, in the list's order, and which of it starts ticked: the
 * code comments that need you and the findings the user agreed with. A comment whose code changed
 * since is Addressed, so it isn't ticked.
 */
export function pickableItems(views: readonly ThreadView[], findings: readonly Finding[]): PickableItem[] {
  const items = [...views.map(commentItem), ...sortFindings(findings).map(findingItem)].filter(
    (item): item is PickableItem => item !== null,
  )

  const rank = (item: PickableItem) => SECTION_ORDER.indexOf(item.section) * 2 + (item.ticked ? 0 : 1)
  return items.sort((a, b) => rank(a) - rank(b))
}
