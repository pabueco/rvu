import { describe, expect, it } from 'vitest'
import { answerTurn, newConversation, newTurn, startTurn, type Conversation } from '../agents/conversation'

import { questionRows } from './questionList'

const anchor = { path: 'a/b.ts', commit: 'h', place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 3 } } as const

const conversation = (id: string, question: string, askedAt: string): Conversation =>
  newConversation(id, 'o/r#1', { kind: 'lines', anchor }, newTurn(`${id}-t`, question, askedAt))

describe('questionRows', () => {
  it('lists the newest activity first', () => {
    const old = conversation('old', 'q-old', '2026-12-01T10:00:00Z')
    const fresh = conversation('new', 'q-new', '2026-12-02T10:00:00Z')

    expect(questionRows([old, fresh], () => null).map(row => row.id)).toEqual(['new', 'old'])
  })

  it('shows the first question, what it is about, and whether an answer is unread', () => {
    const asked = conversation('c', 'why?', '2026-12-01T10:00:00Z')
    const turn = answerTurn(
      startTurn(asked.turns[0]!, { agentId: 'a', runId: 'r', sessionId: 's', worktree: '/w', base: 'b', head: 'h', at: '2026-12-01T10:01:00Z' }),
      { text: 't', regions: [], at: '2026-12-01T10:02:00Z' },
    )

    expect(questionRows([{ ...asked, turns: [turn] }], () => null)).toEqual([
      { id: 'c', question: 'why?', about: 'lines b.ts:2', unread: true, at: '2026-12-01T10:02:00Z' },
    ])
  })
})
