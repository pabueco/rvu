import type { ActionRun } from '@core/actions/run'
import { unknownTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { pointsAtLines, type CodeVersion, type Reference } from '@core/agents/references'
import {
  changedItem,
  changedReport,
  markDone,
  mayChange,
  newItem,
  newReport,
  reporterName,
  type Item,
  type Report,
} from '@core/agents/reports'
import { parseDone, parseItem, parseReport, reportsText } from '@core/agents/reportTools'
import { commentsText } from '@core/agents/commentsText'
import { nowIso } from '~/lib/time'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'

// What rvu's tools do for an agent on a PR. What it reports is kept as it is: only a call's shape is checked. What's
// wrong with a call is thrown, for the agent to read.

type CodeNow = () => Promise<CodeVersion | null>

interface Answered {
  reply: ToolReply
  /** It started, changed or marked something. */
  reported: boolean
}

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
  const report = parseReport(args)
  const { saveReport, nextKeyOn } = useReports()

  if (report.kind === 'new') {
    const code = await codeNow()
    const { id: runId, prKey, actionName, agent, folder } = run
    const key = nextKeyOn(prKey, 'r')
    await saveReport(newReport(report.fields, { prKey, key, code, runId, actionName, agent, folder, at: nowIso() }))
    return recorded(`Started ${key}. Add its items with report_item.`)
  }

  const code = await codeOfLines(report.fields.references, codeNow)
  await saveReport(changedReport(ownReport(run, report.key), report.fields, code))
  return recorded(`Changed ${report.key}.`)
}

async function addOrChangeItem(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<Answered> {
  const item = parseItem(args)
  const { saveItem, nextKeyOn } = useReports()
  const { id: runId, prKey } = run
  const code = await codeOfLines(item.fields.references, codeNow)
  const at = nowIso()

  if (item.kind === 'new') {
    const { key: reportKey } = ownReport(run, item.reportKey)
    const key = nextKeyOn(prKey, 'i')
    await saveItem(newItem(item.fields, { prKey, key, reportKey, runId, code, at }))
    return recorded(`Added ${key} to ${reportKey}.`)
  }

  const before = itemToChange(prKey, item.key)
  ownReport(run, before.reportKey)
  await saveItem(changedItem(before, item.fields, { runId, code, at }))
  return recorded(`Changed ${item.key}.`)
}

/** In any report on the PR. */
async function markItemDone(run: ActionRun, args: unknown): Promise<Answered> {
  const { key, note } = parseDone(args)
  const item = itemToChange(run.prKey, key)

  await useReports().saveItem(markDone(item, { name: reporterName(run), note, at: nowIso() }))
  return recorded(`Marked ${key} done.`)
}

/** The item as it is now. */
function itemToChange(prKey: string, key: string): Item {
  const item = useReports().itemOf(prKey, key)
  if (!item) throw new Error(`There's no item ${key} on this PR.`)

  return item
}

/** The report as it is now, if the run may change it. */
function ownReport(run: ActionRun, key: string): Report {
  const report = useReports().reportOf(run.prKey, key)
  if (!report) throw new Error(`There's no report ${key} on this PR.`)
  if (!mayChange(report, { runId: run.id, sessionId: run.agent?.sessionId ?? null })) {
    throw new Error(`${key} belongs to another session. Start a report of your own.`)
  }

  return report
}
