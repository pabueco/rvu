import { uploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '../compose/attachments'
import { describe, expect, it, vi } from 'vitest'
import type { ConvEvent, NewCommentAnchor, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'
import { HostError } from '../sync/interfaces'
import {
  draftLocation,
  draftStatusByThread,
  draftThreadKey,
  editTargetOf,
  fillPlaceholders,
  findPosted,
  isEditStale,
  isWorthKeeping,
  rebaseEdit,
  newDescriptionTarget,
  newEditDraft,
  type EditDraft,
  type EditTarget,
  holdDraft,
  newCommentDraft,
  newDraft,
  pendingAfterPush,
  planSend,
  queueForPush,
  reconcileInterrupted,
  type Draft,
} from './drafts'
import { sendDraft, type SendDeps } from './runner'

const viewer: Viewer = { login: 'me', teams: [] }
const stats = { additions: 1, deletions: 2, changedFiles: 3 }

function pr(extra: Partial<PullRequest> = {}): PullRequest {
  return {
    key: 'o/r#1',
    nodeId: 'PR',
    repo: 'o/r',
    number: 1,
    title: '',
    url: 'https://github.com/o/r/pull/1',
    author: null,
    isDraft: false,
    isCrossRepository: false,
    baseRef: 'main',
    baseOid: 'base',
    headRef: 'x',
    headOid: 'head1',
    createdAt: '',
    updatedAt: 'u',
    assignees: [],
    labels: [],
    reviewRequests: [],
    status: 'open',
    merged: false,
    stats,
    signals: null,
    ...extra,
  }
}

function thread(extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    key: 'T',
    prKey: 'o/r#1',
    kind: 'code',
    remoteId: 'RT',
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: true, resolve: true, unresolve: false },
    url: '',
    ...extra,
  }
}

function snap(p = pr(), threads = [thread()], events: ConvEvent[] = []): PullSnapshot {
  return { pr: p, threads, events, detailUpdatedAt: p.updatedAt, pushActivity: [], pushActivityHead: null }
}

const draft = (extra: Partial<Draft> = {}): Draft => ({
  ...newDraft('T', 'o/r#1', '2026-01-01T00:00:00Z'),
  body: 'hello',
  ...extra,
})

const target: EditTarget = {
  messageId: 'c1',
  remote: { kind: 'issue_comment', id: 'IC1', can: { edit: true, delete: true, react: true } },
  threadKey: 'o/r#1:main',
  original: 'Old',
}

const editDraft = (extra: Partial<Omit<Draft, 'edit'>> = {}): EditDraft => ({
  ...newEditDraft('o/r#1', target, '2026-01-01T00:00:00Z'),
  ...extra,
})

describe('draftLocation', () => {
  it.each([
    [thread({ kind: 'main' }), 'main thread'],
    [thread({ kind: 'review_summary' }), 'review'],
    [thread({ path: 'src/forms/field.ts' }), 'field.ts'],
    [thread({ path: null }), 'thread'],
    [null, 'thread'],
  ])('names where it goes', (t, expected) => {
    expect(draftLocation(t)).toBe(expected)
  })
  it('names the file and lines of a new comment', () => {
    const anchor = (place: NewCommentAnchor['place']) => ({ path: 'src/a.ts', place, commit: 'h1' })
    const lines = (start: number, end: number) => ({
      subject: 'lines' as const,
      side: 'new' as const,
      startSide: 'new' as const,
      start,
      end,
    })
    const at = (place: NewCommentAnchor['place']) => ({ anchor: anchor(place), edit: null })
    expect(draftLocation(undefined, at(lines(64, 65)))).toBe('New comment on a.ts:64–65')
    expect(draftLocation(undefined, at(lines(3, 3)))).toBe('New comment on a.ts:3')
    expect(draftLocation(undefined, at({ subject: 'file' }))).toBe('New comment on a.ts')
  })
  it('says what an edit changes', () => {
    const main = thread({ kind: 'main' })
    const description = { ...target, remote: { ...target.remote, kind: 'pull' as const } }
    expect(draftLocation(main, { anchor: null, edit: description })).toBe('Edit to description')
    expect(draftLocation(main, { anchor: null, edit: target })).toBe('Edit on main thread')
  })
})

describe('edit drafts', () => {
  it('are keyed by their message and belong to the thread they were opened in', () => {
    const edit = editDraft()
    expect(edit.threadKey).toBe('o/r#1:edit:c1')
    expect(draftThreadKey(edit)).toBe('o/r#1:main')
    expect(draftThreadKey(newDraft('T', 'o/r#1', 't'))).toBe('T')
  })

  it('need a message GitHub lets them change', () => {
    const event: ConvEvent = {
      id: 'c1',
      kind: 'comment',
      prKey: 'o/r#1',
      threadKey: 'o/r#1:main',
      at: '2026-01-01T00:00:00Z',
      actor: null,
      body: 'Old',
      remote: target.remote,
    }
    expect(editTargetOf('o/r#1:main', { ...event, remote: undefined })).toBeNull()
    expect(editTargetOf('o/r#1:main', event)).toEqual(target)
  })

  it('of the description belong to the main thread, wherever they were started', () => {
    const description: ConvEvent = {
      id: 'd1',
      kind: 'description',
      prKey: 'o/r#1',
      threadKey: 'o/r#1:description',
      at: '2026-01-01T00:00:00Z',
      actor: null,
      body: 'About',
      remote: { kind: 'pull', id: 'PR', can: { edit: true, delete: false, react: true } },
    }
    expect(editTargetOf('o/r#1:description', description)?.threadKey).toBe('o/r#1:main')
  })

  it('compare text with the line endings an editor writes', () => {
    const event: ConvEvent = {
      id: 'c1',
      kind: 'comment',
      prKey: 'o/r#1',
      threadKey: 'o/r#1:main',
      at: '2026-01-01T00:00:00Z',
      actor: null,
      body: 'One\r\nTwo',
      remote: target.remote,
    }
    const edit = editTargetOf('o/r#1:main', event)!
    expect(edit.original).toBe('One\nTwo')
    expect(isWorthKeeping({ ...newEditDraft('o/r#1', edit, 't'), body: 'One\nTwo' })).toBe(false)
  })

  it('are kept while they differ from the original, even emptied', () => {
    expect(isWorthKeeping(editDraft({ body: 'New' }))).toBe(true)
    expect(isWorthKeeping(editDraft({ body: '' }))).toBe(true)
    expect(isWorthKeeping(editDraft({ body: 'Old' }))).toBe(false)
  })
})

describe('isWorthKeeping', () => {
  it('keeps a reply with text, a review, resolve-on-send, an anchor or a queue', () => {
    const blank = draft({ body: ' ' })
    expect(isWorthKeeping(blank)).toBe(false)
    expect(isWorthKeeping(draft())).toBe(true)
    expect(isWorthKeeping({ ...blank, review: 'approve' })).toBe(true)
    expect(isWorthKeeping({ ...blank, resolveOnSend: true })).toBe(true)
    expect(isWorthKeeping({ ...blank, status: 'queued' })).toBe(true)
    const anchor: NewCommentAnchor = { path: 'a.ts', place: { subject: 'file' }, commit: 'h1' }
    expect(isWorthKeeping({ ...blank, anchor })).toBe(true)
  })
})

describe('draftStatusByThread', () => {
  it('shows the most urgent of a thread’s drafts', () => {
    const reply: Draft = { ...newDraft('o/r#1:main', 'o/r#1', 't'), status: 'queued' }
    const edit: Draft = { ...editDraft(), status: 'failed' }
    expect(draftStatusByThread([reply, edit]).get('o/r#1:main')).toBe('failed')
    expect(draftStatusByThread([reply]).get('o/r#1:main')).toBe('queued')
    expect(
      draftStatusByThread([
        { ...reply, status: 'held' },
        { ...edit, status: 'sending' },
      ]).get('o/r#1:main'),
    ).toBe('sending')
  })
})

describe('fillPlaceholders', () => {
  it('replaces every {commit} with a link to the newest commit', () => {
    expect(fillPlaceholders('Done in {commit}, see {commit}', pr())).toBe(
      'Done in https://github.com/o/r/pull/1/commits/head1, see https://github.com/o/r/pull/1/commits/head1',
    )
  })

  it('leaves other text alone', () => {
    expect(fillPlaceholders('no placeholder {other}', pr())).toBe('no placeholder {other}')
  })
})

describe('queueing', () => {
  it('remembers the head and diff size at queue time', () => {
    const q = queueForPush(draft({ error: 'old' }), pr(), 't')
    expect(q).toMatchObject({
      mode: 'after_push',
      status: 'queued',
      queuedAtHead: 'head1',
      queuedAtStats: stats,
      error: null,
    })
  })

  it('holding forgets them', () => {
    expect(holdDraft(queueForPush(draft(), pr(), 't'), 't2')).toMatchObject({
      mode: 'manual',
      status: 'held',
      queuedAtHead: null,
      queuedAtStats: null,
    })
  })
})

describe('planSend', () => {
  it('plans a thread reply with placeholders filled', () => {
    expect(planSend(draft({ body: 'in {commit}' }), snap())).toEqual({
      ok: true,
      target: { kind: 'thread', threadId: 'RT', body: 'in https://github.com/o/r/pull/1/commits/head1', review: null },
      resolveThreadId: null,
    })
  })

  it('adds a reply to the pending review, or to a new one', () => {
    expect(planSend(draft(), snap(), 'review')).toMatchObject({
      ok: true,
      target: { kind: 'thread', review: { prNodeId: 'PR', pendingReviewId: null } },
    })
    const withPending = { ...snap(), pendingReview: { id: 'PRR', comments: [] } }
    expect(planSend(draft(), withPending, 'review')).toMatchObject({
      target: { kind: 'thread', review: { pendingReviewId: 'PRR' } },
    })
  })

  it('sends an empty approval, but not an empty change request', () => {
    const main = thread({ key: 'T', kind: 'main' })
    expect(planSend(draft({ body: ' ', review: 'approve' }), snap(pr(), [main]))).toMatchObject({
      ok: true,
      target: { kind: 'review', verdict: 'approve' },
    })
    expect(planSend(draft({ body: '', review: 'request_changes' }), snap(pr(), [main]))).toMatchObject({ ok: false })
  })

  it('submits the pending review, which lets a review without text go out with its comments', () => {
    const main = thread({ key: 'T', kind: 'main' })
    const comment = { id: 'c', threadKey: null, path: 'a.ts', line: 1, body: 'nit', bodyHtml: '', url: '' }
    const withPending = { ...snap(pr(), [main]), pendingReview: { id: 'PRR', comments: [comment] } }
    expect(planSend(draft({ body: '', review: 'request_changes' }), withPending)).toMatchObject({
      ok: true,
      target: { kind: 'review', verdict: 'request_changes', pendingReviewId: 'PRR' },
    })
  })

  it('refuses to post an upload’s placeholder', () => {
    const body = `look\n\n${uploadPlaceholder('a.png', 'id')}`
    expect(planSend(draft({ body }), snap())).toEqual({ ok: false, error: UPLOAD_PENDING_MESSAGE })
  })

  it('adds the resolve step when asked and allowed', () => {
    const plan = planSend(draft({ resolveOnSend: true }), snap())
    expect(plan).toMatchObject({ ok: true, resolveThreadId: 'RT' })
  })

  it('skips resolving when not allowed or already done', () => {
    const noPermission = thread({ can: { reply: true, resolve: false, unresolve: false } })
    expect(planSend(draft({ resolveOnSend: true }), snap(pr(), [noPermission]))).toMatchObject({
      resolveThreadId: null,
    })
    expect(planSend(draft({ resolveOnSend: true }), snap(pr(), [thread({ isResolved: true })]))).toMatchObject({
      resolveThreadId: null,
    })
  })

  it('resolves a thread that was unresolved since the flags were fetched', () => {
    const stale = thread({ can: { reply: true, resolve: false, unresolve: true } })
    expect(planSend(draft({ resolveOnSend: true }), snap(pr(), [stale]))).toMatchObject({ resolveThreadId: 'RT' })
  })

  it('never plans a second post once one succeeded', () => {
    const plan = planSend(draft({ postedAt: 't', resolveOnSend: true }), snap())
    expect(plan).toEqual({ ok: true, target: null, resolveThreadId: 'RT' })
  })

  it('posts a reply to a review summary exactly as written', () => {
    const t = thread({ kind: 'review_summary' })
    const review: ConvEvent = {
      id: 'r',
      kind: 'review',
      prKey: 'o/r#1',
      threadKey: 'T',
      at: 't',
      actor: { login: 'anna', kind: 'user' },
      body: 'nit',
    }
    expect(planSend(draft(), snap(pr(), [t], [review]))).toMatchObject({
      ok: true,
      target: { kind: 'comment', body: 'hello', linkTo: 'T' },
    })
  })

  it.each([
    ['a missing PR', undefined, 'PR is no longer'],
    ['a missing thread', snap(pr(), []), 'thread is no longer'],
    [
      'a locked thread',
      snap(pr(), [thread({ can: { reply: false, resolve: false, unresolve: false } })]),
      'replied to',
    ],
  ])('refuses %s', (_name, snapshot, message) => {
    const plan = planSend(draft(), snapshot)
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.error).toContain(message)
  })

  it('refuses an empty draft', () => {
    expect(planSend(draft({ body: '  \n' }), snap())).toMatchObject({ ok: false })
  })
})

describe('pendingAfterPush', () => {
  const queued = (key: string, createdAt: string, atStats = stats) => ({
    ...queueForPush(draft({ threadKey: key, createdAt }), pr(), 't'),
    queuedAtStats: atStats,
  })
  const map = (s: PullSnapshot) => new Map([[s.pr.key, s]])

  it('stays quiet until the head moves', () => {
    expect(pendingAfterPush([queued('A', 't1')], map(snap()))).toEqual([])
  })

  it('prompts once it does, oldest draft first', () => {
    const moved = snap(pr({ headOid: 'head2', stats: { ...stats, additions: 9 } }))
    const [prompt] = pendingAfterPush([queued('B', 't2'), queued('A', 't1')], map(moved))
    expect(prompt!.drafts.map(d => d.threadKey)).toEqual(['A', 'B'])
    expect(prompt!.looksLikeRestack).toBe(false)
  })

  it('flags a restack: new head, same diff size', () => {
    const [prompt] = pendingAfterPush([queued('A', 't1')], map(snap(pr({ headOid: 'head2' }))))
    expect(prompt!.looksLikeRestack).toBe(true)
  })

  it("doesn't call it a restack without numbers to compare", () => {
    const [prompt] = pendingAfterPush([queued('A', 't1', null as never)], map(snap(pr({ headOid: 'head2' }))))
    expect(prompt!.looksLikeRestack).toBe(false)
  })

  it('waits for the detail fetch, because stats arrive with it', () => {
    const stale = snap(pr({ headOid: 'head2', updatedAt: 'newer' }))
    stale.detailUpdatedAt = 'u'
    expect(pendingAfterPush([queued('A', 't1')], map(stale))).toEqual([])
  })

  it("ignores closed PRs and drafts that aren't queued", () => {
    expect(pendingAfterPush([queued('A', 't1')], map(snap(pr({ headOid: 'h2', status: 'closed' }))))).toEqual([])
    expect(pendingAfterPush([draft()], map(snap(pr({ headOid: 'h2' }))))).toEqual([])
    const failed = { ...queued('A', 't1'), status: 'failed' as const }
    expect(pendingAfterPush([failed], map(snap(pr({ headOid: 'h2' }))))).toEqual([])
  })

  it('only includes drafts queued before this head', () => {
    const old = queued('A', 't1')
    const fresh = { ...queued('B', 't2'), queuedAtHead: 'head2' }
    const [prompt] = pendingAfterPush([old, fresh], map(snap(pr({ headOid: 'head2' }))))
    expect(prompt!.drafts.map(d => d.threadKey)).toEqual(['A'])
  })
})

describe('findPosted', () => {
  const anchor: NewCommentAnchor = {
    path: 'a.ts',
    place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 5 },
    commit: 'head1',
  }
  const newComment = draft({ anchor, status: 'sending', sendingAt: '2026-01-01T00:00:00Z' })
  const posted: ConvEvent = {
    id: 'c',
    kind: 'comment',
    prKey: 'o/r#1',
    threadKey: 'T',
    at: '2026-01-01T00:00:05Z',
    actor: { login: 'me', kind: 'user' },
    body: 'hello',
  }
  const onFile = thread({ path: 'a.ts' })

  it('finds a new comment’s message by its file', () => {
    expect(findPosted(newComment, snap(pr(), [onFile], [posted]), viewer)).toBe(posted)
  })

  it('doesn’t count a stand-in', () => {
    const standIn = { ...posted, unconfirmed: true }
    expect(findPosted(newComment, snap(pr(), [onFile], [standIn]), viewer)).toBeNull()
  })
})

describe('reconcileInterrupted', () => {
  const comment = (extra: Partial<ConvEvent> = {}): ConvEvent => ({
    id: 'c',
    kind: 'comment',
    prKey: 'o/r#1',
    threadKey: 'T',
    at: '2026-01-01T00:00:05Z',
    actor: { login: 'ME', kind: 'user' },
    body: 'hello',
    ...extra,
  })
  const sending = draft({ status: 'sending', sendingAt: '2026-01-01T00:00:00.123Z' })

  it('finds the comment if it made it', () => {
    expect(reconcileInterrupted(sending, snap(pr(), [thread()], [comment()]), viewer)).toEqual({
      kind: 'posted',
      at: '2026-01-01T00:00:05Z',
    })
  })

  it("reports not found when it didn't", () => {
    expect(reconcileInterrupted(sending, snap(), viewer)).toEqual({ kind: 'not_found' })
  })

  it("doesn't mistake an older identical comment for it", () => {
    const old = comment({ at: '2025-12-31T00:00:00Z' })
    expect(reconcileInterrupted(sending, snap(pr(), [thread()], [old]), viewer)).toEqual({ kind: 'not_found' })
  })

  it("doesn't mistake someone else's comment for it", () => {
    const theirs = comment({ actor: { login: 'anna', kind: 'user' } })
    expect(reconcileInterrupted(sending, snap(pr(), [thread()], [theirs]), viewer)).toEqual({ kind: 'not_found' })
  })

  it('counts a comment posted in the same second sending began', () => {
    const sameSecond = comment({ at: '2026-01-01T00:00:00Z' })
    expect(reconcileInterrupted(sending, snap(pr(), [thread()], [sameSecond]), viewer).kind).toBe('posted')
  })

  it('compares with placeholders filled in', () => {
    const d = { ...sending, body: 'in {commit}' }
    const filled = comment({ body: 'in https://github.com/o/r/pull/1/commits/head1' })
    expect(reconcileInterrupted(d, snap(pr(), [thread()], [filled]), viewer).kind).toBe('posted')
  })

  it('looks in the main conversation for a review summary', () => {
    const t = thread({ kind: 'review_summary' })
    const posted = comment({ threadKey: 'o/r#1:main', body: 'hello' })
    expect(reconcileInterrupted(sending, snap(pr(), [t], [posted]), viewer).kind).toBe('posted')
  })

  it("doesn't mistake a longer comment for the draft", () => {
    const longer = comment({ body: 'something else, hello' })
    expect(reconcileInterrupted(sending, snap(pr(), [thread()], [longer]), viewer).kind).toBe('not_found')
  })

  it('finds a review if it made it, wherever its thread is', () => {
    const review = comment({ kind: 'review', threadKey: 'o/r#1:r:1', body: '', reviewState: 'APPROVED' })
    const approval = draft({ status: 'sending', sendingAt: '2026-01-01T00:00:00Z', body: '', review: 'approve' })
    expect(reconcileInterrupted(approval, snap(pr(), [thread()], [review]), viewer).kind).toBe('posted')
    expect(reconcileInterrupted(approval, snap(pr(), [thread()], [comment({ body: '' })]), viewer).kind).toBe(
      'not_found',
    )
  })

  it('trusts a recorded post', () => {
    expect(reconcileInterrupted(draft({ postedAt: 'p' }), snap(), viewer)).toEqual({ kind: 'posted', at: 'p' })
  })
})

function deps(overrides: Partial<SendDeps['host']> = {}) {
  const saved: Draft[] = []
  const calls: string[] = []
  const value: SendDeps = {
    host: {
      replyToThread: vi.fn(async (_id: string, _body: string, reviewId?: string | null) => {
        calls.push(reviewId ? `reply:${reviewId}` : 'reply')
      }),
      startPendingReview: vi.fn(async () => {
        calls.push('start')
        return 'NEW'
      }),
      addComment: vi.fn(async () => {
        calls.push('comment')
      }),
      submitReview: vi.fn(async () => {
        calls.push('review')
      }),
      setThreadResolved: vi.fn(async () => {
        calls.push('resolve')
        return true
      }),
      postReviewComment: vi.fn(async () => {
        calls.push('post')
      }),
      addReviewThread: vi.fn(async (reviewId: string) => {
        calls.push(`thread:${reviewId}`)
      }),
      editMessage: vi.fn(async () => {
        calls.push('edit')
      }),
      ...overrides,
    },
    saveDraft: async d => {
      saved.push(d)
    },
    removeDraft: async () => {
      calls.push('removed')
    },
    linkReply: async () => {
      calls.push('linked')
    },
    now: () => '2026-01-01T00:00:00Z',
  }
  return { value, saved, calls }
}

describe('sending an edit', () => {
  const message = (body: string): ConvEvent => ({
    id: 'c1',
    kind: 'comment',
    prKey: 'o/r#1',
    threadKey: 'o/r#1:main',
    at: '2026-01-01T00:00:00Z',
    actor: null,
    body,
    remote: target.remote,
  })
  const withMessage = (body: string) => snap(pr(), [thread()], [message(body)])

  it('edits a message nobody changed since', () => {
    expect(planSend(editDraft({ body: 'New {commit}' }), withMessage('Old'))).toEqual({
      ok: true,
      target: { kind: 'edit', remote: target.remote, body: 'New https://github.com/o/r/pull/1/commits/head1' },
      resolveThreadId: null,
    })
    expect(isEditStale(editDraft({ body: 'New' }), withMessage('Old'))).toBe(false)
  })

  it('has nothing to post once GitHub has the edit', () => {
    expect(planSend(editDraft({ body: 'New' }), withMessage('New'))).toEqual({
      ok: true,
      target: null,
      resolveThreadId: null,
    })
  })

  it('refuses a message that is gone', () => {
    expect(planSend(editDraft({ body: 'New' }), snap())).toEqual({
      ok: false,
      error: 'This comment is no longer there.',
    })
  })

  it('refuses to overwrite a change made on GitHub', () => {
    expect(planSend(editDraft({ body: 'New' }), withMessage('Theirs'))).toEqual({
      ok: false,
      error: 'This changed on GitHub since you started editing.',
    })
    expect(isEditStale(editDraft({ body: 'New' }), withMessage('Theirs'))).toBe(true)
  })

  it('overwrites once rebased onto the change', () => {
    const rebased = rebaseEdit(editDraft({ body: 'New' }), withMessage('Theirs'), 't2')
    expect(rebased.edit.original).toBe('Theirs')
    expect(planSend(rebased, withMessage('Theirs'))).toMatchObject({ ok: true, target: { kind: 'edit' } })
  })

  it('isn’t fooled by GitHub’s line endings', () => {
    const crlf = { ...editDraft({ body: 'New' }), edit: { ...target, original: 'One\nTwo' } }
    expect(planSend(crlf, withMessage('One\r\nTwo'))).toMatchObject({ ok: true, target: { kind: 'edit' } })
    expect(isEditStale(crlf, withMessage('One\r\nTwo'))).toBe(false)
  })

  it('refuses an empty edit', () => {
    expect(planSend(editDraft({ body: ' ' }), withMessage('Old'))).toEqual({
      ok: false,
      error: 'This draft is empty.',
    })
  })

  it('saves the edit and removes the draft', async () => {
    const { value, calls } = deps()
    expect(await sendDraft(editDraft({ body: 'New' }), withMessage('Old'), value)).toEqual({ ok: true })
    expect(value.host.editMessage).toHaveBeenCalledWith(target.remote, 'New')
    expect(calls).toEqual(['edit', 'removed'])
  })
})

describe('a new description', () => {
  const target = newDescriptionTarget(pr())
  const written = { ...newEditDraft('o/r#1', target, 't0'), body: 'About' }
  const description = (body: string): ConvEvent => ({
    id: 'o/r#1:description',
    kind: 'description',
    prKey: 'o/r#1',
    threadKey: 'o/r#1:main',
    at: 't0',
    actor: null,
    body,
    remote: target.remote,
  })

  it('starts empty, as an edit of the PR, in its main thread', () => {
    expect(target).toEqual({
      messageId: 'o/r#1:description',
      remote: { kind: 'pull', id: pr().nodeId, can: { edit: true, delete: false, react: false } },
      threadKey: 'o/r#1:main',
      original: '',
    })
  })

  it('is sent although the PR has no description message', () => {
    expect(planSend(written, snap())).toEqual({
      ok: true,
      target: { kind: 'edit', remote: target.remote, body: 'About' },
      resolveThreadId: null,
    })
    expect(isEditStale(written, snap())).toBe(false)
  })

  it('notices a description written on GitHub meanwhile', () => {
    const theirs = snap(pr(), [thread()], [description('Theirs')])
    expect(planSend(written, theirs)).toEqual({ ok: false, error: 'This changed on GitHub since you started editing.' })
    expect(isEditStale(written, theirs)).toBe(true)
  })
})

describe('new comments', () => {
  const anchor: NewCommentAnchor = {
    path: 'a.ts',
    place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 4 },
    commit: 'head1',
  }
  const comment = (extra: Partial<Draft> = {}) => ({
    ...newCommentDraft('o/r#1', 'x1', anchor, '2026-01-01T00:00:00Z'),
    body: 'hello',
    ...extra,
  })
  const moved = snap(pr({ headOid: 'head2' }))

  it('is a draft of its own, keyed apart from threads', () => {
    expect(comment()).toMatchObject({ threadKey: 'o/r#1:new:x1', prKey: 'o/r#1', anchor })
  })

  it('goes out as a new thread on its own, or in a review', () => {
    expect(planSend(comment(), snap())).toEqual({
      ok: true,
      target: { kind: 'new_thread', repo: 'o/r', number: 1, anchor, body: 'hello', review: null },
      resolveThreadId: null,
    })
    expect(planSend(comment(), snap(), 'review')).toMatchObject({
      target: { kind: 'new_thread', review: { prNodeId: 'PR', pendingReviewId: null } },
    })
  })

  it('joins a pending review, as GitHub adds comments to it', () => {
    const withPending = { ...snap(), pendingReview: { id: 'PRR', comments: [] } }
    expect(planSend(comment(), withPending)).toMatchObject({
      target: { kind: 'new_thread', review: { prNodeId: 'PR', pendingReviewId: 'PRR' } },
    })
  })

  it('goes out only on its own once the PR has moved on', () => {
    expect(planSend(comment(), moved, 'review')).toEqual({
      ok: false,
      error: 'The PR changed since you wrote this. Send it on its own.',
    })
    const movedWithPending = { ...moved, pendingReview: { id: 'PRR', comments: [] } }
    expect(planSend(comment(), movedWithPending)).toMatchObject({ ok: true, target: { review: null } })
  })

  it('is never sent empty', () => {
    expect(planSend(comment({ body: ' ' }), snap())).toEqual({ ok: false, error: 'This draft is empty.' })
  })

  it('posts on its own, or starts a review and adds the thread to it', async () => {
    const { value, calls } = deps()
    await sendDraft(comment(), snap(), value)
    await sendDraft(comment(), snap(), value, 'review')
    expect(calls).toEqual(['post', 'removed', 'start', 'thread:NEW', 'removed'])
  })
})

describe('sendDraft', () => {
  it('posts, resolves and removes, in that order', async () => {
    const { value, calls } = deps()
    expect(await sendDraft(draft({ resolveOnSend: true }), snap(), value)).toEqual({ ok: true })
    expect(calls).toEqual(['reply', 'resolve', 'removed'])
  })

  it('saves "sending" before posting and "posted" right after', async () => {
    const order: string[] = []
    const { value } = deps({
      replyToThread: async () => {
        order.push('POST')
      },
    })
    value.saveDraft = async d => {
      order.push(d.postedAt ? 'saved:posted' : `saved:${d.status}`)
    }
    value.removeDraft = async key => {
      order.push(`removed:${key}`)
    }
    await sendDraft(draft(), snap(), value)
    expect(order).toEqual(['saved:sending', 'POST', 'saved:posted', 'removed:T'])
  })

  it('hands the host the ids, the filled-in body and the verdict', async () => {
    const sent: unknown[][] = []
    const record =
      (name: string) =>
      async (...args: unknown[]) => {
        sent.push([name, ...args])
      }
    const { value } = deps({
      replyToThread: record('reply'),
      startPendingReview: async prNodeId => {
        sent.push(['start', prNodeId])
        return 'NEW'
      },
      addComment: record('comment'),
      submitReview: record('review'),
      setThreadResolved: async (...args) => {
        sent.push(['resolve', ...args])
        return true
      },
    })
    const main = thread({ kind: 'main', remoteId: null })

    await sendDraft(draft({ body: 'see {commit}', resolveOnSend: true }), snap(), value)
    await sendDraft(draft(), snap(), value, 'review')
    await sendDraft(draft(), snap(pr(), [main]), value)
    await sendDraft(draft({ review: 'request_changes' }), snap(pr(), [main]), value)

    expect(sent).toEqual([
      ['reply', 'RT', 'see https://github.com/o/r/pull/1/commits/head1', null],
      ['resolve', 'RT', true],
      ['start', 'PR'],
      ['reply', 'RT', 'hello', 'NEW'],
      ['comment', 'PR', 'hello'],
      ['review', 'PR', 'request_changes', 'hello', null],
    ])
  })

  it("posts a main-thread comment without linking it, unlike a review summary's", async () => {
    const { value, calls } = deps()
    await sendDraft(draft(), snap(pr(), [thread({ kind: 'main', remoteId: null })]), value)
    expect(calls).toEqual(['comment', 'removed'])
  })

  it('keeps the draft with the error when posting fails', async () => {
    const { value, calls } = deps({
      replyToThread: async () => {
        throw new HostError('server', 'GitHub is down')
      },
    })
    const result = await sendDraft(draft(), snap(), value)
    expect(result).toMatchObject({
      ok: false,
      draft: { status: 'failed', error: 'GitHub is down', body: 'hello', postedAt: null },
    })
    expect(calls).not.toContain('removed')
  })

  it('a failed resolve keeps the record that the comment went out', async () => {
    const { value, calls } = deps({
      setThreadResolved: async () => {
        throw new Error('nope')
      },
    })
    const result = await sendDraft(draft({ resolveOnSend: true }), snap(), value)
    expect(result).toMatchObject({ ok: false, draft: { postedAt: '2026-01-01T00:00:00Z', error: 'nope' } })
    expect(calls).toEqual(['reply'])
  })

  it("retrying after a failed resolve doesn't post again", async () => {
    const { value, calls } = deps()
    await sendDraft(draft({ resolveOnSend: true, postedAt: 'earlier', status: 'failed' }), snap(), value)
    expect(calls).toEqual(['resolve', 'removed'])
  })

  it('fails without posting when the plan is impossible', async () => {
    const { value, calls, saved } = deps()
    const result = await sendDraft(draft(), undefined, value)
    expect(result.ok).toBe(false)
    expect(calls).toEqual([])
    expect(saved.at(-1)).toMatchObject({ status: 'failed' })
  })

  it('links a reply to a review summary', async () => {
    const { value, calls } = deps()
    const t = thread({ kind: 'review_summary' })
    await sendDraft(draft(), snap(pr(), [t]), value)
    expect(calls).toEqual(['comment', 'linked', 'removed'])
  })

  it('submits a review instead of commenting', async () => {
    const { value, calls } = deps()
    await sendDraft(draft({ review: 'request_changes' }), snap(pr(), [thread({ kind: 'main' })]), value)
    expect(calls).toEqual(['review', 'removed'])
  })

  it('starts a pending review for a reply that goes into one', async () => {
    const { value, calls } = deps()
    await sendDraft(draft(), snap(), value, 'review')
    expect(calls).toEqual(['start', 'reply:NEW', 'removed'])
  })

  it('adds a reply to the pending review there is', async () => {
    const { value, calls } = deps()
    await sendDraft(draft(), { ...snap(), pendingReview: { id: 'PRR', comments: [] } }, value, 'review')
    expect(calls).toEqual(['reply:PRR', 'removed'])
  })

  it('clears an old error on retry', async () => {
    const { value, saved } = deps()
    await sendDraft(draft({ status: 'failed', error: 'old' }), snap(), value)
    expect(saved[0]).toMatchObject({ status: 'sending', error: null })
  })
})
