import { prEnv } from '@core/actions/env'
import { mcpConfig, refused, reportedSession, type McpTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { agentEnv, type AgentRunValues } from '@core/agents/variables'
import type { PullRequest } from '@core/domain/types'
import { errorText } from '~/lib/errorText'
import { agentRunDirWrite, agentRunStart, mcpClose, mcpOpen, mcpPort, mcpReply, onMcpCall } from '~/platform/agents'
import { runStart, runStartPiped } from '~/platform/runs'

/** What a run does with its agent's calls of rvu's tools. */
export interface CallAnswers {
  onCall: (call: ToolCall) => Promise<ToolReply>
  /** The agent named a session of its own, which is the one to continue. At most once a run. */
  onSession: (sessionId: string) => Promise<void>
}

export interface ProcessStart {
  runId: string
  pr: PullRequest
  command: string
  folder: string
  sessionId: string
  tools: readonly McpTool[]
  answers: CallAnswers
  /** Written into the run's folder, beside its `mcp.json`. */
  files: Record<string, string>
  /** Over the PR's and the run's own variables. */
  env: Record<string, string>
  /**
   * A terminal of this size, or a prompt on stdin, which can name the run's folder. `inPanel` is an action's run, which
   * the run panel lists and shows the output of, rather than a question's.
   */
  input:
    | { kind: 'terminal'; cols: number; rows: number }
    | { kind: 'stdin'; text: (runDir: string) => string; inPanel: boolean }
  /** Just before it starts, with nothing awaited between. False when it's no longer wanted. */
  onStart?: () => boolean
}

/** A run whose calls are answered, until it ends. */
interface AnsweredRun extends CallAnswers {
  /** The session rvu knows it by, if any. */
  sessionId: string | null
  /** The agent named its session, which it does on every call. */
  sessionHeard: boolean
  /** Settles once every call so far has its answer. */
  answered: Promise<unknown>
}

const answeredRuns = new Map<string, AnsweredRun>()

/** 32 random bytes as hex: the run's MCP URL is all an agent needs to call rvu's tools. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Writes the run's folder, whose `mcp.json` names an address for rvu's tools. Nothing answers there until it's opened. */
async function writeRunDir(runId: string, sessionId: string, files: Record<string, string>) {
  const token = newToken()
  const mcpUrl = `http://127.0.0.1:${await mcpPort()}/mcp/${token}`
  const runDir = await agentRunDirWrite(runId, { ...files, 'mcp.json': mcpConfig(mcpUrl) })
  const values: AgentRunValues = { sessionId, mcpUrl, mcpConfig: `${runDir}/mcp.json`, runDir }

  return { token, values }
}

/** In place of a run's id, for the folder that sessions outside rvu share. It's kept, as a copied command names it. */
export const OUTSIDE_RUN = 'outside'

/** What a session that goes on outside rvu gets: an address that's never opened, as rvu hears nothing of it. */
export async function outsideValues(sessionId: string): Promise<AgentRunValues> {
  const { values } = await writeRunDir(OUTSIDE_RUN, sessionId, {})
  return values
}

/** Opens the run's address for rvu's tools, writes its folder and starts it. False when it wasn't wanted any more. */
export async function startProcess(start: ProcessStart): Promise<boolean> {
  const { runId } = start
  const { token, values } = await writeRunDir(runId, start.sessionId, start.files)
  await mcpOpen(token, runId, [...start.tools])

  if (start.onStart && !start.onStart()) {
    await processEnded(runId)
    return false
  }

  // Before it starts, so its first call can't come too early.
  answerCallsOf(runId, start.sessionId, start.answers)
  try {
    await spawn(start, values)
  } catch (e) {
    await processEnded(runId)
    throw e
  }
  return true
}

function spawn(start: ProcessStart, values: AgentRunValues): Promise<void> {
  const { runId, command, input } = start
  const spec = {
    runId,
    command,
    cwd: start.folder,
    env: {
      ...prEnv(start.pr),
      ...agentEnv(values),
      ...start.env,
    },
  }

  if (input.kind === 'terminal') return runStart({ ...spec, cols: input.cols, rows: input.rows })

  const piped = { ...spec, stdin: input.text(values.runDir) }
  return input.inPanel ? runStartPiped(piped) : agentRunStart(piped)
}

/** For a run that outlived the page that started it. */
export function answerCallsOf(runId: string, sessionId: string | null, answers: CallAnswers) {
  answeredRuns.set(runId, { ...answers, sessionId, sessionHeard: false, answered: Promise.resolve() })
}

/** Once the runs that are still going are known: a call of any other is turned away. */
export async function listenToCalls() {
  await onMcpCall(call => void answerCall(call))
}

async function answerCall(call: ToolCall) {
  const run = answeredRuns.get(call.runId)
  if (!run) {
    await mcpReply(call.callId, refused('This run is over.'))
    return
  }

  const reply = replyOf(run, call)
  run.answered = Promise.all([run.answered, reply])
  await mcpReply(call.callId, await reply)
}

/** A failure goes back as an error the agent can read, so it isn't left waiting. */
async function replyOf(run: AnsweredRun, call: ToolCall): Promise<ToolReply> {
  try {
    await heardSession(run, call)
    return await run.onCall(call)
  } catch (e) {
    return refused(errorText(e))
  }
}

/** Waits for the run's calls that are still being answered, as its process can end before they are. */
export async function callsAnswered(runId: string) {
  await answeredRuns.get(runId)?.answered
}

/** Whatever the call's outcome: a session the agent names is the one to continue. Only Codex names one. */
async function heardSession(run: AnsweredRun, call: ToolCall) {
  const reported = reportedSession(call.meta)
  if (!reported || run.sessionHeard) return

  run.sessionHeard = true
  if (reported !== run.sessionId) await run.onSession(reported)
}

/** Closes the run's address for rvu's tools. For every run that ended, however it was started. */
export async function processEnded(runId: string) {
  answeredRuns.delete(runId)
  await mcpClose(runId)
}
