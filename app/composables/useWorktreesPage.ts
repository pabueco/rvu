import type { PullRequest } from '@core/domain/types'
import { stepItem } from '@core/views/navigation'
import { branchesToLookUp, worktreeGroups, type WorktreeRow } from '@core/views/worktrees'
import { openExternal } from '~/platform/tauri'
import { services, useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'

/** PRs the host found for branches the app has none for. A closed PR doesn't change, so each branch is asked about once. */
const lookedUp = shallowRef<PullRequest[]>([])
const asked = new Set<string>()
/** Sync only notices that a PR closed, so whether it was merged is read again, once. */
const rechecked = new Set<string>()
const lookUpError = ref<string | null>(null)

const cursor = ref<string | null>(null)
let lastIndex = 0

const cachedPrs = computed(() => [...useWorkspace().snapshots.value.values()].map(s => s.pr))
const groups = computed(() => worktreeGroups(Object.values(useWorktrees().worktrees.value).flat(), cachedPrs.value, lookedUp.value))
const rows = computed(() => groups.value.flatMap(group => group.rows))

const askedKey = (repo: string, branch: string) => `${repo}\0${branch}`

async function lookUpRepo(repo: string, branches: string[]) {
  for (const branch of branches) asked.add(askedKey(repo, branch))
  try {
    const found = await services().host.findPullsByBranch(repo, branches)
    lookedUp.value = [...lookedUp.value, ...found.map(s => s.pr)]
  }
  catch (e) {
    // Asked again next time, as nothing was learned.
    for (const branch of branches) asked.delete(askedKey(repo, branch))
    lookUpError.value = `Couldn’t look up the PRs of some branches: ${e instanceof Error ? e.message : String(e)}`
  }
}

/** Reads the worktrees again, and asks the host about what the app doesn't know. */
async function refresh() {
  const { worktrees, refreshAll } = useWorktrees()
  await refreshAll()
  lookUpError.value = null
  const lookUps = Object.entries(worktrees.value).map(([repo, list]) => {
    const branches = branchesToLookUp(list, cachedPrs.value).filter(branch => !asked.has(askedKey(repo, branch)))
    return branches.length ? lookUpRepo(repo, branches) : null
  })
  const stale = rows.value.filter(row => row.cached && row.pr?.status === 'closed' && !row.pr.merged && !rechecked.has(row.pr.key))
  for (const row of stale) rechecked.add(row.pr!.key)
  // A failed recheck only leaves Closed where Merged would be right, until the next try.
  const rechecks = Object.entries(Object.groupBy(stale, row => row.worktree.repo))
    .map(([repo, repoRows]) => services().engine.refreshMany(repo, repoRows!.map(row => row.pr!.key)).catch(() => null))
  await Promise.all([...lookUps, ...rechecks])
}

function step(direction: 1 | -1) {
  const next = stepItem({ items: rows.value, keyOf: row => row.key, currentKey: cursor.value, lastIndex }, direction)
  if (!next) return
  cursor.value = next.key
  lastIndex = rows.value.indexOf(next)
}

/** The Worktrees page: every folder the added repos are checked out in. */
export function useWorktreesPage() {
  const editor = useEditor()

  /** A PR the app has opens in PR view, one only looked up on the host, and a branch without one in the editor. */
  function open(row: WorktreeRow) {
    cursor.value = row.key
    if (row.pr && row.cached) {
      const { prTab, select } = useWorkspace()
      prTab.value = 'conversation'
      select({ kind: 'pr', prKey: row.pr.key })
      return
    }
    if (row.pr) void openExternal(row.pr.url)
    else void editor.open({ folder: row.worktree.path })
  }

  function openHighlighted() {
    const row = rows.value.find(r => r.key === cursor.value)
    if (row) open(row)
  }

  return { groups, rows, cursor, lookUpError, refresh, open, step, openHighlighted }
}
