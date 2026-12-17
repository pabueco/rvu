import { isUnder, parseWorktrees, parseWorktreeStatus } from '@adapters/git/worktrees'
import type { PullRequest } from '@core/domain/types'
import { prOf, trimEndSlash, worktreeOf, type LocalWorktree } from '@core/domain/worktrees'
import { agentWorktreesRoot } from '~/platform/agents'
import { gitWorktrees, gitWorktreeStatus } from '~/platform/tauri'
import { REFOCUS_AFTER_MS } from '~/lib/time'
import { usePreferences } from './usePreferences'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { whenReady } from './workspace/services'

/** Every repo's worktrees, from its checkout. Worktrees come and go outside the app, so this is read again often. */
const worktrees = shallowRef<Record<string, LocalWorktree[]>>({})
/** A refresh asked for while one runs gets that one, as both would read the same. */
const refreshing = new Map<string, Promise<void>>()
let focusRefreshedAt = 0
/** Where rvu keeps its agents' worktrees, which are left out. It never changes, so it's kept once it's known. */
const ownRoot = shallowRef<string | null>(null)

async function ownWorktreesRoot(): Promise<string | null> {
  ownRoot.value ??= await agentWorktreesRoot().catch(() => null)
  return ownRoot.value
}

/** Whether the folder is rvu's own copy of a PR. */
const isOwnCopy = (folder: string | null): boolean => folder !== null && isUnder(folder, ownRoot.value)

/** Each worktree's commits are counted against its PR's head, as the Files tab counts them. */
async function readWorktrees(repo: string): Promise<LocalWorktree[]> {
  const { snapshots } = useWorkspace()
  const { checkouts } = usePreferences()
  const checkout = checkouts.value[repo]
  if (!checkout) return []
  const raw = await gitWorktrees(checkout).catch(() => null)
  const prs = [...snapshots.value.values()].filter(s => s.pr.repo === repo).map(s => s.pr)
  return Promise.all(
    parseWorktrees(raw ?? '', await ownWorktreesRoot()).map(async worktree => {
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
  const repos = Object.keys(usePreferences().checkouts.value)
  worktrees.value = Object.fromEntries(Object.entries(worktrees.value).filter(([repo]) => repos.includes(repo)))
  await Promise.all(repos.map(refresh))
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(async () => {
    // Before later features start, which ask `isOwnCopy`.
    await ownWorktreesRoot()
    // Not awaited, so the first sync doesn't wait for `git`.
    void refreshAll()
    watch(usePreferences().checkouts, () => void refreshAll())
    // Commits and checkouts made in a terminal show up when the viewer comes back.
    watch(useWindowFocus(), focused => {
      if (!focused || Date.now() - focusRefreshedAt < REFOCUS_AFTER_MS) return
      focusRefreshedAt = Date.now()
      void refreshAll()
    })
  })
}

const of = (pr: PullRequest) => worktreeOf(worktrees.value[pr.repo] ?? [], pr)

/**
 * The worktree the PR is checked out in, read anew, as one may have been made a moment
 * ago. Finding it only takes the list. What's in them is read after, in the background.
 */
async function checkedOutIn(pr: PullRequest): Promise<string | null> {
  const checkout = usePreferences().checkouts.value[pr.repo]
  if (!checkout) return null
  const raw = await gitWorktrees(checkout).catch(() => null)
  void refresh(pr.repo)
  return worktreeOf(parseWorktrees(raw ?? '', await ownWorktreesRoot()), pr)?.path ?? null
}

/** Where the PR's code is: the worktree it's checked out in, or else the repo's checkout. Null without a checkout. */
async function folderOf(pr: PullRequest): Promise<string | null> {
  return (await checkedOutIn(pr)) ?? usePreferences().checkouts.value[pr.repo] ?? null
}

/** The folder as `git` prints it: for the main checkout, that can differ from the path in Settings, as links are resolved. */
function gitPath(folder: string, repo: string): string {
  const path = trimEndSlash(folder)
  const checkout = usePreferences().checkouts.value[repo]
  const main = worktrees.value[repo]?.find(worktree => worktree.isMain)
  return main && checkout && path === trimEndSlash(checkout) ? main.path : path
}

/**
 * Whether the folder is none of the repo's worktrees any more, as of the last read. False while that isn't known, as for
 * rvu's own copies, which aren't listed.
 */
function isGone(folder: string, repo: string): boolean {
  const listed = worktrees.value[repo] ?? []
  if (!listed.length || isOwnCopy(folder)) return false

  const path = gitPath(folder, repo)
  return !listed.some(worktree => worktree.path === path)
}

/** Where PRs are checked out. Reads the workspace, which never reads this. */
export function useWorktrees() {
  init()
  return { worktrees, of, checkedOutIn, folderOf, isOwnCopy, gitPath, isGone, refresh, refreshAll }
}
