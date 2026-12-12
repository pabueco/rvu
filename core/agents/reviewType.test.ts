import { describe, expect, it } from 'vitest'
import type { Agent } from './agent'
import { reviewScope, reviewTypeSummary, storedReviewType, validateReviewType, type ReviewType } from './reviewType'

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
  breakdown: false,
  checkBotComments: true,
  ...overrides,
})

describe('validateReviewType', () => {
  it('names each problem', () => {
    expect(validateReviewType(reviewType({ name: ' ' }), agents)).toBe('Give the review type a name.')
    expect(validateReviewType(reviewType({ agentId: null }), agents)).toBe('Pick the agent that runs it.')
    expect(validateReviewType(reviewType({ agentId: 'gone' }), agents)).toBe('Pick the agent that runs it.')
    expect(validateReviewType(reviewType({ kinds: [] }), agents)).toBe(
      'Add at least one finding kind, or turn on Break down the PR.',
    )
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

  it('a type needs finding kinds or Breakdown', () => {
    expect(validateReviewType(reviewType({ kinds: [], breakdown: false }), agents)).toBe(
      'Add at least one finding kind, or turn on Break down the PR.',
    )
    expect(validateReviewType(reviewType({ kinds: [], breakdown: true, checkBotComments: false }), agents)).toBeNull()
  })

  it('checking bot comments needs finding kinds', () => {
    expect(validateReviewType(reviewType({ kinds: [], breakdown: true, checkBotComments: true }), agents)).toBe(
      'Checking bot comments needs at least one finding kind.',
    )
  })
})

describe('reviewScope', () => {
  it('is what the review does', () => {
    expect(reviewScope(reviewType({ breakdown: false }))).toBe('findings')
    expect(reviewScope(reviewType({ breakdown: true }))).toBe('map-and-findings')
    expect(reviewScope(reviewType({ kinds: [], breakdown: true }))).toBe('map')
  })
})

describe('storedReviewType', () => {
  it('reads a type saved before Breakdown with it off', () => {
    const { breakdown: _, ...old } = reviewType()

    expect(storedReviewType(old).breakdown).toBe(false)
    expect(storedReviewType({ ...old, breakdown: true }).breakdown).toBe(true)
  })
})

describe('reviewTypeSummary', () => {
  it('the summary names the agent and the switch', () => {
    expect(reviewTypeSummary(reviewType(), agents)).toBe('Claude Code · Opus · bot comments')
    expect(reviewTypeSummary(reviewType({ agentId: 'sonnet', checkBotComments: false }), agents)).toBe(
      'Claude Code · Sonnet',
    )
    expect(reviewTypeSummary(reviewType({ breakdown: true }), agents)).toBe(
      'Claude Code · Opus · Breakdown, bot comments',
    )
    expect(reviewTypeSummary(reviewType({ breakdown: true, kinds: [], checkBotComments: false }), agents)).toBe(
      'Claude Code · Opus · Breakdown only',
    )
    expect(reviewTypeSummary(reviewType({ agentId: 'gone' }), agents)).toContain('its agent is gone')
  })
})
