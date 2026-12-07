import { filePatch, type FileChange, type FileStatus } from '@core/domain/prFiles'

const NO_BLOB = '0'.repeat(40)
const LETTERS: Record<FileStatus, string> = { added: 'A', removed: 'D', modified: 'M', renamed: 'R100' }

/**
 * What `git diff --raw --no-abbrev -p` prints for these files, in the format of the
 * fixture in `adapters/git/localPr.test.ts`, so the app's own parser reads it.
 */
export function gitDiffOutput(files: FileChange[]): string {
  const nameStatusLines = files.map(file => {
    const paths = file.previousPath ? `${file.previousPath}\t${file.path}` : file.path
    return `:100644 100644 ${NO_BLOB} ${file.blobSha ?? NO_BLOB} ${LETTERS[file.status]}\t${paths}`
  })
  return `${nameStatusLines.join('\n')}\n\n${files.map(filePatch).join('\n')}\n`
}

/** A commit graph for fakes: each commit's parents. Answers as `git merge-base` and `rev-list --topo-order` do. */
export function commitGraph(parents: Record<string, string[]>) {
  /** The commit and everything it descends from, in breadth-first order. */
  function ancestors(commit: string): string[] {
    const seen = new Set<string>()
    const queue = [commit]
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(...(parents[next] ?? []))
    }
    return [...seen]
  }

  return {
    has: (commit: string) => commit in parents,

    /** The first common ancestor, nearest to `a`. Null when they share none or one is unknown. */
    mergeBase(a: string, b: string): string | null {
      if (!(a in parents) || !(b in parents)) return null
      const ofB = new Set(ancestors(b))
      return ancestors(a).find(commit => ofB.has(commit)) ?? null
    },

    /** What `head` has that `base` doesn't, descendants first. Empty for an unknown commit. */
    commitsSince(base: string, head: string): string[] {
      if (!(base in parents) || !(head in parents)) return []
      const known = new Set(ancestors(base))
      const wanted = ancestors(head).filter(commit => !known.has(commit))
      const wantedSet = new Set(wanted)

      // Emit a commit once every wanted child of it is out, so it always comes before its parents.
      const unseenChildren = new Map(wanted.map(commit => [commit, 0]))
      for (const commit of wanted) {
        for (const parent of parents[commit] ?? []) {
          if (wantedSet.has(parent)) unseenChildren.set(parent, (unseenChildren.get(parent) ?? 0) + 1)
        }
      }

      const ordered: string[] = []
      const ready = wanted.filter(commit => unseenChildren.get(commit) === 0)
      for (let next = ready.shift(); next !== undefined; next = ready.shift()) {
        ordered.push(next)
        for (const parent of parents[next] ?? []) {
          if (!wantedSet.has(parent)) continue
          const left = (unseenChildren.get(parent) ?? 1) - 1
          unseenChildren.set(parent, left)
          if (left === 0) ready.push(parent)
        }
      }
      return ordered
    },
  }
}
