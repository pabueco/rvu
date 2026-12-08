import { describe, expect, it } from 'vitest'
import {
  contentKey,
  differingPaths,
  filePatch,
  firstChangedLine,
  isGenerated,
  pathsOf,
  shownSource,
  sourceShowsPlace,
  statsOf,
  syncStatus,
  type FileChange,
  type SourceState,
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

describe('pathsOf', () => {
  it('lists each path, and where a renamed file was before', () => {
    const renamed = { ...file('new.ts', 'abc', 'renamed'), previousPath: 'old.ts' }
    expect(pathsOf([file('a.ts', 'x'), renamed])).toEqual(['a.ts', 'new.ts', 'old.ts'])
  })
})

describe('statsOf', () => {
  it('counts the files and adds up their lines', () => {
    const files = [
      { ...file('a.ts', 'x'), additions: 3, deletions: 1 },
      { ...file('b.ts', null, 'removed'), additions: 0, deletions: 7 },
    ]
    expect(statsOf(files)).toEqual({ changedFiles: 2, additions: 3, deletions: 8 })
    expect(statsOf([])).toEqual({ changedFiles: 0, additions: 0, deletions: 0 })
  })
})

describe('shownSource', () => {
  const loaded: SourceState = { local: 'ready', localSync: 'ahead' }

  it('falls back to remote when the local branch is unavailable or failed', () => {
    expect(shownSource('local', { ...loaded, local: 'unavailable' })).toBe('remote')
    expect(shownSource('difference', { ...loaded, local: 'failed' })).toBe('remote')
  })

  it('keeps the pick while the local branch is still loading, or before anything is', () => {
    expect(shownSource('difference', { local: 'loading', localSync: null })).toBe('difference')
    expect(shownSource('local', null)).toBe('local')
  })

  it('shows local for the difference when the branch is in sync, as there is none', () => {
    expect(shownSource('difference', { ...loaded, localSync: 'in_sync' })).toBe('local')
  })

  it('keeps the pick otherwise, also when local has the same files as remote', () => {
    expect(shownSource('difference', loaded)).toBe('difference')
    expect(shownSource('local', loaded)).toBe('local')
    expect(shownSource('local', { ...loaded, localSync: 'in_sync' })).toBe('local')
    expect(shownSource('remote', loaded)).toBe('remote')
  })
})

describe('sourceShowsPlace', () => {
  const lines = { subject: 'lines', side: 'new', startSide: 'new', start: 1, end: 2 } as const
  const oldLines = { ...lines, side: 'old', startSide: 'old' } as const
  const differing = new Set(['changed.ts'])

  it('shows every place on remote', () => {
    expect(sourceShowsPlace('remote', differing, 'changed.ts', oldLines)).toBe(true)
    expect(sourceShowsPlace('remote', differing, 'a.ts', null)).toBe(true)
  })

  it('shows none in the difference', () => {
    expect(sourceShowsPlace('difference', differing, 'a.ts', { subject: 'file' })).toBe(false)
  })

  it('shows none locally on a file whose content differs', () => {
    expect(sourceShowsPlace('local', differing, 'changed.ts', { subject: 'file' })).toBe(false)
  })

  it('shows a file comment and the new side locally, but not the old side or no place', () => {
    expect(sourceShowsPlace('local', differing, 'a.ts', { subject: 'file' })).toBe(true)
    expect(sourceShowsPlace('local', differing, 'a.ts', lines)).toBe(true)
    expect(sourceShowsPlace('local', differing, 'a.ts', oldLines)).toBe(false)
    expect(sourceShowsPlace('local', differing, 'a.ts', null)).toBe(false)
  })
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
