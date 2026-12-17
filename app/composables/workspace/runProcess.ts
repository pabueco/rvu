import { prEnv } from '@core/actions/env'
import { mcpConfig, refused, reportedSession, type McpTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { agentEnv, type AgentRunValues } from '@core/agents/variables'
import type { PullRequest } from '@core/domain/types'
import { errorText } from '~/lib/errorText'
import { mcpClose, mcpOpen, mcpPort, mcpReply, onMcpCall } from '~/platform/agents'
import { onRunEnded, runCancel, runDirWrite, runStart, runStartPiped, type RunEnded } from '~/platform/runs'

/** What a process means to whoever started it. */
export interface ProcessOwner {
  /** Its agent calls one of rvu's tools. */
  onCall: (call: ToolCall) => Promise<ToolReply>
  /** The agent named a session of its own, which is the one to continue. At most once a run. */
  onSession: (sessionId: string) => Promise<void>
  /** Once it's no longer among the running ones and its address is closed. `stopped`: `stopProcess` was asked to. */
  onEnd: (ended: RunEnded, stopped: boolean) => Promise<void>
}

export interface ProcessStart {
  runId: string
  pr: PullRequest
  command: string
  folder: string
  sessionId: string
  tools: readonly McpTool[]
  /** Over the PR's and the run's own variables. */
  env: Record<string, string>
  /** A terminal of this size, or a prompt on stdin. */
  input: { kind: 'terminal'; cols: number; rows: number } | { kind: 'stdin'; text: string }
  owner: ProcessOwner
}

interface RunningProcess {
  runId: string
  prKey: string
  folder: string | null
  owner: ProcessOwner
  /** The session rvu knows it by, if any. */
  sessionId: string | null
  /** The agent named its session, which it does on every call. */
  sessionHeard: boolean
  /** Until then, Rust has nothing to stop. */
  isSpawned: boolean
  /** Asked to stop, so its end isn't its own doing. */
  stopped: boolean
}

/** Every process that's going, by its run's id, also while it's being spawned. */
const running = new Map<string, RunningProcess>()

export const runningProcesses = (): readonly Pick<RunningProcess, 'runId' | 'prKey' | 'folder'>[] => [
  ...running.values(),
]

/** 32 random bytes as hex: the run's MCP URL is all an agent needs to call rvu's tools. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Writes the run's folder, whose `mcp.json` names an address for rvu's tools. Nothing answers there until it's opened. */
async function writeRunDir(runId: string, sessionId: string) {
  const token = newToken()
  const mcpUrl = `http://127.0.0.1:${await mcpPort()}/mcp/${token}`
  const runDir = await runDirWrite(runId, { 'mcp.json': mcpConfig(mcpUrl) })
  const values: AgentRunValues = { sessionId, mcpUrl, mcpConfig: `${runDir}/mcp.json`, runDir }

  return { token, values }
}

/** In place of a run's id, for the folder that sessions outside rvu share. It's kept, as a copied command names it. */
export const OUTSIDE_RUN = 'outside'

/** What a session that goes on outside rvu gets: an address that's never opened, as rvu hears nothing of it. */
export async function outsideValues(sessionId: string): Promise<AgentRunValues> {
  const { values } = await writeRunDir(OUTSIDE_RUN, sessionId)
  return values
}

/** Opens the run's address for rvu's tools, writes its folder and spawns it. Running from the moment it's called. */
export async function startProcess(start: ProcessStart): Promise<void> {
  const { runId, pr, folder, sessionId, owner } = start
  const process = {
    runId,
    prKey: pr.key,
    folder,
    owner,
    sessionId,
    sessionHeard: false,
    isSpawned: false,
    stopped: false,
  }
  running.set(runId, process)

  try {
    const { token, values } = await writeRunDir(runId, sessionId)
    await mcpOpen(token, runId, [...start.tools])
    await spawn(start, values)
  } catch (e) {
    await forgetProcess(runId)
    throw e
  }

  process.isSpawned = true
  if (process.stopped) await runCancel(runId)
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
  return runStartPiped({ ...spec, stdin: input.text })
}

/** For a run that outlived the page that started it. */
export function resumeProcess(
  run: Pick<RunningProcess, 'runId' | 'prKey' | 'folder' | 'sessionId'>,
  owner: ProcessOwner,
) {
  running.set(run.runId, { ...run, owner, sessionHeard: false, isSpawned: true, stopped: false })
}

/** One that's still being spawned is stopped as soon as it's there. */
export async function stopProcess(runId: string): Promise<void> {
  const process = running.get(runId)
  if (process) process.stopped = true

  // One the page doesn't know can be left from before a reload.
  if (!process || process.isSpawned) await runCancel(runId)
}

/** Closes its address for rvu's tools. For one that never started, or ended while the page wasn't there. */
export async function forgetProcess(runId: string): Promise<void> {
  running.delete(runId)
  await mcpClose(runId)
}

/** Once the runs that are still going are resumed: a call of any other is turned away. */
export async function listenToProcesses() {
  await onMcpCall(call => void answerCall(call))
  await onRunEnded(ended => void endProcess(ended))
}

async function endProcess(ended: RunEnded) {
  const process = running.get(ended.runId)

  try {
    await forgetProcess(ended.runId)
    await process?.owner.onEnd(ended, process.stopped)
  } catch (e) {
    console.error('Couldn’t save how a run ended', e)
  }
}

async function answerCall(call: ToolCall) {
  const process = running.get(call.runId)
  const reply = process ? await replyOf(process, call) : refused('This run is over.')
  await mcpReply(call.callId, reply)
}

/** A failure goes back as an error the agent can read, so it isn't left waiting. */
async function replyOf(process: RunningProcess, call: ToolCall): Promise<ToolReply> {
  try {
    await heardSession(process, call)
    return await process.owner.onCall(call)
  } catch (e) {
    return refused(errorText(e))
  }
}

/** Whatever the call's outcome: a session the agent names is the one to continue. Only Codex names one. */
async function heardSession(process: RunningProcess, call: ToolCall) {
  const reported = reportedSession(call.meta)
  if (!reported || process.sessionHeard) return

  process.sessionHeard = true
  if (reported !== process.sessionId) await process.owner.onSession(reported)
}
