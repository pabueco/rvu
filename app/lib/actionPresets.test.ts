import { describe, expect, it } from 'vitest'
import { validateAction } from '@core/actions/action'
import { ACTION_PRESETS, DEFAULT_ACTIONS } from './actionPresets'

const [review, explain, address, test, checkOut] = ACTION_PRESETS.map(preset => preset.action)

describe('ACTION_PRESETS', () => {
  it('offers these, and each can be saved as it is', () => {
    expect(ACTION_PRESETS.map(preset => preset.action.name)).toEqual([
      'Review',
      'Explain this PR',
      'Address comments',
      'Test',
      'Check out with Claude',
    ])

    for (const { action } of ACTION_PRESETS) {
      expect(validateAction({ ...action, id: action.name, repos: null })).toBeNull()
    }
  })

  it('reviews and explains with the default agent, in the background, and gives everyone these two', () => {
    for (const action of [review, explain]) {
      expect(action).toMatchObject({
        does: 'prompt',
        mode: 'background',
        takesItems: false,
        agentId: null,
        checksOutPr: false,
      })
    }

    expect(DEFAULT_ACTIONS).toEqual([review, explain])
  })

  it('addresses the ticked comments with a prompt', () => {
    expect(address).toMatchObject({ does: 'prompt', mode: 'terminal', takesItems: true, checksOutPr: false })
  })

  // A run's terminal makes test runners like vitest start in watch mode, which never ends.
  it('runs the tests once, in the background', () => {
    expect(test).toMatchObject({ does: 'command', mode: 'background', command: 'CI=1 pnpm test' })
  })

  it('checks the PR out with a prompt that can start before it is', () => {
    expect(checkOut).toMatchObject({ does: 'prompt', mode: 'terminal', takesItems: false, checksOutPr: true })
  })

  // Only a command gets variables. An agent would read the name as it stands.
  it('names no variable in a prompt', () => {
    const prompts = ACTION_PRESETS.flatMap(({ action }) => (action.does === 'prompt' ? [action.prompt] : []))

    expect(prompts).toHaveLength(4)
    for (const prompt of prompts) expect(prompt).not.toContain('RVU_')
  })
})
