import { describe, expect, it } from 'vitest'
import { previewOf } from '../domain/preview'
import type { Agent } from './agent'
import {
  answerTurn,
  askedCode,
  answerUse,
  endTurn,
  interruptTurns,
  isUnread,
  latestSession,
  newConversation,
  newestFirst,
  newTurn,
  nextToRun,
  planRun,
  questionNotification,
  reportSession,
  retryTurn,
  startTurn,
  storedConversation,
  withTurn,
  failTurn,
  updateTurn,
  type Answer,
  type Conversation,
  type Turn,
} from './conversation'

const agent: Agent = {
  id: 'a',
  name: 'A',
  startCommand: 'start',
  continueCommand: 'continue',
  forkCommand: 'fork',
  terminalStartCommand: null,
  terminalContinueCommand: null,
}
const run = (sessionId: string, agentId = 'a') => ({
  agentId,
  runId: 'r',
  sessionId,
  worktree: '/w',
  base: 'b',
  head: 'h',
  at: '2026-12-01T10:00:00Z',
})
const answer = (at = '2026-12-01T10:05:00Z'): Answer => ({ text: 'because', references: [], at })
const subject = { kind: 'thread', threadKey: 'o/r#1:t:1' } as const
/** The run works where the earlier ones did. */
const inSameFolder = { folder: '/w', newSessionId: 'new' }

const answered = (id: string, question: string, sessionId: string, agentId = 'a', text = `a-${id}`): Turn =>
  endTurn(
    answerTurn(startTurn(newTurn(id, question, '2026-12-01T09:00:00Z'), run(sessionId, agentId)), {
      ...answer(),
      text,
    }),
    { exitCode: 0, stopped: false },
  )

const conversationOf = (...turns: Turn[]): Conversation => {
  const [first, ...rest] = turns as [Turn, ...Turn[]]
  return rest.reduce(withTurn, newConversation('c', 'o/r#1', subject, first))
}

describe('planRun', () => {
  it('starts a session with the first message', () => {
    const conversation = conversationOf(newTurn('t1', 'q1', 'now'))

    expect(planRun(conversation, 't1', agent, inSameFolder, null)).toEqual({
      kind: 'start',
      command: 'start',
      sessionId: 'new',
      earlier: [],
    })
  })

  it('continues the answered session on the same agent', () => {
    const conversation = conversationOf(answered('t1', 'q1', 's1'), newTurn('t2', 'q2', 'now'))

    expect(planRun(conversation, 't2', agent, inSameFolder, null)).toEqual({
      kind: 'continue',
      command: 'continue',
      sessionId: 's1',
    })
  })

  it('starts again with the conversation so far without a continue command, or on another agent', () => {
    const conversation = conversationOf(answered('t1', 'q1', 's1', 'a', 'a1'), newTurn('t2', 'q2', 'now'))
    const expected = { kind: 'start', sessionId: 'new', earlier: [{ question: 'q1', answer: 'a1' }] }

    expect(planRun(conversation, 't2', { ...agent, continueCommand: null }, inSameFolder, null)).toMatchObject(expected)
    expect(planRun(conversation, 't2', { ...agent, id: 'b' }, inSameFolder, null)).toMatchObject(expected)
  })

  it('starts again with the conversation so far when the run works in another folder', () => {
    const conversation = conversationOf(answered('t1', 'q1', 's1', 'a', 'a1'), newTurn('t2', 'q2', 'now'))

    expect(planRun(conversation, 't2', agent, { folder: '/own', newSessionId: 'new' }, null)).toEqual({
      kind: 'start',
      command: 'start',
      sessionId: 'new',
      earlier: [{ question: 'q1', answer: 'a1' }],
    })
  })

  it('continues the session the agent reported', () => {
    const reported = endTurn(
      answerTurn(reportSession(startTurn(newTurn('t1', 'q1', 'now'), run('s1')), 't1'), answer()),
      { exitCode: 0, stopped: false },
    )
    const conversation = conversationOf(reported, newTurn('t2', 'q2', 'now'))

    expect(planRun(conversation, 't2', agent, inSameFolder, null)).toMatchObject({ kind: 'continue', sessionId: 't1' })
    expect(latestSession(conversation)).toEqual({ sessionId: 't1', agentId: 'a', worktree: '/w' })
  })

  it('continues past a message that never ran, but not past a run that failed', () => {
    const refused = failTurn(newTurn('t2', 'q2', 'now'), 'no')
    const failed = endTurn(startTurn(newTurn('t2', 'q2', 'now'), run('s1')), { exitCode: 1, stopped: false })
    const after = (turn: Turn) => conversationOf(answered('t1', 'q1', 's1'), turn, newTurn('t3', 'q3', 'now'))

    expect(planRun(after(refused), 't3', agent, inSameFolder, null)).toMatchObject({
      kind: 'continue',
      sessionId: 's1',
    })
    expect(planRun(after(failed), 't3', agent, inSameFolder, null)).toMatchObject({ kind: 'start', sessionId: 'new' })
  })

  it('never reuses a failed session on try again', () => {
    const failed = failTurn(startTurn(newTurn('t1', 'q1', 'now'), run('s1')), 'no')
    const conversation = conversationOf(retryTurn(failed))

    expect(planRun(conversation, 't1', agent, inSameFolder, null)).toMatchObject({ kind: 'start', sessionId: 'new' })
  })

  describe('about an item', () => {
    /** The session that reported it worked where the run works. */
    const origin = { agentId: 'a', sessionId: 'reported', folder: '/w' }
    const first = conversationOf(newTurn('t1', 'q1', 'now'))
    const second = conversationOf(answered('t1', 'q1', 's1', 'a', 'a1'), newTurn('t2', 'q2', 'now'))
    const fork = { kind: 'fork', command: 'fork', sessionId: 'new', forkedFrom: 'reported', earlier: [] }

    it('forks the session that reported it with the first message', () => {
      expect(planRun(first, 't1', agent, inSameFolder, origin)).toEqual(fork)
    })

    it('continues the fork with the second', () => {
      const plan = planRun(second, 't2', agent, inSameFolder, origin)

      expect(plan).toEqual({ kind: 'continue', command: 'continue', sessionId: 's1' })
    })

    const failed = endTurn(startTurn(newTurn('t1', 'q1', 'now'), run('s1')), { exitCode: 1, stopped: false })

    it('forks again when a failed first message is tried again', () => {
      const conversation = conversationOf(retryTurn(failed))

      expect(planRun(conversation, 't1', agent, inSameFolder, origin)).toEqual(fork)
    })

    it('starts a session with a new message after a failed one, as the one to fork may be gone', () => {
      const conversation = conversationOf(failed, newTurn('t2', 'q2', 'now'))

      expect(planRun(conversation, 't2', agent, inSameFolder, origin)).toEqual({
        kind: 'start',
        command: 'start',
        sessionId: 'new',
        earlier: [],
      })
    })

    it('starts a session with the conversation so far when the fork can’t be continued', () => {
      const plan = planRun(second, 't2', { ...agent, continueCommand: null }, inSameFolder, origin)

      expect(plan).toMatchObject({ kind: 'start', earlier: [{ question: 'q1', answer: 'a1' }] })
    })

    it('starts a session in another folder, with another agent or without a fork command', () => {
      const start = { kind: 'start', command: 'start', sessionId: 'new', earlier: [] }

      expect(planRun(first, 't1', agent, { ...inSameFolder, folder: '/own' }, origin)).toEqual(start)
      expect(planRun(first, 't1', { ...agent, id: 'b' }, inSameFolder, origin)).toEqual(start)
      expect(planRun(first, 't1', { ...agent, forkCommand: null }, inSameFolder, origin)).toEqual(start)
    })
  })

  it('tries again only a message that ended without its answer', () => {
    const started = startTurn(newTurn('t1', 'q1', 'now'), run('s1'))
    const ended = (stopped: boolean) => endTurn(started, { exitCode: null, stopped })

    for (const turn of [ended(false), ended(true), interruptTurns(conversationOf(started)).turns[0]!]) {
      expect(retryTurn(turn)).toEqual(newTurn('t1', 'q1', 'now'))
    }
    for (const turn of [newTurn('t1', 'q1', 'now'), started, answered('t1', 'q1', 's1')]) {
      expect(retryTurn(turn)).toBe(turn)
    }
  })
})

describe('nextToRun', () => {
  it('is null while a turn runs, and the oldest queued turn otherwise', () => {
    const queued = [newTurn('t2', 'q2', 'now'), newTurn('t3', 'q3', 'now')]
    const running = startTurn(newTurn('t1', 'q1', 'now'), run('s1'))

    expect(nextToRun(conversationOf(running, ...queued))).toBeNull()
    expect(nextToRun(conversationOf(answered('t1', 'q1', 's1'), ...queued))?.id).toBe('t2')
  })
})

describe('endTurn', () => {
  const started = startTurn(newTurn('t1', 'q', 'now'), run('s1'))

  it('answers a turn that has an answer', () => {
    expect(endTurn(answerTurn(started, answer()), { exitCode: 0, stopped: false }).status).toBe('answered')
  })

  it('stops a turn the viewer stopped', () => {
    expect(endTurn(started, { exitCode: null, stopped: true }).status).toBe('stopped')
  })

  it('fails a turn that ended without an answer, with its exit code', () => {
    expect(endTurn(started, { exitCode: 2, stopped: false })).toMatchObject({ status: 'failed', exitCode: 2 })
  })
})

describe('failTurn', () => {
  it('fails a turn whose run could not start', () => {
    expect(failTurn(newTurn('t1', 'q', 'now'), 'no')).toMatchObject({ status: 'failed', error: 'no' })
  })
})

describe('interruptTurns', () => {
  it('settles what was going when the page loaded', () => {
    const running = startTurn(newTurn('t1', 'q', 'now'), run('s1'))
    const conversation = conversationOf(
      running,
      { ...answerTurn(startTurn(newTurn('t2', 'q', 'now'), run('s2')), answer()) },
      newTurn('t3', 'q', 'now'),
    )

    const statuses = interruptTurns(conversation).turns.map(turn => turn.status)

    expect(statuses).toEqual(['interrupted', 'answered', 'interrupted'])
  })
})

describe('newestFirst', () => {
  it('puts the newest activity first, an answer counting as activity', () => {
    const old = newConversation('old', 'o/r#1', subject, newTurn('t1', 'q', '2026-12-01T10:00:00Z'))
    const fresh = newConversation('new', 'o/r#1', subject, newTurn('t2', 'q', '2026-12-02T10:00:00Z'))
    const askedFirst = startTurn(newTurn('t3', 'q', '2026-11-30T10:00:00Z'), run('s'))
    const answeredLater = newConversation(
      'answered',
      'o/r#1',
      subject,
      answerTurn(askedFirst, answer('2026-12-03T10:00:00Z')),
    )

    expect(newestFirst([old, fresh, answeredLater]).map(c => c.id)).toEqual(['answered', 'new', 'old'])
  })
})

describe('isUnread', () => {
  const read = (readAt: string | null): Conversation => ({
    ...conversationOf(answered('t1', 'q', 's1')),
    readAt,
  })

  it('is unread when the answer is later than readAt', () => {
    expect(isUnread(read(null))).toBe(true)
    expect(isUnread(read('2026-12-01T10:00:00Z'))).toBe(true)
    expect(isUnread(read('2026-12-01T10:10:00Z'))).toBe(false)
  })

  it('has nothing to read without an answer', () => {
    expect(isUnread(conversationOf(newTurn('t1', 'q', 'now')))).toBe(false)
  })
})

describe('questionNotification', () => {
  const conversation = conversationOf(answered('t1', 'q', 's1'))
  const turn = conversation.turns[0] as Turn
  const target = { kind: 'question', conversationId: 'c' }

  it('says an answer arrived', () => {
    expect(questionNotification(conversation, turn, 'plans.ts:12', 'always')).toEqual({
      title: 'Agent answered · plans.ts:12',
      body: previewOf('a-t1'),
      target,
    })
    expect(questionNotification(conversation, turn, 'plans.ts:12', 'failures')).toBeNull()
  })

  it('says a run stopped without answering', () => {
    const failed = endTurn(startTurn(newTurn('t2', 'q', 'now'), run('s2')), { exitCode: 1, stopped: false })

    expect(questionNotification(conversation, failed, 'plans.ts:12', 'failures')).toMatchObject({
      title: 'The agent stopped without answering · plans.ts:12',
      target,
    })
    expect(questionNotification(conversation, failed, 'plans.ts:12', 'never')).toBeNull()
  })

  it('is quiet for a stopped or interrupted turn', () => {
    const stopped = endTurn(startTurn(newTurn('t2', 'q', 'now'), run('s2')), { exitCode: null, stopped: true })
    const interrupted = updateTurn(conversation, 't1', t => ({ ...t, status: 'interrupted' })).turns[0] as Turn

    expect(questionNotification(conversation, stopped, 'p', 'always')).toBeNull()
    expect(questionNotification(conversation, interrupted, 'p', 'always')).toBeNull()
  })
})

describe('answerUse', () => {
  it("puts a thread's answer into a reply", () => {
    expect(answerUse({ kind: 'thread', threadKey: 'o/r#1:t:1' })).toBe('reply')
  })

  it('starts a comment with an answer about lines', () => {
    const anchor = { path: 'a.ts', place: { subject: 'file' }, commit: 'h' } as const
    expect(answerUse({ kind: 'lines', anchor })).toBe('comment')
  })

  it("offers nothing for a finding's or a part's follow-up, or an item's chat", () => {
    expect(answerUse({ kind: 'item', itemKey: 'i1' })).toBeNull()
    expect(answerUse({ kind: 'finding', findingKey: 'f1' })).toBeNull()
    expect(answerUse({ kind: 'part', reviewId: 'r', partId: 'p1', title: 'T' })).toBeNull()
  })
})

describe('askedCode', () => {
  const anchor = {
    path: 'a.ts',
    place: { subject: 'lines' as const, side: 'new' as const, startSide: 'new' as const, start: 3, end: 5 },
    commit: 'h1',
  }
  const old = { ...anchor, place: { ...anchor.place, side: 'old' as const, startSide: 'old' as const } }

  it('reads new-side lines at the commit they were picked on, as they are', () => {
    expect(askedCode(anchor, [], 'tip')).toEqual({
      lines: { path: 'a.ts', at: 'head', start: 3, end: 5 },
      base: 'tip',
      head: 'h1',
    })
  })

  it('reads old-side lines at the merge base its runs used, as Files diffs from', () => {
    const ran = { ...newTurn('t1', 'Why?', '2026-12-12T10:00:00Z'), base: 'mb', head: 'h1' }

    expect(askedCode(old, [ran], 'tip')).toMatchObject({ lines: { at: 'base' }, base: 'mb' })
  })

  it("reads old-side lines at the PR's base before any run", () => {
    expect(askedCode(old, [], 'tip')).toMatchObject({ lines: { at: 'base' }, base: 'tip' })
  })

  it('has no lines for a question about a whole file', () => {
    expect(askedCode({ ...anchor, place: { subject: 'file' } }, [], 'tip')).toBeNull()
  })
})

describe('storedConversation', () => {
  it("reads an older answer's regions as references to lines", () => {
    const region = {
      path: 'a.ts',
      at: 'base',
      start: 3,
      end: 5,
      firstLine: 'const a = 1',
      role: 'the value',
      commit: 'b',
      changed: true,
    }
    const current = conversationOf(answered('t1', 'q1', 's1'), newTurn('t2', 'q2', 'now'))
    const [first, second] = current.turns as [Turn, Turn]
    const old = { ...first, answer: { text: 'a-t1', regions: [region], at: answer().at } }

    expect(storedConversation({ ...current, turns: [old, second] })).toEqual({
      ...current,
      turns: [
        {
          ...first,
          answer: {
            text: 'a-t1',
            references: [{ kind: 'lines', path: 'a.ts', at: 'base', start: 3, end: 5 }],
            at: answer().at,
          },
        },
        second,
      ],
    })
  })

  it('leaves a current one alone', () => {
    const current = conversationOf(answered('t1', 'q1', 's1'), newTurn('t2', 'q2', 'now'))

    expect(storedConversation(current)).toEqual(current)
  })
})
