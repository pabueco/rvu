import type { LocalBranch } from '../../core/domain/types'

export interface RawBranchSummary {
  /** A line of `<author date>\t<committer date>` per commit, newest first. */
  log: string
  /** `git diff --shortstat`, which is empty for no changes. */
  shortstat: string
}

const NO_DETAILS = { createdAt: null, updatedAt: null, stats: null }

const countOf = (shortstat: string, pattern: RegExp) => Number(pattern.exec(shortstat)?.[1] ?? 0)

/** Turns `git`'s output into a branch's details. Anything unexpected means no details. */
export function parseBranchSummary(raw: RawBranchSummary | null | undefined): Omit<LocalBranch, 'name'> {
  if (!raw) return NO_DETAILS
  const commits = raw.log
    .split('\n')
    .filter(Boolean)
    .map(line => line.split('\t'))
  const changedFiles = countOf(raw.shortstat, /(\d+) files? changed/)
  return {
    createdAt: commits.at(-1)?.[0] || null,
    updatedAt: commits[0]?.[1] || null,
    stats: changedFiles
      ? {
          changedFiles,
          additions: countOf(raw.shortstat, /(\d+) insertions?\(/),
          deletions: countOf(raw.shortstat, /(\d+) deletions?\(/),
        }
      : null,
  }
}
