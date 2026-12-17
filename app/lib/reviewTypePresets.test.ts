import { describe, expect, it } from 'vitest'
import { validateReviewType } from '@core/agents/reviewType'
import { AGENT_PRESETS } from './agentPresets'
import { REVIEW_TYPE_PRESETS } from './reviewTypePresets'

const agent = {
  id: 'a',
  name: 'A',
  startCommand: 'x',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: null,
  terminalContinueCommand: null,
}

describe('REVIEW_TYPE_PRESETS', () => {
  it('every preset is valid with an agent', () => {
    for (const preset of REVIEW_TYPE_PRESETS) {
      expect(validateReviewType({ id: 'x', agentId: 'a', ...preset.type }, [agent])).toBeNull()
    }
  })

  it("Thorough checks bot comments and Code quality doesn't", () => {
    const checks = (name: string) => REVIEW_TYPE_PRESETS.find(preset => preset.name === name)?.type.checkBotComments

    expect(checks('Thorough')).toBe(true)
    expect(checks('Code quality')).toBe(false)
  })

  it('presets point at the agent presets by name', () => {
    const agentNames = AGENT_PRESETS.map(preset => preset.agent.name)

    expect(REVIEW_TYPE_PRESETS.map(preset => preset.agentName)).toEqual([
      'Claude Code · Opus',
      'Claude Code · Sonnet',
      'Claude Code · Opus',
    ])
    for (const preset of REVIEW_TYPE_PRESETS) expect(agentNames).toContain(preset.agentName)
  })

  it('High level breaks down the PR and looks for nothing else', () => {
    const highLevel = REVIEW_TYPE_PRESETS.find(preset => preset.name === 'High level')

    expect(highLevel?.type.kinds).toEqual([])
    expect(highLevel?.type.breakdown).toBe(true)
    expect(highLevel?.type.checkBotComments).toBe(false)
    expect(highLevel?.agentName).toBe('Claude Code · Opus')
  })

  it('Thorough breaks down the PR and Code quality does not', () => {
    const breaksDown = (name: string) => REVIEW_TYPE_PRESETS.find(preset => preset.name === name)?.type.breakdown

    expect(breaksDown('Thorough')).toBe(true)
    expect(breaksDown('Code quality')).toBe(false)
  })
})
