import { lineSpan, type LineSpan } from '../domain/codeLocation'
import { previewOf } from '../domain/preview'
import type { ConvEvent, PullSnapshot } from '../domain/types'

/** An inline comment as the comment lists show it: where it is and the start of what it says. */
export interface FileComment {
  id: string
  threadKey: string
  path: string
  /** Null for a comment on the whole file, or one without a current line. */
  lines: LineSpan | null
  /** `previewOf` the body. */
  preview: string
  /** It answers a thread that was there before, rather than starting one. */
  reply: boolean
  outdated: boolean
  url: string
}

export interface FileComments {
  path: string
  comments: FileComment[]
}

/** The inline comments `isShown` picks, in the order they came. */
function fileComments(s: PullSnapshot, isShown: (event: ConvEvent) => boolean): FileComment[] {
  const isEarlierInThread = (other: ConvEvent, event: ConvEvent) =>
    other.kind === 'comment' && other.threadKey === event.threadKey && other.at < event.at

  return s.events.flatMap(event => {
    if (event.kind !== 'comment' || !isShown(event)) return []
    const thread = s.threads.find(t => t.key === event.threadKey)
    if (!thread?.path) return []

    return {
      id: event.id,
      threadKey: thread.key,
      path: thread.path,
      lines: lineSpan(thread.lineRange),
      preview: previewOf(event.body),
      reply: s.events.some(other => isEarlierInThread(other, event)),
      outdated: thread.isOutdated,
      url: event.url ?? thread.url,
    }
  })
}

/**
 * The inline comments the given reviews were submitted with. Several reviews, as the timeline
 * merges a person's text-less reviews into one line.
 */
export function reviewFileComments(s: PullSnapshot, reviewIds: readonly string[]): FileComment[] {
  const ids = new Set(reviewIds)
  return fileComments(s, event => event.reviewId !== undefined && ids.has(event.reviewId))
}

/** The viewer's comments in their pending review. */
export const pendingFileComments = (s: PullSnapshot): FileComment[] => fileComments(s, event => event.pending === true)

/** By file in path order. In a file, whole-file comments first, then by their first line. */
export function groupByFile(comments: readonly FileComment[]): FileComments[] {
  const byPath = new Map<string, FileComment[]>()
  for (const comment of comments) byPath.set(comment.path, [...(byPath.get(comment.path) ?? []), comment])

  const firstLine = (comment: FileComment) => comment.lines?.start ?? 0
  return [...byPath]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, inFile]) => ({ path, comments: inFile.sort((a, b) => firstLine(a) - firstLine(b)) }))
}
