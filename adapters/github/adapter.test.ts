import { describe, expect, it } from 'vitest'
import type { MessageRemote, ReviewVerdict } from '../../core/domain/types'
import { adapterWith, statusOf } from './fakeTransport'
import type { TransportRequest } from './transport'

const ok = (data: unknown) => ({ body: JSON.stringify({ data }) })

/** What a GraphQL request carried, parsed back out of its body. */
function graphqlBody(request: TransportRequest | undefined) {
  expect(request).toMatchObject({ method: 'POST', path: '/graphql' })
  return JSON.parse(request!.body!) as { query: string; variables: Record<string, unknown> }
}

const remote = (kind: MessageRemote['kind']): MessageRemote => ({
  kind,
  id: `${kind}-id`,
  can: { edit: true, delete: true, react: true },
})

describe('GitHubAdapter writes', () => {
  it('replies to a thread, in a pending review when there is one', async () => {
    const { adapter, requests } = adapterWith(() => ok({}))
    await adapter.replyToThread('T1', 'hi', 'R1')
    await adapter.replyToThread('T1', 'hi', null)
    await adapter.replyToThread('T1', 'hi')

    const [withReview, withNull, withDefault] = requests.map(graphqlBody)
    expect(withReview!.query).toContain('addPullRequestReviewThreadReply')
    expect(withReview!.variables).toEqual({ id: 'T1', body: 'hi', reviewId: 'R1' })
    // The review id is sent as null, which GitHub reads as no pending review.
    expect(withNull!.variables).toEqual({ id: 'T1', body: 'hi', reviewId: null })
    expect(withDefault!.variables).toEqual({ id: 'T1', body: 'hi', reviewId: null })
  })

  it('starts a pending review and returns its id', async () => {
    const { adapter, requests } = adapterWith(() => ok({ addPullRequestReview: { pullRequestReview: { id: 'R9' } } }))
    expect(await adapter.startPendingReview('PR1')).toBe('R9')
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1' })
    expect(graphqlBody(requests[0]).query).toContain('addPullRequestReview(input: { pullRequestId: $id })')
  })

  describe('new threads', () => {
    const lines = { subject: 'lines' as const, side: 'new' as const, startSide: 'new' as const, start: 64, end: 65 }

    it('posts a review comment on its own, against the commit it was written on', async () => {
      const { adapter, requests } = adapterWith(() => ({ status: 201, body: '{}' }))
      await adapter.postReviewComment('o/r', 7, { path: 'a.ts', place: lines, commit: 'h1' }, 'hi')
      await adapter.postReviewComment('o/r', 7, { path: 'a.ts', place: { subject: 'file' }, commit: 'h1' }, 'hi')

      expect(requests[0]).toMatchObject({ method: 'POST', path: '/repos/o/r/pulls/7/comments' })
      expect(JSON.parse(requests[0]!.body!)).toEqual({
        body: 'hi',
        commit_id: 'h1',
        path: 'a.ts',
        side: 'RIGHT',
        line: 65,
        start_line: 64,
        start_side: 'RIGHT',
      })
      expect(JSON.parse(requests[1]!.body!)).toEqual({
        body: 'hi',
        commit_id: 'h1',
        path: 'a.ts',
        subject_type: 'file',
      })
    })

    it('leaves out the start of a one-line comment', async () => {
      const { adapter, requests } = adapterWith(() => ({ status: 201, body: '{}' }))
      await adapter.postReviewComment('o/r', 7, { path: 'a.ts', place: { ...lines, start: 65 }, commit: 'h1' }, 'hi')
      expect(JSON.parse(requests[0]!.body!)).not.toHaveProperty('start_line')
    })

    it('fails when GitHub makes no thread, as for a review that was discarded', async () => {
      const { adapter } = adapterWith(() => ({
        body: JSON.stringify({
          data: { addPullRequestReviewThread: null },
          errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node with the global id of R1' }],
        }),
      }))
      const anchor = { path: 'a.ts', place: { subject: 'file' as const }, commit: 'h1' }
      await expect(adapter.addReviewThread('R1', anchor, 'hi')).rejects.toThrow('may have been discarded')
    })

    it('adds a thread to the pending review', async () => {
      const { adapter, requests } = adapterWith(() => ok({ addPullRequestReviewThread: { thread: { id: 'T9' } } }))
      const oldLine = { subject: 'lines' as const, side: 'old' as const, startSide: 'old' as const, start: 26, end: 26 }
      await adapter.addReviewThread('R1', { path: 'a.ts', place: oldLine, commit: 'h1' }, 'hi')

      const { query, variables } = graphqlBody(requests[0])
      expect(query).toContain('addPullRequestReviewThread(')
      expect(variables).toEqual({
        input: { pullRequestReviewId: 'R1', body: 'hi', path: 'a.ts', subjectType: 'LINE', side: 'LEFT', line: 26 },
      })
    })
  })

  it('deletes a pending review', async () => {
    const { adapter, requests } = adapterWith(() => ok({}))
    await adapter.deletePendingReview('R1')
    expect(graphqlBody(requests[0]).query).toContain('deletePullRequestReview')
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'R1' })
  })

  it('adds a comment to a PR', async () => {
    const { adapter, requests } = adapterWith(() => ok({}))
    await adapter.addComment('PR1', 'looks good')
    expect(graphqlBody(requests[0]).query).toContain('addComment')
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1', body: 'looks good' })
  })

  describe('submitReview', () => {
    it.each<[ReviewVerdict, string]>([
      ['comment', 'COMMENT'],
      ['approve', 'APPROVE'],
      ['request_changes', 'REQUEST_CHANGES'],
    ])('maps %s to the %s event', async (verdict, event) => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await adapter.submitReview('PR1', verdict, 'text', null)
      expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1', event, body: 'text' })
    })

    it('sends a review without text as a null body', async () => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await adapter.submitReview('PR1', 'approve', '', null)
      expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1', event: 'APPROVE', body: null })
    })

    it('submits the pending review instead of making a new one', async () => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await adapter.submitReview('PR1', 'request_changes', 'text', 'R1')
      expect(requests).toHaveLength(1)
      expect(graphqlBody(requests[0]).query).toContain('submitPullRequestReview')
      expect(graphqlBody(requests[0]).variables).toEqual({ id: 'R1', event: 'REQUEST_CHANGES', body: 'text' })
    })
  })

  it.each([
    [true, 'resolveReviewThread'],
    [false, 'unresolveReviewThread'],
  ])('setThreadResolved(%s) uses %s and returns the state GitHub reports', async (resolved, mutation) => {
    const { adapter, requests } = adapterWith(() => ok({ [mutation]: { thread: { isResolved: resolved } } }))
    expect(await adapter.setThreadResolved('T1', resolved)).toBe(resolved)
    expect(graphqlBody(requests[0]).query).toContain(`${mutation}(`)
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'T1' })
  })

  it('returns the state GitHub reports, not the one asked for', async () => {
    const { adapter } = adapterWith(() => ok({ resolveReviewThread: { thread: { isResolved: false } } }))
    expect(await adapter.setThreadResolved('T1', true)).toBe(false)
  })

  it.each([
    [true, 'addReaction'],
    [false, 'removeReaction'],
  ])('setReaction(on: %s) uses %s and maps the reactions it returns', async (on, mutation) => {
    const { adapter, requests } = adapterWith(() =>
      ok({
        [mutation]: {
          reactionGroups: [
            { content: 'HEART', viewerHasReacted: on, reactors: { totalCount: 2 } },
            { content: 'EYES', viewerHasReacted: false, reactors: { totalCount: 0 } },
          ],
        },
      }),
    )
    expect(await adapter.setReaction('C1', 'HEART', on)).toEqual([{ content: 'HEART', count: 2, viewerReacted: on }])
    expect(graphqlBody(requests[0]).query).toContain(`${mutation}(`)
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'C1', content: 'HEART' })
  })

  it('renames a PR', async () => {
    const { adapter, requests } = adapterWith(() => ok({}))
    await adapter.setPrTitle('PR1', 'fix: new')
    expect(graphqlBody(requests[0]).query).toContain('updatePullRequest(input: { pullRequestId: $id, title: $title })')
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1', title: 'fix: new' })
  })

  describe('editMessage', () => {
    it.each([
      ['pull', 'updatePullRequest('],
      ['issue_comment', 'updateIssueComment('],
      ['review_comment', 'updatePullRequestReviewComment('],
      ['review', 'updatePullRequestReview('],
    ] as const)('edits a %s with %s', async (kind, mutation) => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await adapter.editMessage(remote(kind), 'new text')
      expect(graphqlBody(requests[0]).query).toContain(mutation)
      expect(graphqlBody(requests[0]).variables).toEqual({ id: `${kind}-id`, body: 'new text' })
    })
  })

  describe('deleteMessage', () => {
    it.each([
      ['issue_comment', 'deleteIssueComment('],
      ['review_comment', 'deletePullRequestReviewComment('],
    ] as const)('deletes a %s with %s', async (kind, mutation) => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await adapter.deleteMessage(remote(kind))
      expect(graphqlBody(requests[0]).query).toContain(mutation)
      expect(graphqlBody(requests[0]).variables).toEqual({ id: `${kind}-id` })
    })

    it.each(['pull', 'review'] as const)('refuses to delete a %s, which GitHub keeps', async kind => {
      const { adapter, requests } = adapterWith(() => ok({}))
      await expect(adapter.deleteMessage(remote(kind))).rejects.toThrow('This can’t be deleted.')
      expect(requests).toEqual([])
    })
  })

  it.each([
    [true, 'markFileAsViewed('],
    [false, 'unmarkFileAsViewed('],
  ])('setFileViewed(%s) uses %s', async (viewed, mutation) => {
    const { adapter, requests } = adapterWith(() => ok({}))
    await adapter.setFileViewed('PR1', 'src/a.ts', viewed)
    expect(graphqlBody(requests[0]).query).toContain(mutation)
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'PR1', path: 'src/a.ts' })
  })

  it.each([
    ['addLabels', 'addLabelsToLabelable'],
    ['removeLabels', 'removeLabelsFromLabelable'],
  ] as const)('%s fails when GitHub cannot find a label, rather than doing nothing', async (method, field) => {
    const { adapter } = adapterWith(() => ({
      body: JSON.stringify({
        data: { [field]: null },
        errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node with the global id of L9' }],
      }),
    }))
    const error = await statusOf(adapter[method]('PR1', ['L9']))
    expect(error?.kind).toBe('query')
  })

  it('adds and removes labels by node id, through GraphQL', async () => {
    const changed = { clientMutationId: null }
    const { adapter, requests } = adapterWith(() =>
      ok({ addLabelsToLabelable: changed, removeLabelsFromLabelable: changed }),
    )
    await adapter.addLabels('PR1', ['L1', 'L2'])
    await adapter.removeLabels('PR1', ['L3'])

    const [added, removed] = requests.map(graphqlBody)
    expect(added!.query).toContain('addLabelsToLabelable')
    expect(added!.variables).toEqual({ id: 'PR1', labelIds: ['L1', 'L2'] })
    expect(removed!.query).toContain('removeLabelsFromLabelable')
    expect(removed!.variables).toEqual({ id: 'PR1', labelIds: ['L3'] })
  })

  // The adapter sends every name as a login. It doesn't split out team slugs.
  it('removes review requests with a DELETE on the requested reviewers', async () => {
    const { adapter, requests } = adapterWith(() => ({}))
    await adapter.removeReviewRequests('o/r', 12, ['ann', 'o/core'])
    expect(requests).toEqual([
      {
        method: 'DELETE',
        path: '/repos/o/r/pulls/12/requested_reviewers',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewers: ['ann', 'o/core'] }),
      },
    ])
  })

  describe('failures', () => {
    type Adapter = ReturnType<typeof adapterWith>['adapter']
    const graphqlWrites: [string, (a: Adapter) => Promise<unknown>][] = [
      ['replyToThread', a => a.replyToThread('T1', 'hi')],
      ['startPendingReview', a => a.startPendingReview('PR1')],
      ['deletePendingReview', a => a.deletePendingReview('R1')],
      ['addComment', a => a.addComment('PR1', 'hi')],
      ['submitReview', a => a.submitReview('PR1', 'approve', '', null)],
      ['setThreadResolved', a => a.setThreadResolved('T1', true)],
      ['setReaction', a => a.setReaction('C1', 'HEART', true)],
      ['editMessage', a => a.editMessage(remote('issue_comment'), 'x')],
      ['setPrTitle', a => a.setPrTitle('PR1', 'x')],
      ['deleteMessage', a => a.deleteMessage(remote('issue_comment'))],
      ['setFileViewed', a => a.setFileViewed('PR1', 'a.ts', true)],
    ]
    const restWrite: [string, (a: Adapter) => Promise<unknown>] = [
      'removeReviewRequests',
      a => a.removeReviewRequests('o/r', 1, ['ann']),
    ]

    it.each([...graphqlWrites, restWrite])('%s maps a 401 to auth', async (_name, run) => {
      const { adapter } = adapterWith(() => ({ status: 401, body: '{"message":"Bad credentials"}' }))
      expect((await statusOf(run(adapter)))?.kind).toBe('auth')
    })

    it.each(graphqlWrites)('%s maps a GraphQL errors array to query', async (_name, run) => {
      const { adapter } = adapterWith(() => ({ body: JSON.stringify({ errors: [{ message: 'Nope' }] }) }))
      const error = await statusOf(run(adapter))
      expect(error?.kind).toBe('query')
      expect(error?.message).toBe('Nope')
    })
  })
})

describe('GitHubAdapter reads', () => {
  it("lists a repo's labels across pages, with an empty description as none", async () => {
    const pages = [
      {
        nodes: [{ id: 'L1', name: 'bug', color: 'D73A4A', description: "Something isn't working" }],
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
      },
      {
        nodes: [{ id: 'L2', name: 'docs', color: '0075ca', description: '' }, null],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => ok({ repository: { labels: pages[page++] } }))

    expect(await adapter.repoLabels('o/r')).toEqual([
      { id: 'L1', name: 'bug', color: 'd73a4a', description: "Something isn't working" },
      { id: 'L2', name: 'docs', color: '0075ca', description: null },
    ])
    expect(requests.map(r => graphqlBody(r).variables)).toEqual([
      { owner: 'o', name: 'r', after: null },
      { owner: 'o', name: 'r', after: 'c1' },
    ])
  })

  it('maps the viewer to a login and the teams as org/slug', async () => {
    const { adapter, requests } = adapterWith(request =>
      request.path === '/user'
        ? { body: JSON.stringify({ login: 'me' }) }
        : { body: JSON.stringify([{ slug: 'core', organization: { login: 'o' } }]) },
    )
    expect(await adapter.viewer()).toEqual({ login: 'me', teams: ['o/core'] })
    expect(requests.map(r => [r.method, r.path])).toEqual([
      ['GET', '/user'],
      ['GET', '/user/teams?per_page=100'],
    ])
  })

  it('still knows the viewer when the token cannot read teams', async () => {
    const { adapter } = adapterWith(request =>
      request.path === '/user' ? { body: JSON.stringify({ login: 'me' }) } : { status: 403, body: '{}' },
    )
    expect(await adapter.viewer()).toEqual({ login: 'me', teams: [] })
  })

  it('lists the numbers the viewer is involved in, from both searches and every page', async () => {
    const pages = [
      { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [{ number: 1 }, null, {}] },
      { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ number: 2 }] },
      { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ number: 2 }, { number: 3 }] },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => ok({ search: pages[page++] }))
    expect(await adapter.listInvolvedPulls('o/r', 'me')).toEqual(new Set([1, 2, 3]))
    expect(requests.map(r => graphqlBody(r).variables)).toEqual([
      { q: 'repo:o/r is:pr is:open involves:me', after: null },
      { q: 'repo:o/r is:pr is:open involves:me', after: 'c1' },
      { q: 'repo:o/r is:pr is:open reviewed-by:me', after: null },
    ])
  })

  it('maps thread states per node id, skipping nodes of another type', async () => {
    const { adapter, requests } = adapterWith(() =>
      ok({
        nodes: [
          {
            id: 'PR1',
            reviewThreads: {
              nodes: [
                { id: 'T1', isResolved: true, isOutdated: false },
                null,
                { id: 'T2', isResolved: false, isOutdated: true },
              ],
            },
          },
          {},
          null,
          { id: 'PR3', reviewThreads: { nodes: [] } },
        ],
      }),
    )
    expect(await adapter.fetchThreadStates('o/r', ['PR1', 'X', 'Y', 'PR3'])).toEqual([
      {
        nodeId: 'PR1',
        threads: [
          { remoteId: 'T1', isResolved: true, isOutdated: false },
          { remoteId: 'T2', isResolved: false, isOutdated: true },
        ],
      },
      { nodeId: 'PR3', threads: [] },
    ])
    expect(graphqlBody(requests[0]).variables).toEqual({ ids: ['PR1', 'X', 'Y', 'PR3'] })
  })

  it('maps push activity to forced, after and actor, skipping other activity', async () => {
    const { adapter, requests } = adapterWith(() => ({
      body: JSON.stringify([
        { activity_type: 'push', timestamp: '2026-01-01T00:00:00Z', after: 'a1', actor: { login: 'ann' } },
        { activity_type: 'force_push', timestamp: '2026-01-02T00:00:00Z', after: 'a2', actor: null },
        { activity_type: 'branch_creation', timestamp: '2026-01-03T00:00:00Z', after: 'a3', actor: { login: 'ben' } },
      ]),
    }))
    expect(await adapter.fetchPushActivity('o/r', 'feat/x y')).toEqual([
      { at: '2026-01-01T00:00:00Z', after: 'a1', actor: 'ann', forced: false },
      { at: '2026-01-02T00:00:00Z', after: 'a2', actor: null, forced: true },
    ])
    expect(requests[0]).toMatchObject({ method: 'GET', path: '/repos/o/r/activity?ref=feat%2Fx%20y&per_page=100' })
  })

  describe('fetchCompare', () => {
    const file = (name: string) => ({
      filename: name,
      status: 'modified',
      additions: 1,
      deletions: 0,
      sha: 'blob1',
      patch: '@@ -1 +1,2 @@\n x\n+y',
    })

    it('returns the merge base and the files', async () => {
      const { adapter, requests } = adapterWith(() => ({
        body: JSON.stringify({ merge_base_commit: { sha: 'm1' }, files: [file('a.ts')] }),
      }))

      expect(await adapter.fetchCompare('acme/web', 'main', 'abc123')).toMatchObject({
        mergeBase: 'm1',
        truncated: false,
        files: [{ path: 'a.ts', blobSha: 'blob1', patch: '@@ -1 +1,2 @@\n x\n+y' }],
      })
      expect(requests[0]).toMatchObject({ method: 'GET', path: '/repos/acme/web/compare/main...abc123?per_page=100' })
    })

    it('marks 300 files as truncated', async () => {
      const files = Array.from({ length: 300 }, (_, i) => file(`f${String(i)}.ts`))
      const { adapter } = adapterWith(() => ({ body: JSON.stringify({ merge_base_commit: { sha: 'm1' }, files }) }))

      expect((await adapter.fetchCompare('acme/web', 'main', 'abc123')).truncated).toBe(true)
    })

    it('encodes a branch name as base', async () => {
      const { adapter, requests } = adapterWith(() => ({
        body: JSON.stringify({ merge_base_commit: { sha: 'm1' }, files: [] }),
      }))

      await adapter.fetchCompare('acme/web', 'feat/a', 'abc123')

      expect(requests[0]?.path).toBe('/repos/acme/web/compare/feat%2Fa...abc123?per_page=100')
    })

    it('passes a 404 on as an error', async () => {
      const { adapter } = adapterWith(() => ({ status: 404, body: JSON.stringify({ message: 'Not Found' }) }))

      expect(await statusOf(adapter.fetchCompare('acme/web', 'main', 'abc123'))).not.toBeNull()
    })
  })

  it('collects viewed files across pages', async () => {
    const pages = [
      { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [{ path: 'a', viewerViewedState: 'VIEWED' }] },
      { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ path: 'b', viewerViewedState: 'DISMISSED' }] },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => ok({ node: { files: pages[page++] } }))
    expect(await adapter.fetchViewedFiles('PR1')).toEqual({ a: 'viewed', b: 'dismissed' })
    expect(requests.map(r => graphqlBody(r).variables)).toEqual([
      { id: 'PR1', after: null },
      { id: 'PR1', after: 'c1' },
    ])
  })

  it('maps reactors per content', async () => {
    const { adapter, requests } = adapterWith(() =>
      ok({
        node: {
          reactionGroups: [
            { content: 'HEART', reactors: { nodes: [{ login: 'ann' }, { login: 'ben' }] } },
            { content: 'EYES', reactors: { nodes: [{ login: 'cy' }] } },
          ],
        },
      }),
    )
    expect(await adapter.reactors('C1')).toEqual({ HEART: ['ann', 'ben'], EYES: ['cy'] })
    expect(graphqlBody(requests[0]).variables).toEqual({ id: 'C1' })
  })

  it('has no reactors for a node that is gone', async () => {
    const { adapter } = adapterWith(() => ok({ node: null }))
    expect(await adapter.reactors('C1')).toEqual({})
  })

  it('groups open PRs involving the viewer by repo, most first, counting each PR once', async () => {
    const pull = (repo: string, number: number) => ({ number, repository: { nameWithOwner: repo } })
    const pages = [
      { nodes: [pull('a/x', 1), pull('a/x', 2), pull('b/y', 7), null] },
      { nodes: [pull('a/x', 2), pull('b/y', 8), pull('b/y', 9), pull('c/z', 1)] },
    ]
    let page = 0
    const { adapter, requests } = adapterWith(() => ok({ search: pages[page++] }))
    expect(await adapter.listInvolvedRepos('me')).toEqual([
      { repo: 'b/y', openPrs: 3 },
      { repo: 'a/x', openPrs: 2 },
      { repo: 'c/z', openPrs: 1 },
    ])
    expect(requests.map(r => graphqlBody(r).variables)).toEqual([
      { q: 'is:pr is:open involves:me' },
      { q: 'is:pr is:open review-requested:me' },
    ])
  })

  describe('allBudgets', () => {
    const budgetHeaders = (resource: string, remaining: number) => ({
      'x-ratelimit-resource': resource,
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': String(remaining),
      'x-ratelimit-reset': '1000',
    })

    it('reports the latest budget per resource, and budget() the lowest of them', async () => {
      const remaining: Record<string, number[]> = { graphql: [4000, 100], core: [4900] }
      const { adapter } = adapterWith(request => {
        const resource = request.path === '/graphql' ? 'graphql' : 'core'
        const body = resource === 'graphql' ? '{"data":{"node":null}}' : '[]'
        return { headers: budgetHeaders(resource, remaining[resource]!.shift()!), body }
      })
      await adapter.reactors('C1')
      await adapter.reactors('C1')
      await adapter.fetchPushActivity('o/r', 'main')
      expect(adapter.allBudgets()).toEqual({
        graphql: { limit: 5000, remaining: 100, resetAt: 1_000_000 },
        core: { limit: 5000, remaining: 4900, resetAt: 1_000_000 },
      })
      expect(adapter.budget()).toEqual({ limit: 5000, remaining: 100, resetAt: 1_000_000 })
    })

    it('reports nothing before a response with rate limit headers', async () => {
      const { adapter } = adapterWith(() => ok({ node: null }))
      await adapter.reactors('C1')
      expect(adapter.allBudgets()).toEqual({})
    })
  })
})
