import { describe, expect, it } from 'vitest'
import {
  contentKey,
  differingPaths,
  filePatch,
  firstChangedLine,
  isGenerated,
  syncStatus,
  type FileChange,
} from './prFiles'

const file = (path: string, blobSha: string | null, status: FileChange['status'] = 'modified'): FileChange => ({
  path,
  previousPath: null,
  status,
  additions: 1,
  deletions: 0,
  blobSha,
  patch: '',
})

describe('contentKey', () => {
  it('is the blob, or a fixed key for a removed file', () => {
    expect(contentKey(file('a', 'abc'))).toBe('abc')
    expect(contentKey(file('a', null, 'removed'))).toBe('removed')
  })
})

describe('differingPaths', () => {
  it('finds files whose content differs', () => {
    expect(differingPaths([file('a', '1'), file('b', '2')], [file('a', '1'), file('b', '3')])).toEqual(new Set(['b']))
  })

  it('counts a file only one side changes', () => {
    expect(differingPaths([file('remote-only', '1')], [file('local-only', '2')])).toEqual(
      new Set(['remote-only', 'local-only']),
    )
  })

  it('treats two removals as the same', () => {
    expect(differingPaths([file('a', null, 'removed')], [file('a', null, 'removed')])).toEqual(new Set())
  })
})

describe('syncStatus', () => {
  it('is in sync when the tips match', () => {
    expect(syncStatus('a', 'a', null)).toEqual({ kind: 'in_sync' })
  })

  it('is unknown without counts', () => {
    expect(syncStatus('a', 'b', null)).toEqual({ kind: 'unknown' })
  })

  it('tells ahead, behind and diverged apart', () => {
    expect(syncStatus('a', 'b', { ahead: 2, behind: 0 })).toEqual({ kind: 'ahead', commits: 2 })
    expect(syncStatus('a', 'b', { ahead: 0, behind: 1 })).toEqual({ kind: 'behind', commits: 1 })
    expect(syncStatus('a', 'b', { ahead: 1, behind: 3 })).toEqual({ kind: 'diverged' })
  })
})

describe('isGenerated', () => {
  it('matches lockfiles anywhere, and build output', () => {
    expect(isGenerated('pnpm-lock.yaml')).toBe(true)
    expect(isGenerated('src-tauri/Cargo.lock')).toBe(true)
    expect(isGenerated('dist/app.min.js')).toBe(true)
    expect(isGenerated('src/__snapshots__/view.test.ts.snap')).toBe(true)
  })

  it('leaves source alone', () => {
    expect(isGenerated('core/domain/prFiles.ts')).toBe(false)
    expect(isGenerated('docs/lock.md')).toBe(false)
  })
})

describe('firstChangedLine', () => {
  it('finds the first added line', () => {
    expect(firstChangedLine({ ...file('a', '1'), patch: '@@ -10,3 +10,4 @@\n ctx\n-old\n+new\n ctx' })).toBe(11)
  })

  it('falls back to where the hunk starts when lines are only removed', () => {
    expect(firstChangedLine({ ...file('a', '1'), patch: '@@ -10,2 +10,1 @@\n ctx\n-old' })).toBe(10)
  })

  it('has nothing for a removed file, or one without a patch', () => {
    expect(firstChangedLine(file('a', null, 'removed'))).toBeNull()
    expect(firstChangedLine({ ...file('a', '1'), patch: null })).toBeNull()
  })
})

describe('filePatch', () => {
  const hunks = '@@ -1 +1 @@\n-a\n+b'

  it('puts a git header on the hunks', () => {
    expect(filePatch({ path: 'src/a b.ts', previousPath: null, status: 'modified', patch: hunks })).toBe(
      `diff --git a/src/a b.ts b/src/a b.ts\n--- a/src/a b.ts\n+++ b/src/a b.ts\n${hunks}`,
    )
  })

  it('says when a file is new or removed', () => {
    expect(filePatch({ path: 'n.ts', previousPath: null, status: 'added', patch: '@@ -0,0 +1 @@\n+x' })).toContain(
      'new file mode 100644\n--- /dev/null\n+++ b/n.ts',
    )
    expect(filePatch({ path: 'o.ts', previousPath: null, status: 'removed', patch: '@@ -1 +0,0 @@\n-x' })).toContain(
      'deleted file mode 100644\n--- a/o.ts\n+++ /dev/null',
    )
  })

  it('names both paths of a rename', () => {
    expect(filePatch({ path: 'new.ts', previousPath: 'old.ts', status: 'renamed', patch: hunks })).toContain(
      'rename from old.ts\nrename to new.ts\n--- a/old.ts\n+++ b/new.ts',
    )
  })
})
