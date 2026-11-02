import { describe, expect, it } from 'vitest'
import { lastLines, parseDiffHunk } from './diffHunk'
import { vscodeLink } from './editorLink'
import { buildThreadTimeline, pushLabel, type TimelineItem } from './threadTimeline'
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
})

describe('vscodeLink', () => {
  it('builds a link with a line', () => {
    expect(vscodeLink('/Users/me/code', 'src/a.ts', 12)).toBe('vscode://file/Users/me/code/src/a.ts:12')
  })

  it('tolerates a trailing slash and no line', () => {
    expect(vscodeLink('/code/', 'a.ts', null)).toBe('vscode://file/code/a.ts')
  })

  it('encodes characters a URL can\'t hold', () => {
    expect(vscodeLink('/my code', 'a#b.ts', 1)).toBe('vscode://file/my%20code/a%23b.ts:1')
  })
})

describe('buildThreadTimeline', () => {
  const thread = { key: 'T', kind: 'code' } as ThreadRecord
  const say = (at: string, extra: Partial<ConvEvent> = {}): ConvEvent => ({
    id: `c${at}`, kind: 'comment', prKey: 'p', threadKey: 'T', at, actor: { login: 'anna', kind: 'user' }, body: 'x', ...extra,
  })
  const push = (at: string, kind: 'push' | 'force_push' = 'push', commit = `sha${at}`): ConvEvent => ({
    id: `p${at}`, kind, prKey: 'p', at, actor: { login: 'ben', kind: 'user' }, commit,
  })
  const build = (events: ConvEvent[]) =>
    buildThreadTimeline({ events } as PullSnapshot, thread)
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
    const items = build([say('t1'), push('t2', 'force_push'), push('t3', 'force_push'), push('t4', 'force_push', 'newest'), say('t5')])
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

  it('flags approximate times', () => {
    const [, marker] = build([say('t1'), { ...push('t2'), atApprox: true }])
    expect(marker).toMatchObject({ approx: true })
  })
})

describe('pushLabel', () => {
  const marker = (extra: object) => ({ kind: 'pushes', key: 'k', at: 't', approx: false, actor: null, commit: 'abcdef1234', count: 1, forced: 0, ...extra }) as Extract<TimelineItem, { kind: 'pushes' }>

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
