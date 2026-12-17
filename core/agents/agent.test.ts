import { describe, expect, it } from 'vitest'
import { defaultAgent, storedAgents, validateAgent, type Agent } from './agent'

const agent = (overrides: Partial<Agent> = {}): Agent => ({
  id: 'a',
  name: 'Claude',
  startCommand: 'claude -p',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: null,
  terminalContinueCommand: null,
  ...overrides,
})

describe('validateAgent', () => {
  it('needs a name and a start command', () => {
    expect(validateAgent(agent({ name: '  ' }))).toBe('Give the agent a name.')
    expect(validateAgent(agent({ startCommand: '' }))).toBe('Give the agent a start command.')
    expect(validateAgent(agent())).toBeNull()
  })
})

describe('defaultAgent', () => {
  const first = agent({ id: 'first' })
  const second = agent({ id: 'second' })

  it('uses the chosen agent, else the first', () => {
    expect(defaultAgent([first, second], second.id)).toBe(second)
    expect(defaultAgent([first, second], 'gone')).toBe(first)
    expect(defaultAgent([], null)).toBeNull()
  })
})

describe('storedAgents', () => {
  it('reads an agent saved before it could fork a session', () => {
    const { forkCommand: _, ...saved } = agent({ continueCommand: 'c' })

    expect(storedAgents([saved])).toEqual([{ ...saved, forkCommand: null }])
  })

  it('reads an agent saved before it had terminal commands', () => {
    const saved = { id: 'a', name: 'A', startCommand: 's', continueCommand: 'c', terminalCommand: 't' }

    expect(storedAgents([saved])).toEqual([
      {
        id: 'a',
        name: 'A',
        startCommand: 's',
        continueCommand: 'c',
        forkCommand: null,
        terminalStartCommand: null,
        terminalContinueCommand: 't',
      },
    ])
    expect(storedAgents(null)).toEqual([])
  })

  it('returns an agent in today’s shape unchanged', () => {
    const current = agent({
      terminalStartCommand: 'ts',
      terminalContinueCommand: 'tc',
      continueCommand: 'c',
      forkCommand: 'f',
    })

    expect(storedAgents([current])).toEqual([current])
  })
})
