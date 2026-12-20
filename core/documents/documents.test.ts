import { describe, expect, it } from 'vitest'
import { byOpened, cleanTypedPath, isMarkdownPath, shortPath, withOpened, type DocumentEntry } from './documents'

const entry = (id: string, openedAt: string, path = `/${id}.md`): DocumentEntry => ({
  id,
  path,
  title: null,
  addedAt: '2026-01-01T00:00:00Z',
  openedAt,
  seenText: null,
  lastRound: null,
  showResolved: false,
  unread: false,
  added: true,
})

describe('isMarkdownPath', () => {
  it('matches markdown extensions in any case', () => {
    expect(isMarkdownPath('/a/b.md')).toBe(true)
    expect(isMarkdownPath('/a/B.MARKDOWN')).toBe(true)
    expect(isMarkdownPath('/a/b.txt')).toBe(false)
  })
})

describe('shortPath', () => {
  it('abbreviates the home folder', () => {
    expect(shortPath('/Users/p/dev/a.md', '/Users/p')).toBe('~/dev/a.md')
  })

  it('leaves paths outside home alone', () => {
    expect(shortPath('/opt/a.md', '/Users/p')).toBe('/opt/a.md')
    expect(shortPath('/Users/pat/a.md', '/Users/p')).toBe('/Users/pat/a.md')
  })
})

describe('cleanTypedPath', () => {
  it('trims the whitespace around a pasted path', () => {
    expect(cleanTypedPath('  /a/b.md\n', '/Users/p')).toBe('/a/b.md')
  })

  it('drops one pair of surrounding quotes', () => {
    expect(cleanTypedPath(`'/a/my plan.md'`, '/Users/p')).toBe('/a/my plan.md')
    expect(cleanTypedPath(' "/a/b.md" ', '/Users/p')).toBe('/a/b.md')
    expect(cleanTypedPath(`"'/a/b.md'"`, '/Users/p')).toBe(`'/a/b.md'`)
  })

  it('keeps quotes that don’t pair up', () => {
    expect(cleanTypedPath(`"/a/b.md'`, '/Users/p')).toBe(`"/a/b.md'`)
    expect(cleanTypedPath('"', '/Users/p')).toBe('"')
  })

  it('expands a leading ~/ with the home folder', () => {
    expect(cleanTypedPath('~/dev/a.md', '/Users/p')).toBe('/Users/p/dev/a.md')
    expect(cleanTypedPath('"~/dev/a.md"', '/Users/p')).toBe('/Users/p/dev/a.md')
    expect(cleanTypedPath('/a/~/b.md', '/Users/p')).toBe('/a/~/b.md')
  })

  it('leaves ~/ alone while the home folder isn’t known', () => {
    expect(cleanTypedPath('~/dev/a.md', null)).toBe('~/dev/a.md')
  })
})

describe('withOpened', () => {
  it('adds a new document only when asked', () => {
    expect(withOpened([], '/a.md', 'T', () => 'n', 'temporary').documents[0]?.added).toBe(false)
    expect(withOpened([], '/a.md', 'T', () => 'n', 'add').documents[0]?.added).toBe(true)
  })

  it('keeps an added document added when it’s opened temporarily', () => {
    const known = entry('id1', 'T1', '/a.md')
    const { documents } = withOpened([known], '/a.md', 'T2', () => 'other', 'temporary')

    expect(documents).toEqual([{ ...known, openedAt: 'T2' }])
  })

  it('adds a temporary document when it’s opened to add', () => {
    const known = { ...entry('id1', 'T1', '/a.md'), added: false }
    const { documents } = withOpened([known], '/a.md', 'T2', () => 'other', 'add')

    expect(documents).toEqual([{ ...known, openedAt: 'T2', added: true }])
  })

  it('adds a new path with no title yet', () => {
    const input: DocumentEntry[] = []
    const { documents, id } = withOpened(input, '/a.md', 'T', () => 'id1', 'add')

    expect(id).toBe('id1')
    expect(documents).toEqual([
      {
        id: 'id1',
        path: '/a.md',
        title: null,
        addedAt: 'T',
        openedAt: 'T',
        seenText: null,
        lastRound: null,
        showResolved: false,
        unread: false,
        added: true,
      },
    ])
    expect(input).toEqual([])
  })

  it('updates only openedAt of a known path', () => {
    const known = { ...entry('id1', 'T1', '/a.md'), title: 'Plan' }
    const { documents, id } = withOpened([known], '/a.md', 'T2', () => 'other', 'add')

    expect(id).toBe('id1')
    expect(documents).toEqual([{ ...known, openedAt: 'T2' }])
    expect(known.openedAt).toBe('T1')
  })
})

describe('byOpened', () => {
  it('puts the newest opened first', () => {
    const docs = [entry('a', '2026-01-02'), entry('b', '2026-01-03'), entry('c', '2026-01-01')]
    expect(byOpened(docs).map(doc => doc.id)).toEqual(['b', 'a', 'c'])
  })
})
