// What agents report on a PR: reports with items, and the answers to them. rvu keeps what they say and checks none of it.
import type { Draft } from '../drafts/drafts'
import type { RunAgent } from './agent'
import { pointsAtLines, type CodeVersion, type ItemReference, type Reference } from './references'

export interface ReportFields {
  title: string
  introduction: string
  references: Reference[]
}

export interface Report extends ReportFields {
  prKey: string
  key: string // 'r1', numbered per PR
  /** The code its references are at. Null when rvu couldn't tell. */
  code: CodeVersion | null
  /** The run that started it. It may be trimmed, so what Continue and a chat need is here too. */
  runId: string
  actionName: string
  agent: RunAgent | null
  folder: string | null
  at: string
  readAt: string | null
}

/** `note` is always the user's, also when an agent did what they agreed with. */
export type ItemAnswer =
  | { kind: 'agree' | 'dismiss'; note: string; at: string }
  /** `by` is the agent that marked it, with what it says happened, or null for the user. */
  | { kind: 'done'; note: string; at: string; by: { name: string; note: string } | null }

export interface ItemFields {
  title: string
  text: string
  references: ItemReference[]
  labels: string[]
  needsYou: boolean
  important: boolean
}

export interface Item extends ItemFields {
  prKey: string
  key: string // 'i1', numbered per PR
  reportKey: string
  /** The run that last reported it. */
  runId: string
  code: CodeVersion | null
  /** When it was last reported. */
  at: string
  answer: ItemAnswer | null
  /** The comment or reply drafted from it. It may be sent or dropped since. */
  draft: DraftRef | null
}

/** A thread's replies all have the thread's key, so when it was started says which one it is. */
export type DraftRef = Pick<Draft, 'threadKey' | 'createdAt'>

/** Who reported it: the agent, or the action for a command, whose agent rvu doesn't know. */
export const reporterName = ({ agent, actionName }: Pick<Report, 'agent' | 'actionName'>): string =>
  agent?.name ?? actionName

/** `keys` has the deleted ones too, so none is used twice. */
export function nextKey(prefix: 'r' | 'i', keys: readonly string[]): string {
  const numbers = keys.filter(key => key.startsWith(prefix)).map(key => Number(key.slice(1)))

  return `${prefix}${Math.max(0, ...numbers) + 1}`
}

export function newReport(fields: ReportFields, from: Omit<Report, keyof ReportFields | 'readAt'>): Report {
  return { ...fields, ...from, readAt: null }
}

/** The code that references are at after a change: the old one, unless the change points at new lines. */
const codeAfter = (old: CodeVersion | null, references: Reference[] | undefined, now: CodeVersion | null) =>
  pointsAtLines(references ?? []) ? now : old

/** What's left out stays. `code` replaces the old one only when the new references point at lines. */
export function changedReport(report: Report, fields: Partial<ReportFields>, code: CodeVersion | null): Report {
  return { ...report, ...fields, code: codeAfter(report.code, fields.references, code) }
}

export function newItem(
  fields: ItemFields,
  from: Pick<Item, 'prKey' | 'key' | 'reportKey' | 'runId' | 'code' | 'at'>,
): Item {
  return { ...fields, ...from, answer: null, draft: null }
}

/** As `changedReport`, and the user's answer stays. */
export function changedItem(item: Item, fields: Partial<ItemFields>, by: Pick<Item, 'runId' | 'code' | 'at'>): Item {
  return { ...item, ...fields, ...by, code: codeAfter(item.code, fields.references, by.code) }
}

/** Only the session that made it, or its run if it has none. */
export function mayChange(report: Report, by: { runId: string; sessionId: string | null }): boolean {
  const owner = report.agent?.sessionId

  return owner ? by.sessionId === owner : by.runId === report.runId
}

/** It needs the user, and has no answer. */
export const awaitsYou = (item: Item): boolean => item.needsYou && item.answer === null

/** It's done or dismissed. */
export const isSettled = ({ answer }: Item): boolean => answer?.kind === 'done' || answer?.kind === 'dismiss'

/** Whether the agent marked it to show under this comment. */
export const isShownUnder = ({ references }: Item, threadKey: string): boolean =>
  references.some(reference => reference.kind === 'comment' && reference.threadKey === threadKey && reference.showHere)

/** What the user wrote with the answer. */
export const noteOf = ({ answer }: Item): string => answer?.note ?? ''

/** The same answer again takes it back. Another one keeps the note. */
export function toggleAnswer(item: Item, kind: ItemAnswer['kind'], at: string): Item {
  if (item.answer?.kind === kind) return { ...item, answer: null }

  const note = noteOf(item)
  return { ...item, answer: kind === 'done' ? { kind, note, at, by: null } : { kind, note, at } }
}

/** Sets the user's note. An item without an answer has none. */
export function withNote(item: Item, note: string): Item {
  return item.answer ? { ...item, answer: { ...item.answer, note } } : item
}

/** A comment drafted from it agrees with it too, unless it isn't answered as it was `before` drafting. */
export function withDraft(item: Item, { threadKey, createdAt }: DraftRef, before: ItemAnswer | null, at: string): Item {
  const agrees = item.answer === before && before?.kind !== 'agree'

  return { ...(agrees ? toggleAnswer(item, 'agree', at) : item), draft: { threadKey, createdAt } }
}

/** An agent's word that it's done, which keeps the user's note. What the user marked done themselves stays theirs. */
export function markDone(
  item: Item,
  by: { name: string; note: string; at: string },
): { ok: true; item: Item } | { ok: false; error: string } {
  const { answer } = item
  if (answer?.kind === 'dismiss') {
    return { ok: false, error: `The developer dismissed ${item.key}. Leave it as it is.` }
  }
  if (answer?.kind === 'done' && answer.by === null) return { ok: true, item }

  const { name, note, at } = by
  return { ok: true, item: { ...item, answer: { kind: 'done', note: noteOf(item), at, by: { name, note } } } }
}

export const isIn = (item: Item, { prKey, key }: Report): boolean => item.prKey === prKey && item.reportKey === key

const reportOf = (item: Item, reports: readonly Report[]): Report | null =>
  reports.find(report => isIn(item, report)) ?? null

/** The run's own report, else the one it last reported an item to. */
export function reportOfRun(runId: string, reports: readonly Report[], items: readonly Item[]): Report | null {
  const own = reports.findLast(report => report.runId === runId)
  if (own) return own

  const reported = items.filter(item => item.runId === runId).sort((a, b) => a.at.localeCompare(b.at))
  const last = reported.at(-1)
  return last ? reportOf(last, reports) : null
}

/** The run that started it, and those that reported its items, as a session that went on has more than one. */
export function runsOfReport(report: Report, items: readonly Item[]): ReadonlySet<string> {
  return new Set([report.runId, ...items.filter(item => isIn(item, report)).map(({ runId }) => runId)])
}

/** The runs whose items need the user and came after they last looked at the report. */
export function runsWithNews(reports: readonly Report[], items: readonly Item[]): ReadonlySet<string> {
  const cameSince = (item: Item) => {
    const report = reportOf(item, reports)
    return report !== null && (report.readAt === null || item.at > report.readAt)
  }

  return new Set(items.filter(item => awaitsYou(item) && cameSince(item)).map(({ runId }) => runId))
}
