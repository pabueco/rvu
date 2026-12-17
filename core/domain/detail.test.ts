import { describe, expect, it } from 'vitest'
import { headHunk, isNewFileHunk, lastLines, parseDiffHunk, tailHunk } from './diffHunk'
import { DEFAULT_POLICY, type StatePolicy } from './threadState'
import { buildThreadTimeline, collapseTimeline, pushLabel, startsFolded, type TimelineItem } from './threadTimeline'
import type { ConvEvent, PullSnapshot, ThreadRecord } from './types'

describe('parseDiffHunk', () => {
  const hunk = '@@ -10,3 +20,4 @@ function x() {\n a\n-b\n+c\n+d\n e'

  it('numbers each side from the header', () => {
    expect(parseDiffHunk(hunk)).toEqual([
      { type: 'hunk', text: '@@ -10,3 +20,4 @@ function x() {', oldLine: null, newLine: null },
      { type: 'context', text: 'a', oldLine: 10, newLine: 20 },
      { type: 'del', text: 'b', oldLine: 11, newLine: null },
      { type: 'add', text: 'c', oldLine: null, newLine: 21 },
      { type: 'add', text: 'd', oldLine: null, newLine: 22 },
      { type: 'context', text: 'e', oldLine: 12, newLine: 23 },
    ])
  })

  it('handles a header without counts', () => {
    expect(parseDiffHunk('@@ -1 +1 @@\n x')[1]).toMatchObject({ oldLine: 1, newLine: 1 })
  })

  it('skips the no-newline marker, and copes with CRLF', () => {
    const lines = parseDiffHunk('@@ -1 +1 @@\r\n-x\r\n\\ No newline at end of file\r\n+y')
    expect(lines.map(l => l.type)).toEqual(['hunk', 'del', 'add'])
    expect(lines[1]!.text).toBe('x')
  })

  it('keeps lines that look like markers in the content', () => {
    expect(parseDiffHunk('@@ -1 +1 @@\n+@@ not a header')[1]).toMatchObject({ type: 'add', text: '@@ not a header' })
  })

  it('handles missing hunks', () => {
    expect(parseDiffHunk(null)).toEqual([])
    expect(parseDiffHunk('')).toEqual([])
  })

  it('lastLines leaves out the header', () => {
    expect(lastLines(parseDiffHunk(hunk), 2).map(l => l.text)).toEqual(['d', 'e'])
    expect(lastLines(parseDiffHunk(hunk), 99)).toHaveLength(5)
  })

  it('tailHunk keeps the last lines, numbered as before', () => {
    const tail = tailHunk(hunk, 3)
    expect(tail).toBe('@@ -12,1 +21,3 @@\n+c\n+d\n e')
    expect(parseDiffHunk(tail).slice(1)).toEqual(parseDiffHunk(hunk).slice(-3))
  })

  it('tailHunk counts both sides', () => {
    expect(tailHunk(hunk, 99)).toBe('@@ -10,3 +20,4 @@\n a\n-b\n+c\n+d\n e')
    expect(tailHunk('', 3)).toBe('')
  })

  describe('tailHunk with the lines a thread is about', () => {
    it('keeps them all when they are more than the count, with the removed ones between', () => {
      expect(tailHunk(hunk, 1, { side: 'new', start: 20, end: 23 })).toBe('@@ -10,3 +20,4 @@\n a\n-b\n+c\n+d\n e')
    })

    it('still keeps the count when they are fewer', () => {
      expect(tailHunk(hunk, 3, { side: 'new', start: 23, end: 23 })).toBe(tailHunk(hunk, 3))
    })

    it('finds them on the old side', () => {
      expect(tailHunk(hunk, 1, { side: 'old', start: 11, end: 12 })).toBe('@@ -11,2 +21,3 @@\n-b\n+c\n+d\n e')
    })

    it('keeps the count when the hunk has none of them', () => {
      expect(tailHunk(hunk, 2, { side: 'new', start: 90, end: 95 })).toBe(tailHunk(hunk, 2))
    })
  })

  it('headHunk keeps the first lines of a change', () => {
    const removed = ['-1', '-2', '-3', '-4', '-5']
    const added = ['+1', '+2', '+3', '+4', '+5']
    const change = ['@@ -11,5 +11,5 @@', ...removed, ...added].join('\n')
    expect(headHunk(change, 8)).toBe(['@@ -11,5 +11,3 @@', ...removed, ...added.slice(0, 3)].join('\n'))
  })

  it('headHunk keeps several hunks apart, so their lines keep their numbers', () => {
    const changes = '@@ -1,1 +1,2 @@\n a\n+b\n@@ -20,2 +21,2 @@\n e\n-c\n+d'

    expect(headHunk(changes, 3)).toBe('@@ -1,1 +1,2 @@\n a\n+b\n@@ -20,1 +21,1 @@\n e')
    expect(headHunk(changes, 40)).toBe(changes)
  })

  it('isNewFileHunk tells a new file by its empty old side', () => {
    expect(isNewFileHunk('@@ -0,0 +1,22 @@\n+a')).toBe(true)
    expect(isNewFileHunk(hunk)).toBe(false)
  })
})

describe('buildThreadTimeline', () => {
  const thread = { key: 'T', kind: 'code' } as ThreadRecord
  const say = (at: string, extra: Partial<ConvEvent> = {}): ConvEvent => ({
    id: `c${at}`,
    kind: 'comment',
    prKey: 'p',
    threadKey: 'T',
    at,
    actor: { login: 'anna', kind: 'user' },
    body: 'x',
    ...extra,
  })
  const push = (at: string, kind: 'push' | 'force_push' = 'push', commit = `sha${at}`): ConvEvent => ({
    id: `p${at}`,
    kind,
    prKey: 'p',
    at,
    actor: { login: 'ben', kind: 'user' },
    commit,
  })
  const build = (events: ConvEvent[]) => buildThreadTimeline({ events } as PullSnapshot, thread)
  const shape = (items: TimelineItem[]) => items.map(i => (i.kind === 'message' ? i.event.at : `push×${i.count}`))

  it('orders messages and pushes by time', () => {
    expect(shape(build([say('t3'), push('t2'), say('t1')]))).toEqual(['t1', 'push×1', 't3'])
  })

  it('shows pushes after the last comment too', () => {
    expect(shape(build([say('t1'), push('t2')]))).toEqual(['t1', 'push×1'])
  })

  it('leaves out pushes from before the thread started', () => {
    expect(shape(build([push('t1'), say('t2')]))).toEqual(['t2'])
  })

  it('collapses consecutive pushes, keeping the newest commit', () => {
    const items = build([
      say('t1'),
      push('t2', 'force_push'),
      push('t3', 'force_push'),
      push('t4', 'force_push', 'newest'),
      say('t5'),
    ])
    expect(shape(items)).toEqual(['t1', 'push×3', 't5'])
    const marker = items[1]!
    if (marker.kind !== 'pushes') throw new Error('expected pushes')
    expect(marker).toMatchObject({ forced: 3, commit: 'newest', at: 't4', actor: 'ben' })
  })

  it('keeps separate markers when a comment comes between', () => {
    expect(shape(build([say('t1'), push('t2'), say('t3'), push('t4')]))).toEqual(['t1', 'push×1', 't3', 'push×1'])
  })

  it('ignores events on other threads', () => {
    expect(shape(build([say('t1'), say('t2', { threadKey: 'OTHER' })]))).toEqual(['t1'])
  })

  it('is empty for a thread with no events', () => {
    expect(build([push('t1')])).toEqual([])
  })

  it('keeps bot comments in view but marks them as not counted', () => {
    const main = { key: 'T', kind: 'main' } as ThreadRecord
    const bot = say('t1', { actor: { login: 'ci', kind: 'bot' } })
    const [item] = buildThreadTimeline({ events: [bot] } as PullSnapshot, main)
    expect(item).toMatchObject({ kind: 'message', counted: false })
  })

  it('follows the policy on what counts', () => {
    const main = { key: 'T', kind: 'main' } as ThreadRecord
    const bot = say('t1', { actor: { login: 'ci', kind: 'bot' } })
    const counted = (policy: StatePolicy, event: ConvEvent) =>
      buildThreadTimeline({ events: [event] } as PullSnapshot, main, policy)[0]
    expect(counted({ ...DEFAULT_POLICY, countedBots: ['ci'] }, bot)).toMatchObject({ counted: true })
    expect(counted({ ...DEFAULT_POLICY, ignoredLogins: ['anna'] }, say('t1'))).toMatchObject({ counted: false })
  })

  describe('reviews in the main thread', () => {
    const main = { key: 'T', kind: 'main' } as ThreadRecord
    const anna = { login: 'anna', kind: 'user' as const }
    const ben = { login: 'ben', kind: 'user' as const }
    const review = (at: string, extra: Partial<ConvEvent> = {}) =>
      say(at, { id: `r${at}`, kind: 'review', threadKey: `T:r:${at}`, reviewState: 'CHANGES_REQUESTED', ...extra })
    const inlineOnly = (at: string, count: number, actor = anna) =>
      review(at, { threadKey: undefined, reviewState: 'COMMENTED', body: '', inlineCommentCount: count, actor })
    const onMain = (events: ConvEvent[]) => buildThreadTimeline({ events } as PullSnapshot, main)
    const brief = (items: TimelineItem[]) =>
      items.map(i => {
        if (i.kind === 'inline') return `${i.actor}×${i.count}`
        return i.kind === 'message' ? i.event.at : 'push'
      })

    it('merges them with the comments, in time order', () => {
      const items = onMain([say('t3'), review('t2'), say('t1')])
      expect(brief(items)).toEqual(['t1', 't2', 't3'])
      expect(items[1]).toMatchObject({ kind: 'message', counted: true, event: { kind: 'review' } })
    })

    it('leaves them out of other threads', () => {
      expect(shape(build([say('t1'), review('t2'), inlineOnly('t3', 2)]))).toEqual(['t1'])
      const summary = { key: 'T:r:t2', kind: 'review_summary' } as ThreadRecord
      const own = buildThreadTimeline({ events: [review('t1'), review('t2')] } as PullSnapshot, summary)
      expect(own.map(i => i.key)).toEqual(['rt2'])
    })

    it('shows a review that only wraps inline comments as a marker', () => {
      expect(onMain([say('t1'), inlineOnly('t2', 3)])[1]).toEqual({
        kind: 'inline',
        key: 'inline:rt2',
        actor: 'anna',
        count: 3,
        at: 't2',
        reviewIds: ['rt2'],
      })
    })

    it('collapses consecutive markers from one person, keeping the newest time', () => {
      const items = onMain([inlineOnly('t1', 1), inlineOnly('t2', 2)])
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({ actor: 'anna', count: 3, at: 't2', reviewIds: ['rt1', 'rt2'] })
    })

    it('keeps markers apart across another person, a message or a push', () => {
      expect(brief(onMain([inlineOnly('t1', 1), inlineOnly('t2', 1, ben)]))).toEqual(['anna×1', 'ben×1'])
      expect(brief(onMain([inlineOnly('t1', 1), say('t2'), inlineOnly('t3', 1)]))).toEqual(['anna×1', 't2', 'anna×1'])
      expect(brief(onMain([inlineOnly('t1', 1), push('t2'), inlineOnly('t3', 1)]))).toEqual([
        'anna×1',
        'push',
        'anna×1',
      ])
    })

    it('leaves out hidden reviews and ones with nothing to show', () => {
      const hidden = review('t2', { threadKey: undefined, minimized: true, inlineCommentCount: 2 })
      expect(brief(onMain([say('t1'), hidden, inlineOnly('t3', 0)]))).toEqual(['t1'])
    })

    it("marks a bot's review as not counted", () => {
      const [item] = onMain([review('t1', { actor: { login: 'ci', kind: 'bot' } })])
      expect(item).toMatchObject({ kind: 'message', counted: false })
    })
  })

  it('flags approximate times', () => {
    const [, marker] = build([say('t1'), { ...push('t2'), atApprox: true }])
    expect(marker).toMatchObject({ approx: true })
  })
})

describe('collapseTimeline', () => {
  const event = (id: string, extra: Partial<ConvEvent>): ConvEvent => ({
    id,
    kind: 'comment',
    prKey: 'p',
    at: id,
    actor: { login: 'anna', kind: 'user' },
    ...extra,
  })
  const push = (id: string) => event(id, { kind: 'push' })
  const inlineReview = (id: string, count: number) =>
    event(id, { kind: 'review', reviewState: 'COMMENTED', inlineCommentCount: count })

  it('joins back-to-back pushes', () => {
    const [item, ...rest] = collapseTimeline([push('t1'), push('t2')], () => true)
    expect(rest).toEqual([])
    expect(item).toMatchObject({ kind: 'pushes', count: 2 })
  })

  it("joins one person's inline-only reviews in a row", () => {
    const [item, ...rest] = collapseTimeline([inlineReview('t1', 2), inlineReview('t2', 3)], () => true)
    expect(rest).toEqual([])
    expect(item).toMatchObject({ kind: 'inline', count: 5, reviewIds: ['t1', 't2'] })
  })

  const kinds = (items: TimelineItem[]) =>
    items.map(item => `${item.kind}:${item.kind === 'message' ? '' : item.actor}`)
  const ben = { login: 'ben', kind: 'user' } as const

  it('keeps pushes apart when a message comes between', () => {
    const items = collapseTimeline([push('t1'), event('t2', {}), push('t3')], () => true)
    expect(kinds(items)).toEqual(['pushes:anna', 'message:', 'pushes:anna'])
  })

  it('starts new pushes when someone else pushes', () => {
    const items = collapseTimeline([push('t1'), push('t2'), event('t3', { kind: 'push', actor: ben })], () => true)
    expect(kinds(items)).toEqual(['pushes:anna', 'pushes:ben'])
    expect(items[0]).toMatchObject({ count: 2 })
  })

  it('joins a push whose pusher is unknown', () => {
    const items = collapseTimeline([push('t1'), event('t2', { kind: 'push', actor: null })], () => true)
    expect(kinds(items)).toEqual(['pushes:anna'])
  })

  it("starts new inline comments at another person's inline-only review", () => {
    const theirs = { ...inlineReview('t2', 1), actor: ben }
    const items = collapseTimeline([inlineReview('t1', 2), theirs], () => true)
    expect(kinds(items)).toEqual(['inline:anna', 'inline:ben'])
  })

  it('keeps messages apart, with what counts', () => {
    const items = collapseTimeline([event('t1', {}), event('t2', {})], e => e.id === 't2')
    expect(items.map(i => i.kind === 'message' && i.counted)).toEqual([false, true])
  })
})

describe('startsFolded', () => {
  const uncounted = { event: {}, counted: false }

  it('folds tool and bot output among other messages', () => {
    expect(startsFolded(uncounted, 'main')).toBe(true)
    expect(startsFolded(uncounted, 'code')).toBe(true)
  })

  it('leaves a review or a description open, as it is all its thread has', () => {
    expect(startsFolded(uncounted, 'review_summary')).toBe(false)
    expect(startsFolded(uncounted, 'description')).toBe(false)
  })

  it("leaves what counts and the viewer's pending words open", () => {
    expect(startsFolded({ event: {}, counted: true }, 'main')).toBe(false)
    expect(startsFolded({ event: { pending: true }, counted: false }, 'main')).toBe(false)
  })
})

describe('pushLabel', () => {
  const marker = (extra: object) =>
    ({
      kind: 'pushes',
      key: 'k',
      at: 't',
      approx: false,
      actor: null,
      commit: 'abcdef1234',
      count: 1,
      forced: 0,
      ...extra,
    }) as Extract<TimelineItem, { kind: 'pushes' }>

  it('describes one push', () => {
    expect(pushLabel(marker({}))).toBe('pushed abcdef1')
    expect(pushLabel(marker({ forced: 1 }))).toBe('force-pushed abcdef1')
  })

  it('describes several', () => {
    expect(pushLabel(marker({ count: 3 }))).toBe('pushed 3 commits, now at abcdef1')
    expect(pushLabel(marker({ count: 3, forced: 3 }))).toBe('force-pushed 3 times, now at abcdef1')
    expect(pushLabel(marker({ count: 3, forced: 1 }))).toBe('force-pushed and pushed 2 commits, now at abcdef1')
  })

  it('copes without a commit', () => {
    expect(pushLabel(marker({ commit: null }))).toBe('pushed')
  })
})
