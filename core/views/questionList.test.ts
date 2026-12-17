import { describe, expect, it } from 'vitest'
import { answerTurn, newConversation, newTurn, startTurn, type Conversation } from '../agents/conversation'

import { questionRows } from './questionList'

const anchor = {
  path: 'a/b.ts',
  commit: 'h',
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 3 },
} as const

const conversation = (id: string, question: string, askedAt: string): Conversation =>
  newConversation(id, 'o/r#1', { kind: 'lines', anchor }, newTurn(`${id}-t`, question, askedAt))

describe('questionRows', () => {
  it('shows the first question, what it is about, and whether an answer is unread', () => {
    const asked = conversation('c', 'why?', '2026-12-01T10:00:00Z')
    const turn = answerTurn(
      startTurn(asked.turns[0]!, {
        agentId: 'a',
        runId: 'r',
        sessionId: 's',
        worktree: '/w',
        base: 'b',
        head: 'h',
        at: '2026-12-01T10:01:00Z',
      }),
      { text: 't', references: [], at: '2026-12-01T10:02:00Z' },
    )

    expect(questionRows([{ ...asked, turns: [turn] }], () => null)).toEqual([
      { id: 'c', question: 'why?', about: 'lines b.ts:2', unread: true, at: '2026-12-01T10:02:00Z' },
    ])
  })

  it('leaves out a chat about an item', () => {
    const chat = newConversation('i', 'o/r#1', { kind: 'item', itemKey: 'i1' }, newTurn('i-t', 'real?', 't'))

    expect(questionRows([chat, conversation('c', 'why?', 't')], () => null).map(row => row.id)).toEqual(['c'])
  })

  it("leaves out a finding's follow-up", () => {
    const followUp = newConversation('f', 'o/r#1', { kind: 'finding', findingKey: 'f1' }, newTurn('f-t', 'real?', 't'))

    expect(questionRows([followUp, conversation('c', 'why?', 't')], () => null).map(row => row.id)).toEqual(['c'])
  })

  it('lists a question about a part, about its title', () => {
    const subject = { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the CSV helpers' } as const
    const aboutPart = newConversation('p', 'o/r#1', subject, newTurn('p-t', 'why?', 't'))

    expect(questionRows([aboutPart], () => null).map(row => row.about)).toEqual(['part: Moves the CSV helpers'])
  })
})
