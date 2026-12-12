import { describe, expect, it } from 'vitest'
import { parseWorktrees, parseWorktreeStatus } from './worktrees'

const MAIN = '8b3609433e9a70c596c65336e5424b0d9ed97222'
const FEAT = 'b562f396876cf88897c6eab28882b26b13a65b1d'

// Real output of `git worktree list --porcelain -z`: the main checkout, a detached
// worktree, one on a branch, one whose folder was deleted and a locked one.
const LIST =
  [
    `worktree /w/repo\0HEAD ${MAIN}\0branch refs/heads/main\0`,
    `worktree /w/repo-detached\0HEAD ${MAIN}\0detached\0`,
    `worktree /w/repo feat\0HEAD ${FEAT}\0branch refs/heads/feat\0`,
    `worktree /w/repo-gone\0HEAD ${MAIN}\0branch refs/heads/gone\0prunable gitdir file points to non-existent location\0`,
    `worktree /w/repo-locked\0HEAD ${MAIN}\0branch refs/heads/locked\0locked on usb\0`,
  ].join('\0') + '\0'

/** `git worktree list --porcelain -z` for these worktrees, detached where no branch is given. */
function porcelain(worktrees: { path: string; branch?: string; head?: string }[]): string {
  return worktrees
    .map(({ path, branch, head = MAIN }) => {
      const where = branch ? `branch refs/heads/${branch}` : 'detached'
      return `worktree ${path}\0HEAD ${head}\0${where}\0\0`
    })
    .join('')
}

describe('parseWorktrees', () => {
  it('reads each worktree, leaving out one whose folder is gone', () => {
    expect(parseWorktrees(LIST, null)).toEqual([
      { path: '/w/repo', branch: 'main', head: MAIN, isMain: true },
      { path: '/w/repo-detached', branch: null, head: MAIN, isMain: false },
      { path: '/w/repo feat', branch: 'feat', head: FEAT, isMain: false },
      { path: '/w/repo-locked', branch: 'locked', head: MAIN, isMain: false },
    ])
  })

  it('leaves out a bare repo, without taking another worktree for the main one', () => {
    expect(
      parseWorktrees(`worktree /w/bare.git\0bare\0\0worktree /w/wt\0HEAD ${FEAT}\0branch refs/heads/feat\0\0`, null),
    ).toEqual([{ path: '/w/wt', branch: 'feat', head: FEAT, isMain: false }])
  })

  it("leaves out rvu's own worktrees", () => {
    const output = porcelain([
      { path: '/src/r', branch: 'main' },
      { path: '/data/worktrees/o/r/1', head: 'abc' },
    ])
    expect(parseWorktrees(output, '/data/worktrees').map(w => w.path)).toEqual(['/src/r'])
  })

  it('reads nothing from nothing', () => {
    expect(parseWorktrees('', null)).toEqual([])
  })
})

describe('parseWorktreeStatus', () => {
  const blob = '28ce6a8b26aa170e1de65536fe8abe1832bd3242'
  // Real output of `git status --porcelain=v2 -z`: a modified file, a rename and an untracked folder.
  const status =
    [
      `1 .M N... 100644 100644 100644 ${blob} ${blob} mod.txt`,
      `2 R. N... 100644 100644 100644 ${blob} ${blob} R100 new name.txt`,
      'old.txt',
      '? untracked/',
    ].join('\0') + '\0'

  it('counts each change once, an untracked folder too', () => {
    expect(parseWorktreeStatus({ status, lastCommit: '2026-11-23T10:00:00+01:00', counts: '0\t2' })).toEqual({
      changes: 3,
      counts: { behind: 0, ahead: 2 },
      lastCommitAt: '2026-11-23T10:00:00+01:00',
    })
  })

  it('doesn’t take a renamed file’s old path for an entry', () => {
    const tricky = `2 R. N... 100644 100644 100644 ${blob} ${blob} R100 b.txt\0? looks untracked\0`
    expect(parseWorktreeStatus({ status: tricky, lastCommit: '', counts: null }).changes).toBe(1)
  })

  it('reads a clean worktree', () => {
    expect(parseWorktreeStatus({ status: '', lastCommit: '', counts: null })).toEqual({
      changes: 0,
      counts: null,
      lastCommitAt: null,
    })
  })

  it('knows nothing when git couldn’t say', () => {
    expect(parseWorktreeStatus(null)).toEqual({ changes: null, counts: null, lastCommitAt: null })
  })
})
