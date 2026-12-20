import { describe, expect, it } from 'vitest'
import { commandAction, promptAction } from '../testing/builders'
import { inspectionActions, withInspectionDefaults } from './inspection'

const background = (id: string, name: string) => promptAction({ id, name, mode: 'background', takesItems: false })

const behavior = background('behavior', 'Behavior')
const problems = background('problems', 'Problems')
const check = background('check', 'Check')

describe('withInspectionDefaults', () => {
  it('adds the three, deletes Review and Explain whatever they say now, and names the new ones', () => {
    const { actions, setting } = withInspectionDefaults(
      [
        commandAction({ id: 'count', name: 'Count' }),
        promptAction({ id: 'r', name: 'Review', prompt: 'mine' }),
        promptAction({ id: 'e', name: 'Explain this PR' }),
      ],
      { steps: [behavior, problems], check },
    )

    expect(actions.map(({ name }) => name)).toEqual(['Count', 'Behavior', 'Problems', 'Check'])
    expect(setting).toEqual({ steps: ['behavior', 'problems'], checkActionId: 'check' })
  })
})

describe('inspectionActions', () => {
  const actions = [behavior, problems, check, promptAction({ id: 'terminal', mode: 'terminal' })]

  it('runs the steps in the setting’s order, and the check', () => {
    const setting = { steps: ['problems', 'behavior'], checkActionId: 'check' }

    expect(inspectionActions(setting, actions)).toEqual({ steps: [problems, behavior], check })
  })

  it('leaves out a deleted action and a terminal prompt, and has no check when its action is gone', () => {
    const setting = { steps: ['behavior', 'gone', 'terminal'], checkActionId: 'gone' }

    expect(inspectionActions(setting, actions)).toEqual({ steps: [behavior], check: null })
  })

  it('has no check for a command', () => {
    const withCommand = [...actions, commandAction({ id: 'count' })]

    expect(inspectionActions({ steps: [], checkActionId: 'count' }, withCommand).check).toBeNull()
  })
})
