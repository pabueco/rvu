import type { Action } from '@core/actions/action'
import { describe, expect, it } from 'vitest'
import { pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, addSnapshotToDb, createWorld } from './harness/world'

const CHECKOUT = '/w/repo'
const MAIN = { path: CHECKOUT, head: 'm0', branch: 'main', changes: 0, at: '2025-12-31T09:00:00+01:00' }
const OPEN_PR_URL = 'https://github.com/o/r/pull/1'
const CLOSED_PR_URL = 'https://github.com/o/r/pull/3'

interface Worktree {
  path: string
  head: string
  branch: string | null
  changes: number
  /** When its newest commit was made. */
  at: string
}

const fixing: Worktree = { path: '/w/r-fix', head: 'h1', branch: 'b1', changes: 2, at: '2025-12-31T10:00:00+01:00' }
const finished: Worktree = { path: '/w/r-old', head: 'h2', branch: 'b2', changes: 0, at: '2025-11-30T10:00:00+01:00' }
const scratch: Worktree = {
  path: '/w/r-scratch',
  head: 's0',
  branch: 'scratch',
  changes: 1,
  at: '2025-12-30T10:00:00+01:00',
}
const dropped: Worktree = {
  path: '/w/r-dropped',
  head: 'h3',
  branch: 'b3',
  changes: 0,
  at: '2025-12-19T10:00:00+01:00',
}

/**
 * PR 1 is open and PR 2 was merged, which the app has kept since it last saw it open. PR 3 was
 * closed without the app ever having it, so only the host knows it. The repo's checkout is
 * set, and these worktrees are on disk.
 */
async function openApp(worktrees: Worktree[]) {
  const world = createWorld()
  const merged = pr(2, { title: 'Old work', status: 'closed', merged: true, closedAt: '2025-12-01T00:00:00Z' })
  const closed = pr(3, { title: 'Dropped', url: CLOSED_PR_URL, status: 'closed', closedAt: '2025-12-20T00:00:00Z' })
  world.github.seed(snapshot(pr(1, { title: 'Fix login', url: OPEN_PR_URL })), snapshot(merged), snapshot(closed))
  await addRepoToDb(world, 'o/r')
  await addSnapshotToDb(world, snapshot(merged))
  const all = [MAIN, ...worktrees]
  world.git.setWorktrees(
    CHECKOUT,
    all.map(({ path, head, branch }) => ({ path, head, branch })),
  )
  for (const { path, changes, at } of all) world.git.setWorktreeState(path, { changes, lastCommit: at, counts: null })
  const app = await boot(world)
  await app.setCheckout('o/r', CHECKOUT)
  await app.select('worktrees')
  return { app, world }
}

describe('the worktrees page', () => {
  it('lists each worktree with its branch’s PR', async () => {
    const { app } = await openApp([fixing, finished, scratch])

    expect(app.worktrees()).toEqual([
      {
        id: 'in_use',
        rows: [
          { path: CHECKOUT, branch: 'main', changes: 0, pr: null, cached: false },
          { path: '/w/r-fix', branch: 'b1', changes: 2, pr: 1, cached: true },
          { path: '/w/r-scratch', branch: 'scratch', changes: 1, pr: null, cached: false },
        ],
      },
      { id: 'free', rows: [{ path: '/w/r-old', branch: 'b2', changes: 0, pr: 2, cached: true }] },
    ])
  })

  it('a worktree whose branch’s PR closed finds it by branch', async () => {
    const { app } = await openApp([dropped])

    expect(app.worktrees()).toEqual([
      { id: 'in_use', rows: [{ path: CHECKOUT, branch: 'main', changes: 0, pr: null, cached: false }] },
      { id: 'free', rows: [{ path: '/w/r-dropped', branch: 'b3', changes: 0, pr: 3, cached: false }] },
    ])
  })

  it('a closed PR’s worktree with uncommitted changes is not free to reuse', async () => {
    const { app } = await openApp([{ ...dropped, changes: 3 }])

    expect(app.worktrees().map(group => group.id)).toEqual(['in_use'])
  })

  it('refreshing does not ask the host again about a branch, and a PR found there opens on the host', async () => {
    const { app, world } = await openApp([dropped])

    await app.refreshWorktrees()
    await app.openWorktreeRow('/w/r-dropped')

    // A closed PR doesn't change, so asking twice would only cost rate limit. It's a read, so no write shows it.
    expect(world.github.calls('findPullsByBranch')).toBe(1)
    expect(world.opened).toEqual([CLOSED_PR_URL])
    expect(world.github.writes).toEqual([])
  })

  it('a PR the app has opens in PR view', async () => {
    const { app } = await openApp([fixing])

    await app.openWorktreeRow('/w/r-fix')

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: null })
    expect(app.prTab()).toBe('conversation')
  })

  it('a branch without a PR opens in the editor', async () => {
    const { app, world } = await openApp([scratch])

    await app.openWorktreeRow('/w/r-scratch')

    expect(world.editorLaunches).toEqual([{ kind: 'program', program: 'code', args: ['/w/r-scratch'] }])
  })
})

describe("rvu's own worktrees", () => {
  it("rvu's agent worktree is neither listed nor where the PR is checked out", async () => {
    const agentWorktree: Worktree = {
      path: '/data/worktrees/o/r/1',
      head: 'h1',
      branch: null,
      changes: 0,
      at: '2025-12-31T11:00:00+01:00',
    }
    const { app, world } = await openApp([agentWorktree])

    expect(app.worktrees()).toEqual([
      { id: 'in_use', rows: [{ path: CHECKOUT, branch: 'main', changes: 0, pr: null, cached: false }] },
    ])

    const test: Action = {
      id: 'test',
      name: 'Test',
      does: 'command',
      command: 'pnpm test',
      mode: 'background',
      checksOutPr: false,
      repos: null,
    }
    await app.defineActions([test])
    await app.runAction('test', 1)
    expect(world.runs.started[0]).toMatchObject({ cwd: CHECKOUT })
  })
})

describe('a worktree’s menu', () => {
  it('opening it in the editor and revealing it in Finder', async () => {
    const { app, world } = await openApp([fixing])

    await app.openWorktreeInEditor('/w/r-fix')
    expect(world.editorLaunches).toEqual([{ kind: 'program', program: 'code', args: ['/w/r-fix'] }])
    expect(world.opened).toEqual(['/w/r-fix'])

    await app.revealWorktree('/w/r-fix')
    expect(world.opened).toEqual(['/w/r-fix', '/w/r-fix'])
    expect(world.editorLaunches).toHaveLength(1)
  })
})
