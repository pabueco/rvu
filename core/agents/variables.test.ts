import { describe, expect, it } from 'vitest'
import { agentEnv } from './variables'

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
