import { describe, expect, it } from 'vitest'
import type { PrProgress, ProgressTone } from './prProgress'
import type { PrRole } from './roles'
import { leadingTone, memberTurns, turnBuckets, turnHeadline, type TurnMember } from './stackTurn'

interface Case {
  tone?: ProgressTone
  label?: string
  waitingOn?: string[]
  waitingOnChecks?: boolean
  role?: PrRole
  loaded?: boolean
  since?: string | null
}

/** A chain, bottom first: each PR is stacked on the one before it. */
function chain(...cases: Case[]): TurnMember[] {
  return cases.map(
    (
      { tone, label = tone ?? '', waitingOn = [], waitingOnChecks, role = 'other', loaded = true, since = null },
      i,
    ) => ({
      pr: { key: `o/r#${i + 1}` },
      parentKey: i ? `o/r#${i}` : null,
      role,
      progress: tone ? ({ tone, label, people: [], waitingOn, waitingOnChecks, since } satisfies PrProgress) : null,
      loaded,
    }),
  )
}

const turnsOf = (members: TurnMember[]) => [...memberTurns(members).values()]

describe('memberTurns', () => {
  it("makes action the viewer's move, and changes requested too on their own PR", () => {
    expect(turnsOf(chain({ tone: 'action' }, { tone: 'blocked', role: 'mine' }, { tone: 'blocked' }))).toEqual([
      'yours',
      'yours',
      'waiting',
    ])
  })

  it('lets a ready PR merge only when everything under it can', () => {
    expect(turnsOf(chain({ tone: 'ready' }, { tone: 'ready' }, { tone: 'waiting' }, { tone: 'ready' }))).toEqual([
      'merge',
      'merge',
      'waiting',
      'waiting',
    ])
  })

  it("knows nothing about a PR whose status isn't loaded, and treats a loaded one without status as waiting", () => {
    expect(turnsOf(chain({ loaded: false }, {}))).toEqual([null, 'waiting'])
  })

  it('keeps drafts apart', () => {
    expect(turnsOf(chain({ tone: 'draft' }))).toEqual(['draft'])
  })
})

describe('turnBuckets', () => {
  const bucketsOf = (...cases: Case[]) => {
    const members = chain(...cases)
    return turnBuckets(members, memberTurns(members))
  }

  it('orders turns by relevance, leaving out empty ones', () => {
    expect(bucketsOf({ tone: 'ready' }, { tone: 'draft' }, { tone: 'action' }).map(b => b.turn)).toEqual([
      'yours',
      'merge',
      'draft',
    ])
  })

  it('uses the shared label for the viewer\'s move, and says "Your move" when they differ', () => {
    expect(bucketsOf({ tone: 'action', label: 'Your review' })[0]).toMatchObject({ label: 'Your review' })
    expect(
      bucketsOf({ tone: 'action', label: 'Your review' }, { tone: 'action', label: 'New feedback' })[0],
    ).toMatchObject({ label: 'Your move' })
  })

  it('waits since its longest-waiting PR came to it', () => {
    expect(
      bucketsOf({ tone: 'action', since: 't2' }, { tone: 'action', since: 't1' }, { tone: 'action' })[0]!.since,
    ).toBe('t1')
    expect(bucketsOf({ tone: 'action' })[0]!.since).toBeNull()
  })

  it('says the shared status of PRs that wait without anyone named', () => {
    const members = chain({ tone: 'done', label: 'Approved' }, { tone: 'done', label: 'Approved' })
    const [bucket] = turnBuckets(members, memberTurns(members))
    expect(turnHeadline(bucket!)).toBe('Approved · 2 PRs')
  })

  it('names everyone it waits for once', () => {
    expect(
      bucketsOf({ tone: 'waiting', waitingOn: ['lucy'] }, { tone: 'waiting', waitingOn: ['lucy', 'ben'] })[0],
    ).toMatchObject({ label: 'Waiting for', waitingFor: 'lucy, ben' })
  })

  it('names checks beside the people, when some PRs only wait for those', () => {
    expect(
      bucketsOf({ tone: 'waiting', waitingOnChecks: true }, { tone: 'waiting', waitingOn: ['lucy'] })[0],
    ).toMatchObject({ label: 'Waiting for', waitingFor: 'lucy · checks' })
    expect(bucketsOf({ tone: 'waiting', waitingOnChecks: true })[0]).toMatchObject({ waitingFor: 'checks' })
  })
})

describe('turnHeadline', () => {
  const headline = (...cases: Case[]) => {
    const members = chain(...cases)
    return turnHeadline(turnBuckets(members, memberTurns(members))[0]!)
  }

  it('says each turn as one line, counting its PRs rather than naming them', () => {
    expect(headline({ tone: 'action', label: 'Your review' })).toBe('Your review on 1 PR')
    expect(headline({ tone: 'action', label: 'Your review' }, { tone: 'action', label: 'Your review' })).toBe(
      'Your review on 2 PRs',
    )
    expect(headline({ tone: 'ready' })).toBe('1 PR can merge now')
    expect(headline({ tone: 'waiting', waitingOn: ['lucy'] })).toBe('Waiting for lucy')
    expect(headline({ tone: 'waiting', waitingOnChecks: true }, { tone: 'waiting', waitingOn: ['lucy'] })).toBe(
      'Waiting for lucy · checks',
    )
    expect(headline({ tone: 'draft' }, { tone: 'draft' })).toBe('2 drafts')
  })
})

describe('leadingTone', () => {
  const toneOf = (...cases: Case[]) => {
    const members = chain(...cases)
    return leadingTone(members, memberTurns(members))
  }

  it("goes by the most relevant turn, so drafts on top don't hide feedback below", () => {
    expect(toneOf({ tone: 'action' }, { tone: 'draft' }, { tone: 'draft' })).toBe('action')
  })

  it('takes the least advanced PR within that turn', () => {
    expect(toneOf({ tone: 'waiting' }, { tone: 'done' })).toBe('waiting')
    expect(toneOf({ tone: 'action' }, { tone: 'blocked', role: 'mine' })).toBe('blocked')
  })

  it('claims nothing while any PR is unknown', () => {
    expect(toneOf({ tone: 'ready' }, { loaded: false })).toBeNull()
  })
})
