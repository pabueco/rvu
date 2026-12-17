import { describe, expect, it } from 'vitest'
import type { Agent } from '../agents/agent'
import { finishedRun } from '../testing/builders'
import { sessionCommand, sessionOf } from './session'

const agent: Agent = {
  id: 'a',
  name: 'Agent',
  startCommand: 'a run',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: 'a start "$RVU_PROMPT"',
  terminalContinueCommand: 'a resume "$RVU_SESSION_ID"',
}

const ended = finishedRun('r1', '2026-01-01T00:00:00Z', {
  actionId: 'address',
  actionName: 'Address comments',
  command: agent.terminalStartCommand!,
  mode: 'terminal',
  folder: '/w/r',
  agent: { id: 'a', name: 'Agent', sessionId: 'id-1' },
})

describe('sessionOf', () => {
  it("is an ended run's session, with its agent's command to continue it", () => {
    expect(sessionOf(ended, [agent])).toEqual({
      agent: { id: 'a', name: 'Agent', sessionId: 'id-1' },
      command: 'a resume "$RVU_SESSION_ID"',
      folder: '/w/r',
      prKey: 'o/r#1',
      name: 'Address comments',
      run: ended,
    })
  })

  it("is null while the run goes, and when the session or its folder isn't known", () => {
    expect(sessionOf({ ...ended, end: null }, [agent])).toBeNull()
    expect(sessionOf({ ...ended, agent: null }, [agent])).toBeNull()
    expect(sessionOf({ ...ended, agent: { id: 'a', name: 'Agent', sessionId: null } }, [agent])).toBeNull()
    expect(sessionOf({ ...ended, folder: null }, [agent])).toBeNull()
  })

  it("is null once its agent is deleted or can't continue", () => {
    expect(sessionOf(ended, [])).toBeNull()
    expect(sessionOf(ended, [{ ...agent, terminalContinueCommand: null }])).toBeNull()
  })
})

describe('sessionCommand', () => {
  const values = { sessionId: 'id-1', mcpUrl: 'http://x', mcpConfig: '/runs/x/mcp.json', runDir: '/runs/x' }

  it('goes to the folder, and fills in the variables', () => {
    const session = { folder: "/w/My Code's", command: 'a resume "$RVU_SESSION_ID" "$RVU_MCP_CONFIG"' }

    expect(sessionCommand(session, values)).toBe(`cd '/w/My Code'\\''s' && a resume "id-1" "/runs/x/mcp.json"`)
  })

  it('leaves a plain folder unquoted', () => {
    const session = { folder: '/w/r', command: 'a "$RVU_MCP_URL" "${RVU_RUN_DIR}"' }

    expect(sessionCommand(session, values)).toBe('cd /w/r && a "http://x" "/runs/x"')
  })
})
