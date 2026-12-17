import { describe, expect, it } from 'vitest'
import {
  CHECK_BADGES,
  checksBadge,
  REVIEW_BADGES,
  reviewStateBadge,
  reviewStatusBadge,
  THREAD_OUTCOME_BADGES,
  threadOutcomeBadge,
} from './badges'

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

describe('reviewStatusBadge', () => {
  it('shows reviews without a status as the comments they are', () => {
    expect(reviewStatusBadge(null)).toEqual(REVIEW_BADGES.commented)
  })
})

describe('checksBadge', () => {
  it('shows checks still going as running', () => {
    expect(checksBadge('pending')).toEqual(CHECK_BADGES.running)
  })
})

describe('threadOutcomeBadge', () => {
  it('says resolved over outdated, and nothing while a thread is open and current', () => {
    const outcomeOf = (isResolved: boolean, isOutdated: boolean) => threadOutcomeBadge({ isResolved, isOutdated })

    expect(outcomeOf(true, true)).toEqual(THREAD_OUTCOME_BADGES.resolved)
    expect(outcomeOf(false, true)).toEqual(THREAD_OUTCOME_BADGES.outdated)
    expect(outcomeOf(false, false)).toBeNull()
  })
})
