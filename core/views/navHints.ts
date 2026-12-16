import { plural } from '../domain/words'

/**
 * What the sidebar's folder rows say on hover. A row's number says how many; this says
 * of what, with the total where the row shows only part of it. Nothing to count, nothing
 * to say.
 */
export const navHints = {
  overview: (yourMoves: number) =>
    yourMoves ? `${yourMoves} ${yourMoves === 1 ? 'PR or stack is' : 'PRs and stacks are'} your move` : undefined,
  inbox: (needsYou: number) =>
    needsYou ? `${plural(needsYou, 'thread')} ${needsYou === 1 ? 'needs' : 'need'} you` : undefined,
  waiting: (all: number, late: number) => {
    if (!all) return undefined
    const waiting = `${plural(all, 'thread')} waiting on others`
    return late ? `${waiting}, ${late} for two days or more` : waiting
  },
  drafts: (all: number, afterPush: number) => {
    if (!all) return undefined
    return afterPush ? `${plural(all, 'draft')}, ${afterPush} to send after your next push` : plural(all, 'draft')
  },
  documents: (yourTurn: number) => (yourTurn ? `${plural(yourTurn, 'document')} changed since you sent` : undefined),
  actions: (running: number) => (running ? `${plural(running, 'run')} going` : undefined),
  worktrees: (all: number, free: number) => {
    if (!all) return undefined
    return free ? `${plural(all, 'worktree')}, ${free} free to reuse` : plural(all, 'worktree')
  },
}
