import type { AttachmentFile } from '@core/compose/attachments'
import type { MentionableUser } from '@core/compose/editing'
import { overrideTime } from '@core/compose/reply'
import { latestActivityAt, MARKED_UNREAD, readThroughOf, type ThreadView } from '@core/domain/threadView'
import { withResolved } from '@core/domain/unconfirmed'
import { rememberUpload } from '~/lib/localMarkdown'
import { nowIso } from '~/lib/time'
import { services } from './services'
import { local, mentionables } from './state'
import { sendChange, type Change } from './unconfirmed'

const MENTIONS_MAX_AGE_MS = 24 * 60 * 60_000
const mentionsInFlight = new Set<string>()

async function setReadThrough(threadKey: string, readThrough: string) {
  const { store } = services()
  local.value = {
    ...local.value,
    readThrough: { ...local.value.readThrough, [threadKey]: readThrough },
  }
  await store.markRead(threadKey, readThrough)
}

// The host's clock, not ours, so a skewed clock can't hide a new message.
export const markRead = (view: ThreadView) => setReadThrough(view.thread.key, readThroughOf(view) ?? nowIso())

export const markUnread = (view: ThreadView) => setReadThrough(view.thread.key, MARKED_UNREAD)

function resolveChange(view: ThreadView, resolved: boolean): Change {
  const { remoteId } = view.thread
  if (!remoteId) throw new Error('This thread can’t be resolved.')

  return {
    prKey: view.pr.key,
    apply: s => withResolved(s, view.thread.key, resolved),
    send: async () => {
      await services().host.setThreadResolved(remoteId, resolved)
    },
    failureTitle: message => `Couldn’t ${resolved ? 'resolve' : 'reopen'} the thread: ${message}`,
  }
}

/** Shows at once. A failure puts the thread back and shows a toast. */
export function setResolved(view: ThreadView, resolved: boolean) {
  void sendChange(resolveChange(view, resolved))
}

/** Together, reported together: once all are settled, the failures are counted, with the first error. */
export async function resolveThreads(views: ThreadView[]): Promise<{ failed: number; error: string | null }> {
  const results = await Promise.all(views.map(view => sendChange(resolveChange(view, true), { quiet: true })))
  const errors = results.flatMap(result => (result.ok ? [] : [result.error]))
  return { failed: errors.length, error: errors[0] ?? null }
}

// Already settled for everyone, so done would add nothing. A description has no turns.
export const canMarkDone = (view: ThreadView) =>
  !view.thread.isResolved && view.thread.kind !== 'description' && view.state !== 'pending'

export async function markDone(view: ThreadView) {
  const { store } = services()
  if (!canMarkDone(view)) return
  const override = {
    state: 'done' as const,
    at: overrideTime(nowIso(), latestActivityAt(view)),
  }
  local.value = { ...local.value, overrides: { ...local.value.overrides, [view.thread.key]: override } }
  await store.setOverride(view.thread.key, override)
}

export async function clearOverride(view: ThreadView) {
  const { store } = services()
  const overrides = { ...local.value.overrides }
  delete overrides[view.thread.key]
  local.value = { ...local.value, overrides }
  await store.setOverride(view.thread.key, null)
}

/** Applies a local link for a reply GitHub can't connect to its thread. */
export async function linkReply(threadKey: string, at: string) {
  const { store } = services()
  local.value = { ...local.value, sentReplies: { ...local.value.sentReplies, [threadKey]: at } }
  await store.addSentLink(threadKey, at)
}

/** Mentionable users per repo: from the cache at once, refreshed daily behind it. */
export async function loadMentionables(repo: string) {
  const { host, store } = services()
  if (mentionsInFlight.has(repo)) return
  mentionsInFlight.add(repo)
  try {
    const key = `mentionable:${repo}`
    const cached = await store.getSetting<{ at: number; users: MentionableUser[] }>(key)
    if (cached) mentionables.value = { ...mentionables.value, [repo]: cached.users }
    if (cached && Date.now() - cached.at < MENTIONS_MAX_AGE_MS) return
    const users = await host.mentionableUsers(repo)
    mentionables.value = { ...mentionables.value, [repo]: users }
    await store.setSetting(key, { at: Date.now(), users })
  } catch {
    // Without the list, typing an @login by hand still works.
  } finally {
    mentionsInFlight.delete(repo)
  }
}

export const renderPreview = (repo: string, text: string) => services().host.renderMarkdown(repo, text)
export async function uploadAttachment(repo: string, file: AttachmentFile) {
  const url = await services().host.uploadAttachment(repo, file)

  rememberUpload(url, file)

  return url
}
