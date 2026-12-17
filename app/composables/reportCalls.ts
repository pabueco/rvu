import type { ActionRun } from '@core/actions/run'
import { refused, unknownTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { pointsAtLines, type CodeVersion, type Reference } from '@core/agents/references'
import {
  changedItem,
  changedReport,
  markDone,
  mayChange,
  newItem,
  newReport,
  reporterName,
  type Report,
} from '@core/agents/reports'
import { parseDone, parseItem, parseReport, reportsText } from '@core/agents/reportTools'
import { commentsText } from '@core/agents/commentsText'
import { nowIso } from '~/lib/time'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'

// What rvu's tools do for an agent on a PR. What it reports is kept as it is: only a call's shape is checked.

type CodeNow = () => Promise<CodeVersion | null>

interface Answered {
  reply: ToolReply
  /** It started, changed or marked something. */
  reported: boolean
}

const turnedAway = (...errors: string[]): Answered => ({ reply: refused(errors.join('\n')), reported: false })

const recorded = (text: string): Answered => ({ reply: { text, isError: false }, reported: true })

/** For any agent on the PR. Null for a tool that doesn't only read. */
export function answerReading(prKey: string, call: ToolCall): ToolReply | null {
  switch (call.tool) {
    case 'list_reports': {
      const { reportsOf, itemsOf } = useReports()
      return { text: reportsText(reportsOf(prKey), itemsOf(prKey)), isError: false }
    }
    case 'list_comments': {
      const { threadsOfPr, viewer } = useWorkspace()
      return { text: commentsText(threadsOfPr(prKey), viewer.value?.login ?? ''), isError: false }
    }
    default:
      return null
  }
}

/** `codeNow` is asked only when a report starts or a call points at lines. */
export async function answerReporting(run: ActionRun, call: ToolCall, codeNow: CodeNow): Promise<Answered> {
  switch (call.tool) {
    case 'report':
      return startOrChangeReport(run, call.arguments, codeNow)
    case 'report_item':
      return addOrChangeItem(run, call.arguments, codeNow)
    case 'mark_done':
      return markItemDone(run, call.arguments)
    default:
      return { reply: answerReading(run.prKey, call) ?? unknownTool(call), reported: false }
  }
}

// Reading the code takes a moment, in which the user may answer an item or delete the report. So each of these reads
// it first, and then looks up what it changes, takes a key and saves without waiting for anything.

const codeOfLines = async (references: Reference[] | undefined, codeNow: CodeNow) =>
  pointsAtLines(references ?? []) ? codeNow() : null

async function startOrChangeReport(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<Answered> {
  const parsed = parseReport(args)
  if (!parsed.ok) return turnedAway(...parsed.errors)

  const { saveReport, nextKeyOn } = useReports()
  const { value } = parsed
  if (value.kind === 'new') {
    const code = await codeNow()
    const { id: runId, prKey, actionName, agent, folder } = run
    const key = nextKeyOn(prKey, 'r')
    await saveReport(newReport(value.fields, { prKey, key, code, runId, actionName, agent, folder, at: nowIso() }))
    return recorded(`Started ${key}. Add its items with report_item.`)
  }

  const code = await codeOfLines(value.fields.references, codeNow)
  const own = ownReport(run, value.key)
  if (!own.ok) return turnedAway(own.error)

  await saveReport(changedReport(own.report, value.fields, code))
  return recorded(`Changed ${value.key}.`)
}

async function addOrChangeItem(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<Answered> {
  const parsed = parseItem(args)
  if (!parsed.ok) return turnedAway(...parsed.errors)

  const { saveItem, itemOf, nextKeyOn } = useReports()
  const { value } = parsed
  const { id: runId, prKey } = run
  const code = await codeOfLines(value.fields.references, codeNow)
  const at = nowIso()

  if (value.kind === 'new') {
    const own = ownReport(run, value.reportKey)
    if (!own.ok) return turnedAway(own.error)

    const key = nextKeyOn(prKey, 'i')
    await saveItem(newItem(value.fields, { prKey, key, reportKey: value.reportKey, runId, code, at }))
    return recorded(`Added ${key} to ${value.reportKey}.`)
  }

  const item = itemOf(prKey, value.key)
  if (!item) return turnedAway(noItem(value.key))
  const own = ownReport(run, item.reportKey)
  if (!own.ok) return turnedAway(own.error)

  await saveItem(changedItem(item, value.fields, { runId, code, at }))
  return recorded(`Changed ${value.key}.`)
}

/** In any report on the PR. */
async function markItemDone(run: ActionRun, args: unknown): Promise<Answered> {
  const parsed = parseDone(args)
  if (!parsed.ok) return turnedAway(...parsed.errors)

  const { saveItem, itemOf } = useReports()
  const { key, note } = parsed.value
  const item = itemOf(run.prKey, key)
  if (!item) return turnedAway(noItem(key))

  const marked = markDone(item, { name: reporterName(run), note, at: nowIso() })
  if (!marked.ok) return turnedAway(marked.error)

  await saveItem(marked.item)
  return recorded(`Marked ${key} done.`)
}

const noItem = (key: string) => `There's no item ${key} on this PR.`

/** The report as it is now, if the run may change it. */
function ownReport(run: ActionRun, key: string): { ok: true; report: Report } | { ok: false; error: string } {
  const found = useReports().reportOf(run.prKey, key)
  if (!found) return { ok: false, error: `There's no report ${key} on this PR.` }
  if (!mayChange(found, { runId: run.id, sessionId: run.agent?.sessionId ?? null })) {
    return { ok: false, error: `${key} belongs to another session. Start a report of your own.` }
  }

  return { ok: true, report: found }
}
