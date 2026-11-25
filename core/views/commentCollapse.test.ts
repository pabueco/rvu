import { describe, expect, it } from 'vitest'
import { newCommentDraft } from '../drafts/drafts'
import { isCollapsed, settledOf, type FoldChoice } from './commentCollapse'
import type { CommentItem, DiffThread } from './diffComments'

const lines = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 } as const

function threadItem(extra: Partial<DiffThread> = {}): CommentItem {
  const thread: DiffThread = {
    key: 'o/r#1:t:T1',
    path: 'a.ts',
    place: lines,
    resolved: false,
    done: false,
    needsYou: false,
    authors: [],
    view: null,
    pending: null,
    ...extra,
  }
  return { kind: 'thread', key: thread.key, thread, lines: null }
}

const draftItem: CommentItem = {
  kind: 'draft',
  key: 'o/r#1:new:x',
  draft: newCommentDraft('o/r#1', 'x', { path: 'a.ts', place: lines, commit: 'h1' }, 't0'),
  lines: null,
}

describe('settledOf', () => {
  it('says why a thread starts collapsed', () => {
    expect(settledOf(threadItem())).toBeNull()
    expect(settledOf(threadItem({ resolved: true }))).toBe('resolved')
    expect(settledOf(threadItem({ done: true }))).toBe('done')
    expect(settledOf(threadItem({ place: null }))).toBe('outdated')
  })

  it('keeps new comments and pending-only threads open', () => {
    expect(settledOf(draftItem)).toBeNull()
    const pending = { id: 'p', threadKey: null, path: 'a.ts', line: null, place: null, body: '', url: '' }
    expect(settledOf(threadItem({ place: null, pending }))).toBeNull()
  })
})

describe('isCollapsed', () => {
  it('collapses what is settled, and nothing else', () => {
    expect(isCollapsed(null, undefined, false)).toBe(false)
    expect(isCollapsed('resolved', undefined, false)).toBe(true)
  })

  it('never folds a card the viewer is in or has a draft in', () => {
    expect(isCollapsed('resolved', undefined, true)).toBe(false)
  })

  it('follows what the viewer chose, even on a card they are in', () => {
    const closed: FoldChoice = { collapsed: true, settled: null }
    expect(isCollapsed(null, closed, true)).toBe(true)
    expect(isCollapsed('done', { collapsed: false, settled: 'done' }, false)).toBe(false)
  })

  it('forgets the choice once the thread settles differently', () => {
    const openedWhileOpen: FoldChoice = { collapsed: false, settled: null }
    expect(isCollapsed('resolved', openedWhileOpen, false)).toBe(true)
    const closedWhileResolved: FoldChoice = { collapsed: true, settled: 'resolved' }
    expect(isCollapsed(null, closedWhileResolved, false)).toBe(false)
  })
})
