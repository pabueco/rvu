import { describe, expect, it } from 'vitest'
import type { CheckSummary, PullRequest } from '../domain/types'
import { onlyStack, stackSnapshot } from '../testing/builders'
import { authorNames, byAuthors, mainLine, sharedFacts, stackPosition, stripLayout, type StackPr } from './stacks'

const failing: CheckSummary = { state: 'failure', total: 1, passed: 0, failed: 1, cancelled: 0, pending: 0 }
const passing: CheckSummary = { state: 'success', total: 1, passed: 1, failed: 0, cancelled: 0, pending: 0 }
const approved = { signals: { reviewDecision: 'approved' as const, mergeable: 'mergeable' as const, checks: passing } }
const conflicting = { signals: { reviewDecision: null, mergeable: 'conflicting' as const, checks: null } }
const unchecked = { signals: { reviewDecision: null, mergeable: 'unknown' as const, checks: null } }

const mine = { author: { login: 'me', kind: 'user' as const } }
const asksMe = { reviewRequests: [{ kind: 'user' as const, login: 'me' }] }
const asksBen = { reviewRequests: [{ kind: 'user' as const, login: 'ben' }] }

describe('buildStackViews', () => {
  it("lists everyone's PRs together, top first, each from the viewer's side", () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', mine),
      stackSnapshot(2, 'b', 'a', asksMe),
      stackSnapshot(3, 'c', 'b', asksBen),
    ])
    expect(stack.members.map(m => [m.pr.number, m.role])).toEqual([
      [3, 'other'],
      [2, 'reviewing'],
      [1, 'mine'],
    ])
    expect(stack.baseRef).toBe('main')
    expect(stack.involved).toBe(true)
  })

  it('names who a followed PR waits for', () => {
    const stack = onlyStack([stackSnapshot(1, 'a', 'main', asksBen), stackSnapshot(2, 'b', 'a')])
    expect(stack.members.at(-1)!.progress?.label).toBe('Waiting for ben')
  })

  it("leads with the viewer's move, and keeps the rest of its turns in order", () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', asksBen),
      stackSnapshot(2, 'b', 'a', asksMe),
      stackSnapshot(3, 'c', 'b', { isDraft: true }),
    ])
    expect(stack.buckets.map(b => b.turn)).toEqual(['yours', 'waiting', 'draft'])
    expect(stack.tone).toBe('action')
    expect(stack.members.map(m => m.turn)).toEqual(['draft', 'yours', 'waiting'])
  })

  it('puts the viewer first among the authors, each once', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main'),
      stackSnapshot(2, 'b', 'a', mine),
      stackSnapshot(3, 'c', 'b'),
    ])
    expect(stack.authors.map(a => a.login)).toEqual(['me', 'anna'])
  })

  it('names the viewer among the authors as You, in any case', () => {
    const stack = onlyStack([stackSnapshot(1, 'a', 'main'), stackSnapshot(2, 'b', 'a', mine)])
    expect(authorNames(stack, { login: 'ME', teams: [] })).toBe('You, anna')
    expect(authorNames(stack, null)).toBe('me, anna')
  })

  it('adds up what needs doing, and takes the newest activity', () => {
    const conflicting = {
      ...mine,
      signals: { reviewDecision: null, mergeable: 'conflicting' as const, checks: failing },
    }
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', conflicting),
      stackSnapshot(2, 'b', 'a', { signals: { reviewDecision: null, mergeable: 'mergeable', checks: failing } }),
    ])
    expect(stack).toMatchObject({ failing: 2, conflicts: 1, updatedAt: '2' })
  })

  it('adds up the changes of the PRs whose size is known', () => {
    const sized = (additions: number, deletions: number) => ({ stats: { additions, deletions, changedFiles: 1 } })
    expect(
      onlyStack([
        stackSnapshot(1, 'a', 'main', sized(10, 2)),
        stackSnapshot(2, 'b', 'a', sized(5, 1)),
        stackSnapshot(3, 'c', 'b'),
      ]).stats,
    ).toEqual({ additions: 15, deletions: 3, changedFiles: 2 })
    expect(onlyStack([stackSnapshot(1, 'a', 'main'), stackSnapshot(2, 'b', 'a')]).stats).toBeNull()
  })

  it("isn't the viewer's when they have no part in any of its PRs", () => {
    expect(onlyStack([stackSnapshot(1, 'a', 'main'), stackSnapshot(2, 'b', 'a')]).involved).toBe(false)
  })

  it("stores how far each PR's approval goes, whoever wrote it", () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', approved),
      stackSnapshot(2, 'b', 'a', { ...approved, ...mine }),
      stackSnapshot(3, 'c', 'b'),
    ])
    expect(stack.members.map(m => m.approval)).toEqual([null, 'ready', 'ready'])
  })

  it('leaves a draft without an approval', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', approved),
      stackSnapshot(2, 'b', 'a', { ...approved, isDraft: true }),
    ])
    expect(stack.members.map(m => m.approval)).toEqual([null, 'ready'])
  })

  it('counts the PRs below that are not ready yet', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main'),
      stackSnapshot(2, 'b', 'a', approved),
      stackSnapshot(3, 'c', 'b', approved),
    ])
    expect(stack.members.map(m => [m.pr.number, m.blockedBelow])).toEqual([
      [3, 1],
      [2, 1],
      [1, 0],
    ])
  })

  it('counts only the PRs down its own chain', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', approved),
      stackSnapshot(2, 'b', 'a'),
      stackSnapshot(3, 'c', 'b', approved),
      stackSnapshot(4, 'd', 'a', approved),
    ])
    const below = Object.fromEntries(stack.members.map(m => [m.pr.number, m.blockedBelow]))
    expect(below).toEqual({ 1: 0, 2: 0, 3: 1, 4: 0 })
  })

  it('finds the nearest merge snag down each chain, and counts them', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', conflicting),
      stackSnapshot(2, 'b', 'a', { isDraft: true }),
      stackSnapshot(3, 'c', 'b', approved),
      stackSnapshot(4, 'd', 'c'),
    ])
    const below = Object.fromEntries(stack.members.map(m => [m.pr.number, m.snagBelow]))
    expect(below).toEqual({
      1: null,
      2: { number: 1, snag: 'conflicts', count: 1 },
      3: { number: 2, snag: 'draft', count: 2 },
      4: { number: 2, snag: 'draft', count: 2 },
    })
  })

  it('names a conflicting draft below by its conflicts', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', { ...conflicting, isDraft: true }),
      stackSnapshot(2, 'b', 'a'),
    ])
    expect(stack.members[0]!.snagBelow).toEqual({ number: 1, snag: 'conflicts', count: 1 })
  })

  it("ignores a PR below that GitHub hasn't checked", () => {
    const stack = onlyStack([stackSnapshot(1, 'a', 'main', unchecked), stackSnapshot(2, 'b', 'a')])
    expect(stack.members[0]!.snagBelow).toBeNull()
  })

  it('takes snags only from its own chain', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main'),
      stackSnapshot(2, 'b', 'a', conflicting),
      stackSnapshot(3, 'c', 'b'),
      stackSnapshot(4, 'd', 'a'),
    ])
    const below = Object.fromEntries(stack.members.map(m => [m.pr.number, m.snagBelow?.number ?? null]))
    expect(below).toEqual({ 1: null, 2: null, 3: 2, 4: null })
  })
})

describe('stripLayout', () => {
  const stackOf = (count: number, extra: (n: number) => Partial<PullRequest> = () => ({})) =>
    onlyStack(
      Array.from({ length: count }, (_, i) => stackSnapshot(i + 1, `b${i + 1}`, i ? `b${i}` : 'main', extra(i + 1))),
    )
  const numbersOf = (marks: ReturnType<typeof stripLayout>['main']) =>
    marks.map(m => (m.kind === 'pr' ? m.pr.pr.number : m.prs.map(p => p.pr.number)))

  it('draws the main line from trunk up', () => {
    expect(numbersOf(stripLayout(stackOf(2).members).main)).toEqual([1, 2])
  })

  it('collapses three or more PRs in a row with the same status', () => {
    const stack = stackOf(5, n => (n === 5 ? { isDraft: true } : asksBen))
    expect(numbersOf(stripLayout(stack.members).main)).toEqual([[1, 2, 3, 4], 5])
  })

  it('keeps the PR on screen apart from a run', () => {
    const stack = stackOf(5, () => asksBen)
    expect(numbersOf(stripLayout(stack.members, 'o/r#2').main)).toEqual([1, 2, [3, 4, 5]])
  })

  it('keeps approved PRs apart from others of the same tone, as their glyph differs', () => {
    const asAction = (m: StackPr, approved: boolean): StackPr => ({
      ...m,
      progress: { tone: 'action', label: '', people: [], waitingOn: [], since: null, ...(approved && { approved }) },
    })
    const members = stackOf(4).members.map(m => asAction(m, m.pr.number === 1))
    expect(numbersOf(stripLayout(members).main)).toEqual([1, [2, 3, 4]])
  })

  it('leaves two in a row, and PRs still loading, apart', () => {
    expect(numbersOf(stripLayout(stackOf(2, () => asksBen).members).main)).toEqual([1, 2])
    const loading = stackOf(3).members.map((m): StackPr => ({ ...m, loaded: false, progress: null }))
    expect(numbersOf(stripLayout(loading).main)).toEqual([1, 2, 3])
  })

  it('draws a side branch from the main-line PR it starts at', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main'),
      stackSnapshot(2, 'b', 'a', { isDraft: true }),
      stackSnapshot(3, 'c', 'b'),
      stackSnapshot(4, 'side', 'a'),
    ])
    const layout = stripLayout(stack.members)
    expect(numbersOf(layout.main)).toEqual([1, 2, 3])
    expect(layout.branches.map(b => [b.parentKey, numbersOf(b.marks)])).toEqual([['o/r#1', [4]]])
  })
})

const chain = [stackSnapshot(1, 'b1', 'main'), stackSnapshot(2, 'b2', 'b1'), stackSnapshot(3, 'b3', 'b2')]
const forked = [stackSnapshot(1, 'b1', 'main'), stackSnapshot(2, 'b2', 'b1'), stackSnapshot(3, 'b3', 'b1')]

describe('stackPosition', () => {
  it('counts places from the bottom, and steps up towards the top', () => {
    const stack = onlyStack(chain)
    expect(stackPosition(stack, 'o/r#1')).toMatchObject({ place: 1, count: 3, down: null })
    expect(stackPosition(stack, 'o/r#1')?.up?.pr.number).toBe(2)
    expect(stackPosition(stack, 'o/r#3')).toMatchObject({ place: 3, up: null })
    expect(stackPosition(stack, 'o/r#3')?.down?.pr.number).toBe(2)
  })

  it('gives PRs on side branches places of their own', () => {
    const stack = onlyStack(forked)
    const places = stack.members.map(m => stackPosition(stack, m.pr.key)?.place)
    expect([...places].sort()).toEqual([1, 2, 3])
  })

  it('is null for a PR outside the stack', () => {
    expect(stackPosition(onlyStack(chain), 'o/r#9')).toBeNull()
  })
})

describe('mainLine', () => {
  it('is what the members start and end with: its top first and its bottom last', () => {
    const stack = onlyStack([...chain, stackSnapshot(4, 'b4', 'b1')])

    expect(stack.members.map(m => m.pr.number)).toEqual([3, 2, 4, 1])
    expect(mainLine(stack).map(m => m.pr.number)).toEqual([3, 2, 1])
  })

  it('lists the main line top first, without side branches', () => {
    expect(mainLine(onlyStack(forked)).map(m => m.pr.number)).toEqual([2, 1])
  })
})

describe('byAuthors', () => {
  const viewer = { login: 'me', teams: [] }
  const who = (...logins: string[]) => logins.map(login => ({ login, kind: 'user' as const }))

  it('names others, and the viewer only beside them', () => {
    expect(byAuthors(who('anna'), viewer)).toBe('by anna')
    expect(byAuthors(who('me', 'lee'), viewer)).toBe('by you and lee')
    expect(byAuthors(who('anna', 'lee'), viewer)).toBe('by anna and lee')
    expect(byAuthors(who('me', 'anna', 'lee'), viewer)).toBe('by you and 2 others')
  })

  it("says nothing when it's all the viewer's", () => {
    expect(byAuthors(who('ME'), viewer)).toBeNull()
    expect(byAuthors([], viewer)).toBeNull()
  })
})

describe('sharedFacts', () => {
  it('finds the type and labels every PR has', () => {
    const ci = { id: 'l1', name: 'skip-ci', color: 'ef4444' }
    const qa = { id: 'l2', name: 'needs-qa', color: 'fbca04' }
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', { title: 'chore(app): one', labels: [ci, qa] }),
      stackSnapshot(2, 'b', 'a', { title: 'chore(libs): two', labels: [qa, ci] }),
      stackSnapshot(3, 'c', 'b', { title: 'chore: three', labels: [ci] }),
    ])
    expect(sharedFacts(stack.members)).toEqual({ type: 'chore', labels: [ci] })
  })

  it('has no type when they differ or one has none', () => {
    const stack = onlyStack([
      stackSnapshot(1, 'a', 'main', { title: 'fix: one' }),
      stackSnapshot(2, 'b', 'a', { title: 'two' }),
    ])
    expect(sharedFacts(stack.members)).toEqual({ type: null, labels: [] })
  })
})
