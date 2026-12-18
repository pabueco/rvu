import { describe, expect, it } from 'vitest'
import type { MentionableUser } from '@core/compose/editing'
import type { Reviewer, ReviewerState } from '@core/domain/reviewers'
import { reviewerGroups, spellLogins, type PickerPerson } from './reviewerPicker'

const user = (login: string, name: string | null = null): MentionableUser => ({ login, name })
const reviewed = (name: string, state: ReviewerState, kind: Reviewer['kind'] = 'user'): Reviewer => ({
  name,
  kind,
  state,
  at: '2026-12-16T12:00:00Z',
})
const logins = (people: PickerPerson[]) => people.map(p => p.login)

describe('spellLogins', () => {
  it('spells each login as it was asked, else as the user list has it', () => {
    expect(spellLogins(['bob', 'carol', 'dave'], ['Bob'], ['bob', 'Carol'])).toEqual(['Bob', 'Carol', 'dave'])
  })
})

describe('reviewerGroups', () => {
  it('puts who is asked first, then who reviewed, then everyone else', () => {
    const groups = reviewerGroups({
      users: [user('alice'), user('bob'), user('carol')],
      chosen: ['alice'],
      reviewed: [reviewed('bob', 'changes_requested')],
    })
    expect(logins(groups.asked)).toEqual(['alice'])
    expect(logins(groups.reviewed)).toEqual(['bob'])
    expect(groups.reviewed[0]?.review?.state).toBe('changes_requested')
    expect(logins(groups.others)).toEqual(['carol'])
  })

  it('keeps someone asked again in the asked group only', () => {
    const groups = reviewerGroups({ users: [user('bob')], chosen: ['bob'], reviewed: [reviewed('bob', 'approved')] })
    expect(logins(groups.asked)).toEqual(['bob'])
    expect(groups.reviewed).toEqual([])
    expect(groups.others).toEqual([])
  })

  it('matches reviewers to users whatever the case', () => {
    const groups = reviewerGroups({
      users: [user('erlemorgaine', 'Erle')],
      chosen: [],
      reviewed: [reviewed('Erlemorgaine', 'commented')],
    })
    expect(groups.reviewed).toEqual([
      { login: 'Erlemorgaine', name: 'Erle', review: reviewed('Erlemorgaine', 'commented') },
    ])
    expect(groups.others).toEqual([])
  })

  it('leaves out pending requests, teams, bots and the excluded', () => {
    const groups = reviewerGroups({
      users: [user('sam')],
      chosen: [],
      reviewed: [
        reviewed('dave', 'requested'),
        reviewed('acme/web', 'approved', 'team'),
        reviewed('ci-bot', 'commented', 'bot'),
        reviewed('sam', 'approved'),
      ],
      exclude: ['Sam'],
    })
    expect(groups.reviewed).toEqual([])
    expect(groups.others).toEqual([])
  })

  it('shows a past reviewer who is not mentionable', () => {
    const groups = reviewerGroups({ users: [], chosen: [], reviewed: [reviewed('dave', 'approved')] })
    expect(groups.reviewed).toEqual([{ login: 'dave', name: null, review: reviewed('dave', 'approved') }])
  })
})
