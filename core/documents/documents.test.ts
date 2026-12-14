import { describe, expect, it } from 'vitest'
import { byOpened, documentTitle, isMarkdownPath, shortPath, withOpened, type DocumentEntry } from './documents'

const entry = (id: string, openedAt: string, path = `/${id}.md`): DocumentEntry => ({
  id,
  path,
  title: null,
  addedAt: '2026-01-01T00:00:00Z',
  openedAt,
})

describe('isMarkdownPath', () => {
  it('matches markdown extensions in any case', () => {
    expect(isMarkdownPath('/a/b.md')).toBe(true)
    expect(isMarkdownPath('/a/B.MARKDOWN')).toBe(true)
    expect(isMarkdownPath('/a/b.txt')).toBe(false)
  })
})

describe('documentTitle', () => {
  it('uses the first top-level heading', () => {
    expect(documentTitle('# Rate-limit the export endpoint\n\ntext', '/x/plan.md')).toBe('Rate-limit the export endpoint')
  })

  it('falls back to the file name without a top-level heading', () => {
    expect(documentTitle('just text', '/x/plan.md')).toBe('plan.md')
  })

  it('does not count a second-level heading', () => {
    expect(documentTitle('## Not a title\n\ntext', '/x/plan.md')).toBe('plan.md')
  })

  it('ignores a heading inside a code fence', () => {
    expect(documentTitle('```sh\n# a comment\n```\n\n# Real title', '/x/plan.md')).toBe('Real title')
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

describe('withOpened', () => {
  it('adds a new path with no title yet', () => {
    const input: DocumentEntry[] = []
    const { documents, id } = withOpened(input, '/a.md', 'T', () => 'id1')

    expect(id).toBe('id1')
    expect(documents).toEqual([{ id: 'id1', path: '/a.md', title: null, addedAt: 'T', openedAt: 'T' }])
    expect(input).toEqual([])
  })

  it('updates only openedAt of a known path', () => {
    const known = { ...entry('id1', 'T1', '/a.md'), title: 'Plan' }
    const { documents, id } = withOpened([known], '/a.md', 'T2', () => 'other')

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
