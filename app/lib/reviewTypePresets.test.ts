import { describe, expect, it } from 'vitest'
import { validateReviewType } from '@core/agents/reviewType'
import { AGENT_PRESETS } from './agentPresets'
import { REVIEW_TYPE_PRESETS } from './reviewTypePresets'

const agent = { id: 'a', name: 'A', startCommand: 'x', continueCommand: null, terminalCommand: null }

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

    expect(REVIEW_TYPE_PRESETS.map(preset => preset.agentName)).toEqual(['Claude Code · Opus', 'Claude Code · Sonnet'])
    for (const preset of REVIEW_TYPE_PRESETS) expect(agentNames).toContain(preset.agentName)
  })
})
