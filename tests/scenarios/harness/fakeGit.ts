import type { RawLocalPr } from '@adapters/git/localPr'
import type { RawWorktreeStatus } from '@adapters/git/worktrees'
import type { FileChange } from '@core/domain/prFiles'
import { commitGraph, gitDiffOutput } from '@core/testing/commitGraph'

/** A branch as `git` has it in one checkout. */
interface LocalBranch {
  tip: string
  /** Where the branch parts from its base. */
  mergeBase: string
  /** What the branch changes since its merge base. */
  files: FileChange[]
}

/** A worktree as `git worktree list` has it. A null branch is a detached HEAD. */
interface WorktreeListing {
  path: string
  head: string
  branch: string | null
}

/** What `git status` and `git log` say about a worktree. */
interface WorktreeState {
  /** Changed files that aren't committed. */
  changes: number
  /** When its newest commit was made, in its committer's time zone. */
  lastCommit: string
  /** How HEAD stands against its PR's head, or null when that commit isn't here. */
  counts: { behind: number; ahead: number } | null
}

/**
 * What `git worktree list --porcelain -z` prints, in the format of the fixture in
 * `adapters/git/worktrees.test.ts`. The repo's own folder comes first.
 */
function worktreeListOutput(worktrees: WorktreeListing[]): string {
  return worktrees
    .map(({ path, head, branch }) => {
      const where = branch === null ? 'detached' : `branch refs/heads/${branch}`
      return `worktree ${path}\0HEAD ${head}\0${where}\0\0`
    })
    .join('')
}

/** What `git status --porcelain=v2 -z` and the rest print for a worktree, as in `adapters/git/worktrees.test.ts`. */
function worktreeStatusOutput({ changes, lastCommit, counts }: WorktreeState): RawWorktreeStatus {
  const blob = '28ce6a8b26aa170e1de65536fe8abe1832bd3242'
  const entries = Array.from(
    { length: changes },
    (_, i) => `1 .M N... 100644 100644 100644 ${blob} ${blob} f${i}.txt\0`,
  )
  return { status: entries.join(''), lastCommit, counts: counts && `${counts.behind}\t${counts.ahead}` }
}

/** What a checkout's history looks like to `git`, as scripted by `setHistory`. */
interface History {
  /** The repo its `origin` remote points at. */
  repo: string
  /** Each commit's parents. */
  parents: Record<string, string[]>
  /** What `git diff` prints, keyed `${base}..${head}`. */
  diffs: Record<string, FileChange[]>
  /** Commits that are missing and no remote serves. */
  gone?: string[]
  /** Commits that are missing until a fetch brings them. */
  unfetched?: string[]
  /** File texts by `${commit}:${path}`. Without one, a file's text names its path and commit. */
  files?: Record<string, string>
  /** What `git merge-file` answers, by its sides as `${ours} ${base} ${theirs}`. Without one, git can't say. */
  merges?: Record<string, { text: string; conflicts: number }>
}

interface CheckoutHistory {
  repo: string
  graph: ReturnType<typeof commitGraph>
  diffs: Record<string, FileChange[]>
  missing: Set<string>
  gone: Set<string>
  files: Record<string, string>
  merges: Record<string, { text: string; conflicts: number }>
}

/**
 * The `git` commands the app runs in a checkout, answered from the branches scripted here.
 * The tauri fake calls them through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeGit {
  private readonly branches = new Map<string, LocalBranch>()
  private readonly worktreeLists = new Map<string, string>()
  /** The same worktrees, for their HEADs. */
  private readonly listings = new Map<string, WorktreeListing[]>()
  private readonly worktreeStates = new Map<string, RawWorktreeStatus>()
  private readonly callCounts = new Map<string, number>()
  private readonly histories = new Map<string, CheckoutHistory>()
  private nextFetchError: string | null = null
  private heldFetch: Promise<void> | null = null
  private heldWorktrees: Promise<void> | null = null
  private showFileFails = false

  /** The commits each fetch asked for, in order. */
  readonly fetches: string[][] = []
  /** The sides of each `git merge-file`, as `[ours, base, theirs]`. */
  readonly mergedFiles: string[][] = []

  /** How often the app ran a `git` command that reads a PR's branch or a file: `localPr`, `diff` or `showFile`. */
  calls(command: 'localPr' | 'diff' | 'showFile') {
    return this.callCounts.get(command) ?? 0
  }

  private count(command: 'localPr' | 'diff' | 'showFile') {
    this.callCounts.set(command, this.calls(command) + 1)
  }

  setBranch(checkout: string, branch: string, local: LocalBranch) {
    this.branches.set(`${checkout}:${branch}`, structuredClone(local))
  }

  setHistory(checkout: string, { repo, parents, diffs, gone = [], unfetched = [], files = {}, merges = {} }: History) {
    this.histories.set(checkout, {
      repo,
      graph: commitGraph(parents),
      diffs: structuredClone(diffs),
      missing: new Set([...unfetched, ...gone]),
      gone: new Set(gone),
      files: { ...files },
      merges: structuredClone(merges),
    })
  }

  /** Makes the next fetch throw this, as `git` does for a failure that isn't about a commit. */
  failFetch(message: string) {
    this.nextFetchError = message
  }

  /** Makes the next file read fail the way `git show` does for what it can't read: with nothing. */
  failNextShowFile() {
    this.showFileFails = true
  }

  /** The next fetch waits until the returned function is called. */
  holdFetch(): () => void {
    let release = () => {}
    this.heldFetch = new Promise<void>(resolve => {
      release = resolve
    })
    return release
  }

  /** Listing worktrees waits until the returned function is called. */
  holdWorktrees(): () => void {
    let release = () => {}
    this.heldWorktrees = new Promise<void>(resolve => {
      release = resolve
    })
    return release
  }

  /** The worktrees of the repo cloned at `checkout`. Without any scripted, `git` can't say. */
  setWorktrees(checkout: string, worktrees: WorktreeListing[]) {
    this.worktreeLists.set(checkout, worktreeListOutput(worktrees))
    this.listings.set(checkout, worktrees)
  }

  /** The HEAD of a folder some checkout's worktrees list, or null when none does. */
  // fallow-ignore-next-line unused-class-member
  headIn(folder: string): string | null {
    const listed = [...this.listings.values()].flat()
    return listed.find(({ path }) => path === folder)?.head ?? null
  }

  setWorktreeState(folder: string, state: WorktreeState) {
    this.worktreeStates.set(folder, worktreeStatusOutput(state))
  }

  // fallow-ignore-next-line unused-class-member
  async worktrees(checkout: string): Promise<string | null> {
    await this.heldWorktrees
    return this.worktreeLists.get(checkout) ?? null
  }

  // fallow-ignore-next-line unused-class-member
  worktreeStatus(folder: string): RawWorktreeStatus | null {
    return this.worktreeStates.get(folder) ?? null
  }

  // fallow-ignore-next-line unused-class-member
  localPr(checkout: string, branch: string, remoteHead: string): RawLocalPr | null {
    this.count('localPr')
    const local = this.branches.get(`${checkout}:${branch}`)
    if (!local) return null
    return {
      tip: `${local.tip}\n`,
      mergeBase: `${local.mergeBase}\n`,
      // Behind, then ahead. The host's head is in the checkout, as the tip or one commit back, unless
      // a history says it hasn't been fetched yet, which git can't count against.
      counts: this.histories.get(checkout)?.missing.has(remoteHead) ? null : this.countsOf(local.tip, remoteHead),
      remotes: '',
    }
  }

  private countsOf(tip: string, remoteHead: string): string {
    return tip === remoteHead ? '0\t0\n' : '0\t1\n'
  }

  /** Only a branch from its merge base to its tip is scripted. Any other range, git can't say. */
  // fallow-ignore-next-line unused-class-member
  diff(checkout: string, from: string, to: string): string | null {
    this.count('diff')
    const history = this.histories.get(checkout)
    if (history?.missing.has(from) || history?.missing.has(to)) return null
    const scripted = history?.diffs[`${from}..${to}`]
    if (scripted) return gitDiffOutput(scripted)
    const local = this.inCheckout(checkout).find(b => b.mergeBase === from && b.tip === to)
    return local ? gitDiffOutput(local.files) : null
  }

  // fallow-ignore-next-line unused-class-member
  missingCommits(checkout: string, commits: string[]): string[] | null {
    const history = this.histories.get(checkout)
    return history ? commits.filter(commit => history.missing.has(commit) || !history.graph.has(commit)) : null
  }

  /** Brings the `unfetched` commits, and returns the ones that are `gone`. */
  // fallow-ignore-next-line unused-class-member
  async fetchCommits(checkout: string, commits: string[]): Promise<string[]> {
    this.fetches.push([...commits])
    const held = this.heldFetch
    this.heldFetch = null
    await held
    if (this.nextFetchError !== null) {
      const message = this.nextFetchError
      this.nextFetchError = null
      throw new Error(message)
    }

    const history = this.histories.get(checkout)
    if (!history) return commits

    const unserved = commits.filter(commit => history.gone.has(commit) || !history.graph.has(commit))
    for (const commit of commits) {
      if (!unserved.includes(commit)) history.missing.delete(commit)
    }
    return unserved
  }

  /** `origin`, pointing at the history's repo. Without a history, `git` can't say. */
  // fallow-ignore-next-line unused-class-member
  remotes(checkout: string): string | null {
    const history = this.histories.get(checkout)
    return history ? `origin\tgit@github.com:${history.repo}.git (fetch)\n` : null
  }

  // fallow-ignore-next-line unused-class-member
  mergeBase(checkout: string, a: string, b: string): string | null {
    const history = this.histories.get(checkout)
    if (!history || history.missing.has(a) || history.missing.has(b)) return null
    return history.graph.mergeBase(a, b)
  }

  // fallow-ignore-next-line unused-class-member
  revList(checkout: string, base: string, head: string): string[] | null {
    const history = this.histories.get(checkout)
    if (!history || history.missing.has(base) || history.missing.has(head)) return null
    return history.graph.has(base) && history.graph.has(head) ? history.graph.commitsSince(base, head) : null
  }

  // fallow-ignore-next-line unused-class-member
  showFile(checkout: string, commit: string, path: string): string | null {
    this.count('showFile')
    if (this.showFileFails) {
      this.showFileFails = false
      return null
    }

    const history = this.histories.get(checkout)
    if (history?.missing.has(commit)) return null
    const known = history ? history.graph.has(commit) : this.inCheckout(checkout).length > 0
    if (!known) return null
    return history?.files[`${commit}:${path}`] ?? `${path} at ${commit}, from ${checkout}`
  }

  // fallow-ignore-next-line unused-class-member
  mergeFile(checkout: string, ours: string, base: string, theirs: string): { text: string; conflicts: number } | null {
    this.mergedFiles.push([ours, base, theirs])
    return this.histories.get(checkout)?.merges[`${ours} ${base} ${theirs}`] ?? null
  }

  private inCheckout(checkout: string) {
    return [...this.branches].filter(([key]) => key.startsWith(`${checkout}:`)).map(([, local]) => local)
  }
}
