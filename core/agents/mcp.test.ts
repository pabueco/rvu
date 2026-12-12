import { describe, expect, it } from 'vitest'
import { mcpConfig, reportedSession } from './mcp'

describe('reportedSession', () => {
  it('reads the thread Codex reports', () => {
    const meta = { callId: 'x', 'x-codex-turn-metadata': { thread_id: '01a2', session_id: '01a2' } }
    expect(reportedSession(meta)).toBe('01a2')
  })

  it('is null for agents that report none', () => {
    expect(reportedSession({ 'claudecode/toolUseId': 'toolu_1', progressToken: 2 })).toBeNull()
    expect(reportedSession(undefined)).toBeNull()
    expect(reportedSession({ 'x-codex-turn-metadata': { thread_id: 7 } })).toBeNull()
  })
})

describe('mcpConfig', () => {
  it('names rvu as an http server', () => {
    expect(JSON.parse(mcpConfig('http://127.0.0.1:1/mcp/t'))).toEqual({
      mcpServers: { rvu: { type: 'http', url: 'http://127.0.0.1:1/mcp/t' } },
    })
  })
})
