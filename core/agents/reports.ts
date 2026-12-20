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
}

export type ResponseKind = 'agree' | 'disagree' | 'done'

/** Who responded: an agent of rvu's by id, or by name for one rvu doesn't know, as a command's. */
export interface ResponseAgent {
  id: string | null
  name: string
}

/** What an agent said about an item. It has one per item, its newest. */
export interface AgentResponse {
  agent: ResponseAgent
  kind: ResponseKind
  note: string
  references: Reference[]
  /** The code it read, as an item's `code`. */
  code: CodeVersion | null
  runId: string
  at: string
}

/** The user's own. Agents respond instead. */
export interface ItemAnswer {
  kind: 'agree' | 'done' | 'dismiss'
  note: string
  at: string
}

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
  responses: AgentResponse[]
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
  return { ...fields, ...from, answer: null, responses: [], draft: null }
}

/** As `changedReport`, and the user's answer stays. */
export function changedItem(item: Item, fields: Partial<ItemFields>, by: Pick<Item, 'runId' | 'code' | 'at'>): Item {
  return { ...item, ...fields, ...by, code: codeAfter(item.code, fields.references, by.code) }
}

/** An agent says it isn't right. */
export const disagrees = ({ responses }: Item): boolean => responses.some(({ kind }) => kind === 'disagree')

/** It needs the user, or an agent disagrees, and it has no answer and isn't settled. */
export const awaitsYou = (item: Item): boolean =>
  (item.needsYou || disagrees(item)) && item.answer === null && !isSettled(item)

/** The user answered done or dismiss, or an agent responded done. */
export const isSettled = (item: Item): boolean => {
  const outcome = itemOutcome(item)
  return outcome === 'done' || outcome === 'dismiss'
}

type StatusSource = { by: 'user'; answer: ItemAnswer } | { by: 'agent'; response: AgentResponse }

/**
 * Whose word the row shows: the user's done or dismiss, else an agent's done, else the user's agreement, else the
 * newest response.
 */
function statusSource({ answer, responses }: Item): StatusSource | null {
  if (answer?.kind === 'done' || answer?.kind === 'dismiss') return { by: 'user', answer }

  const done = responses.findLast(({ kind }) => kind === 'done')
  if (done) return { by: 'agent', response: done }
  if (answer) return { by: 'user', answer }

  // `respond` appends, so the last one is the newest.
  const newest = responses.at(-1)
  return newest ? { by: 'agent', response: newest } : null
}

/** What the item's row shows it as: the user's answer, or an agent's done. An agent's agree or disagree isn't one. */
export function itemOutcome(item: Item): ItemAnswer['kind'] | null {
  const source = statusSource(item)
  if (source?.by === 'user') return source.answer.kind

  return source?.response.kind === 'done' ? 'done' : null
}

function answerText({ kind }: ItemAnswer): string {
  switch (kind) {
    case 'agree':
      return 'Agreed'
    case 'dismiss':
      return 'Dismissed'
    case 'done':
      return 'Done'
  }
}

export function responseText({ kind, agent }: AgentResponse, nameOf: (agent: ResponseAgent) => string): string {
  switch (kind) {
    case 'agree':
      return `${nameOf(agent)} agrees`
    case 'disagree':
      return `${nameOf(agent)} disagrees`
    case 'done':
      return `Done by ${nameOf(agent)}`
  }
}

/** As the row shows the item. It's the last part of the row and the line under a comment or item. */
export function itemStatus(
  item: Item,
  nameOf: (agent: ResponseAgent) => string,
): { text: string; disagrees: boolean } | null {
  const source = statusSource(item)
  if (!source) return null
  if (source.by === 'user') return { text: answerText(source.answer), disagrees: false }

  const { response } = source
  return { text: responseText(response, nameOf), disagrees: response.kind === 'disagree' }
}

/** What an item can be shown under: a comment of the PR, or another item. */
export type ShownPlace = { kind: 'comment'; threadKey: string } | { kind: 'item'; itemKey: string }

/** Whether the agent marked it to show under this comment or item. */
export const isShownUnder = ({ references }: Item, place: ShownPlace): boolean =>
  references.some(reference => {
    if (!reference.showHere) return false

    return place.kind === 'comment'
      ? reference.kind === 'comment' && reference.threadKey === place.threadKey
      : reference.kind === 'item' && reference.itemKey === place.itemKey
  })

/** What the user wrote with the answer. */
export const noteOf = ({ answer }: Item): string => answer?.note ?? ''

/** The same answer again takes it back. Another one keeps the note. */
export function toggleAnswer(item: Item, kind: ItemAnswer['kind'], at: string): Item {
  if (item.answer?.kind === kind) return { ...item, answer: null }

  const note = noteOf(item)
  return { ...item, answer: { kind, note, at } }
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

const isSameAgent = (a: ResponseAgent, b: ResponseAgent): boolean =>
  a.id === null && b.id === null ? a.name === b.name : a.id === b.id

/** An agent's response replaces its earlier one. What the user dismissed can't be done, which the agent reads as an error. */
export function respond(item: Item, response: AgentResponse): Item {
  if (response.kind === 'done' && item.answer?.kind === 'dismiss') {
    throw new Error(`The developer dismissed ${item.key}. Leave it as it is.`)
  }

  const others = item.responses.filter(({ agent }) => !isSameAgent(agent, response.agent))
  return { ...item, responses: [...others, response] }
}

/** An item saved before responses had none. An agent's done answer becomes a response, and the user's note an agreement. */
export function storedItem(stored: unknown): Item {
  const { answer, responses, ...item } = stored as Omit<Item, 'answer' | 'responses'> & {
    answer: (ItemAnswer & { by?: { name: string; note: string } | null }) | null
    responses?: AgentResponse[]
  }
  if (!answer) return { ...item, answer: null, responses: responses ?? [] }

  const { by, ...userAnswer } = answer
  if (!by) return { ...item, answer: userAnswer, responses: responses ?? [] }

  const done: AgentResponse = {
    agent: { id: null, name: by.name },
    kind: 'done',
    note: by.note,
    references: [],
    code: null,
    runId: item.runId,
    at: answer.at,
  }
  const agreement: ItemAnswer | null = answer.note ? { kind: 'agree', note: answer.note, at: answer.at } : null
  return { ...item, answer: agreement, responses: [...(responses ?? []), done] }
}

export const isIn = (item: Item, { prKey, key }: Report): boolean => item.prKey === prKey && item.reportKey === key

/** The run's own report, else the one it last reported an item to, else the one it last responded to an item of. */
export function reportOfRun(runId: string, reports: readonly Report[], items: readonly Item[]): Report | null {
  const own = reports.findLast(report => report.runId === runId)
  if (own) return own

  const reported = items.filter(item => item.runId === runId).sort((a, b) => a.at.localeCompare(b.at))
  const lastReported = reported.at(-1)
  if (lastReported) return reports.find(report => isIn(lastReported, report)) ?? null

  const responded = items
    .flatMap(item => item.responses.filter(response => response.runId === runId).map(({ at }) => ({ item, at })))
    .sort((a, b) => a.at.localeCompare(b.at))
  const lastResponded = responded.at(-1)
  return (lastResponded && reports.find(report => isIn(lastResponded.item, report))) ?? null
}

/** The run that started it, and those that reported or responded to its items, as a session that went on has more than one. */
export function runsOfReport(report: Report, items: readonly Item[]): ReadonlySet<string> {
  const ofItems = items
    .filter(item => isIn(item, report))
    .flatMap(item => [item.runId, ...item.responses.map(({ runId }) => runId)])

  return new Set([report.runId, ...ofItems])
}
