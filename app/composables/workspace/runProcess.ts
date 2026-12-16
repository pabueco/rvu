import { prEnv } from '@core/actions/env'
import { mcpConfig, type McpTool } from '@core/agents/mcp'
import { agentEnv, type AgentRunValues } from '@core/agents/variables'
import type { PullRequest } from '@core/domain/types'
import { agentRunDirWrite, agentRunStart, mcpClose, mcpOpen, mcpPort } from '~/platform/agents'
import { runStart } from '~/platform/runs'

export interface ProcessStart {
  runId: string
  pr: PullRequest
  command: string
  folder: string
  sessionId: string
  tools: McpTool[]
  /** Written into the run's folder, beside its `mcp.json`. */
  files: Record<string, string>
  /** Over the PR's and the run's own variables. */
  env: Record<string, string>
  /** A terminal of this size, or a prompt on stdin, which can name the run's folder. */
  input: { kind: 'terminal'; cols: number; rows: number } | { kind: 'stdin'; text: (runDir: string) => string }
  /** Just before it starts, with nothing awaited between. False when it's no longer wanted. */
  onStart?: () => boolean
}

/** The token in each run's address, while it's open. */
const tokens = new Map<string, string>()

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
  await mcpOpen(token, runId, start.tools)
  tokens.set(runId, token)

  if (start.onStart && !start.onStart()) {
    await processEnded(runId)
    return false
  }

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

  return input.kind === 'terminal'
    ? runStart({ ...spec, cols: input.cols, rows: input.rows })
    : agentRunStart({ ...spec, stdin: input.text(values.runDir) })
}

/** Closes the run's address for rvu's tools. For every run that ended, however it was started. */
export async function processEnded(runId: string): Promise<void> {
  const token = tokens.get(runId)
  if (!token) return

  tokens.delete(runId)
  await mcpClose(token)
}
