import { commentText, findingPlace } from '../agents/findingText'
import { sectionOf, sortFindings, type Finding } from '../agents/findings'
import { previewOf } from '../domain/preview'
import { fileOf } from '../domain/threadActivity'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'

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
    author: shown.actor?.login ?? null,
    place: placeOf(thread),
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
 * What an action can take along from a PR, in the list's order, and which of it starts ticked: the
 * code comments in state needs_you and the findings the user agreed with. A thread whose code
 * changed is in state addressed, not needs_you, so the state alone keeps it unticked. Takes all of
 * the PR's views and findings, not a filtered list.
 */
export function pickableItems(views: readonly ThreadView[], findings: readonly Finding[]): PickableItem[] {
  const items = [...views.map(commentItem), ...sortFindings(findings).map(findingItem)].filter(
    (item): item is PickableItem => item !== null,
  )

  const bySection = (a: PickableItem, b: PickableItem) =>
    SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)
  const tickedFirst = (a: PickableItem, b: PickableItem) => Number(b.ticked) - Number(a.ticked)

  return items.sort((a, b) => bySection(a, b) || tickedFirst(a, b))
}
