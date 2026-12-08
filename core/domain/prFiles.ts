// The files a PR changes, as GitHub has them (remote) or as the local branch has them.
import { parseDiffHunk } from './diffHunk'
import type { CommentPlace, DiffStats } from './types'

export type FileStatus = 'added' | 'removed' | 'modified' | 'renamed'

export interface FileChange {
  path: string
  /** Where a renamed file was before. */
  previousPath: string | null
  status: FileStatus
  additions: number
  deletions: number
  /** The file's content after the change, as a git blob id. Null for a removed file. */
  blobSha: string | null
  /** The hunks, or null when there are none to show, as for a binary or a very large file. */
  patch: string | null
}

/** One file on both sides, also when one of them renamed it. */
export const sameFile = (a: FileChange, b: FileChange) =>
  a.path === b.path || a.path === b.previousPath || a.previousPath === b.path

/** Remote is the PR on the host, Local the local branch, and Difference how Local differs from it. */
export type FileSource = 'remote' | 'local' | 'difference'

/** Every path the files are at, including where renamed ones were before. */
export const pathsOf = (files: FileChange[]) =>
  files.flatMap(f => (f.previousPath ? [f.path, f.previousPath] : [f.path]))

/** How many files the change has, and its lines added and removed, as a PR's stats count them. */
export function statsOf(files: FileChange[]): DiffStats {
  return {
    changedFiles: files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  }
}

/** How far the local branch has loaded, as far as which source can show the files goes. */
export interface SourceState {
  local: 'loading' | 'ready' | 'failed' | 'unavailable'
  /** How the local branch stands against the host's head, once it's loaded. */
  localSync: SyncStatus['kind'] | null
}

/** What the viewer picked, unless the local branch can't show it. */
export function shownSource(preferred: FileSource, state: SourceState | null): FileSource {
  if (state?.local === 'unavailable' || state?.local === 'failed') return 'remote'
  if (preferred === 'difference' && state?.localSync === 'in_sync') return 'local'
  return preferred
}

/**
 * Whether the source on screen can show a comment at this place of the file. Locally, a
 * file's new side has GitHub's line numbers only while its content is the same. Its old
 * side is the local merge base, which can differ from GitHub's.
 */
export function sourceShowsPlace(
  source: FileSource,
  differing: ReadonlySet<string>,
  path: string,
  place: CommentPlace | null,
): boolean {
  if (source === 'remote') return true
  if (source === 'difference' || differing.has(path)) return false
  return place !== null && (place.subject === 'file' || place.side === 'new')
}

/** Says what a file holds, also for a removed one. Equal keys mean equal content. */
export const contentKey = (file: FileChange) => file.blobSha ?? 'removed'

/**
 * Paths whose content differs between two versions of a PR. A file one of them
 * doesn't change still differs, since the other one changes it.
 */
export function differingPaths(remote: FileChange[], local: FileChange[]): Set<string> {
  const remoteByPath = new Map(remote.map(file => [file.path, file]))
  const differing = new Set<string>()
  for (const file of local) {
    const other = remoteByPath.get(file.path)
    if (!other || contentKey(other) !== contentKey(file)) differing.add(file.path)
    remoteByPath.delete(file.path)
  }
  for (const path of remoteByPath.keys()) differing.add(path)
  return differing
}

export type SyncStatus =
  | { kind: 'in_sync' }
  | { kind: 'ahead'; commits: number }
  | { kind: 'behind'; commits: number }
  | { kind: 'diverged' }
  /** The host's head commit isn't in the local repo, so there's nothing to count against. */
  | { kind: 'unknown' }

export interface CommitCounts {
  /** Commits on the local branch that the host's head doesn't have. */
  ahead: number
  behind: number
}

/** How the local branch stands against the PR's head on the host. */
export function syncStatus(tip: string, remoteHead: string, counts: CommitCounts | null): SyncStatus {
  if (tip === remoteHead) return { kind: 'in_sync' }
  if (!counts) return { kind: 'unknown' }
  if (counts.ahead && counts.behind) return { kind: 'diverged' }
  if (counts.behind) return { kind: 'behind', commits: counts.behind }
  return { kind: 'ahead', commits: counts.ahead }
}

const GENERATED_NAMES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'npm-shrinkwrap.json',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'Pipfile.lock',
  'composer.lock',
  'go.sum',
  'Podfile.lock',
  'flake.lock',
  'mix.lock',
  'pubspec.lock',
])
const GENERATED_PATTERN = /(\.min\.(js|css)|\.map|\.snap)$|(^|\/)__snapshots__\//

/** Files people rarely read line by line, whose diff starts folded. */
export function isGenerated(path: string): boolean {
  return GENERATED_NAMES.has(path.slice(path.lastIndexOf('/') + 1)) || GENERATED_PATTERN.test(path)
}

/** Where an editor should open the file: its first added line, else where its first hunk starts. */
export function firstChangedLine(file: FileChange): number | null {
  if (file.status === 'removed') return null
  const lines = parseDiffHunk(file.patch)
  const added = lines.find(line => line.type === 'add')
  return added?.newLine ?? lines.find(line => line.newLine !== null)?.newLine ?? null
}

/**
 * A file's change as a whole git patch. The host and `parseGitDiff` keep only the hunks,
 * and a renderer needs the header to know the file's name and whether it's new, removed or renamed.
 */
export function filePatch(file: Pick<FileChange, 'path' | 'previousPath' | 'status' | 'patch'>): string {
  const oldPath = file.previousPath ?? file.path
  const header = [`diff --git a/${oldPath} b/${file.path}`]
  if (file.status === 'added') header.push('new file mode 100644')
  if (file.status === 'removed') header.push('deleted file mode 100644')
  // The similarity is unknown here. The renderer only needs to see that it's a rename.
  if (file.status === 'renamed') header.push('similarity index 50%', `rename from ${oldPath}`, `rename to ${file.path}`)
  header.push(file.status === 'added' ? '--- /dev/null' : `--- a/${oldPath}`)
  header.push(file.status === 'removed' ? '+++ /dev/null' : `+++ b/${file.path}`)
  return [...header, file.patch ?? ''].join('\n')
}
