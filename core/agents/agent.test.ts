import { describe, expect, it } from 'vitest'
import { questionAgent, validateAgent, type Agent } from './agent'

const agent = (overrides: Partial<Agent> = {}): Agent => ({
  id: 'a',
  name: 'Claude',
  startCommand: 'claude -p',
  continueCommand: null,
  terminalCommand: null,
  ...overrides,
})

describe('validateAgent', () => {
  it('needs a name and a start command', () => {
    expect(validateAgent(agent({ name: '  ' }))).toBe('Give the agent a name.')
    expect(validateAgent(agent({ startCommand: '' }))).toBe('Give the agent a start command.')
    expect(validateAgent(agent())).toBeNull()
  })
})

describe('questionAgent', () => {
  const first = agent({ id: 'first' })
  const second = agent({ id: 'second' })

  it('uses the chosen agent, else the first', () => {
    expect(questionAgent([first, second], second.id)).toBe(second)
    expect(questionAgent([first, second], 'gone')).toBe(first)
    expect(questionAgent([], null)).toBeNull()
  })
})
