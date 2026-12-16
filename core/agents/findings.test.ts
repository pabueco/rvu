import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import { finding, region, reviewPoint } from '../testing/builders'
import {
  agree,
  dismiss,
  earlierNamed,
  linkedThread,
  markAddressed,
  nextKey,
  sectionOf,
  sortFindings,
  toCheckText,
  undoDecision,
  withReason,
} from './findings'

const PATH = 'server/export.ts'

/** The review after the one that found it. */
const later = reviewPoint({ reviewId: 'r2' })

const fixed = { note: 'The new check fixes it.', regions: [region({ start: 30, end: 31 })] }

describe('toCheckText', () => {
  it('says nothing, one finding or several', () => {
    expect(toCheckText(0)).toBe('nothing to check')
    expect(toCheckText(1)).toBe('1 finding to check')
    expect(toCheckText(3)).toBe('3 findings to check')
  })
})

describe('sections', () => {
  it('puts a finding by what was decided and whether a later review saw it addressed', () => {
    const f = finding()
    expect(sectionOf(f)).toBe('to-check')
    expect(sectionOf(agree(f, 't', null))).toBe('agreed')
    expect(sectionOf(dismiss(f, 't'))).toBe('dismissed')
    expect(sectionOf(markAddressed(f, fixed, later))).toBe('addressed')
    expect(sectionOf(markAddressed(agree(f, 't', null), fixed, later))).toBe('addressed')
  })
})

describe('markAddressed', () => {
  it('marking a finding addressed keeps the note and the regions', () => {
    expect(markAddressed(finding(), fixed, later).addressed).toEqual({ by: later, ...fixed })
  })
})

describe('earlierNamed', () => {
  const earlier = [finding({ key: 'f1' }), finding({ key: 'f2', order: 2 })]

  it('a finding without sameAs is new even on the same lines', () => {
    expect(earlierNamed(null, earlier)).toEqual({ ok: true, finding: null })
  })

  it('gives the earlier finding sameAs names', () => {
    expect(earlierNamed('f2', earlier)).toEqual({ ok: true, finding: earlier[1] })
  })

  it('sameAs naming an unknown key is refused with the known keys', () => {
    expect(earlierNamed('f9', earlier)).toEqual({
      ok: false,
      error: "sameAs f9 isn't an earlier finding in findings.json. Those are f1, f2.",
    })
  })
})

describe('decisions', () => {
  it('undo after a comment keeps nothing but the finding', () => {
    const agreed = agree(finding(), 't', { kind: 'comment', draftKey: 'd1' })

    expect(undoDecision(agreed).decision).toBeNull()
  })

  it('withReason only changes a dismissed finding', () => {
    const agreed = agree(finding(), 't', null)
    expect(withReason(agreed, 'wrong', 'n')).toBe(agreed)

    expect(withReason(dismiss(finding(), 't'), 'wrong', 'n').decision).toEqual({
      kind: 'dismissed',
      at: 't',
      reason: 'wrong',
      note: 'n',
    })
  })
})

describe('sorting', () => {
  it('puts high before medium before low, then by order', () => {
    const list = [
      finding({ key: 'f1', order: 1, severity: 'low' }),
      finding({ key: 'f2', order: 2, severity: 'high' }),
      finding({ key: 'f3', order: 3, severity: 'medium' }),
      finding({ key: 'f4', order: 4, severity: 'high' }),
    ]

    expect(sortFindings(list).map(f => f.key)).toEqual(['f2', 'f4', 'f3', 'f1'])
  })
})

describe('nextKey', () => {
  it('goes on from the highest order', () => {
    expect(nextKey([])).toEqual({ key: 'f1', order: 1 })
    expect(nextKey([finding(), finding({ key: 'f3', order: 3 })])).toEqual({ key: 'f4', order: 4 })
  })
})

describe('linkedThread', () => {
  const view = (
    key: string,
    over: { author?: 'bot' | 'user'; resolved?: boolean; side?: 'new' | 'old'; start?: number; end?: number } = {},
  ) =>
    ({
      thread: {
        key,
        kind: 'code',
        path: PATH,
        isResolved: over.resolved ?? false,
        place: {
          subject: 'lines',
          side: over.side ?? 'new',
          startSide: over.side ?? 'new',
          start: over.start ?? 21,
          end: over.end ?? 22,
        },
      },
      messages: [{ actor: { kind: over.author ?? 'bot' } }],
    }) as unknown as ThreadView

  it('keeps a named thread on the PR, a person’s included', () => {
    const views = [view('t1', { author: 'user', start: 50, end: 50 }), view('t2')]

    expect(linkedThread('t1', views)).toBe('t1')
    expect(linkedThread('missing', views)).toBeNull()
  })

  it('leaves out a thread of the pending review, which can’t be answered', () => {
    expect(linkedThread('t1', [{ ...view('t1'), state: 'pending' }])).toBeNull()
  })

  it('a thread is linked only when the agent names it', () => {
    expect(linkedThread(null, [view('t1')])).toBeNull()
  })
})
