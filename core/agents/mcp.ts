export interface McpTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/** A tool call from an agent, as rvu's MCP server forwards it. `meta` is the call's `_meta`, as the client sent it. */
export interface ToolCall {
  callId: string
  runId: string
  tool: string
  arguments: unknown
  meta: unknown
}

export interface ToolReply {
  text: string
  isError: boolean
}

export const refused = (text: string): ToolReply => ({ text, isError: true })

export const unknownTool = ({ tool }: ToolCall): ToolReply => refused(`Unknown tool ${tool}.`)

/** "<okText>", or the errors with isError. */
export function toolReply(result: { ok: true } | { ok: false; errors: string[] }, okText: string): ToolReply {
  if (!result.ok) return refused(result.errors.join('\n'))

  return { text: okText, isError: false }
}

/** The config an agent reads to find rvu's server. */
export function mcpConfig(url: string): string {
  return JSON.stringify({ mcpServers: { rvu: { type: 'http', url } } })
}

// Copy session command pastes it into a shell command, so it may only be an ID.
const SESSION_ID = /^[A-Za-z0-9._:-]{1,128}$/

/** The session an agent says it's in, for agents that name their own: Codex's `x-codex-turn-metadata.thread_id`. */
export function reportedSession(meta: unknown): string | null {
  if (typeof meta !== 'object' || meta === null) return null

  const turn = (meta as Record<string, unknown>)['x-codex-turn-metadata']
  if (typeof turn !== 'object' || turn === null) return null

  const threadId = (turn as Record<string, unknown>).thread_id
  return typeof threadId === 'string' && SESSION_ID.test(threadId) ? threadId : null
}
