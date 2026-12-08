import { describe, expect, it } from 'vitest'
import { mentionsLogin } from './mentions'
import { canReview, deriveRole, directRequest } from './roles'
import type { ConvEvent, PullRequest, PullSnapshot, Viewer } from './types'

const viewer: Viewer = { login: 'me', teams: ['acme/core'] }

function snap(pr: Partial<PullRequest> = {}, events: Partial<ConvEvent>[] = []): PullSnapshot {
  return {
    pr: {
      key: 'o/r#1',
      nodeId: 'n',
      repo: 'o/r',
      number: 1,
      title: '',
      url: '',
      author: { login: 'anna', kind: 'user' },
      isDraft: false,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'base',
      headRef: 'x',
      headOid: 'x',
      createdAt: '',
      updatedAt: '',
      assignees: [],
      labels: [],
      reviewRequests: [],
      status: 'open',
      merged: false,
      stats: null,
      signals: null,
      ...pr,
    },
    threads: [],
    events: events.map((e, i) => ({
      id: `e${i}`,
      kind: 'comment',
      prKey: 'o/r#1',
      at: '',
      actor: { login: 'anna', kind: 'user' },
      ...e,
    })),
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  }
}

describe('deriveRole', () => {
  it('mine beats everything else', () => {
    expect(
      deriveRole(
        snap({
          author: { login: 'ME', kind: 'user' },
          reviewRequests: [{ kind: 'user', login: 'me' }],
        }),
        viewer,
      ),
    ).toBe('mine')
  })

  it('reviewing when requested directly', () => {
    expect(deriveRole(snap({ reviewRequests: [{ kind: 'user', login: 'me' }] }), viewer)).toBe('reviewing')
  })

  it('reviewing when requested through a team', () => {
    expect(deriveRole(snap({ reviewRequests: [{ kind: 'team', slug: 'acme/core' }] }), viewer)).toBe('reviewing')
  })

  it('not reviewing for a team the viewer is not on', () => {
    expect(deriveRole(snap({ reviewRequests: [{ kind: 'team', slug: 'acme/web' }] }), viewer)).toBe('other')
  })

  it('reviewing with comments pending in a review the viewer started', () => {
    const comment = { id: 'c', threadKey: null, path: 'a.ts', line: 1, body: '', bodyHtml: '', url: '' }
    expect(deriveRole({ ...snap(), pendingReview: { id: 'R', comments: [comment] } }, viewer)).toBe('reviewing')
    expect(deriveRole({ ...snap(), pendingReview: { id: 'R', comments: [] } }, viewer)).toBe('other')
  })

  it('reviewing after submitting a review, even without a request', () => {
    expect(deriveRole(snap({}, [{ kind: 'review', actor: { login: 'me', kind: 'user' } }]), viewer)).toBe('reviewing')
  })

  it('involved when commented, mentioned or assigned', () => {
    expect(deriveRole(snap({}, [{ actor: { login: 'me', kind: 'user' } }]), viewer)).toBe('involved')
    expect(deriveRole(snap({}, [{ body: 'cc @me' }]), viewer)).toBe('involved')
    expect(deriveRole(snap({ assignees: ['me'] }), viewer)).toBe('involved')
  })

  it('other for everything else', () => {
    expect(deriveRole(snap({}, [{ body: 'hello @someone' }]), viewer)).toBe('other')
  })

  it('tolerates a deleted author', () => {
    expect(deriveRole(snap({ author: null }), viewer)).toBe('other')
  })
})

describe('directRequest', () => {
  const me = { login: 'me', kind: 'user' } as const
  const requested = { reviewRequests: [{ kind: 'user', login: 'me' } as const] }
  const withEvents = (events: Partial<ConvEvent>[]) => ({
    ...snap(requested, events),
    reviewRequestedAt: { me: 't1' },
  })

  it('is a second look after a review', () => {
    const review = { kind: 'review', actor: me, reviewState: 'COMMENTED', body: 'Some thoughts', at: 't0' } as const
    expect(directRequest(withEvents([review]), viewer)?.again).toBe(true)
  })

  it('stays the first look, and open, after a lone inline comment', () => {
    const inline = { kind: 'review', actor: me, reviewState: 'COMMENTED', body: '', at: 't2' } as const
    expect(directRequest(withEvents([inline]), viewer)).toMatchObject({ at: 't1', again: false })
  })
})

describe('mentionsLogin', () => {
  it.each([
    ['@me', true],
    ['hey @ME can you look', true],
    ['(@me)', true],
    ['@me, thanks', true],
    ['@me.', true],
    ['@mel', false],
    ['@me-too', false],
    ['foo@me', false],
    ['a.b@me.com', false],
    ['@acme/me', false],
    ['`@me`', false],
    ['```\n@me\n```', false],
    ['```\nunterminated @me', false],
  ])('%s → %s', (body, expected) => {
    expect(mentionsLogin(body, 'me')).toBe(expected)
  })

  it('handles missing bodies', () => {
    expect(mentionsLogin(undefined, 'me')).toBe(false)
  })
})

describe('canReview', () => {
  it("allows reviewing someone else's open PR only", () => {
    expect(canReview(snap().pr, viewer)).toBe(true)
    expect(canReview(snap({ author: { login: 'ME', kind: 'user' } }).pr, viewer)).toBe(false)
    expect(canReview(snap({ status: 'closed' }).pr, viewer)).toBe(false)
    expect(canReview(snap().pr, null)).toBe(false)
  })
})
