import type { CommitCounts, FileChange, FileStatus } from '../../core/domain/prFiles'

/** What `git` says about a PR's local branch, for the TypeScript side to interpret. */
export interface RawLocalPr {
  tip: string
  /** Null when no base branch was found, or it shares no history with the branch. */
  mergeBase: string | null
  /** `rev-list --left-right --count <remote head>...<tip>`, or null without the remote head. */
  counts: string | null
  /** `git remote -v`. */
  remotes: string
}

export interface LocalPr {
  tip: string
  mergeBase: string | null
  counts: CommitCounts | null
}

/** Reads `rev-list --left-right --count <remote head>...<tip>`: behind, then ahead. */
export function parseCounts(raw: string | null): CommitCounts | null {
  const [behind, ahead] = (raw ?? '').trim().split(/\s+/).map(Number)
  return Number.isInteger(ahead) && Number.isInteger(behind) ? { ahead: ahead!, behind: behind! } : null
}

export function parseLocalPr(raw: RawLocalPr): LocalPr {
  return {
    tip: raw.tip.trim(),
    mergeBase: raw.mergeBase?.trim() || null,
    counts: parseCounts(raw.counts),
  }
}

/** The remote that points at `repo` on GitHub, over SSH or HTTPS. */
export function remoteFor(remotes: string, repo: string): string | null {
  const escaped = repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const url = new RegExp(`github\\.com[:/]${escaped}(\\.git)?/?$`, 'i')
  for (const line of remotes.split('\n')) {
    const [name, address] = line.split(/\s+/)
    if (name && address && url.test(address)) return name
  }
  return null
}

const STATUSES: Record<string, FileStatus> = { A: 'added', C: 'added', D: 'removed', R: 'renamed' }
const NO_BLOB = /^0+$/

/** Git quotes paths with unusual characters, C style, even with `core.quotePath` off. */
function unquote(path: string): string {
  if (!path.startsWith('"')) return path
  const escapes: Record<string, string> = { n: '\n', t: '\t', '"': '"', '\\': '\\' }
  return path.slice(1, -1).replace(/\\(.)/g, (_, c: string) => escapes[c] ?? c)
}

interface RawEntry {
  status: FileStatus
  blobSha: string | null
  path: string
  previousPath: string | null
}

/** `:100644 100644 <old> <new> R054\told\tnew` */
function parseRawLine(line: string): RawEntry | null {
  const [meta, first, second] = line.split('\t')
  const fields = meta?.split(' ')
  const blob = fields?.[3]
  const letter = fields?.[4]?.[0]
  if (!blob || !letter || first === undefined) return null
  const status = STATUSES[letter] ?? 'modified'
  return {
    status,
    blobSha: status === 'removed' || NO_BLOB.test(blob) ? null : blob,
    path: unquote(second ?? first),
    previousPath: second === undefined ? null : unquote(first),
  }
}

/** From a file's section of the patch: its hunks, and how many lines they add and remove. */
function hunksOf(section: string) {
  const start = section.search(/^@@ /m)
  if (start === -1) return { patch: null, additions: 0, deletions: 0 }
  const patch = section.slice(start).replace(/\n$/, '')
  let additions = 0
  let deletions = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('+')) additions++
    else if (line.startsWith('-')) deletions++
  }
  return { patch, additions, deletions }
}

/**
 * Reads `git diff --raw --no-abbrev -p`. The raw lines say what each file is, which
 * a patch leaves out for a pure rename, and the patch sections follow in the same order.
 */
export function parseGitDiff(output: string): FileChange[] {
  const firstSection = output.search(/^diff --git /m)
  const rawPart = firstSection === -1 ? output : output.slice(0, firstSection)
  const entries = rawPart
    .split('\n')
    .filter(line => line.startsWith(':'))
    .map(parseRawLine)
  const sections = firstSection === -1 ? [] : output.slice(firstSection).split(/^(?=diff --git )/m)
  return entries.flatMap((entry, i) => (entry ? [{ ...entry, ...hunksOf(sections[i] ?? '') }] : []))
}
