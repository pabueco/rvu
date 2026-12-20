import type { ActionRun } from '@core/actions/run'
import { unknownTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { pointsAtLines, type CodeVersion, type Reference } from '@core/agents/references'
import {
  changedItem,
  changedReport,
  newItem,
  reporterName,
  respond,
  type Item,
  type Report,
} from '@core/agents/reports'
import { parseItem, parseReport, parseResponse, reportsText } from '@core/agents/reportTools'
import { commentsText } from '@core/agents/commentsText'
import { nowIso } from '~/lib/time'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'

// What rvu's tools do for an agent on a PR. What it reports is kept as it is: only a call's shape is checked. What's
// wrong with a call is thrown, for the agent to read.

type CodeNow = () => Promise<CodeVersion | null>

const recorded = (text: string): ToolReply => ({ text, isError: false })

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
export async function answerReporting(run: ActionRun, call: ToolCall, codeNow: CodeNow): Promise<ToolReply> {
  switch (call.tool) {
    case 'report':
      return startOrChangeReport(run, call.arguments, codeNow)
    case 'report_item':
      return addOrChangeItem(run, call.arguments, codeNow)
    case 'respond_to_item':
      return respondToItem(run, call.arguments, codeNow)
    default:
      return answerReading(run.prKey, call) ?? unknownTool(call)
  }
}

// Reading the code takes a moment, in which the user may answer an item or delete the report. So each of these reads
// it first, and then looks up what it changes, takes a key and saves without waiting for anything.

const codeOfLines = async (references: Reference[] | undefined, codeNow: CodeNow) =>
  pointsAtLines(references ?? []) ? codeNow() : null

async function startOrChangeReport(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<ToolReply> {
  const report = parseReport(args)
  const { saveReport, nextKeyOn } = useReports()

  if (report.kind === 'new') {
    const code = await codeNow()
    const { id: runId, prKey, actionName, agent, folder } = run
    const key = nextKeyOn(prKey, 'r')
    await saveReport({ ...report.fields, prKey, key, code, runId, actionName, agent, folder, at: nowIso() })
    return recorded(`Started ${key}. Add its items with report_item.`)
  }

  const code = await codeOfLines(report.fields.references, codeNow)
  await saveReport(changedReport(reportToChange(run.prKey, report.key), report.fields, code))
  return recorded(`Changed ${report.key}.`)
}

async function addOrChangeItem(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<ToolReply> {
  const item = parseItem(args)
  const { saveItem, nextKeyOn } = useReports()
  const { id: runId, prKey } = run
  const code = await codeOfLines(item.fields.references, codeNow)
  const at = nowIso()

  if (item.kind === 'new') {
    const { key: reportKey } = reportToChange(prKey, item.reportKey)
    const key = nextKeyOn(prKey, 'i')
    await saveItem(newItem(item.fields, { prKey, key, reportKey, runId, code, at }))
    return recorded(`Added ${key} to ${reportKey}.`)
  }

  await saveItem(changedItem(itemToChange(prKey, item.key), item.fields, { runId, code, at }))
  return recorded(`Changed ${item.key}.`)
}

/** To any item of any report on the PR. */
async function respondToItem(run: ActionRun, args: unknown, codeNow: CodeNow): Promise<ToolReply> {
  const { key, kind, note, references } = parseResponse(args)
  const code = await codeOfLines(references, codeNow)
  const agent = { id: run.agent?.id ?? null, name: reporterName(run) }

  const item = itemToChange(run.prKey, key)
  await useReports().saveItem(respond(item, { agent, kind, note, references, code, runId: run.id, at: nowIso() }))
  return recorded(`Recorded your response to ${key}.`)
}

/** The item as it is now. */
function itemToChange(prKey: string, key: string): Item {
  const item = useReports().itemOf(prKey, key)
  if (!item) throw new Error(`There's no item ${key} on this PR.`)

  return item
}

/** The report as it is now. Any agent on the PR may change it. */
function reportToChange(prKey: string, key: string): Report {
  const report = useReports().reportOf(prKey, key)
  if (!report) throw new Error(`There's no report ${key} on this PR.`)

  return report
}
