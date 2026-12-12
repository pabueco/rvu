import { describe, expect, it } from 'vitest'
import { agentEnv, fillSession, sessionCommand } from './variables'

describe('agentEnv', () => {
  it('passes the run values as variables', () => {
    expect(agentEnv({ sessionId: 's', mcpUrl: 'u', mcpConfig: 'c', runDir: 'd' })).toEqual({
      RVU_SESSION_ID: 's',
      RVU_MCP_URL: 'u',
      RVU_MCP_CONFIG: 'c',
      RVU_RUN_DIR: 'd',
    })
  })
})

describe('sessionCommand', () => {
  it('fills in the session and quotes the folder', () => {
    expect(sessionCommand("/Library/Application Support/it's", 'claude --resume "$RVU_SESSION_ID"', 'id-1')).toBe(
      `cd '/Library/Application Support/it'\\''s' && claude --resume "id-1"`,
    )
    expect(fillSession('x ${RVU_SESSION_ID} $RVU_SESSION_IDS', 'id-1')).toBe('x id-1 $RVU_SESSION_IDS')
  })
})
