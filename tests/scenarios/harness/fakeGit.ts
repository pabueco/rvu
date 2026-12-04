import type { RawLocalPr } from '@adapters/git/localPr'
import type { RawWorktreeStatus } from '@adapters/git/worktrees'
import { filePatch, type FileChange, type FileStatus } from '@core/domain/prFiles'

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

const NO_BLOB = '0'.repeat(40)
const LETTERS: Record<FileStatus, string> = { added: 'A', removed: 'D', modified: 'M', renamed: 'R100' }

/**
 * What `git diff --raw --no-abbrev -p` prints for these files, in the format of the
 * fixture in `adapters/git/localPr.test.ts`, so the app's own parser reads it.
 */
function gitDiffOutput(files: FileChange[]): string {
  const nameStatusLines = files.map(file => {
    const paths = file.previousPath ? `${file.previousPath}\t${file.path}` : file.path
    return `:100644 100644 ${NO_BLOB} ${file.blobSha ?? NO_BLOB} ${LETTERS[file.status]}\t${paths}`
  })
  return `${nameStatusLines.join('\n')}\n\n${files.map(filePatch).join('\n')}\n`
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

/**
 * The `git` commands the app runs in a checkout, answered from the branches scripted here.
 * The tauri fake calls them through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeGit {
  private readonly branches = new Map<string, LocalBranch>()
  private readonly worktreeLists = new Map<string, string>()
  private readonly worktreeStates = new Map<string, RawWorktreeStatus>()
  private readonly callCounts = new Map<string, number>()

  /** How often the app ran a `git` command that reads a PR's branch: `localPr` or `diff`. */
  calls(command: 'localPr' | 'diff') {
    return this.callCounts.get(command) ?? 0
  }

  private count(command: 'localPr' | 'diff') {
    this.callCounts.set(command, this.calls(command) + 1)
  }

  setBranch(checkout: string, branch: string, local: LocalBranch) {
    this.branches.set(`${checkout}:${branch}`, structuredClone(local))
  }

  /** The worktrees of the repo cloned at `checkout`. Without any scripted, `git` can't say. */
  setWorktrees(checkout: string, worktrees: WorktreeListing[]) {
    this.worktreeLists.set(checkout, worktreeListOutput(worktrees))
  }

  setWorktreeState(folder: string, state: WorktreeState) {
    this.worktreeStates.set(folder, worktreeStatusOutput(state))
  }

  // fallow-ignore-next-line unused-class-member
  worktrees(checkout: string): string | null {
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
      // Behind, then ahead. The host's head is always in the checkout, as the tip or one commit back,
      // so the app never fetches it and never reads the remotes.
      counts: local.tip === remoteHead ? '0\t0\n' : '0\t1\n',
      remotes: '',
    }
  }

  /** Only a branch from its merge base to its tip is scripted. Any other range, git can't say. */
  // fallow-ignore-next-line unused-class-member
  diff(checkout: string, from: string, to: string): string | null {
    this.count('diff')
    const local = this.inCheckout(checkout).find(b => b.mergeBase === from && b.tip === to)
    return local ? gitDiffOutput(local.files) : null
  }

  // fallow-ignore-next-line unused-class-member
  showFile(checkout: string, commit: string, path: string): string | null {
    return this.inCheckout(checkout).length ? `${path} at ${commit}, from ${checkout}` : null
  }

  private inCheckout(checkout: string) {
    return [...this.branches].filter(([key]) => key.startsWith(`${checkout}:`)).map(([, local]) => local)
  }
}
