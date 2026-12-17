import { describe, expect, it } from 'vitest'
import { GitHubAdapter } from './adapter'
import { adapterWith, statusOf } from './fakeTransport'
import {
  mapActivity,
  mapActor,
  mapCheckDetail,
  mapChecks,
  mapPull,
  mapPullFile,
  mapReactors,
  mapRestPull,
  mapSignals,
  mapViewedFiles,
  type RawCheckContext,
  type RawCommit,
  type RawPull,
  type RawRestPull,
  type RawThread,
} from './mapping'
import type { Transport, TransportResponse } from './transport'

const rawMessage = {
  viewerCanUpdate: true,
  viewerCanReact: true,
  lastEditedAt: null,
  reactionGroups: null,
}

function rawPull(extra: Partial<RawPull> = {}): RawPull {
  return {
    id: 'PR1',
    number: 7,
    title: 'T',
    url: 'https://github.com/o/r/pull/7',
    isDraft: false,
    isCrossRepository: false,
    state: 'OPEN',
    merged: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    body: '',
    bodyHTML: '',
    additions: 1,
    deletions: 2,
    changedFiles: 3,
    locked: false,
    closedAt: null,
    baseRefName: 'main',
    baseRefOid: 'def',
    headRefName: 'feat',
    headRefOid: 'abc',
    author: { login: 'anna', __typename: 'User' },
    repository: { nameWithOwner: 'o/r' },
    assignees: { nodes: [{ login: 'ben' }] },
    labels: { nodes: [] },
    reviewRequests: {
      nodes: [
        { requestedReviewer: { __typename: 'User', login: 'me' } },
        { requestedReviewer: { __typename: 'Team', combinedSlug: 'o/core' } },
        { requestedReviewer: null },
      ],
    },
    reviewThreads: { nodes: [] },
    comments: { nodes: [] },
    reviews: { nodes: [] },
    timelineItems: { nodes: [] },
    ...rawMessage,
    ...extra,
  }
}

const rawThread = (extra: Partial<RawThread> = {}): RawThread => ({
  id: 'T1',
  isResolved: false,
  isOutdated: true,
  path: 'a.ts',
  line: null,
  startLine: null,
  originalLine: 12,
  originalStartLine: 10,
  diffSide: 'RIGHT',
  startDiffSide: null,
  subjectType: 'LINE',
  viewerCanReply: true,
  viewerCanResolve: true,
  viewerCanUnresolve: false,
  comments: {
    nodes: [
      {
        id: 'C1',
        author: { login: 'cursor', __typename: 'Bot' },
        createdAt: '2026-01-01T10:00:00Z',
        body: 'b',
        bodyHTML: '<p>b</p>',
        diffHunk: '@@ -1 +1 @@',
        url: 'u',
        state: 'SUBMITTED',
        isMinimized: false,
        viewerCanDelete: true,
        pullRequestReview: null,
        originalCommit: null,
        ...rawMessage,
      },
    ],
  },
  ...extra,
})

describe('mapActor', () => {
  it('uses one spelling for bots across GraphQL and REST', () => {
    expect(mapActor({ login: 'cursor', __typename: 'Bot' })).toEqual({ login: 'cursor', kind: 'bot' })
    expect(mapActor({ login: 'cursor[bot]', type: 'Bot' })).toEqual({ login: 'cursor', kind: 'bot' })
    expect(mapActor({ login: 'anna', type: 'User' })).toEqual({ login: 'anna', kind: 'user' })
    expect(mapActor(null)).toBeNull()
  })
})

describe('mapReactors', () => {
  it('lists logins per reaction, skipping reactors with none to show', () => {
    expect(
      mapReactors([
        { content: 'THUMBS_UP', reactors: { nodes: [{ login: 'ada' }, null, {}, { login: 'github-actions' }] } },
        { content: 'HEART', reactors: { nodes: null } },
      ]),
    ).toEqual({ THUMBS_UP: ['ada', 'github-actions'], HEART: [] })
  })

  it("has nothing for a message that's gone", () => {
    expect(mapReactors(null)).toEqual({})
  })
})

describe('mapPull', () => {
  it('always creates a main thread, which can never be resolved', () => {
    const { threads } = mapPull(rawPull())
    expect(threads).toHaveLength(1)
    expect(threads[0]).toMatchObject({ key: 'o/r#7:main', kind: 'main', can: { reply: true, resolve: false } })
  })

  it('maps labels from the summary, skipping missing nodes', () => {
    const labels = {
      nodes: [{ id: 'L9', name: 'docs', color: '0075CA' }, null, { id: 'L1', name: 'bug', color: 'd73a4a' }],
    }
    expect(mapPull(rawPull({ labels })).pr.labels).toEqual([
      { id: 'L1', name: 'bug', color: 'd73a4a' },
      { id: 'L9', name: 'docs', color: '0075ca' },
    ])
  })

  it('maps people, branches and stats', () => {
    const { pr, detailUpdatedAt } = mapPull(rawPull())
    expect(pr).toMatchObject({
      key: 'o/r#7',
      assignees: ['ben'],
      reviewRequests: [
        { kind: 'user', login: 'me' },
        { kind: 'team', slug: 'o/core' },
      ],
      baseRef: 'main',
      baseOid: 'def',
      stats: { additions: 1, deletions: 2, changedFiles: 3 },
      status: 'open',
    })
    expect(detailUpdatedAt).toBe(pr.updatedAt)
  })

  it('keeps whether a closed PR was merged', () => {
    expect(mapPull(rawPull({ state: 'MERGED', merged: true })).pr).toMatchObject({ status: 'closed', merged: true })
    expect(mapPull(rawPull({ state: 'CLOSED' })).pr).toMatchObject({ status: 'closed', merged: false })
  })

  it('reads who merged a PR', () => {
    const raw = rawPull({
      state: 'MERGED',
      merged: true,
      closedAt: '2026-01-03T00:00:00Z',
      mergedBy: { login: 'ben', __typename: 'User' },
    })

    expect(mapPull(raw).pr.closedBy).toEqual({ login: 'ben', kind: 'user' })
  })

  it('reads who closed a PR from its closing event', () => {
    const raw = rawPull({
      state: 'CLOSED',
      closedAt: '2026-01-03T00:00:00Z',
      mergedBy: null,
      closedEvents: { nodes: [{ actor: { login: 'lucy', __typename: 'User' } }] },
    })

    expect(mapPull(raw).pr.closedBy).toEqual({ login: 'lucy', kind: 'user' })
  })

  it('has nobody who closed an open PR', () => {
    expect(mapPull(rawPull()).pr.closedBy).toBeNull()
  })

  it('adds a description event only when there is a description', () => {
    expect(mapPull(rawPull()).events).toEqual([])
    const { events } = mapPull(rawPull({ body: 'hi', bodyHTML: '<p>hi</p>' }))
    expect(events[0]).toMatchObject({ kind: 'description', threadKey: 'o/r#7:main', body: 'hi' })
  })

  it('maps a code thread and falls back to original lines when outdated', () => {
    const { threads, events } = mapPull(rawPull({ reviewThreads: { nodes: [rawThread()] } }))
    const thread = threads.find(t => t.kind === 'code')!
    expect(thread).toMatchObject({
      key: 'o/r#7:t:T1',
      remoteId: 'T1',
      isOutdated: true,
      lineRange: { start: 10, end: 12 },
      diffHunk: '@@ -1 +1 @@',
      can: { reply: true, resolve: true, unresolve: false },
    })
    expect(events[0]).toMatchObject({ threadKey: thread.key, actor: { login: 'cursor', kind: 'bot' } })
  })

  it('links a code comment to the review it was submitted with', () => {
    const linked = rawThread()
    linked.comments.nodes[0]!.pullRequestReview = { id: 'R1' }
    expect(mapPull(rawPull({ reviewThreads: { nodes: [linked] } })).events[0]).toMatchObject({
      id: 'C1',
      reviewId: 'R1',
    })
    expect(mapPull(rawPull({ reviewThreads: { nodes: [rawThread()] } })).events[0]!.reviewId).toBeUndefined()
  })

  it('reads which side and lines a thread is on', () => {
    const placeOfRaw = (extra: Partial<RawThread>) =>
      mapPull(rawPull({ reviewThreads: { nodes: [rawThread({ isOutdated: false, ...extra })] } })).threads.find(
        t => t.kind === 'code',
      )!.place

    expect(placeOfRaw({ diffSide: 'LEFT', line: 26, startLine: null })).toEqual({
      subject: 'lines',
      side: 'old',
      startSide: 'old',
      start: 26,
      end: 26,
    })
    expect(placeOfRaw({ diffSide: 'RIGHT', startDiffSide: 'RIGHT', startLine: 64, line: 65 })).toEqual({
      subject: 'lines',
      side: 'new',
      startSide: 'new',
      start: 64,
      end: 65,
    })
    expect(placeOfRaw({ subjectType: 'FILE', line: null })).toEqual({ subject: 'file' })
    expect(placeOfRaw({ line: null, isOutdated: true })).toBeNull()
  })

  it('comment events carry the commit they were written on', () => {
    const t = rawThread()
    t.comments.nodes[0]!.originalCommit = { oid: 'c1' }
    const { events } = mapPull(rawPull({ reviewThreads: { nodes: [t] } }))
    expect(events.find(e => e.kind === 'comment')!.commit).toBe('c1')
  })

  it('review events carry their commit', () => {
    const { events } = mapPull(
      rawPull({ reviews: { nodes: [review('R1', 'hi', 'COMMENTED', { commit: { oid: 'r1' } })] } }),
    )
    expect(events.find(e => e.kind === 'review')!.commit).toBe('r1')
  })

  it('a line thread keeps its original range', () => {
    const rangeOf = (extra: Partial<RawThread>) =>
      mapPull(rawPull({ reviewThreads: { nodes: [rawThread(extra)] } })).threads.find(t => t.kind === 'code')!
        .originalRange

    expect(rangeOf({ originalStartLine: 10, originalLine: 12 })).toEqual({ start: 10, end: 12 })
    expect(rangeOf({ originalStartLine: null, originalLine: 7 })).toEqual({ start: 7, end: 7 })
    expect(rangeOf({ diffSide: 'LEFT' })).toBeNull()
    expect(rangeOf({ subjectType: 'FILE' })).toBeNull()
  })

  it('base ref events become base changes', () => {
    const { baseChanges, events } = mapPull(
      rawPull({
        baseRefEvents: {
          nodes: [
            {
              __typename: 'BaseRefForcePushedEvent',
              createdAt: 't1',
              beforeCommit: { oid: 'a' },
              afterCommit: { oid: 'b' },
            },
            { __typename: 'BaseRefChangedEvent', createdAt: 't2', previousRefName: 'feat-a', currentRefName: 'main' },
          ],
        },
      }),
    )
    expect(baseChanges).toEqual([
      { kind: 'force_push', at: 't1', before: 'a', after: 'b' },
      { kind: 'retarget', at: 't2', from: 'feat-a', to: 'main' },
    ])
    expect(events).toEqual([])
  })

  it('makes a thread of a comment that so far exists only in the pending review, which nobody can answer yet', () => {
    const pending = rawThread({ isOutdated: false, line: 5, diffSide: 'LEFT' })
    pending.comments.nodes[0]!.state = 'PENDING'
    const { threads, events } = mapPull(
      rawPull({ reviewThreads: { nodes: [pending] }, reviews: { nodes: [review('R1', '', 'PENDING')] } }),
    )
    const [thread] = threads.filter(t => t.kind === 'code')

    expect(thread).toMatchObject({
      place: { subject: 'lines', side: 'old', startSide: 'old', start: 5, end: 5 },
      can: { reply: false, resolve: false, unresolve: false },
    })
    expect(events).toMatchObject([{ threadKey: thread!.key, pending: true, body: 'b', bodyHtml: '<p>b</p>' }])
  })

  it('keeps a pending reply in its thread, marked, with no reactions', () => {
    const t = rawThread()
    const reply = { ...t.comments.nodes[0]!, id: 'C2', state: 'PENDING', createdAt: '2026-01-02T10:00:00Z' }
    t.comments.nodes.push(reply)
    const { threads, events } = mapPull(
      rawPull({ reviewThreads: { nodes: [t] }, reviews: { nodes: [review('R1', '', 'PENDING')] } }),
    )
    expect(threads.filter(th => th.kind === 'code')).toHaveLength(1)
    expect(events.map(e => [e.id, e.pending ?? false])).toEqual([
      ['C1', false],
      ['C2', true],
    ])
    expect(events[1]!.remote?.can.react).toBe(false)
  })

  it('drops pending comments a discarded review left behind', () => {
    const t = rawThread()
    t.comments.nodes.push({ ...t.comments.nodes[0]!, id: 'C2', state: 'PENDING' })
    const { events, pendingReview } = mapPull(rawPull({ reviewThreads: { nodes: [t] } }))
    expect(events.map(e => e.id)).toEqual(['C1'])
    expect(pendingReview).toBeNull()

    const alone = rawThread()
    alone.comments.nodes[0]!.state = 'PENDING'
    const left = mapPull(rawPull({ reviewThreads: { nodes: [alone] } }))
    expect(left.threads.filter(thread => thread.kind === 'code')).toEqual([])
    expect(left.events).toEqual([])
  })

  const review = (id: string, body: string, state = 'COMMENTED', extra = {}) => ({
    id,
    state,
    body,
    bodyHTML: body,
    author: { login: 'anna' },
    submittedAt: 't',
    createdAt: 't0',
    url: 'u',
    isMinimized: false,
    comments: { totalCount: 0 },
    commit: null,
    ...rawMessage,
    ...extra,
  })

  it('keeps how many inline comments a review has', () => {
    const { events } = mapPull(
      rawPull({ reviews: { nodes: [review('R1', '', 'COMMENTED', { comments: { totalCount: 3 } })] } }),
    )
    expect(events[0]!.inlineCommentCount).toBe(3)
  })

  describe('what a message can be acted on with', () => {
    const issueComment = {
      id: 'IC1',
      author: { login: 'anna' },
      createdAt: 't',
      body: 'hi',
      bodyHTML: 'hi',
      url: 'u',
      isMinimized: false,
      viewerCanDelete: true,
      ...rawMessage,
    }

    it('acts on the PR for its description, which can’t be deleted', () => {
      const { events } = mapPull(rawPull({ body: 'hi', bodyHTML: 'hi' }))
      expect(events[0]!.remote).toEqual({ kind: 'pull', id: 'PR1', can: { edit: true, delete: false, react: true } })
    })

    it('tells issue comments from review comments, which change differently', () => {
      const { events } = mapPull(
        rawPull({ comments: { nodes: [issueComment] }, reviewThreads: { nodes: [rawThread()] } }),
      )
      expect(events.map(e => [e.id, e.remote?.kind])).toEqual([
        ['IC1', 'issue_comment'],
        ['C1', 'review_comment'],
      ])
      expect(events.every(e => e.remote?.can.delete)).toBe(true)
    })

    it('never offers to delete a submitted review, whatever the host says', () => {
      const { events } = mapPull(
        rawPull({ reviews: { nodes: [review('R1', 'text', 'APPROVED', { viewerCanDelete: true })] } }),
      )
      expect(events[0]!.remote).toEqual({ kind: 'review', id: 'R1', can: { edit: true, delete: false, react: true } })
    })

    it('follows the host on what the viewer may do', () => {
      const comment = { ...issueComment, viewerCanUpdate: false, viewerCanDelete: false, viewerCanReact: false }
      const { events } = mapPull(rawPull({ comments: { nodes: [comment] } }))
      expect(events[0]!.remote?.can).toEqual({ edit: false, delete: false, react: false })
    })

    it('keeps only reactions someone used, and when it was edited', () => {
      const comment = {
        ...issueComment,
        lastEditedAt: '2026-01-03T00:00:00Z',
        reactionGroups: [
          { content: 'THUMBS_UP' as const, viewerHasReacted: true, reactors: { totalCount: 2 } },
          { content: 'HEART' as const, viewerHasReacted: false, reactors: { totalCount: 0 } },
        ],
      }
      const { events } = mapPull(rawPull({ comments: { nodes: [comment] } }))
      expect(events[0]!.reactions).toEqual([{ content: 'THUMBS_UP', count: 2, viewerReacted: true }])
      expect(events[0]!.editedAt).toBe('2026-01-03T00:00:00Z')
    })
  })

  it('makes a thread for each review with text, and for each verdict without any', () => {
    const { threads, events } = mapPull(
      rawPull({
        reviews: {
          nodes: [
            review('R1', 'looks off'),
            review('R2', 'ship it', 'APPROVED'),
            review('R3', '   ', 'APPROVED'),
            review('R4', '', 'CHANGES_REQUESTED'),
            review('R5', '', 'DISMISSED'),
          ],
        },
      }),
    )
    expect(threads.filter(t => t.kind === 'review_summary').map(t => t.key)).toEqual([
      'o/r#7:r:R1',
      'o/r#7:r:R2',
      'o/r#7:r:R3',
      'o/r#7:r:R4',
      'o/r#7:r:R5',
    ])
    expect(threads[1]!.can.resolve).toBe(false)
    expect(events.map(e => e.reviewState)).toEqual([
      'COMMENTED',
      'APPROVED',
      'APPROVED',
      'CHANGES_REQUESTED',
      'DISMISSED',
    ])
  })

  it('records but makes no thread for a review that only wraps inline comments', () => {
    const { threads, events } = mapPull(rawPull({ reviews: { nodes: [review('R1', '  ')] } }))
    expect(threads.map(t => t.kind)).toEqual(['main'])
    expect(events.map(e => [e.id, e.threadKey])).toEqual([['R1', undefined]])
  })

  it("keeps the viewer's pending review apart", () => {
    const { pendingReview } = mapPull(rawPull({ reviews: { nodes: [review('R1', '', 'PENDING')] } }))
    expect(pendingReview).toEqual({ id: 'R1' })
    expect(mapPull(rawPull({})).pendingReview).toBeNull()
  })

  it('leaves out pending reviews, and makes no thread for hidden ones', () => {
    const { threads, events } = mapPull(
      rawPull({
        reviews: { nodes: [review('R1', 'draft', 'PENDING'), review('R2', 'spam', 'APPROVED', { isMinimized: true })] },
      }),
    )
    expect(threads.map(t => t.kind)).toEqual(['main'])
    expect(events.map(e => [e.id, e.threadKey])).toEqual([['R2', undefined]])
  })

  it('keeps the latest time each reviewer was asked, by lowercase login', () => {
    const { reviewRequestedAt } = mapPull(
      rawPull({
        reviewRequestEvents: {
          nodes: [
            { createdAt: 't1', requestedReviewer: { login: 'Anna' } },
            { createdAt: 't2', requestedReviewer: { combinedSlug: 'o/Team' } },
            { createdAt: 't3', requestedReviewer: { login: 'anna' } },
            { createdAt: 't4', requestedReviewer: null },
            null,
          ],
        },
      }),
    )
    expect(reviewRequestedAt).toEqual({ anna: 't3', 'o/team': 't2' })
  })

  it('keeps who last asked each reviewer, if anyone is known to have', () => {
    const { reviewRequestedBy } = mapPull(
      rawPull({
        reviewRequestEvents: {
          nodes: [
            { createdAt: 't1', actor: { login: 'lucy' }, requestedReviewer: { login: 'Anna' } },
            { createdAt: 't2', actor: { login: 'evan' }, requestedReviewer: { login: 'anna' } },
            { createdAt: 't3', actor: { login: 'renovate[bot]' }, requestedReviewer: { combinedSlug: 'o/Team' } },
            { createdAt: 't4', actor: null, requestedReviewer: { login: 'ben' } },
            { createdAt: 't5', requestedReviewer: { login: 'carla' } },
            { createdAt: 't6', actor: { login: 'evan' }, requestedReviewer: null },
          ],
        },
      }),
    )
    expect(reviewRequestedBy).toEqual({ anna: 'evan', 'o/team': 'renovate' })
  })

  it('maps commits and force-pushes as PR-wide events', () => {
    const { events } = mapPull(
      rawPull({
        timelineItems: {
          nodes: [
            { __typename: 'PullRequestCommit', commit: { oid: 'a', committedDate: 't1' } },
            {
              __typename: 'HeadRefForcePushedEvent',
              createdAt: 't2',
              actor: { login: 'anna' },
              beforeCommit: { oid: 'a' },
              afterCommit: { oid: 'b' },
            },
          ],
        },
      }),
    )
    expect(events[0]).toMatchObject({ kind: 'push', commit: 'a', at: 't1', atApprox: true })
    expect(events[1]).toMatchObject({ kind: 'force_push', commit: 'b', replacedCommit: 'a', at: 't2' })
    expect(events.every(e => e.threadKey === undefined)).toBe(true)
  })

  it('tolerates a deleted author', () => {
    expect(mapPull(rawPull({ author: null })).pr.author).toBeNull()
  })

  it('does not offer replies on a locked PR', () => {
    expect(mapPull(rawPull({ locked: true })).threads[0]!.can.reply).toBe(false)
  })
})

describe('mapRestPull', () => {
  const raw: RawRestPull = {
    node_id: 'PR1',
    number: 7,
    title: 'T',
    html_url: 'h',
    draft: true,
    state: 'open',
    created_at: 'c',
    updated_at: 'u',
    user: { login: 'dependabot[bot]', type: 'Bot' },
    assignees: [{ login: 'ben' }],
    requested_reviewers: [{ login: 'me' }],
    requested_teams: [{ slug: 'core' }],
    head: { ref: 'feat', sha: 'abc', repo: { full_name: 'o/r' } },
    base: { ref: 'main', sha: 'def', repo: { full_name: 'o/r' } },
  }

  it('gives the sidebar what it needs before any detail fetch', () => {
    expect(mapRestPull(raw)).toMatchObject({
      key: 'o/r#7',
      author: { login: 'dependabot', kind: 'bot' },
      isDraft: true,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'def',
      reviewRequests: [
        { kind: 'user', login: 'me' },
        { kind: 'team', slug: 'o/core' },
      ],
      stats: null,
    })
  })

  it('maps labels by node id, sorted by name, with a colour GitHub could not mean replaced', () => {
    const labels = [
      { node_id: 'L2', name: 'needs QA', color: 'FBCA04' },
      { node_id: 'L1', name: 'Bug', color: 'd73a4a' },
      { node_id: 'L3', name: 'odd', color: 'red; x' },
    ]
    expect(mapRestPull({ ...raw, labels }).labels).toEqual([
      { id: 'L1', name: 'Bug', color: 'd73a4a' },
      { id: 'L2', name: 'needs QA', color: 'fbca04' },
      { id: 'L3', name: 'odd', color: 'ededed' },
    ])
  })

  it('has no labels when the list leaves them out', () => {
    expect(mapRestPull(raw).labels).toEqual([])
  })

  it('spots forks, including deleted ones', () => {
    expect(mapRestPull({ ...raw, head: { ...raw.head, repo: { full_name: 'x/r' } } }).isCrossRepository).toBe(true)
    expect(mapRestPull({ ...raw, head: { ...raw.head, repo: null } }).isCrossRepository).toBe(true)
  })
})

describe('mapActivity', () => {
  it('keeps pushes and drops other activity', () => {
    const items = mapActivity([
      { activity_type: 'push', timestamp: 't1', before: 'z', after: 'a', actor: { login: 'anna' } },
      { activity_type: 'force_push', timestamp: 't2', before: 'a', after: 'b', actor: null },
      { activity_type: 'branch_deletion', timestamp: 't3', before: 'b', after: '0'.repeat(40), actor: null },
    ])
    expect(items).toEqual([
      { at: 't1', after: 'a', before: 'z', actor: 'anna', forced: false },
      { at: 't2', after: 'b', before: 'a', actor: null, forced: true },
    ])
  })

  it('reads the push that created the branch as a plain push', () => {
    const created = { activity_type: 'branch_creation', timestamp: 't1', before: '0'.repeat(40), after: 'a' }
    expect(mapActivity([{ ...created, actor: { login: 'anna' } }])).toEqual([
      { at: 't1', after: 'a', before: null, actor: 'anna', forced: false },
    ])
  })
})

describe('activity before', () => {
  const raw = { activity_type: 'force_push', timestamp: 't', before: 'a', after: 'b', actor: { login: 'jonas' } }

  it('activity keeps the head a push replaced', () => {
    expect(mapActivity([raw])[0]!.before).toBe('a')
    expect(mapActivity([{ ...raw, before: '0'.repeat(40) }])[0]!.before).toBeNull()
  })
})

describe('mapPullFile', () => {
  const raw = { filename: 'b.ts', status: 'modified', additions: 2, deletions: 1, sha: 'abc', patch: '@@ -1 +1 @@' }

  it('maps a changed file', () => {
    expect(mapPullFile(raw)).toEqual({
      path: 'b.ts',
      previousPath: null,
      status: 'modified',
      additions: 2,
      deletions: 1,
      blobSha: 'abc',
      patch: '@@ -1 +1 @@',
    })
  })

  it('keeps where a renamed file was', () => {
    expect(mapPullFile({ ...raw, status: 'renamed', previous_filename: 'a.ts' })).toMatchObject({
      status: 'renamed',
      previousPath: 'a.ts',
    })
  })

  it('has no blob for a removed file, and no patch where GitHub left it out', () => {
    expect(mapPullFile({ ...raw, patch: undefined, status: 'removed' })).toMatchObject({
      status: 'removed',
      blobSha: null,
      patch: null,
    })
  })

  it('counts a copy as added and a mode change as modified', () => {
    expect(mapPullFile({ ...raw, status: 'copied' }).status).toBe('added')
    expect(mapPullFile({ ...raw, status: 'changed' }).status).toBe('modified')
  })
})

describe('findPullsByBranch', () => {
  const summary = (id: string, number: number, isCrossRepository: boolean) => ({
    id,
    number,
    isCrossRepository,
    title: 'fix(a): Do it',
    url: `https://github.com/o/r/pull/${number}`,
    isDraft: false,
    state: 'MERGED',
    merged: true,
    closedAt: '2026-10-06T13:23:53Z',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-07T00:00:00Z',
    additions: 1,
    deletions: 2,
    changedFiles: 1,
    baseRefName: 'main',
    baseRefOid: 'b'.repeat(40),
    headRefName: 'feat/$(x)',
    headRefOid: 'a'.repeat(40),
    author: { login: 'anna', __typename: 'User' },
    repository: { nameWithOwner: 'o/r' },
    assignees: { nodes: [] },
    labels: { nodes: [] },
    reviewRequests: { nodes: [] },
  })

  it("asks for each branch by variable, in one request, and keeps only this repo's PRs", async () => {
    const { adapter, requests } = adapterWith(() => ({
      body: JSON.stringify({
        data: {
          repository: {
            b0: { nodes: [summary('FORK', 7, true), summary('OURS', 6, false)] },
            b1: { nodes: [] },
          },
        },
      }),
    }))
    const found = await adapter.findPullsByBranch('o/r', ['feat/$(x)', 'none'])
    expect(found.map(pr => [pr.key, pr.status, pr.merged, pr.closedAt])).toEqual([
      ['o/r#6', 'closed', true, '2026-10-06T13:23:53Z'],
    ])
    expect(requests).toHaveLength(1)
    const lookup = JSON.parse(requests[0]!.body!) as { query: string; variables: Record<string, string> }
    expect(lookup.variables).toEqual({ owner: 'o', name: 'r', b0: 'feat/$(x)', b1: 'none' })
    expect(lookup.query).not.toContain('feat/')
    expect(lookup.query).not.toContain('reviewThreads')
  })

  it('asks nothing for no branches', async () => {
    const { adapter, requests } = adapterWith(() => ({}))
    expect(await adapter.findPullsByBranch('o/r', [])).toEqual([])
    expect(requests).toHaveLength(0)
  })
})

describe('mapViewedFiles', () => {
  it("reads each path's state, skipping missing nodes", () => {
    expect(
      mapViewedFiles([
        { path: 'a', viewerViewedState: 'VIEWED' },
        null,
        { path: 'b', viewerViewedState: 'DISMISSED' },
        { path: 'c', viewerViewedState: 'UNVIEWED' },
      ]),
    ).toEqual({ a: 'viewed', b: 'dismissed', c: 'unviewed' })
  })
})

describe('mapSignals', () => {
  const run = (
    workflow: string | null,
    name: string,
    conclusion: string | null,
    startedAt: string | null = '2026-01-01T00:00:00Z',
    status = 'COMPLETED',
  ): Extract<RawCheckContext, { __typename: 'CheckRun' }> => ({
    __typename: 'CheckRun',
    id: `run-${name}`,
    name,
    status,
    conclusion,
    startedAt,
    url: `https://github.com/o/r/runs/${name}`,
    checkSuite: { app: { slug: 'github-actions' }, workflowRun: workflow ? { workflow: { name: workflow } } : null },
  })
  const earlier = '2026-01-01T00:00:00Z'
  const later = '2026-01-01T00:01:00Z'
  const nobody = { reviewDecision: null, mergeable: 'UNKNOWN' }

  it("maps review and conflicts, and doesn't guess at unknown values", () => {
    expect(mapSignals({ reviewDecision: 'CHANGES_REQUESTED', mergeable: 'CONFLICTING' }, [])).toEqual({
      reviewDecision: 'changes_requested',
      mergeable: 'conflicting',
      checks: null,
    })
    expect(mapSignals(nobody, [])).toEqual({ reviewDecision: null, mergeable: 'unknown', checks: null })
  })

  it('counts each state, for check runs and commit statuses alike', () => {
    const checks = mapChecks([
      run('a', 'ok', 'SUCCESS'),
      run('a', 'bad', 'FAILURE'),
      run('a', 'skip', 'SKIPPED'),
      run('a', 'stop', 'CANCELLED'),
      run('a', 'busy', null, earlier, 'IN_PROGRESS'),
      { __typename: 'StatusContext', context: 'ci/old', state: 'ERROR', targetUrl: null },
      { __typename: 'StatusContext', context: 'ci/wait', state: 'PENDING', targetUrl: null },
    ])
    expect(checks).toMatchObject({ state: 'pending', total: 7, passed: 1, failed: 2, cancelled: 1, pending: 2 })
  })

  it('says checks still run before saying any failed, and fail once nothing runs', () => {
    const busy = run('ci', 'busy', null, earlier, 'IN_PROGRESS')
    const bad = run('ci', 'bad', 'FAILURE')
    const stop = run('ci', 'stop', 'CANCELLED')
    expect(mapChecks([busy, bad, stop])?.state).toBe('pending')
    expect(mapChecks([busy, stop])?.state).toBe('pending')
    expect(mapChecks([bad, stop])?.state).toBe('failure')
    expect(mapChecks([stop, run('ci', 'ok', 'SUCCESS')])?.state).toBe('cancelled')
  })

  it("says checks wait once nothing runs, and that one still waiting isn't running", () => {
    const deploy = run('ci', 'deploy', null, earlier, 'WAITING')
    const required = {
      __typename: 'StatusContext',
      context: 'ci/required',
      state: 'EXPECTED',
      targetUrl: null,
    } as const
    expect(mapChecks([deploy, required, run('ci', 'ok', 'SUCCESS')])).toMatchObject({
      state: 'waiting',
      pending: 0,
      waiting: 2,
    })
    expect(mapChecks([required, run('ci', 'busy', null, earlier, 'IN_PROGRESS')])).toMatchObject({
      state: 'pending',
      pending: 1,
      waiting: 1,
    })
  })

  it('keeps only the latest run of a job, in whichever order they come', () => {
    expect(mapChecks([run('a', 'test', 'CANCELLED', earlier), run('a', 'test', 'SUCCESS', later)])).toMatchObject({
      state: 'success',
      total: 1,
      passed: 1,
      failed: 0,
      cancelled: 0,
      pending: 0,
    })
    expect(mapChecks([run('a', 'test', 'SUCCESS', later), run('a', 'test', 'CANCELLED', earlier)])).toMatchObject({
      state: 'success',
      cancelled: 0,
    })
  })

  it('lists every check, with a link where there is one', () => {
    const checks = mapChecks([
      run('ci', 'lint', 'FAILURE'),
      run(null, 'vercel', 'SUCCESS'),
      run('ci', 'stop', 'CANCELLED'),
      run('ci', 'busy', null, null, 'QUEUED'),
      run('ci', 'skip', 'SKIPPED'),
      { __typename: 'StatusContext', context: 'ci/linked', state: 'PENDING', targetUrl: 'https://ci.example/1' },
      { __typename: 'StatusContext', context: 'ci/unlinked', state: 'SUCCESS', targetUrl: null },
    ])
    expect(checks!.items!.map(({ id, name, url, kind }) => ({ id, name, url, kind }))).toEqual([
      { id: 'run-lint', name: 'ci / lint', url: 'https://github.com/o/r/runs/lint', kind: 'failed' },
      { id: 'run-vercel', name: 'vercel', url: 'https://github.com/o/r/runs/vercel', kind: 'passed' },
      { id: 'run-stop', name: 'ci / stop', url: 'https://github.com/o/r/runs/stop', kind: 'cancelled' },
      { id: 'run-busy', name: 'ci / busy', url: 'https://github.com/o/r/runs/busy', kind: 'running' },
      { id: 'run-skip', name: 'ci / skip', url: 'https://github.com/o/r/runs/skip', kind: 'skipped' },
      { id: null, name: 'ci/linked', url: 'https://ci.example/1', kind: 'running' },
      { id: null, name: 'ci/unlinked', url: null, kind: 'passed' },
    ])
  })

  it.each([
    ['TIMED_OUT', 'timed_out'],
    ['STARTUP_FAILURE', 'startup_failure'],
    ['ACTION_REQUIRED', 'action_required'],
    ['ERROR', 'error'],
    ['FAILURE', undefined],
  ])('reads %s as failure type %s', (conclusion, failure) => {
    expect(mapChecks([run('a', 'test', conclusion)])!.items![0]).toMatchObject({ kind: 'failed', failure })
  })

  it('lists only the latest run of a job', () => {
    const retried = { ...run('a', 'test', 'FAILURE', later), id: 'run-2' }
    expect(mapChecks([run('a', 'test', 'FAILURE', earlier), retried])!.items!.map(check => check.id)).toEqual(['run-2'])
    expect(
      mapChecks([run('a', 'test', 'FAILURE', earlier), run('a', 'test', 'SUCCESS', later)])!.items!.map(
        check => check.kind,
      ),
    ).toEqual(['passed'])
  })

  it("takes a run that hasn't started as the newest", () => {
    expect(mapChecks([run('a', 'test', 'FAILURE', earlier), run('a', 'test', null, null, 'QUEUED')])).toMatchObject({
      state: 'pending',
      failed: 0,
      pending: 1,
    })
  })

  it('treats jobs of the same name in different workflows as different jobs', () => {
    expect(mapChecks([run('a', 'lint', 'SUCCESS'), run('b', 'lint', 'FAILURE')])).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
    })
  })

  it('tells jobs without a workflow apart by their app', () => {
    const other: RawCheckContext = {
      ...run(null, 'lint', 'FAILURE'),
      checkSuite: { app: { slug: 'other' }, workflowRun: null },
    }
    expect(mapChecks([run(null, 'lint', 'SUCCESS'), other])).toMatchObject({ total: 2 })
  })

  it("summarises a real PR the way the host's own UI does", () => {
    // Everything was cancelled and re-triggered a minute later, and one job was
    // cancelled both times. The rollup called this a failure with 40 cancelled.
    const jobs = Array.from({ length: 38 }, (_, i) => `job-${i}`)
    const skipped = Array.from({ length: 4 }, (_, i) => `skipped-${i}`)
    const checks = mapChecks([
      ...[...jobs, ...skipped].map(job => run(job, 'lint-and-test', 'CANCELLED', earlier)),
      ...jobs.map(job => run(job, 'lint-and-test', 'SUCCESS', later)),
      ...skipped.map(job => run(job, 'lint-and-test', 'SKIPPED', later)),
      run('api', 'lint-and-test', 'CANCELLED', earlier),
      run('api', 'lint-and-test', 'CANCELLED', later),
      run(null, 'Graphite / mergeability_check', null, earlier, 'IN_PROGRESS'),
    ])
    expect(checks).toMatchObject({ state: 'cancelled', total: 43, passed: 38, failed: 0, cancelled: 1, pending: 0 })
  })

  it("leaves out Graphite's mergeability check", () => {
    const gate = run(null, 'Graphite / mergeability_check', null, earlier, 'IN_PROGRESS')
    expect(mapChecks([run('a', 'test', 'SUCCESS'), gate])).toMatchObject({ state: 'success', total: 1, pending: 0 })
    expect(mapChecks([gate])).toBeNull()
  })

  it('has no summary without checks', () => {
    expect(mapChecks([])).toBeNull()
  })
})

describe('mapCheckDetail', () => {
  const annotation = (
    message: string,
    annotationLevel = 'FAILURE',
    path = 'packages/vue/Transition.spec.ts',
    line = 1942,
  ) => ({ path, message, annotationLevel, location: { start: { line } } })
  const generic = annotation('Process completed with exit code 1.', 'FAILURE', '.github', 160)

  it('takes the first failed step, which is the one that broke', () => {
    const detail = mapCheckDetail({
      steps: {
        nodes: [
          { name: 'Install', conclusion: 'SUCCESS' },
          null,
          { name: 'Test (types)', conclusion: 'FAILURE' },
          { name: 'Parallel group', conclusion: 'FAILURE' },
        ],
      },
      annotations: null,
    })
    expect(detail).toEqual({ failedStep: 'Test (types)', message: null })
  })

  it('counts a step that timed out as failed', () => {
    const detail = mapCheckDetail({ steps: { nodes: [{ name: 'Slow', conclusion: 'TIMED_OUT' }] }, annotations: null })
    expect(detail.failedStep).toBe('Slow')
  })

  it('skips the generic exit code and notices to find the real message', () => {
    const detail = mapCheckDetail({
      steps: null,
      annotations: {
        nodes: [
          generic,
          annotation('The ubuntu-latest label will migrate', 'NOTICE'),
          annotation('AssertionError: expected\n\nExpected: "a"'),
        ],
      },
    })
    expect(detail.message).toEqual({ location: 'Transition.spec.ts:1942', text: 'AssertionError: expected' })
  })

  it('has no message when the generic one is all there is', () => {
    expect(mapCheckDetail({ steps: null, annotations: { nodes: [generic] } }).message).toBeNull()
  })
})

describe('uploadAttachment', () => {
  const file = { name: 'my shot.png', contentType: 'image/png', bytes: new Uint8Array([1, 2]) }
  const repoBody = (push: boolean) => JSON.stringify({ id: 42, permissions: { push } })

  function setup(response: Partial<TransportResponse>, push = true) {
    const gets: string[] = []
    const uploads: { query: URLSearchParams; bytes: Uint8Array }[] = []
    const transport: Transport = {
      request: async req => {
        gets.push(req.path)
        return { status: 200, headers: {}, body: repoBody(push) }
      },
      upload: async (query, bytes) => {
        uploads.push({ query: new URLSearchParams(query), bytes })
        return { status: 201, headers: {}, body: '{}', ...response }
      },
    }
    return { adapter: new GitHubAdapter(transport), gets, uploads }
  }

  const url = 'https://github.com/user-attachments/assets/1'

  it('sends the file with the repo’s numeric id, and returns the link', async () => {
    const { adapter, uploads } = setup({ body: JSON.stringify({ url }) })
    expect(await adapter.uploadAttachment('o/r', file)).toBe(url)
    expect(Object.fromEntries(uploads[0]!.query)).toEqual({
      name: 'my shot.png',
      content_type: 'image/png',
      repository_id: '42',
    })
    expect(uploads[0]!.bytes).toBe(file.bytes)
  })

  it('looks the repo up once', async () => {
    const { adapter, gets } = setup({ body: JSON.stringify({ url }) })
    await adapter.uploadAttachment('o/r', file)
    await adapter.uploadAttachment('o/r', file)
    expect(gets).toEqual(['/repos/o/r'])
  })

  it('sends nothing when the viewer can’t push, and checks again next time', async () => {
    const { adapter, gets, uploads } = setup({}, false)
    expect((await statusOf(adapter.uploadAttachment('o/r', file)))?.kind).toBe('not_found')
    await statusOf(adapter.uploadAttachment('o/r', file))
    expect(uploads).toEqual([])
    expect(gets).toHaveLength(2)
  })

  it('reads a 404 as no write access', async () => {
    const { adapter } = setup({ status: 404 })
    const error = await statusOf(adapter.uploadAttachment('o/r', file))
    expect(error?.kind).toBe('not_found')
    expect(error?.message).toContain('write access')
  })

  it('gives the reasons behind a 422', async () => {
    const { adapter } = setup({
      status: 422,
      body: JSON.stringify({
        message: 'Validation Failed',
        errors: [{ message: 'first reason' }, { message: 'second reason' }],
      }),
    })
    const error = await statusOf(adapter.uploadAttachment('o/r', file))
    expect(error?.kind).toBe('query')
    expect(error?.message).toBe('first reason; second reason')
  })

  it('passes on being rate limited', async () => {
    const { adapter } = setup({ status: 429, headers: { 'retry-after': '30' } })
    const error = await statusOf(adapter.uploadAttachment('o/r', file))
    expect(error?.kind).toBe('rate_limited')
    expect(error?.retryAfterMs).toBe(30_000)
  })

  it.each([
    ['no link', '{}'],
    ['a link that isn’t https', JSON.stringify({ url: 'javascript:alert(1)' })],
    ['something other than JSON', '<html>'],
  ])('refuses a response with %s', async (_, body) => {
    const { adapter } = setup({ body })
    expect((await statusOf(adapter.uploadAttachment('o/r', file)))?.kind).toBe('server')
  })

  it('reports a failed connection as such', async () => {
    const { adapter } = setup({})
    const transport = (adapter as unknown as { transport: Transport }).transport
    transport.upload = async () => {
      throw new Error('socket closed')
    }
    expect((await statusOf(adapter.uploadAttachment('o/r', file)))?.kind).toBe('network')
  })
})

describe('GitHubAdapter', () => {
  it("reads every page of a PR's files", async () => {
    const file = (filename: string) => ({
      filename,
      status: 'added',
      additions: 1,
      deletions: 0,
      sha: 'x',
      patch: '@@',
    })
    const pages: Partial<TransportResponse>[] = [
      { headers: { link: '<https://api.github.com/x?page=2>; rel="next"' }, body: JSON.stringify([file('a')]) },
      { headers: {}, body: JSON.stringify([file('b')]) },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => pages[page++]!)
    expect((await adapter.fetchPrFiles('o/r', 7)).map(f => f.path)).toEqual(['a', 'b'])
    expect(requests.map(r => r.path)).toEqual([
      '/repos/o/r/pulls/7/files?per_page=100&page=1',
      '/repos/o/r/pulls/7/files?per_page=100&page=2',
    ])
  })

  it('sends the etag and reports a 304', async () => {
    const { adapter, requests } = adapterWith(() => ({ status: 304 }))
    expect(await adapter.listOpenPulls('o/r', 1, 'W/"x"')).toEqual({ kind: 'not_modified' })
    expect(requests[0]!.headers).toEqual({ 'If-None-Match': 'W/"x"' })
  })

  it("reads every page of a PR's checks", async () => {
    const check = (name: string): RawCheckContext => ({
      __typename: 'StatusContext',
      context: name,
      state: 'SUCCESS',
      targetUrl: null,
    })
    const pages = [
      { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [check('a')] },
      { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [check('b'), null] },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => ({
      body: JSON.stringify({
        data: {
          node: {
            reviewDecision: 'APPROVED',
            mergeable: 'MERGEABLE',
            statusCheckRollup: { contexts: pages[page++] },
          },
        },
      }),
    }))
    expect(await adapter.fetchSignals('PR1')).toMatchObject({
      reviewDecision: 'approved',
      mergeable: 'mergeable',
      checks: { state: 'success', total: 2, passed: 2, failed: 0, cancelled: 0, pending: 0 },
    })
    expect(requests).toHaveLength(2)
    expect(requests[1]!.body).toContain('"after":"c1"')
  })

  describe('fetchPull', () => {
    const answer = (data: unknown, errors?: unknown) => ({ body: JSON.stringify({ data, errors }) })
    const variablesOf = (body: string | undefined) => (JSON.parse(body!) as { variables: unknown }).variables
    const issueComment = (id: string) => ({
      ...rawMessage,
      id,
      author: { login: 'anna', __typename: 'User' },
      createdAt: '2026-01-01T10:00:00Z',
      body: id,
      bodyHTML: `<p>${id}</p>`,
      url: `https://github.com/o/r/pull/7#issuecomment-${id}`,
      isMinimized: false,
      viewerCanDelete: false,
    })

    it('reads a whole pr by its number', async () => {
      const { adapter, requests } = adapterWith(() => answer({ repository: { pullRequest: rawPull() } }))
      expect(await adapter.fetchPull('o/r', 7)).toEqual(mapPull(rawPull()))
      expect(variablesOf(requests[0]!.body)).toEqual({ owner: 'o', name: 'r', number: 7 })
    })

    it('reads the rest of a long conversation', async () => {
      const firstPage = { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [issueComment('1')] }
      const secondPage = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [issueComment('2')] }
      const pages = [
        { repository: { pullRequest: rawPull({ comments: firstPage }) } },
        { node: { comments: secondPage } },
      ]
      let page = 0
      const { adapter, requests } = adapterWith(() => answer(pages[page++]))

      const snapshot = await adapter.fetchPull('o/r', 7)
      expect(snapshot!.events.filter(e => e.kind === 'comment').map(e => e.id)).toEqual(['1', '2'])
      expect(requests).toHaveLength(2)
    })

    it('has no pr when the repo is private', async () => {
      const { adapter } = adapterWith(() =>
        answer({ repository: null }, [{ type: 'NOT_FOUND', message: 'Could not resolve to a Repository' }]),
      )
      expect(await adapter.fetchPull('o/r', 7)).toBeNull()
    })
  })

  describe('fetchCommit', () => {
    const rawCommit: RawCommit = {
      oid: 'abc1234def',
      messageHeadline: 'Cap exports',
      messageBody: 'At 10 a minute.',
      committedDate: '2026-01-01T00:00:00Z',
      additions: 4,
      deletions: 2,
      changedFilesIfAvailable: 3,
      author: { name: 'Anna', user: { login: 'anna' } },
    }
    const answerWith = (object: unknown) =>
      adapterWith(() => ({ body: JSON.stringify({ data: { repository: { object } } }) }))

    it('reads a commit', async () => {
      const { adapter, requests } = answerWith(rawCommit)
      expect(await adapter.fetchCommit('o/r', 'abc1234')).toEqual({
        sha: 'abc1234def',
        headline: 'Cap exports',
        body: 'At 10 a minute.',
        at: '2026-01-01T00:00:00Z',
        author: { login: 'anna', kind: 'user' },
        authorName: 'Anna',
        stats: { additions: 4, deletions: 2, changedFiles: 3 },
      })
      expect(JSON.parse(requests[0]!.body!)).toMatchObject({ variables: { owner: 'o', name: 'r', sha: 'abc1234' } })
    })

    it('a commit by someone without an account keeps their name', async () => {
      const { adapter } = answerWith({ ...rawCommit, author: { name: 'Ann', user: null } })
      expect(await adapter.fetchCommit('o/r', 'abc1234')).toMatchObject({ author: null, authorName: 'Ann' })
    })

    it("has no stats when github can't count the files", async () => {
      const { adapter } = answerWith({ ...rawCommit, changedFilesIfAvailable: null })
      expect(await adapter.fetchCommit('o/r', 'abc1234')).toMatchObject({ stats: null })
    })

    it.each([[null], [{}]])('has no commit when the sha is something else (%j)', async object => {
      const { adapter } = answerWith(object)
      expect(await adapter.fetchCommit('o/r', 'abc1234')).toBeNull()
    })
  })

  it("reads check details by run, skipping what isn't there, up to what one query takes", async () => {
    const { adapter, requests } = adapterWith(() => ({
      body: JSON.stringify({
        data: {
          nodes: [
            { id: 'R1', steps: { nodes: [{ name: 'Typecheck', conclusion: 'FAILURE' }] }, annotations: { nodes: [] } },
            null,
            {},
          ],
        },
      }),
    }))
    const ids = Array.from({ length: 120 }, (_, i) => `R${i}`)
    expect(await adapter.fetchCheckDetails(ids)).toEqual({ R1: { failedStep: 'Typecheck', message: null } })
    expect((JSON.parse(requests[0]!.body!) as { variables: { ids: string[] } }).variables.ids).toHaveLength(100)
  })

  it("has no signals for a PR that isn't there", async () => {
    const { adapter } = adapterWith(() => ({ body: JSON.stringify({ data: { node: null } }) }))
    expect(await adapter.fetchSignals('gone')).toBeNull()
  })

  describe('fetchManySignals', () => {
    const check = (name: string): RawCheckContext => ({
      __typename: 'StatusContext',
      context: name,
      state: 'FAILURE',
      targetUrl: null,
    })
    const pull = (id: string, nodes: (RawCheckContext | null)[], hasNextPage = false) => ({
      id,
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      statusCheckRollup: { contexts: { pageInfo: { hasNextPage, endCursor: hasNextPage ? 'c1' : null }, nodes } },
    })

    it("reads a batch in one request, skipping what isn't there", async () => {
      const { adapter, requests } = adapterWith(() => ({
        body: JSON.stringify({
          data: {
            nodes: [
              pull('A', [check('a'), null]),
              null,
              {},
              { id: 'B', reviewDecision: null, mergeable: 'UNKNOWN', statusCheckRollup: null },
            ],
          },
        }),
      }))
      expect(await adapter.fetchManySignals(['A', 'gone', 'other', 'B'])).toMatchObject([
        {
          nodeId: 'A',
          signals: {
            reviewDecision: 'approved',
            mergeable: 'mergeable',
            checks: { state: 'failure', total: 1, passed: 0, failed: 1, cancelled: 0, pending: 0 },
          },
        },
        { nodeId: 'B', signals: { reviewDecision: null, mergeable: 'unknown', checks: null } },
      ])
      expect(requests).toHaveLength(1)
    })

    it('reads a PR with too many checks for the batch by itself', async () => {
      const { adapter, requests } = adapterWith(request => ({
        body: JSON.stringify(
          request.body!.includes('"ids"')
            ? { data: { nodes: [pull('A', [check('a')], true)] } }
            : {
                data: {
                  node: {
                    reviewDecision: 'APPROVED',
                    mergeable: 'MERGEABLE',
                    statusCheckRollup: {
                      contexts: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [check('a'), check('b')] },
                    },
                  },
                },
              },
        ),
      }))
      const [result] = await adapter.fetchManySignals(['A'])
      expect(result!.signals.checks).toMatchObject({ state: 'failure', total: 2, failed: 2 })
      expect(requests).toHaveLength(2)
    })
  })

  it.each([
    ['close', 'closePullRequest'],
    ['reopen', 'reopenPullRequest'],
    ['ready', 'markPullRequestReadyForReview'],
    ['draft', 'convertPullRequestToDraft'],
  ] as const)('sends %s as %s', async (change, mutation) => {
    const { adapter, requests } = adapterWith(() => ({ body: JSON.stringify({ data: {} }) }))
    await adapter.changePrState('PR1', change)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.body).toContain(mutation)
    expect(requests[0]!.body).toContain('"id":"PR1"')
  })

  it("passes on the host's reason for refusing a state change", async () => {
    const { adapter } = adapterWith(() => ({
      body: JSON.stringify({ data: null, errors: [{ type: 'FORBIDDEN', message: 'Not allowed' }] }),
    }))
    await expect(adapter.changePrState('PR1', 'close')).rejects.toThrow('Not allowed')
  })

  it.each([
    ['requestReviewers', 'POST'],
    ['removeReviewRequests', 'DELETE'],
  ] as const)('%s sends %s with the logins', async (method, httpMethod) => {
    const { adapter, requests } = adapterWith(() => ({ status: httpMethod === 'POST' ? 201 : 200 }))
    await adapter[method]('o/r', 12, ['ann', 'bob'])
    expect(requests).toEqual([
      expect.objectContaining({
        method: httpMethod,
        path: '/repos/o/r/pulls/12/requested_reviewers',
        body: JSON.stringify({ reviewers: ['ann', 'bob'] }),
      }),
    ])
  })

  it('passes on why a review request was refused', async () => {
    const { adapter } = adapterWith(() => ({
      status: 422,
      body: JSON.stringify({
        message: 'Validation Failed',
        errors: [{ message: 'Reviews may only be requested from collaborators.' }],
      }),
    }))
    await expect(adapter.requestReviewers('o/r', 12, ['x'])).rejects.toThrow(
      'Reviews may only be requested from collaborators.',
    )
  })

  it('reads the next page from the Link header', async () => {
    const { adapter } = adapterWith(() => ({
      body: '[]',
      headers: { etag: 'e', link: '<https://x?page=2>; rel="next", <https://x?page=5>; rel="last"' },
    }))
    expect(await adapter.listOpenPulls('o/r', 1, null)).toEqual({ kind: 'page', pulls: [], etag: 'e', hasNext: true })
  })

  it('sees no next page on the last page', async () => {
    const { adapter } = adapterWith(() => ({ body: '[]', headers: { link: '<https://x?page=1>; rel="first"' } }))
    const page = await adapter.listOpenPulls('o/r', 2, null)
    expect(page).toMatchObject({ hasNext: false })
  })

  it.each([
    [401, {}, 'auth'],
    [403, {}, 'auth'],
    [404, {}, 'not_found'],
    [500, {}, 'server'],
    [502, {}, 'server'],
    [429, {}, 'rate_limited'],
    [403, { 'x-ratelimit-remaining': '0' }, 'rate_limited'],
    [403, { 'retry-after': '30' }, 'rate_limited'],
    [422, {}, 'query'],
  ] as [number, Record<string, string>, string][])('maps %i %j to %s', async (status, headers, kind) => {
    const { adapter } = adapterWith(() => ({ status, headers, body: '{"message":"nope"}' }))
    expect((await statusOf(adapter.repoInfo('o/r')))?.kind).toBe(kind)
  })

  it('honours retry-after', async () => {
    const { adapter } = adapterWith(() => ({ status: 403, headers: { 'retry-after': '30' } }))
    expect((await statusOf(adapter.repoInfo('o/r')))?.retryAfterMs).toBe(30_000)
  })

  it('reports transport failures as network errors', async () => {
    const adapter = new GitHubAdapter({
      request: async () => {
        throw new Error('offline')
      },
      upload: async () => {
        throw new Error('offline')
      },
    })
    expect((await statusOf(adapter.repoInfo('o/r')))?.kind).toBe('network')
  })

  it('tolerates an HTML error page', async () => {
    const { adapter } = adapterWith(() => ({ status: 502, body: '<html>Bad gateway</html>' }))
    const error = await statusOf(adapter.repoInfo('o/r'))
    expect(error?.kind).toBe('server')
    expect(error?.message).toContain('502')
  })

  it('treats a GraphQL rate limit as a rate limit, despite the 200', async () => {
    const { adapter } = adapterWith(() => ({ body: '{"errors":[{"type":"RATE_LIMITED","message":"slow"}]}' }))
    expect((await statusOf(adapter.fetchPulls('o/r', ['x'])))?.kind).toBe('rate_limited')
  })

  it('keeps going past a deleted node', async () => {
    const { adapter } = adapterWith(() => ({
      body: JSON.stringify({ data: { nodes: [null, rawPull()] }, errors: [{ type: 'NOT_FOUND', message: 'gone' }] }),
    }))
    expect(await adapter.fetchPulls('o/r', ['a', 'b'])).toHaveLength(1)
  })

  it('fails on other GraphQL errors', async () => {
    const { adapter } = adapterWith(() => ({ body: '{"errors":[{"message":"bad field"}]}' }))
    expect((await statusOf(adapter.fetchPulls('o/r', ['x'])))?.message).toBe('bad field')
  })

  it('reads every page of a busy PR', async () => {
    const more = rawThread({ id: 'T2' })
    const first = rawPull({
      reviewThreads: {
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
        nodes: [
          rawThread({
            comments: {
              pageInfo: { hasNextPage: true, endCursor: 'cc1' },
              nodes: rawThread().comments.nodes,
            },
          }),
        ],
      },
    })
    const extraComment = { ...rawThread().comments.nodes[0]!, id: 'C9' }
    const { adapter, requests } = adapterWith(req => {
      const { query, variables } = JSON.parse(req.body!) as {
        query: string
        variables: { id?: string; after?: string }
      }
      if (query.includes('nodes(ids')) return { body: JSON.stringify({ data: { nodes: [first] } }) }
      if (variables.id === 'PR1') {
        return {
          body: JSON.stringify({
            data: { node: { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [more] } } },
          }),
        }
      }
      return {
        body: JSON.stringify({
          data: { node: { comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [extraComment] } } },
        }),
      }
    })
    const [snapshot] = await adapter.fetchPulls('o/r', ['PR1'])
    expect(snapshot!.threads.filter(t => t.kind === 'code').map(t => t.remoteId)).toEqual(['T1', 'T2'])
    expect(snapshot!.events.map(e => e.id)).toContain('C9')
    expect(requests).toHaveLength(3)
  })

  it('renders markdown with the repo as context', async () => {
    const { adapter, requests } = adapterWith(() => ({ body: '<p>hi</p>' }))
    expect(await adapter.renderMarkdown('o/r', 'hi')).toBe('<p>hi</p>')
    expect(requests[0]).toMatchObject({ method: 'POST', path: '/markdown' })
    expect(JSON.parse(requests[0]!.body!)).toEqual({ text: 'hi', mode: 'gfm', context: 'o/r' })
  })

  it('reads every page of mentionable users, tolerating empty names', async () => {
    let call = 0
    const { adapter } = adapterWith(() => {
      call++
      const nodes = call === 1 ? [{ login: 'a', name: '' }] : [{ login: 'b', name: 'Bea' }, null]
      return {
        body: JSON.stringify({
          data: {
            repository: {
              mentionableUsers: {
                pageInfo: { hasNextPage: call === 1, endCursor: 'c' },
                nodes,
              },
            },
          },
        }),
      }
    })
    expect(await adapter.mentionableUsers('o/r')).toEqual([
      { login: 'a', name: null },
      { login: 'b', name: 'Bea' },
    ])
  })

  it('tracks the lowest rate budget across APIs', async () => {
    const { adapter } = adapterWith(req => ({
      body: req.path === '/graphql' ? '{"data":{"nodes":[]}}' : '{"full_name":"o/r"}',
      headers:
        req.path === '/graphql'
          ? {
              'x-ratelimit-limit': '5000',
              'x-ratelimit-remaining': '100',
              'x-ratelimit-resource': 'graphql',
              'x-ratelimit-reset': '10',
            }
          : {
              'x-ratelimit-limit': '5000',
              'x-ratelimit-remaining': '4000',
              'x-ratelimit-resource': 'core',
              'x-ratelimit-reset': '10',
            },
    }))
    await adapter.repoInfo('o/r')
    await adapter.fetchPulls('o/r', [])
    expect(adapter.budget()).toEqual({ limit: 5000, remaining: 100, resetAt: 10_000 })
  })
})
