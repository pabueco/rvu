// PR 1 with reports on it, for the scenarios about what agents reported.
import type { Agent } from '@core/agents/agent'
import type { Item, Report } from '@core/agents/reports'
import { fileChange, item, report } from '@core/testing/builders'
import { expect } from 'vitest'
import { CHECKOUT, claude, openCommentedApp } from './commentedPr'
import type { App } from './driver'

export const PR_FOLDER = '/src/r-1'

export const reporter: Agent = {
  ...claude,
  startCommand: 'claude -p --session-id "$RVU_SESSION_ID"',
  forkCommand: 'claude -p --fork "$RVU_FORKED_SESSION_ID" --session-id "$RVU_SESSION_ID"',
  terminalContinueCommand: 'claude --resume "$RVU_SESSION_ID"',
}

/** Line 3 of `a.ts`, which the PR changes, and the lines around it, which it doesn't. */
export const around = { kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 5 } as const
const pushed = { base: 'base', head: 'h1', snapshot: false }
export const neverPushed = { base: 'older', head: 'snap1', snapshot: true }

/** By Claude Code's session `s1`, in the folder the PR is checked out in, read at `h1`. Its run isn't there any more. */
export const reportBy = (extra: Partial<Report> = {}) =>
  report({
    agent: { id: 'claude', name: 'Claude Code', sessionId: 's1' },
    folder: PR_FOLDER,
    code: pushed,
    at: '2025-12-31T10:00:00Z',
    ...extra,
  })

/** Item `i1` of `r1`, which needs the viewer, on lines 1–5 of `a.ts`. */
export const itemOn = (extra: Partial<Item> = {}) => item({ references: [around], code: pushed, ...extra })

/**
 * Anna's PR 1 with the reports, and what git knows of it: one changed line, which a push to `h2` changes again. In the
 * snapshot, lines 1 and 4 of `a.ts` were never pushed, so its line 5 is the changed one.
 */
export async function openReportedApp(
  reported: { report: Report; items: Item[] }[] = [{ report: reportBy(), items: [itemOn()] }],
) {
  const opened = await openCommentedApp({}, { reported })
  const changed = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })
  const pushedLater = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 42\n+const answer = 43' })
  const uncommitted = fileChange('a.ts', { patch: '@@ -1,4 +1,2 @@\n-// Mine\n one\n two\n-// Mine too' })
  opened.world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { older: [], base: ['older'], h1: ['base'], h2: ['h1'], snap1: ['h1'] },
    diffs: { 'base..h1': [changed], 'h1..h2': [pushedLater], 'snap1..h1': [uncommitted], 'older..base': [] },
  })
  await opened.app.defineAgents([reporter])
  return opened
}

export const item1 = (app: App, key = 'i1') => app.items(1).find(each => each.key === key)!
export const answerOf = (app: App, key = 'i1') => item1(app, key).answer?.kind ?? null

/** The newest run's agent calls a reporting tool, which takes it. */
export async function reportTool(app: App, tool: string, args: unknown) {
  const reply = app.world.agents.call(app.runs()[0]!.id, tool, args)
  await app.settle()
  expect((await reply).isError).toBe(false)
}
