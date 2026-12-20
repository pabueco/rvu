import { describe, expect, it } from 'vitest'
import { editorTargetFor, fileUrlPath, findPaths, resolvePath, type PathMatch } from './terminalLinks'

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
