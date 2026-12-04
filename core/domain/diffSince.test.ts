import { describe, expect, it } from 'vitest'
import { diffSince, fileVersions, sinceFile } from './diffSince'
import type { Compared } from './changeUnderThread'
import type { FileChange } from './prFiles'

const change = (path: string, extra: Partial<FileChange> = {}): FileChange => ({
  path,
  previousPath: null,
  status: 'modified',
  additions: 1,
  deletions: 1,
  blobSha: 'blob',
  patch: '@@ -1 +1 @@\n-a\n+b',
  ...extra,
})

const compared = (base: string, ...files: FileChange[]): Compared => ({ base, files })
const heads = { from: 'oldhead', to: 'newhead' }

describe('fileVersions', () => {
  it('a modified file is at its path everywhere', () => {
    const versions = fileVersions('a.ts', compared('ob', change('a.ts')), compared('nb', change('a.ts')), heads)

    expect(versions).toEqual({
      oldBase: 'ob:a.ts',
      oldHead: 'oldhead:a.ts',
      newBase: 'nb:a.ts',
      newHead: 'newhead:a.ts',
    })
  })

  it('a file the older side added has no old base', () => {
    const older = compared('ob', change('a.ts', { status: 'added' }))

    expect(fileVersions('a.ts', older, compared('nb', change('a.ts')), heads)?.oldBase).toBeNull()
  })

  it('a file the PR now removes has no new head', () => {
    const newer = compared('nb', change('a.ts', { status: 'removed' }))
    const versions = fileVersions('a.ts', compared('ob', change('a.ts')), newer, heads)

    expect(versions?.newHead).toBeNull()
    expect(versions?.oldHead).toBe('oldhead:a.ts')
  })

  it("a rename uses each side's own names", () => {
    const older = compared('ob', change('b.ts', { status: 'renamed', previousPath: 'a.ts' }))
    const newer = compared('nb', change('b.ts', { status: 'renamed', previousPath: 'a.ts' }))

    expect(fileVersions('b.ts', older, newer, heads)).toEqual({
      oldBase: 'ob:a.ts',
      oldHead: 'oldhead:b.ts',
      newBase: 'nb:a.ts',
      newHead: 'newhead:b.ts',
    })
  })

  it("a file the older side didn't change gives null", () => {
    const older = compared('ob', change('other.ts'))

    expect(fileVersions('a.ts', older, compared('nb', change('a.ts')), heads)).toBeNull()
  })
})

describe('diffSince', () => {
  const lines = (...text: string[]) => text.join('\n') + '\n'

  it('a restack shows nothing', () => {
    const text = lines('one', 'two')

    expect(diffSince({ merged: text, oldHead: 'x\n', newHead: text })).toMatchObject({ kind: 'own', patch: '' })
  })

  it('an edit since shows only itself', () => {
    const merged = lines('1', '2', '3', '4', '5')
    const newHead = lines('1', '2', 'three', '4', '5')
    const result = diffSince({ merged, oldHead: merged, newHead })

    expect(result.kind).toBe('own')
    expect(result.patch).toBe('@@ -1,5 +1,5 @@\n 1\n 2\n-3\n+three\n 4\n 5')
  })

  it("changes that don't apply give the plain diff", () => {
    const result = diffSince({ merged: null, oldHead: lines('a', 'b'), newHead: lines('a', 'c') })

    expect(result).toMatchObject({ kind: 'plain', old: lines('a', 'b'), new: lines('a', 'c') })
    expect(result.patch).toContain('-b\n+c')
  })

  it('the patch is hunks only, as FileChange.patch holds them', () => {
    const result = diffSince({ merged: 'a\n', oldHead: 'a\n', newHead: 'b\n' })

    expect(result.patch.startsWith('@@')).toBe(true)
  })
})

describe('sinceFile', () => {
  it('takes the patch since and counts its lines', () => {
    const since = diffSince({ merged: 'a\nb\n', oldHead: 'a\nb\n', newHead: 'a\nc\nd\n' })

    expect(sinceFile(change('a.ts', { additions: 9, deletions: 9 }), since)).toMatchObject({
      path: 'a.ts',
      status: 'modified',
      additions: 2,
      deletions: 1,
      patch: since.patch,
    })
  })

  it('a file the older side added too is modified since', () => {
    const since = diffSince({ merged: 'a\n', oldHead: 'a\n', newHead: 'b\n' })

    expect(sinceFile(change('a.ts', { status: 'added' }), since)?.status).toBe('modified')
  })

  it('a removed file stays removed', () => {
    const since = diffSince({ merged: 'a\n', oldHead: 'a\n', newHead: '' })

    expect(sinceFile(change('a.ts', { status: 'removed' }), since)).toMatchObject({ status: 'removed', deletions: 1 })
  })

  it('is null when nothing differs since', () => {
    expect(sinceFile(change('a.ts'), diffSince({ merged: 'a\n', oldHead: 'x\n', newHead: 'a\n' }))).toBeNull()
  })
})
