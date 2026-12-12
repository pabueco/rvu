import { describe, expect, it } from 'vitest'
import type { FileChange } from '../domain/prFiles'
import { changeBlocks, changedLines, numberedDiff } from './diff'

const file = (over: Partial<FileChange>): FileChange => ({
  path: 'a.ts',
  previousPath: null,
  status: 'modified',
  additions: 0,
  deletions: 0,
  blobSha: 'x',
  patch: null,
  ...over,
})

const modified = file({
  patch: ['@@ -118,3 +122,4 @@ async open()', ' keep', '-gone', '+one', '+two', ' end'].join('\n'),
})

describe('numberedDiff', () => {
  it('numbers hunks and lines on both sides', () => {
    expect(numberedDiff([modified])).toBe(
      [
        '== a.ts (modified)',
        '@@ h1 -118,3 +122,4 @@ async open()',
        '  118  122  keep',
        '  119      -gone',
        '       123 +one',
        '       124 +two',
        '  120  125  end',
      ].join('\n'),
    )
  })

  it('numbers hunks across files and names renames', () => {
    const renamed = file({ path: 'new.ts', previousPath: 'old.ts', status: 'renamed', patch: '@@ -1 +1 @@\n-a\n+b' })
    const text = numberedDiff([modified, renamed])

    expect(text).toContain('== old.ts → new.ts (renamed)\n@@ h2 -1 +1 @@')
  })

  it('names a file without a patch', () => {
    expect(numberedDiff([file({ path: 'img.png' })])).toBe('== img.png (modified, no text diff)')
  })
})

describe('changedLines', () => {
  it('puts added lines in head, removed in base and context in neither', () => {
    const { base, head } = changedLines([modified])

    expect([...(base.get('a.ts') ?? [])]).toEqual([119])
    expect([...(head.get('a.ts') ?? [])]).toEqual([123, 124])
  })
})

describe('changeBlocks', () => {
  it('splits a hunk at its context lines', () => {
    expect(changeBlocks('@@ -1,4 +1,3 @@\n a\n-b\n+B\n c\n-d')).toEqual([
      {
        removed: [{ type: 'del', text: 'b', oldLine: 2, newLine: null }],
        added: [{ type: 'add', text: 'B', oldLine: null, newLine: 2 }],
      },
      { removed: [{ type: 'del', text: 'd', oldLine: 4, newLine: null }], added: [] },
    ])

    expect(changeBlocks(null)).toEqual([])
  })
})
