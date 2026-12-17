import { describe, expect, it } from 'vitest'
import { deriveThreadViews, emptyLocalState, type ThreadView } from '../domain/threadView'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import { newCommentDraft } from '../drafts/drafts'
import type { ItemAnswer } from '../agents/reports'
import { anna, codeThread, comment, item, pr, snapshot } from '../testing/builders'
import { isCollapsed, settledOf, withoutStaleChoices, type FoldChoice } from './commentCollapse'
import type { CommentItem, DiffThread } from './diffComments'

const lines = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 } as const

function diffThread(extra: Partial<DiffThread> = {}): DiffThread {
  return {
    key: 'o/r#1:t:T1',
    path: 'a.ts',
    place: lines,
    resolved: false,
    done: false,
    needsYou: false,
    authors: [],
    view: viewOf(),
    ...extra,
  }
}

/** The thread's view on its own PR, where GitHub places it, or not once it's outdated. */
function viewOf(extra: Partial<ThreadRecord> = {}, said: Partial<ConvEvent> = {}): ThreadView {
  const pullRequest = pr(1)
  const thread = codeThread(pullRequest, 'T1', extra)
  const events = [{ ...comment(thread.key, pullRequest.key, anna, '2026-01-01T00:00:00Z'), ...said }]
  const views = deriveThreadViews({
    snapshots: [snapshot(pullRequest, { threads: [thread], events })],
    viewer: { login: 'me', teams: [] },
    local: emptyLocalState(),
  })
  return views.find(view => view.thread.key === thread.key)!
}

function threadItem(extra: Partial<DiffThread> = {}): CommentItem {
  const thread = diffThread(extra)
  return { kind: 'thread', key: thread.key, thread, lines: null }
}

const draftItem: CommentItem = {
  kind: 'draft',
  key: 'o/r#1:new:x',
  draft: newCommentDraft('o/r#1', 'x', { path: 'a.ts', place: lines, commit: 'h1' }, 't0'),
  lines: null,
}

const answered = (kind: ItemAnswer['kind']): ItemAnswer => {
  const at = '2026-01-01T00:00:00Z'
  return kind === 'done' ? { kind, note: '', at, by: null } : { kind, note: '', at }
}

function agentItem(answer: ItemAnswer['kind'] | null): CommentItem {
  const key = 'item:o/r#1:i1:0'
  const placed = { key, item: item({ answer: answer && answered(answer) }), path: 'a.ts', place: lines }
  return { kind: 'agent', key, placed, lines: null }
}

describe('settledOf', () => {
  it('says why a thread starts collapsed', () => {
    expect(settledOf(threadItem())).toBeNull()
    expect(settledOf(threadItem({ resolved: true }))).toBe('resolved')
    expect(settledOf(threadItem({ done: true }))).toBe('done')
    expect(settledOf(threadItem({ place: null, view: viewOf({ isOutdated: true }) }))).toBe('outdated')
  })

  it("keeps a thread open that the diff can't place but its own PR still does, as a stack's diff can leave it", () => {
    expect(settledOf(threadItem({ place: null, view: viewOf() }))).toBeNull()
    expect(isCollapsed(settledOf(threadItem({ place: null, view: viewOf() })), undefined, false)).toBe(false)
    expect(
      isCollapsed(settledOf(threadItem({ place: null, view: viewOf({ isOutdated: true }) })), undefined, false),
    ).toBe(true)
  })

  it('keeps new comments and pending-only threads open', () => {
    expect(settledOf(draftItem)).toBeNull()
    expect(settledOf(threadItem({ place: null, view: viewOf({ isOutdated: true }, { pending: true }) }))).toBeNull()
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

describe('withoutStaleChoices', () => {
  it('forgets a choice once its thread settles differently, so going back lets the state decide', () => {
    const open = threadItem()
    const folded: FoldChoice = { collapsed: true, settled: null }
    const choices = new Map([[open.key, folded]])

    const afterDone = withoutStaleChoices(choices, new Map([[open.key, 'done']]))
    expect(afterDone.has(open.key)).toBe(false)
    expect(isCollapsed(settledOf(open), afterDone.get(open.key), false)).toBe(false)
  })

  it('keeps choices for threads that settle as they did, or are not on screen', () => {
    const open = diffThread()
    const choices = new Map([[open.key, { collapsed: true, settled: null }]])
    expect(withoutStaleChoices(choices, new Map([[open.key, null]]))).toBe(choices)
    expect(withoutStaleChoices(choices, new Map())).toBe(choices)
  })
})

describe('an item’s card', () => {
  const foldedWith = (answer: ItemAnswer['kind'] | null, choices = new Map<string, FoldChoice>()) => {
    const card = agentItem(answer)
    return isCollapsed(settledOf(card), choices.get(card.key), false)
  }
  const choicesAfter = (choices: Map<string, FoldChoice>, answer: ItemAnswer['kind'] | null) => {
    const card = agentItem(answer)
    return withoutStaleChoices(choices, new Map([[card.key, settledOf(card)]]))
  }
  const openedAgreed = new Map<string, FoldChoice>([[agentItem(null).key, { collapsed: false, settled: 'agree' }]])

  it('every answer folds an item, and one without starts open', () => {
    expect(foldedWith(null)).toBe(false)
    for (const answer of ['agree', 'done', 'dismiss'] as const) expect(foldedWith(answer)).toBe(true)
  })

  it('an item opened after agreeing folds again once it’s done', () => {
    expect(foldedWith('agree', openedAgreed)).toBe(false)
    expect(foldedWith('done', openedAgreed)).toBe(true)
  })

  it('taking an answer back drops what was chosen for it', () => {
    expect(choicesAfter(openedAgreed, 'agree')).toBe(openedAgreed)
    expect(choicesAfter(openedAgreed, null).size).toBe(0)
  })
})
