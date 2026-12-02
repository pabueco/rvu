import { describe, expect, it } from 'vitest'
import type { PrProgress } from '../domain/prProgress'
import { titleParserFor } from '../domain/prTitle'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { prGroupHeader, threadCard } from './threadCard'

function view(title: string, extra: object = {}): ThreadView {
  return {
    state: 'needs_you',
    reason: 'anna replied',
    awaitingSince: null,
    unread: true,
    overridden: false,
    messages: [{ id: 'huge', body: 'x'.repeat(1000), bodyHtml: '<p>huge</p>' }],
    lastMessage: {
      id: 'm1',
      kind: 'comment',
      prKey: 'p',
      at: '2026-01-01T00:00:00Z',
      actor: { login: 'anna', kind: 'user' },
      body: 'please look',
    },
    review: null,
    pr: { key: 'o/r#7', repo: 'o/r', number: 7, title, stats: { additions: 1, deletions: 2, changedFiles: 3 } },
    thread: { key: 'A', kind: 'code', path: 'src/client.ts', lineRange: { start: null, end: 42 }, isOutdated: false },
    ...extra,
  } as unknown as ThreadView
}

const parse = titleParserFor(null)

describe('threadCard', () => {
  it('says what happened on the thread', () => {
    const card = threadCard(view('Add retry'), 'me', parse)
    expect(card).toMatchObject({
      threadKey: 'A',
      prKey: 'o/r#7',
      title: 'Add retry',
      capitalize: false,
      kind: 'comment',
      preview: 'please look',
      at: '2026-01-01T00:00:00Z',
      unread: true,
      state: 'needs_you',
      reason: 'anna replied',
      outdated: false,
      inlineComments: 0,
      reviewStats: null,
    })
    expect(card.text).toContain('anna')
    expect(card.compactText).toContain('client.ts:42')
  })

  it('shows since when the thread waits, for a list sorted by that', () => {
    const waiting = view('Add retry', { awaitingSince: '2025-12-29T00:00:00Z' })
    expect(threadCard(waiting, 'me', parse, undefined, 'waiting').at).toBe('2025-12-29T00:00:00Z')
    expect(threadCard(waiting, 'me', parse).at).toBe('2026-01-01T00:00:00Z')
  })

  it('parses the title with the format in use', () => {
    expect(threadCard(view('fix(login): keep the session'), 'me', parse)).toMatchObject({
      title: 'keep the session',
      capitalize: true,
    })
  })

  it("carries the draft it's given", () => {
    expect(threadCard(view('x'), 'me', parse, 'queued').draft).toBe('queued')
  })

  it("counts a review's inline comments", () => {
    const review = { id: 'r', kind: 'review', prKey: 'p', at: 't', actor: null, inlineCommentCount: 4 }
    expect(threadCard(view('x', { review }), 'me', parse).inlineComments).toBe(4)
  })

  it('gives a review request its size, in place of a preview', () => {
    const card = threadCard(
      view('x', {
        lastMessage: null,
        thread: { key: 'A', kind: 'main', isOutdated: false },
        reviewRequest: { at: 't1', by: 'anna', again: false },
      }),
      'me',
      parse,
    )
    expect(card.kind).toBe('review_requested')
    expect(card.reviewStats).toEqual({ additions: 1, deletions: 2, changedFiles: 3 })
  })

  it('leaves message bodies out, as this crosses to the panel', () => {
    expect(JSON.stringify(threadCard(view('x'), 'me', parse))).not.toContain('huge')
  })
})

describe('prGroupHeader', () => {
  const pr = { repo: 'o/r', number: 7, title: 'fix: keep it', status: 'open' } as PullRequest

  it('shows the parsed title, and keeps the whole one for hovering', () => {
    expect(prGroupHeader(pr, parse, null)).toEqual({
      title: 'keep it',
      capitalize: true,
      number: 7,
      closed: false,
      fullTitle: 'o/r #7 fix: keep it',
      tone: null,
      approved: false,
    })
  })

  it('says when the PR is closed', () => {
    expect(prGroupHeader({ ...pr, status: 'closed' }, parse, null).closed).toBe(true)
  })

  it('carries where the PR stands, for its glyph', () => {
    const progress: PrProgress = {
      tone: 'action',
      label: 'Approved',
      people: [],
      waitingOn: [],
      approved: true,
      since: null,
    }
    expect(prGroupHeader(pr, parse, progress)).toMatchObject({ tone: 'action', approved: true })
  })
})
