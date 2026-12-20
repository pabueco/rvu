// What a PR's Agent tab lists: agents' reports with their items, and the user's questions.
import { isUnread, lastActivity, type Conversation } from '../agents/conversation'
import { itemPlace } from '../agents/itemText'
import { markedFirst, type ItemReference } from '../agents/references'
import { awaitsYou, isSettled, itemStatus, type Item, type Report, type ResponseAgent } from '../agents/reports'
import { subjectLabel, subjectPlace } from '../agents/subject'
import { selectionId, type AgentSelection } from '../domain/agentSelection'
import type { ThreadView } from '../domain/threadView'
import { nextMatching } from './navigation'

export type ReportEntry = { kind: 'report'; report: Report; items: Item[] }
export type QuestionEntry = { kind: 'question'; conversation: Conversation }
export type AgentEntry = ReportEntry | QuestionEntry

/** What the pane beside the list shows. */
export type ShownEntry = AgentEntry | { kind: 'item'; item: Item; report: Report }

/** Whether the entry is a report with one of these keys. */
export const isReportOf = (entry: AgentEntry, keys: readonly string[]): entry is ReportEntry =>
  entry.kind === 'report' && keys.includes(entry.report.key)

/** An item's chat is shown with its item, not among the questions. */
const isQuestion = ({ subject }: Conversation) => subject.kind !== 'item'

const timeOf = (entry: AgentEntry): string =>
  entry.kind === 'report' ? entry.report.at : lastActivity(entry.conversation)

/**
 * The reports with the `inspected` keys first, in that order, then the rest newest first: a report by when it
 * started, a question by its last message.
 */
export function agentEntries(
  reports: readonly Report[],
  items: readonly Item[],
  conversations: readonly Conversation[],
  inspected: readonly string[],
): AgentEntry[] {
  const reportEntries = reports.map((report): ReportEntry => ({
    kind: 'report',
    report,
    items: items.filter(item => item.reportKey === report.key),
  }))
  const questionEntries = conversations
    .filter(isQuestion)
    .map((conversation): AgentEntry => ({ kind: 'question', conversation }))

  const first = inspected.flatMap(key => reportEntries.filter(entry => entry.report.key === key))
  const rest = [...reportEntries, ...questionEntries]
    .filter(entry => !isReportOf(entry, inspected))
    .sort((a, b) => timeOf(b).localeCompare(timeOf(a)))

  return [...first, ...rest]
}

/** With nothing in it that awaits the user. */
export const startsCollapsed = (items: readonly Item[]): boolean => !items.some(awaitsYou)

const itemsInView = (entry: AgentEntry, isCollapsed: (entry: AgentEntry) => boolean): Item[] =>
  entry.kind === 'report' && !isCollapsed(entry) ? entry.items : []

export const selectionOf = (entry: AgentEntry): AgentSelection =>
  entry.kind === 'report' ? { kind: 'report', key: entry.report.key } : { kind: 'question', id: entry.conversation.id }

/** What `j` and `k` step through: headings, the items of open reports, and questions. */
export function visibleRows(
  entries: readonly AgentEntry[],
  isCollapsed: (entry: AgentEntry) => boolean,
): AgentSelection[] {
  return entries.flatMap(entry => [
    selectionOf(entry),
    ...itemsInView(entry, isCollapsed).map(({ key }): AgentSelection => ({ kind: 'item', key })),
  ])
}

/** What a PR's list opens on: its first item in view that needs the user, else its first entry. */
export function firstToShow(
  entries: readonly AgentEntry[],
  isCollapsed: (entry: AgentEntry) => boolean,
): AgentSelection | null {
  const awaiting = entries.flatMap(entry => itemsInView(entry, isCollapsed)).find(awaitsYou)
  if (awaiting) return { kind: 'item', key: awaiting.key }

  const [first] = entries
  return first ? selectionOf(first) : null
}

/** What a selection shows, or null once it's gone. */
export function shownEntry(entries: readonly AgentEntry[], selection: AgentSelection): ShownEntry | null {
  if (selection.kind === 'question') {
    return entries.find(entry => entry.kind === 'question' && entry.conversation.id === selection.id) ?? null
  }

  const reports = entries.filter(entry => entry.kind === 'report')
  if (selection.kind === 'report') return reports.find(({ report }) => report.key === selection.key) ?? null

  for (const { report, items } of reports) {
    const item = items.find(({ key }) => key === selection.key)
    if (item) return { kind: 'item', item, report }
  }
  return null
}

/** The next item that needs the user, in a collapsed report too, wrapping around. */
export function nextAwaiting(entries: readonly AgentEntry[], current: AgentSelection | null): AgentSelection | null {
  const awaits = (row: AgentSelection) => {
    const shown = shownEntry(entries, row)
    return shown?.kind === 'item' && awaitsYou(shown.item)
  }

  const rows = visibleRows(entries, () => false)
  return nextMatching(rows, selectionId, current && selectionId(current), awaits)
}

/** An important item isn't in view while its report is collapsed, so the heading says there is one until it's settled. */
export function reportHeading(items: readonly Item[], collapsed: boolean): { needsYou: number; important: boolean } {
  return {
    needsYou: items.filter(awaitsYou).length,
    important: collapsed && items.some(item => item.important && !isSettled(item)),
  }
}

/** "jonas · session.ts:24", or only the author for a thread not on code. Null once the comment is gone. */
function commentPlace(
  references: readonly ItemReference[],
  threadOf: (key: string) => ThreadView | null,
): string | null {
  const comment = references.find(reference => reference.kind === 'comment')
  const view = comment && threadOf(comment.threadKey)
  if (!view) return null

  const author = view.messages[0]?.actor?.login ?? 'ghost'
  const place = subjectPlace({ kind: 'thread', threadKey: view.thread.key }, view.thread)
  return place ? `${author} · ${place}` : author
}

/**
 * "Bug · login.ts:41 · Agreed", "jonas · session.ts:24", "Done by Claude Code". `disagrees` is whether it ends in an
 * agent's disagreement.
 */
export function itemDetail(
  item: Item,
  threadOf: (key: string) => ThreadView | null,
  nameOf: (agent: ResponseAgent) => string,
): { text: string; disagrees: boolean } {
  const status = itemStatus(item, nameOf)
  if (isSettled(item)) return { text: status?.text ?? '', disagrees: false }

  const place = markedFirst(
    item.references,
    references => commentPlace(references, threadOf) ?? itemPlace({ references }),
  )
  const text = [item.labels.join(', '), place, status?.text].filter(part => part).join(' · ')
  return { text, disagrees: status?.disagrees ?? false }
}

export interface QuestionRow {
  question: string
  about: string
  unread: boolean
  at: string
}

export function questionRow(conversation: Conversation, threadOf: (key: string) => ThreadView | null): QuestionRow {
  const { subject } = conversation

  return {
    question: conversation.turns[0]?.question ?? '',
    about: subjectLabel(subject, subject.kind === 'thread' ? threadOf(subject.threadKey) : null),
    unread: isUnread(conversation),
    at: lastActivity(conversation),
  }
}
