import { newConversation, newTurn, type Conversation, type QuestionSubject, type Turn } from '@core/agents/conversation'
import type { Region } from '@core/agents/regions'
import type { StoryHistory } from '../platform/tauri'
import { agents, agentWithoutTerminal } from './agents'
import { prFiles } from './files'
import { prs, threads } from './prs'
import { minutesAgo } from './time'

// What the Agent tab's stories point at: lines of the rate-limit PR's server/export.ts.

const { baseOid, headOid } = prs.rateLimit

/** The checkout's history for the PR, whose diff is the same one the Files tab lists. */
export const questionsHistory: StoryHistory = {
  parents: { [baseOid]: [], [headOid]: [baseOid] },
  diffs: { [`${baseOid}..${headOid}`]: prFiles.remote.status === 'ready' ? prFiles.remote.value : [] },
}

/** Lines the PR added, which the agent points at as the rate limit check. */
export const changedRegion: Region = {
  path: 'server/export.ts',
  at: 'head',
  commit: headOid,
  start: 9,
  end: 12,
  firstLine: '  const wait = limit.take(token)',
  role: 'the rate limit check',
  changed: true,
}

/** Lines the PR left alone, as the file was before it. */
export const unchangedRegion: Region = {
  path: 'server/export.ts',
  at: 'base',
  commit: baseOid,
  start: 4,
  end: 5,
  firstLine: 'export async function exportOrders(req: Request) {',
  role: 'where the token is read',
  changed: false,
}

/** Lines of server/export.ts at the PR's head, as the Files tab's line box asks about them. */
const linesOfExport = (start: number, end: number): QuestionSubject => ({
  kind: 'lines',
  anchor: {
    path: 'server/export.ts',
    place: { subject: 'lines', side: 'new', startSide: 'new', start, end },
    commit: headOid,
  },
})

const WORKTREE = '/Users/sam/Library/Application Support/rvu/worktrees/acme/api/112'

/** A message whose run started `minutes` ago, in rvu's worktree of the PR. */
export function runningTurn(id: string, question: string, minutes: number, agentId = agents[0]!.id): Turn {
  return {
    ...newTurn(id, question, minutesAgo(minutes)),
    status: 'running',
    agentId,
    runId: `run-${id}`,
    sessionId: `session-${id}`,
    worktree: WORKTREE,
    base: baseOid,
    head: headOid,
    startedAt: minutesAgo(minutes),
  }
}

/** The message, answered `minutes` ago. */
export const answeredTurn = (turn: Turn, text: string, regions: Region[], minutes: number): Turn => ({
  ...turn,
  status: 'answered',
  exitCode: 0,
  answer: { text, regions, at: minutesAgo(minutes) },
})

/** A question on the rate-limit PR. */
export const prConversation = (id: string, subject: QuestionSubject, turns: Turn[]): Conversation => ({
  ...newConversation(id, prs.rateLimit.key, subject, turns[0]!),
  turns,
})

// The rate-limit PR's questions, one in each state.

/** Asked on sam's thread about the limit, and answered with the code it points at. */
const answeredOnThread = prConversation('q-answered', { kind: 'thread', threadKey: threads.rateCode.key }, [
  answeredTurn(
    runningTurn('t-answered', 'Does a request over the limit still use up one of the token’s ten?', 20),
    'No. `limit.take(token)` takes a slot only when one is free. Otherwise it returns how long to wait, and the export answers **429** with `Retry-After` before it reads any rows.\n\nThe token is read from the `authorization` header as before, so each token has a limit of its own.',
    [changedRegion, unchangedRegion],
    19,
  ),
])

/** Lines just asked about, with the agent at work for 40 seconds. */
const asking = prConversation('q-asking', linesOfExport(9, 12), [
  runningTurn('t-asking', 'Why is the limit per token and not per account?', 40 / 60),
])

/** A second message on the main thread, waiting for the first one's run. */
const queued = prConversation('q-queued', { kind: 'thread', threadKey: threads.rateMain.key }, [
  runningTurn('t-queued-first', 'Is 10 a minute enough for the nightly sync job?', 40 / 60),
  newTurn('t-queued-second', 'Does it share the limit with the other endpoints?', minutesAgo(0.2)),
])

/** A run that exited without calling `answer`. */
const stoppedWithoutAnswer = prConversation('q-failed', linesOfExport(3, 5), [
  {
    ...runningTurn('t-failed', 'Why a module of its own and not the limiter in middleware/?', 2),
    status: 'failed',
    exitCode: 1,
  },
])

/** Asked about line 5, and answered by an agent with no terminal command, whose session can't be opened. */
const answeredOnLines = prConversation('q-without-terminal', linesOfExport(5, 5), [
  answeredTurn(
    runningTurn('t-without-terminal', 'Is the limit kept per server process?', 8, agentWithoutTerminal.id),
    'Yes. `rateLimit` counts in memory, so each process counts on its own and a restart clears the counts. With two servers, a token gets up to 20 exports a minute.',
    [
      {
        ...changedRegion,
        start: 5,
        end: 5,
        firstLine: 'const limit = rateLimit({ perMinute: 10 })',
        role: 'where the limit is made',
      },
    ],
    7,
  ),
])

export const questions = { answeredOnThread, asking, queued, stoppedWithoutAnswer, answeredOnLines }

/** A follow-up that wasn't sent, as the session still goes on in the run panel. */
export const openInTerminalQuestion = prConversation('q-open', answeredOnThread.subject, [
  ...answeredOnThread.turns,
  {
    ...newTurn('t-refused', 'Should the limit be a setting?', minutesAgo(1)),
    status: 'failed',
    error: 'This session is open in the terminal. Go on there, or quit it first.',
  },
])

/** A follow-up on finding f1, asked after jonas pushed, and answered with the code that fixes it. */
export const findingFollowUp = prConversation('q-follow-up', { kind: 'finding', findingKey: 'f1' }, [
  answeredTurn(
    runningTurn('t-follow-up', 'jonas pushed again. Does it fix this?', 6),
    'Not yet. The rows are still read in full before the response starts, so a failing query still answers 500, but a failure while sending still cuts the file off.',
    [
      {
        ...changedRegion,
        start: 16,
        end: 17,
        firstLine: '  const rows = await db.orders.findMany({ where: { token } })',
        role: 'where the rows go out',
        changed: false,
      },
    ],
    5,
  ),
])
