import type { PullRequest } from '@core/domain/types'
import { AskOnce } from '@core/sync/askOnce'
import { stepItem } from '@core/views/navigation'
import { branchesToLookUp, worktreeGroups, type WorktreeRow } from '@core/views/worktrees'
import { errorText } from '~/errorText'
import { openExternal } from '~/platform/tauri'
import { services, useWorkspace, whenReady } from './useWorkspace'
import { useWorktrees } from './useWorktrees'

/** PRs the host found for branches the app has none for. */
const lookedUp = shallowRef<PullRequest[]>([])
/** A closed PR doesn't change, so each branch is asked about once. */
const lookUps = new AskOnce()
/** Sync only notices that a PR closed, so when, and whether it was merged, is read again once. */
const rechecks = new AskOnce()
const lookUpError = ref<string | null>(null)

const cursor = ref<string | null>(null)
let lastIndex = 0

const cachedPrs = computed(() => [...useWorkspace().snapshots.value.values()].map(s => s.pr))
const groups = computed(() =>
  worktreeGroups(Object.values(useWorktrees().worktrees.value).flat(), cachedPrs.value, lookedUp.value),
)
const rows = computed(() => groups.value.flatMap(group => group.rows))

const askedKey = (repo: string, branch: string) => `${repo}\0${branch}`

function lookUpRepo(repo: string, branches: string[]) {
  const keys = branches.map(branch => askedKey(repo, branch))
  return lookUps
    .ask(keys, async () => {
      // Added to the list as it is once the answer arrives, so lookups that overlap keep each other's.
      const found = await services().host.findPullsByBranch(repo, branches)
      lookedUp.value = [...lookedUp.value, ...found]
    })
    .catch((e: unknown) => {
      lookUpError.value = `Couldn’t look up the PRs of some branches: ${errorText(e)}`
    })
}

function recheckRepo(repo: string, prKeys: string[]) {
  return rechecks
    .ask(prKeys, async () => {
      await services().engine.refreshMany(repo, prKeys)
    })
    .catch((e: unknown) => {
      lookUpError.value = `Couldn’t read whether some PRs were merged: ${errorText(e)}`
    })
}

/** Asks the host about what the app doesn't know of the worktrees it has read. */
async function lookUpUnknown() {
  lookUpError.value = null

  for (const [repo, list] of Object.entries(useWorktrees().worktrees.value)) {
    const branches = branchesToLookUp(list, cachedPrs.value).filter(branch => !lookUps.has(askedKey(repo, branch)))
    if (branches.length) void lookUpRepo(repo, branches)
  }

  const stale = new Map<string, string[]>()
  for (const { pr, cached } of rows.value) {
    if (!pr || !cached || pr.status !== 'closed' || pr.closedAt || rechecks.has(pr.key)) continue
    stale.set(pr.repo, [...(stale.get(pr.repo) ?? []), pr.key])
  }
  for (const [repo, prKeys] of stale) void recheckRepo(repo, prKeys)

  // Asks a watch run started count too, so a refresh ends only once what it shows is in.
  await Promise.all([lookUps.settled(), rechecks.settled()])
}

/** Reads the worktrees again, and asks the host about what the app doesn't know. */
async function refresh() {
  await useWorktrees().refreshAll()
  await lookUpUnknown()
}

// From launch, not only on the page, so the sidebar's count of free worktrees is right
// before the page is opened. Branches already asked about aren't asked again.
whenReady(() => {
  watch(useWorktrees().worktrees, () => void lookUpUnknown(), { immediate: true })
})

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
