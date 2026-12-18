import { describe, expect, it } from 'vitest'
import { isPage, isPrTab, isStackTab, sameSelection, visitKind, type Place, type Selection } from './selection'

const inbox: Selection = { kind: 'folder', id: 'inbox' }
const waiting: Selection = { kind: 'folder', id: 'waiting' }
const stack3: Selection = { kind: 'stack', prKey: 'o/r#3' }
const pr1: Selection = { kind: 'pr', prKey: 'o/r#1' }
const pr2: Selection = { kind: 'pr', prKey: 'o/r#2' }
const overview: Selection = { kind: 'overview' }
const worktrees: Selection = { kind: 'worktrees' }
const activity: Selection = { kind: 'activity' }
const documentA: Selection = { kind: 'document', id: 'a' }

describe('sameSelection', () => {
  it('compares folders by id and PRs by key', () => {
    expect(sameSelection(inbox, { kind: 'folder', id: 'inbox' })).toBe(true)
    expect(sameSelection(inbox, waiting)).toBe(false)
    expect(sameSelection(pr1, { kind: 'pr', prKey: 'o/r#1' })).toBe(true)
    expect(sameSelection(pr1, pr2)).toBe(false)
  })

  it('treats each page as one place', () => {
    expect(sameSelection(overview, { kind: 'overview' })).toBe(true)
    expect(sameSelection(worktrees, { kind: 'worktrees' })).toBe(true)
    expect(sameSelection(activity, { kind: 'activity' })).toBe(true)
  })

  it('tells following apart', () => {
    const followPr1: Selection = { kind: 'activity', follow: { kind: 'pr', prKey: 'o/r#1' } }
    expect(sameSelection(activity, followPr1)).toBe(false)
    expect(sameSelection(followPr1, followPr1)).toBe(true)
    expect(sameSelection(followPr1, { kind: 'activity', follow: { kind: 'pr', prKey: 'o/r#2' } })).toBe(false)
    expect(sameSelection(followPr1, { kind: 'activity', follow: { kind: 'stack', prKey: 'o/r#1' } })).toBe(false)
  })

  it('never matches across kinds', () => {
    expect(sameSelection(overview, worktrees)).toBe(false)
    expect(sameSelection(inbox, pr1)).toBe(false)
    expect(sameSelection(pr1, overview)).toBe(false)
  })
})

describe('isPage', () => {
  it('is true for the overview, the worktrees and the activity only', () => {
    expect(isPage(overview)).toBe(true)
    expect(isPage(worktrees)).toBe(true)
    expect(isPage(activity)).toBe(true)
    expect(isPage({ kind: 'activity', follow: { kind: 'stack', prKey: 'o/r#1' } })).toBe(true)
    expect(isPage(inbox)).toBe(false)
    expect(isPage(pr1)).toBe(false)
  })
})

describe('stack pages', () => {
  it('compares stack pages by the PR that names them', () => {
    expect(sameSelection(stack3, { kind: 'stack', prKey: 'o/r#3' })).toBe(true)
    expect(sameSelection(stack3, { kind: 'stack', prKey: 'o/r#2' })).toBe(false)
    expect(sameSelection(stack3, { kind: 'pr', prKey: 'o/r#3' })).toBe(false)
  })

  it('are not pages of their own, since they have threads', () => {
    expect(isPage(stack3)).toBe(false)
  })
})

describe('document pages', () => {
  it('compares documents by id', () => {
    expect(sameSelection(documentA, { kind: 'document', id: 'a' })).toBe(true)
    expect(sameSelection(documentA, { kind: 'document', id: 'b' })).toBe(false)
    expect(sameSelection(documentA, { kind: 'folder', id: 'documents' })).toBe(false)
  })

  it('are pages of their own', () => {
    expect(isPage(documentA)).toBe(true)
  })
})

describe('isPrTab', () => {
  it('refuses the stack tab, which is now a page', () => {
    expect(isPrTab('stack')).toBe(false)
    expect(isPrTab('files')).toBe(true)
  })

  it('knows the Agent tab', () => {
    expect(isPrTab('agent')).toBe(true)
  })

  it('knows the Search tab', () => {
    expect(isPrTab('search')).toBe(true)
  })
})

describe('isStackTab', () => {
  it('knows only the stack page’s tabs', () => {
    expect(isStackTab('prs')).toBe(true)
    expect(isStackTab('conversation')).toBe(true)
    expect(isStackTab('files')).toBe(true)
    expect(isStackTab('search')).toBe(true)
    expect(isStackTab('threads')).toBe(false)
    expect(isStackTab(undefined)).toBe(false)
  })
})

describe('visitKind', () => {
  const at = (
    selection: Selection,
    threadKey: string | null,
    prTab?: Place['prTab'],
    stackTab?: Place['stackTab'],
  ): Place => ({
    selection,
    threadKey,
    prTab,
    stackTab,
  })
  const none = { autoOpened: null, steppedTo: null }

  it('is no step while the viewer is still where they were', () => {
    expect(visitKind(at(inbox, 't1', 'conversation'), at(inbox, 't1', 'conversation'), none)).toBe('none')
  })

  it('pushes a new place', () => {
    expect(visitKind(at(inbox, null, 'conversation'), at(pr1, null, 'conversation'), none)).toBe('push')
  })

  it('pushes a thread the viewer picked in the same place', () => {
    expect(visitKind(at(inbox, 't1', 'conversation'), at(inbox, 't2', 'conversation'), none)).toBe('push')
  })

  it('replaces a thread J/K stepped to, or one selecting a PR opened', () => {
    const from = at(pr1, 't1', 'conversation')
    expect(visitKind(from, at(pr1, 't2', 'conversation'), { autoOpened: null, steppedTo: 't2' })).toBe('replace')
    expect(visitKind(from, at(pr1, 't2', 'conversation'), { autoOpened: 't2', steppedTo: null })).toBe('replace')
  })

  it('pushes a tab change, even to a thread stepped to', () => {
    expect(visitKind(at(pr1, 't1', 'conversation'), at(pr1, 't1', 'files'), none)).toBe('push')
    expect(
      visitKind(at(pr1, 't1', 'conversation'), at(pr1, 't2', 'files'), { autoOpened: null, steppedTo: 't2' }),
    ).toBe('push')
  })

  it('pushes a stepped-to thread in another place', () => {
    expect(
      visitKind(at(inbox, 't1', 'conversation'), at(pr1, 't2', 'conversation'), { autoOpened: 't2', steppedTo: null }),
    ).toBe('push')
  })

  it('replaces a document J/K stepped to in full view, and pushes one reached otherwise', () => {
    const documentB: Selection = { kind: 'document', id: 'b' }
    const from = at(documentA, null, 'conversation')
    expect(visitKind(from, at(documentB, null, 'conversation'), { autoOpened: null, steppedTo: 'b' })).toBe('replace')
    expect(visitKind(from, at(documentB, null, 'conversation'), none)).toBe('push')
  })

  it('reads a place saved before there were tabs as on the conversation', () => {
    expect(visitKind(at(pr1, 't1'), at(pr1, 't1', 'conversation'), none)).toBe('none')
  })

  it('ignores a tab that is not on screen', () => {
    expect(visitKind(at(inbox, 't1', 'files'), at(inbox, 't1', 'conversation'), none)).toBe('none')
    expect(visitKind(at(stack3, null, 'files', 'prs'), at(stack3, null, 'conversation', 'prs'), none)).toBe('none')
    expect(visitKind(at(pr1, 't1', 'conversation', 'files'), at(pr1, 't1', 'conversation', 'prs'), none)).toBe('none')
  })

  it('pushes a stack tab change', () => {
    expect(
      visitKind(at(stack3, null, 'conversation', 'prs'), at(stack3, null, 'conversation', 'conversation'), none),
    ).toBe('push')
  })

  it('reads a place saved before stack pages as on the prs tab', () => {
    expect(visitKind(at(stack3, null, 'conversation'), at(stack3, null, 'conversation', 'prs'), none)).toBe('none')
  })
})
