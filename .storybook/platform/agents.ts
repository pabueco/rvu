// What stories get in place of `app/platform/agents.ts`: no worktrees or runs without Tauri.
import type * as real from '../../app/platform/agents'

export type { AgentRunSpec, AgentWorktree } from '../../app/platform/agents'

export const agentWorktreePrepare: typeof real.agentWorktreePrepare = () =>
  Promise.reject(new Error('Not available in Storybook'))
export const agentWorktreeRemove: typeof real.agentWorktreeRemove = async () => {}
export const agentWorktreesList: typeof real.agentWorktreesList = async () => []
export const agentWorktreesRoot: typeof real.agentWorktreesRoot = async () => '/rvu-data/worktrees'
export const agentSnapshot: typeof real.agentSnapshot = () => Promise.reject(new Error('Not available in Storybook'))

// No agent runs: a question shows only what its story seeds.
export const agentRunStart: typeof real.agentRunStart = () => Promise.reject(new Error('Not available in Storybook'))
export const agentRunCancel: typeof real.agentRunCancel = async () => {}
// So a run that stopped without answering has output to show.
export const agentRunOutput: typeof real.agentRunOutput = async () =>
  ['Reading src/plans.ts…', 'Error: the answer tool is not available', 'Exiting.'].join('\n')
export const agentRunsPrune: typeof real.agentRunsPrune = async () => {}
export const agentRunDirWrite: typeof real.agentRunDirWrite = async runId => `/rvu-data/agent-runs/${runId}`
export const onAgentRunEnded: typeof real.onAgentRunEnded = async () => () => {}
export const herdrAvailable: typeof real.herdrAvailable = async () => true
export const herdrOpenTab: typeof real.herdrOpenTab = async () => {}
export const mcpPort: typeof real.mcpPort = async () => 0
export const mcpOpen: typeof real.mcpOpen = async () => {}
export const mcpClose: typeof real.mcpClose = async () => {}
export const mcpReply: typeof real.mcpReply = async () => {}
export const onMcpCall: typeof real.onMcpCall = async () => () => {}
