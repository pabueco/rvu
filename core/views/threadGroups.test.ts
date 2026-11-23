import { describe, expect, it } from 'vitest'
import {
  groupByStackAndPr,
  groupCollapseKey,
  prHasHeader,
  visibleItems,
  type GroupNode,
  type StackRef,
} from './threadGroups'

interface Item {
  id: string
  pr: string
}

const item = (id: string, pr: string): Item => ({ id, pr })
const prKeyOf = (i: Item) => i.pr
const noStacks = () => null

const stacked = (refs: Record<string, StackRef>) => (prKey: string) => refs[prKey] ?? null
const inStack = (position: number, key = 'stack-a', title = 'Export errors'): StackRef => ({ key, title, position })

/** A readable outline of the tree. */
const outline = (nodes: GroupNode<Item>[]) =>
  nodes.map(node =>
    node.kind === 'pr'
      ? { pr: node.key, items: node.items.map(i => i.id) }
      : {
          stack: node.title,
          count: node.count,
          prs: node.prs.map(pr => ({ pr: pr.key, items: pr.items.map(i => i.id) })),
        },
  )

describe('groupByStackAndPr', () => {
  it('groups items by PR, keeping them newest first', () => {
    const nodes = groupByStackAndPr([item('new', 'a'), item('other', 'b'), item('old', 'a')], prKeyOf, noStacks)
    expect(outline(nodes)).toEqual([
      { pr: 'a', items: ['new', 'old'] },
      { pr: 'b', items: ['other'] },
    ])
  })

  it("nests a stack's PRs under it, next to PRs outside any stack", () => {
    const stackOf = stacked({ a: inStack(0), b: inStack(1) })
    const nodes = groupByStackAndPr([item('1', 'solo'), item('2', 'a'), item('3', 'b')], prKeyOf, stackOf)
    expect(outline(nodes)).toEqual([
      { pr: 'solo', items: ['1'] },
      {
        stack: 'Export errors',
        count: 2,
        prs: [
          { pr: 'a', items: ['2'] },
          { pr: 'b', items: ['3'] },
        ],
      },
    ])
  })

  it('keeps the stack header for a single PR, so it shows where that PR belongs', () => {
    const nodes = groupByStackAndPr([item('1', 'a')], prKeyOf, stacked({ a: inStack(0) }))
    expect(outline(nodes)).toEqual([{ stack: 'Export errors', count: 1, prs: [{ pr: 'a', items: ['1'] }] }])
  })

  it("orders the top level by each group's newest item", () => {
    const stackOf = stacked({ a: inStack(0), b: inStack(1) })
    const nodes = groupByStackAndPr([item('1', 'b'), item('2', 'solo'), item('3', 'a')], prKeyOf, stackOf)
    expect(nodes.map(n => n.kind)).toEqual(['stack', 'pr'])
  })

  it('orders PRs inside a stack by the stack, not by activity', () => {
    const stackOf = stacked({ top: inStack(0), bottom: inStack(1) })
    const nodes = groupByStackAndPr([item('newest', 'bottom'), item('older', 'top')], prKeyOf, stackOf)
    expect(outline(nodes)).toEqual([
      {
        stack: 'Export errors',
        count: 2,
        prs: [
          { pr: 'top', items: ['older'] },
          { pr: 'bottom', items: ['newest'] },
        ],
      },
    ])
  })

  it('keeps stacks apart, across repos too', () => {
    const stackOf = stacked({
      'o/r#1': inStack(0, 'o/r#1', 'One'),
      'o/x#1': inStack(0, 'o/x#1', 'Other repo'),
    })
    const nodes = groupByStackAndPr([item('1', 'o/r#1'), item('2', 'o/x#1')], prKeyOf, stackOf)
    expect(nodes.map(n => n.kind === 'stack' && n.title)).toEqual(['One', 'Other repo'])
  })

  it('handles an item on a PR nothing is known about', () => {
    expect(outline(groupByStackAndPr([item('1', 'unknown')], prKeyOf, noStacks))).toEqual([
      { pr: 'unknown', items: ['1'] },
    ])
  })

  it('has nothing to group without items', () => {
    expect(groupByStackAndPr([], prKeyOf, noStacks)).toEqual([])
  })
})

describe('prHasHeader', () => {
  it('gives a PR a header only once it has more than one item', () => {
    expect(prHasHeader({ kind: 'pr', key: 'a', items: [1] })).toBe(false)
    expect(prHasHeader({ kind: 'pr', key: 'a', items: [1, 2] })).toBe(true)
  })
})

describe('visibleItems', () => {
  const stackOf = stacked({ a: inStack(0), b: inStack(1) })
  const nodes = groupByStackAndPr(
    [item('1', 'a'), item('2', 'b'), item('3', 'solo'), item('4', 'a'), item('5', 'solo')],
    prKeyOf,
    stackOf,
  )
  const ids = (collapsed: string[]) =>
    visibleItems(nodes, node => collapsed.includes(groupCollapseKey(node))).map(i => i.id)

  it("walks everything in the order it's shown", () => {
    expect(ids([])).toEqual(['1', '4', '2', '3', '5'])
  })

  it('skips a collapsed stack', () => {
    expect(ids(['threads:stack:stack-a'])).toEqual(['3', '5'])
  })

  it('skips a collapsed PR, inside a stack or not', () => {
    expect(ids(['threads:pr:a'])).toEqual(['2', '3', '5'])
    expect(ids(['threads:pr:solo'])).toEqual(['1', '4', '2'])
  })

  it('still walks a PR with one thread left, which has no header to reopen it with', () => {
    expect(ids(['threads:pr:b'])).toEqual(['1', '4', '2', '3', '5'])
  })

  it("doesn't walk that PR inside a collapsed stack", () => {
    expect(ids(['threads:pr:b', 'threads:stack:stack-a'])).toEqual(['3', '5'])
  })
})
