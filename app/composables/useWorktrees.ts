import { parseWorktrees, parseWorktreeStatus } from '@adapters/git/worktrees'
import type { PullRequest } from '@core/domain/types'
import { prOf, worktreeOf, type LocalWorktree } from '@core/domain/worktrees'
import { gitWorktrees, gitWorktreeStatus } from '~/platform/tauri'
import { useWorkspace, whenReady } from './useWorkspace'

/** Every repo's worktrees, from its checkout. Worktrees come and go outside the app, so this is read again often. */
const worktrees = shallowRef<Record<string, LocalWorktree[]>>({})
/** A refresh asked for while one runs gets that one, as both would read the same. */
const refreshing = new Map<string, Promise<void>>()
/** Switching apps back and forth shouldn't read every worktree each time. */
const FOCUS_REFRESH_GAP_MS = 10_000
let focusRefreshedAt = 0

/** Each worktree's commits are counted against its PR's head, as the Files tab counts them. */
async function readWorktrees(repo: string): Promise<LocalWorktree[]> {
  const { checkouts, snapshots } = useWorkspace()
  const checkout = checkouts.value[repo]
  if (!checkout) return []
  const raw = await gitWorktrees(checkout).catch(() => null)
  const prs = [...snapshots.value.values()].filter(s => s.pr.repo === repo).map(s => s.pr)
  return Promise.all(
    parseWorktrees(raw ?? '').map(async worktree => {
      const status = await gitWorktreeStatus(worktree.path, prOf(worktree, prs)?.headOid ?? null).catch(() => null)
      return { ...worktree, repo, ...parseWorktreeStatus(status) }
    }),
  )
}

function refresh(repo: string): Promise<void> {
  const running = refreshing.get(repo)
  if (running) return running
  const done = readWorktrees(repo)
    .then(list => {
      worktrees.value = { ...worktrees.value, [repo]: list }
    })
    .finally(() => refreshing.delete(repo))
  refreshing.set(repo, done)
  return done
}

async function refreshAll() {
  const repos = Object.keys(useWorkspace().checkouts.value)
  worktrees.value = Object.fromEntries(Object.entries(worktrees.value).filter(([repo]) => repos.includes(repo)))
  await Promise.all(repos.map(refresh))
}

// Not awaited, so the first sync doesn't wait for `git`.
whenReady(() => {
  void refreshAll()
  watch(useWorkspace().checkouts, () => void refreshAll())
  // Commits and checkouts made in a terminal show up when the viewer comes back.
  window.addEventListener('focus', () => {
    if (Date.now() - focusRefreshedAt < FOCUS_REFRESH_GAP_MS) return
    focusRefreshedAt = Date.now()
    void refreshAll()
  })
})

const of = (pr: PullRequest) => worktreeOf(worktrees.value[pr.repo] ?? [], pr)

/**
 * The worktree the PR is checked out in, read anew, as one may have been made a moment
 * ago. Finding it only takes the list. What's in them is read after, in the background.
 */
async function checkedOutIn(pr: PullRequest): Promise<string | null> {
  const checkout = useWorkspace().checkouts.value[pr.repo]
  if (!checkout) return null
  const raw = await gitWorktrees(checkout).catch(() => null)
  void refresh(pr.repo)
  return worktreeOf(parseWorktrees(raw ?? ''), pr)?.path ?? null
}

/** Where the PR's code is: the worktree it's checked out in, or else the repo's checkout. Null without a checkout. */
async function folderOf(pr: PullRequest): Promise<string | null> {
  return (await checkedOutIn(pr)) ?? useWorkspace().checkouts.value[pr.repo] ?? null
}

/** Where PRs are checked out. Reads the workspace, which never reads this. */
export function useWorktrees() {
  return { worktrees, of, checkedOutIn, folderOf, refresh, refreshAll }
}
