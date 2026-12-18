import { parseGitDiff, remoteFor } from '@adapters/git/localPr'
import { linesAfter, type LinesNow } from '@core/agents/codeLines'
import type { CodeLines, CodeVersion, LinesCode } from '@core/agents/references'
import { fileLines } from '@core/domain/codeLocation'
import { clipChanges } from '@core/domain/diffHunk'
import type { FileChange } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import type { History } from '@core/views/threadChanges'
import { remembered } from '~/lib/remembered'
import {
  gitDiff,
  gitFetchCommits,
  gitMergeBase,
  gitMergeFile,
  gitMissingCommits,
  gitRemotes,
  gitRevList,
  gitShowFiles,
} from '~/platform/tauri'
import { usePreferences } from '../usePreferences'

export const NO_CHECKOUT = 'No local checkout set for this repo'

// Reads by checkout and what was asked.
const available = new Map<string, Promise<boolean>>()
const mergeBases = new Map<string, Promise<string>>()
const commitLists = new Map<string, Promise<string[]>>()
const diffs = new Map<string, Promise<FileChange[]>>()
// Only files that were read: git says nothing for a file that isn't there and for one it couldn't read alike.
const texts = new Map<string, string>()

const short = (commit: string) => commit.slice(0, 7)

/** What git answered, or the sentence for when it couldn't say. */
function answered<T>(answer: T | null, base: string, head: string): T {
  if (answer === null) throw new Error(`git couldn’t compare ${short(base)} with ${short(head)}.`)
  return answer
}

/** The commits of `commits` the checkout lacks and the repo's remote doesn't serve, after one fetch of the rest. */
async function fetchMissing(checkout: string, repo: string, commits: string[]): Promise<ReadonlySet<string>> {
  const missing = await gitMissingCommits(checkout, commits)
  if (missing === null) throw new Error(`git couldn’t read the checkout at ${checkout}.`)
  if (missing.length === 0) return new Set()

  const remote = remoteFor((await gitRemotes(checkout)) ?? '', repo)
  if (!remote) throw new Error(`No remote in this checkout points at ${repo}.`)
  return new Set(await gitFetchCommits(checkout, remote, missing))
}

type CheckoutHistory = History & {
  /** Files' texts at a commit, which is fetched first, read together. Null when one isn't there, is binary or git couldn't read it. */
  fileTexts(commit: string, paths: string[]): Promise<Map<string, string | null>>
  /** One file's text, as `fileTexts` reads it. */
  fileText(commit: string, path: string): Promise<string | null>
  mergeFile(ours: string, base: string, theirs: string): Promise<{ text: string; conflicts: number } | null>
}

/** The checkout's history for a repo's PRs. Reads are kept for the session: commits never change. */
export function historyOf(repo: string): CheckoutHistory {
  // Read on each call, so a checkout set since applies.
  function checkout(): string {
    const path = usePreferences().checkouts.value[repo]
    if (!path) throw new Error(NO_CHECKOUT)
    return path
  }

  const history: CheckoutHistory = {
    async ensure(commits) {
      const at = checkout()
      const asked = [...new Set(commits)]

      // Concurrent callers share one fetch per commit.
      const fresh = asked.filter(commit => !available.has(`${at}:${commit}`))
      if (fresh.length > 0) {
        const unserved = fetchMissing(at, repo, fresh)
        for (const commit of fresh) {
          void remembered(available, `${at}:${commit}`, () => unserved.then(gone => !gone.has(commit)))
        }
      }

      const found = await Promise.all(asked.map(commit => available.get(`${at}:${commit}`)!))
      return new Set(asked.filter((_, i) => !found[i]))
    },

    async mergeBase(a, b) {
      const at = checkout()
      return remembered(mergeBases, `${at}:${a}:${b}`, async () => answered(await gitMergeBase(at, a, b), a, b))
    },

    async commitsSince(base, head) {
      const at = checkout()
      return remembered(commitLists, `${at}:${base}..${head}`, async () =>
        answered(await gitRevList(at, base, head), base, head),
      )
    },

    async diff(base, head) {
      const at = checkout()
      return remembered(diffs, `${at}:${base}..${head}`, async () =>
        parseGitDiff(answered(await gitDiff(at, base, head), base, head)),
      )
    },

    async fileTexts(commit, paths) {
      const at = checkout()
      const keyOf = (path: string) => `${at}:${commit}:${path}`

      const unread = [...new Set(paths)].filter(path => !texts.has(keyOf(path)))
      if (unread.length > 0) {
        await history.ensure([commit])
        const read = (await gitShowFiles(at, commit, unread)) ?? []
        unread.forEach((path, i) => {
          const text = read[i]
          if (text != null) texts.set(keyOf(path), text)
        })
      }

      return new Map(paths.map(path => [path, texts.get(keyOf(path)) ?? null]))
    },

    async fileText(commit, path) {
      return (await history.fileTexts(commit, [path])).get(path) ?? null
    },

    async mergeFile(ours, base, theirs) {
      return gitMergeFile(checkout(), ours, base, theirs)
    },
  }

  return history
}

export type Commits = Pick<CodeVersion, 'base' | 'head'>

/** Where the PR parts from its base, and its head, which is what GitHub's diff compares. They're fetched first. */
export async function commitsOf({ repo, baseOid, headOid }: PullRequest): Promise<Commits> {
  const history = historyOf(repo)
  await history.ensure([baseOid, headOid])
  return { base: await history.mergeBase(baseOid, headOid), head: headOid }
}

/** What changed between the commits, which are fetched first. */
export async function changesIn(repo: string, { base, head }: Commits): Promise<FileChange[]> {
  const history = historyOf(repo)
  await history.ensure([base, head])
  return history.diff(base, head)
}

/** The PR's diff clipped to these lines. Null when it changed none of them. */
async function changedHunk(repo: string, code: Commits, { path, at, start, end }: CodeLines): Promise<string | null> {
  const files = await changesIn(repo, code)
  const pathThen = (file: FileChange) => (at === 'base' && file.previousPath) || file.path
  const patch = files.find(file => pathThen(file) === path)?.patch

  return patch ? clipChanges(patch, at === 'head' ? 'new' : 'old', start, end) : null
}

/** Where lines read at `then` are at the commits `now` gives. */
export async function followLines(
  repo: string,
  lines: CodeLines,
  then: Commits,
  now: () => Promise<Commits>,
): Promise<LinesNow> {
  try {
    const [base, head] = [then[lines.at], (await now())[lines.at]]
    return linesAfter(lines, base === head ? [] : await changesIn(repo, { base, head }))
  } catch {
    // Offline, or the snapshot is gone, as nothing in git points at it.
    return { kind: 'unknown', path: lines.path }
  }
}

/** The file these lines are in, as it is at their version. Null when it can't be read, or they aren't in it. */
export async function fileWith(
  repo: string,
  code: Commits,
  { path, at, start, end }: CodeLines,
): Promise<{ kind: 'file'; text: string } | null> {
  let text: string | null
  try {
    text = await historyOf(repo).fileText(code[at], path)
  } catch {
    // The checkout is gone, or the commit isn't served any more: there's nothing to show either way.
    return null
  }

  // An agent's lines aren't checked when it names them.
  if (text === null || start > end || start > fileLines(text).length) return null

  return { kind: 'file', text }
}

/** The diff at these lines if the PR changed any of them, else the file they're in. Null when unreadable. */
export async function codeAt(repo: string, code: Commits, lines: CodeLines): Promise<LinesCode | null> {
  let hunk: string | null
  try {
    hunk = await changedHunk(repo, code, lines)
  } catch {
    return null
  }

  return hunk ? { kind: 'diff', hunk } : fileWith(repo, code, lines)
}

/** Forgets every read, so a story never answers from an earlier story's. */
export function clearHistory() {
  for (const cache of [available, mergeBases, commitLists, diffs, texts]) cache.clear()
}
