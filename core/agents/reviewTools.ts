import type { ThreadView } from '../domain/threadView'
import type { McpTool } from './mcp'
import {
  checkRegions,
  fieldsOf,
  parseRegions,
  REGION_SCHEMA,
  type RegionInput,
  type RegionSource,
  type Version,
} from './regions'
import type { FindingKind } from './reviewType'

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

export type Severity = 'high' | 'medium' | 'low'

export interface FindingInput {
  title: string
  kind: string
  severity: Severity
  before: string
  now: string
  regions: RegionInput[]
  howToCheck: string
  unconfirmed: string
  /** A comments.json thread id the finding repeats. */
  thread: string | null
  /** An earlier finding's key it repeats. */
  sameAs: string | null
}

export type UpdateStatus = 'addressed' | 'still_there' | 'gone' | 'worse'

export interface UpdateInput {
  key: string
  status: UpdateStatus
  note: string
  regions: RegionInput[]
}

export type VerdictKind = 'doesnt-hold' | 'cant-tell'

export interface VerdictInput {
  thread: string
  verdict: VerdictKind
  reason: string
  regions: RegionInput[]
}

export interface FinishInput {
  summary: string
  notCovered: string
}

const MAX_TITLE = 120
const MAX_BEFORE_NOW = 600
const MAX_HOW_TO_CHECK = 400
const MAX_UNCONFIRMED = 400
const MAX_NOTE = 400
const MAX_REASON = 200
const MAX_SUMMARY = 600
const MAX_NOT_COVERED = 300
const MAX_REGIONS = 8
const SEVERITIES: readonly Severity[] = ['high', 'medium', 'low']
const UPDATE_STATUSES: readonly UpdateStatus[] = ['addressed', 'still_there', 'gone', 'worse']

const textSchema = (min: 0 | 1, maxLength: number, description?: string) => ({
  type: 'string',
  minLength: min,
  maxLength,
  ...(description ? { description } : {}),
})

const regionsSchema = (minItems: number) => ({
  type: 'array',
  minItems,
  maxItems: MAX_REGIONS,
  items: REGION_SCHEMA,
})

export function reportFindingTool(kinds: readonly FindingKind[]): McpTool {
  const meanings = kinds.map(kind => `${kind.name}: ${kind.meaning}`).join('; ')

  return {
    name: 'report_finding',
    description:
      "Report one finding: a problem this PR causes, as a claim the developer can check. Call it once per finding, as soon as you're sure of it. The first region is changed code, where a review comment would go.",
    inputSchema: {
      type: 'object',
      properties: {
        title: textSchema(1, MAX_TITLE, 'The problem, stated plainly.'),
        kind: { type: 'string', enum: kinds.map(kind => kind.name), description: `One of: ${meanings}` },
        severity: { type: 'string', enum: SEVERITIES },
        before: textSchema(1, MAX_BEFORE_NOW, 'What happened at BASE.'),
        now: textSchema(1, MAX_BEFORE_NOW, 'What happens at HEAD, in the same terms.'),
        regions: regionsSchema(1),
        howToCheck: textSchema(1, MAX_HOW_TO_CHECK, 'The quickest way to see it yourself, in a sentence or two.'),
        unconfirmed: textSchema(
          0,
          MAX_UNCONFIRMED,
          "Each step you inferred but couldn't confirm in code. Empty when every step is backed by a region.",
        ),
        thread: {
          type: 'string',
          description: 'The id of a thread in comments.json that raises the same problem.',
        },
        sameAs: {
          type: 'string',
          description: 'The key of an earlier finding in findings.json that this one repeats.',
        },
      },
      required: ['title', 'kind', 'severity', 'before', 'now', 'regions', 'howToCheck', 'unconfirmed'],
    },
  }
}

export const UPDATE_FINDING_TOOL: McpTool = {
  name: 'update_finding',
  description:
    'Say what became of an earlier finding from findings.json, by its key: addressed (with the code that fixes it), still_there, gone (the code it was about is no longer there), or worse (only for one the developer dismissed).',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', minLength: 1 },
      status: { type: 'string', enum: UPDATE_STATUSES },
      note: textSchema(1, MAX_NOTE),
      regions: regionsSchema(0),
    },
    required: ['key', 'status', 'note', 'regions'],
  },
}

export const CHECK_THREAD_TOOL: McpTool = {
  name: 'check_thread',
  description:
    "Your verdict on an open bot thread on code, when its point doesn't hold or you can't tell: the reason in one sentence, and the code that shows it. A point that holds is a finding instead.",
  inputSchema: {
    type: 'object',
    properties: {
      thread: { type: 'string', minLength: 1 },
      verdict: { type: 'string', enum: ['doesnt_hold', 'cant_tell'] },
      reason: textSchema(1, MAX_REASON),
      regions: regionsSchema(1),
    },
    required: ['thread', 'verdict', 'reason', 'regions'],
  },
}

export const FINISH_REVIEW_TOOL: McpTool = {
  name: 'finish_review',
  description:
    "Call once, at the end: what the PR does and what you found, in two or three sentences, and what you didn't cover and why.",
  inputSchema: {
    type: 'object',
    properties: {
      summary: textSchema(1, MAX_SUMMARY),
      notCovered: textSchema(
        0,
        MAX_NOT_COVERED,
        "What you didn't cover and why, as a phrase that follows 'Didn't cover', e.g. 'admin/report.ts, which uses these helpers but isn't in this PR'. Empty when you covered everything.",
      ),
    },
    required: ['summary', 'notCovered'],
  },
}

/** Kind matched case-insensitively and returned in the type's spelling. */
export function parseFinding(args: unknown, kinds: readonly FindingKind[]): Parsed<FindingInput> {
  const input = fieldsOf(args)
  const title = textOf(input.title)
  const kindName = textOf(input.kind).trim()
  const kind = kinds.find(candidate => candidate.name.trim().toLowerCase() === kindName.toLowerCase())
  const severity = SEVERITIES.find(candidate => candidate === input.severity)
  const before = textOf(input.before)
  const now = textOf(input.now)
  const howToCheck = textOf(input.howToCheck)
  const unconfirmed = textOf(input.unconfirmed)
  const regions = parseRegions(input.regions, 'regions', { min: 1, max: MAX_REGIONS })
  const errors: string[] = []

  errors.push(...lengthErrors('title', title, MAX_TITLE, 'state the problem plainly'))

  if (!kind) {
    errors.push(`kind "${kindName}" isn't one of this review's kinds: ${kinds.map(item => item.name).join(', ')}.`)
  }

  if (!severity) errors.push('severity must be "high", "medium" or "low".')
  errors.push(...lengthErrors('before', before, MAX_BEFORE_NOW, 'say what happened at BASE'))
  errors.push(...lengthErrors('now', now, MAX_BEFORE_NOW, 'say what happens at HEAD'))
  errors.push(...lengthErrors('howToCheck', howToCheck, MAX_HOW_TO_CHECK, 'say how to see it yourself'))
  errors.push(...lengthErrors('unconfirmed', unconfirmed, MAX_UNCONFIRMED, null))
  errors.push(...regions.errors)

  if (errors.length > 0 || !kind || !severity) return failed(errors)

  return {
    ok: true,
    value: {
      title,
      kind: kind.name,
      severity,
      before,
      now,
      regions: regions.regions,
      howToCheck,
      unconfirmed,
      thread: textOrNull(input.thread),
      sameAs: textOrNull(input.sameAs),
    },
  }
}

export function parseUpdate(args: unknown): Parsed<UpdateInput> {
  const input = fieldsOf(args)
  const key = textOf(input.key)
  const status = UPDATE_STATUSES.find(candidate => candidate === input.status)
  const note = textOf(input.note)
  const regions = parseRegions(input.regions, 'regions', { min: 0, max: MAX_REGIONS })
  const errors: string[] = []

  if (key === '') errors.push('key is missing: the key of the earlier finding.')
  if (!status) errors.push('status must be "addressed", "still_there", "gone" or "worse".')
  errors.push(...lengthErrors('note', note, MAX_NOTE, 'say what you found'))
  errors.push(...regions.errors)

  if (errors.length > 0 || !status) return failed(errors)

  return { ok: true, value: { key, status, note, regions: regions.regions } }
}

export function parseVerdict(args: unknown): Parsed<VerdictInput> {
  const input = fieldsOf(args)
  const thread = textOf(input.thread)
  const verdict = input.verdict === 'doesnt_hold' ? 'doesnt-hold' : input.verdict === 'cant_tell' ? 'cant-tell' : null
  const reason = textOf(input.reason)
  const regions = parseRegions(input.regions, 'regions', { min: 1, max: MAX_REGIONS })
  const errors: string[] = []

  if (thread === '') errors.push('thread is missing: the id of the thread in comments.json.')
  if (!verdict) errors.push('verdict must be "doesnt_hold" or "cant_tell".')
  errors.push(...lengthErrors('reason', reason, MAX_REASON, 'say why in one sentence'))
  errors.push(...regions.errors)

  if (errors.length > 0 || !verdict) return failed(errors)

  return { ok: true, value: { thread, verdict, reason, regions: regions.regions } }
}

export function parseFinish(args: unknown): Parsed<FinishInput> {
  const input = fieldsOf(args)
  const summary = textOf(input.summary)
  const notCovered = textOf(input.notCovered)
  const errors = [
    ...lengthErrors('summary', summary, MAX_SUMMARY, 'say what the PR does and what you found'),
    ...lengthErrors('notCovered', notCovered, MAX_NOT_COVERED, null),
  ]

  if (errors.length > 0) return failed(errors)

  return { ok: true, value: { summary, notCovered } }
}

/** The regions checked, and the first one changed in the PR. */
export function checkFindingRegions(
  regions: readonly RegionInput[],
  sourceOf: (path: string, at: Version) => RegionSource,
): ReturnType<typeof checkRegions> {
  const checked = checkRegions(regions, sourceOf)
  if (!checked.ok || checked.regions[0]?.changed !== false) return checked

  return {
    ok: false,
    errors: [
      "regions[0] isn't changed in this PR. The first region is where a review comment would go: point it at lines the PR changes.",
    ],
  }
}

/** Null when the update fits the finding the key names; else why not. */
export function checkUpdate(
  update: UpdateInput,
  sectionOfKey: (key: string) => 'to-check' | 'agreed' | 'addressed' | 'dismissed' | null,
): string | null {
  const { key, status } = update
  const section = sectionOfKey(key)

  if (section === null) return `${key} isn't an earlier finding of this PR.`
  if (section === 'addressed') return `${key} is addressed already.`
  if (status === 'worse' && section !== 'dismissed') return 'worse is only for findings the developer dismissed.'

  if (section === 'dismissed' && status !== 'worse') {
    return `${key} was dismissed: use worse only if the PR made it clearly worse, else leave it.`
  }

  if (status === 'addressed' && update.regions.length === 0) {
    return 'addressed needs the code that fixes it in regions.'
  }

  return null
}

/** An unresolved thread on code whose first message is a bot's. */
export function isOpenBotThread(view: ThreadView): boolean {
  return !view.thread.isResolved && view.thread.kind === 'code' && view.messages[0]?.actor?.kind === 'bot'
}

export function checkVerdictThread(threadKey: string, views: readonly ThreadView[]): string | null {
  const view = views.find(candidate => candidate.thread.key === threadKey)
  if (view && isOpenBotThread(view)) return null

  return `${threadKey} isn't an open bot thread on code in comments.json. Give verdicts only on those.`
}

export const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

export const textOrNull = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

/** What's wrong with a text field's length. `missingHint` is null for a field that may be empty. */
export function lengthErrors(name: string, text: string, max: number, missingHint: string | null): string[] {
  if (text.trim() === '' && missingHint !== null) return [`${name} is missing: ${missingHint}.`]
  if (text.length > max) return [`${name} is ${text.length} characters; keep it to ${max}.`]

  return []
}

export const failed = (errors: string[]): { ok: false; error: string } => ({ ok: false, error: errors.join('\n') })
