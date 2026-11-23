import { beforeAll, describe, expect, it } from 'vitest'
import { GitHubAdapter } from '../../adapters/github/adapter'
import { createNodeTransport } from '../../adapters/github/nodeTransport'
import type { Transport } from '../../adapters/github/transport'
import { detectStacks } from '../../core/domain/stacks'
import { assertSandbox, SANDBOX } from './guard'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('sandbox', () => {
  let transport: Transport
  let adapter: GitHubAdapter

  const coreUsed = async () => {
    const res = await transport.request({ method: 'GET', path: '/rate_limit' })
    return (JSON.parse(res.body) as { resources: { core: { used: number } } }).resources.core.used
  }

  const pull = async (number: number) => {
    const res = await transport.request({ method: 'GET', path: `/repos/${SANDBOX}/pulls/${number}` })
    return JSON.parse(res.body) as { updated_at: string; node_id: string; head: { sha: string; ref: string } }
  }

  const plainPr = async () => {
    const page = await adapter.listOpenPulls(SANDBOX, 1, null)
    if (page.kind !== 'page') throw new Error('expected a page')
    return page.pulls.find(p => p.headRef === 'seed/plain')!
  }

  beforeAll(async () => {
    transport = await createNodeTransport()
    adapter = new GitHubAdapter(transport)
  })

  it('renders markdown the way GitHub does, with the repo as context', async () => {
    const html = await adapter.renderMarkdown(SANDBOX, '**bold** #1 @pabueco')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('/pull/1')
    expect(html).toContain('user-mention')
  })

  it('lists mentionable users', async () => {
    const users = await adapter.mentionableUsers(SANDBOX)
    expect(users.map(u => u.login)).toContain('pabueco')
  })

  it('finds the seeded stack from base branches, including the side branch', async () => {
    const page = await adapter.listOpenPulls(SANDBOX, 1, null)
    if (page.kind !== 'page') throw new Error('expected a page')
    const stacks = detectStacks(page.pulls.map(pr => ({ pr, events: [] })))
    expect(stacks).toHaveLength(1)
    const members = stacks[0]!.members
    expect(members).toHaveLength(4)
    const byHead = new Map(page.pulls.map(p => [p.key, p.headRef]))
    expect(members.at(-1) && byHead.get(members.at(-1)!.prKey)).toBe('seed/stack-a')
    const side = members.find(m => byHead.get(m.prKey) === 'seed/stack-side')!
    expect(side.branchDepth).toBe(1)
  })

  it("reads a PR's files, and sets and clears the viewer's Viewed checkbox", async () => {
    const pr = await plainPr()
    const files = await adapter.fetchPrFiles(SANDBOX, pr.number)
    expect(files.map(f => f.path).sort()).toEqual(['changes.txt', 'plain.txt'])
    expect(files.every(f => f.blobSha && f.patch?.startsWith('@@'))).toBe(true)

    assertSandbox(SANDBOX)
    await adapter.setFileViewed(pr.nodeId, 'plain.txt', true)
    expect((await adapter.fetchViewedFiles(pr.nodeId))['plain.txt']).toBe('viewed')
    await adapter.setFileViewed(pr.nodeId, 'plain.txt', false)
    expect((await adapter.fetchViewedFiles(pr.nodeId))['plain.txt']).toBe('unviewed')
  })

  it('maps a real code thread and the main conversation', async () => {
    const pr = await plainPr()
    const [snapshot] = await adapter.fetchPulls(SANDBOX, [pr.nodeId])
    const code = snapshot!.threads.find(t => t.kind === 'code')!
    expect(code.path).toBe('plain.txt')
    expect(code.diffHunk).toContain('@@')
    expect(code.can.resolve || code.can.unresolve).toBe(true)
    expect(snapshot!.events.some(e => e.threadKey === `${pr.key}:main` && e.kind === 'comment')).toBe(true)
    expect(snapshot!.pr.stats).not.toBeNull()
  })

  it('a 304 costs no REST quota', async () => {
    const first = await adapter.listOpenPulls(SANDBOX, 1, null)
    if (first.kind !== 'page') throw new Error('expected a page')
    const before = await coreUsed()
    for (let i = 0; i < 5; i++) {
      expect((await adapter.listOpenPulls(SANDBOX, 1, first.etag)).kind).toBe('not_modified')
    }
    const after = await coreUsed()
    console.log({ fivePollsCost: after - before })
    expect(after - before).toBe(0)
  })

  // The findings behind the thread state sweep. Replies bump `updatedAt` a few
  // seconds late. Resolving doesn't bump it at all.
  it('replies bump updatedAt eventually, resolving never does', async () => {
    assertSandbox(SANDBOX)
    const pr = await plainPr()
    const [snapshot] = await adapter.fetchPulls(SANDBOX, [pr.nodeId])
    const thread = snapshot!.threads.find(t => t.kind === 'code')!

    const bumpedWithin = async (ms: number, action: () => Promise<unknown>) => {
      await sleep(30_000) // let earlier changes settle
      const before = (await pull(pr.number)).updated_at
      await action()
      const deadline = Date.now() + ms
      while (Date.now() < deadline) {
        if ((await pull(pr.number)).updated_at !== before) return true
        await sleep(3000)
      }
      return false
    }

    expect(
      await bumpedWithin(45_000, () =>
        adapter.graphql(
          `mutation($id: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) { comment { id } } }`,
          { id: thread.remoteId, body: `e2e reply ${Date.now()}` },
        ),
      ),
    ).toBe(true)

    expect(
      await bumpedWithin(45_000, () =>
        adapter.graphql(
          `mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }`,
          { id: thread.remoteId },
        ),
      ),
    ).toBe(false)

    const [state] = await adapter.fetchThreadStates(SANDBOX, [pr.nodeId])
    expect(state!.threads.find(t => t.remoteId === thread.remoteId)!.isResolved).toBe(true)

    await adapter.graphql(
      `mutation($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }`,
      { id: thread.remoteId },
    )
    const [after] = await adapter.fetchThreadStates(SANDBOX, [pr.nodeId])
    expect(after!.threads.find(t => t.remoteId === thread.remoteId)!.isResolved).toBe(false)
  }, 240_000)
})
