import { describe, expect, it } from 'vitest'
import { validateAction } from '@core/actions/action'
import { ACTION_PRESETS, INSPECTION_DEFAULTS } from './actionPresets'

const [behavior, problems, check, address, test, checkOut] = ACTION_PRESETS.map(preset => preset.action)

describe('ACTION_PRESETS', () => {
  it('offers these, and each can be saved as it is', () => {
    expect(ACTION_PRESETS.map(preset => preset.action.name)).toEqual([
      'Behavior',
      'Problems',
      'Check',
      'Address comments',
      'Test',
      'Check out with Claude',
    ])

    for (const { action } of ACTION_PRESETS) {
      expect(validateAction({ ...action, id: action.name, repos: null })).toBeNull()
    }
  })

  it('inspects with the default agent, in the background, and gives everyone these three', () => {
    for (const action of [behavior, problems, check]) {
      expect(action).toMatchObject({ does: 'prompt', mode: 'background', agentId: null, checksOutPr: false })
    }

    expect(INSPECTION_DEFAULTS).toEqual({ steps: [behavior, problems], check })
  })

  it('gives the check the items, and the steps none', () => {
    const { steps, check } = INSPECTION_DEFAULTS

    expect(steps.map(step => step.takesItems)).toEqual([false, false])
    expect(check.takesItems).toBe(true)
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

    expect(prompts).toHaveLength(5)
    for (const prompt of prompts) expect(prompt).not.toContain('RVU_')
  })
})
