import { describe, expect, it } from 'vitest'
import { validateAgent } from '@core/agents/agent'
import { AGENT_PRESETS } from './agentPresets'

describe('AGENT_PRESETS', () => {
  it('every preset is a valid agent', () => {
    for (const preset of AGENT_PRESETS) expect(validateAgent({ id: 'x', ...preset.agent })).toBeNull()
  })

  it('presets never bill an API key and pass values as variables', () => {
    for (const { agent } of AGENT_PRESETS) {
      expect(agent.startCommand).toMatch(/^env -u (ANTHROPIC|OPENAI)_API_KEY /)
      expect(agent.terminalCommand).toMatch(/^env -u (ANTHROPIC|OPENAI)_API_KEY /)
      if (agent.startCommand.includes(' claude ')) {
        expect(agent.startCommand).toContain('CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude -p ')
      }
      expect(agent.startCommand).toMatch(/"\$RVU_MCP_(CONFIG|URL)"/)
    }
  })

  it('the Claude Code presets continue the session rvu chose; Codex resumes the one it reports', () => {
    const [reviews, questions, codex] = AGENT_PRESETS
    for (const { agent } of [reviews!, questions!]) {
      expect(agent.startCommand).toContain('--session-id "$RVU_SESSION_ID"')
      expect(agent.continueCommand).toBe(agent.startCommand.replace('--session-id', '--resume'))
      expect(agent.terminalCommand).toBe(
        'env -u ANTHROPIC_API_KEY CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude --resume "$RVU_SESSION_ID"',
      )
    }
    expect(codex!.agent.continueCommand).toBe(
      'env -u OPENAI_API_KEY codex exec resume -c mcp_servers.rvu.url="$RVU_MCP_URL" --dangerously-bypass-approvals-and-sandbox "$RVU_SESSION_ID" -',
    )
    expect(codex!.agent.terminalCommand).toBe('env -u OPENAI_API_KEY codex resume "$RVU_SESSION_ID"')
  })
})
