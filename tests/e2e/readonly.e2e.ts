import { describe, expect, it } from 'vitest'
import { GitHubAdapter } from '../../adapters/github/adapter'
import { createNodeTransport } from '../../adapters/github/nodeTransport'
import { detectStacks } from '../../core/domain/stacks'

// Read-only checks against a real repo: CODECOMMS_E2E_REPO=owner/name pnpm test:e2e
const repo = process.env.CODECOMMS_E2E_REPO

describe.runIf(repo)('read-only against a real repo', () => {
  it('reads a batch of signals the same as one at a time', async () => {
    const adapter = new GitHubAdapter(await createNodeTransport())
    const page = await adapter.listOpenPulls(repo!, 1, null)
    if (page.kind !== 'page') throw new Error('expected a page')
    const ids = page.pulls.slice(0, 25).map(p => p.nodeId)

    const results = await adapter.fetchManySignals(ids)
    expect(results.map(r => r.nodeId).sort()).toEqual([...ids].sort())

    // Checks can finish between the two reads, so only what's stable is compared.
    const [sample] = results
    const single = await adapter.fetchSignals(sample!.nodeId)
    expect(single?.reviewDecision).toBe(sample!.signals.reviewDecision)
    expect(single?.checks?.total).toBe(sample!.signals.checks?.total)
  })

  it('looks up closed PRs by branch with a query GitHub accepts', async () => {
    const adapter = new GitHubAdapter(await createNodeTransport())
    const found = await adapter.findPullsByBranch(repo!, ['main', 'codecomms-no-such-branch'])
    for (const pr of found) expect(pr.status).toBe('closed')
  })

  it('maps real PRs without losing anything', async () => {
    const adapter = new GitHubAdapter(await createNodeTransport())
    const page = await adapter.listOpenPulls(repo!, 1, null)
    if (page.kind !== 'page') throw new Error('expected a page')
    expect(page.pulls.length).toBeGreaterThan(0)

    const started = Date.now()
    const snapshots = await adapter.fetchPulls(
      repo!,
      page.pulls.slice(0, 25).map(p => p.nodeId),
    )
    const elapsed = Date.now() - started
    expect(snapshots.length).toBe(Math.min(25, page.pulls.length))

    for (const s of snapshots) {
      expect(s.threads.filter(t => t.kind === 'main')).toHaveLength(1)
      for (const e of s.events) {
        expect(e.at, e.id).toBeTruthy()
        if (e.threadKey)
          expect(
            s.threads.some(t => t.key === e.threadKey),
            e.id,
          ).toBe(true)
      }
    }

    const bytes = JSON.stringify(snapshots).length
    const stacks = detectStacks(page.pulls.map(pr => ({ pr, events: [] })))
    console.log({
      listed: page.pulls.length,
      hasNext: page.hasNext,
      fetched: snapshots.length,
      elapsedMs: elapsed,
      kbPerPr: Math.round(bytes / snapshots.length / 1024),
      threads: snapshots.reduce((n, s) => n + s.threads.length, 0),
      stacks: stacks.length,
      deepest: Math.max(0, ...stacks.map(s => s.members.length)),
      budget: adapter.budget(),
    })
  })
})
