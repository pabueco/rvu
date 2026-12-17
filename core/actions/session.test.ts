import { describe, expect, it } from 'vitest'
import type { Agent } from '../agents/agent'
import { continuedBy, sessionCommand } from './session'

const agent: Agent = {
  id: 'a',
  name: 'Agent',
  startCommand: 'a run',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: 'a start "$RVU_PROMPT"',
  terminalContinueCommand: 'a resume "$RVU_SESSION_ID"',
}

const session = { agentId: 'a', sessionId: 'id-1', folder: '/w/r' }
const about = { prKey: 'o/r#1', name: 'Address comments', run: null }

describe('continuedBy', () => {
  it("is the session with its agent's command to continue it", () => {
    expect(continuedBy([agent], session, about)).toEqual({
      ...about,
      session,
      agentName: 'Agent',
      command: 'a resume "$RVU_SESSION_ID"',
    })
  })

  it("is null once its agent is deleted or can't continue", () => {
    expect(continuedBy([], session, about)).toBeNull()
    expect(continuedBy([{ ...agent, terminalContinueCommand: null }], session, about)).toBeNull()
  })
})

describe('sessionCommand', () => {
  const values = { sessionId: 'id-1', mcpUrl: 'http://x', mcpConfig: '/runs/x/mcp.json', runDir: '/runs/x' }

  it('goes to the folder, and fills in the variables', () => {
    const command = 'a resume "$RVU_SESSION_ID" "$RVU_MCP_CONFIG"'

    expect(sessionCommand({ session: { ...session, folder: "/w/My Code's" }, command }, values)).toBe(
      `cd '/w/My Code'\\''s' && a resume "id-1" "/runs/x/mcp.json"`,
    )
  })

  it('leaves a plain folder unquoted', () => {
    const command = 'a "$RVU_MCP_URL" "${RVU_RUN_DIR}"'

    expect(sessionCommand({ session, command }, values)).toBe('cd /w/r && a "http://x" "/runs/x"')
  })
})
