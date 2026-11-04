import type { ConvEvent, PullRequest, PullSnapshot, ThreadRecord } from './types'

const GRAPHITE_PRS = 'https://app.graphite.com/github/pr'

/** Where a repo's PRs get reviewed, which decides where links and commands lead. */
export type Provider = 'graphite' | 'github'
export type ProviderMode = 'auto' | Provider

export const PROVIDER_LABELS: Record<Provider, string> = { graphite: 'Graphite', github: 'GitHub' }

/** What the viewer chose, otherwise whatever the repo looks like it uses. */
export function resolveProvider(mode: ProviderMode, graphiteDetected: boolean): Provider {
  if (mode !== 'auto') return mode
  return graphiteDetected ? 'graphite' : 'github'
}

const graphitePrUrl = (pr: Pick<PullRequest, 'repo' | 'number'>) => `${GRAPHITE_PRS}/${pr.repo}/${pr.number}`

/** The PR's page, where the viewer reviews. */
export function prWebUrl(pr: Pick<PullRequest, 'repo' | 'number' | 'url'>, provider: Provider): string {
  return provider === 'graphite' ? graphitePrUrl(pr) : pr.url
}

/** Graphite's links spell the title out, keeping parentheses and turning the rest into dashes. */
const graphiteSlug = (title: string) => title.replace(/[^\w()-]+/g, '-').replace(/^-+|-+$/g, '')

export interface ThreadLink {
  thread: Pick<ThreadRecord, 'kind' | 'url'>
  pr: Pick<PullRequest, 'repo' | 'number' | 'title'>
  /** The thread's first comment, which is what a code thread links to. */
  commentId?: string
  provider: Provider
}

const graphiteCommentUrl = (pr: ThreadLink['pr'], commentId: string) =>
  `${graphitePrUrl(pr)}/${graphiteSlug(pr.title)}#comment-${commentId}`

/** Only code threads have their own place on Graphite. The rest open the PR there. */
export function threadWebUrl({ thread, pr, commentId, provider }: ThreadLink): string {
  if (provider !== 'graphite') return thread.url
  if (thread.kind !== 'code' || !commentId) return graphitePrUrl(pr)
  return graphiteCommentUrl(pr, commentId)
}

/** Comments have their own place on Graphite, wherever they are. The rest open the PR there. */
export function messageWebUrl(
  event: Pick<ConvEvent, 'id' | 'kind' | 'url'>,
  pr: ThreadLink['pr'] & Pick<PullRequest, 'url'>,
  provider: Provider,
): string {
  if (provider !== 'graphite') return event.url ?? pr.url
  return event.kind === 'comment' ? graphiteCommentUrl(pr, event.id) : graphitePrUrl(pr)
}

export function firstCommentId({ events }: Pick<PullSnapshot, 'events'>, threadKey: string): string | undefined {
  return events.find(e => e.kind === 'comment' && e.threadKey === threadKey)?.id
}

/** PR authors choose branch names, and they can contain `;`, `$` and backticks. */
const shellQuote = (text: string) => /^[\w./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`

/** What gets this PR's branch locally. A fork's branch isn't on origin, so `gt` can't reach it. */
export function checkoutCommand(pr: Pick<PullRequest, 'number' | 'headRef' | 'isCrossRepository'>, provider: Provider): string {
  return provider === 'graphite' && !pr.isCrossRepository ? `gt get ${shellQuote(pr.headRef)}` : `gh pr checkout ${pr.number}`
}
