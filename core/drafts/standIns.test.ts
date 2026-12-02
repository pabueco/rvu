import { describe, expect, it } from 'vitest'
import type { ConvEvent, NewCommentAnchor, PullRequest, PullSnapshot, ThreadRecord } from '../domain/types'
import { withEditedMessage } from '../domain/unconfirmed'
import { newDraft, type Draft } from './drafts'
import { UNCONFIRMED_REVIEW_ID, withSentDraft, type SentDraft } from './standIns'

const PR_KEY = 'o/r#1'

const pr = { key: PR_KEY, nodeId: 'PR', repo: 'o/r', number: 1, url: 'https://github.com/o/r/pull/1', headOid: 'head1' }

const codeThread: ThreadRecord = {
  key: 'T',
  prKey: PR_KEY,
  kind: 'code',
  remoteId: 'RT',
  isResolved: false,
  isOutdated: false,
  path: 'a.ts',
  lineRange: { start: 2, end: 4 },
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 4 },
  diffHunk: null,
  can: { reply: true, resolve: true, unresolve: false },
  url: 'https://github.com/o/r/pull/1#t',
}

const mainThread: ThreadRecord = {
  ...codeThread,
  key: `${PR_KEY}:main`,
  kind: 'main',
  remoteId: 'PR',
  path: null,
  lineRange: null,
  place: null,
}

const summaryThread: ThreadRecord = { ...mainThread, key: `${PR_KEY}:r:1`, kind: 'review_summary' }

function snapshot(extra: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    pr: pr as PullRequest,
    threads: [codeThread, mainThread, summaryThread],
    events: [],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
    pendingReview: null,
    ...extra,
  }
}

const draft = (extra: Partial<Draft> = {}): Draft => ({
  ...newDraft('T', PR_KEY, '2026-01-01T00:00:00Z'),
  body: 'Thanks',
  ...extra,
})

const sentOf = (extra: Partial<Draft> = {}, how: SentDraft['how'] = 'comment'): SentDraft => ({
  draft: draft(extra),
  how,
  viewer: { login: 'me', teams: [] },
  at: '2026-01-01T10:00:00Z',
  bodyHtml: '<p>Thanks</p>',
})

describe('withSentDraft', () => {
  it('adds the reply to its code thread', () => {
    const result = withSentDraft(snapshot(), sentOf())

    expect(result.events.at(-1)).toEqual({
      id: 'unconfirmed:T:2026-01-01T10:00:00Z',
      kind: 'comment',
      prKey: PR_KEY,
      threadKey: 'T',
      at: '2026-01-01T10:00:00Z',
      actor: { login: 'me', kind: 'user' },
      body: 'Thanks',
      bodyHtml: '<p>Thanks</p>',
      unconfirmed: true,
    })
    expect(result.events.at(-1)).not.toHaveProperty('remote')
  })

  it('fills {commit} as sending will', () => {
    const result = withSentDraft(snapshot(), sentOf({ body: 'See {commit}' }))

    expect(result.events.at(-1)?.body).toBe('See https://github.com/o/r/pull/1/commits/head1')
  })

  it('puts a reply to a review summary in the main conversation', () => {
    const result = withSentDraft(snapshot(), sentOf({ threadKey: summaryThread.key }))

    expect(result.events.at(-1)?.threadKey).toBe(`${PR_KEY}:main`)
  })

  describe('into the pending review', () => {
    it('marks the message pending and adds it to the review', () => {
      const existing = { id: 'PRR', comments: [] }
      const result = withSentDraft(snapshot({ pendingReview: existing }), sentOf({}, 'review'))
      const event = result.events.at(-1)

      expect(event?.pending).toBe(true)
      expect(result.pendingReview?.id).toBe('PRR')
      expect(result.pendingReview?.comments).toEqual([
        {
          id: event?.id,
          threadKey: 'T',
          path: 'a.ts',
          line: 4,
          place: codeThread.place,
          body: 'Thanks',
          bodyHtml: '<p>Thanks</p>',
          url: codeThread.url,
        },
      ])
    })

    it('starts a review when GitHub has none', () => {
      const result = withSentDraft(snapshot(), sentOf({}, 'review'))

      expect(result.pendingReview?.id).toBe(UNCONFIRMED_REVIEW_ID)
      expect(result.pendingReview?.comments).toHaveLength(1)
    })
  })

  describe('a review', () => {
    const reviewKey = `${PR_KEY}:r:unconfirmed:${PR_KEY}:main:2026-01-01T10:00:00Z`
    const review = (verdict: Draft['review'], body = 'Thanks') =>
      withSentDraft(snapshot(), sentOf({ threadKey: `${PR_KEY}:main`, review: verdict, body }))

    it.each([
      ['approve', 'APPROVED'],
      ['request_changes', 'CHANGES_REQUESTED'],
      ['comment', 'COMMENTED'],
    ] as const)('as %s is its own summary thread', (verdict, reviewState) => {
      const result = review(verdict)

      expect(result.threads.at(-1)).toMatchObject({ key: reviewKey, kind: 'review_summary', remoteId: null })
      expect(result.events.at(-1)).toMatchObject({ kind: 'review', reviewState, threadKey: reviewKey })
    })

    it('adds only the event for a comment without text', () => {
      // Only a review with comments of its own can go out without text.
      const comment = { id: 'pc', threadKey: 'T', path: 'a.ts', line: 1, body: 'x', bodyHtml: 'x', url: '' }
      const s = snapshot({ pendingReview: { id: 'PRR', comments: [comment] } })
      const result = withSentDraft(s, sentOf({ threadKey: `${PR_KEY}:main`, review: 'comment', body: '' }))

      expect(result.threads).toHaveLength(3)
      expect(result.events).toHaveLength(1)
    })

    it('submits the pending review, so its comments are no longer pending', () => {
      const comment = { id: 'pc', threadKey: 'T', path: 'a.ts', line: 1, body: 'x', bodyHtml: 'x', url: '' }
      const pendingEvent: ConvEvent = {
        id: 'pc',
        kind: 'comment',
        prKey: PR_KEY,
        threadKey: 'T',
        at: '2026-01-01T09:00:00Z',
        actor: { login: 'me', kind: 'user' },
        body: 'x',
        pending: true,
      }
      const s = snapshot({ events: [pendingEvent], pendingReview: { id: 'PRR', comments: [comment] } })
      const result = withSentDraft(s, sentOf({ threadKey: `${PR_KEY}:main`, review: 'approve' }))

      expect(result.pendingReview).toBeNull()
      expect(result.events.map(event => event.pending)).toEqual([false, undefined])
    })

    it('leaves the events alone when there’s no pending review', () => {
      const result = review('approve')

      expect(result.pendingReview).toBeNull()
      expect(result.events).toHaveLength(1)
    })
  })

  it('adds a new comment as a thread on its lines', () => {
    const place: NewCommentAnchor['place'] = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 5 }
    const key = `${PR_KEY}:new:1`
    const result = withSentDraft(
      snapshot(),
      sentOf({ threadKey: key, anchor: { path: 'a.ts', place, commit: 'head1' } }),
    )

    expect(result.threads.at(-1)).toMatchObject({
      key,
      kind: 'code',
      remoteId: null,
      path: 'a.ts',
      lineRange: { start: 3, end: 5 },
      place,
      can: { reply: false, resolve: false, unresolve: false },
    })
    expect(result.events.at(-1)).toMatchObject({ threadKey: key, unconfirmed: true })
  })

  describe('a new comment added to a review', () => {
    const key = `${PR_KEY}:new:1`
    const place: NewCommentAnchor['place'] = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 5 }
    const anchor = { path: 'a.ts', place, commit: 'head1' }

    it('starts a review when GitHub has none', () => {
      const result = withSentDraft(snapshot(), sentOf({ threadKey: key, anchor }, 'review'))

      expect(result.events.at(-1)?.pending).toBe(true)
      expect(result.pendingReview?.id).toBe(UNCONFIRMED_REVIEW_ID)
      expect(result.pendingReview?.comments).toEqual([
        expect.objectContaining({
          id: `unconfirmed:${key}:2026-01-01T10:00:00Z`,
          threadKey: key,
          path: 'a.ts',
          line: 5,
          place,
          url: pr.url,
        }),
      ])
    })

    it('joins the review GitHub has', () => {
      const s = snapshot({ pendingReview: { id: 'PRR', comments: [] } })
      const result = withSentDraft(s, sentOf({ threadKey: key, anchor }, 'review'))

      expect(result.pendingReview?.id).toBe('PRR')
      expect(result.pendingReview?.comments).toHaveLength(1)
    })
  })

  it('rewrites an edited message', () => {
    const message: ConvEvent = {
      id: 'c1',
      kind: 'comment',
      prKey: PR_KEY,
      threadKey: `${PR_KEY}:main`,
      at: 't',
      actor: { login: 'me', kind: 'user' },
      body: 'Old',
    }
    const edit = {
      messageId: 'c1',
      remote: { kind: 'issue_comment' as const, id: 'IC1', can: { edit: true, delete: true, react: true } },
      threadKey: `${PR_KEY}:main`,
      original: 'Old',
    }
    const s = snapshot({ events: [message] })
    const result = withSentDraft(s, sentOf({ threadKey: `${PR_KEY}:edit:c1`, edit, body: 'New {commit}' }))

    const body = 'New https://github.com/o/r/pull/1/commits/head1'
    expect(result).toEqual(
      withEditedMessage(s, { eventId: 'c1', body, bodyHtml: '<p>Thanks</p>', at: '2026-01-01T10:00:00Z' }),
    )
  })

  it('resolves the thread when sending will', () => {
    const result = withSentDraft(snapshot(), sentOf({ resolveOnSend: true }))

    expect(result.threads.find(t => t.key === 'T')?.isResolved).toBe(true)
  })

  it('adds nothing when GitHub’s copy already has the message', () => {
    const posted: ConvEvent = {
      id: 'c',
      kind: 'comment',
      prKey: PR_KEY,
      threadKey: 'T',
      at: '2026-01-01T09:00:00Z',
      actor: { login: 'me', kind: 'user' },
      body: 'Thanks',
    }
    const s = snapshot({ events: [posted] })
    const result = withSentDraft(s, sentOf({ resolveOnSend: true }))

    expect(result.events).toBe(s.events)
    expect(result.threads.find(t => t.key === 'T')?.isResolved).toBe(true)
  })

  it('adds nothing when the draft can’t be sent', () => {
    const s = snapshot()

    expect(withSentDraft(s, sentOf({ body: '' }))).toBe(s)
  })

  it('shows two sends in one thread, the second while the first waits for its re-read', () => {
    const first = withSentDraft(snapshot(), sentOf({ body: 'First' }))
    const second = withSentDraft(first, { ...sentOf({ body: 'Second' }), at: '2026-01-01T10:00:05Z' })

    expect(second.events.map(event => event.body)).toEqual(['First', 'Second'])
  })

  it('is the same applied twice', () => {
    const once = withSentDraft(snapshot(), sentOf({ resolveOnSend: true }))

    expect(withSentDraft(once, sentOf({ resolveOnSend: true }))).toEqual(once)
  })
})
