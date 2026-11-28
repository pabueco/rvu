import { describe, expect, it } from 'vitest'
import type { LocalBranch, PullRequest, PullSnapshot, Viewer } from '../domain/types'
import { buildSidebarRepo, isStatusLoading, stackMembership, type SidebarItem } from './sidebar'

const viewer: Viewer = { login: 'me', teams: [] }

function snap(number: number, head: string, base: string, extra: Partial<PullRequest> = {}): PullSnapshot {
  return {
    pr: {
      key: `o/r#${number}`,
      nodeId: `n${number}`,
      repo: 'o/r',
      number,
      title: '',
      url: '',
      author: { login: 'anna', kind: 'user' },
      isDraft: false,
      isCrossRepository: false,
      baseRef: base,
      baseOid: 'base',
      headRef: head,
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
      ...extra,
    },
    threads: [],
    events: [],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  }
}

const branch = (name: string): LocalBranch => ({ name, createdAt: null, updatedAt: null, stats: null })

const group = (repo: ReturnType<typeof buildSidebarRepo>, role: string) => repo.groups.find(g => g.role === role)!

describe('buildSidebarRepo', () => {
  it('gives plain PRs and stack members their status and thread count', () => {
    const code = { kind: 'code', isResolved: true } as PullSnapshot['threads'][number]
    const loaded = (s: PullSnapshot): PullSnapshot => ({ ...s, threads: [code], detailUpdatedAt: 't' })
    const requested = { reviewRequests: [{ kind: 'user' as const, login: 'ben' }] }
    const repo = buildSidebarRepo({
      repo: 'o/r',
      viewer,
      snapshots: [
        loaded(snap(1, 'plain', 'main', requested)),
        loaded(snap(2, 'a', 'main', requested)),
        loaded(snap(3, 'b', 'a', requested)),
      ],
    })
    const items = repo.groups.flatMap(g => g.items)
    const plain = items.find(i => i.kind === 'pr')
    const stack = items.find(i => i.kind === 'stack')
    if (plain?.kind !== 'pr' || stack?.kind !== 'stack') throw new Error('expected a PR and a stack')
    for (const item of [plain.item, ...stack.allMembers]) {
      expect(item.progress?.label).toBe('Waiting for review')
      expect(item.threads).toEqual({ resolved: 1, total: 1 })
    }
  })

  it('leaves both blank for a PR that isn’t loaded', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      viewer,
      snapshots: [snap(1, 'plain', 'main', { reviewRequests: [{ kind: 'user', login: 'ben' }] })],
    })
    const item = repo.groups.flatMap(g => g.items)[0]
    if (item?.kind !== 'pr') throw new Error('expected a PR')
    expect(item.item.progress).toBeNull()
    expect(item.item.threads).toBeNull()
  })

  it('always returns the groups in role order', () => {
    const repo = buildSidebarRepo({ repo: 'o/r', snapshots: [], viewer })
    expect(repo.groups.map(g => g.role)).toEqual(['mine', 'reviewing', 'involved', 'other'])
  })

  it('puts a lone PR in its own role', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main', { author: { login: 'me', kind: 'user' } }), snap(2, 'b', 'main')],
      viewer,
    })
    expect(group(repo, 'mine').items.map(i => i.key)).toEqual(['o/r#1'])
    expect(group(repo, 'other').items.map(i => i.key)).toEqual(['o/r#2'])
  })

  it('shows a stack in each role it has PRs in, with only the PRs of that role', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [
        snap(1, 'a', 'main'),
        snap(2, 'b', 'a', { author: { login: 'me', kind: 'user' } }),
        snap(3, 'c', 'b', { reviewRequests: [{ kind: 'user', login: 'me' }] }),
        snap(4, 'd', 'c'),
      ],
      viewer,
    })
    const numbersIn = (role: string) => {
      const [stack, ...rest] = group(repo, role).items
      if (stack?.kind !== 'stack' || rest.length) throw new Error('expected one stack')
      return stack.members.map(m => m.pr.number)
    }
    expect(numbersIn('mine')).toEqual([2])
    expect(numbersIn('reviewing')).toEqual([3])
    expect(numbersIn('other')).toEqual([4, 1])
    expect(group(repo, 'involved').items).toEqual([])
    expect(repo.groups.map(g => g.count)).toEqual([1, 1, 0, 2])
  })

  it('names and describes a split stack by all of its PRs', () => {
    const prKeysSeen: string[][] = []
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main', { author: { login: 'me', kind: 'user' } }), snap(2, 'b', 'a')],
      viewer,
      stackName: keys => {
        prKeysSeen.push(keys)
        return 'Export errors'
      },
    })
    const parts = [group(repo, 'mine').items[0]!, group(repo, 'other').items[0]!]
    for (const part of parts) {
      if (part.kind !== 'stack') throw new Error('expected a stack')
      expect(part.title).toBe('Export errors')
      expect(part.allMembers.map(m => m.pr.number)).toEqual([2, 1])
    }
    expect(prKeysSeen).toEqual([['o/r#2', 'o/r#1']])
  })

  it('counts only the needs-you threads of the PRs a role shows', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main', { author: { login: 'me', kind: 'user' } }), snap(2, 'b', 'a')],
      viewer,
      needsYou: key => (key === 'o/r#1' ? 2 : 1),
    })
    const needsYouIn = (role: string) => {
      const stack = group(repo, role).items[0]!
      if (stack.kind !== 'stack') throw new Error('expected a stack')
      return stack.needsYou
    }
    expect(needsYouIn('mine')).toBe(2)
    expect(needsYouIn('other')).toBe(1)
  })

  it('sorts a part of a stack by the PRs it shows', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [
        snap(1, 'a', 'main'),
        snap(2, 'b', 'a'),
        snap(9, 'c', 'b', { author: { login: 'me', kind: 'user' } }),
        snap(5, 'lone', 'main'),
      ],
      viewer,
    })
    expect(group(repo, 'other').items.map(i => i.key)).toEqual(['o/r#5', 'o/r#1'])
  })

  it("gives a stack the tone of its most relevant PRs, so a draft on top doesn't hide the rest", () => {
    const requested = { reviewRequests: [{ kind: 'user' as const, login: 'ben' }] }
    const loaded = (s: PullSnapshot): PullSnapshot => ({ ...s, detailUpdatedAt: 't' })
    const repo = buildSidebarRepo({
      repo: 'o/r',
      viewer,
      snapshots: [loaded(snap(1, 'a', 'main', requested)), loaded(snap(2, 'b', 'a', { isDraft: true }))],
    })
    const stack = group(repo, 'other').items[0]!
    if (stack.kind !== 'stack') throw new Error('expected a stack')
    expect(stack.tone).toBe('waiting')
  })

  it('adds up needs-you counts for a stack', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main'), snap(2, 'b', 'a')],
      viewer,
      needsYou: key => (key === 'o/r#1' ? 2 : 1),
    })
    const stack = group(repo, 'other').items[0]!
    if (stack.kind !== 'stack') throw new Error('expected a stack')
    expect(stack.needsYou).toBe(3)
  })

  it('names up to two scopes on a stack, and none past that', () => {
    const scopesOf = (titles: string[]) => {
      const repo = buildSidebarRepo({
        repo: 'o/r',
        snapshots: titles.map((title, i) => snap(i + 1, `b${i + 1}`, i ? `b${i}` : 'main', { title })),
        viewer,
      })
      const stack = group(repo, 'other').items[0]!
      if (stack.kind !== 'stack') throw new Error('expected a stack')
      return [...stack.scopes].sort()
    }
    expect(scopesOf(['feat(app): one', 'fix(app): two'])).toEqual(['app'])
    expect(scopesOf(['feat(app): one', 'feat: two', 'fix(api): three'])).toEqual(['api', 'app'])
    expect(scopesOf(['feat(a): one', 'feat(b): two', 'feat(c): three'])).toEqual([])
    expect(scopesOf(['feat: one', 'just a title'])).toEqual([])
  })

  it('carries side-branch depth through for indenting', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main'), snap(2, 'b', 'a'), snap(3, 'c', 'b'), snap(4, 'side', 'a')],
      viewer,
    })
    const stack = group(repo, 'other').items[0]!
    if (stack.kind !== 'stack') throw new Error('expected a stack')
    expect(stack.members.find(m => m.pr.number === 4)!.branchDepth).toBe(1)
    expect(stack.members.find(m => m.pr.number === 3)!.branchDepth).toBe(0)
  })

  it('leaves out closed PRs, and does not stack on them', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main', { status: 'closed' }), snap(2, 'b', 'a')],
      viewer,
    })
    const items = group(repo, 'other').items
    expect(items).toHaveLength(1)
    expect(items[0]!.kind).toBe('pr')
  })

  it('lists local branches that have no open PR', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'submitted', 'main')],
      viewer,
      localBranches: [branch('submitted'), branch('not-yet')],
    })
    expect(repo.localBranches).toEqual([branch('not-yet')])
  })

  it('still lists a branch whose PR is from a fork, or closed', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [
        snap(1, 'forked', 'main', { isCrossRepository: true }),
        snap(2, 'closed', 'main', { status: 'closed' }),
      ],
      viewer,
      localBranches: [branch('forked'), branch('closed')],
    })
    expect(repo.localBranches.map(b => b.name)).toEqual(['forked', 'closed'])
  })

  it('has no local branches without gt', () => {
    expect(buildSidebarRepo({ repo: 'o/r', snapshots: [], viewer }).localBranches).toEqual([])
  })

  it('sorts newest first', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main'), snap(5, 'e', 'main'), snap(3, 'c', 'main')],
      viewer,
    })
    expect(group(repo, 'other').items.map(i => i.key)).toEqual(['o/r#5', 'o/r#3', 'o/r#1'])
  })

  it('parses PR titles, in stacks and out', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [
        snap(1, 'a', 'main', { title: 'fix(x): one' }),
        snap(2, 'b', 'a', { title: 'feat: two' }),
        snap(3, 'c', 'main', { title: 'just a title' }),
      ],
      viewer,
    })
    const items = group(repo, 'other').items
    const stack = items.find(i => i.kind === 'stack')!
    const lone = items.find(i => i.kind === 'pr')!
    expect(stack.members.map(m => m.title)).toEqual([
      { type: 'feat', scope: null, description: 'two' },
      { type: 'fix', scope: 'x', description: 'one' },
    ])
    expect(lone.item.title).toEqual({ type: null, scope: null, description: 'just a title' })
  })

  it("uses the parser it's given", () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main', { title: 'fix(x): one' })],
      viewer,
      titleParser: title => ({ type: 'custom', scope: null, description: title.toUpperCase() }),
    })
    const [item] = group(repo, 'other').items
    if (item?.kind !== 'pr') throw new Error('expected a PR')
    expect(item.item.title.description).toBe('FIX(X): ONE')
  })

  it('names a stack when it can, and falls back to the placeholder', () => {
    const snapshots = [snap(1, 'a', 'main'), snap(2, 'b', 'a')]
    const titleOf = (stackName?: (keys: string[]) => string | null) => {
      const stack = group(buildSidebarRepo({ repo: 'o/r', snapshots, viewer, stackName }), 'other').items[0]!
      if (stack.kind !== 'stack') throw new Error('expected a stack')
      return stack.title
    }
    expect(titleOf()).toBe('Stack #1')
    expect(titleOf(() => null)).toBe('Stack #1')
    expect(titleOf(keys => `${keys.length} PRs`)).toBe('2 PRs')
  })
})

describe('buildSidebarRepo: what a row shows', () => {
  const me = { author: { login: 'me', kind: 'user' as const } }
  const loaded = (s: PullSnapshot): PullSnapshot => ({ ...s, detailUpdatedAt: 't' })
  const onlyItem = (items: SidebarItem[]) => {
    expect(items).toHaveLength(1)
    return items[0]!
  }

  it('puts drafts last, and otherwise keeps newest first', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main'), snap(5, 'e', 'main', { isDraft: true }), snap(3, 'c', 'main')],
      viewer,
    })
    expect(group(repo, 'other').items.map(i => i.key)).toEqual(['o/r#3', 'o/r#1', 'o/r#5'])
  })

  it('says since when a PR has needed the viewer', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [loaded(snap(1, 'a', 'main', me))],
      viewer,
      needsYou: () => 1,
      needsYouSince: () => '2026-01-01',
    })
    const item = onlyItem(group(repo, 'mine').items)
    if (item.kind !== 'pr') throw new Error('expected a PR')
    expect(item.item.progress?.since).toBe('2026-01-01')
    expect(item.turn).toBe('yours')
  })

  it('gives a stack its turns and what needs doing', () => {
    const conflicting = { ...me, signals: { reviewDecision: null, mergeable: 'conflicting' as const, checks: null } }
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [loaded(snap(1, 'a', 'main', conflicting)), loaded(snap(2, 'b', 'a', me))],
      viewer,
    })
    const stack = onlyItem(group(repo, 'mine').items)
    if (stack.kind !== 'stack') throw new Error('expected a stack')
    expect(stack.buckets.map(b => [b.turn, b.prKeys.length])).toEqual([['yours', 2]])
    expect(stack).toMatchObject({ conflicts: 1, failing: 0, openThreads: 0 })
  })

  it('rolls up what needs the viewer, so a collapsed group or repo still says so', () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [loaded(snap(1, 'a', 'main', me)), snap(2, 'b', 'main')],
      viewer,
      needsYou: key => (key === 'o/r#1' ? 2 : 0),
    })
    expect(group(repo, 'mine')).toMatchObject({ needsYou: 2, yourMove: true })
    expect(group(repo, 'other')).toMatchObject({ needsYou: 0, yourMove: false })
    expect(repo).toMatchObject({ needsYou: 2, yourMove: true })
  })

  it("counts a PR ready to merge as the viewer's move", () => {
    const approved = {
      ...me,
      signals: { reviewDecision: 'approved' as const, mergeable: 'mergeable' as const, checks: null },
    }
    const repo = buildSidebarRepo({ repo: 'o/r', snapshots: [loaded(snap(1, 'a', 'main', approved))], viewer })
    expect(onlyItem(group(repo, 'mine').items)).toMatchObject({ turn: 'merge' })
    expect(repo).toMatchObject({ yourMove: true })
  })
})

describe('stackMembership', () => {
  const build = (stackName?: (keys: string[]) => string | null) =>
    buildSidebarRepo({
      repo: 'o/r',
      snapshots: [snap(1, 'a', 'main'), snap(2, 'b', 'a'), snap(3, 'c', 'b'), snap(9, 'z', 'main')],
      viewer,
      stackName,
    })

  it("places each PR in its stack, in the sidebar's order", () => {
    const repo = build()
    const stack = group(repo, 'other').items.find(i => i.kind === 'stack')!
    const membership = stackMembership([repo])

    expect(stack.members.map(m => membership.get(m.pr.key)?.position)).toEqual([0, 1, 2])
    expect(membership.get('o/r#1')).toMatchObject({ key: stack.key, title: stack.title })
  })

  it("keeps a PR's place in the whole stack when the stack is split by role", () => {
    const repo = buildSidebarRepo({
      repo: 'o/r',
      snapshots: [
        snap(1, 'a', 'main'),
        snap(2, 'b', 'a', { author: { login: 'me', kind: 'user' } }),
        snap(3, 'c', 'b'),
      ],
      viewer,
    })
    const membership = stackMembership([repo])
    expect(['o/r#3', 'o/r#2', 'o/r#1'].map(key => membership.get(key)?.position)).toEqual([0, 1, 2])
  })

  it('uses the same name the sidebar shows, generated or not', () => {
    expect(stackMembership([build()]).get('o/r#2')?.title).toBe('Stack #1')
    expect(stackMembership([build(() => 'Export errors')]).get('o/r#2')?.title).toBe('Export errors')
  })

  it("leaves out PRs that aren't in a stack", () => {
    expect(stackMembership([build()]).has('o/r#9')).toBe(false)
  })

  it('covers every repo', () => {
    const other = buildSidebarRepo({
      repo: 'o/x',
      snapshots: [
        snap(1, 'a', 'main', { key: 'o/x#1', repo: 'o/x' }),
        snap(2, 'b', 'a', { key: 'o/x#2', repo: 'o/x' }),
      ],
      viewer,
    })
    const membership = stackMembership([build(), other])
    expect(membership.get('o/r#1')?.key).not.toBe(membership.get('o/x#1')?.key)
  })
})

describe('isStatusLoading', () => {
  const member = { loaded: false, progress: null, pr: { key: 'o/r#1' } }

  it('is true while the details are being fetched', () => {
    expect(isStatusLoading(member, { 'o/r#1': 'loading' })).toBe(true)
  })

  it('is false once they were loaded', () => {
    expect(isStatusLoading({ ...member, loaded: true }, { 'o/r#1': 'loading' })).toBe(false)
  })

  it('is false when there is a status already', () => {
    expect(isStatusLoading({ ...member, progress: { label: 'Ready' } }, { 'o/r#1': 'loading' })).toBe(false)
  })

  it('is false when another PR is the one loading, or none is', () => {
    expect(isStatusLoading(member, { 'o/r#2': 'loading' })).toBe(false)
    expect(isStatusLoading(member, { 'o/r#1': 'failed' })).toBe(false)
  })
})
