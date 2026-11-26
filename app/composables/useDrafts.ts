import { placeholderEdit } from '@core/compose/attachments'
import type { ReplyHow } from '@core/compose/reply'
import {
  draftStatusByThread,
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
  queueForPush,
  rebaseEdit,
  reconcileInterrupted,
  type Draft,
  type EditTarget,
  type NewCommentDraft,
  type PushPrompt,
} from '@core/drafts/drafts'
import { sendDraft } from '@core/drafts/runner'
import type { ThreadView } from '@core/domain/threadView'
import type { CommentPlace, PullRequest, PullSnapshot, ReviewVerdict } from '@core/domain/types'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { nowIso, SAVE_DELAY_MS } from '~/lib/time'
import { autoSendPreference } from './preferences/settings'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const drafts = shallowRef(new Map<string, Draft>())
const { autoSend, folderViews } = usePreferences()
const sendingPrs = ref<Record<string, boolean>>({})
/** A new object each time, so the same count failing twice still counts. */
const failedPromptSend = ref<{ count: number } | null>(null)
const dismissing = new Set<string>()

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

/** Writes what's been typed, or removes a draft it leaves with nothing in it. */
async function flushText(threadKey: string) {
  clearTimeout(timers.get(threadKey))
  timers.delete(threadKey)
  const pending = pendingText.get(threadKey)
  if (!pending) return
  pendingText.delete(threadKey)

  const existing = drafts.value.get(threadKey)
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
  const edit = draft && placeholderEdit(draft.body, placeholder, insert)
  if (!draft || !edit) return
  scheduleText(key, draft.body.slice(0, edit.from) + edit.insert + draft.body.slice(edit.to), () => draft)
  await flushText(key)
}

async function ensureDraft(view: ThreadView): Promise<Draft> {
  await flushText(view.thread.key)
  return drafts.value.get(view.thread.key) ?? newDraft(view.thread.key, view.pr.key, nowIso())
}

/** An edit is checked against GitHub as it is now, since saving it replaces what's there. */
async function snapshotFor(draft: Draft) {
  const fresh = isEdit(draft)
    ? await services()
        .engine.refresh(draft.prKey)
        .catch(() => null)
    : null
  return fresh ?? useWorkspace().snapshots.value.get(draft.prKey)
}

/** Sends now. Failure stays on the draft, so nothing is lost silently. */
async function send(draft: Draft, how: ReplyHow = 'comment'): Promise<boolean> {
  return sendWith(draft, await snapshotFor(draft), how)
}

async function sendWith(draft: Draft, snapshot: PullSnapshot | undefined, how: ReplyHow = 'comment') {
  const { host, engine } = services()
  const { linkReply } = useWorkspace()
  const result = await sendDraft(
    draft,
    snapshot,
    {
      host,
      saveDraft: persist,
      removeDraft: remove,
      linkReply,
      now: nowIso,
    },
    how,
  )
  if (!result.ok) return false
  // A failed refresh only delays what the next poll will bring anyway.
  await engine.refresh(draft.prKey).catch(() => null)
  return true
}

/** With `review`, a code-thread reply goes into the viewer's pending review instead. */
async function sendThreadDraft(view: ThreadView, how: ReplyHow = 'comment'): Promise<boolean> {
  return send(await ensureDraft(view), how)
}

/** Saved at once, empty, so the box it shows in is there after a restart. */
async function startNewComment(pr: PullRequest, path: string, place: CommentPlace): Promise<string> {
  const draft = newCommentDraft(pr.key, crypto.randomUUID(), { path, place, commit: pr.headOid }, nowIso())
  await persist(draft)
  return draft.threadKey
}

function updateNewComment(threadKey: string, body: string) {
  const draft = drafts.value.get(threadKey)
  if (draft) scheduleText(threadKey, body, () => draft)
}

/**
 * Saves an edit from its editor, where the person can see the message: unlike the draft card,
 * this replaces a change made on GitHub meanwhile. True when there's nothing left to save.
 */
async function saveEdit(key: string): Promise<boolean> {
  await flushText(key)
  const draft = drafts.value.get(key)
  if (!draft || !isEdit(draft)) return true
  const snapshot = await snapshotFor(draft)
  return sendWith(isEditStale(draft, snapshot) ? rebaseEdit(draft, snapshot, nowIso()) : draft, snapshot)
}

async function sendNewComment(threadKey: string, how: ReplyHow = 'comment'): Promise<boolean> {
  await flushText(threadKey)
  const draft = drafts.value.get(threadKey)
  return draft ? send(draft, how) : false
}

/** Oldest first, as they were started. */
function newCommentsOn(prKey: string, path: string): NewCommentDraft[] {
  return [...drafts.value.values()]
    .filter(isNewComment)
    .filter(draft => draft.prKey === prKey && draft.anchor.path === path)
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

/** Like `setReview`: turning it off on a draft with nothing else in it leaves no draft. */
async function setResolveOnSend(view: ThreadView, resolveOnSend: boolean) {
  const draft = await ensureDraft(view)
  if (!resolveOnSend && !draft.body.trim() && !draft.review && draft.status !== 'queued') return remove(view.thread.key)
  await persist({ ...draft, resolveOnSend, updatedAt: nowIso() })
}

/** Null writes a plain comment again. */
async function setReview(view: ThreadView, review: ReviewVerdict | null) {
  const draft = await ensureDraft(view)
  if (draft.review === review) return
  if (!review && !draft.body.trim() && !draft.resolveOnSend && draft.status !== 'queued') return remove(view.thread.key)
  await persist({ ...draft, review, updatedAt: nowIso() })
}

async function discard(threadKey: string) {
  clearTimeout(timers.get(threadKey))
  timers.delete(threadKey)
  pendingText.delete(threadKey)
  await remove(threadKey)
}

const prompts = computed<PushPrompt[]>(() => {
  const { snapshots } = useWorkspace()
  return pendingAfterPush(drafts.value.values(), snapshots.value)
})

/** Posts a PR's queued drafts one at a time. Stops being "queued" as each one goes. */
async function sendPrompt(prompt: PushPrompt) {
  if (sendingPrs.value[prompt.prKey]) return
  sendingPrs.value[prompt.prKey] = true
  let failed = 0
  try {
    for (const draft of prompt.drafts) {
      if (!(await send(draft))) failed++
    }
  } finally {
    delete sendingPrs.value[prompt.prKey]
  }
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
    await sendWith(draft, snapshot)
    return
  }
  const result = reconcileInterrupted(draft, snapshot, viewer.value!)
  if (result.kind === 'posted') {
    // The comment made it. Finish what's left, which can't repeat the post.
    await send({ ...draft, postedAt: result.at })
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
    sendingPrs,
    failedPromptSend,
    updateText,
    updateEditText,
    saveEdit,
    flushText,
    replaceInDraft,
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
    send,
    sendPrompt,
    dismissPrompt,
  }
}
