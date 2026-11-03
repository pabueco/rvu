import type { PullRequest, PullSnapshot, ThreadRecord } from './types'

const GRAPHITE_PRS = 'https://app.graphite.com/github/pr'

export type GraphiteMode = 'auto' | 'on' | 'off'

/** On or off if the viewer said so, otherwise whatever the repo looks like it uses. */
export function resolveGraphite(mode: GraphiteMode, detected: boolean): boolean {
  return mode === 'auto' ? detected : mode === 'on'
}

const graphitePrUrl = (pr: Pick<PullRequest, 'repo' | 'number'>) => `${GRAPHITE_PRS}/${pr.repo}/${pr.number}`

/** The PR's page, where the viewer reviews. */
export function prWebUrl(pr: Pick<PullRequest, 'repo' | 'number' | 'url'>, graphite: boolean): string {
  return graphite ? graphitePrUrl(pr) : pr.url
}

/** Graphite's links spell the title out, keeping parentheses and turning the rest into dashes. */
const graphiteSlug = (title: string) => title.replace(/[^\w()-]+/g, '-').replace(/^-+|-+$/g, '')

export interface ThreadLink {
  thread: Pick<ThreadRecord, 'kind' | 'url'>
  pr: Pick<PullRequest, 'repo' | 'number' | 'title'>
  /** The thread's first comment, which is what a code thread links to. */
  commentId?: string
  graphite: boolean
}

/** Only code threads have their own place on Graphite. The rest open the PR there. */
export function threadWebUrl({ thread, pr, commentId, graphite }: ThreadLink): string {
  if (!graphite) return thread.url
  const url = graphitePrUrl(pr)
  if (thread.kind !== 'code' || !commentId) return url
  return `${url}/${graphiteSlug(pr.title)}#comment-${commentId}`
}

export function firstCommentId({ events }: Pick<PullSnapshot, 'events'>, threadKey: string): string | undefined {
  return events.find(e => e.kind === 'comment' && e.threadKey === threadKey)?.id
}

/** PR authors choose branch names, and they can contain `;`, `$` and backticks. */
const shellQuote = (text: string) => /^[\w./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`

/** What gets this PR's branch locally. A fork's branch isn't on origin, so `gt` can't reach it. */
export function checkoutCommand(pr: Pick<PullRequest, 'number' | 'headRef' | 'isCrossRepository'>, graphite: boolean): string {
  return graphite && !pr.isCrossRepository ? `gt get ${shellQuote(pr.headRef)}` : `gh pr checkout ${pr.number}`
}
