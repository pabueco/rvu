import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import type { Label, PullSnapshot } from './types'
import {
  applyUnconfirmed,
  withEditedMessage,
  withLabels,
  withoutMessage,
  withoutPendingReview,
  withPrState,
  withReaction,
  withResolved,
  withReviewRequests,
  withTitle,
} from './unconfirmed'

const label = (name: string): Label => ({ id: `id-${name}`, name, color: 'ffffff' })

describe('applyUnconfirmed', () => {
  it('applies only the PR’s own changes, oldest first', () => {
    const s = snapshot(pr(1))
    const changes = [
      { id: 'a', prKey: s.pr.key, apply: (x: PullSnapshot) => withTitle(x, 'First') },
      { id: 'b', prKey: 'o/r#2', apply: (x: PullSnapshot) => withTitle(x, 'Other') },
      { id: 'c', prKey: s.pr.key, apply: (x: PullSnapshot) => withTitle(x, 'Second') },
    ]

    expect(applyUnconfirmed(s, changes).pr.title).toBe('Second')
  })
})

describe('withResolved', () => {
  const pull = pr(1)
  const s = snapshot(pull, { threads: [codeThread(pull, 'a'), codeThread(pull, 'b')] })

  it('sets the thread’s resolved flag', () => {
    const result = withResolved(s, s.threads[0]!.key, true)

    expect(result.threads.map(t => t.isResolved)).toEqual([true, false])
  })

  it('changes nothing when applied twice', () => {
    const once = withResolved(s, s.threads[0]!.key, true)

    expect(withResolved(once, s.threads[0]!.key, true)).toEqual(once)
  })
})

describe('withReaction', () => {
  const event = comment('o/r#1:main', 'o/r#1', anna, '2026-01-01T00:00:00Z')
  const reactionsAfter = (s: PullSnapshot) => s.events[0]!.reactions

  it('adds the viewer’s reaction once', () => {
    const s = snapshot(pr(1), { events: [event] })
    const once = withReaction(s, event.id, 'HEART', true)

    expect(reactionsAfter(once)).toEqual([{ content: 'HEART', count: 1, viewerReacted: true }])
    expect(withReaction(once, event.id, 'HEART', true)).toEqual(once)
  })

  it('takes it back and drops an empty count', () => {
    const s = snapshot(pr(1), {
      events: [{ ...event, reactions: [{ content: 'HEART', count: 1, viewerReacted: true }] }],
    })
    const once = withReaction(s, event.id, 'HEART', false)

    expect(reactionsAfter(once)).toEqual([])
    expect(withReaction(once, event.id, 'HEART', false)).toEqual(once)
  })

  it('keeps a reaction in its place when it changes', () => {
    const reactions = [
      { content: 'HEART' as const, count: 1, viewerReacted: false },
      { content: 'ROCKET' as const, count: 1, viewerReacted: false },
    ]
    const s = snapshot(pr(1), { events: [{ ...event, reactions }] })

    expect(reactionsAfter(withReaction(s, event.id, 'HEART', true))!.map(r => r.content)).toEqual(['HEART', 'ROCKET'])
    expect(reactionsAfter(withReaction(s, event.id, 'EYES', true))!.map(r => r.content)).toEqual([
      'HEART',
      'ROCKET',
      'EYES',
    ])
  })

  it('leaves another’s reaction counted', () => {
    const s = snapshot(pr(1), {
      events: [{ ...event, reactions: [{ content: 'HEART', count: 2, viewerReacted: false }] }],
    })

    expect(reactionsAfter(withReaction(s, event.id, 'HEART', true))).toEqual([
      { content: 'HEART', count: 3, viewerReacted: true },
    ])
  })
})

describe('withLabels', () => {
  const s = snapshot(pr(1, { labels: [label('bug'), label('docs')] }))
  const names = (result: PullSnapshot) => result.pr.labels.map(l => l.name)

  it('adds and removes by id, keeping one added meanwhile, sorted by name', () => {
    const once = withLabels(s, [label('api'), label('bug')], ['id-docs'])

    expect(names(once)).toEqual(['api', 'bug'])
    expect(withLabels(once, [label('api'), label('bug')], ['id-docs'])).toEqual(once)
  })
})

describe('withReviewRequests', () => {
  const s = snapshot(
    pr(1, {
      reviewRequests: [
        { kind: 'user', login: 'Bob' },
        { kind: 'team', slug: 'core' },
      ],
    }),
  )
  const change = { added: ['Anna'], removed: ['bob'], by: 'me', at: '2026-01-02T00:00:00Z' }

  it('asks and stops asking users, leaving teams', () => {
    const result = withReviewRequests(s, change)

    expect(result.pr.reviewRequests).toEqual([
      { kind: 'team', slug: 'core' },
      { kind: 'user', login: 'Anna' },
    ])
    expect(result.reviewRequestedAt).toEqual({ anna: change.at })
    expect(result.reviewRequestedBy).toEqual({ anna: 'me' })
  })

  it('changes nothing when applied twice', () => {
    const once = withReviewRequests(s, change)

    expect(withReviewRequests(once, change)).toEqual(once)
  })
})

describe('withTitle', () => {
  it('sets the title, also when applied twice', () => {
    const once = withTitle(snapshot(pr(1)), 'New')

    expect(once.pr.title).toBe('New')
    expect(withTitle(once, 'New')).toEqual(once)
  })
})

describe('withPrState', () => {
  it('closes, reopens, readies and drafts', () => {
    const open = snapshot(pr(1))
    const closed = snapshot(pr(1, { status: 'closed' }))

    expect(withPrState(open, ['close']).pr.status).toBe('closed')
    expect(withPrState(closed, ['reopen', 'draft']).pr).toMatchObject({ status: 'open', isDraft: true })
    expect(withPrState(snapshot(pr(1, { isDraft: true })), ['ready']).pr.isDraft).toBe(false)
  })

  it('changes nothing when applied twice', () => {
    const once = withPrState(snapshot(pr(1, { status: 'closed' })), ['reopen', 'draft'])

    expect(withPrState(once, ['reopen', 'draft'])).toEqual(once)
  })
})

describe('withoutPendingReview', () => {
  const s = snapshot(pr(1), {
    pendingReview: { id: 'r', comments: [] },
    events: [
      comment('o/r#1:main', 'o/r#1', me, '2026-01-01T00:00:00Z'),
      { ...comment('o/r#1:main', 'o/r#1', me, '2026-01-01T00:00:00Z'), pending: true },
    ],
  })

  it('clears the pending review and its comments', () => {
    const result = withoutPendingReview(s)

    expect(result.pendingReview).toBeNull()
    expect(result.events).toHaveLength(1)
    expect(result.events.some(event => event.pending)).toBe(false)
  })

  it('drops a code thread that only had pending comments', () => {
    const pull = pr(1)
    const only = codeThread(pull, 'a')
    const withThread = snapshot(pull, {
      threads: [only],
      pendingReview: { id: 'r', comments: [] },
      events: [{ ...comment(only.key, pull.key, me, '2026-01-01T00:00:00Z'), pending: true }],
    })

    expect(withoutPendingReview(withThread).threads).toEqual([])
  })

  it('changes nothing when applied twice', () => {
    const once = withoutPendingReview(s)

    expect(withoutPendingReview(once)).toEqual(once)
  })
})

describe('withoutMessage', () => {
  const pull = pr(1)
  const thread = codeThread(pull, 'a')
  const mainKey = `${pull.key}:main`
  const codeComment = comment(thread.key, pull.key, anna, '2026-01-01T00:00:00Z')
  const mainComment = comment(mainKey, pull.key, anna, '2026-01-01T00:00:00Z')

  it('removes the message, and a code thread left empty', () => {
    const s = snapshot(pull, { threads: [thread], events: [codeComment] })
    const once = withoutMessage(s, codeComment.id)

    expect(once.events).toEqual([])
    expect(once.threads).toEqual([])
    expect(withoutMessage(once, codeComment.id)).toEqual(once)
  })

  it('keeps a code thread that still has comments', () => {
    const second = comment(thread.key, pull.key, anna, '2026-01-02T00:00:00Z')
    const s = snapshot(pull, { threads: [thread], events: [codeComment, second] })

    expect(withoutMessage(s, codeComment.id).threads).toEqual([thread])
  })

  it('keeps the main thread when its comment goes', () => {
    const main = { ...codeThread(pull, 'm'), key: mainKey, kind: 'main' as const }
    const s = snapshot(pull, { threads: [main], events: [mainComment] })

    expect(withoutMessage(s, mainComment.id).threads).toEqual([main])
  })
})

describe('withEditedMessage', () => {
  const event = comment('o/r#1:main', 'o/r#1', anna, '2026-01-01T00:00:00Z')
  const s = snapshot(pr(1), { events: [event] })
  const edit = { eventId: event.id, body: 'New', bodyHtml: '<p>New</p>', at: '2026-01-02T00:00:00Z' }

  it('rewrites the message’s text', () => {
    const once = withEditedMessage(s, edit)

    expect(once.events[0]).toMatchObject({ body: 'New', bodyHtml: '<p>New</p>', editedAt: edit.at })
    expect(withEditedMessage(once, edit)).toEqual(once)
  })

  it('leaves the snapshot alone for an unknown message', () => {
    expect(withEditedMessage(s, { ...edit, eventId: 'nope' })).toBe(s)
  })
})
