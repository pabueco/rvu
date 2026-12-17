// PR 1 with things to address, for the scenarios about what an action takes along.
import type { ItemRef } from '@core/actions/items'
import type { Agent } from '@core/agents/agent'
import type { Item, Report } from '@core/agents/reports'
import type { PullRequest } from '@core/domain/types'
import {
  anna,
  codeThread,
  commandAction,
  comment,
  item,
  me,
  pr,
  promptAction,
  report,
  snapshot,
} from '@core/testing/builders'
import { boot } from './driver'
import { addReportToDb, addRepoToDb, createWorld } from './world'

export const CHECKOUT = '/src/r'

export const address = promptAction()
export const count = commandAction({ id: 'count', name: 'Count', command: 'echo "$RVU_ITEMS" "$RVU_NOTE" | wc' })

export const claude: Agent = {
  id: 'claude',
  name: 'Claude Code',
  startCommand: 'claude -p',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: 'claude --session-id "$RVU_SESSION_ID" -- "$RVU_PROMPT"',
  terminalContinueCommand: null,
}

/** Agreed with the note "Only the last page", and on line 3 of `a.ts`, read at `base..h1`. */
const agreedItem = item({
  answer: { kind: 'agree', note: 'Only the last page', at: '2025-12-31T11:00:00Z' },
  references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 }],
  code: { base: 'base', head: 'h1', snapshot: false },
})

/** Only informs: it needs nobody and has no answer. */
const informingItem = item({ key: 'i2', title: 'Reads from the replica', needsYou: false })

/**
 * PR 1 by anna, checked out, with a comment that needs the viewer and one that waits for anna. `agreed` adds a report
 * with an item the viewer agreed with, and `informing` one more that only informs. `reported` adds reports of the
 * scenario's own. `address` is a prompt for `claude`, and `count` a command that takes everything.
 */
export async function openCommentedApp(
  extra: Partial<PullRequest> = {},
  { agreed = false, informing = false, reported = [] as { report: Report; items: Item[] }[] } = {},
) {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', ...extra })
  const answered = codeThread(pullRequest, 'T1', { path: 'a.ts' })
  const waiting = codeThread(pullRequest, 'T2', { path: 'b.ts' })
  const seeded = snapshot(pullRequest, {
    threads: [answered, waiting],
    events: [
      comment(answered.key, pullRequest.key, me, '2025-12-31T10:00:00Z', 'Why 42?'),
      comment(answered.key, pullRequest.key, anna, '2025-12-31T10:05:00Z', 'It is the answer'),
      comment(waiting.key, pullRequest.key, me, '2025-12-31T10:10:00Z', 'Rename this'),
    ],
  })
  world.github.seed(seeded)
  world.git.setWorktrees(CHECKOUT, [
    { path: CHECKOUT, head: 'base', branch: 'main' },
    { path: '/src/r-1', head: 'h1', branch: 'b1' },
  ])
  await addRepoToDb(world, 'o/r')
  if (agreed) await addReportToDb(world, report(), agreedItem)
  if (informing) await addReportToDb(world, report(), informingItem)
  for (const { report, items } of reported) {
    for (const item of items) await addReportToDb(world, report, item)
  }

  const app = await boot(world)
  await app.setCheckout('o/r', CHECKOUT)
  await app.defineAgents([claude])
  await app.defineActions([address, count])

  const ticked: ItemRef[] = [
    { kind: 'comment', key: answered.key },
    ...(agreed ? [{ kind: 'item' as const, key: agreedItem.key }] : []),
  ]
  return { app, world, pullRequest, seeded, answered, waiting, ticked }
}
