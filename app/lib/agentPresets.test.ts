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
      for (const command of [agent.terminalStartCommand, agent.terminalContinueCommand]) {
        expect(command).toMatch(/^env -u (ANTHROPIC|OPENAI)_API_KEY /)
      }
      if (agent.startCommand.includes(' claude ')) {
        expect(agent.startCommand).toContain('env -u ANTHROPIC_API_KEY claude -p ')
      }
      expect(agent.startCommand).toMatch(/"\$RVU_MCP_(CONFIG|URL)"/)
    }
  })

  it('the Claude Code presets continue the session rvu chose; Codex resumes the one it reports', () => {
    const [reviews, questions, codex] = AGENT_PRESETS
    for (const { agent } of [reviews!, questions!]) {
      expect(agent.startCommand).toContain('--session-id "$RVU_SESSION_ID"')
      expect(agent.continueCommand).toBe(agent.startCommand.replace('--session-id', '--resume'))
      expect(agent.terminalContinueCommand).toContain('claude --resume "$RVU_SESSION_ID"')
    }
    expect(codex!.agent.continueCommand).toBe(
      'env -u OPENAI_API_KEY codex exec resume -c mcp_servers.rvu.url="$RVU_MCP_URL" --dangerously-bypass-approvals-and-sandbox "$RVU_SESSION_ID" -',
    )
    expect(codex!.agent.terminalContinueCommand).toContain('codex resume')
  })

  it('every preset forks a session into one of its own, with everything a start gets', () => {
    const [reviews, questions, codex] = AGENT_PRESETS
    for (const { agent } of [reviews!, questions!]) {
      expect(agent.forkCommand).toBe(
        agent.startCommand.replace(
          ' --session-id ',
          () => ' --resume "$RVU_FORKED_SESSION_ID" --fork-session --session-id ',
        ),
      )
    }
    expect(codex!.agent.forkCommand).toBe(
      'env -u OPENAI_API_KEY codex exec fork -c mcp_servers.rvu.url="$RVU_MCP_URL" --dangerously-bypass-approvals-and-sandbox "$RVU_FORKED_SESSION_ID" -',
    )
  })

  it('passes the prompt last, so one that starts with a dash stays text', () => {
    for (const { agent } of AGENT_PRESETS) expect(agent.terminalStartCommand).toMatch(/ -- "\$RVU_PROMPT"$/)
  })

  it('Codex reports from a terminal without asking', () => {
    const { terminalStartCommand, terminalContinueCommand } = AGENT_PRESETS.find(({ name }) => name === 'Codex')!.agent
    for (const command of [terminalStartCommand, terminalContinueCommand]) {
      expect(command).toContain(`-c 'mcp_servers.rvu.default_tools_approval_mode="approve"'`)
    }
  })

  it('keeps the agent’s own permission questions in a terminal', () => {
    for (const { agent } of AGENT_PRESETS) {
      for (const command of [agent.terminalStartCommand, agent.terminalContinueCommand]) {
        expect(command).not.toMatch(/bypass/)
      }
    }
  })
})
