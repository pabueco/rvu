import { describe, expect, it } from 'vitest'
import {
  cellRanges,
  editorTargetFor,
  fileUrlPath,
  findPaths,
  linkForUri,
  resolvePath,
  rowsText,
  type Cell,
  type PathMatch,
} from './terminalLinks'

/** What each match underlines, with the path and line it found. */
const found = (text: string) =>
  findPaths(text).map((match: PathMatch) => ({
    text: text.slice(match.start, match.end),
    path: match.path,
    line: match.line,
  }))

describe('findPaths', () => {
  it('finds absolute, home and relative paths', () => {
    expect(found('see /a/b.ts and ~/x/y.md and app/c.vue')).toEqual([
      { text: '/a/b.ts', path: '/a/b.ts', line: null },
      { text: '~/x/y.md', path: '~/x/y.md', line: null },
      { text: 'app/c.vue', path: 'app/c.vue', line: null },
    ])
  })

  it('finds a bare file name with an extension', () => {
    expect(found('README.md')).toEqual([{ text: 'README.md', path: 'README.md', line: null }])
  })

  it('reads the line and drops the column', () => {
    expect(found('at a/b.ts:42:7')).toEqual([{ text: 'a/b.ts:42:7', path: 'a/b.ts', line: 42 }])
  })

  it('reads the first line of a range', () => {
    expect(found('see a/b.ts:42-58')).toEqual([{ text: 'a/b.ts:42-58', path: 'a/b.ts', line: 42 }])
  })

  it('strips wrapping and trailing punctuation', () => {
    expect(found('(app/a.ts)')).toEqual([{ text: 'app/a.ts', path: 'app/a.ts', line: null }])
    expect(found('`a.ts:12`.')).toEqual([{ text: 'a.ts:12', path: 'a.ts', line: 12 }])
    expect(found('⏺ Update(app/Foo.vue)')).toEqual([{ text: 'app/Foo.vue', path: 'app/Foo.vue', line: null }])
    expect(found('Saved to docs/plan.md.')).toEqual([{ text: 'docs/plan.md', path: 'docs/plan.md', line: null }])
  })

  it('ignores paths inside web addresses', () => {
    expect(found('https://github.com/o/r/blob/main/app/a.ts')).toEqual([])
  })

  it('decodes file links', () => {
    expect(found('open file:///Users/you/a%20b.md now')).toEqual([
      { text: 'file:///Users/you/a%20b.md', path: '/Users/you/a b.md', line: null },
    ])
  })

  it('ignores plain words', () => {
    expect(found('hello world, done')).toEqual([])
  })
})

describe('fileUrlPath', () => {
  it('reads the path of a file link', () => {
    expect(fileUrlPath('file:///a/b%20c.md')).toBe('/a/b c.md')
    expect(fileUrlPath('file://localhost/a')).toBe('/a')
  })

  it('has none for other links', () => {
    expect(fileUrlPath('https://example.com/a')).toBeNull()
  })
})

describe('resolvePath', () => {
  const home = '/Users/you'

  it('keeps an absolute path', () => {
    expect(resolvePath('/a/b.ts', '/r', home)).toBe('/a/b.ts')
  })

  it('puts the home folder in for ~/', () => {
    expect(resolvePath('~/x.md', '/r', home)).toBe('/Users/you/x.md')
  })

  it('resolves a relative path against the folder', () => {
    expect(resolvePath('./x.ts', '/r/app', home)).toBe('/r/app/x.ts')
    expect(resolvePath('../x.ts', '/r/app', home)).toBe('/r/x.ts')
    expect(resolvePath('src/x.ts', '/r/app/', home)).toBe('/r/app/src/x.ts')
  })

  it('has nothing for a relative path without a folder', () => {
    expect(resolvePath('x.ts', null, home)).toBeNull()
  })
})

describe('editorTargetFor', () => {
  it('opens a file inside the folder in the folder', () => {
    expect(editorTargetFor('/r/app/a.ts', 12, '/r')).toEqual({ folder: '/r', file: 'app/a.ts', line: 12 })
  })

  it('opens a file outside the folder in its own folder', () => {
    expect(editorTargetFor('/elsewhere/a.ts', null, '/r')).toEqual({ folder: '/elsewhere', file: 'a.ts', line: null })
    expect(editorTargetFor('/r2/a.ts', null, '/r')).toEqual({ folder: '/r2', file: 'a.ts', line: null })
  })
})

describe('linkForUri', () => {
  it('opens web links in the browser and file links as paths', () => {
    expect(linkForUri('https://github.com/o/r/pull/1')).toEqual({ kind: 'web', url: 'https://github.com/o/r/pull/1' })
    expect(linkForUri('file:///a/b.md')).toEqual({ kind: 'file', path: '/a/b.md', line: null })
  })

  it('ignores other kinds of links', () => {
    expect(linkForUri('javascript:alert(1)')).toBeNull()
  })
})

/** A row of one-cell characters, padded with empty cells to `width`. */
const row = (text: string, width = text.length): Cell[] => [
  ...Array.from(text, chars => ({ chars, width: 1 })),
  ...Array.from({ length: width - text.length }, () => ({ chars: '', width: 1 })),
]

describe('rowsText', () => {
  it('joins wrapped rows, with a space for an empty cell', () => {
    expect(rowsText([row('ab'), row('c', 3)])).toBe('abc  ')
  })
})

describe('cellRanges', () => {
  it('maps a match in one row', () => {
    expect(cellRanges([row('see a/b.ts')], { start: 4, end: 10 })).toEqual({
      start: { x: 5, y: 1 },
      end: { x: 10, y: 1 },
    })
  })

  it('maps a match that wraps onto the next row', () => {
    const rows = [row('0123456789'), row('abcdefghij')]
    expect(cellRanges(rows, { start: 8, end: 13 })).toEqual({ start: { x: 9, y: 1 }, end: { x: 3, y: 2 } })
  })

  it('counts a wide character as two cells', () => {
    const rows = [[{ chars: '⏺', width: 2 }, { chars: '', width: 0 }, ...row(' a/b.ts')]]
    const [match] = findPaths(rowsText(rows))

    expect(cellRanges(rows, match!)).toEqual({ start: { x: 4, y: 1 }, end: { x: 9, y: 1 } })
  })

  it('counts an emoji written with two code units as its cells', () => {
    const rows = [[{ chars: '🙂', width: 2 }, { chars: '', width: 0 }, ...row(' a/b.ts')]]
    const [match] = findPaths(rowsText(rows))

    expect(cellRanges(rows, match!)).toEqual({ start: { x: 4, y: 1 }, end: { x: 9, y: 1 } })
  })
})
