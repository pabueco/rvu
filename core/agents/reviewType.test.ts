import { describe, expect, it } from 'vitest'
import type { Agent } from './agent'
import { reviewTypeSummary, validateReviewType, type ReviewType } from './reviewType'

const opus: Agent = {
  id: 'opus',
  name: 'Claude Code · Opus',
  startCommand: 'claude -p',
  continueCommand: null,
  terminalCommand: null,
}
const sonnet: Agent = { ...opus, id: 'sonnet', name: 'Claude Code · Sonnet' }
const agents = [opus, sonnet]

const reviewType = (overrides: Partial<ReviewType> = {}): ReviewType => ({
  id: 't',
  name: 'Thorough',
  agentId: 'opus',
  instructions: 'Look for regressions.',
  kinds: [{ name: 'Bug', meaning: '' }],
  checkBotComments: true,
  ...overrides,
})

describe('validateReviewType', () => {
  it('names each problem', () => {
    expect(validateReviewType(reviewType({ name: ' ' }), agents)).toBe('Give the review type a name.')
    expect(validateReviewType(reviewType({ agentId: null }), agents)).toBe('Pick the agent that runs it.')
    expect(validateReviewType(reviewType({ agentId: 'gone' }), agents)).toBe('Pick the agent that runs it.')
    expect(validateReviewType(reviewType({ kinds: [] }), agents)).toBe('Add at least one finding kind.')
    expect(validateReviewType(reviewType({ kinds: [{ name: '', meaning: '' }] }), agents)).toBe(
      'Give every finding kind a name.',
    )
    expect(
      validateReviewType(
        reviewType({
          kinds: [
            { name: 'Bug', meaning: '' },
            { name: 'bug ', meaning: '' },
          ],
        }),
        agents,
      ),
    ).toBe('Two finding kinds are called "Bug".')
    expect(validateReviewType(reviewType(), agents)).toBeNull()
  })
})

describe('reviewTypeSummary', () => {
  it('the summary names the agent and the switch', () => {
    expect(reviewTypeSummary(reviewType(), agents)).toBe('Claude Code · Opus · bot comments')
    expect(reviewTypeSummary(reviewType({ agentId: 'sonnet', checkBotComments: false }), agents)).toBe(
      'Claude Code · Sonnet',
    )
    expect(reviewTypeSummary(reviewType({ agentId: 'gone' }), agents)).toContain('its agent is gone')
  })
})
