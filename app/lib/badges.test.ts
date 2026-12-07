import { describe, expect, it } from 'vitest'
import { REVIEW_BADGES, reviewStateBadge } from './badges'

describe('reviewStateBadge', () => {
  it('shows each state GitHub gives a review with its verdict’s glyph', () => {
    expect(reviewStateBadge('APPROVED')).toEqual({ label: 'Approved', ...REVIEW_BADGES.approved })
    expect(reviewStateBadge('CHANGES_REQUESTED')).toEqual({
      label: 'Changes requested',
      ...REVIEW_BADGES.changes_requested,
    })
    expect(reviewStateBadge('DISMISSED').label).toBe('Dismissed')
  })

  it('reads a state it doesn’t know, or none, as a plain review', () => {
    expect(reviewStateBadge('PENDING')).toEqual({ label: 'Reviewed', ...REVIEW_BADGES.commented })
    expect(reviewStateBadge(undefined)).toEqual({ label: 'Reviewed', ...REVIEW_BADGES.commented })
  })
})
