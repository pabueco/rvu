import type { FileChange } from '../domain/prFiles'
import type { History } from '../views/threadChanges'
import { commitGraph } from './commitGraph'

interface FakeHistorySeed {
  /** Each commit's parents. */
  parents: Record<string, string[]>
  /** What diffing two commits lists, keyed `${base}..${head}`. */
  diffs: Record<string, FileChange[]>
  /** Commits no fetch can bring. */
  gone?: string[]
  /** Commits missing until `ensure` fetches them. */
  unfetched?: string[]
}

/**
 * A repo's history for core's tests, answered from a commit graph. Records what it's asked
 * to fetch and diff, as `ensure a b` and `diff base..head`, and throws for a diff not seeded.
 */
export function fakeHistory({ parents, diffs, gone = [], unfetched = [] }: FakeHistorySeed): History & {
  calls: string[]
} {
  const graph = commitGraph(parents)
  const missing = new Set([...unfetched, ...gone])
  const calls: string[] = []

  function readable(commit: string) {
    if (missing.has(commit) || !graph.has(commit)) throw new Error(`${commit} isn’t in the checkout`)
  }

  return {
    calls,

    async ensure(commits) {
      calls.push(`ensure ${commits.join(' ')}`)
      for (const commit of commits) {
        if (!gone.includes(commit)) missing.delete(commit)
      }
      return new Set(commits.filter(commit => missing.has(commit) || !graph.has(commit)))
    },

    async mergeBase(a, b) {
      readable(a)
      readable(b)
      const base = graph.mergeBase(a, b)
      if (!base) throw new Error(`${a} and ${b} share no commit`)
      return base
    },

    async commitsSince(base, head) {
      readable(base)
      readable(head)
      return graph.commitsSince(base, head)
    },

    async diff(base, head) {
      calls.push(`diff ${base}..${head}`)
      readable(base)
      readable(head)
      const files = diffs[`${base}..${head}`]
      if (!files) throw new Error(`no diff for ${base}..${head}`)
      return structuredClone(files)
    },
  }
}
