import { describe, expect, it } from 'vitest'
import { fileChange } from '../testing/builders'
import { commentPlace, linesAfter } from './codeLines'
import type { CodeLines } from './references'

describe('commentPlace', () => {
  const patch = '@@ -15,6 +15,8 @@\n a\n b\n c\n-d\n+e\n+f\n g\n h\n i'
  const linesAt = (at: CodeLines['at'], start: number, end: number): CodeLines => ({ path: 'a.ts', at, start, end })

  it('clips to the hunk the lines touch', () => {
    expect(commentPlace(linesAt('head', 18, 24), patch)).toEqual({
      subject: 'lines',
      side: 'new',
      startSide: 'new',
      start: 18,
      end: 22,
    })
  })

  it('reads base lines on the old side', () => {
    expect(commentPlace(linesAt('base', 16, 17), patch)).toMatchObject({ side: 'old', start: 16, end: 17 })
  })

  it('is the whole file when no changed line is near', () => {
    expect(commentPlace(linesAt('head', 90, 95), patch)).toEqual({ subject: 'file' })
    expect(commentPlace(linesAt('head', 20, 21), null)).toEqual({ subject: 'file' })
  })
})

describe('linesAfter', () => {
  // Old line 2 goes, two come after old line 5, and old line 8 is rewritten.
  const patch = '@@ -1,9 +1,10 @@\n 1\n-2\n 3\n 4\n 5\n+a\n+b\n 6\n 7\n-8\n+c\n 9'
  const changes = [fileChange('a.ts', { patch })]
  const after = (start: number, end: number, path = 'a.ts') => linesAfter({ path, at: 'head', start, end }, changes)

  it('moves with what came and went above them', () => {
    expect(after(1, 1)).toMatchObject({ start: 1, end: 1 })
    expect(after(3, 5)).toMatchObject({ start: 2, end: 4 })
    expect(after(6, 7)).toMatchObject({ start: 7, end: 8 })
    expect(after(20, 22)).toMatchObject({ start: 21, end: 23 })
  })

  it('have changed when any of them went, was rewritten or has new ones in between', () => {
    const changed = { kind: 'changed', path: 'a.ts' }
    expect(after(2, 2)).toEqual(changed)
    expect(after(5, 6)).toEqual(changed)
    expect(after(7, 8)).toEqual(changed)
  })

  it('are unknown in a file without a patch, as for one too large', () => {
    expect(linesAfter({ path: 'a.ts', at: 'head', start: 1, end: 1 }, [fileChange('a.ts', { patch: null })])).toEqual({
      kind: 'unknown',
      path: 'a.ts',
    })
  })

  it('keeps the lines of a file that stayed the same, and follows a renamed one', () => {
    expect(after(3, 5, 'b.ts')).toEqual({ kind: 'lines', path: 'b.ts', at: 'head', start: 3, end: 5 })

    const inOld = { path: 'old.ts', at: 'head', start: 1, end: 1 } as const
    const renamed = (patch: string | null) => fileChange('new.ts', { previousPath: 'old.ts', status: 'renamed', patch })
    const inNew = { kind: 'lines', path: 'new.ts', at: 'head' }
    expect(linesAfter(inOld, [renamed('@@ -1 +1,2 @@\n+0\n 1')])).toEqual({ ...inNew, start: 2, end: 2 })
    expect(linesAfter(inOld, [renamed(null)])).toEqual({ ...inNew, start: 1, end: 1 })
    expect(linesAfter(inOld, [renamed('@@ -1 +1 @@\n-1\n+0')])).toEqual({ kind: 'changed', path: 'new.ts' })
  })
})
