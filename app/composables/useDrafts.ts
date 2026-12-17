import { replacePlaceholder } from '@core/compose/attachments'
import type { ReplyHow } from '@core/compose/reply'
import {
  draftStatusByThread,
  draftThreadKey,
  editKey,
  holdDraft,
  isEdit,
  isEditStale,
  isNewComment,
  isWorthKeeping,
  newCommentDraft,
  newDraft,
  newEditDraft,
  pendingAfterPush,
  planSend,
  queueForPush,
  rebaseEdit,
  reconcileInterrupted,
  type Draft,
  type EditTarget,
  type NewCommentDraft,
  type PushPrompt,
} from '@core/drafts/drafts'
import { sendDraft } from '@core/drafts/runner'
import { withSentDraft } from '@core/drafts/standIns'
import type { ThreadView } from '@core/domain/threadView'
import type { CommentPlace, PullRequest, PullSnapshot, ReviewVerdict } from '@core/domain/types'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { renderLocally } from '~/lib/localMarkdown'
import { nowIso, SAVE_DELAY_MS } from '~/lib/time'
import { autoSendPreference } from './preferences/settings'
import { usePreferences } from './usePreferences'
import { useFiles } from './useFiles'
import { requestAppend } from './useThreadNavigation'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'
import { sendChange, type Change, type ChangeResult } from './workspace/unconfirmed'

const drafts = shallowRef(new Map<string, Draft>())
const { autoSend, folderViews } = usePreferences()
/** A new object each time, so the same count failing twice still counts. */
const failedPromptSend = ref<{ count: number } | null>(null)
const dismissing = new Set<string>()
// While a prompt's drafts start one by one, the prompt with the rest shows again. Auto-send would take it, and
// the first run would then count the drafts the second one started as not sent.
const startingPrompts = new Set<string>()

/** What the Drafts folder lists: drafts with text, and edits even emptied, newest first. */
const writtenDrafts = computed(() =>
  [...drafts.value.values()]
    .filter(draft => draft.body.trim() || draft.edit)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
)

/** What each thread's draft signals show. */
const draftStatuses = computed(() => draftStatusByThread(drafts.value.values()))

/** The same, by stack and PR, while the folder is grouped. */
const draftTree = computed(() => {
  const { stackOf } = useWorkspace()
  return folderViews.value.drafts === 'grouped'
    ? groupByStackAndPr(writtenDrafts.value, draft => draft.prKey, stackOf.value)
    : null
})

function apply(draft: Draft | null, threadKey: string) {
  const next = new Map(drafts.value)
  if (draft) next.set(threadKey, draft)
  else next.delete(threadKey)
  drafts.value = next
}

async function persist(draft: Draft) {
  apply(draft, draft.threadKey)
  await services().store.saveDraft(draft)
}

async function remove(threadKey: string) {
  apply(null, threadKey)
  await services().store.deleteDraft(threadKey)
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** What's been typed, and the draft it starts if there isn't one yet. */
const pendingText = new Map<string, { body: string; start: () => Draft }>()

/** Writes what's been typed, or removes a draft it leaves with nothing in it. A draft being sent stays as it is. */
async function flushText(threadKey: string) {
  clearTimeout(timers.get(threadKey))
  timers.delete(threadKey)
  const pending = pendingText.get(threadKey)
  if (!pending) return
  pendingText.delete(threadKey)

  const existing = drafts.value.get(threadKey)
  if (existing?.status === 'sending') return
  const next = { ...(existing ?? pending.start()), body: pending.body }
  if (!isWorthKeeping(next)) {
    if (existing) await remove(threadKey)
    return
  }
  if (existing?.body === pending.body) return
  await persist({ ...next, updatedAt: nowIso() })
}

/** Autosaves as you type, so a draft survives a crash or a restart. */
function scheduleText(threadKey: string, body: string, start: () => Draft) {
  pendingText.set(threadKey, { body, start })
  clearTimeout(timers.get(threadKey))
  timers.set(
    threadKey,
    setTimeout(() => void flushText(threadKey), SAVE_DELAY_MS),
  )
}

function updateText(view: ThreadView, body: string) {
  scheduleText(view.thread.key, body, () => newDraft(view.thread.key, view.pr.key, nowIso()))
}

function updateEditText(prKey: string, edit: EditTarget, body: string) {
  scheduleText(editKey(prKey, edit.messageId), body, () => newEditDraft(prKey, edit, nowIso()))
}

/** Finishes an upload whose editor has gone, such as after moving to another thread. */
async function replaceInDraft(key: string, placeholder: string, insert: string) {
  await flushText(key)
  const draft = drafts.value.get(key)
  const body = draft && replacePlaceholder(draft.body, placeholder, insert)
  if (!draft || body == null) return
  scheduleText(key, body, () => draft)
  await flushText(key)
}

/** Goes after the draft's text. The draft is written straight away, as no editor holds it. */
async function addToReplyDraft(view: ThreadView, text: string) {
  const key = view.thread.key
  await flushText(key)

  const existing = drafts.value.get(key)?.body.trimEnd() ?? ''
  updateText(view, existing ? `${existing}\n\n${text}` : text)
  await flushText(key)
}

/**
 * After the reply's text: through the thread's open box when there is one, else into its draft. One that waits for the
 * next push is held first, so the text doesn't go out before the viewer saw it there.
 */
async function appendToReply(view: ThreadView, text: string) {
  if (drafts.value.get(view.thread.key)?.status === 'queued') await unqueueThreadDraft(view)
  if (!(await requestAppend(view.thread.key, text))) await addToReplyDraft(view, text)
}

async function ensureDraft(view: ThreadView): Promise<Draft> {
  await flushText(view.thread.key)
  return drafts.value.get(view.thread.key) ?? newDraft(view.thread.key, view.pr.key, nowIso())
}

interface SendOptions {
  /** No toast of its own, as the caller sums up. */
  quiet?: boolean
  /** An edit replaces a change made on GitHub meanwhile, as saving from its editor does. */
  overwrite?: boolean
}

type Started = { settled: Promise<ChangeResult> } | null

/**
 * Shows the draft as sent at once and sends it in turn. Null when it can't go as it is (the
 * reason is on the draft), or when it's already on its way.
 */
async function send(draft: Draft, how: ReplyHow = 'comment', options: SendOptions = {}): Promise<Started> {
  // A second Cmd+Enter, or Retry on an older failure, while it's already on its way.
  if (drafts.value.get(draft.threadKey)?.status === 'sending') return null
  return startSending(draft, how, options)
}

/** Like `send`, also for a draft that's `sending` already, as one cut off by the app closing is. */
async function startSending(draft: Draft, how: ReplyHow, options: SendOptions): Promise<Started> {
  const onScreen = useWorkspace().snapshots.value.get(draft.prKey)
  const ready = rebasedIfOverwriting(draft, onScreen, options.overwrite)
  const plan = planSend(ready, onScreen, how)
  if (!plan.ok) {
    await persist({ ...ready, status: 'failed', error: plan.error, updatedAt: nowIso() })
    return null
  }

  // Saved before its turn comes, so crash recovery finds it even while it waits.
  const sending: Draft = {
    ...ready,
    status: 'sending',
    sendingAt: ready.sendingAt ?? nowIso(),
    error: null,
    updatedAt: nowIso(),
  }
  await persist(sending)

  const change = sentDraftChange(sending, how, renderLocally(plan.target?.body ?? ''), options)
  const settled = sendChange(change, { quiet: options.quiet }).then(async result => {
    if (!result.ok) await failIfUntouched(sending, result.error)
    return result
  })
  return { settled }
}

/**
 * `sendDraft` keeps its own failures on the draft. One before it got that far would leave the draft locked.
 * Only this send's own draft is failed: sending again meanwhile saved a new one, which mustn't take this error.
 */
async function failIfUntouched(sending: Draft, error: string) {
  if (drafts.value.get(sending.threadKey) !== sending) return
  await persist({ ...sending, status: 'failed', error, updatedAt: nowIso() })
}

function sentDraftChange(draft: Draft, how: ReplyHow, bodyHtml: string, options: SendOptions): Change {
  const viewer = useWorkspace().viewer.value
  const at = nowIso()

  return {
    prKey: draft.prKey,
    apply: s => (viewer ? withSentDraft(s, { draft, how, viewer, at, bodyHtml }) : s),
    send: confirmed => sendInTurn(draft.threadKey, confirmed, how, options.overwrite),
    failureTitle: message => `Couldn’t send your ${nounOf(draft)}: ${message}`,
    retry: () => void retrySend(draft.threadKey, how, options.overwrite),
    open: { label: 'Open', onClick: () => void openDraft(draft) },
  }
}

/** What was typed just before Retry goes out too. */
async function retrySend(key: string, how: ReplyHow, overwrite?: boolean) {
  await flushText(key)
  const draft = drafts.value.get(key)
  if (draft) await send(draft, how, { overwrite })
}

function nounOf(draft: Draft) {
  if (draft.edit) return 'edit'
  if (draft.anchor) return 'comment'
  if (draft.review) return 'review'
  return 'reply'
}

/** The draft as it is by its turn, against GitHub's copy as it is then, so it never goes to a stand-in. */
async function sendInTurn(key: string, confirmed: PullSnapshot | undefined, how: ReplyHow, overwrite?: boolean) {
  const current = drafts.value.get(key)
  if (!current) return

  // An edit is checked against GitHub as it is now, since saving it replaces what's there.
  const snapshot = isEdit(current)
    ? ((await services()
        .engine.refresh(current.prKey)
        .catch(() => null)) ?? confirmed)
    : confirmed

  const { host } = services()
  const { linkReply } = useWorkspace()
  const result = await sendDraft(
    rebasedIfOverwriting(current, snapshot, overwrite),
    snapshot,
    { host, saveDraft: persist, removeDraft: remove, linkReply, now: nowIso },
    how,
  )
  if (!result.ok) throw new Error(result.draft.error ?? undefined)
}

/** With `overwrite`, a stale edit takes the message as it is now as its starting point. */
function rebasedIfOverwriting(draft: Draft, snapshot: PullSnapshot | undefined, overwrite?: boolean): Draft {
  return overwrite && isEdit(draft) && isEditStale(draft, snapshot) ? rebaseEdit(draft, snapshot, nowIso()) : draft
}

/** With `review`, a code-thread reply goes into the viewer's pending review instead. */
async function sendThreadDraft(view: ThreadView, how: ReplyHow = 'comment'): Promise<Started> {
  return send(await ensureDraft(view), how)
}

/**
 * Saved at once, so the box it shows in is there after a restart. `commit` is the head the place was read at,
 * which, when it's older than the PR's, the comment goes out against.
 */
async function startNewComment(
  pr: PullRequest,
  path: string,
  place: CommentPlace,
  body = '',
  commit = pr.headOid,
): Promise<string> {
  const draft = { ...newCommentDraft(pr.key, crypto.randomUUID(), { path, place, commit }, nowIso()), body }
  await persist(draft)
  return draft.threadKey
}

function updateNewComment(threadKey: string, body: string) {
  const draft = drafts.value.get(threadKey)
  if (draft) scheduleText(threadKey, body, () => draft)
}

/**
 * Saves an edit from its editor, where the person can see the message: unlike the draft card,
 * this replaces a change made on GitHub meanwhile. True as soon as it's on its way, or when
 * there's nothing left to save.
 */
async function saveEdit(key: string): Promise<boolean> {
  await flushText(key)
  const draft = drafts.value.get(key)
  if (!draft || !isEdit(draft)) return true
  return (await send(draft, 'comment', { overwrite: true })) !== null
}

async function sendNewComment(threadKey: string, how: ReplyHow = 'comment'): Promise<Started> {
  await flushText(threadKey)
  const draft = drafts.value.get(threadKey)
  return draft ? send(draft, how) : null
}

/** Oldest first, as they were started. One being sent shows as its stand-in thread instead. */
function newCommentsOn(prKey: string, path: string): NewCommentDraft[] {
  return [...drafts.value.values()]
    .filter(isNewComment)
    .filter(draft => draft.prKey === prKey && draft.anchor.path === path && draft.status !== 'sending')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

async function queueThreadDraft(view: ThreadView) {
  const draft = await ensureDraft(view)
  await persist(queueForPush(draft, view.pr, nowIso()))
}

async function unqueueThreadDraft(view: ThreadView) {
  const draft = await ensureDraft(view)
  await persist(holdDraft(draft, nowIso()))
}

/**
 * Like `setReview`: turning it off on a draft with nothing else in it leaves no draft. A draft
 * being sent stays as it is, as that's what goes out.
 */
async function setResolveOnSend(view: ThreadView, resolveOnSend: boolean) {
  const draft = await ensureDraft(view)
  if (draft.status === 'sending') return
  if (!resolveOnSend && !draft.body.trim() && !draft.review && draft.status !== 'queued') return remove(view.thread.key)
  await persist({ ...draft, resolveOnSend, updatedAt: nowIso() })
}

/** Null writes a plain comment again. A draft being sent stays as it is, as that's what goes out. */
async function setReview(view: ThreadView, review: ReviewVerdict | null) {
  const draft = await ensureDraft(view)
  if (draft.status === 'sending' || draft.review === review) return
  if (!review && !draft.body.trim() && !draft.resolveOnSend && draft.status !== 'queued') return remove(view.thread.key)
  await persist({ ...draft, review, updatedAt: nowIso() })
}

/** A draft being sent stays: it shows in its thread already and goes out in its turn. */
async function discard(threadKey: string) {
  if (drafts.value.get(threadKey)?.status === 'sending') return
  clearTimeout(timers.get(threadKey))
  timers.delete(threadKey)
  pendingText.delete(threadKey)
  await remove(threadKey)
}

/**
 * A reply opens in its thread, an edit at its message, and a new comment in its file's diff.
 * Needs no setup, so a toast can call it.
 */
async function openDraft(draft: Draft) {
  if (draft.anchor) return useFiles().reveal(draft.prKey, draft.anchor.path, draft.threadKey)
  const { findThread, openThread } = useWorkspace()
  const view = findThread(draftThreadKey(draft))
  if (view) await openThread(view, draft.edit?.messageId)
}

const prompts = computed<PushPrompt[]>(() => {
  const { snapshots } = useWorkspace()
  return pendingAfterPush(drafts.value.values(), snapshots.value)
})

/** Posts a PR's queued drafts, each shown at once, and counts the ones that fail. */
async function sendPrompt(prompt: PushPrompt) {
  if (startingPrompts.has(prompt.prKey)) return
  startingPrompts.add(prompt.prKey)
  // Started one after another, so they go out oldest first.
  const started: Started[] = []
  try {
    for (const draft of prompt.drafts) started.push(await send(draft, 'comment', { quiet: true }))
  } finally {
    startingPrompts.delete(prompt.prKey)
  }

  // One that couldn't start counts as failed, with the reason on its draft.
  const results = await Promise.all(started.map(start => start?.settled ?? Promise.resolve(null)))
  const failed = results.filter(result => !result?.ok).length
  // A failed draft leaves the prompt, which would otherwise look like it was sent.
  if (failed) failedPromptSend.value = { count: failed }
}

/** "Not now": they stay queued, for the push after this one. */
async function dismissPrompt(prompt: PushPrompt) {
  if (dismissing.has(prompt.prKey)) return
  dismissing.add(prompt.prKey)
  try {
    for (const draft of prompt.drafts) await persist(queueForPush(draft, prompt.pr, nowIso()))
  } finally {
    dismissing.delete(prompt.prKey)
  }
}

/** A draft left in `sending` means the app died partway. See what really happened. */
async function recoverInterrupted(draft: Draft) {
  const { engine } = services()
  const { viewer } = useWorkspace()
  const snapshot = await engine.refresh(draft.prKey).catch(() => null)
  if (!snapshot) {
    await persist({
      ...draft,
      status: 'failed',
      error:
        'The app closed while sending this, and GitHub can’t be reached to check. Look on GitHub before sending again.',
    })
    return
  }
  // An edit says by itself whether it went through, and saving it again is harmless.
  if (isEdit(draft)) {
    await startSending(draft, 'comment', { quiet: true })
    return
  }
  const result = reconcileInterrupted(draft, snapshot, viewer.value!)
  if (result.kind === 'posted') {
    // The comment made it. Finish what's left, which can't repeat the post.
    await startSending({ ...draft, postedAt: result.at }, 'comment', { quiet: true })
    return
  }
  await persist({
    ...draft,
    status: 'failed',
    error: 'The app closed while sending this, and it doesn’t look like it was posted. Check, then send again.',
  })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(async () => {
    // Restacks wait for the person even with auto-send on: the fix may not be in yet.
    watch(prompts, list => {
      if (!autoSend.value) return
      for (const prompt of list) {
        if (!prompt.looksLikeRestack) void sendPrompt(prompt)
      }
    })

    const { store } = services()
    const list = await store.listDrafts()
    drafts.value = new Map(list.map(d => [d.threadKey, d]))
    await autoSendPreference.load()
    for (const draft of list) {
      if (draft.status === 'sending') void recoverInterrupted(draft)
    }
  })
}

export function useDrafts() {
  init()
  return {
    drafts,
    writtenDrafts,
    draftTree,
    draftStatuses,
    prompts,
    failedPromptSend,
    updateText,
    updateEditText,
    saveEdit,
    flushText,
    replaceInDraft,
    appendToReply,
    sendThreadDraft,
    startNewComment,
    updateNewComment,
    sendNewComment,
    newCommentsOn,
    queueThreadDraft,
    unqueueThreadDraft,
    setResolveOnSend,
    setReview,
    discard,
    openDraft,
    send,
    sendPrompt,
    dismissPrompt,
  }
}
