import type { AgentWorktree } from '~/platform/agents'

/**
 * What Rust knows about agents: rvu's own worktrees, kept by `repo#number`, and what the
 * app asked of them. The agents mock calls these through `currentWorld()`, which fallow
 * doesn't follow.
 */
export class FakeAgents {
  root = '/data/worktrees'
  worktrees = new Map<string, AgentWorktree>()
  prepared: { repo: string; number: number; head: string; moveToHead: boolean }[] = []
  removed: string[] = []

  /** A worktree that's there keeps its head unless told to move. */
  // fallow-ignore-next-line unused-class-member
  prepare(repo: string, number: number, head: string, moveToHead: boolean): AgentWorktree {
    this.prepared.push({ repo, number, head, moveToHead })
    const key = `${repo}#${number}`
    const existing = this.worktrees.get(key)
    const worktree = existing && !moveToHead ? existing : { path: `${this.root}/${repo}/${number}`, head }
    this.worktrees.set(key, worktree)
    return { ...worktree }
  }

  // fallow-ignore-next-line unused-class-member
  remove(repo: string, number: number) {
    const key = `${repo}#${number}`
    this.removed.push(key)
    this.worktrees.delete(key)
  }

  // fallow-ignore-next-line unused-class-member
  list(): { repo: string; number: number }[] {
    return [...this.worktrees.keys()].map(key => {
      const [repo, number] = key.split('#')
      return { repo: repo!, number: Number(number) }
    })
  }
}
