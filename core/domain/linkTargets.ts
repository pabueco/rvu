import type { LineSpan } from './codeLocation'
import type { ConvEvent } from './types'

export interface PrReference {
  repo: string
  number: number
}

const PR_REFERENCES = [
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/,
  /^https?:\/\/app\.graphite\.(?:com|dev)\/github\/pr\/([\w.-]+\/[\w.-]+)\/(\d+)/,
  /^([\w.-]+\/[\w.-]+)#(\d+)$/,
]

/** A GitHub or Graphite link to a PR, or "owner/name#123". */
export function parsePrReference(text: string): PrReference | null {
  const trimmed = text.trim()
  for (const pattern of PR_REFERENCES) {
    const match = trimmed.match(pattern)
    if (match) return { repo: match[1]!, number: Number(match[2]) }
  }
  return null
}

export type CodeTarget = { kind: 'code'; repo: string; sha: string; path: string; lines: LineSpan }

/** What a link in a PR's text points at. */
export type LinkTarget =
  | ({ kind: 'pr' } & PrReference)
  /** `anchor` is spelled as in a comment's own url, such as `issuecomment-1` or `discussion_r1`. */
  | ({ kind: 'comment'; anchor: string } & PrReference)
  | { kind: 'commit'; repo: string; sha: string }
  | CodeTarget

const COMMIT_LINK =
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull\/\d+\/commits|commit)\/([\da-f]{7,40})\b/

/** Only with a full SHA, as a branch's lines may have moved since, and its name can't be told from the path. */
const CODE_LINK =
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/blob\/([\da-f]{40})\/([^?#]+)(?:\?[^#]*)?#L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$/

/** A PR's files page shortens a review comment's anchor to `#r1`. */
const COMMENT_ANCHOR = /^https?:\/\/(?:www\.)?github\.com\/.*#(?:(issuecomment-\d+)|(?:discussion_)?r(\d+))$/

function commitTarget(href: string): LinkTarget | null {
  const match = href.match(COMMIT_LINK)
  return match && { kind: 'commit', repo: match[1]!, sha: match[2]! }
}

function codeTarget(href: string): LinkTarget | null {
  const match = href.match(CODE_LINK)
  if (!match) return null

  const [, repo, sha, path, start, end] = match
  const lines = { start: Number(start), end: Number(end ?? start) }
  return { kind: 'code', repo: repo!, sha: sha!, path: decodeURIComponent(path!), lines }
}

function prTarget(href: string): LinkTarget | null {
  const pr = parsePrReference(href)
  if (!pr) return null

  const comment = href.match(COMMENT_ANCHOR)
  if (!comment) return { kind: 'pr', ...pr }
  return { kind: 'comment', ...pr, anchor: comment[1] ?? `discussion_r${comment[2]}` }
}

/** The PR, comment, commit or lines of code a link points at, or null for any other link. */
export function linkTarget(href: string): LinkTarget | null {
  return commitTarget(href) ?? codeTarget(href) ?? prTarget(href)
}

/** The comment with this anchor at the end of its url. */
export function commentAt(events: ConvEvent[], anchor: string): ConvEvent | null {
  return events.find(event => event.url?.endsWith(`#${anchor}`)) ?? null
}
