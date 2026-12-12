// What stories get in place of `app/platform/agents.ts`: no worktrees without Tauri.
import type * as real from '../../app/platform/agents'

export type { AgentWorktree } from '../../app/platform/agents'

export const agentWorktreePrepare: typeof real.agentWorktreePrepare = () =>
  Promise.reject(new Error('Not available in Storybook'))
export const agentWorktreeRemove: typeof real.agentWorktreeRemove = async () => {}
export const agentWorktreesList: typeof real.agentWorktreesList = async () => []
export const agentWorktreesRoot: typeof real.agentWorktreesRoot = async () => '/rvu-data/worktrees'
