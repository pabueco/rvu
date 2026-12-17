import { describe, expect, it } from 'vitest'
import { pr } from '../testing/builders'
import { builtInCheckouts } from './checkouts'

const pull = pr(118, { headRef: 'keep' })

describe('builtInCheckouts', () => {
  it('checks out in the main checkout, or in a new worktree next to it', () => {
    const { main, worktree } = builtInCheckouts(pull, '/w/web/', 'github')

    expect([main.folder, worktree.folder]).toEqual(['/w/web/', '/w/web-118'])
    expect([main.action.name, worktree.action.name]).toEqual(['Main checkout', 'New worktree'])
    expect(main.action).toMatchObject({ command: 'gh pr checkout 118' })
    expect(worktree.action).toMatchObject({ command: 'gh pr checkout 118 --worktree /w/web-118' })
  })

  it('runs in a terminal, as both can ask questions', () => {
    const { main, worktree } = builtInCheckouts(pull, '/w/web', 'graphite')

    expect(main.action).toMatchObject({ does: 'command', mode: 'terminal', checksOutPr: true })
    expect(worktree.action).toMatchObject({ does: 'command', mode: 'terminal', checksOutPr: true })
  })
})
