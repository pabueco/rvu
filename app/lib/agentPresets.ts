import type { Agent } from '@core/agents/agent'

export interface AgentPreset {
  name: string
  description: string
  agent: Omit<Agent, 'id'>
}

// Claude Code runs on the user's subscription, and an API key in the environment would switch it to API billing.
const CLAUDE_START = 'env -u ANTHROPIC_API_KEY claude -p'
const CLAUDE_TERMINAL_TOOLS = '--mcp-config "$RVU_MCP_CONFIG" --allowedTools "mcp__rvu"'
const CLAUDE_TOOLS = '--mcp-config "$RVU_MCP_CONFIG" --allowedTools "mcp__rvu" --permission-mode bypassPermissions'

function claudeCode(name: string, model: string, effort: string, description: string): AgentPreset {
  const startCommand = `${CLAUDE_START} --model ${model} --effort ${effort} --session-id "$RVU_SESSION_ID" ${CLAUDE_TOOLS}`

  return {
    name,
    description,
    agent: {
      name,
      startCommand,
      continueCommand: startCommand.replace('--session-id', '--resume'),
      forkCommand: startCommand.replace(
        '--session-id',
        '--resume "$RVU_FORKED_SESSION_ID" --fork-session --session-id',
      ),
      terminalStartCommand: `env -u ANTHROPIC_API_KEY claude --model ${model} --effort ${effort} --session-id "$RVU_SESSION_ID" ${CLAUDE_TERMINAL_TOOLS} -- "$RVU_PROMPT"`,
      terminalContinueCommand: `env -u ANTHROPIC_API_KEY claude --resume "$RVU_SESSION_ID" ${CLAUDE_TERMINAL_TOOLS}`,
    },
  }
}

// Codex names its own session, which rvu learns from its tool calls. In the background it runs without the sandbox and its
// approvals, as nobody is there to give them.
const CODEX_MCP = '-c mcp_servers.rvu.url="$RVU_MCP_URL"'
// Without it, Codex in a terminal asks before each call of rvu's tools. It still asks before its own.
const CODEX_TERMINAL_MCP = `${CODEX_MCP} -c 'mcp_servers.rvu.default_tools_approval_mode="approve"'`
const CODEX_OPTIONS = `${CODEX_MCP} --dangerously-bypass-approvals-and-sandbox`

/** Examples the agent editor offers to start from. Picking one only copies its text into the editor. */
export const AGENT_PRESETS: readonly AgentPreset[] = [
  claudeCode('Claude Code · Opus', 'opus', 'high', 'Opus at high effort'),
  claudeCode('Claude Code · Sonnet', 'sonnet', 'medium', 'Sonnet, quicker'),
  {
    name: 'Codex',
    description: 'Uses your Codex settings',
    agent: {
      name: 'Codex',
      startCommand: `env -u OPENAI_API_KEY codex exec ${CODEX_OPTIONS}`,
      continueCommand: `env -u OPENAI_API_KEY codex exec resume ${CODEX_OPTIONS} "$RVU_SESSION_ID" -`,
      forkCommand: `env -u OPENAI_API_KEY codex exec fork ${CODEX_OPTIONS} "$RVU_FORKED_SESSION_ID" -`,
      terminalStartCommand: `env -u OPENAI_API_KEY codex ${CODEX_TERMINAL_MCP} -- "$RVU_PROMPT"`,
      terminalContinueCommand: `env -u OPENAI_API_KEY codex resume ${CODEX_TERMINAL_MCP} "$RVU_SESSION_ID"`,
    },
  },
]
