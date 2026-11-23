import { describe, expect, it } from 'vitest'
import { detectStacks, stackTitle, type StackSource } from './stacks'
import type { PullRequest } from './types'

function pr(number: number, head: string, base: string, extra: Partial<PullRequest> = {}): StackSource {
  return { pr: pullRequest(number, head, base, extra), events: [] }
}

function pullRequest(number: number, head: string, base: string, extra: Partial<PullRequest>): PullRequest {
  return {
    key: `o/r#${number}`,
    nodeId: `n${number}`,
    repo: 'o/r',
    number,
    title: `PR ${number}`,
    url: '',
    author: null,
    isDraft: false,
    isCrossRepository: false,
    baseRef: base,
    baseOid: `${base}-tip`,
    headRef: head,
    headOid: 'x',
    createdAt: '',
    updatedAt: '',
    assignees: [],
    reviewRequests: [],
    status: 'open',
    merged: false,
    stats: null,
    signals: null,
    ...extra,
  }
}

/** The source after its branch was force-pushed away from `replaced`. */
function forcePushedFrom(source: StackSource, replaced: string): StackSource {
  const event = { id: `force:${replaced}`, kind: 'force_push' as const, prKey: source.pr.key, at: '', actor: null, replacedCommit: replaced }
  return { ...source, events: [...source.events, event] }
}

/** A PR Graphite parked on `graphite-base/<number>`, which holds `tip`. */
const parked = (number: number, head: string, tip: string) =>
  pr(number, head, `graphite-base/${number}`, { baseOid: tip })

const numbers = (keys: string[]) => keys.map(k => Number(k.split('#')[1]))

describe('detectStacks', () => {
  it('returns nothing for PRs based on trunk', () => {
    expect(detectStacks([pr(1, 'a', 'main'), pr(2, 'b', 'main')])).toEqual([])
  })

  it('orders a linear stack top first, closest to trunk last', () => {
    const [stack] = detectStacks([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b')])
    expect(numbers(stack!.members.map(m => m.prKey))).toEqual([3, 2, 1])
    expect(stack!.members.map(m => m.position)).toEqual([3, 2, 1])
    expect(stack!.members.map(m => m.branchDepth)).toEqual([0, 0, 0])
    expect(stack!.rootPrKey).toBe('o/r#1')
  })

  it('finds the same stack whatever order the PRs arrive in', () => {
    const [stack] = detectStacks([pr(3, 'c', 'b'), pr(1, 'a', 'main'), pr(2, 'b', 'a')])
    expect(numbers(stack!.members.map(m => m.prKey))).toEqual([3, 2, 1])
  })

  it('handles a stack 33 levels deep', () => {
    const prs = Array.from({ length: 33 }, (_, i) =>
      pr(i + 1, `b${i + 1}`, i === 0 ? 'main' : `b${i}`))
    const stacks = detectStacks(prs)
    expect(stacks).toHaveLength(1)
    expect(stacks[0]!.members).toHaveLength(33)
    expect(stacks[0]!.members[0]!.position).toBe(33)
  })

  it('handles a stack far deeper than any recursion limit would allow', () => {
    const prs = Array.from({ length: 5000 }, (_, i) =>
      pr(i + 1, `b${i + 1}`, i === 0 ? 'main' : `b${i}`))
    expect(detectStacks(prs)[0]!.members).toHaveLength(5000)
  })

  it('keeps the longest child on the main line and marks side branches', () => {
    const stacks = detectStacks([
      pr(1, 'a', 'main'),
      pr(2, 'side', 'a'),
      pr(3, 'b', 'a'),
      pr(4, 'c', 'b'),
    ])
    const members = stacks[0]!.members
    const depth = (n: number) => members.find(m => m.prKey === `o/r#${n}`)!.branchDepth
    expect(depth(1)).toBe(0)
    expect(depth(3)).toBe(0)
    expect(depth(4)).toBe(0)
    expect(depth(2)).toBe(1)
    expect(members.at(-1)!.prKey).toBe('o/r#1')
  })

  it('lists a side branch next to the PR it grows from', () => {
    const members = detectStacks([
      pr(1, 'a', 'main'),
      pr(2, 'b', 'a'),
      pr(3, 'c', 'b'),
      pr(4, 'side', 'b'),
    ])[0]!.members
    expect(numbers(members.map(m => m.prKey))).toEqual([3, 4, 2, 1])
  })

  it('ignores a fork branch that shares a name with a local one', () => {
    const stacks = detectStacks([
      pr(1, 'feature', 'main', { isCrossRepository: true }),
      pr(2, 'child', 'feature'),
    ])
    expect(stacks).toEqual([])
  })

  it('does not stack a fork PR on a local branch', () => {
    const stacks = detectStacks([
      pr(1, 'feature', 'main'),
      pr(2, 'child', 'feature', { isCrossRepository: true }),
    ])
    expect(stacks).toEqual([])
  })

  it('survives a cycle and starts it at the lowest PR number', () => {
    const stacks = detectStacks([pr(2, 'a', 'b'), pr(1, 'b', 'a')])
    expect(stacks).toHaveLength(1)
    expect(stacks[0]!.rootPrKey).toBe('o/r#1')
    expect(stacks[0]!.members).toHaveLength(2)
  })

  it('terminates when a chain leads into a cycle', () => {
    const stacks = detectStacks([pr(1, 'a', 'b'), pr(2, 'b', 'a'), pr(3, 'c', 'a')])
    expect(stacks).toHaveLength(1)
    expect(stacks[0]!.members).toHaveLength(3)
  })

  it('numbers stacks by their lowest PR number', () => {
    const stacks = detectStacks([
      pr(10, 'x', 'main'),
      pr(11, 'y', 'x'),
      pr(5, 'p', 'main'),
      pr(6, 'q', 'p'),
    ])
    expect(stacks.map(s => s.rootPrKey)).toEqual(['o/r#5', 'o/r#10'])
    expect(stacks.map(stackTitle)).toEqual(['Stack #1', 'Stack #2'])
  })

  it('treats a PR whose parent left the open list as a new root', () => {
    const stacks = detectStacks([pr(2, 'b', 'merged-away'), pr(3, 'c', 'b')])
    expect(stacks[0]!.rootPrKey).toBe('o/r#2')
  })

  describe('a PR Graphite parked on graphite-base', () => {
    it('stacks on the PR that was force-pushed away from the parked commit', () => {
      const [stack] = detectStacks([
        forcePushedFrom(pr(1, 'add-fallow', 'main'), 'old-tip'),
        parked(2, 'fallow-gate', 'old-tip'),
        pr(3, 'skills', 'fallow-gate'),
      ])
      expect(numbers(stack!.members.map(m => m.prKey))).toEqual([3, 2, 1])
      expect(stack!.rootPrKey).toBe('o/r#1')
    })

    it('stays on its own when no PR was force-pushed away from it', () => {
      expect(detectStacks([
        forcePushedFrom(pr(1, 'a', 'main'), 'another-commit'),
        parked(2, 'b', 'old-tip'),
      ])).toEqual([])
    })

    it('only counts a graphite-base branch named after the PR itself', () => {
      expect(detectStacks([
        forcePushedFrom(pr(1, 'a', 'main'), 'old-tip'),
        pr(2, 'b', 'graphite-base/9', { baseOid: 'old-tip' }),
      ])).toEqual([])
    })

    it('ignores a force-push to a fork branch that shares a name with a local one', () => {
      expect(detectStacks([
        forcePushedFrom(pr(1, 'a', 'main', { isCrossRepository: true }), 'old-tip'),
        parked(2, 'b', 'old-tip'),
        pr(3, 'a', 'main'),
      ])).toEqual([])
    })
  })
})
