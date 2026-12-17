import { invoke } from '@tauri-apps/api/core'
import type { McpTool, ToolCall, ToolReply } from '@core/agents/mcp'
import { listenTo } from './tauri'

/** One of rvu's own worktrees, where agents run: detached, in the app's data folder. */
export interface AgentWorktree {
  path: string
  /** The commit it's at, which is the PR's head only if it was moved there. */
  head: string
}

/**
 * Adds the PR's worktree at `head`, or with `moveToHead` moves the one there to it, discarding
 * changes to tracked files. Hooks don't run for either.
 */
export const agentWorktreePrepare = (
  checkout: string,
  repo: string,
  number: number,
  head: string,
  moveToHead: boolean,
): Promise<AgentWorktree> => invoke('agent_worktree_prepare', { checkout, repo, number, head, moveToHead })

export const agentWorktreeRemove = (checkout: string, repo: string, number: number): Promise<void> =>
  invoke('agent_worktree_remove', { checkout, repo, number })

/** Every PR that has a worktree of rvu's own. */
export const agentWorktreesList = (): Promise<{ repo: string; number: number }[]> => invoke('agent_worktrees_list')

/** The folder rvu's own worktrees are in. */
export const agentWorktreesRoot = (): Promise<string> => invoke('agent_worktrees_root')

/**
 * A commit of the folder's files as they are, uncommitted and untracked ones too, with HEAD as its parent.
 * The folder, its index, stash and refs stay as they were.
 */
export const agentSnapshot = (folder: string): Promise<string> => invoke('agent_snapshot', { folder })

/** The port rvu's MCP server listens on, at 127.0.0.1. */
export const mcpPort = (): Promise<number> => invoke('mcp_port')

/** Lets the token's URL serve these tools, for the run's calls, until it's closed. */
export const mcpOpen = (token: string, runId: string, tools: McpTool[]): Promise<void> =>
  invoke('mcp_open', { token, runId, tools })

export const mcpClose = (runId: string): Promise<void> => invoke('mcp_close', { runId })

/** The app's answer to a tool call, which the server is holding the agent's request for. */
export const mcpReply = (callId: string, reply: ToolReply): Promise<void> => invoke('mcp_reply', { callId, reply })

export const onMcpCall = (handler: (call: ToolCall) => void): Promise<() => void> =>
  listenTo<ToolCall>('mcp-call', handler)
