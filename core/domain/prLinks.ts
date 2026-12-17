import type { ConvEvent, MessageRemote, PullRequest, PullSnapshot, ThreadRecord } from './types'

const GRAPHITE_PRS = 'https://app.graphite.com/github/pr'

/** Where a repo's PRs get reviewed, which decides where links and commands lead. */
export type Provider = 'graphite' | 'github'
export type ProviderMode = 'auto' | Provider

export const PROVIDER_LABELS: Record<Provider, string> = { graphite: 'Graphite', github: 'GitHub' }
export const PROVIDER_MODE_LABELS: Record<ProviderMode, string> = { auto: 'Auto', ...PROVIDER_LABELS }

/** Which provider a repo uses, and whether that was detected or chosen. */
export function providerNote(provider: Provider, mode: ProviderMode): string {
  return `${PROVIDER_LABELS[provider]}, ${mode === 'auto' ? 'detected' : 'set by hand'}`
}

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

/** A file in the PR's diff on GitHub, which anchors it by its path's SHA-256. */
export async function githubFileUrl(prUrl: string, path: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path))
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
  return `${prUrl}/files#diff-${hex}`
}

/** Graphite's links spell the title out, keeping parentheses and turning the rest into dashes. */
const graphiteSlug = (title: string) => title.replace(/[^\w()-]+/g, '-').replace(/^-+|-+$/g, '')

export interface ThreadLink {
  thread: Pick<ThreadRecord, 'kind' | 'url' | 'remoteId'>
  pr: Pick<PullRequest, 'repo' | 'number' | 'title'>
  /** The thread's first comment, which is what a code thread links to. */
  commentId?: string
  provider: Provider
}

/** Graphite has its own anchor for each kind of message. A description is just the PR. */
const GRAPHITE_ANCHORS: Partial<Record<MessageRemote['kind'], string>> = {
  review_comment: 'comment',
  issue_comment: 'discussion',
  review: 'review',
}

function graphiteMessageUrl(pr: ThreadLink['pr'], kind: MessageRemote['kind'], id: string): string {
  const anchor = GRAPHITE_ANCHORS[kind]
  return anchor ? `${graphitePrUrl(pr)}/${graphiteSlug(pr.title)}#${anchor}-${id}` : graphitePrUrl(pr)
}

/** Code threads and reviews have their own place on Graphite. The rest open the PR there. */
export function threadWebUrl({ thread, pr, commentId, provider }: ThreadLink): string {
  if (provider !== 'graphite') return thread.url
  if (thread.kind === 'code' && commentId) return graphiteMessageUrl(pr, 'review_comment', commentId)
  if (thread.kind === 'review_summary' && thread.remoteId) return graphiteMessageUrl(pr, 'review', thread.remoteId)
  return graphitePrUrl(pr)
}

export function messageWebUrl(
  event: Pick<ConvEvent, 'url'> & { remote?: Pick<MessageRemote, 'kind' | 'id'> },
  pr: ThreadLink['pr'] & Pick<PullRequest, 'url'>,
  provider: Provider,
): string {
  if (provider !== 'graphite') return event.url ?? pr.url
  return event.remote ? graphiteMessageUrl(pr, event.remote.kind, event.remote.id) : graphitePrUrl(pr)
}

export function firstCommentId({ events }: Pick<PullSnapshot, 'events'>, threadKey: string): string | undefined {
  return events.find(e => e.kind === 'comment' && e.threadKey === threadKey)?.id
}

/** PR authors choose branch names, and they can contain `;`, `$` and backticks. */
export const shellQuote = (text: string) => (/^[\w./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`)

/**
 * What gets this PR's branch locally, in a new worktree at `worktree` when there's one. A fork's
 * branch isn't on origin, so `gt` can't reach it, and it would take a name like `-f` for an option.
 */
export function checkoutCommand(
  pr: Pick<PullRequest, 'number' | 'headRef' | 'isCrossRepository'>,
  provider: Provider,
  worktree?: string,
): string {
  const folder = worktree && shellQuote(worktree)

  if (provider === 'graphite' && !pr.isCrossRepository && !pr.headRef.startsWith('-')) {
    const get = `gt get ${shellQuote(pr.headRef)}`
    return folder ? `git worktree add --detach ${folder} && cd ${folder} && ${get}` : get
  }

  const checkout = `gh pr checkout ${pr.number}`
  return folder ? `${checkout} --worktree ${folder}` : checkout
}

/** Switches to the PR's branch once it's here. `gh pr checkout` names a fork's branch after its head too. */
export function localCheckoutCommand(
  pr: Pick<PullRequest, 'headRef' | 'isCrossRepository'>,
  provider: Provider,
): string {
  const branch = shellQuote(pr.headRef)
  return provider === 'graphite' && !pr.isCrossRepository ? `gt co ${branch}` : `git switch ${branch}`
}
