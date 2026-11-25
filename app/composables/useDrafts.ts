import { placeholderEdit } from '@core/compose/attachments'
import type { ReplyHow } from '@core/compose/reply'
import {
  holdDraft,
  isNewComment,
  newCommentDraft,
  newDraft,
  pendingAfterPush,
  queueForPush,
  reconcileInterrupted,
  type Draft,
  type NewCommentDraft,
  type PushPrompt,
} from '@core/drafts/drafts'
import { sendDraft } from '@core/drafts/runner'
import type { ThreadView } from '@core/domain/threadView'
import type { CommentPlace, PullRequest, ReviewVerdict } from '@core/domain/types'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { services, useWorkspace, whenReady } from './useWorkspace'

const AUTO_SEND_SETTING = 'autoSendAfterPush'
const SAVE_DELAY_MS = 400

const drafts = shallowRef(new Map<string, Draft>())
const autoSend = ref(false)
const sendingPrs = ref<Record<string, boolean>>({})
/** A new object each time, so the same count failing twice still counts. */
const failedPromptSend = ref<{ count: number } | null>(null)
const dismissing = new Set<string>()

const nowIso = () => new Date().toISOString()

/** What the Drafts folder lists: drafts with text, newest first. */
const writtenDrafts = computed(() =>
  [...drafts.value.values()].filter(draft => draft.body.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
)

/** The same, by stack and PR, while the folder is grouped. */
const draftTree = computed(() => {
  const { folderViews, stackOf } = useWorkspace()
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
const pendingText = new Map<string, { prKey: string; body: string }>()

/**
 * Writes what's been typed. An emptied editor deletes a plain draft, but not a review being
 * written, nor a new comment, whose box would go with it.
 */
async function flushText(threadKey: string) {
  clearTimeout(timers.get(threadKey))
  timers.delete(threadKey)
  const pending = pendingText.get(threadKey)
  if (!pending) return
  pendingText.delete(threadKey)

  const existing = drafts.value.get(threadKey)
  const keep =
    existing && (existing.resolveOnSend || existing.review || existing.anchor || existing.status === 'queued')
  if (!pending.body.trim() && !keep) {
    if (existing) await remove(threadKey)
    return
  }
  const base = existing ?? newDraft(threadKey, pending.prKey, nowIso())
  if (base.body === pending.body) return
  await persist({ ...base, body: pending.body, updatedAt: nowIso() })
}

/** Autosaves as you type, so a draft survives a crash or a restart. */
function scheduleText(threadKey: string, prKey: string, body: string) {
  pendingText.set(threadKey, { prKey, body })
  clearTimeout(timers.get(threadKey))
  timers.set(
    threadKey,
    setTimeout(() => void flushText(threadKey), SAVE_DELAY_MS),
  )
}

function updateText(view: ThreadView, body: string) {
  scheduleText(view.thread.key, view.pr.key, body)
}

/** Finishes an upload whose editor has gone, such as after moving to another thread. */
async function replaceInDraft(view: ThreadView, placeholder: string, insert: string) {
  const key = view.thread.key
  await flushText(key)
  const body = drafts.value.get(key)?.body
  const edit = body === undefined ? null : placeholderEdit(body, placeholder, insert)
  if (body === undefined || !edit) return
  updateText(view, body.slice(0, edit.from) + edit.insert + body.slice(edit.to))
  await flushText(key)
}

async function ensureDraft(view: ThreadView): Promise<Draft> {
  await flushText(view.thread.key)
  return drafts.value.get(view.thread.key) ?? newDraft(view.thread.key, view.pr.key, nowIso())
}

/** Sends now. Failure stays on the draft, so nothing is lost silently. */
async function send(draft: Draft, how: ReplyHow = 'comment'): Promise<boolean> {
  const { host, engine } = services()
  const { linkReply, snapshots } = useWorkspace()
  const result = await sendDraft(
    draft,
    snapshots.value.get(draft.prKey),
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
  if (draft) scheduleText(threadKey, draft.prKey, body)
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

async function setAutoSend(value: boolean) {
  autoSend.value = value
  await services().store.setSetting(AUTO_SEND_SETTING, value)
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

whenReady(async () => {
  const { store } = services()
  const list = await store.listDrafts()
  drafts.value = new Map(list.map(d => [d.threadKey, d]))
  autoSend.value = (await store.getSetting<boolean>(AUTO_SEND_SETTING)) ?? false
  for (const draft of list) {
    if (draft.status === 'sending') void recoverInterrupted(draft)
  }
})

// Restacks wait for the person even with auto-send on: the fix may not be in yet.
watch(prompts, list => {
  if (!autoSend.value) return
  for (const prompt of list) {
    if (!prompt.looksLikeRestack) void sendPrompt(prompt)
  }
})

export function useDrafts() {
  return {
    drafts,
    writtenDrafts,
    draftTree,
    prompts,
    autoSend,
    sendingPrs,
    failedPromptSend,
    updateText,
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
    setAutoSend,
  }
}
