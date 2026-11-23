import { describe, expect, it } from 'vitest'
import { parseWorktrees, worktreeFor } from './worktrees'

const MAIN = '8b3609433e9a70c596c65336e5424b0d9ed97222'
const FEAT = 'b562f396876cf88897c6eab28882b26b13a65b1d'

// Real output of `git worktree list --porcelain -z`: the main checkout, a detached
// worktree, one on a branch, one whose folder was deleted and a locked one.
const LIST = [
  `worktree /w/repo\0HEAD ${MAIN}\0branch refs/heads/main\0`,
  `worktree /w/repo-detached\0HEAD ${MAIN}\0detached\0`,
  `worktree /w/repo feat\0HEAD ${FEAT}\0branch refs/heads/feat\0`,
  `worktree /w/repo-gone\0HEAD ${MAIN}\0branch refs/heads/gone\0prunable gitdir file points to non-existent location\0`,
  `worktree /w/repo-locked\0HEAD ${MAIN}\0branch refs/heads/locked\0locked on usb\0`,
].join('\0') + '\0'

describe('parseWorktrees', () => {
  it('reads each worktree, leaving out one whose folder is gone', () => {
    expect(parseWorktrees(LIST)).toEqual([
      { path: '/w/repo', branch: 'main', head: MAIN },
      { path: '/w/repo-detached', branch: null, head: MAIN },
      { path: '/w/repo feat', branch: 'feat', head: FEAT },
      { path: '/w/repo-locked', branch: 'locked', head: MAIN },
    ])
  })

  it('leaves out a bare repo', () => {
    expect(parseWorktrees('worktree /w/bare.git\0bare\0\0')).toEqual([])
  })

  it('reads nothing from nothing', () => {
    expect(parseWorktrees('')).toEqual([])
  })
})

describe('worktreeFor', () => {
  const worktrees = parseWorktrees(LIST)

  it('finds where the branch is checked out', () => {
    expect(worktreeFor(worktrees, 'feat', FEAT)).toBe('/w/repo feat')
    expect(worktreeFor(worktrees, 'main', 'other')).toBe('/w/repo')
  })

  it('otherwise takes a detached worktree at the head', () => {
    expect(worktreeFor(worktrees, 'elsewhere', MAIN)).toBe('/w/repo-detached')
  })

  it('finds nothing for a branch checked out nowhere', () => {
    expect(worktreeFor(worktrees, 'elsewhere', FEAT)).toBeNull()
  })

  it('passes over a worktree whose folder is gone', () => {
    expect(worktreeFor(worktrees, 'gone', MAIN)).toBe('/w/repo-detached')
  })
})
