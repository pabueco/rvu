import { describe, expect, it } from 'vitest'
import type { Compared } from '../domain/changeUnderThread'
import type { FileChange } from '../domain/prFiles'
import type { ThreadView } from '../domain/threadView'
import {
  agree,
  applyUpdate,
  candidatesAt,
  carryRegions,
  dismiss,
  linkedThread,
  matchEarlier,
  nextKey,
  reportedAgain,
  sectionOf,
  sortFindings,
  undoDecision,
  withReason,
  type Finding,
  type ReviewPoint,
} from './findings'
import type { Region } from './regions'

const PATH = 'server/export.ts'

const region = (over: Partial<Region> = {}): Region => ({
  path: PATH,
  at: 'head',
  start: 20,
  end: 21,
  firstLine: 'x',
  role: 'the change',
  commit: 'c1',
  changed: true,
  ...over,
})

const point = (reviewId = 'r1'): ReviewPoint => ({
  reviewId,
  typeName: 'Regressions',
  base: 'b1',
  head: 'h1',
  own: true,
  at: '2026-12-12T10:00:00Z',
})

const finding = (over: Partial<Finding> = {}): Finding => ({
  prKey: 'o/r#1',
  key: 'f1',
  order: 1,
  kind: 'Regression',
  severity: 'medium',
  title: 'Drops rows',
  before: 'kept',
  now: 'dropped',
  regions: [region()],
  howToCheck: 'run it',
  unconfirmed: '',
  threadKey: null,
  found: point(),
  decision: null,
  history: [],
  ...over,
})

const update = (status: 'addressed' | 'still_there' | 'gone' | 'worse', note = 'note') => ({
  status,
  note,
  regions: [],
})

describe('sections', () => {
  it('puts a finding by what was decided and what later reviews saw', () => {
    const f = finding()
    expect(sectionOf(f)).toBe('to-check')
    expect(sectionOf(agree(f, 't', null))).toBe('agreed')
    expect(sectionOf(dismiss(f, 't'))).toBe('dismissed')
    expect(sectionOf(applyUpdate(f, update('addressed'), point('r2')))).toBe('addressed')
    expect(sectionOf(applyUpdate(agree(f, 't', null), update('addressed'), point('r2')))).toBe('addressed')
    expect(sectionOf(applyUpdate(agree(f, 't', null), update('still_there'), point('r2')))).toBe('agreed')
  })

  it('puts a gone finding in addressed, and keeps a to-check one there when it is still there', () => {
    expect(sectionOf(applyUpdate(finding(), update('gone'), point('r2')))).toBe('addressed')
    expect(sectionOf(applyUpdate(finding(), update('still_there'), point('r2')))).toBe('to-check')
  })

  it('reopens a dismissed finding that got worse', () => {
    const worse = applyUpdate(dismiss(finding(), 't'), update('worse', 'now crashes'), point('r2'))

    expect(sectionOf(worse)).toBe('to-check')
    expect(worse.decision).toBeNull()
    expect(worse.history.at(-1)).toMatchObject({ event: 'worse', note: 'now crashes' })
  })
})

describe('decisions', () => {
  it('undo after a comment keeps nothing but the finding', () => {
    const place = { subject: 'lines', side: 'new', startSide: 'new', start: 20, end: 21 } as const
    const agreed = agree(finding(), 't', { kind: 'comment', draftKey: 'd1', path: PATH, place })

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

describe('reportedAgain', () => {
  it('adds seen-again once per review on a dismissed finding', () => {
    const once = reportedAgain(dismiss(finding(), 't'), point('r2'))
    const twice = reportedAgain(once, point('r2'))

    expect(once.history.map(e => e.event)).toEqual(['seen-again'])
    expect(twice.history).toHaveLength(1)
  })

  it('adds nothing when the review already updated the finding', () => {
    const updated = applyUpdate(finding(), update('still_there'), point('r2'))

    expect(reportedAgain(updated, point('r2'))).toBe(updated)
  })

  it('adds still-there on another', () => {
    expect(reportedAgain(agree(finding(), 't', null), point('r2')).history.map(e => e.event)).toEqual(['still-there'])
  })
})

describe('matchEarlier', () => {
  const first = region({ start: 21, end: 22 })
  const candidate = (
    over: Partial<Finding>,
    firstNow: { start: number; end: number } | null = { start: 20, end: 21 },
  ) => ({
    finding: finding(over),
    firstNow,
  })

  it('picks the finding the report names, whatever else', () => {
    const candidates = [
      candidate({ key: 'f1' }),
      candidate({ key: 'f2', kind: 'Other', regions: [region({ path: 'z.ts' })] }),
    ]

    expect(matchEarlier({ kind: 'Regression', sameAs: 'f2', first }, candidates)?.key).toBe('f2')
  })

  it('matches the same kind, in any case, on the same path and overlapping lines', () => {
    expect(matchEarlier({ kind: 'regression', sameAs: null, first }, [candidate({})])?.key).toBe('f1')
  })

  it('does not match another kind, another path or no overlap', () => {
    const report = { kind: 'Regression', sameAs: null, first }

    expect(matchEarlier({ ...report, kind: 'Other' }, [candidate({})])).toBeNull()
    expect(matchEarlier({ ...report, first: region({ path: 'z.ts', start: 21, end: 22 }) }, [candidate({})])).toBeNull()
    expect(matchEarlier(report, [candidate({}, { start: 30, end: 31 })])).toBeNull()
  })

  it("a base-side candidate doesn't match a head-side report on the same lines", () => {
    const base = candidate({ regions: [region({ at: 'base' })] })

    expect(matchEarlier({ kind: 'Regression', sameAs: null, first }, [base])).toBeNull()
  })

  it('matches a candidate without lines only by name', () => {
    const candidates = [candidate({}, null)]

    expect(matchEarlier({ kind: 'Regression', sameAs: null, first }, candidates)).toBeNull()
    expect(matchEarlier({ kind: 'Regression', sameAs: 'f1', first }, candidates)?.key).toBe('f1')
  })
})

describe('candidatesAt', () => {
  const addressed = applyUpdate(
    finding({ key: 'f3' }),
    { status: 'addressed', note: 'fixed', regions: [] },
    point('r2'),
  )

  it("leaves out addressed findings, and gives the rest's first region carried to the head", () => {
    const earlier = finding({ key: 'f1', found: { ...point(), head: 'h0' } })
    const carried = new Map([['f1', [{ start: 30, end: 31 }]]])

    expect(candidatesAt([earlier, addressed], 'h1', carried)).toEqual([
      { finding: earlier, firstNow: { start: 30, end: 31 } },
    ])
  })

  it('takes the first region as it is for a finding found at the same head', () => {
    const sameHead = finding({ key: 'f2' })

    expect(candidatesAt([sameHead], 'h1', new Map())).toEqual([{ finding: sameHead, firstNow: { start: 20, end: 21 } }])
  })

  it("gives no lines for a finding whose regions couldn't be carried", () => {
    const earlier = finding({ found: { ...point(), head: 'h0' } })

    expect(candidatesAt([earlier], 'h1', new Map([['f1', [null]]]))[0]?.firstNow).toBeNull()
    expect(candidatesAt([earlier], 'h1', new Map())[0]?.firstNow).toBeNull()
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

  it('keeps a named thread on the PR, a person’s included, and falls back when it is not there', () => {
    const views = [view('t1', { author: 'user', start: 50, end: 50 }), view('t2')]

    expect(linkedThread('t1', region(), views)).toBe('t1')
    expect(linkedThread('missing', region(), views)).toBe('t2')
  })

  it('links an open bot thread on the first region’s lines', () => {
    expect(linkedThread(null, region(), [view('t1')])).toBe('t1')
  })

  it('skips a resolved thread, a person’s, one on the old side and one on other lines', () => {
    const views = [
      view('resolved', { resolved: true }),
      view('person', { author: 'user' }),
      view('old', { side: 'old' }),
      view('far', { start: 30, end: 31 }),
    ]

    expect(linkedThread(null, region(), views)).toBeNull()
  })
})

describe('carryRegions', () => {
  const file = (patch: string | null, path = PATH): FileChange => ({
    path,
    previousPath: null,
    status: 'modified',
    additions: 1,
    deletions: 0,
    blobSha: 'blob',
    patch,
  })
  const compared = (files: FileChange[]): Compared => ({ base: 'base', files })

  // The newer head adds one line at the top of the file.
  const addedFirst = file('@@ -1,1 +1,2 @@\n+new\n a')
  const unchanged = compared([])
  const region20 = region({ start: 20, end: 21 })

  it('moves a head region below an added line down by one', () => {
    const carried = carryRegions([region20], compared([file('@@ -1,1 +1,1 @@\n-a\n+a')]), compared([addedFirst]), null)

    expect(carried).toEqual([{ start: 21, end: 22 }])
  })

  it('keeps a base region where it is', () => {
    const base = region({ at: 'base' })

    expect(carryRegions([base], unchanged, compared([addedFirst]), null)).toEqual([{ start: 20, end: 21 }])
  })

  it('gives null for a file whose patch is missing', () => {
    expect(carryRegions([region20], unchanged, compared([file(null)]), null)).toEqual([null])
  })

  it('keeps a region in a file the PR does not change, unless the plain diff between the heads moves it', () => {
    expect(carryRegions([region20], unchanged, unchanged, null)).toEqual([{ start: 20, end: 21 }])
    expect(carryRegions([region20], unchanged, unchanged, [])).toEqual([{ start: 20, end: 21 }])
    expect(carryRegions([region20], unchanged, unchanged, [file('@@ -1,1 +1,2 @@\n+new\n a')])).toEqual([
      { start: 21, end: 22 },
    ])
    expect(carryRegions([region20], unchanged, unchanged, [file(null)])).toEqual([null])
  })
})
