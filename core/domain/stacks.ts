import type { PullRequest } from './types'

export interface StackMember {
  prKey: string
  parentKey: string | null
  /** Distance from trunk: 1 is the PR closest to the base branch. */
  position: number
  /** 0 on the stack's main line, more on side branches. */
  branchDepth: number
}

export interface Stack {
  /** The root PR's key. Stable while the root stays open. */
  key: string
  repo: string
  rootPrKey: string
  /** Numbered within the repo by lowest PR number. */
  ordinal: number
  /** Top of the stack first, closest to trunk last. */
  members: StackMember[]
}

/** The one place a stack gets its name, so an LLM layer can replace it later. */
export function stackTitle(stack: Pick<Stack, 'ordinal'>): string {
  return `Stack #${stack.ordinal}`
}

/**
 * A PR's parent is the open PR whose head branch is its base branch. Works for
 * Graphite, other tools and hand-made stacks, because it only reads branches.
 * Forks are skipped: a same-named branch in a fork isn't the same branch.
 */
function parentsOf(prs: PullRequest[]): Map<string, PullRequest> {
  const byHead = new Map<string, PullRequest>()
  for (const pr of [...prs].sort((a, b) => b.number - a.number)) {
    if (!pr.isCrossRepository) byHead.set(pr.headRef, pr) // lowest number wins
  }
  const parents = new Map<string, PullRequest>()
  for (const pr of prs) {
    if (pr.isCrossRepository) continue
    const parent = byHead.get(pr.baseRef)
    if (parent && parent.key !== pr.key) parents.set(pr.key, parent)
  }
  return parents
}

/** Breaks a cycle at its lowest-numbered PR, which then counts as a root. */
function breakCycles(prs: PullRequest[], parents: Map<string, PullRequest>) {
  for (const pr of prs) {
    const seen = new Set<string>()
    let current: PullRequest | undefined = pr
    while (current && !seen.has(current.key)) {
      seen.add(current.key)
      current = parents.get(current.key)
    }
    if (!current) continue
    const cycle: PullRequest[] = []
    let node = current
    do {
      cycle.push(node)
      node = parents.get(node.key)!
    } while (node.key !== current.key)
    const lowest = cycle.reduce((a, b) => (b.number < a.number ? b : a))
    parents.delete(lowest.key)
  }
}

function subtreeSize(key: string, children: Map<string, PullRequest[]>): number {
  return 1 + (children.get(key) ?? []).reduce((n, c) => n + subtreeSize(c.key, children), 0)
}

/** Detects stacks for one repo's open PRs. PRs outside a stack aren't returned. */
export function detectStacks(prs: PullRequest[]): Stack[] {
  const parents = parentsOf(prs)
  breakCycles(prs, parents)

  const children = new Map<string, PullRequest[]>()
  for (const pr of prs) {
    const parent = parents.get(pr.key)
    if (!parent) continue
    const siblings = children.get(parent.key)
    if (siblings) siblings.push(pr)
    else children.set(parent.key, [pr])
  }

  const stacks: Omit<Stack, 'ordinal'>[] = []
  for (const root of prs) {
    if (parents.has(root.key) || !children.has(root.key)) continue

    const members: StackMember[] = []
    // Iterative, because depth is only limited by what people push.
    const walk: { pr: PullRequest, position: number, branchDepth: number, expanded: boolean }[] = [
      { pr: root, position: 1, branchDepth: 0, expanded: false },
    ]
    while (walk.length) {
      const frame = walk.pop()!
      const { pr, position, branchDepth } = frame
      if (frame.expanded) {
        members.push({
          prKey: pr.key,
          parentKey: parents.get(pr.key)?.key ?? null,
          position,
          branchDepth,
        })
        continue
      }
      walk.push({ ...frame, expanded: true })
      // The longest child continues the main line; the others are side branches.
      const kids = [...(children.get(pr.key) ?? [])].sort((a, b) =>
        subtreeSize(b.key, children) - subtreeSize(a.key, children) || a.number - b.number)
      // Pushed last, so the main line comes out first, which puts it on top.
      kids.reverse().forEach((kid, i) => {
        const isMainLine = i === kids.length - 1
        walk.push({
          pr: kid,
          position: position + 1,
          branchDepth: isMainLine ? branchDepth : branchDepth + 1,
          expanded: false,
        })
      })
    }
    stacks.push({ key: root.key, repo: root.repo, rootPrKey: root.key, members })
  }

  const lowestNumber = (s: Omit<Stack, 'ordinal'>) =>
    Math.min(...s.members.map(m => Number(m.prKey.slice(m.prKey.lastIndexOf('#') + 1))))
  return stacks
    .sort((a, b) => lowestNumber(a) - lowestNumber(b))
    .map((stack, i) => ({ ...stack, ordinal: i + 1 }))
}
