// What stories get in place of `app/platform/agents.ts`: no worktrees without Tauri.
import type * as real from '../../app/platform/agents'

export type { AgentWorktree } from '../../app/platform/agents'

export const agentWorktreePrepare: typeof real.agentWorktreePrepare = () =>
  Promise.reject(new Error('Not available in Storybook'))
export const agentWorktreeRemove: typeof real.agentWorktreeRemove = async () => {}
export const agentWorktreesList: typeof real.agentWorktreesList = async () => []
// Where the fixtures' questions and runs ran.
export const agentWorktreesRoot: typeof real.agentWorktreesRoot = async () =>
  '/Users/sam/Library/Application Support/rvu/worktrees'
export const agentSnapshot: typeof real.agentSnapshot = () => Promise.reject(new Error('Not available in Storybook'))

export const mcpPort: typeof real.mcpPort = async () => 0
export const mcpOpen: typeof real.mcpOpen = async () => {}
export const mcpClose: typeof real.mcpClose = async () => {}
export const mcpReply: typeof real.mcpReply = async () => {}
export const onMcpCall: typeof real.onMcpCall = async () => () => {}
