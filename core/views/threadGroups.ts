import { collapseKeys } from './collapseKeys'

/** Where a PR sits in a stack. */
export interface StackRef {
  key: string
  title: string
  /** Its place in the stack's order, which is the sidebar's: top of the stack first. */
  position: number
}

export interface PrGroup<T> {
  kind: 'pr'
  /** The PR's key. */
  key: string
  items: T[]
}

export interface StackGroup<T> {
  kind: 'stack'
  key: string
  title: string
  count: number
  prs: PrGroup<T>[]
}

export type GroupNode<T> = PrGroup<T> | StackGroup<T>

/**
 * Nests items under their PR, and PRs under their stack if they have one. Takes
 * items newest first and keeps them that way, so the top level reads in the order
 * of each group's newest item. Inside a stack, PRs keep the stack's own order.
 */
export function groupByStackAndPr<T>(
  items: T[],
  prKeyOf: (item: T) => string,
  stackOf: (prKey: string) => StackRef | null,
): GroupNode<T>[] {
  const nodes: GroupNode<T>[] = []
  const prs = new Map<string, PrGroup<T>>()
  const stacks = new Map<string, StackGroup<T>>()

  for (const item of items) {
    const key = prKeyOf(item)
    let pr = prs.get(key)
    if (!pr) {
      pr = { kind: 'pr', key, items: [] }
      prs.set(key, pr)
      const ref = stackOf(key)
      if (ref) {
        let stack = stacks.get(ref.key)
        if (!stack) {
          stack = { kind: 'stack', key: ref.key, title: ref.title, count: 0, prs: [] }
          stacks.set(ref.key, stack)
          nodes.push(stack)
        }
        stack.prs.push(pr)
      }
      else {
        nodes.push(pr)
      }
    }
    pr.items.push(item)
  }

  const position = (pr: PrGroup<T>) => stackOf(pr.key)?.position ?? 0
  for (const stack of stacks.values()) {
    stack.prs.sort((a, b) => position(a) - position(b))
    stack.count = stack.prs.reduce((total, pr) => total + pr.items.length, 0)
  }
  return nodes
}

/** One thread needs no header over it, because its own card can say which PR it's on. */
export const prHasHeader = (group: PrGroup<unknown>) => group.items.length > 1

/** The key a group remembers being collapsed under. */
export const groupCollapseKey = (node: GroupNode<unknown>) => collapseKeys.threadGroup(node.kind, node.key)

/** What's on screen, in order, for keyboard navigation to walk. */
export function visibleItems<T>(nodes: GroupNode<T>[], isCollapsed: (node: GroupNode<T>) => boolean): T[] {
  // A PR collapsed earlier and since down to one thread has no header to reopen it with.
  const itemsOf = (pr: PrGroup<T>) => prHasHeader(pr) && isCollapsed(pr) ? [] : pr.items
  return nodes.flatMap((node) => {
    if (node.kind === 'pr') return itemsOf(node)
    return isCollapsed(node) ? [] : node.prs.flatMap(itemsOf)
  })
}
